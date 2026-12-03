// Rooms (G2) phase 3: the real connection. One WebSocket to the rooms server (worker/index.js), made to look like the transport src/roomsync.js already speaks, so the pending
// changes, per-person undo and watch-only behaviour that were rehearsed between tabs are the same code that now runs against the server. See docs/design-rooms.md sections 6 and 7.
//
//   const sock = createRoomSocket({ url, credential, name, ...callbacks })
//   sock.transport   what startRoomSync takes (send, onmessage, close); the server is the host
//   sock.presence    what startCursors takes: other people arrive and leave with the server's people list, pointers come from its presence messages
//   sock.sendPointer({x, y, editing})   my pointer (the server throttles too)
//   sock.raw(m)      a protocol message of the UI's own (reset, delete)
//   sock.state       'connecting' | 'live' | 'reconnecting' | 'offline' | 'closed'
//
// What it does on its own: says hello with a fresh tab id each time, asks again with backoff when the line drops (the board keeps working and pending changes are sent again on
// return, since a fresh welcome carries the whole board), gives up quickly when it has never got in (a room that is gone looks like a socket that closes), and for the maker
// reconnects by itself after a reset of the links. Nothing here knows how a link is made: the credential is just handed to the server.
const rid = () => Math.random().toString(36).slice(2, 10);

export const WAIT = [1000, 2000, 4000, 8000, 15000];   // between tries
export const OFFLINE_AFTER_MS = 30000;                 // "Offline" instead of "Reconnecting"
export const HELLO_DEADLINE_MS = 15000;                // an open socket that has not been welcomed by then is dropped and tried again
export const GIVE_UP_TRIES = 3;                        // never been in: the room is gone, or the link was reset

export function createRoomSocket({ url, credential, name, makeSocket = (u) => new WebSocket(u), wait = (f, ms) => setTimeout(f, ms), now = () => Date.now(), jitter = () => Math.random(),
  onState = () => {}, onPeople = () => {}, onWelcome = () => {}, onReset = () => {}, onClosed = () => {}, onError = () => {}, onTooMany = () => {} } = {}) {
  const me = 'u' + rid();         // what src/roomsync.js calls this person
  const tab = 't' + rid();        // opIds start with this so two tabs never clash
  let ws = null, clientId = '', state = 'connecting', final = false, welcomed = false, everIn = false, tries = 0, attempt = 0, resetting = false, lostAt = 0, lastRev = 0, sentSeq = 0, role = 'edit', maker = false, cred = credential, timer = null, helloTimer = null;
  const handlers = [], pointerFns = [];
  const known = new Map();       // clientId -> person, to turn the people list into arrivals and departures
  const setState = (s) => { if (state !== s) { state = s; try { onState(s); } catch { /* the screen */ } } };
  const emit = (m) => { for (const f of handlers) { try { f({ ...m, from: 'server' }); } catch { /* one listener must not stop the rest */ } } };
  const tell = (m) => { for (const f of pointerFns) { try { f(m); } catch { /* ignore */ } } };

  function people(list) {
    const now_ = new Map();
    for (const p of Array.isArray(list) ? list : []) if (p && typeof p.clientId === 'string' && p.clientId !== clientId) now_.set(p.clientId, p);
    for (const [id] of known) if (!now_.has(id)) { known.delete(id); tell({ t: 'bye', from: id }); }
    for (const [id, p] of now_) { const had = known.get(id); known.set(id, p); if (!had || had.name !== p.name || had.role !== p.role) tell({ t: 'hello', from: id, name: p.name, role: p.role }); }
    try { onPeople(list); } catch { /* the screen */ }
  }

  function handle(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'welcome') {
      clearTimeout(helloTimer); welcomed = everIn = true; tries = 0; attempt = 0; lostAt = 0; role = m.role === 'watch' ? 'watch' : 'edit'; maker = !!m.maker; lastRev = Number.isInteger(m.rev) ? m.rev : 0;
      setState('live'); people(m.people);
      try { onWelcome({ role, maker, limits: m.limits || {} }); } catch { /* the screen */ }
      emit({ t: 'welcome', to: me, graph: m.graph, rev: m.rev });
    } else if (m.t === 'people') people(m.people);
    else if (m.t === 'ops') {
      if (Number.isInteger(m.rev)) lastRev = m.rev;
      emit({ t: 'applied', by: String(m.from || 'someone'), opId: 'r' + m.rev, ok: true, reason: '', rev: m.rev, applied: m.applied || [], dropped: [] });
    } else if (m.t === 'ack') {
      if (Number.isInteger(m.rev)) lastRev = m.rev;
      const ok = !m.reject;
      if (!ok && /too many/.test(String(m.reject))) { try { onTooMany(); } catch { /* the screen */ } }
      emit({ t: 'applied', by: me, opId: String(m.opId || ''), ok, resync: !!m.resync, reason: String(m.reject || ''), rev: lastRev, applied: ok ? m.applied || [] : [], dropped: ok ? m.dropped || [] : [] });
    } else if (m.t === 'presence') {
      if (typeof m.from === 'string' && m.from !== clientId) tell({ t: 'move', from: m.from, name: known.get(m.from)?.name, role: known.get(m.from)?.role, p: m.data });
    } else if (m.t === 'reset') { resetting = true; try { onReset(m.links || {}); } catch { /* the screen */ } }
    else if (m.t === 'error') { try { onError(String(m.why || 'that did not work')); } catch { /* the screen */ } }
    else if (m.t === 'closed') {
      if (resetting && maker) { resetting = false; welcomed = false; again(0); return; }   // the maker is handed the new links and comes straight back
      finish(String(m.why || 'the room closed'));
    }
  }

  function finish(why) { final = true; welcomed = false; clearTimeout(timer); clearTimeout(helloTimer); setState('closed'); try { ws?.close(); } catch { /* gone */ } try { onClosed(why); } catch { /* the screen */ } }

  function again(delay) {
    if (final) return;
    clearTimeout(timer);
    timer = wait(connect, delay);
  }

  function connect() {
    if (final) return;
    clientId = 'c' + rid() + rid();
    let sock;
    try { sock = makeSocket(url); } catch { return lost(); }
    ws = sock;
    sock.onopen = () => { if (sock !== ws) return; try { sock.send(JSON.stringify({ t: 'hello', v: 1, credential: { kind: 'link', value: cred }, name, clientId, tab: me, rev: lastRev, seq: sentSeq })); } catch { /* it will close */ }
      clearTimeout(helloTimer); helloTimer = wait(() => { if (sock === ws && !welcomed && !final) { try { sock.close(); } catch { /* gone */ } lost(); } }, HELLO_DEADLINE_MS); };   // no welcome in time: the line is dead or the room is stuck
    sock.onmessage = (e) => { if (sock !== ws) return; let m; try { m = JSON.parse(e.data); } catch { return; } handle(m); };
    sock.onerror = () => {};
    sock.onclose = (ev) => { if (sock !== ws || final) return; if (ev && ev.code === 1000 && typeof ev.reason === 'string' && ev.reason && welcomed) return finish(ev.reason); lost(); };   // the server ended it on purpose and said why (even if its message was lost): closed, not reconnecting
  }

  function lost() {
    if (final) return;
    const was = welcomed; welcomed = false;
    if (!everIn && ++tries >= GIVE_UP_TRIES) return finish('This room has closed, or the link was reset. Ask the person who invited you for a new one.');
    if (was) { lostAt = now(); attempt = 0; }
    if (lostAt && now() - lostAt > OFFLINE_AFTER_MS) setState('offline'); else setState(everIn ? 'reconnecting' : 'connecting');
    const base = WAIT[Math.min(attempt++, WAIT.length - 1)];
    again(Math.round(base * (1 + jitter() * 0.3)));   // a little spread so a room's worth of people do not all come back at the same instant
  }

  connect();

  const isOpen = () => ws && ws.readyState === 1;
  return {
    me, tab, get state() { return state; }, get everIn() { return everIn; }, get role() { return role; }, get maker() { return maker; }, get clientId() { return clientId; },
    transport: {
      send(m) {
        if (!m || typeof m !== 'object') return;
        if (m.t === 'submit') { if (welcomed && isOpen()) { const q = Number(String(m.opId).split(':').pop()); try { ws.send(JSON.stringify({ t: 'ops', opId: m.opId, ops: m.ops })); if (Number.isSafeInteger(q) && q > sentSeq) sentSeq = q; } catch { /* the line is going: the change is pending and goes again on return */ } } }
        else if (m.t === 'sync?') { if (welcomed) { welcomed = false; try { ws.close(); } catch { /* gone */ } lost(); } }   // I missed something: a new welcome is the whole board again
      },
      onmessage(fn) { handlers.push(fn); },
      close() { /* the owner of this socket closes it with sock.close() */ },
    },
    presence: { send(m) { if (m && m.t === 'move' && m.p) sendPointer(m.p); }, onmessage(fn) { pointerFns.push(fn); }, close() {} },
    sendPointer,
    raw(m) { if (isOpen() && welcomed) { try { ws.send(JSON.stringify(m)); return true; } catch { return false; } } return false; },
    setCredential(c) { cred = c; },
    close() { final = true; clearTimeout(timer); clearTimeout(helloTimer); setState('closed'); try { ws?.close(); } catch { /* gone */ } },
  };

  function sendPointer(p) {
    if (!welcomed || !isOpen()) return;
    try { ws.send(JSON.stringify({ t: 'presence', x: p.x, y: p.y, sel: [], editing: p.editing || null })); } catch { /* it is only a pointer */ }
  }
}
