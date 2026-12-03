// Rooms (G2), REHEARSAL: the board itself shared between tabs of one browser. The tab that made the room stands in for the server: it holds the authoritative board
// (createRoomCore from src/roomops.js, the same rules a real server will use) and answers every change; the other tabs send their changes to it and replay what it says.
// So everything a person sees (confirmed board plus my pending changes, per-person undo, watch-only) is the real client behaviour; only the transport and the host are stand-ins.
// If the host's tab closes the room ends: a real server does not have that limit. See docs/design-rooms.md sections 5 to 7 and 16.
import { diffGraph, applyOps, createSync, createRoomCore, guardedInverse, checkOps, settle } from './roomops.js';
import { storage } from './store.js';

const clone = (g) => JSON.parse(JSON.stringify(g));

// store: the board store (update, subscribe, graph, sync). transport: { send, onmessage }. me, peers: from src/cursors.js (the same identity the pointers use).
// host: true for the tab that made the room. notify(text): a short message for the person. onHostGone(): the host left.
export function startRoomSync({ store, transport, me, peers, host, role: startRole, own = false, notify = () => {}, onChange = () => {}, onHostGone = () => {} }) {
  let role = startRole;   // a joiner learns its role from the server's welcome (setRole)
  let core = host ? createRoomCore(store.graph) : null;
  let sync = host ? createSync(core.graph, 0) : null;   // a joiner makes its own when the welcome arrives
  let hostId = host ? me : null;
  let prev = store.graph, applying = false, n = 0, alive = true, held = false;
  const undoStack = [], redoStack = [], meta = new Map();   // meta: opId -> { kind: 'edit' | 'undo' | 'redo', group }
  const outcomes = new Map(), maxSeq = new Map();            // the host's memory of answers, so a message sent twice is answered twice and applied once (0019 F2)
  const GROUP_MS = 700;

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
    opId = String(opId).slice(0, 80);
    const key = by + '|' + opId, seq = Number(opId.split(':').pop());
    if (outcomes.has(key)) { say({ ...outcomes.get(key) }); return; }   // the same message again: the first answer, not a second run
    if (Number.isFinite(seq) && seq <= (maxSeq.get(by) ?? 0)) {        // older than what was answered and no longer remembered: say so, never run it as new work
      const late = { t: 'applied', by, opId, ok: false, resync: true, reason: 'that change arrived too late to be checked, so it was not applied; your screen is being refreshed', rev: core.rev, applied: [], dropped: [] };
      say(late); handleApplied(late); return;
    }
    if (Number.isFinite(seq)) maxSeq.set(by, seq);
    const who = by === me ? { role } : peers.all().find((p) => p.id === by);
    let res;
    if (!who) res = { ok: false, reason: 'you are not in this room' };
    else if (who.role === 'watch') res = { ok: false, reason: 'you are watching: changes are not accepted' };
    else res = core.receive(ops);
    const msg = { t: 'applied', by, opId, ok: !!res.ok, reason: res.reason || '', rev: core.rev, applied: res.applied || [], dropped: res.dropped || [] };
    outcomes.set(key, msg); if (outcomes.size > 300) outcomes.delete(outcomes.keys().next().value);
    say(msg); handleApplied(msg);   // the host is a client too: it hears itself directly
  }

  // ---- every tab: what the host says happened ----
  function handleApplied(m) {
    if (!sync) return;
    if (m.by === me) {
      if (!m.ok) { sync.reject(m.opId); meta.delete(m.opId); if (m.resync) need(); else notify('That change was not accepted: ' + m.reason); show(); onChange(); return; }
      const before = clone(sync.confirmed), r = sync.ack(m.opId, m.applied, m.rev), info = meta.get(m.opId) || { kind: 'edit' }, kind = info.kind; meta.delete(m.opId);
      if (r === 'gap') { need(); return; }
      if (r !== 'gap' && m.dropped && m.dropped.length && kind !== 'edit') notify(m.dropped[0].charAt(0).toUpperCase() + m.dropped[0].slice(1) + '.');
      if (r === 'apply' && m.applied.length) {
        const at = Date.now(), entry = { applied: m.applied, before, group: info.group || null, at };
        const top = undoStack[undoStack.length - 1];
        if (kind === 'undo') redoStack.push(entry);
        else if (kind === 'redo') undoStack.push(entry);
        else if (info.group && top && top.group === info.group && at - top.at < GROUP_MS) { top.applied = top.applied.concat(m.applied); top.at = at; redoStack.length = 0; }   // one drag is one undo step (0019 F6)
        else { undoStack.push(entry); redoStack.length = 0; }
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

  // Only the host speaks for the board. A welcome or an answer from anybody else is ignored, and what the host sends is checked before it is believed (0019 F4).
  // Rehearsal limit: the first welcome a joiner gets from a non-watcher is taken as the host; a real server is bound to the connection instead.
  const shapeOk = (m) => Number.isInteger(m.rev) && m.rev >= 0 && typeof m.by === 'string' && m.by.length < 80 && typeof m.opId === 'string' && m.opId.length < 90 && Array.isArray(m.applied) && (!m.applied.length || !checkOps(m.applied));
  transport.onmessage((m) => {
    if (!alive || !m || typeof m !== 'object' || typeof m.from !== 'string' || m.from === me) return;
    if (m.t === 'sync?' && core) say({ t: 'welcome', to: m.from, graph: core.graph, rev: core.rev });
    else if (m.t === 'welcome' && m.to === me) {
      if (host) return;                                                   // the host never takes a board from anybody
      if (hostId && m.from !== hostId) return;                            // somebody other than the host
      if (!hostId) { const p = peers.all().find((q) => q.id === m.from); if (p && p.role === 'watch') return; }
      let g; if (!Number.isInteger(m.rev) || m.rev < 0) return; try { g = settle(m.graph); } catch { return; }   // a malformed board changes nothing
      if (!sync) {   // first welcome: join. The person's own board is saved on its own first and goes to Undo (one step), the room's board takes its place
        hostId = m.from;
        if (own) {   // the maker's own board is the room's board: nothing to save or replace; anything changed since it was sent goes out as an ordinary change
          sync = createSync(g, m.rev); prev = g;
          const ops = diffGraph(g, store.graph); prev = store.graph;
          if (ops.length) send(me + ':' + (++n), ops, 'edit');
          onChange(); return;
        }
        try { storage.putPersonal(store.graph); store.holdSaves?.(true); held = true; } catch { /* storage blocked: Undo still has it */ }
        sync = createSync(g, m.rev);
        applying = true; try { store.replace(g, 'joined a room'); } finally { applying = false; }
        prev = store.graph; onChange();
      } else {       // a resync: my pending changes stay pending and go out again under the same ids; the host answers a repeat with its first answer
        const pend = sync.replaceConfirmed(g, m.rev);
        if (pend === null) return;                                        // an older welcome than what this screen has seen
        for (const q of pend) say({ t: 'submit', opId: q.opId, ops: q.ops });
        show(); onChange();
      }
    } else if (m.t === 'submit' && core) handleSubmit(m.from, String(m.opId), m.ops);
    else if (m.t === 'applied') { if (m.from === hostId && shapeOk(m)) handleApplied(m); }
    else if (m.t === 'bye' && m.from === hostId && !host) { alive = false; onHostGone(); }
  });

  // ---- my own changes ----
  const send = (opId, ops, kind, group = null) => {
    meta.set(opId, { kind, group });
    sync.local(opId, ops);
    if (host) handleSubmit(me, opId, ops); else say({ t: 'submit', opId, ops });
  };
  const unsub = store.subscribe((g, info) => {
    if (applying || (info && info.remote) || !sync) return;
    const ops = diffGraph(prev, g);
    prev = g;
    if (!ops.length) return;
    send(me + ':' + (++n), ops, 'edit', (info && info.coalesce) || null);
    onChange();
  });

  // a person who is watching cannot change the board: the store refuses (the server refuses too, this is for the screen)
  const kept = {};
  let wrapped = false, told = false;
  const refuse = () => { if (!told) { told = true; notify('You are watching: ask for an edit link to change the board.'); setTimeout(() => { told = false; }, 4000); } return []; };
  function setRole(r) {
    role = r === 'watch' ? 'watch' : 'edit';
    if (role === 'watch' && !wrapped) {
      wrapped = true;
      for (const k of ['update', 'amend', 'replace']) { kept[k] = store[k]; store[k] = (...a) => (applying ? kept[k].apply(store, a) : refuse()); }
      for (const k of ['undo', 'redo']) { kept[k] = store[k]; store[k] = () => { refuse(); return false; }; }
    } else if (role !== 'watch' && wrapped) { wrapped = false; for (const k of Object.keys(kept)) { store[k] = kept[k]; delete kept[k]; } }
  }
  setRole(role);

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
    get joined() { return !host && !own && !!sync; },
    setRole,
    get ready() { return !!sync; },
    get canUndo() { return undoStack.length > 0; },
    get canRedo() { return redoStack.length > 0; },
    get rev() { return sync ? sync.rev : null; },
    get pending() { return sync ? sync.pending.length : 0; },
    undo: () => invert(undoStack, redoStack, 'undo'),
    redo: () => invert(redoStack, undoStack, 'redo'),
    stop() {
      alive = false; unsub();
      if (held) { try { store.holdSaves?.(false); } catch { /* ignore */ } held = false; }
      for (const k of Object.keys(kept)) store[k] = kept[k];
      wrapped = false;
      try { transport.close?.(); } catch { /* ignore */ }
    },
  };
}
