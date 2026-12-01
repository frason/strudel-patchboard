// Rooms (G2), REHEARSAL: the board itself shared between tabs of one browser. The tab that made the room stands in for the server: it holds the authoritative board
// (createRoomCore from src/roomops.js, the same rules a real server will use) and answers every change; the other tabs send their changes to it and replay what it says.
// So everything a person sees (confirmed board plus my pending changes, per-person undo, watch-only) is the real client behaviour; only the transport and the host are stand-ins.
// If the host's tab closes the room ends: a real server does not have that limit. See docs/design-rooms.md sections 5 to 7 and 16.
import { diffGraph, applyOps, createSync, createRoomCore, guardedInverse } from './roomops.js';

const clone = (g) => JSON.parse(JSON.stringify(g));

// store: the board store (update, subscribe, graph, sync). transport: { send, onmessage }. me, peers: from src/cursors.js (the same identity the pointers use).
// host: true for the tab that made the room. notify(text): a short message for the person. onHostGone(): the host left.
export function startRoomSync({ store, transport, me, peers, host, role, notify = () => {}, onChange = () => {}, onHostGone = () => {} }) {
  const watching = role === 'watch';
  let core = host ? createRoomCore(store.graph) : null;
  let sync = host ? createSync(core.graph, 0) : null;   // a joiner makes its own when the welcome arrives
  let hostId = host ? me : null;
  let prev = store.graph, applying = false, n = 0, alive = true;
  const undoStack = [], redoStack = [], meta = new Map();   // meta: opId -> 'edit' | 'undo' | 'redo'

  const say = (m) => { try { transport.send({ ...m, from: me }); } catch { /* channel closed */ } };
  // the screen shows the confirmed board with my pending changes on top; remote changes never count as mine and never join an undo stack
  const show = () => {
    if (!sync) return;
    applying = true;
    try { store.sync(sync.view(), 'room'); } finally { applying = false; }
    prev = store.graph;
  };

  // ---- the host's side: one authority ----
  function handleSubmit(by, opId, ops) {
    if (!core) return;
    const who = by === me ? { role } : peers.all().find((p) => p.id === by);
    let res;
    if (!who) res = { ok: false, reason: 'you are not in this room' };
    else if (who.role === 'watch') res = { ok: false, reason: 'you are watching: changes are not accepted' };
    else res = core.receive(ops);
    const msg = { t: 'applied', by, opId, ok: !!res.ok, reason: res.reason || '', rev: core.rev, applied: res.applied || [], dropped: res.dropped || [] };
    say(msg); handleApplied(msg);   // the host is a client too: it hears itself directly
  }

  // ---- every tab: what the host says happened ----
  function handleApplied(m) {
    if (!sync) return;
    if (m.by === me) {
      if (!m.ok) { sync.reject(m.opId); meta.delete(m.opId); notify('That change was not accepted: ' + m.reason); show(); onChange(); return; }
      const before = clone(sync.confirmed), r = sync.ack(m.opId, m.applied, m.rev), kind = meta.get(m.opId) || 'edit'; meta.delete(m.opId);
      if (r === 'gap') { need(); return; }
      if (r === 'apply' && m.applied.length) {
        const entry = { applied: m.applied, before };
        if (kind === 'undo') redoStack.push(entry); else if (kind === 'redo') undoStack.push(entry); else { undoStack.push(entry); redoStack.length = 0; }
        if (undoStack.length > 100) undoStack.shift();
      }
      show(); onChange(); return;
    }
    if (!m.ok || !m.applied.length) return;
    const r = sync.remote(m.applied, m.rev);
    if (r === 'gap') { need(); return; }
    show(); onChange();
  }

  const need = () => say({ t: 'sync?' });   // I missed something: ask the host for the whole board again

  transport.onmessage((m) => {
    if (!alive || !m || typeof m !== 'object' || typeof m.from !== 'string' || m.from === me) return;
    if (m.t === 'sync?' && core) say({ t: 'welcome', to: m.from, graph: core.graph, rev: core.rev });
    else if (m.t === 'welcome' && m.to === me) {
      hostId = m.from;
      if (!sync) {   // first welcome: join. The person's own board goes to Undo (one step), the room's board takes its place
        sync = createSync(m.graph, m.rev);
        applying = true; try { store.replace(m.graph, 'joined a room'); } finally { applying = false; }
        prev = store.graph; onChange();
      } else {       // a resync: the pending changes come back to me instead of being replayed or dropped silently
        const held = sync.replaceConfirmed(m.graph, m.rev);
        if (held.length) notify(held.length === 1 ? 'One of your changes was not sent when the connection broke and was dropped.' : `${held.length} of your changes were not sent when the connection broke and were dropped.`);
        show(); onChange();
      }
    } else if (m.t === 'submit' && core) handleSubmit(m.from, String(m.opId), m.ops);
    else if (m.t === 'applied') handleApplied(m);
    else if (m.t === 'bye' && m.from === hostId && !host) { alive = false; onHostGone(); }
  });

  // ---- my own changes ----
  const send = (opId, ops, kind) => {
    meta.set(opId, kind);
    sync.local(opId, ops);
    if (host) handleSubmit(me, opId, ops); else say({ t: 'submit', opId, ops });
  };
  const unsub = store.subscribe((g, info) => {
    if (applying || (info && info.remote) || !sync) return;
    const ops = diffGraph(prev, g);
    prev = g;
    if (!ops.length) return;
    send(me + ':' + (++n), ops, 'edit');
    onChange();
  });

  // a person who is watching cannot change the board: the store refuses (the host refuses too, this is for the screen)
  const kept = {};
  if (watching) {
    let told = false;
    const refuse = () => { if (!told) { told = true; notify('You are watching: ask for an edit link to change the board.'); setTimeout(() => { told = false; }, 4000); } return []; };
    for (const k of ['update', 'amend', 'replace']) { kept[k] = store[k]; store[k] = (...a) => (applying ? kept[k].apply(store, a) : refuse()); }
    for (const k of ['undo', 'redo']) { kept[k] = store[k]; store[k] = () => { refuse(); return false; }; }
  }

  // per-person undo: the inverse of my own last change, leaving alone whatever somebody else changed since
  const invert = (from, to, kind) => {
    const entry = from.pop(); if (!entry) return false;
    const r = guardedInverse(entry.applied, entry.before, store.graph);
    if (r.skipped.length) notify(r.skipped[0].charAt(0).toUpperCase() + r.skipped[0].slice(1) + ', so that part was left.');
    if (!r.ops.length) { onChange(); return false; }
    const g = applyOps(store.graph, r.ops).graph;
    applying = true; try { store.sync(g, kind); } finally { applying = false; }
    prev = store.graph;
    send(me + ':' + (++n), r.ops, kind);
    onChange();
    return true;
  };

  if (!host) need();   // a joiner asks for the board

  return {
    get host() { return host; },
    get ready() { return !!sync; },
    get canUndo() { return undoStack.length > 0; },
    get canRedo() { return redoStack.length > 0; },
    get rev() { return sync ? sync.rev : null; },
    get pending() { return sync ? sync.pending.length : 0; },
    undo: () => invert(undoStack, redoStack, 'undo'),
    redo: () => invert(redoStack, undoStack, 'redo'),
    stop() {
      alive = false; unsub();
      for (const k of Object.keys(kept)) store[k] = kept[k];
      try { transport.close?.(); } catch { /* ignore */ }
    },
  };
}
