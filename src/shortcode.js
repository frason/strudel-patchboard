// The short form of a patch's code (roadmap K, step M3; decision D129): where copies of a saved module write the same chain of calls, the chain is
// written once as `register('myName', x => x...)` and each copy reads `.myName()`. It is only a way of writing the code out, for copying to strudel.cc.
// The app never evaluates it, so the guard is unchanged; pasting it back in is step M1's job (src/macros.js expands it into ordinary modules).
// `my` at the front keeps a module's name from ever landing on one of Strudel's own methods.

const fnName = (name) => 'my' + (String(name).match(/[A-Za-z0-9]+/g) || ['Module']).map((w) => w[0].toUpperCase() + w.slice(1)).join('').slice(0, 30);

// the stretches of method calls (".lpf(800).room(0.4)") that the modules `ids` wrote, each unbroken apart from line breaks
function runs(code, segments, ids) {
  const out = [];
  let run = null;
  for (const s of segments) {
    const text = code.slice(s.from, s.to);
    if (!ids.has(s.node) || text[0] !== '.') { run = null; continue; }
    if (run && !code.slice(run.to, s.from).trim()) { run.to = s.to; run.calls.push(text); continue; }
    run = { from: s.from, to: s.to, calls: [text] };
    out.push(run);
  }
  return out;
}

// `compiled` is compile(graph). Returns { code, made: [{ name, fn, uses }] }, or null when no saved module's chain is written twice.
export function shortCode(compiled, graph) {
  const { code, segments } = compiled, macros = new Map();
  for (const g of graph.groups || []) if (g.macro) { if (!macros.has(g.macro)) macros.set(g.macro, []); macros.get(g.macro).push(g); }
  const made = [], cuts = [], taken = new Set();
  for (const copies of macros.values()) {
    if (copies.length < 2) continue;
    const bodies = new Map();
    for (const g of copies) {
      for (const r of runs(code, segments, new Set(g.nodes))) {
        if (r.calls.length < 2) continue;   // one call is shorter as it is
        const body = r.calls.join('');
        if (!bodies.has(body)) bodies.set(body, []);
        bodies.get(body).push(r);
      }
    }
    for (const [body, uses] of bodies) {
      if (uses.length < 2) continue;
      const base = fnName(copies[0].name);
      let fn = base;
      for (let k = 2; taken.has(fn); k++) fn = base + k;
      taken.add(fn);
      made.push({ name: copies[0].name, fn, body, uses: uses.length });
      for (const u of uses) cuts.push({ from: u.from, to: u.to, text: `.${fn}()` });
    }
  }
  if (!made.length) return null;
  let out = code;
  for (const c of cuts.sort((a, b) => b.from - a.from)) out = out.slice(0, c.from) + c.text + out.slice(c.to);
  const defs = made.map((m) => `register('${m.fn}', x => x${m.body})`).join('\n');
  const head = out.indexOf('\n\n');   // after the tempo (and any sample packs), before the first pattern
  out = head < 0 ? defs + '\n\n' + out : out.slice(0, head + 2) + defs + '\n\n' + out.slice(head + 2);
  return { code: out, made: made.map(({ name, fn, uses }) => ({ name, fn, uses })) };
}
