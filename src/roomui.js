// Rooms (G2), the part a person sees: the Room button and pill, the Start dialog, the panel with the two links and the people, and the Join dialog.
// See docs/design-rooms-experience.md. The button is hidden unless the address has ?rooms. Two kinds of room:
//   live      (?rooms)        the real server (worker/index.js) over a WebSocket (src/roomsocket.js): the links work anywhere, the room outlives the maker's tab
//   rehearsal (?rooms=local)  tabs of this one browser talking over a BroadcastChannel, the maker's tab standing in for the server; kept for trying the feel with no server
import { h } from './board.js';
import { startCursors, fakeRoomTransport } from './cursors.js';
import { startRoomSync } from './roomsync.js';
import { createRoomSocket } from './roomsocket.js';
import { cleanName, MAX_PEOPLE } from './presence.js';
import { storage } from './store.js';
import { turnstileOn, mountTurnstile } from './turnstile.js';

const NAME_KEY = 'pb.room.name';
const readName = () => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } };
const saveName = (n) => { try { localStorage.setItem(NAME_KEY, n); } catch { /* private window: the name is just not remembered */ } };
const newRoomId = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
const linkFor = (room, role) => `${location.origin}${location.pathname}?rooms=local&room=${room}&join=${role}`;   // rehearsal links
// live links keep the secret in the fragment: a browser never sends it to any server, and it stays out of logs and referrers. `as` only says what the dialog should promise; the server decides the role.
const liveLink = (id, key, as) => `${location.origin}${location.pathname}?rooms=1#room=${id}&k=${key}&as=${as}`;
const wsUrl = (id) => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/room/${id}`;
const MINE_KEY = 'pb.room.mine';   // the room this browser made last: its links (shown by the server only once) and the maker key, so a reload can go back in
const readMine = () => { try { const m = JSON.parse(localStorage.getItem(MINE_KEY) || 'null'); return m && /^[0-9a-f]{32}$/.test(m.id) && m.links?.maker ? m : null; } catch { return null; } };
const saveMine = (m) => { try { localStorage.setItem(MINE_KEY, JSON.stringify(m)); } catch { /* private window: the links are only in this tab then */ } };
const forgetMine = (id) => { try { if (readMine()?.id === id) localStorage.removeItem(MINE_KEY); } catch { /* ignore */ } };
const hashParams = () => new URLSearchParams(location.hash.replace(/^#/, ''));
const clearHash = () => { if (location.hash) history.replaceState(null, '', location.pathname + location.search); };

export const roomsEnabled = () => new URLSearchParams(location.search).has('rooms');
const rehearsal = () => new URLSearchParams(location.search).get('rooms') === 'local';

export function createRoomUI({ board, store, showModal, closeModal, notify = () => {}, onUndoChange = () => {}, onLeft = () => {} }) {
  const dot = h('span', { class: 'room-dot', 'aria-hidden': 'true' });
  const label = h('span', { class: 'room-label' }), full = h('span', { class: 'room-full' }, 'Room'), short = h('span', { class: 'room-short' }); label.append(full, short);   // on a phone only the short one shows: the dot and a number
  const button = h('button', { class: 'btn room-btn', id: 'room-btn', type: 'button', 'aria-haspopup': 'dialog', title: 'Work on this board with other people' }, dot, label);
  let session = null;   // { room, cursors, sync, maker, watching, live, sock, links, state }
  let panel = null;

  const closePanel = () => { panel?.remove(); panel = null; button.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc, true); };
  const outside = (e) => { if (panel && !panel.contains(e.target) && !button.contains(e.target)) closePanel(); };
  const esc = (e) => { if (e.key === 'Escape') { closePanel(); button.focus(); } };

  function paintButton() {
    const n = session ? session.cursors.peers.size + 1 : 0, st = session?.live ? session.sock.state : 'live';
    button.classList.toggle('in-room', !!session);
    document.documentElement.classList.toggle('room-on', !!session); document.documentElement.classList.toggle('room-watch', !!session?.watching);   // the board gets an orange border while you are in a room
    button.classList.toggle('watching', !!session?.watching);
    button.classList.toggle('lost', !!session && st !== 'live');
    short.textContent = !session ? '' : st === 'connecting' ? '…' : st === 'reconnecting' ? '…' : st === 'offline' ? '!' : String(n);
    button.setAttribute('aria-label', !session ? 'Room' : st === 'live' ? (session.watching ? 'Watching, ' : '') + n + ' here' : st === 'offline' ? 'Offline' : 'Reconnecting');
    full.textContent = !session ? 'Room' : st === 'connecting' ? 'Joining…' : st === 'reconnecting' ? 'Reconnecting…' : st === 'offline' ? 'Offline' : session.watching ? `Watching · ${n} here` : `${n} here`;
    button.title = !session ? 'Work on this board with other people' : st === 'offline' ? 'Offline. Your changes will be sent when you are back.' : 'The room: links, who is here, leave';
  }

  function copyRow(title, note, url) {
    const field = h('input', { class: 'txt room-url', readonly: 'true', value: url, 'aria-label': title });
    const btn = h('button', { class: 'btn sm', type: 'button', onclick: async () => {
      try { await navigator.clipboard.writeText(url); btn.textContent = 'Copied'; } catch { field.select(); btn.textContent = 'Press ⌘C'; }
      setTimeout(() => { btn.textContent = 'Copy'; }, 1800);
    } }, 'Copy');
    return h('div', { class: 'room-link' }, h('div', { class: 'room-link-h' }, h('b', {}, title), h('span', {}, note)), h('div', { class: 'room-link-r' }, field, btn));
  }

  function peopleList() {
    const rows = [{ name: session.cursors.name, color: null, role: session.watching ? 'watch' : 'edit', me: true }, ...session.cursors.peers.all().map((p) => ({ name: p.name, color: p.color, role: p.role, me: false }))];
    rows.sort((a, b) => (a.role === 'watch') - (b.role === 'watch'));   // editors first, watchers after
    return h('ul', { class: 'room-people' }, ...rows.map((r) => h('li', {},
      h('span', { class: 'room-pdot', style: r.color ? `background:${r.color}` : '' }),
      h('span', { class: 'room-pname' }, r.name + (r.me ? ' (you)' : '')),
      h('span', { class: 'room-prole' }, r.role === 'watch' ? 'watching' : 'editing'))));
  }

  function confirmStep(text, doLabel, fn) {
    closePanel();
    showModal(doLabel + '?', h('div', {}, note(text), h('div', { class: 'modal-btns' },
      h('button', { class: 'btn', id: 'room-confirm', type: 'button', onclick: () => { closeModal(); fn(); } }, doLabel), h('button', { class: 'btn ghost', type: 'button', onclick: closeModal }, 'Cancel'))));
  }

  function openPanel() {
    if (!session) return startDialog();
    closePanel();
    const body = [];
    if (session.live) {
      const L = session.links || {};
      if (L.edit && !session.watching) body.push(copyRow('Edit link', 'People with this link can change the board. Anyone who gets it can edit.', liveLink(session.room, L.edit, 'edit')));
      if (L.watch) body.push(copyRow('Watch link', 'People with this link can watch and listen, not change.', liveLink(session.room, L.watch, 'watch')));
      if (session.maker && !session.watching) body.push(h('p', { class: 'room-foot' }, 'These links are kept in this browser. Lose them and there is no way to get them back.'));
    } else {
      if (!session.watching) body.push(copyRow('Edit link', 'People with this link can change the board. Anyone who gets it can edit.', linkFor(session.room, 'edit')));
      body.push(copyRow('Watch link', 'People with this link can watch, not change.', linkFor(session.room, 'watch')));
    }
    body.push(h('div', { class: 'room-h' }, `People here (${session.cursors.peers.size + 1} of ${MAX_PEOPLE})`), peopleList());
    const btns = [h('button', { class: 'btn', type: 'button', id: 'room-leave', onclick: () => { leave(); } }, 'Leave room')];
    if (session.live && session.maker) {
      btns.push(h('button', { class: 'btn ghost', type: 'button', id: 'room-reset', onclick: () => confirmStep('Stop the old links working and remove everyone, you included? You get new links and come straight back; everyone else needs the new link.', 'Reset links', () => session?.sock.raw({ t: 'reset' })) }, 'Reset links'));
      btns.push(h('button', { class: 'btn ghost', type: 'button', id: 'room-close', onclick: () => confirmStep('Delete the board for everyone, now? Everybody keeps the copy they have on screen.', 'Close room', () => { session?.sock.raw({ t: 'delete' }); }) }, 'Close room'));
    }
    body.push(h('div', { class: 'room-btns' }, ...btns));
    body.push(h('p', { class: 'room-foot' }, session.live ? 'This room is deleted 24 hours after the last person leaves.' : 'Rehearsal: there is no server in this mode. The board and pointers are shared between tabs of this browser; the tab that made the room stands in for the server.'));
    panel = h('div', { class: 'room-panel', role: 'dialog', 'aria-label': 'The room' }, ...body);
    document.body.append(panel);
    const r = button.getBoundingClientRect();
    panel.style.top = Math.round(r.bottom + 8) + 'px';
    panel.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
    button.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', esc, true);
  }

  function enter(room, name, role, maker) {
    saveName(name);
    const chan = 'pb-fake-room-' + room;
    const cursors = startCursors({ board, transport: fakeRoomTransport(chan), name, role, onChange: () => { paintButton(); if (panel) openPanel(); } });
    if (!cursors) return false;
    // the board itself: the tab that made the room stands in for the server (src/roomsync.js)
    const sync = startRoomSync({ store, transport: fakeRoomTransport(chan), me: cursors.me, peers: cursors.peers, host: maker, role, notify,
      onChange: () => { paintButton(); onUndoChange(); },
      onHostGone: () => { notify('The person who made the room closed it. (In this rehearsal the room ends with its maker\'s tab.)'); leave(); } });
    session = { room, cursors, sync, maker, watching: role === 'watch' };
    paintButton(); onUndoChange();
    return true;
  }
  // the real room: a socket to the server. `credential` is the link's secret; for the maker it is the maker key, which also lets them reset and close.
  function enterLive({ id, credential, name, maker, links, as }) {
    saveName(name);
    let sync = null;
    const sock = createRoomSocket({ url: wsUrl(id), credential, name,
      onState: () => { paintButton(); if (panel) openPanel(); },
      onPeople: () => { paintButton(); if (panel) openPanel(); },
      onWelcome: ({ role }) => {
        sync?.setRole(role);
        if (!session) return;
        const was = session.watching; session.watching = role === 'watch';
        if (!maker) {   // a joiner's one link is labelled by what the server says it is, never by the hint in the address (D80 F3)
          const wanted = as === 'watch' ? 'watch' : 'edit';
          session.links = role === 'watch' ? { watch: credential } : { edit: credential };
          if (wanted !== role && !session.told) { session.told = true; notify(role === 'watch' ? 'This link only lets you watch, not change the board.' : 'This link lets you edit the board.'); }
        }
        if (was !== session.watching || panel) { paintButton(); if (panel) openPanel(); }
      },
      onReset: (fresh) => { if (session && session.maker) { session.links = { ...fresh, maker: credential }; saveMine({ id, links: session.links, at: Date.now() }); notify('The links were reset. You are back in; send the new links to the others.'); } },
      onTooMany: () => notify('That was too fast for the room: slow down a little.'),
      onError: (why) => notify(why.charAt(0).toUpperCase() + why.slice(1) + '.'),
      onClosed: (why) => {
        const never = !sock.everIn;
        if (maker) forgetMine(id);
        leave(true);
        if (never) showModal('This room is not available', h('div', {}, note(why), h('div', { class: 'modal-btns' }, h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'OK'))));
        else notify(/reset/.test(why) ? 'The links were reset. Ask the person who invited you for a new one. Your board is as it was.' : /deleted/.test(why) ? 'The room was closed. Your board is as it was.' : /paused|switched off/.test(why) ? 'Rooms are paused. Your board is safe on this device.' : 'Left the room: ' + why + '.');
      } });
    const cursors = startCursors({ board, transport: sock.presence, name, role: 'edit', onChange: () => { paintButton(); if (panel) openPanel(); } });
    if (!cursors) { sock.close(); return false; }
    sync = startRoomSync({ store, transport: sock.transport, me: sock.me, peers: cursors.peers, host: false, own: maker, role: as === 'watch' ? 'watch' : 'edit', notify,
      onChange: () => { paintButton(); onUndoChange(); } });
    session = { room: id, live: true, sock, cursors, sync, maker, watching: as === 'watch', links };
    paintButton(); onUndoChange();
    return true;
  }

  function leave(fromServer = false) {
    closePanel();
    const joined = !!session?.sync.joined;
    session?.sync.stop();
    session?.cursors.stop();
    if (session?.live) { const sock = session.sock; session = null; sock.close(); } else session = null;
    if (joined) onLeft({ joined });   // the person's own board was saved when they joined: main offers to bring it back
    paintButton(); onUndoChange();
    if (new URLSearchParams(location.search).has('room')) history.replaceState(null, '', location.pathname + '?rooms=' + (rehearsal() ? 'local' : '1'));   // the address no longer points at the room
    clearHash();
  }

  function nameBox(optional = false) { const i = h('input', { class: 'txt', id: 'room-name', maxlength: '24', placeholder: optional ? 'Your name (optional)' : 'Your name', value: readName(), 'aria-label': 'Your name', spellcheck: 'false' }); i.addEventListener('keydown', (e) => e.stopPropagation()); return i; }
  const note = (t) => h('p', { class: 'imp-hint' }, t);

  function startDialog() {
    if (!rehearsal()) return startLiveDialog();
    const name = nameBox();
    const go = () => { const n = cleanName(name.value, ''); if (!n) return name.focus(); const room = newRoomId(); if (!enter(room, n, 'edit', true)) return; closeModal(); setTimeout(openPanel, 0); };   // after the window has gone and its focus has moved back: opening at once was lost to that
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    showModal('Start a room', h('div', {},
      note('Everyone you invite edits this board with you, live. Each person hears it on their own speakers; no audio is sent. Your sample files, keys and settings never leave your browser.'),
      note('Rehearsal: nothing is sent to a server in this mode. The board and the pointers are shared between tabs of this browser, so you can see how a room feels. Keep this tab open: it stands in for the server.'),
      h('label', { class: 'room-field' }, 'Your name', name),
      h('div', { class: 'modal-btns' }, h('button', { class: 'btn', id: 'room-start', type: 'button', onclick: go }, 'Start room'), h('button', { class: 'btn ghost', type: 'button', onclick: closeModal }, 'Cancel'))));
    name.focus();
  }

  function startLiveDialog() {
    const name = nameBox(true), msg = h('p', { class: 'imp-hint room-error', role: 'alert' }), mine = readMine();
    const start = h('button', { class: 'btn', id: 'room-start', type: 'button' }, 'Start room');
    // Turnstile (D89): a check that a person is starting the room; the button waits for it. Shown only when a site key is set.
    const box = turnstileOn() ? h('div', { class: 'room-turnstile' }) : null;
    const check = box ? mountTurnstile(box, (t) => { start.disabled = !t; if (!t) msg.textContent = 'Checking that you are a person…'; else if (msg.textContent.startsWith('Checking')) msg.textContent = ''; }) : null;
    if (check) { start.disabled = true; msg.textContent = 'Checking that you are a person…'; check.failed().then((bad) => { if (bad) msg.textContent = 'The check that you are a person could not load. Check the connection and reload the page.'; }); }
    let busy = false;
    const go = async () => {
      if (busy || (check && !check.token())) return;   // Enter must not get around the disabled button: no proof, or a try already running, sends nothing (D90)
      busy = true;
      const n = cleanName(name.value, '') || 'Guest';   // a name is optional: leaving it empty must never make the button do nothing
      start.disabled = true; msg.textContent = 'Starting…';
      try {
        const r = await fetch('/api/room', { method: 'POST', headers: { 'content-type': 'application/json', ...(check ? { 'x-turnstile': check.token() } : {}) }, body: JSON.stringify({ graph: store.graph }) });
        if (check) check.reset();   // a proof is used once: the next try gets a fresh one
        const data = await r.json().catch(() => ({}));
        if (!r.ok || !data.id) { msg.textContent = (data.error ? data.error.charAt(0).toUpperCase() + data.error.slice(1) : 'The room could not be made') + '.'; start.disabled = !!check; return; }
        saveMine({ id: data.id, links: data.links, at: Date.now() });
        if (!enterLive({ id: data.id, credential: data.links.maker, name: n, maker: true, links: data.links, as: 'edit' })) { msg.textContent = 'This browser cannot start a room.'; start.disabled = false; return; }
        if (check) check.remove();
        closeModal(); setTimeout(openPanel, 0);
      } catch { if (check) check.reset(); msg.textContent = 'Could not reach the room server. Check the connection and try again.'; start.disabled = !!check; }
      finally { busy = false; }
    };
    start.addEventListener('click', go);
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    const rejoin = mine ? h('button', { class: 'btn ghost', id: 'room-rejoin', type: 'button', onclick: () => {
      const n = cleanName(name.value, '') || cleanName(readName(), 'Maker');
      if (enterLive({ id: mine.id, credential: mine.links.maker, name: n, maker: true, links: mine.links, as: 'edit' })) { closeModal(); setTimeout(openPanel, 0); }
    } }, 'Go back to my last room') : null;
    showModal('Start a room', h('div', {},
      note('Everyone you invite edits this board with you, live. Each person hears it on their own speakers; no audio is sent. Your sample files, keys and settings never leave your browser.'),
      note('You get two links: one to edit, one to only watch. The room is deleted 24 hours after the last person leaves.'),
      h('label', { class: 'room-field' }, 'Your name', name), ...(box ? [box] : []), msg,
      h('div', { class: 'modal-btns' }, start, ...(rejoin ? [rejoin] : []), h('button', { class: 'btn ghost', type: 'button', onclick: closeModal }, 'Cancel'))));
    name.focus();
  }

  // opened from a link: nothing happens until the person chooses
  function joinDialog(room, role) {
    const name = nameBox(), watching = role === 'watch';
    const go = () => { const n = cleanName(name.value, ''); if (!n) return name.focus(); if (!enter(room, n, role, false)) return; closeModal(); };
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    const decline = () => { history.replaceState(null, '', location.pathname + '?rooms=local'); closeModal(); };
    showModal('Join this room?', h('div', {},
      note(watching ? 'This link lets you watch and see everyone\'s pointers. You cannot change the board.' : 'This link lets you edit the board together with the others.'),
      note(watching ? 'Rehearsal: this tab shows the room\'s board and cannot change it. Your current board goes to Undo.' : 'Rehearsal: the board is shared with tabs of this browser only. Your current board goes to Undo (leave the room and press Undo to get it back). The first tab of the room is the stand-in for the server: if it closes, the room ends.'),
      h('label', { class: 'room-field' }, 'Your name', name),
      h('div', { class: 'modal-btns' }, h('button', { class: 'btn', id: 'room-join', type: 'button', onclick: go }, 'Join'), h('button', { class: 'btn ghost', type: 'button', onclick: decline }, 'No thanks'))));
    name.focus();
  }

  function joinLiveDialog(id, key, as) {
    const name = nameBox(true), watching = as === 'watch', keep = h('input', { type: 'checkbox', id: 'room-keep', checked: 'true' });
    const go = () => {
      const n = cleanName(name.value, '') || 'Guest';   // optional: the Join button always does something
      if (keep.checked) { try { const own = store.graph; if (own?.nodes?.length) storage.putSave('My board, ' + new Date().toLocaleDateString([], { day: 'numeric', month: 'short' }), own); } catch { /* the board still goes to Undo */ } }
      if (!enterLive({ id, credential: key, name: n, maker: false, links: watching ? { watch: key } : { edit: key }, as })) return;
      closeModal(); clearHash();
    };
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    const decline = () => { clearHash(); closeModal(); };
    showModal('Join this room?', h('div', {},
      note(watching ? 'This link lets you watch and listen, and see everyone\'s pointers. You cannot change the board. Each person hears it on their own speakers.' : 'This link lets you edit the board together with the others. Each person hears it on their own speakers.'),
      note('Your current board goes to Undo, and leaving the room offers to bring it back. Your sample files, keys and settings never leave your browser.'),
      h('label', { class: 'room-field' }, 'Your name', name),
      h('label', { class: 'room-field room-keep' }, keep, ' Keep my current board as a save'),
      h('div', { class: 'modal-btns' }, h('button', { class: 'btn', id: 'room-join', type: 'button', onclick: go }, 'Join'), h('button', { class: 'btn ghost', type: 'button', onclick: decline }, 'No thanks'))));
    name.focus();
  }

  button.addEventListener('click', () => (panel ? closePanel() : openPanel()));
  window.addEventListener('resize', () => { if (panel) openPanel(); });
  paintButton();

  // the address says which room, if any
  const q = new URLSearchParams(location.search), room = q.get('room'), join = q.get('join'), hp = hashParams();
  if (rehearsal()) { if (room && /^[a-z0-9]{6,20}$/.test(room) && (join === 'edit' || join === 'watch')) queueMicrotask(() => joinDialog(room, join)); }
  else {
    // a pasted link that differs from the open address only after the # does not reload the page, so the address is read again when it changes
    const fromAddress = () => { const p = hashParams(); if (session || !/^[0-9a-f]{32}$/.test(p.get('room') || '') || !/^[0-9a-f]{32}$/.test(p.get('k') || '')) return; joinLiveDialog(p.get('room'), p.get('k'), p.get('as') === 'watch' ? 'watch' : 'edit'); };
    window.addEventListener('hashchange', fromAddress);
    queueMicrotask(fromAddress);
  }

  return {
    button, leave,
    get session() { return session; },
    get inRoom() { return !!session; },
    get canUndo() { return !!session?.sync.canUndo; }, get canRedo() { return !!session?.sync.canRedo; },
    undo: () => session?.sync.undo(), redo: () => session?.sync.redo(),
  };
}
