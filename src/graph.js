// The one serialisable graph. Everything else (compiler, code panel, undo, saves, export) reads this.
//   { v:1, nodes:[{id,type,x,y,params,collapsed?}], wires:[{id,from:{node,port},to:{node,port}}] }
import { ENV_KEYS, MODULES, MUTE_KIND, PATTERN_TYPES, defaultParams, heardEnv, portsOf, resizeCells, resizeTracks } from './modules.js';
import { cleanGraph } from './validate.js';

let counter = 0;
export function uid(prefix = 'n') {
  counter++;
  return prefix + Date.now().toString(36).slice(-4) + counter.toString(36) + Math.random().toString(36).slice(2, 5);
}

export const emptyGraph = () => ({ v: 1, nodes: [], wires: [] });
export const clone = (g) => JSON.parse(JSON.stringify(g));

export function makeNode(type, x, y, params = {}) {
  const p = { ...defaultParams(type), ...params };
  // a Source or Bank Sample made with attack, decay or release values (a lesson, an import, a test) has its envelope on: the values are there to be written
  if ((type === 'sample' || type === 'samplesource') && !('env' in params) && (['attack', 'decay', 'release'].some((k) => Number(params[k]) > 0) || (params.sustain !== undefined && Number(params.sustain) >= 0))) p.env = 'on';
  // an Instrument made with only some envelope stages (the importer, a lesson) gets the others as Strudel would play them
  if (type === 'synth' && !('heard' in params)) Object.assign(p, heardEnv(Object.fromEntries(ENV_KEYS.filter((k) => k in params).map((k) => [k, params[k]])), p.wave));
  return { id: uid('n'), type, x, y, params: p };
}

export const nodeById = (g, id) => g.nodes.find((n) => n.id === id);

// A Color module paints its whole line: every module that belongs only to that line, going back (what feeds it) and on (what it feeds).
// A module that also serves another line (a shared Key, a Stack or Output that joins several lines) is not part of any one line, and another Color module ends a line.
// Returns Map(node id -> '#rrggbb'). A module claimed by one Color is not taken by a later one.
export function colorLines(g) {
  const out = new Map(), isColor = (n) => n.type === 'color' && !n.muted && /^#[0-9a-f]{6}$/.test(String(n.params.color));
  const from = new Map(), into = new Map();
  for (const w of g.wires) { (from.get(w.from.node) || from.set(w.from.node, []).get(w.from.node)).push(w.to.node); (into.get(w.to.node) || into.set(w.to.node, []).get(w.to.node)).push(w.from.node); }
  const type = new Map(g.nodes.map((n) => [n.id, n.type]));
  for (const c of g.nodes.filter(isColor)) {
    if (out.has(c.id)) continue;
    const S = new Set([c.id]);
    const free = (id) => !S.has(id) && !out.has(id) && type.get(id) && type.get(id) !== 'color';
    for (let changed = true; changed;) {
      changed = false;
      for (const id of [...S]) {
        for (const t of from.get(id) || []) if (free(t) && (into.get(t) || []).every((x) => S.has(x))) { S.add(t); changed = true; }
        for (const s of into.get(id) || []) if (free(s) && (from.get(s) || []).every((x) => S.has(x))) { S.add(s); changed = true; }
      }
    }
    for (const id of S) out.set(id, c.params.color);
  }
  return out;
}
export const portOf = (g, nodeId, portId) => {
  const n = nodeById(g, nodeId);
  return n ? portsOf(n).find((p) => p.id === portId) : undefined;
};
export const wiresInto = (g, nodeId, portId) => g.wires.filter((w) => w.to.node === nodeId && w.to.port === portId);
export const wiresFrom = (g, nodeId) => g.wires.filter((w) => w.from.node === nodeId);

// Does every event coming out of this node carry exactly one note? True only where that is certain (a Melody Sequencer, a Random Notes module, a Note Pattern with no comma, through the few modules that never add notes); anything else is false. An Arpeggiate on such a source has nothing to spread: it repeats the one note.
const KEEPS_ONE_NOTE = new Set(['fast', 'slow', 'rev', 'transpose', 'clip', 'late', 'swing']);
export function singleNoteSource(g, nodeId, seen = new Set()) {
  const n = nodeById(g, nodeId);
  if (!n || seen.has(nodeId)) return false;
  seen.add(nodeId);
  if (n.type === 'randnotes') return true;
  if (n.type === 'melody') { const multi = (c) => !!c && (Array.isArray(c.n) && c.n.length > 1 || (c.sub || []).some(multi)); return !(n.params?.cells || []).some(multi); }
  if (n.type === 'notetext') return typeof n.params?.text === 'string' && !n.params.text.includes(',') && !/chord|\bn\(|:/.test(n.params.text);
  if (KEEPS_ONE_NOTE.has(n.type)) { const w = wiresInto(g, nodeId, 'in'); return w.length === 1 && singleNoteSource(g, w[0].from.node, seen); }
  return false;
}

// An index over a board's cables, so a question about one module does not read every cable (a dense 400-module board made each change cost about 2 s: 0021 F4).
// Built once per question; add() keeps it current while normalize() builds a board cable by cable. Nothing outside this file holds one.
function indexOf(g) {
  const nodes = new Map(g.nodes.map((n) => [n.id, n])), into = new Map(), from = new Map(), memo = new Map();
  const without = (a) => ((ix.skip || ix.dead.size) && a.some((w) => w === ix.skip || ix.dead.has(w)) ? a.filter((w) => w !== ix.skip && !ix.dead.has(w)) : a);   // ix.skip: one cable to pretend is not there; ix.dead: cables taken out since
  const ix = {
    nodes, memo, skip: null, dead: new Set(),
    node: (id) => nodes.get(id),
    into: (id, port) => without(into.get(id + '\0' + port) || []),
    from: (id) => without(from.get(id) || []),
    add(w) { const k = w.to.node + '\0' + w.to.port; (into.get(k) || into.set(k, []).get(k)).push(w); (from.get(w.from.node) || from.set(w.from.node, []).get(w.from.node)).push(w); memo.clear(); },
  };
  for (const w of g.wires) ix.add(w);
  return ix;
}

// What kind of cable does this node's output carry? null = not known yet (a pass-through with nothing plugged in).
function outTypeIx(ix, nodeId, seen = new Set()) {
  const n = ix.node(nodeId);
  if (!n || seen.has(nodeId)) return null;
  const def = MODULES[n.type];
  if (def.out === 'through') {
    if (ix.memo.has(nodeId)) return ix.memo.get(nodeId);
    seen.add(nodeId);
    let found = null;
    scan: for (const p of portsOf(n)) {
      if (p.dir !== 'in' || p.param || p.order) continue;
      for (const w of ix.into(nodeId, p.id)) {
        const t = outTypeIx(ix, w.from.node, seen);
        if (t) { found = t; break scan; }
      }
    }
    if (seen.size === 1 || found) ix.memo.set(nodeId, found);   // a null found part-way down a walk that skipped something it had already seen may not be final: only keep it from the top
    return found;
  }
  return def.out;
}
export const outType = (g, nodeId, seen) => outTypeIx(indexOf(g), nodeId, seen);

// can `from`'s output reach `target` by following wires? (cycle test)
function reachesIx(ix, from, target) {
  const seen = new Set(), stack = [from];
  while (stack.length) {
    const id = stack.pop();
    if (id === target) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const w of ix.from(id)) stack.push(w.to.node);
  }
  return false;
}
export const reaches = (g, from, target) => reachesIx(indexOf(g), from, target);

// Returns null if the connection is legal, otherwise a short reason.
function whyNotIx(ix, fromNode, toNode, toPort) {
  if (fromNode === toNode) return 'a module cannot plug into itself';
  const to = ix.node(toNode);
  const from = ix.node(fromNode);
  if (!to || !from) return 'missing module';
  const port = portsOf(to).find((p) => p.id === toPort);
  if (!port || port.dir !== 'in') return 'no such input';
  if (!MODULES[from.type].out) return 'this module has no output';
  if (port.order && from.type !== 'numpat') return 'only a Number Pattern can set the order of the sections (a slider, macro, wave or random would be ignored)';   // 0018: it looked connected and did nothing
  const t = outTypeIx(ix, fromNode);
  if (port.accept === 'same') {
    if (t === 'number' || t === 'key') return `${t} cables plug into knobs and key inputs, not patterns`;
    // all inputs of a stack/sequence share one type
    for (const p of portsOf(to)) {
      if (p.id === toPort || p.dir !== 'in' || p.accept !== 'same') continue;
      for (const w of ix.into(toNode, p.id)) {
        const o = outTypeIx(ix, w.from.node);
        if (o && t && o !== t) return `this module already holds ${o} cables, not ${t}`;
      }
    }
  } else if (t === null) {
    if (port.accept.length === 1 && port.accept[0] === 'number') return 'only number cables fit here';
  } else if (!port.accept.includes(t)) {
    return `${t} cable does not fit a ${port.accept.join('/')} input`;
  }
  // an input that takes several cables (Slow, Fast) takes ones of the same kind: they are stacked, and a stack holds one kind
  if (port.multi && port.accept !== 'same' && t) {
    for (const w of ix.into(toNode, toPort)) {
      const o = outTypeIx(ix, w.from.node);
      if (o && o !== t) return `this input already holds ${o} cables, not ${t}`;
    }
  }
  if (reachesIx(ix, toNode, fromNode)) return 'that would make a feedback loop';
  return null;
}
export function whyNot(g, fromNode, toNode, toPort, ignoreWire) {
  const ix = indexOf(g);
  ix.skip = ignoreWire ? g.wires.find((w) => w.id === ignoreWire) || null : null;
  return whyNotIx(ix, fromNode, toNode, toPort);
}

// Remove anything illegal: unknown nodes/ports, bad types, loops, doubled single inputs. Returns what was removed.
export function normalize(g) {
  const removed = [];
  for (const n of g.nodes) {
    const def = MODULES[n.type];
    if (def.data?.tracks) n.params.tracks = resizeTracks(n.params.tracks || [], n.params.steps);
    if (def.data?.cells) n.params.cells = resizeCells(n.type, n.params.cells || [], n.params.steps);
  }
  const keep = [];
  const draft = indexOf({ nodes: g.nodes, wires: [] });
  const consider = (w) => {
    const reason = whyNotIx(draft, w.from.node, w.to.node, w.to.port);
    if (reason) return removed.push({ wire: w, reason });
    const port = portOf(g, w.to.node, w.to.port);
    if (!port.multi && draft.into(w.to.node, w.to.port).length) return removed.push({ wire: w, reason: 'input already used' });
    draft.add(w);
    keep.push(w);
  };
  g.wires.forEach(consider);
  // types can change after an upstream wire arrived later in the list: re-check until stable
  for (let i = 0; i < 8; i++) {
    let changed = false;
    const all = indexOf({ nodes: g.nodes, wires: keep });
    for (const w of keep.slice()) {
      all.skip = w; all.memo.clear();
      const reason = whyNotIx(all, w.from.node, w.to.node, w.to.port);
      if (reason) {
        keep.splice(keep.indexOf(w), 1); all.dead.add(w);
        removed.push({ wire: w, reason });
        changed = true;
      }
    }
    if (!changed) break;
  }
  g.wires = keep;
  // groups (a visual frame around modules): drop dead members, a module belongs to one group, a group needs two or more
  if (g.groups) {
    const alive = new Set(g.nodes.map((n) => n.id)), taken = new Set();
    g.groups = g.groups.map((gr) => ({ ...gr, nodes: gr.nodes.filter((id) => alive.has(id) && !taken.has(id) && taken.add(id)) })).filter((gr) => gr.nodes.length >= 2);
    if (!g.groups.length) delete g.groups;
  }
  return removed;
}

export function validateShape(g) {
  const c = cleanGraph(g);   // rebuilt from the module specifications: see validate.js
  g.nodes = c.nodes;
  g.wires = c.wires;
  if (c.groups) g.groups = c.groups; else delete g.groups;
  g.wires.forEach((w) => (w.id = w.id || uid('w')));
  g.v = 1;
  Object.defineProperty(g, 'dropped', { value: c.dropped, enumerable: false, configurable: true, writable: true });
  Object.defineProperty(g, 'removedFx', { value: c.removedFx, enumerable: false, configurable: true, writable: true });
  return g;
}

export const isPattern = (t) => PATTERN_TYPES.includes(t);

// The key a Melody Sequencer is using: a plugged-in Key module wins over its own key/scale selectors.
export function effectiveKey(g, n) {
  if (n.type === 'randnotes') {   // a Random Notes module always works in a scale: a plugged-in Key wins over its own key and scale
    const w0 = wiresInto(g, n.id, 'key')[0], k0 = w0 && nodeById(g, w0.from.node);
    return k0 && k0.type === 'key' ? { root: k0.params.root, scale: k0.params.scale, prog: k0.params.prog || '', node: k0.id, wired: true } : { root: n.params.root, scale: n.params.scale, node: n.id, wired: false };
  }
  if (n.type === 'take') {   // a Take has no key of its own: it follows a plugged-in Key, or stays as it was recorded
    const wt = wiresInto(g, n.id, 'key')[0], kt = wt && nodeById(g, wt.from.node);
    return kt && kt.type === 'key' ? { root: kt.params.root, scale: kt.params.scale, node: kt.id, wired: true } : null;
  }
  if (n.type !== 'melody' && n.type !== 'chords') return null;
  const w = wiresInto(g, n.id, 'key')[0];
  const k = w && nodeById(g, w.from.node);
  if (k && k.type === 'key') return { root: k.params.root, scale: k.params.scale, prog: k.params.prog || '', node: k.id, wired: true };
  if (n.params.scale && n.params.scale !== 'off') return { root: n.params.root, scale: n.params.scale, node: n.id, wired: false };
  return null;
}

// Scope modules get analyser ids 1, 2, ... in board order, so the code and the drawing agree.
export const scopeId = (g, n) => g.nodes.filter((x) => x.type === 'scope').findIndex((x) => x.id === n.id) + 1;

// ---- helpers for the phone "flow" view (pure, so they can be tested) ----
// The order modules are listed in: sources first, then each step downstream (longest path from a source), top to bottom within a step.
export function flowOrder(g) {
  const depth = new Map(g.nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < g.nodes.length; pass++) {
    let changed = false;
    for (const w of g.wires) {
      if (w.from.node === w.to.node) continue;
      const d = (depth.get(w.from.node) || 0) + 1;
      if (d > (depth.get(w.to.node) || 0) && d <= g.nodes.length) { depth.set(w.to.node, d); changed = true; }
    }
    if (!changed) break;
  }
  return [...g.nodes].sort((a, b) => depth.get(a.id) - depth.get(b.id) || a.y - b.y || a.x - b.x).map((n) => n.id);
}
// Where a cable from this module's output could go: every input (and number knob) that accepts it, as {node, port, label}.
export function legalTargets(g, fromNode) {
  const out = [];
  for (const n of g.nodes) {
    if (n.id === fromNode) continue;
    for (const p of portsOf(n)) {
      if (p.dir !== 'in') continue;
      if (!whyNot(g, fromNode, n.id, p.id)) out.push({ node: n.id, port: p.id, label: p.param ? `${p.label} knob` : p.label || 'in' });
    }
  }
  return out;
}
// Which modules could feed this input: every output that is allowed to plug into it.
export function legalSources(g, toNode, toPort) {
  return g.nodes.filter((n) => n.id !== toNode && MODULES[n.type].out && !whyNot(g, n.id, toNode, toPort)).map((n) => n.id);
}

// Can this module be dropped into this cable? The module needs an input that takes what the cable carries, and an output the cable's end accepts.
// Returns { inPort } (the input to plug the cable's start into) or null. The module must not be wired to anything yet.
export function insertPlan(g, wire, node) {
  if (!wire || !node || !MODULES[node.type]?.out) return null;
  if (wire.from.node === node.id || wire.to.node === node.id) return null;
  if (MODULES[node.type].single && g.nodes.some((n) => n.type === node.type && n.id !== node.id)) return null;
  if (g.wires.some((w) => w.from.node === node.id || w.to.node === node.id)) return null;
  const base = { ...g, nodes: g.nodes.some((n) => n.id === node.id) ? g.nodes : [...g.nodes, node], wires: g.wires.filter((w) => w.id !== wire.id) };
  for (const p of portsOf(node)) {
    if (p.dir !== 'in' || p.param) continue;
    if (whyNot(base, wire.from.node, node.id, p.id)) continue;
    const mid = { ...base, wires: [...base.wires, { id: 'tmp-insert', from: wire.from, to: { node: node.id, port: p.id } }] };
    if (!whyNot(mid, node.id, wire.to.node, wire.to.port)) return { inPort: p.id };
  }
  return null;
}

// Put a module into a cable: the cable is replaced by one into the module (on plan.inPort) and one out of it. Changes g; the caller decides whether the result may stay (see insertOnWire).
export function spliceInto(g, wire, node, plan) {
  if (!g.nodes.some((n) => n.id === node.id)) g.nodes.push(node);
  g.wires = g.wires.filter((x) => x.id !== wire.id);
  g.wires.push({ id: uid('w'), from: wire.from, to: { node: node.id, port: plan.inPort } }, { id: uid('w'), from: { node: node.id, port: 'out' }, to: wire.to });
}

// Remove modules and, where it is allowed, close the gap: the cable that fed a removed module is joined to each cable that left it, so a chain stays a chain.
// The result is decided on the board as it was BEFORE anything is removed and on the whole set at once, so the same set gives the same board in any order (handoff 0012 F1).
// Only a module with exactly one cable into its main input (a port called in, in1, in2...) is bridged; a module that had two such cables stays open even when one of its sources
// is removed too. Several removed modules in a row close up to one cable. Each new cable must pass the same rules as one drawn by hand (whyNot), otherwise that gap stays open.
const isMainPort = (p) => p === 'in' || /^in\d+$/.test(p);
export function removeNodesBridged(g, ids) {
  const gone = new Set(ids.filter((id) => nodeById(g, id)));
  const orig = g.wires.slice();
  const mainsOf = (id) => orig.filter((w) => w.to.node === id && isMainPort(w.to.port));
  const upstream = (from) => {   // the first source that is not itself being removed, or null when a removed module on the way had no single main input
    let u = from; const seen = new Set();
    while (gone.has(u.node)) { if (seen.has(u.node)) return null; seen.add(u.node); const m = mainsOf(u.node); if (m.length !== 1) return null; u = m[0].from; }
    return u;
  };
  const adds = [];
  for (const w of orig) {
    if (!gone.has(w.from.node) || gone.has(w.to.node)) continue;   // only cables that leave the removed set for a module that stays
    const up = upstream(w.from);
    if (up) adds.push({ from: { ...up }, to: { ...w.to } });
  }
  g.nodes = g.nodes.filter((x) => !gone.has(x.id)); g.wires = g.wires.filter((w) => !gone.has(w.from.node) && !gone.has(w.to.node));
  let joined = 0;
  for (const a of adds) {
    if (a.from.node === a.to.node || g.wires.some((w) => w.from.node === a.from.node && w.from.port === a.from.port && w.to.node === a.to.node && w.to.port === a.to.port)) continue;
    if (whyNot(g, a.from.node, a.to.node, a.to.port)) continue;
    g.wires.push({ id: uid('w'), from: a.from, to: a.to }); joined++;
  }
  return joined;
}

export const MAX_EXPANSION = 5000;   // how many module writings a board may ask for (every board in the library asks for far fewer)
// how many times modules are written when a board is compiled from the Output back: a module reached by two cables is written twice, and so on down the chain. Computed on the graph, with no compiling.
export function expansionCost(graph) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n])), into = new Map();
  for (const w of graph.wires) {   // what the compiler would never read is not counted: a muted module that goes silent ignores its cables, and one that is bypassed reads only its main input
    const to = byId.get(w.to.node), mk = to && to.muted && MUTE_KIND[to.type]; if ((mk && mk !== 'bypass') || (mk === 'bypass' && w.to.port !== 'in')) continue;
    if (!into.has(w.to.node)) into.set(w.to.node, []); into.get(w.to.node).push(w.from.node);
  }
  const memo = new Map(), visiting = new Set();
  const cost = (id) => { if (memo.has(id)) return memo.get(id); if (visiting.has(id)) return 1; visiting.add(id); let c = 1; for (const f of into.get(id) || []) { c += cost(f); if (c > 1e12) { c = 1e12; break; } } visiting.delete(id); memo.set(id, c); return c; };
  const outs = graph.nodes.filter((n) => n.type === 'output'); return outs.reduce((m, o) => m + cost(o.id), 0);
}

// the Mixer strips a Duck dips: the ones that carry its output (downstream), and every strip of a Mixer whose sound goes into its "ducked" input (upstream)
export function duckStrips(g, duck) {
  const out = [], seen = new Set([duck.id]), queue = [duck.id];
  while (queue.length) for (const w of wiresFrom(g, queue.shift())) {
    if (w.to.port.startsWith('p:')) continue;
    const to = nodeById(g, w.to.node);
    if (to?.type === 'mixer') out.push([to.id, w.to.port]);
    if (to && !seen.has(to.id)) { seen.add(to.id); queue.push(to.id); }
  }
  const up = new Set(), uq = g.wires.filter((w) => w.to.node === duck.id && w.to.port === 'lead').map((w) => w.from.node);
  while (uq.length) {
    const id = uq.shift(); if (up.has(id)) continue; up.add(id);
    const n = nodeById(g, id);
    if (n?.type === 'mixer') { for (const w of g.wires) if (w.to.node === id && /^in\d+$/.test(w.to.port)) out.push([id, w.to.port]); continue; }
    for (const w of g.wires) if (w.to.node === id && !w.to.port.startsWith('p:')) uq.push(w.from.node);
  }
  return out;
}
