// Listening to part of the board without changing it: solo a sound maker, or loop one section of an Arrange.
// Both only change what the player runs. The board, the saved patch, the shared room and the code in the panel stay as they are
// (the audition is a way of listening, so it is not saved and is not sent to anyone). Pure functions on a patch.
import { MUTE_KIND } from './modules.js';
import { nodeById, wiresInto } from './graph.js';

const upstream = (g, id) => { const seen = new Set([id]), st = [id]; while (st.length) { const x = st.pop(); for (const w of g.wires) if (w.to.node === x && !seen.has(w.from.node)) { seen.add(w.from.node); st.push(w.from.node); } } return seen; };

// the sound makers a module hears: itself and everything plugged into it, back to the sources
export const SOLOABLE = (n) => !!n && MUTE_KIND[n.type] === 'silence';

// An Arrange's sections are its inputs in1, in2, ...; which section a module is part of (null if it is in none)
export function sectionOf(g, arrangeId, nodeId) {
  const a = nodeById(g, arrangeId); if (!a) return null;
  for (let i = 1; i <= (a.params.n || 0); i++) { const w = wiresInto(g, arrangeId, 'in' + i)[0]; if (w && upstream(g, w.from.node).has(nodeId)) return i; }
  return null;
}
export const arranges = (g) => g.nodes.filter((n) => n.type === 'arrange');

// The patch to play while auditioning.
//   solo: Set of module ids. Every sound maker that is not one of them, and not feeding one of them, is muted.
//   loop: { arrange: id, section: n } plays that section forever: the Arrange is taken out and its section joins what the Arrange fed.
// With nothing to audition the patch itself comes back.
export function auditionGraph(g, { solo = null, loop = null } = {}) {
  const hasSolo = solo && solo.size && [...solo].some((id) => SOLOABLE(nodeById(g, id))), hasLoop = !!loop;
  if (!hasSolo && !hasLoop) return g;
  const out = JSON.parse(JSON.stringify(g));
  if (hasLoop) {
    const a = nodeById(out, loop.arrange), w = a && wiresInto(out, a.id, 'in' + loop.section)[0];
    if (a && w) {
      const feeds = out.wires.filter((x) => x.from.node === a.id);
      out.wires = out.wires.filter((x) => x.to.node !== a.id && x.from.node !== a.id);   // the Arrange and its cables go
      out.nodes = out.nodes.filter((n) => n.id !== a.id);
      for (const f of feeds) out.wires.push({ id: 'aud' + f.id, from: { ...w.from }, to: { ...f.to } });
    }
  }
  if (hasSolo) {
    const keep = new Set(); for (const id of solo) if (nodeById(out, id)) for (const x of upstream(out, id)) keep.add(x);
    for (const n of out.nodes) if (SOLOABLE(n) && !keep.has(n.id)) n.muted = true;
  }
  return out;
}
