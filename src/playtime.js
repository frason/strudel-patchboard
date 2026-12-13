// Where a sequencer or a Take is in its own pattern at a moment of the song, for the playheads: the Fast, Slow and Reverse modules after it are undone,
// from the one nearest the Output back to the module itself. Plain functions on a patch.
import { nodeById } from './graph.js';

// { at(cycle) -> the cycle of the module's own pattern that is heard then }, or null when that cannot be known.
export function timeMap(g, id) {
  const chain = [], seen = new Set([id]);
  let cur = id;
  for (;;) {
    const w = g.wires.find((x) => x.from.node === cur && !x.to.port.startsWith('p:'));
    const nx = w && nodeById(g, w.to.node);
    if (!nx || seen.has(nx.id)) break;
    seen.add(nx.id); cur = nx.id;
    if (nx.type === 'cat' || nx.type === 'arrange') return null;
    if (!['fast', 'slow', 'rev'].includes(nx.type) || nx.muted) continue;   // a bypassed module does nothing to the time
    if (nx.type !== 'rev' && g.wires.some((x) => x.to.node === nx.id && x.to.port === 'p:n')) return null;   // speed driven by a cable: unknown
    chain.push(nx.type === 'rev' ? { rev: true } : { scale: nx.type === 'fast' ? Number(nx.params.n) : 1 / Number(nx.params.n) });
  }
  return {
    at(t) {
      for (let i = chain.length - 1; i >= 0; i--) {
        const c = chain[i];
        if (!c.rev) t *= c.scale;
        else { const n = Math.floor(t), f = t - n; t = f === 0 ? n + 1 - 1e-9 : n + 1 - f; }   // rev() plays each cycle backwards, not the whole pattern
      }
      return t;
    },
  };
}
