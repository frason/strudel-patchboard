// Rooms (G2), the part a person sees: the Room button and pill, the Start dialog, the panel with the two links and the people, and the Join dialog.
// See docs/design-rooms-experience.md. REHEARSAL: there is no server yet. A "room" is a channel between tabs of this one browser, and only pointers
// travel (src/cursors.js). The button is hidden unless the address has ?rooms. The links are real in shape (room id, role) but only work in this browser.
import { h } from './board.js';
import { startCursors, fakeRoomTransport } from './cursors.js';
import { startRoomSync } from './roomsync.js';
import { cleanName, MAX_PEOPLE } from './presence.js';

const NAME_KEY = 'pb.room.name';
const readName = () => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } };
const saveName = (n) => { try { localStorage.setItem(NAME_KEY, n); } catch { /* private window: the name is just not remembered */ } };
const newRoomId = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
const linkFor = (room, role) => `${location.origin}${location.pathname}?rooms=1&room=${room}&join=${role}`;

export const roomsEnabled = () => new URLSearchParams(location.search).has('rooms');

export function createRoomUI({ board, store, showModal, closeModal, notify = () => {}, onUndoChange = () => {}, onLeft = () => {} }) {
  const dot = h('span', { class: 'room-dot', 'aria-hidden': 'true' });
  const label = h('span', { class: 'room-label' }, 'Room');
  const button = h('button', { class: 'btn room-btn', id: 'room-btn', type: 'button', 'aria-haspopup': 'dialog', title: 'Work on this board with other people' }, dot, label);
  let session = null;   // { room, cursors, maker, watching }
  let panel = null;

  const closePanel = () => { panel?.remove(); panel = null; button.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc, true); };
  const outside = (e) => { if (panel && !panel.contains(e.target) && !button.contains(e.target)) closePanel(); };
  const esc = (e) => { if (e.key === 'Escape') { closePanel(); button.focus(); } };

  function paintButton() {
    const n = session ? session.cursors.peers.size + 1 : 0;
    button.classList.toggle('in-room', !!session);
    button.classList.toggle('watching', !!session?.watching);
    label.textContent = session ? (session.watching ? `Watching · ${n} here` : `${n} here`) : 'Room';
    button.title = session ? 'The room: links, who is here, leave' : 'Work on this board with other people';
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
    const rows = [{ name: session.cursors.name, color: null, role: session.cursors.role, me: true }, ...session.cursors.peers.all().map((p) => ({ name: p.name, color: p.color, role: p.role, me: false }))];
    rows.sort((a, b) => (a.role === 'watch') - (b.role === 'watch'));   // editors first, watchers after
    return h('ul', { class: 'room-people' }, ...rows.map((r) => h('li', {},
      h('span', { class: 'room-pdot', style: r.color ? `background:${r.color}` : '' }),
      h('span', { class: 'room-pname' }, r.name + (r.me ? ' (you)' : '')),
      h('span', { class: 'room-prole' }, r.role === 'watch' ? 'watching' : 'editing'))));
  }

  function openPanel() {
    if (!session) return startDialog();
    closePanel();
    const body = [];
    if (!session.watching) body.push(copyRow('Edit link', 'People with this link can change the board. Anyone who gets it can edit.', linkFor(session.room, 'edit')));
    body.push(copyRow('Watch link', 'People with this link can watch, not change.', linkFor(session.room, 'watch')));
    body.push(h('div', { class: 'room-h' }, `People here (${session.cursors.peers.size + 1} of ${MAX_PEOPLE})`), peopleList());
    body.push(h('div', { class: 'room-btns' },
      h('button', { class: 'btn', type: 'button', id: 'room-leave', onclick: () => { leave(); } }, 'Leave room')));
    body.push(h('p', { class: 'room-foot' }, 'Rehearsal: there is no server yet. The board and pointers are shared between tabs of this browser; the tab that made the room stands in for the server.'));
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
  function leave() {
    closePanel();
    const joined = !!session?.sync.joined;
    session?.sync.stop();
    session?.cursors.stop();
    session = null;
    if (joined) onLeft({ joined });   // the person's own board was saved when they joined: main offers to bring it back
    paintButton(); onUndoChange();
    if (new URLSearchParams(location.search).has('room')) history.replaceState(null, '', location.pathname + '?rooms=1');   // the address no longer points at the room
  }

  function nameBox() { const i = h('input', { class: 'txt', id: 'room-name', maxlength: '24', placeholder: 'Your name', value: readName(), 'aria-label': 'Your name', spellcheck: 'false' }); i.addEventListener('keydown', (e) => e.stopPropagation()); return i; }
  const note = (t) => h('p', { class: 'imp-hint' }, t);

  function startDialog() {
    const name = nameBox();
    const go = () => { const n = cleanName(name.value, ''); if (!n) return name.focus(); const room = newRoomId(); if (!enter(room, n, 'edit', true)) return; closeModal(); setTimeout(openPanel, 0); };   // after the window has gone and its focus has moved back: opening at once was lost to that
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    showModal('Start a room', h('div', {},
      note('Everyone you invite edits this board with you, live. Each person hears it on their own speakers; no audio is sent. Your sample files, keys and settings never leave your browser.'),
      note('Rehearsal: nothing is sent to a server yet. The board and the pointers are shared between tabs of this browser, so you can see how a room feels. Keep this tab open: it stands in for the server.'),
      h('label', { class: 'room-field' }, 'Your name', name),
      h('div', { class: 'modal-btns' }, h('button', { class: 'btn', id: 'room-start', type: 'button', onclick: go }, 'Start room'), h('button', { class: 'btn ghost', type: 'button', onclick: closeModal }, 'Cancel'))));
    name.focus();
  }

  // opened from a link: nothing happens until the person chooses
  function joinDialog(room, role) {
    const name = nameBox(), watching = role === 'watch';
    const go = () => { const n = cleanName(name.value, ''); if (!n) return name.focus(); if (!enter(room, n, role, false)) return; closeModal(); };
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    const decline = () => { history.replaceState(null, '', location.pathname + '?rooms=1'); closeModal(); };
    showModal('Join this room?', h('div', {},
      note(watching ? 'This link lets you watch and see everyone\'s pointers. You cannot change the board.' : 'This link lets you edit the board together with the others.'),
      note(watching ? 'Rehearsal: this tab shows the room\'s board and cannot change it. Your current board goes to Undo.' : 'Rehearsal: the board is shared with tabs of this browser only. Your current board goes to Undo (leave the room and press Undo to get it back). The first tab of the room is the stand-in for the server: if it closes, the room ends.'),
      h('label', { class: 'room-field' }, 'Your name', name),
      h('div', { class: 'modal-btns' }, h('button', { class: 'btn', id: 'room-join', type: 'button', onclick: go }, 'Join'), h('button', { class: 'btn ghost', type: 'button', onclick: decline }, 'No thanks'))));
    name.focus();
  }

  button.addEventListener('click', () => (panel ? closePanel() : openPanel()));
  window.addEventListener('resize', () => { if (panel) openPanel(); });
  paintButton();

  // the address says which room, if any
  const q = new URLSearchParams(location.search), room = q.get('room'), join = q.get('join');
  if (room && /^[a-z0-9]{6,20}$/.test(room) && (join === 'edit' || join === 'watch')) queueMicrotask(() => joinDialog(room, join));

  return {
    button, leave,
    get session() { return session; },
    get inRoom() { return !!session; },
    get canUndo() { return !!session?.sync.canUndo; }, get canRedo() { return !!session?.sync.canRedo; },
    undo: () => session?.sync.undo(), redo: () => session?.sync.redo(),
  };
}
