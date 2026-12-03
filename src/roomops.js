// Rooms (G2), phase 0: the pure part. A change to the board, written as a short list of operations that can be sent, checked, applied in a fixed order, undone for one person
// and replayed on top of a newer board. No network, no DOM. See docs/design-rooms.md (sections 5 to 7) and D54.
//
//   diffGraph(before, after)  -> the operations that turn `before` into `after` (what the room layer sends after every store.update)
//   applyOps(graph, ops)      -> a new graph with the operations applied, and the ones that could not be ({ graph, applied, dropped })
//   checkOps(ops)             -> null, or a plain reason: the shape and size check a server runs on a message BEFORE it applies anything
//   settle(graph)             -> the board as the app itself would keep it (cleanGraph, normalize, validateShape): what a server stores
//   invertOps(ops, before)    -> the operations that undo them; guardedInverse also leaves out what somebody else has changed since
//   createSync(graph)         -> a client's confirmed board plus its own pending operations, replayed on top (section 7)
//   createRoomCore(graph)     -> the server's rule in a few lines, used by the tests and by worker/roomlogic.js later
import { clone, normalize, validateShape, uid } from './graph.js';
import { cleanGraph, LIMITS } from './validate.js';
import { MODULES } from './modules.js';

export const OP_LIMITS = { ops: 500, bytes: 256 * 1024, value: 200 * 1024, key: 64, id: 64 };
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const KEY = /^[A-Za-z0-9_]{1,64}$/;
const BAD_KEY = new Set(['__proto__', 'constructor', 'prototype']);
export const FIELD_KEYS = ['x', 'y', 'w', 'nr', 'collapsed', 'muted', 'alt'];

const same = (a, b) => {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => same(a[k], b[k]));
};
// UTF-8 bytes, not characters: a message is limited by what goes over the wire (0017 F7)
const enc = new TextEncoder();
export const bytesOf = (v) => enc.encode(typeof v === 'string' ? v : JSON.stringify(v)).length;
const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const setOp = (kind, id, key, v) => (v === undefined ? { op: kind, id, key, del: true } : { op: kind, id, key, value: copy(v) });

// ---------- the difference between two boards ----------
export function diffGraph(a, b) {
  const ops = [];
  const an = new Map(a.nodes.map((n) => [n.id, n])), bn = new Map(b.nodes.map((n) => [n.id, n]));
  const aw = new Map(a.wires.map((w) => [w.id, w])), bw = new Map(b.wires.map((w) => [w.id, w]));
  for (const w of a.wires) if (!w.id) throw new Error('every cable needs an id');
  for (const w of b.wires) if (!w.id) throw new Error('every cable needs an id');
  const wireSame = (x, y) => x.from.node === y.from.node && x.from.port === y.from.port && x.to.node === y.to.node && x.to.port === y.to.port;
  // cables first: one that is gone, or changed, then modules that are gone (their other cables go with them)
  for (const w of a.wires) { const n = bw.get(w.id); if (!n || !wireSame(w, n)) if (an.has(w.from.node) && an.has(w.to.node)) ops.push({ op: 'removeWire', id: w.id }); }
  for (const n of a.nodes) if (!bn.has(n.id)) ops.push({ op: 'removeNode', id: n.id });
  for (const n of b.nodes) if (!an.has(n.id)) ops.push({ op: 'addNode', node: copy(n) });
  for (const n of b.nodes) {
    const o = an.get(n.id); if (!o) continue;
    if (o.type !== n.type) { ops.push({ op: 'replaceNode', node: copy(n) }); continue; }
    for (const k of FIELD_KEYS) if (!same(o[k], n[k])) ops.push(setOp('setField', n.id, k, n[k]));
    const keys = new Set([...Object.keys(o.params || {}), ...Object.keys(n.params || {})]);
    for (const k of keys) if (!same((o.params || {})[k], (n.params || {})[k])) ops.push(setOp('setParam', n.id, k, (n.params || {})[k]));
  }
  for (const w of b.wires) { const o = aw.get(w.id); if (!o || !wireSame(o, w)) ops.push({ op: 'addWire', wire: copy(w) }); }
  if (!same(a.groups, b.groups)) ops.push({ op: 'setGroups', groups: copy(b.groups || []) });
  // the order of modules and cables is part of the music (a cut group, a stack): when applying the operations above would not leave them in the order of `b`, say so (0017 F3)
  const r = applyOps(a, ops).graph;
  if (!sameOrder(r, b)) ops.push(orderOp(b));
  return ops;
}
const ids = (list) => list.map((x) => x.id);
const sameOrder = (x, y) => same(ids(x.nodes), ids(y.nodes)) && same(ids(x.wires), ids(y.wires));
const orderOp = (g) => ({ op: 'setOrder', nodes: ids(g.nodes), wires: ids(g.wires) });

// ---------- the shape and size of a message ----------
export function checkOps(ops) {
  if (!Array.isArray(ops)) return 'the changes are not a list';
  if (!ops.length) return 'the list of changes is empty';
  if (ops.length > OP_LIMITS.ops) return `too many changes at once (${ops.length}; the limit is ${OP_LIMITS.ops})`;
  let bytes = 0;
  try { bytes = bytesOf(ops); } catch { return 'the changes cannot be read'; }
  if (bytes > OP_LIMITS.bytes) return 'the changes are too large';
  for (const o of ops) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return 'a change is not an object';
    const idOk = (v) => typeof v === 'string' && ID.test(v);
    if (o.expect !== undefined) {   // an undo says what it expects to find: { is: value } or { none: true } (0019 F3)
      const e = o.expect;
      if (!e || typeof e !== 'object' || Array.isArray(e) || !('is' in e || e.none === true)) return 'a change has an unusable condition';
      if ('is' in e && bytesOf(e.is) > OP_LIMITS.value) return 'a condition is too large';
    }
    switch (o.op) {
      case 'addNode': case 'replaceNode':
        if (!o.node || typeof o.node !== 'object' || !idOk(o.node.id)) return 'a module has no valid id';
        if (typeof o.node.type !== 'string' || !Object.prototype.hasOwnProperty.call(MODULES, o.node.type)) return 'a module has an unknown type';
        if (bytesOf(o.node) > OP_LIMITS.value) return 'a module is too large';
        break;
      case 'removeNode': case 'removeWire': if (!idOk(o.id)) return 'a change names something with no valid id'; break;
      case 'setField': case 'setParam':
        if (!idOk(o.id)) return 'a change names a module with no valid id';
        if (typeof o.key !== 'string' || !KEY.test(o.key) || BAD_KEY.has(o.key)) return 'a change names a setting with an unusable name';
        if (o.op === 'setField' && !FIELD_KEYS.includes(o.key)) return 'a change names a field a module does not have';
        if (!o.del && o.value === undefined) return 'a change has no value';
        if (o.value !== undefined && bytesOf(o.value) > OP_LIMITS.value) return 'a value is too large';
        break;
      case 'addWire':
        if (!o.wire || !idOk(o.wire.id) || !o.wire.from || !o.wire.to || !idOk(o.wire.from.node) || !idOk(o.wire.to.node) || typeof o.wire.from.port !== 'string' || typeof o.wire.to.port !== 'string' || o.wire.to.port.length > 40 || o.wire.from.port.length > 40) return 'a cable is not valid';
        break;
      case 'setGroups':
        if (!Array.isArray(o.groups) || o.groups.length > LIMITS.groups) return 'the groups are not valid';
        break;
      case 'setOrder':
        if (!Array.isArray(o.nodes) || !Array.isArray(o.wires) || o.nodes.length > LIMITS.nodes || o.wires.length > LIMITS.wires || ![...o.nodes, ...o.wires].every(idOk)) return 'the order is not valid';
        break;
      default: return 'an unknown kind of change';
    }
  }
  return null;
}

// ---------- applying them ----------
// Whole-field, last-one-wins; a change that names something that is not there is dropped, not guessed at. The result still goes through settle() on a server.
export function applyOps(graph, ops) {
  const g = clone(graph), applied = [], dropped = [];
  const node = (id) => g.nodes.find((n) => n.id === id);
  const drop = (op, why) => dropped.push({ op, why });
  for (const o of ops) {
    switch (o.op) {
      case 'addNode':
        if (node(o.node.id)) drop(o, 'a module with that id exists');
        else if (g.nodes.length >= LIMITS.nodes) drop(o, 'too many modules');
        else { g.nodes.push(copy(o.node)); applied.push(o); }
        break;
      case 'removeNode':
        if (!node(o.id)) drop(o, 'already gone');
        else { g.nodes = g.nodes.filter((n) => n.id !== o.id); g.wires = g.wires.filter((w) => w.from.node !== o.id && w.to.node !== o.id); applied.push(o); }
        break;
      case 'replaceNode': {
        const i = g.nodes.findIndex((n) => n.id === o.node.id);
        if (i < 0) drop(o, 'that module is gone'); else { g.nodes[i] = copy(o.node); applied.push(o); }
        break;
      }
      case 'setField': case 'setParam': {
        const n = node(o.id);
        if (!n) { drop(o, 'that module is gone'); break; }
        const target = o.op === 'setField' ? n : (n.params = n.params || {});
        if (o.del) delete target[o.key]; else target[o.key] = copy(o.value);
        applied.push(o);
        break;
      }
      case 'addWire':
        if (g.wires.some((w) => w.id === o.wire.id)) drop(o, 'a cable with that id exists');
        else if (!node(o.wire.from.node) || !node(o.wire.to.node)) drop(o, 'an end of the cable is gone');
        else if (g.wires.length >= LIMITS.wires) drop(o, 'too many cables');
        else { g.wires.push(copy(o.wire)); applied.push(o); }
        break;
      case 'removeWire':
        if (!g.wires.some((w) => w.id === o.id)) drop(o, 'already gone');
        else { g.wires = g.wires.filter((w) => w.id !== o.id); applied.push(o); }
        break;
      case 'setGroups':
        if (o.groups.length) g.groups = copy(o.groups); else delete g.groups;
        applied.push(o);
        break;
      case 'setOrder': {   // the listed modules and cables go in that order; anything not listed (somebody's newer work) keeps its place after them
        const sort = (list, order) => { const at = new Map(order.map((id, i) => [id, i])); const listed = list.filter((x) => at.has(x.id)).sort((p, q) => at.get(p.id) - at.get(q.id)); return [...listed, ...list.filter((x) => !at.has(x.id))]; };
        g.nodes = sort(g.nodes, o.nodes); g.wires = sort(g.wires, o.wires); applied.push(o);
        break;
      }
      default: drop(o, 'unknown');
    }
  }
  return { graph: g, applied, dropped };
}

// The board as the app keeps it: rebuilt from the module specifications, bad cables removed, and checked. Throws when it cannot be kept.
export function settle(graph) {
  const c = cleanGraph(clone(graph));
  normalize(c);
  c.wires.forEach((w) => { if (!w.id) w.id = uid('w'); });
  const out = JSON.parse(JSON.stringify(c));   // a plain copy: cleanGraph's result carries hidden fields that validateShape would try to set again
  validateShape(out);
  // the whole board, as it would be stored and sent in a welcome: the same size a shared board may have, whatever the size of each change (0017 F1)
  if (bytesOf({ nodes: out.nodes, wires: out.wires, groups: out.groups || [] }) > LIMITS.bytes) throw new Error('the board would be larger than a board may be (' + Math.round(LIMITS.bytes / 1000) + ' KB)');
  return JSON.parse(JSON.stringify(out));
}

// ---------- undo for one person ----------
// The operations that put back what `ops` changed, last first. `before` is the board the operations were applied to.
export function invertOps(ops, before) {
  const g = clone(before), inv = [];
  const node = (id) => g.nodes.find((n) => n.id === id);
  for (const o of ops) {
    switch (o.op) {
      case 'addNode': inv.push({ op: 'removeNode', id: o.node.id }); break;
      case 'removeNode': { const n = node(o.id); if (n) { for (const w of g.wires) if (w.from.node === o.id || w.to.node === o.id) inv.push({ op: 'addWire', wire: copy(w) }); inv.push({ op: 'addNode', node: copy(n) }); } break; }   // the list is reversed below: the module comes back first, then its cables (0017 F4)
      case 'replaceNode': { const n = node(o.node.id); if (n) inv.push({ op: 'replaceNode', node: copy(n) }); break; }
      case 'setField': case 'setParam': { const n = node(o.id); if (n) inv.push(setOp(o.op, o.id, o.key, o.op === 'setField' ? n[o.key] : (n.params || {})[o.key])); break; }
      case 'addWire': inv.push({ op: 'removeWire', id: o.wire.id }); break;
      case 'removeWire': { const w = g.wires.find((x) => x.id === o.id); if (w) inv.push({ op: 'addWire', wire: copy(w) }); break; }
      case 'setGroups': inv.push({ op: 'setGroups', groups: copy(g.groups || []) }); break;
      case 'setOrder': inv.push(orderOp(g)); break;
      default: break;
    }
    const r = applyOps(g, [o]).graph; g.nodes = r.nodes; g.wires = r.wires; if (r.groups) g.groups = r.groups; else delete g.groups;   // walk the board forward as the operations are undone in reverse
  }
  const back = inv.reverse();
  if (!sameOrder(applyOps(g, back).graph, before)) back.push(orderOp(before));   // putting things back must also put them back in their old order
  return back;
}

// Undo that does not walk over somebody else's work: an operation of the inverse is kept only when what it would overwrite is still what the forward change left.
// `forward` are the operations AS THE SERVER APPLIED THEM (the `applied` of its answer, not what was submitted: a value may have been clamped or an operation dropped), `before` the board they were applied to, `current` the board now. Returns { ops, skipped: [reason] }.
export function guardedInverse(forward, before, current) {
  const out = [], skipped = [];
  const curNode = (id) => current.nodes.find((n) => n.id === id), curWire = (id) => current.wires.find((w) => w.id === id);
  const have = new Set(current.nodes.map((n) => n.id));   // modules that exist now, plus those this undo brings back (a cable returns only when both ends will be there)
  const inverse = invertOps(forward, before);
  // pair each forward change with the value it left: walk forward once to know them
  const left = new Map(), key = (o) => `${o.op}:${o.id ?? o.node?.id ?? o.wire?.id}:${o.key ?? ''}`;
  for (const f of forward) {
    if (f.op === 'setField' || f.op === 'setParam') left.set(`${f.op}:${f.id}:${f.key}`, f.del ? undefined : f.value);
    else if (f.op === 'addNode') left.set(`node:${f.node.id}`, f.node);
    else if (f.op === 'replaceNode') left.set(`node:${f.node.id}`, f.node);
    else if (f.op === 'addWire') left.set(`wire:${f.wire.id}`, f.wire);
    else if (f.op === 'setGroups') left.set('groups', f.groups);
  }
  for (const o of inverse) {
    switch (o.op) {
      case 'setField': case 'setParam': {
        const n = curNode(o.id); if (!n) { skipped.push('that module is gone'); break; }
        const now = o.op === 'setField' ? n[o.key] : (n.params || {})[o.key], want = left.get(key(o));
        if (same(now, want)) out.push(o); else skipped.push(`${o.key} was changed after you`);
        break;
      }
      case 'removeNode': {
        const n = curNode(o.id); if (!n) break;
        const theirs = current.wires.some((w) => (w.from.node === o.id || w.to.node === o.id) && !left.has(`wire:${w.id}`));   // a cable somebody else connected to it since: removing the module would take it too (0017 F4)
        if (theirs) skipped.push('somebody connected a cable to a module you added');
        else if (same(n, left.get(`node:${o.id}`))) out.push(o); else skipped.push('a module you added was changed after you');
        break;
      }
      case 'addNode': if (curNode(o.node.id)) skipped.push('a module you removed has been added again'); else { out.push(o); have.add(o.node.id); } break;
      case 'replaceNode': { const n = curNode(o.node.id); if (n && same(n, left.get(`node:${o.node.id}`))) out.push(o); else skipped.push('a module you changed was changed after you'); break; }
      case 'removeWire': { const w = curWire(o.id); if (!w) break; if (same(w, left.get(`wire:${o.id}`))) out.push(o); else skipped.push('a cable you made was changed after you'); break; }
      case 'addWire': if (curWire(o.wire.id)) skipped.push('a cable you removed is there again'); else if (!have.has(o.wire.from.node) || !have.has(o.wire.to.node)) skipped.push('an end of a cable you removed is gone'); else out.push(o); break;
      case 'setGroups': if (same(current.groups || [], left.get('groups') || [])) out.push(o); else skipped.push('the groups were changed after you'); break;
      case 'setOrder': out.push(o); break;   // only what it lists is put back in order; newer work is left where it is
      default: break;
    }
  }
  // each kept operation carries what it expects to find, and the server checks that at the moment it applies it: the check above ran on this screen, and somebody may have changed it since (0019 F3)
  // several changes to one setting (a drag) come back as one: only the last of them, which puts back the oldest value, is kept; each would expect the value the whole group left
  const lastOf = new Map(); out.forEach((o, i) => { if (o.op === 'setField' || o.op === 'setParam') lastOf.set(key(o), i); });
  const withExpect = out.filter((o, i) => !(o.op === 'setField' || o.op === 'setParam') || lastOf.get(key(o)) === i).map((o) => {
    switch (o.op) {
      case 'setField': case 'setParam': { const w = left.get(key(o)); return { ...o, expect: w === undefined ? { none: true } : { is: copy(w) } }; }
      case 'removeNode': return left.has(`node:${o.id}`) ? { ...o, expect: { is: copy(left.get(`node:${o.id}`)) } } : o;
      case 'replaceNode': return left.has(`node:${o.node.id}`) ? { ...o, expect: { is: copy(left.get(`node:${o.node.id}`)) } } : o;
      case 'removeWire': return left.has(`wire:${o.id}`) ? { ...o, expect: { is: copy(left.get(`wire:${o.id}`)) } } : o;
      case 'setGroups': return { ...o, expect: { is: copy(left.get('groups') || []) } };
      default: return o;
    }
  });
  return { ops: withExpect, skipped };
}

// What an operation's condition looks at, on a board
const stateFor = (g, o) => {
  const node = (id) => g.nodes.find((n) => n.id === id);
  switch (o.op) {
    case 'setField': return node(o.id)?.[o.key];
    case 'setParam': return (node(o.id)?.params || {})[o.key];
    case 'removeNode': return node(o.id);
    case 'replaceNode': return node(o.node.id);
    case 'removeWire': return g.wires.find((w) => w.id === o.id);
    case 'setGroups': return g.groups || [];
    default: return undefined;
  }
};
// Applies the conditions one operation at a time: an operation whose condition no longer holds is left out and reported, the others go on. The conditions are removed before applying.
function applyConditions(graph, ops) {
  let g = graph; const kept = [], left = [];
  for (const o of ops) {
    if (o.expect === undefined) { kept.push(o); g = applyOps(g, [o]).graph; continue; }
    const { expect, ...bare } = o, now = stateFor(g, bare), ok = 'is' in expect ? same(now, expect.is) : now === undefined;
    if (ok) { kept.push(bare); g = applyOps(g, [bare]).graph; } else left.push(`somebody changed ${bare.key || 'that'} since, so that part of the undo was left`);
  }
  return { ops: kept, left };
}

// ---------- a client's side (section 7) ----------
export function createSync(graph, startRev = null) {
  let confirmed = clone(graph), pending = [], lastRev = startRev;   // lastRev: the server's revision this board is at (null: the caller does not track revisions)
  // What the screen shows is the confirmed board with my pending changes on top, kept the way the app keeps a board (a resize that arrived while my edit to the old size
  // was pending must not show cells the board no longer has: 0017 F6). When the result cannot be kept, the raw replay is shown.
  const view = () => { let g = confirmed; for (const p of pending) g = applyOps(g, p.ops).graph; try { return settle(g); } catch { return g; } };
  // A revision the client has already seen is a duplicate and changes nothing; one that skips ahead means a message was missed, so nothing is applied and the caller must ask for a welcome.
  const take = (rev) => { if (lastRev === null || rev === undefined) return 'apply'; if (rev <= lastRev) return 'duplicate'; if (rev > lastRev + 1) return 'gap'; return 'apply'; };
  return {
    get confirmed() { return confirmed; },
    get pending() { return pending; },
    view,
    local(opId, ops) { pending.push({ opId, ops }); },                                         // my change, sent and not yet acknowledged
    // the server's own account of my change; an answer for something not pending (a retry, a duplicate) is ignored
    ack(opId, applied, rev) {
      if (!pending.some((p) => p.opId === opId)) return 'unknown';
      const t = take(rev); if (t === 'gap') return t;
      pending = pending.filter((p) => p.opId !== opId);
      if (t === 'apply') { confirmed = applyOps(confirmed, applied).graph; if (rev !== undefined && lastRev !== null) lastRev = rev; }
      return t;
    },
    remote(applied, rev) {                                                                      // somebody else's, already applied by the server
      const t = take(rev); if (t !== 'apply') return t;
      confirmed = applyOps(confirmed, applied).graph; if (rev !== undefined && lastRev !== null) lastRev = rev; return t;
    },
    get rev() { return lastRev; },
    reject(opId) { pending = pending.filter((p) => p.opId !== opId); },                         // the server refused it: it never happened
    // a welcome: the server's whole board. My pending changes are NOT silently replayed or dropped: they are returned for the caller to resubmit or to tell the person they were abandoned.
    // 0019 F1: they are kept, not cleared: the server may have taken them (its answer is still coming, or its board already holds them) and the caller sends them again under the same id.
    // A welcome older than what this client has already seen is refused (null).
    replaceConfirmed(g, rev) { if (rev !== undefined && lastRev !== null && rev < lastRev) return null; confirmed = clone(g); if (rev !== undefined && lastRev !== null) lastRev = rev; return pending.slice(); },
  };
}

// ---------- the server's side, in a few lines ----------
export function createRoomCore(graph) {
  let current = settle(graph), rev = 0;
  return {
    get graph() { return current; },
    get rev() { return rev; },
    restoreRev(r) { if (Number.isInteger(r) && r >= 0) rev = r; },   // a room woken from storage keeps counting where it was
    // returns { ok: true, rev, applied } (applied = what really changed, as a diff of the stored boards) or { ok: false, reason }
    receive(ops) {
      const bad = checkOps(ops); if (bad) return { ok: false, reason: bad };
      let next;
      const cond = ops.some((o) => o.expect !== undefined) ? applyConditions(current, ops) : { ops, left: [] };
      ops = cond.ops;
      if (!ops.length) return { ok: true, rev, applied: [], dropped: cond.left };
      // all or nothing: a change that cannot make sense (a module or cable that already exists, no room, a cable to something that is not there) refuses the whole message;
      // only "already gone" and "an edit to a module somebody removed" are harmless races, and those are reported, not hidden (0017 F5)
      const run = applyOps(current, ops), harmless = (d) => /already gone|that module is gone/.test(d.why), hard = run.dropped.filter((d) => !harmless(d));
      if (hard.length) return { ok: false, reason: 'the change was refused as a whole: ' + hard[0].why };
      // moving modules cannot change a cable or a type, so the whole-board check is skipped for it: dragging is the commonest change and a big board made each one cost (0022 F5)
      const movesOnly = ops.every((o) => o.op === 'setField' && (o.key === 'x' || o.key === 'y') && Number.isFinite(o.value));
      if (movesOnly) {
        next = clone(run.graph); const at = new Map(next.nodes.map((n) => [n.id, n])); for (const o of ops) { const n = at.get(o.id); if (n) n[o.key] = Math.min(1e6, Math.max(-1e6, o.value)); }
        // longer numbers can still make the board bigger than a board may be, and a board that big cannot be woken from storage: the same size rule as settle (0022 second pass F1)
        if (bytesOf({ nodes: next.nodes, wires: next.wires, groups: next.groups || [] }) > LIMITS.bytes) return { ok: false, reason: 'the board would not be valid: the board would be larger than a board may be (' + Math.round(LIMITS.bytes / 1000) + ' KB)' };
      }
      else try { next = settle(run.graph); } catch (e) { return { ok: false, reason: 'the board would not be valid: ' + String((e && e.message) || e).slice(0, 120) }; }
      const applied = diffGraph(current, next), dropped = [...cond.left, ...run.dropped.map((d) => d.why)];
      if (!applied.length) return { ok: true, rev, applied, dropped };
      current = next; rev++;
      return { ok: true, rev, applied, dropped };
    },
  };
}
