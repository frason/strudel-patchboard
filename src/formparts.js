// The parts of a song, as the form map shows and drags them (roadmap T2). A part is one stretch of an Arrange: an input with its number of cycles, or one token
// of the Number Pattern on its "order". Changing a part writes those numbers back: no new code shapes. Plain functions on a patch.
import { MODULES, parseArrangeOrder, withOrderLen } from './modules.js';
import { nodeById, wiresInto } from './graph.js';
import { compileTap } from './compile.js';

export const PART_MAX = 9999;
const letter = (sec) => String.fromCharCode(64 + sec);
// modules after an Arrange that leave its parts where they are in time: anything else (fast, slow, rev, every ...) would put the boundaries somewhere else
const STEADY = new Set(['stack', 'mixer', 'transpose', 'notefilter', 'degrade', 'clip', 'mask', 'ply', 'arp', 'addnotes', 'output']);
const steady = (n) => STEADY.has(n.type) || ['source', 'effect', 'view'].includes(MODULES[n.type]?.cat);   // a source after an Arrange only gives its notes a sound

function downstream(g, id) {
  const seen = new Set(), todo = [id];
  while (todo.length) { const x = todo.pop(); for (const w of g.wires) if (w.from.node === x && !seen.has(w.to.node)) { seen.add(w.to.node); todo.push(w.to.node); } }
  return [...seen].map((i) => nodeById(g, i)).filter(Boolean);
}

// the Arranges the map can show: those that reach the Output and are not themselves a part of another Arrange
export const songArranges = (g) => g.nodes.filter((n) => { if (n.type !== 'arrange') return false; const d = downstream(g, n.id); return d.some((x) => x.type === 'output') && !d.some((x) => x.type === 'arrange'); });

const partName = (g, fromId) => {
  const src = nodeById(g, fromId);
  return g.groups?.find((gr) => gr.nodes.includes(fromId))?.name || (typeof src?.params?.name === 'string' && src.type === 'take' && src.params.name) || MODULES[src?.type]?.title || '';
};

// { id, orderId, locked, parts: [{ sec, start, len, name, tok, rep }], total }. `locked` says in words why the parts cannot be shown.
export function songParts(g, arrangeId) {
  const a = nodeById(g, arrangeId); if (!a || a.type !== 'arrange') return null;
  const res = { id: a.id, orderId: null, locked: '', parts: [], total: 0 };
  const moved = downstream(g, a.id).find((n) => !steady(n));
  if (moved) { res.locked = `${MODULES[moved.type].title} comes after this Arrange and moves its parts in time, so they are not shown here. Change the lengths on the Arrange module.`; return res; }
  // the compiler leaves a part out when its input makes nothing, so the map does too
  const src = new Map();
  for (let i = 1; i <= a.params.n; i++) { const w = wiresInto(g, a.id, 'in' + i)[0]; if (w && !compileTap(g, w.from.node).error) src.set(i, w.from.node); }
  const ow = wiresInto(g, a.id, 'order')[0], os = ow && nodeById(g, ow.from.node);
  let items;
  if (os && os.type === 'numpat') {
    res.orderId = os.id;
    const reps = new Map();
    items = parseArrangeOrder(os.params.text, a.params.n, a.params.lens).items.map((it) => { const rep = reps.get(it.tok) || 0; reps.set(it.tok, rep + 1); return { sec: it.sec, len: it.len, tok: it.tok, rep }; });
  } else items = Array.from({ length: a.params.n }, (_, i) => ({ sec: i + 1, len: Math.max(1, Math.round(Number(a.params.lens?.[i]) || 4)), tok: null, rep: 0 }));
  for (const it of items) if (src.has(it.sec)) { res.parts.push({ ...it, start: res.total, name: `${letter(it.sec)} · ${partName(g, src.get(it.sec))}` }); res.total += it.len; }
  return res;
}

const clampLen = (v) => Math.min(PART_MAX, Math.max(1, Math.round(v)));

// Move where part `index` ends to cycle `end` (snapped to whole cycles). Returns the board change [{ node, key, value }], or [] when nothing would change.
//   keepTotal: the next part gives or takes the cycles, so the song keeps its length (each keeps at least one). Otherwise every later part moves along.
// A token written with !3 is one length for all its repeats: dragging the end of any of them changes all of them.
export function movePartEnd(g, arrangeId, index, end, { keepTotal = false } = {}) {
  const s = songParts(g, arrangeId), p = s?.parts[index]; if (!p) return [];
  const reps = p.rep + 1, first = p.start - p.rep * p.len;   // the start of the first repeat of this token
  let len = clampLen((end - first) / reps);
  const next = s.parts[index + 1], single = (x) => !s.orderId || s.parts.filter((q) => q.tok === x.tok).length === 1;   // a repeated token cannot give or take for one repeat only
  const trade = keepTotal && next && single(p) && single(next);
  let nextLen = null;
  if (trade) { len = Math.min(len, p.len + next.len - 1); nextLen = p.len + next.len - len; }
  if (len === p.len) return [];
  const a = nodeById(g, arrangeId);
  if (s.orderId) {
    let text = withOrderLen(nodeById(g, s.orderId).params.text, p.tok, len);
    if (nextLen !== null) text = withOrderLen(text, next.tok, nextLen);
    return [{ node: s.orderId, key: 'text', value: text }];
  }
  const lens = [...a.params.lens];
  lens[p.sec - 1] = len; if (nextLen !== null) lens[next.sec - 1] = nextLen;
  return [{ node: a.id, key: 'lens', value: lens }];
}

export const applyParts = (g, changes) => { for (const c of changes) { const n = nodeById(g, c.node); if (n) n.params[c.key] = c.value; } };
