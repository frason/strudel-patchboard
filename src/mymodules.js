// My modules (roadmap K, step M2; decision D98): a named, reusable set of modules.
//
// A copy on the board is ordinary modules inside a group, so the compiler, the guard and the code panel see nothing new. The group remembers which
// saved module it came from (`macro`), which module plays which part (`slots`: node id -> 's1', 's2', ...) and which settings each copy keeps to
// itself (`own`: 's1.lpf'). "Update copies" takes the copy you are looking at as the new design and brings every other copy up to it. Pure functions
// on a patch; the saved list itself (this browser only) is kept by the caller.
import { MODULES } from './modules.js';
import { nodeById, uid, clone } from './graph.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const canSave = (g, ids) => ids.length >= 2 && ids.every((id) => { const n = nodeById(g, id); return n && !MODULES[n.type].single; });

// slot names for these nodes: those they already have, new ones after the highest number
function slotsFor(ids, have = {}) {
  const out = {}; let top = 0;
  for (const s of Object.values(have)) top = Math.max(top, Number(s.slice(1)) || 0);
  for (const id of ids) out[id] = have[id] || 's' + (++top);
  return out;
}

// the design of some modules of a board: positions relative to their top left corner, and only the cables that run between them
export function recipeFrom(g, ids, { id, name, own = [], slots } = {}) {
  const nodes = ids.map((i) => nodeById(g, i)).filter(Boolean);
  const map = slots || slotsFor(nodes.map((n) => n.id));
  const x0 = Math.min(...nodes.map((n) => n.x)), y0 = Math.min(...nodes.map((n) => n.y));
  return {
    id: id || uid('m'), name: String(name || 'Module').slice(0, 60), own: [...own],
    nodes: nodes.map((n) => { const { id: nid, x, y, ...rest } = n; return { slot: map[nid], x: x - x0, y: y - y0, ...clone(rest) }; }),
    wires: g.wires.filter((w) => map[w.from.node] && map[w.to.node]).map((w) => ({ from: map[w.from.node], to: map[w.to.node], port: w.to.port })),
  };
}

// a new copy of a recipe at x, y: { nodes, wires, group } (the caller adds them to the board)
export function place(recipe, x, y) {
  const idOf = {}, slots = {};
  const nodes = recipe.nodes.map((r) => { const { slot, ...rest } = clone(r); const id = uid('n'); idOf[slot] = id; slots[id] = slot; return { ...rest, id, x: x + r.x, y: y + r.y }; });
  const wires = recipe.wires.filter((w) => idOf[w.from] && idOf[w.to]).map((w) => ({ id: uid('w'), from: { node: idOf[w.from], port: 'out' }, to: { node: idOf[w.to], port: w.port } }));
  return { nodes, wires, group: { id: uid('g'), name: recipe.name, nodes: nodes.map((n) => n.id), collapsed: false, macro: recipe.id, slots, own: [...(recipe.own || [])] } };
}

// put a group's tags on some modules that are already on the board (saving them as a module)
export function tag(ids, recipe) {
  return { id: uid('g'), name: recipe.name, nodes: [...ids], collapsed: false, macro: recipe.id, slots: Object.fromEntries(ids.map((id, i) => [id, recipe.nodes[i].slot])), own: [...recipe.own] };
}

export const copiesOf = (g, gid) => { const src = (g.groups || []).find((x) => x.id === gid); return src?.macro ? (g.groups || []).filter((x) => x.macro === src.macro && x.id !== gid) : []; };

// Make every other copy match the copy `gid`. Changes g. Returns { copies, settings, recipe }:
// copies = how many were brought up to date, settings = how many of their settings changed, recipe = the design now (to save to the list).
export function updateCopies(g, gid) {
  const src = (g.groups || []).find((x) => x.id === gid);
  if (!src?.macro) return { copies: 0, settings: 0, recipe: null };
  src.slots = slotsFor(src.nodes, Object.fromEntries(Object.entries(src.slots || {}).filter(([id]) => src.nodes.includes(id))));
  const own = new Set(src.own || []);
  const recipe = recipeFrom(g, src.nodes, { id: src.macro, name: src.name, own: src.own || [], slots: src.slots });
  let copies = 0, settings = 0;
  for (const gr of copiesOf(g, gid)) {
    const members = gr.nodes.map((id) => nodeById(g, id)).filter(Boolean);
    if (!members.length) continue;
    const at = {}; for (const n of members) if (gr.slots?.[n.id]) at[gr.slots[n.id]] = n;
    const x0 = Math.min(...members.map((n) => n.x)), y0 = Math.min(...members.map((n) => n.y));
    const wanted = new Set(recipe.nodes.map((r) => r.slot));
    const dead = new Set(Object.entries(at).filter(([s]) => !wanted.has(s)).map(([, n]) => n.id));
    const idOf = {};
    for (const r of recipe.nodes) {
      const n = at[r.slot];
      if (n && n.type === r.type) {
        const next = clone(r.params);
        for (const k of Object.keys(next)) {
          if (own.has(r.slot + '.' + k) && n.params[k] !== undefined) next[k] = n.params[k];
          else if (!same(n.params[k], next[k])) settings++;
        }
        n.params = next; idOf[r.slot] = n.id;
      } else {
        if (n) dead.add(n.id);
        const { slot, x, y, ...rest } = clone(r); const id = uid('n');
        g.nodes.push({ ...rest, id, x: x0 + x, y: y0 + y }); idOf[slot] = id; gr.nodes.push(id);
      }
    }
    g.nodes = g.nodes.filter((n) => !dead.has(n.id));
    gr.nodes = gr.nodes.filter((id) => !dead.has(id));
    // the cables inside the copy are the design's; cables to the rest of the board stay as they are
    const inside = new Set(Object.values(idOf));
    g.wires = g.wires.filter((w) => !dead.has(w.from.node) && !dead.has(w.to.node) && !(inside.has(w.from.node) && inside.has(w.to.node)));
    for (const w of recipe.wires) g.wires.push({ id: uid('w'), from: { node: idOf[w.from], port: 'out' }, to: { node: idOf[w.to], port: w.port } });
    gr.slots = Object.fromEntries(Object.entries(idOf).map(([s, id]) => [id, s]));
    gr.own = [...own];
    copies++;
  }
  return { copies, settings, recipe };
}
