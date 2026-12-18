// Graph -> idiomatic Strudel code. Pure. The returned `code` string is exactly what gets evaluated.
// Alongside the code we return `segments`: which character ranges belong to which module (and which knob / step),
// which is how highlighting, hover and "who made this event" work without any second representation of the sound.
import { paramName, soundHas, parseArrangeOrder, portsOf, LAYER_FNS, MODULES, MUTE_KIND, EVERY_FNS, SOMETIMES_FNS, ratio, fmt, cellNotes, scaleCode, parseX, leafAt, stepHas, SCALES, NOTE_NAMES, noteRank, ENV_KEYS, envToWrite } from './modules.js';
import { chordSymbol, parseChord, LEGACY_NOTES } from './chords.js';
import { parseSampleSpec, sampleNameSync } from './samplesource.js';
import { guardCalls, guardCode, MAX_CHARS } from './guard.js';
import { takeToPattern } from './takecode.js';
import { inKey } from './takekey.js';
import { nodeById, wiresInto, wiresFrom, singleNoteSource, outType, effectiveKey, scopeId, expansionCost, MAX_EXPANSION } from './graph.js';
const DRAWABLE = new Set(['sine', 'sawtooth', 'square', 'triangle']);   // the Instrument sounds Harmonics can redraw from bars
const LEFTHAND = new Set(['m7', '7', '^7', '69', 'm7b5', '7b9', '7b13', 'o7', '7#11', '7#9', 'mM7', 'm6']);   // the chord kinds in Strudel's "lefthand" voicing list
const FM_WAVES = new Set(['sine', 'sawtooth', 'square', 'triangle', 'supersaw', 'pulse', 'sin', 'saw', 'sqr', 'tri', 'z_sine', 'z_sawtooth', 'z_square', 'z_triangle']);   // oscillators FM can modulate

let spent = 0, cap = Infinity;   // characters written so far in this compile, and the most the guard would accept: writing stops there instead of building megabytes the guard then refuses
const OVER = new Error('the board would write more code than the guard accepts');
// which Mixer strip (or Duck trigger) a stretch of code feeds, so a played event lights only the strip whose branch made it. Copies the parts: they may be shared between branches.
const tagParts = (parts, key, val) => parts.map((q) => (q.nl !== undefined ? q : { ...q, [key]: [...(q[key] || []), val] }));
const S = (t, meta = {}) => { spent += String(t).length; if (spent > cap) throw OVER; return { t, ...meta }; };
const NL = (d) => { spent += 1 + 2 * d; if (spent > cap) throw OVER; return { nl: d }; };   // a new line and its indentation count too: the guard measures the whole code

function chain(base, calls, depth, inline) {
  const out = [...base];
  for (const c of calls) {
    if (!inline) out.push(NL(depth + 1));
    out.push(...c);
  }
  return out;
}

const q = (s) => JSON.stringify(String(s));

const modp = (a, b) => ((a % b) + b) % b;
// scale degree -> note name, the way Strudel's scale("C3:major") reads it
export function degreeName(key, d) {
  const iv = SCALES[key.scale] || SCALES.major, rootPc = NOTE_NAMES.indexOf(String(key.root).toLowerCase()), abs = (rootPc < 0 ? 0 : rootPc) + iv[modp(d, iv.length)] + 12 * Math.floor(d / iv.length);
  return NOTE_NAMES[modp(abs, 12)] + (3 + Math.floor(abs / 12));
}


// text of one step, with repeats ([..]*2) and brackets ([a b]) and length (@2). leaf() renders one leaf value.
export function stepText(t, leaf) {
  if (t.rest) return '~';
  const x = parseX(t.cell);
  let out;
  if (x.type === 'sub') {   // a part with len > 1 is held for that many parts (d3@2); the parts it covers are not written (the same rule as a held step at the top level)
    const parts = [];
    for (let k = 0; k < x.n;) {
      const lf = leafAt(t.cell, k), w = Math.max(1, Math.min(lf.len || 1, x.n - k)), txt = leaf(lf, t);
      if (txt === '~') { parts.push('~'); k += 1; } else { parts.push(w > 1 ? txt + '@' + w : txt); k += w; }
    }
    out = '[' + parts.join(' ') + ']';
  } else out = leaf(t.cell, t);
  if (x.type === 'rep') out += '*' + x.n;
  if (t.len > 1) out += '@' + t.len;
  return out;
}

// what an empty patch shows in the code panel: the board's own hint, not the person's text
// How high the sound can go before the Instrument's low-pass filter (and any Filter module before a Harmonics module) takes it away:
// the cutoff, the lowest note that plays (or C3 when it cannot be read) and the highest harmonic of that note below about one and a half times the cutoff.
export function audibleLimit(g, n, picked = null) {
  let cutoff = 20000, cur = n, synth = null;
  for (let hop = 0; hop < 8 && cur; hop++) {
    const w = wiresInto(g, cur.id, 'in')[0], src = w && nodeById(g, w.from.node);
    if (!src) break;
    if (src.type === 'synth') { synth = src; const lp = Number(src.params.lpf); if (lp > 0 && lp < cutoff && !wiresInto(g, src.id, 'p:lpf').length) cutoff = lp; break; }
    if (src.type === 'filter' && src.params.type === 'lpf' && !wiresInto(g, src.id, 'p:cutoff').length) { const c = Number(src.params.cutoff); if (c > 0 && c < cutoff) cutoff = c; }
    cur = src;
  }
  let lowestHz = 130.81, lowestPickedHz = null;
  const w2 = synth && wiresInto(g, synth.id, 'in')[0], s2 = w2 && nodeById(g, w2.from.node);
  if (s2 && (s2.type === 'melody' || s2.type === 'notetext')) {
    let names = [];
    if (s2.type === 'notetext') names = String(s2.params.text || '').match(/[a-g][#b]?-?\d/gi) || [];
    else { const key = effectiveKey(g, s2); for (const c of s2.params.cells || []) for (const lf of [c, ...(c.sub || [])]) for (const x of cellNotes(lf, !!key)) names.push(key ? degreeName(key, x) : String(x)); }
    const toMidi = (nm) => { const m = /^([a-g])([#b]?)(-?\d+)$/i.exec(nm); return m ? 12 * (Number(m[3]) + 1) + ({ c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 })[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) : null; };
    const midis = names.map(toMidi).filter((x) => x !== null), pm = picked ? midis.filter((x) => picked.has(x % 12)) : [];
    if (midis.length) lowestHz = 440 * 2 ** ((Math.min(...midis) - 69) / 12);
    if (pm.length) lowestPickedHz = 440 * 2 ** ((Math.min(...pm) - 69) / 12);
  }
  void noteRank;
  const upTo = (hz) => (cutoff >= 20000 ? 99 : Math.max(1, Math.floor((1.5 * cutoff) / hz)));
  return { cutoff, lowestHz: Math.round(lowestHz * 10) / 10, maxHarmonic: upTo(lowestHz), pickedHz: lowestPickedHz && Math.round(lowestPickedHz * 10) / 10, maxHarmonicPicked: lowestPickedHz ? upTo(lowestPickedHz) : upTo(lowestHz) };
}

// Every Bank sample or Source whose sound is heard at module `id`, through any sound cable and any module in between (a Stack, a Mixer, a Fast with two inputs ...).
export function soundsUpstream(g, id) {
  const seen = new Set(), out = [], todo = [id];
  while (todo.length && seen.size < 400) { const c = todo.pop(); if (seen.has(c)) continue; seen.add(c); for (const w of g.wires) if (w.to.node === c && !w.to.port.startsWith('p:') && w.to.port !== 'order' && w.to.port !== 'kick') { const u = nodeById(g, w.from.node); if (u && !(u.muted && MUTE_KIND[u.type] === 'silence')) { if (u.type === 'sample' || u.type === 'samplesource') out.push(u); else todo.push(u.id); } } }   // only cables that carry sound: not a number cable, the Arrange order, a Duck's trigger, or a muted source
  return out;
}
// What a Slice really cuts, in one place for the compiler and the picture. Strudel's slice lets a begin or end already on the sound win over its own, so a trimmed sound cannot simply be sliced:
//   plain   - no sound upstream is trimmed: the whole file, `slice(n, order)`
//   bounds  - every sound upstream has the same start and end (and it is a slice): the parts are laid inside it, `slice([b0, ..., bn], order)`
//   dropped - the sounds disagree (some trimmed, some not, or different trims), or it is a splice (it cannot take boundaries): the trim is not used, each whole file is cut
// The dragged cut positions of a Slice: `parts - 1` numbers rising strictly inside the played range, or null (equal parts). `valid` is false when something was written but cannot be used.
export function sliceCuts(p, k, range) {
  const text = String(p.cuts ?? '').trim();
  if (!text) return { cuts: null, valid: true };
  if (!/^[0-9. ]+$/.test(text)) return { cuts: null, valid: false };
  const xs = text.split(/\s+/).map(Number), [b, e] = range;
  const ok = xs.length === k - 1 && xs.every((x, i) => Number.isFinite(x) && x > b && x < e && (i === 0 || x > xs[i - 1]));
  return ok ? { cuts: xs, valid: true } : { cuts: null, valid: false };
}
export function sliceCut(g, node) {
  const sources = soundsUpstream(g, node.id), trimOf = (u) => [Number(u.params.begin) || 0, u.params.end === undefined ? 1 : Number(u.params.end)];
  const ranges = sources.map(trimOf), trimmed = sources.filter((u, i) => ranges[i][0] !== 0 || ranges[i][1] !== 1);
  const fn = node.params.mode === 'splice' ? 'splice' : 'slice';
  if (!trimmed.length) return { mode: 'plain', range: [0, 1], trimmed, fn };
  const allSame = ranges.every((r) => r[0] === ranges[0][0] && r[1] === ranges[0][1]);
  if (fn === 'slice' && allSame) return { mode: 'bounds', range: [ranges[0][0], ranges[0][1]], trimmed, fn };
  return { mode: 'dropped', range: [0, 1], trimmed, fn, why: fn === 'splice' ? 'splice' : 'different' };
}

function chordCycles(g, cn) {
  const p = cn.params || {}, key = effectiveKey(g, cn), out = [];
  for (let i = 0; i < p.steps; i++) {
    const c = (p.cells || [])[i] || {}, sym = key ? chordSymbol(key, c.d) : c.sym, len = sym ? Math.max(1, Math.min(c.len || 1, p.steps - i)) : 1;
    for (let k = 0; k < len; k++) out.push(sym || null);
    i += len - 1;
  }
  return out;
}
// "The chord only": an Arpeggiate right after a Chord Sequencer, every chord of which is in the legacy voicing list (that list has no sus, 6, 9 chords: they would be silent).
function ownArpChords(g, cn, an) {
  if (!cn || cn.type !== 'chords' || (cn.params || {}).dict || !an || an.type !== 'arp' || (an.params || {}).tones === 'voicing') return null;
  const syms = chordCycles(g, cn).filter(Boolean);
  return syms.length && syms.every((sym) => { const c = parseChord(sym); return c && LEGACY_NOTES[c.q] }) ? chordCycles(g, cn) : null;
}
// whether an Arpeggiate takes its count of notes from each chord, so its "chord notes" dial does nothing
export function arpFollows(g, node) {
  const w = wiresInto(g, node.id, 'in')[0], cn = w && nodeById(g, w.from.node);
  return (['0 1 2', '2 1 0', '0 1 2 1'].includes(node.params.style) && !!ownArpChords(g, cn, node) && cn.params.mode === 'turns');
}
// text a Note filter or Harmonics can read: plain note names and chords of them, not numbers or other words
function plainNoteText(text) {
  if (/(^|[\s\[<,])-?\d/.test(text) || /[a-z]/i.test(text.replace(/[a-g][#b]?-?\d/gi, ''))) return false;   // a number on its own, a word, or a note name without its octave (c, g)   // numbers or other words: not plain note names
  if (/,/.test(text.replace(/\[[a-g][#b]?-?\d(?:\s*,\s*[a-g][#b]?-?\d)+\]/gi, ''))) return false;   // stacks that are not a plain chord
  return true;
}
// whether a Note filter has a list of notes it can read: 'ok', 'cable' (the notes arrive by cable) or 'other' (something is in the way)
export function noteFilterSource(g, node) {
  const w = wiresInto(g, node.id, 'in')[0], src = w && nodeById(g, w.from.node);
  const cabled = src?.type === 'notetext' && wiresInto(g, src.id, 'p:text').length > 0;
  const readable = !!src && (src.type === 'melody' || (src.type === 'notetext' && !cabled && plainNoteText(String(src.params.text || ''))));
  return { src, state: cabled ? 'cable' : readable ? 'ok' : 'other' };
}

export const EMPTY_NOTE = '// Add an Output module and wire a sound into it';
export function compile(g) {
  spent = 0; cap = MAX_CHARS;
  try {
    const r = compileBoard(g, null);
    if (r.code === r.run) return r;   // no Source: nothing was renamed
    // a Source's readable name must not be a sound name something else on the board uses (a synth wave, a drum, a Strudel Code source ...): written again with every name in the first run's strings set aside
    const words = new Set(); for (const m of r.run.matchAll(/"((?:[^"\\]|\\.)*)"/g)) for (const w of m[1].split(/[^A-Za-z0-9_]+/)) if (w) words.add(w);
    spent = 0; return compileBoard(g, words);
  } catch (e) {
    if (e !== OVER) throw e;
    return { code: 'setcpm(120/4)\n\n// this board is too large to write: it would produce more code than the safety check accepts', run: 'setcpm(120/4)\n\n// this board is too large to write: it would produce more code than the safety check accepts', segments: [], lines: [{ from: 0, to: 0, text: '', notes: [] }], issues: [{ msg: `This board would write more than ${MAX_CHARS.toLocaleString('en')} characters of code (cables that fan out repeat modules, and a Take repeats all its notes each time): nothing is written. Plug fewer cables into the same module, or bake the part into one.` }], played: 0, refused: true };
  } finally { cap = Infinity; }
}
function compileBoard(g, reserved) {
  const issues = [];
  // the compiler writes a module once for every path that reaches it: a board whose cables fan out so that this is past the limit is not written at all (a few modules can ask for gigabytes), on every route a board takes in
  const cost = expansionCost(g);
  if (cost > MAX_EXPANSION) return { code: 'setcpm(120/4)\n\n// this board is too tangled to write: its cables fan out so that modules would be written over and over', run: 'setcpm(120/4)\n\n// this board is too tangled to write: its cables fan out so that modules would be written over and over', segments: [], lines: [{ from: 0, to: 0, text: '', notes: [] }], issues: [{ msg: `The cables fan out so that this board would be written ${cost >= 1e12 ? 'more than a trillion' : cost.toLocaleString('en')} times over (the limit is ${MAX_EXPANSION.toLocaleString('en')}): nothing is written.` }], played: 0, refused: true };
  let acidNode = null;
  const mutedOut = new Set(); // modules that are silent on purpose (muted, or fed only by muted ones): not worth a warning
  const stack = [];
  const nodeLabel = (n) => MODULES[n.type].title;

  // compile whatever is wired into one input port (first wire). null = nothing / silent.
  // The chord each cycle of a Chord Sequencer plays ('turns' mode: one chord per cycle, a held chord fills its cycles), as the same symbols the chords case writes.
  // A Slice sets its own begin and end for every part, and in Strudel a begin or end already on the sound wins over it ({begin, end, ...sound}), so
  // s("x").end(0.85).slice(7, "0 1 3 6") ends every part at 0.85. A trimmed Source (or Bank Sample) feeding a Slice therefore does not write its own begin and end:
  // the Slice writes the trim itself as the part boundaries, slice([0, 0.12, ...], order).
  // Source names. The code a person sees, copies and opens in strudel.cc must play in Strudel, which has no sound called pbsrc_<hash>: so it names each file the way
  // Strudel itself does, samples({ thailand: ['Thailand.wav'] }, 'github:owner/repo/ref') and s("thailand"). The hashed name stays what the app runs (`run`).
  const sourceAlias = new Map();   // canonical spec -> readable name
  const aliasTaken = new Set();
  const bankWords = new Set(g.nodes.filter((x) => x.type === 'sample').flatMap((x) => String(x.params.name || '').split(/[^A-Za-z0-9_]+/)).filter(Boolean));
  const aliasFor = (ps) => {
    if (sourceAlias.has(ps.canonical)) return sourceAlias.get(ps.canonical);
    const file = ps.path.split('/').pop(), stem = file.replace(/\.[^.]*$/, '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
    let base = stem || 'sample'; if (/^[0-9]/.test(base)) base = 'src_' + base;
    let a = base, i = 2; while (aliasTaken.has(a) || bankWords.has(a) || (reserved && reserved.has(a))) a = base + '_' + i++;
    aliasTaken.add(a); sourceAlias.set(ps.canonical, a); return a;
  };
  const sliceTrim = new Set();
  const upstreamSounds = (id) => soundsUpstream(g, id);
  // The module that asked for the code being written now (its consumer). A Chord Sequencer chooses its voicing list by WHICH branch it is written for: an Arpeggiate
  // right after it that plays "the chord only" needs the chord's own notes, but a sibling branch (a Synth, an unconnected Arpeggiate) must keep the chosen list (0015 F4).
  let via = null;
  const through = (consumer, node, depth, inline) => { const prev = via; via = consumer; try { return compileNode(node, depth, inline); } finally { via = prev; } };
  const bypassUp = new Map();   // while a switched-off effect is written as a comment: the code of what feeds it, so it is built once
  function input(n, portId, depth, inline) {
    if (portId === 'in' && bypassUp.has(n.id)) return bypassUp.get(n.id);
    const ws = wiresInto(g, n.id, portId);
    if (!ws.length) return null;
    if (ws.length > 1 && portsOf(n).find((q) => q.id === portId)?.multi) {   // several cables into one input (Slow, Fast): they play together, as stack(a, b)
      const args = ws.map((w) => through(n, nodeById(g, w.from.node), depth + 1, false)).filter(Boolean);
      if (!args.length) return null;
      if (args.length === 1) return args[0];
      const m = { node: n.id, role: 'fn' }, parts = [S('stack(', { ...m, note: 'stack(a, b) plays the patterns plugged into this input at the same time; what follows applies to all of them.' })];
      args.forEach((a, i) => { parts.push(NL(depth + 1), ...a); if (i < args.length - 1) parts.push(S(',', m)); });
      parts.push(NL(depth), S(')', m));
      return parts;
    }
    return through(n, nodeById(g, ws[0].from.node), depth, inline);
  }

  // The number plugged into a knob's cable jack. A Macro is mapped to the knob it drives: "sweep" stretches it across the knob's whole
  // range (.range(lo, hi), with a curve for knobs that are logarithmic), "multiply" scales the knob's own setting (.mul(setting)).
  // A Random: rand (a new number each step or cycle) or perlin (a smooth wander), bent to the dial's own curve and always inside the dial's range.
  function randomTokens(src, spec, target = {}) {
    const p = src.params, m = { node: src.id, role: 'fn' };
    let lo = Number(p.min), hi = Number(p.max);
    if (lo > hi) [lo, hi] = [hi, lo];
    const bounded = spec && !spec.dyn && Number.isFinite(spec.min) && Number.isFinite(spec.max);
    if (bounded) {
      if (lo < spec.min || hi > spec.max) issues.push({ node: src.id, msg: `Random goes from ${fmt(lo)} to ${fmt(hi)}, but "${paramName(spec, target)}" only goes from ${fmt(spec.min)} to ${fmt(spec.max)}: it is kept inside that range.` });
      const a = Math.max(lo, spec.min), b = Math.min(hi, spec.max);
      if (a <= b) { lo = a; hi = b; } else { lo = spec.min; hi = spec.max; }
    }
    // Whole numbers come from the whole numbers INSIDE the range (0018 F6): rounding a number that was only bounded could land outside it (a feedback of 1 on a knob that stops at 0.95).
    // Stretching 0 to 1 over (first whole number - 0.5) to (last whole number + 0.5) and then rounding gives each whole number inside an equal share. Where there is none, no rounding is written and the issue says so.
    let whole = p.whole === 'whole';
    if (whole) {
      const first = Math.ceil(lo - 1e-9), last = Math.floor(hi + 1e-9);
      if (first > last) { whole = false; issues.push({ node: src.id, msg: `Random is set to whole numbers, but there is no whole number between ${fmt(lo)} and ${fmt(hi)}${bounded ? ' (the range of "' + paramName(spec, target) + '")' : ''}, so it gives numbers with decimals.` }); }
      else { lo = first - 0.5; hi = last + 0.5; }
    }
    const glide = p.rate === 'glide', log = !!(bounded && spec.log);
    const base = glide ? 'perlin' : 'rand';
    const toks = [S(base, { ...m, note: glide ? 'perlin is smooth random noise: it drifts between 0 and 1 instead of jumping.' : 'rand is a random number between 0 and 1, different every time it is asked.' })];
    if (log) toks.push(S('.pow(3)', { ...m, note: '.pow(3) bends the random numbers to favour the low end, like this dial\'s own scale does.' }));
    toks.push(S(`.range(${fmt(lo)}, ${fmt(hi)})`, { ...m, note: `.range(${fmt(lo)}, ${fmt(hi)}) stretches 0 to 1 across the range${bounded ? ' of this dial' : ''}.` }));
    if (glide) { if (Number(p.slow) !== 1) toks.push(S(`.slow(${fmt(Number(p.slow))})`, { ...m, note: `.slow(${fmt(Number(p.slow))}) makes the wandering take ${fmt(Number(p.slow))} cycles.` })); }
    else { const n = p.rate === 'cycle' ? 1 : Math.max(1, Math.round(Number(p.steps))); toks.push(S(`.segment(${n})`, { ...m, note: `.segment(${n}) takes ${n} random number${n > 1 ? 's' : ''} per cycle and holds each one until the next.` })); }
    if (whole) toks.push(S('.round()', { ...m, note: '.round() makes every number a whole number (the range above is stretched half a step past the first and last whole numbers, so every whole number inside the dial gets an equal share and none lands outside it).' }));
    if (!glide && Number(p.loop) > 0) toks.push(S(`.ribbon(${Number(p.loop)}, 1)`, { ...m, role: 'knob', key: 'loop', note: `ribbon(${Number(p.loop)}, 1) takes cycle ${Number(p.loop)} of the randomness and repeats it forever, so it stops changing.` }));
    return toks;
  }

  function numInput(n, spec, value, depth) {
    const ws = wiresInto(g, n.id, 'p:' + spec.key);
    if (!ws.length) return null;
    const src = nodeById(g, ws[0].from.node);
    if (src && src.type === 'macro') {
      const base = compileNode(src, depth, true);
      if (!base) return null;
      const mm = { node: src.id, role: 'fn' };
      if (src.params.mode === 'multiply') return [...base, S(`.mul(${spec.thirds ? ratio(value) : fmt(value)})`, { ...mm, note: `.mul(${spec.thirds ? ratio(value) : fmt(value)}) multiplies the macro by this knob's own setting (${spec.thirds ? ratio(value) : fmt(value)}), so the knob keeps its balance and the macro scales it.` })];
      const [lo, hi] = spec.fresh || [spec.min, spec.max];   // notes sweep two octaves, not the whole keyboard
      return [...base, S(`${spec.log ? '.pow(3)' : ''}.range(${fmt(lo)}, ${fmt(hi)})`, { ...mm, note: `.range(${fmt(lo)}, ${fmt(hi)}) stretches the macro (0 to 1) across this knob's whole range${spec.log ? '; .pow(3) bends it so the low end gets more room, like the knob does' : ''}.` })];
    }
    if (src && src.type === 'random') return randomTokens(src, spec, n.params);
    if (src && src.type === 'numpat' && Number.isFinite(spec.min) && Number.isFinite(spec.max) && !spec.dyn) {   // a pattern whose numbers do not fit the dial it drives
      const bad = [...new Set(String(src.params.text || '').split(/[\s\[\]<>,|()]+/).map((t) => /^-?\d*\.?\d+/.exec(t)?.[0]).filter((x) => x !== undefined).map(Number).filter((v) => v < spec.min || v > spec.max))];
      if (bad.length) issues.push({ node: src.id, msg: `Number Pattern has ${bad.join(', ')}, but "${paramName(spec, n.params)}" only goes from ${fmt(spec.min)} to ${fmt(spec.max)}` });
    }
    return input(n, 'p:' + spec.key, depth, true);
  }

  // one method call carrying a knob: .lpf(800) or .lpf(sine.range(200, 2000).slow(4))
  function knobCall(n, spec, name, depth, opts = {}) {
    const p = n.params;
    const meta = { node: n.id, role: 'knob', key: spec.key };
    const value = p[spec.key];
    const wired = spec.wire ? numInput(n, spec, value, depth) : null;
    const say = wired
      ? `${name}(…) — the "${paramName(spec, n.params)}" knob is driven by a number cable, so it changes while playing.`
      : opts.say || `${name}(${spec.thirds ? ratio(value) : fmt(value)}) — the "${paramName(spec, n.params)}" knob.`;
    if (wired) return [S(`.${name}(`, { ...meta, note: say }), ...wired.map((x) => ({ ...x, role: x.role })), S(')', meta)];
    if (!(spec.always || value !== spec.def)) return null;
    if (n.type === 'distortion' && spec.key === 'amount' && value === 0) return null;   // distort(0) is not "no distortion" (it turns the sound down): 0 means the knob is not used, so nothing is written
    const txt = spec.str ? q(value) : spec.thirds ? ratio(value) : fmt(value);
    return [S(`.${name}(${txt})`, { ...meta, note: say })];
  }

  function paramCalls(n, depth, skip = [], force = []) {
    const def = MODULES[n.type];
    const calls = [];
    for (const spec of def.params) {
      if (!spec.call || skip.includes(spec.key)) continue;
      if (spec.onlyWave && n.params.wave !== spec.onlyWave) continue;
      if (spec.onlySound && !soundHas(n, spec.onlySound)) continue;
      if (spec.autoBelow0 && !(n.params[spec.key] >= 0) && !wiresInto(g, n.id, 'p:' + spec.key).length) continue;   // auto: not written, so Strudel chooses
      if (spec.key === 'name') continue;
      if (n.type === 'fm' && /^(attack|decay|sustain)[2-4]?$/.test(spec.key)) continue;   // the brightness envelopes are written together, below
      const c = knobCall(n, force.includes(spec.key) ? { ...spec, always: true } : spec, spec.call, depth, { say: SAY[spec.call]?.(n.params[spec.key], spec) });
      if (c) calls.push(c);
    }
    if (n.type === 'fm') {
      // Each operator's brightness envelope: Strudel only applies one once a fm envelope call is present, and gives the missing stages odd defaults,
      // so all three are written together, and only when the brightness is not steady (sustain below 1, or an attack).
      const pick = (key) => def.params.find((x) => x.key === key);
      for (const k of [1, 2, 3, 4]) {
        const sfx = k === 1 ? '' : String(k), A = pick('attack' + sfx), D = pick('decay' + sfx), Sx = pick('sustain' + sfx);
        const on = n.params[Sx.key] !== 1 || n.params[A.key] > 0;   // sustain 1 with no attack is a steady brightness: the same as no envelope, so nothing is written
        if (!on) continue;
        const say = (what) => `${what} — the brightness of operator ${k}'s modulation over the note (${k === 1 ? 'the one you hear moving' : 'drawn in the FM module'}).`;
        if (n.params[A.key] > 0) { const c = knobCall(n, { ...A, always: true }, A.call, depth, { say: say(`${A.call}(${fmt(n.params[A.key])}) is the time to reach full strength`) }); if (c) calls.push(c); }
        for (const sp of [D, Sx]) { const c = knobCall(n, { ...sp, always: true }, sp.call, depth, { say: say(`${sp.call}(${fmt(n.params[sp.key])}) is the ${sp === D ? 'time to fall to the sustain level' : 'level it holds'}`) }); if (c) calls.push(c); }
      }
    }
    return calls;
  }

  // "steady pace": every step keeps the length it has in an 8-step cycle, so more steps make a longer loop ("[ ... ]/2" for 16) and fewer make a shorter one ("[ ... ]/0.5" for 4). steps/8 is always exact to 3 decimals.
  const paceWrap = (p) => (p.mode === 'pace' && p.steps !== 8 ? ['[', `]/${fmt(p.steps / 8)}`] : ['', '']);
  const paceCall = (n, m) => (n.params.mode === 'pace' && n.params.steps !== 8 ? [S(`.slow(${fmt(n.params.steps / 8)})`, { ...m, role: 'fn', note: `slow(${fmt(n.params.steps / 8)}): the steps keep the pace of an 8-step cycle, so ${n.params.steps} steps take ${fmt(n.params.steps / 8)} cycles.` })] : null);

  function stepTokens(n, deg = false) {
    const { steps, cells, mode } = n.params;
    const pitched = n.type === 'melody';
    const tokens = [];
    for (let i = 0; i < steps; i++) {
      const c = cells[i];
      const len = Math.max(1, Math.min(c.len || 1, steps - i));
      const rest = !stepHas(c, deg, pitched);
      tokens.push({ step: i, rest, cell: c, len: rest ? 1 : len, vel: c.vel ?? 1 });
      i += (rest ? 1 : len) - 1;
    }
    return { tokens, wrap: mode === 'turns' ? ['<', '>'] : paceWrap(n.params) };
  }

  // ---- harmonics on some notes only ----
  const pcOfName = (w) => { const m = /^([a-g])([#b]?)(-?\d+)?$/i.exec(String(w)); return m ? (({ c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 })[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12 : -1; };
  // the notes that feed a Harmonics module, when the pattern can be read from the module itself: Harmonics <- effects <- Instrument <- Melody Sequencer or Note Pattern, with nothing that moves notes in time in between
  function accentSource(n) {
    let cur = n;
    for (let hop = 0; hop < 8; hop++) {
      const w = wiresInto(g, cur.id, 'in')[0], src = w && nodeById(g, w.from.node);
      if (!src) return { ok: false, why: 'nothing is plugged in' };
      if (src.type === 'synth') {
        if (wiresInto(g, src.id, 'rhythm').length) return { ok: false, why: 'a rhythm cable moves the notes' };
        const w2 = wiresInto(g, src.id, 'in')[0], s2 = w2 && nodeById(g, w2.from.node);
        if (!s2) return { ok: false, why: 'the Instrument has no notes' };
        if (s2.type === 'notetext' && wiresInto(g, s2.id, 'p:text').length) return { ok: false, why: 'the Note Pattern gets its notes by cable' };   // its typed text is not what plays
        if (s2.type === 'melody' || s2.type === 'notetext') return { ok: true, node: s2 };
        return { ok: false, why: `${MODULES[s2.type].title} sits between the notes and the Instrument` };
      }
      if (MODULES[src.type]?.cat !== 'effect' || src.type === 'orbit' || src.type === 'duck') return { ok: false, why: `${MODULES[src.type]?.title || 'a module'} sits between the Instrument and Harmonics` };
      cur = src;
    }
    return { ok: false, why: 'too many modules in between' };
  }
  // the same steps as the notes, with `hi` where the note is one of the picked pitch classes (a chord counts when any of its notes is) and `lo` elsewhere; rests stay rests. null when that cannot be done.
  function noteMask(srcNode, picked, hi, lo) {
    const word = (names) => (names.some((nm) => picked.has(pcOfName(nm))) ? fmt(hi) : fmt(lo));
    if (srcNode.type === 'melody') {
      const key = effectiveKey(g, srcNode), { tokens, wrap } = stepTokens(srcNode, !!key);
      const leaf = (lf) => { const ns = cellNotes(lf, !!key); if (!ns.length) return '~'; return word(key ? ns.map((d) => degreeName(key, d)) : ns.map(String)); };
      return wrap[0] + tokens.map((t) => stepText(t, leaf)).join(' ') + wrap[1];
    }
    const text = String(srcNode.params.text || '');
    if (!plainNoteText(text)) return null;
    return text.replace(/\[([a-g][#b]?-?\d(?:\s*,\s*[a-g][#b]?-?\d)+)\]|([a-g][#b]?-?\d)/gi, (m0, chord, one) => word(chord ? chord.split(',').map((x) => x.trim()) : [one]));
  }

  function seqString(n, tokens, wrap, text, extra) {
    const meta = { node: n.id, role: 'mini', ...extra };
    const parts = [S('"' + wrap[0], meta)];
    tokens.forEach((t, i) => {
      if (i) parts.push(S(' ', meta));
      parts.push(S(text(t), { ...meta, step: t.step }));
    });
    parts.push(S(wrap[1] + '"', meta));
    return parts;
  }

  function compileNode(n, depth, inline) {
    if (!n) return null;
    if (stack.includes(n.id)) {
      issues.push({ node: n.id, msg: 'feedback loop — cable ignored' });
      return null;
    }
    stack.push(n.id);
    try {
      return compileInner(n, depth, inline);
    } finally {
      stack.pop();
    }
  }

  // A switched-off effect stays in the code, as comment lines: the effect is built as if it were on, on top of the same input, and every line it adds gets "// " in front.
  // Only in a chain written one call to a line (inline code would comment out whatever follows it), and not for modules that change something elsewhere in the code.
  function commentedOut(n, up, depth, inline) {
    if (!up || inline || ['acid', 'orbit', 'duck', 'fx', 'code'].includes(n.type)) return up;
    const kept = issues.length;
    let on = null;
    bypassUp.set(n.id, up);
    try { on = compileInner({ ...n, muted: false }, depth, inline); } catch (e) { if (e === OVER) throw e; on = null; } finally { bypassUp.delete(n.id); issues.length = kept; }
    if (!on || on.length <= up.length || up.some((x, i) => on[i] !== x)) return up;
    const out = [...up];
    let fresh = false;
    for (const t of on.slice(up.length)) {
      if (t.nl !== undefined) { out.push(t); fresh = true; continue; }
      if (fresh) { out.push(S('// ', { node: n.id, role: 'off' })); fresh = false; }
      out.push(S(t.t, { node: n.id, role: 'off' }));
    }
    out.push({ ...NL(depth + 1), soft: true });   // so the next token never lands on the comment's line; dropped when a new line follows anyway
    return out;
  }

  // A section of a Sequence or Arrange whose sound is muted still takes its turn, silently: dropping it would shorten the song.
  function mutedSection(n, port) {
    const ws = wiresInto(g, n.id, port);
    if (!ws.length || !ws.every((w) => mutedOut.has(w.from.node))) return null;
    return [S('s("~") /* muted */', { node: ws[0].from.node, role: 'off', note: 's("~") is a rest: the muted part keeps its turn, so the song stays the same length.' })];
  }

  function compileInner(n, depth, inline) {
    if (n.muted && MUTE_KIND[n.type]) {
      if (MUTE_KIND[n.type] === 'bypass') return commentedOut(n, input(n, 'in', depth, inline), depth, inline);
      mutedOut.add(n.id);
      return null;
    }
    const def = MODULES[n.type];
    const p = n.params;
    const m = { node: n.id };

    switch (n.type) {
      case 'melody': {
        const key = effectiveKey(g, n);
        const { tokens, wrap } = stepTokens(n, !!key);
        const noteLeaf = (lf) => { const ps = cellNotes(lf, !!key).slice().sort((a, b) => (key ? a - b : 0)); return ps.length ? (ps.length > 1 ? `[${ps.join(',')}]` : String(ps[0])) : '~'; };
        const text = (t) => stepText(t, noteLeaf);
        const say = key
          ? `n("…") is the melody as scale degrees: 0 is the key's root note, 1 the next note of the scale, and so on (negative numbers go below). ~ is a rest; [0,2,4] is a chord${p.mode === 'turns' ? '; <> plays one step per cycle' : ''}.`
          : `note("…") is the melody. Each word is a step; ~ is a rest; [c3,e3,g3] plays several notes at once; [a b] squeezes steps into one slot; *2 repeats${p.mode === 'turns' ? '; <> plays one step per cycle' : ''}.`;
        const base = [S(key ? 'n(' : 'note(', { ...m, role: 'fn', note: say }), ...seqString(n, tokens, wrap, text), S(')', m)];
        const calls = [];
        if (key) {
          const sc = key.prog || scaleCode(key.root, key.scale);
          calls.push([S(`.scale(${q(sc)})`, { node: key.node, role: 'knob', key: key.prog ? 'prog' : 'scale', note: key.prog ? `scale("${sc}") changes the scale as the song goes: <> plays one scale per cycle, ! repeats it. The degrees stay the same.` : `scale("${sc}") turns the degrees into real notes of ${key.root} ${key.scale}. Change the key and every melody using it follows.` })]);
        }
        if (tokens.some((t) => !t.rest && t.vel !== 1)) {
          const vs = seqString(n, tokens, wrap, (t) => stepText(t, (lf) => (cellNotes(lf, !!key).length ? fmt(t.vel) : '~')), { role: 'vel' });
          calls.push([S('.velocity(', { ...m, role: 'fn', note: 'velocity("…") sets how hard each step is played (0 to 1), in the same step order.' }), ...vs, S(')', m)]);
        }
        return chain(base, calls, depth, inline);
      }
      case 'hitpattern': if (!String(p.text ?? '').trim()) issues.push({ node: n.id, msg: 'Hit Pattern is empty, so there are no hits. Type x for a hit and ~ for a rest.' });
        return [S('/* Hit Pattern */ ', { ...m, role: 'comment', note: 'A comment that says this rhythm came from a Hit Pattern module, so pasting the code back brings the module back.' }), S(q(String(p.text ?? '').trim() || '~'), { ...m, role: 'mini', note: 'a rhythm in mini-notation: x is a hit, ~ a rest, @3 holds for 3 steps, *2 repeats, [x x] squeezes two hits into one step.' })];
      case 'notetext': {   // a melody written as text: note("…") with an optional matching .velocity("…")
        const m2 = { ...m, role: 'mini' };
        const cable = wiresInto(g, n.id, 'p:text')[0];
        if (cable) {   // the notes come from a number: a Wave is read `segment` times a cycle, a pattern of numbers already has its own steps
          const nums = numInput(n, def.params[0], 60, depth);
          if (!nums) return silent(n, 'notes');
          const from = nodeById(g, cable.from.node), stepped = from?.type === 'numpat' || (from?.type === 'random' && from.params.rate !== 'glide');   // a gliding Random never stops moving: it has to be read `segment` times, like a Wave
          const scaled = p.scale && p.scale !== 'off', scale = scaled ? `${p.root}${p.octave}:${String(p.scale).replace(/ /g, ':')}` : '';
          const head = [S(scaled ? 'n(' : 'note(', { ...m, role: 'fn', note: scaled ? 'n(…) takes steps of a scale from the number plugged in: 0 is the first note of the scale, 1 the next.' : 'note(…) takes its notes from the number plugged in: 60 is middle C, and each step up of 1 is one key higher.' }), ...nums,
            ...(stepped ? [] : [S(`.segment(${fmt(p.segment)})`, { ...m, role: 'knob', key: 'segment', note: `segment(${fmt(p.segment)}) reads the number ${fmt(p.segment)} times in each cycle, one note each time.` })]), S(')', m),
            ...(scaled ? [S(`.scale(${q(scale)})`, { ...m, role: 'knob', key: 'scale', note: `scale("${scale}") turns those steps into notes of the scale.` })] : [])];
          const vel = String(p.vel || '').trim();
          return chain(head, vel ? [[S('.velocity(', { ...m, role: 'fn', note: 'velocity("…") sets how hard each step is played (0 to 1).' }), S(q(vel), m2), S(')', m)]] : [], depth, inline);
        }
        const base = [S('note(', { ...m, role: 'fn', note: 'note("…") is the melody written out as text. Each word is a step; @3 holds a note for 3 steps; ~ is a rest; [c3,e3,g3] plays several notes at once.' }), S('/* Note Pattern */ ', { ...m, role: 'comment', note: 'A comment that says this melody came from a Note Pattern module, so pasting the code back brings the module back.' }), S(q(String(p.text || '~').trim() || '~'), m2), S(')', m)];
        const calls = [];
        if (String(p.vel || '').trim()) calls.push([S('.velocity(', { ...m, role: 'fn', note: 'velocity("…") sets how hard each step is played (0 to 1). It needs the same steps as the notes.' }), S(q(String(p.vel).trim()), m2), S(')', m)]);
        return chain(base, calls, depth, inline);
      }
      case 'chords': {
        const key = effectiveKey(g, n);
        if (key?.prog) issues.push({ node: n.id, msg: `The Key plugged in changes scale as the song goes (${key.prog}), but chords are voiced in its first key, ${key.root} ${key.scale}.` });
        const meta = { ...m, role: 'mini' };
        const toks = [];
        let outOfScale = false;
        for (let i = 0; i < p.steps; i++) {
          const c = p.cells[i] || {};
          const sym = key ? chordSymbol(key, c.d) : c.sym;
          if (key && c.d && !sym && !outOfScale) { outOfScale = true; issues.push({ node: n.id, msg: `${nodeLabel(n)}: a chord on step ${i + 1} would need notes outside the ${key.scale} scale, so it is left silent. Chords need a seven-note scale (major, minor, a mode).` }); }
          const len = sym ? Math.max(1, Math.min(c.len || 1, p.steps - i)) : 1;
          toks.push({ step: i, text: sym ? sym + (len > 1 ? '@' + len : '') : '~' });
          i += len - 1;
        }
        const wrap = p.mode === 'turns' ? ['<', '>'] : ['', ''];
        const str = [S('"' + wrap[0], meta)];
        toks.forEach((t, i) => { if (i) str.push(S(' ', meta)); str.push(S(t.text, { ...meta, step: t.step })); });
        str.push(S(wrap[1] + '"', meta));
        const base = [S('chord(', { ...m, role: 'fn', note: `chord("…") is a progression written as chord names${key ? ', worked out from the Key you plugged in' : ''}: C is C major, Am is A minor, G7 is G seventh, ^7 is major seventh.${p.mode === 'turns' ? ' <> plays one chord per cycle.' : ''}` }), ...str, S(')', m)];
        const calls = [];
        const VMODE = /^(above|below|duck|root):[a-g][#b]?\d$/, vmode = VMODE.test(String(p.voice || '')) ? p.voice : p.register, anchor = /^[a-g][#b]?\d$/.test(String(p.anchor || '')) ? p.anchor : '', off = Math.round(Number(p.offset) || 0), oct = Math.round(Number(p.octaves) || 1);
        // An Arpeggiate straight after this module that plays "the chord only" needs a voicing list whose notes are the chord's own notes (3 for a triad, 4 for a seventh). The default list stacks 4 or 5 notes with octave doublings (C is E3 C4 E4 G4 C5), so "up" would repeat E and never reach G.
        const ownArp = !!via && !!ownArpChords(g, n, via);   // this branch's own consumer, not any cable that leaves the module (0015 F4)
        const dictName = ownArp ? 'legacy' : p.dict;
        if (['ireal-ext', 'lefthand', 'legacy'].includes(dictName)) calls.push([S(`.dict(${q(dictName)})`, { ...m, role: 'knob', key: 'dict', note: ownArp ? `dict("legacy") uses the chord's own notes only (three for a triad, four for a seventh), so the Arpeggiate after it plays every note of the chord once.` : `dict("${p.dict}") picks the list of chord shapes the voicing chooses from.` })]);
        if (anchor) calls.push([S(`.anchor(${q(anchor)})`, { ...m, role: 'knob', key: 'anchor', note: `anchor("${anchor}") places the chords around ${anchor}.` })]);
        if (off) calls.push([S(`.offset(${off})`, { ...m, role: 'knob', key: 'offset', note: `offset(${off}) uses the chord shape ${Math.abs(off)} ${off > 0 ? 'above' : 'below'} the usual one in the voicing list.` })]);
        if (vmode) calls.push([S(`.mode(${q(vmode)})`, { ...m, role: 'knob', key: VMODE.test(String(p.voice || '')) ? 'voice' : 'register', note: `mode("${vmode}") places the chords ${vmode.startsWith('root') ? 'with their root note at' : vmode.startsWith('below') ? 'below' : vmode.startsWith('duck') ? 'out of the way of' : 'above'} ${vmode.split(':')[1]}.` })]);
        if (false && p.register) calls.push([S(`.mode(${q(p.register)})`, { ...m, role: 'knob', key: 'register', note: `mode("${p.register}") places the chords ${p.register.endsWith('c3') ? 'low' : p.register.endsWith('c4') ? 'in the middle' : 'high'}: the notes start above ${p.register.slice(6)}.` })]);
        if (dictName === 'lefthand') {   // the left hand list holds only some chord kinds; the others play nothing at all, without an error
          const missing = [...new Set(toks.map((t) => t.text.replace(/@.*/, '')).filter((t) => t !== '~' && !LEFTHAND.has(parseChord(t)?.q)))];
          if (missing.length) issues.push({ node: n.id, msg: `${nodeLabel(n)}: the left hand voicing list has no ${missing.join(', ')}, so ${missing.length === 1 ? 'it plays' : 'they play'} nothing. It holds seventh chords (Cm7, G7, C^7): change the chords, or choose another "dict".` });
        }
        calls.push([S('.voicing()', { ...m, role: 'fn', note: 'voicing() turns each chord name into real notes, spaced so one chord flows smoothly into the next.' })]);
        return chain(base, calls, depth, inline);
      }
      case 'arp': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'notes');
        { const w0 = wiresInto(g, n.id, 'in')[0]; if (w0 && singleNoteSource(g, w0.from.node)) issues.push({ node: n.id, msg: 'Arpeggiate has nothing to spread: it receives one note at a time, so every arp step plays that same note (only the rhythm changes). Plug in a chord (a Chord Sequencer, or a Note Pattern like [c3,e3,g3]) to hear it arpeggiate.' }); }
        const k = Math.max(2, Math.min(6, Math.round(Number(p.size) || 3)));
        const sizedFor = (kk) => { const ramp = Array.from({ length: kk }, (_, i) => i); return p.style === '0 1 2' ? ramp.join(' ') : p.style === '2 1 0' ? [...ramp].reverse().join(' ') : p.style === '0 1 2 1' ? [...ramp, ...ramp.slice(1, -1).reverse()].join(' ') : null; };   // up and down for a chord of kk notes (kk = 3 writes the same text as the preset)
        let pat;
        const wi = wiresInto(g, n.id, 'in')[0], cn = wi && nodeById(g, wi.from.node), cyc = ownArpChords(g, cn, n);
        if (p.style !== 'custom' && cyc && cn.params.mode === 'turns' && sizedFor(3)) {   // the knob follows each chord: a triad gets 3 notes, a seventh 4, one entry per cycle
          const per = cyc.map((sym) => { const c = sym && parseChord(sym); return sizedFor(c && LEGACY_NOTES[c.q] || 3); });
          pat = new Set(per).size === 1 ? per[0] : '<' + per.map((x) => '[' + x + ']').join(' ') + '>';
        } else pat = p.style === 'custom' ? p.custom || '0 1 2' : (k === 3 ? null : sizedFor(k)) || p.style;
        return chain(up, [[S('.arp(', { ...m, role: 'fn', note: `arp("${pat}") plays the chord's notes one at a time: 0 is the lowest note, 1 the next one up, and so on.` }), S(q(pat), { ...m, role: 'mini' }), S(')', m)]], depth, inline);
      }
      case 'rhythm': {
        const { tokens, wrap } = stepTokens(n);
        return seqString(n, tokens, wrap, (t) => stepText(t, (lf) => (lf.on ? 'x' : '~')), {});
      }
      case 'drums': {
        const live = p.tracks.map((t, ti) => ({ t, ti })).filter(({ t }) => !t.mute && t.cells.some((c) => stepHas(c, false, false)));
        if (!live.length) return silent(n, 'grid (no hits placed)');
        const trackExpr = ({ t, ti }, d) => {
          const meta = { ...m, role: 'mini', track: ti };
          const pw = paceWrap(p);
          const toks = [S('"' + pw[0], meta)];
          t.cells.forEach((c, i) => { if (i) toks.push(S(' ', meta)); toks.push(S(stepText({ step: i, rest: !stepHas(c, false, false), cell: c, len: 1 }, (lf) => (lf.on ? 'x' : '~')), { ...meta, step: i })); });
          toks.push(S(pw[1] + '"', meta));
          const base = [S('s(', { ...m, role: 'fn', note: `s("${t.name}") is this drum row's sound.` }), S(q(t.name), meta), S(')', m)];
          const struct = [S('.struct(', { ...m, role: 'fn', note: 'struct("x ~ x") is the row of steps: x = hit, ~ = silence.' }), ...toks, S(')', m)];
          return chain(base, [struct], d, inline);
        };
        const calls = paramCalls(n, depth);
        if (live.length === 1) return chain(trackExpr(live[0], depth), calls, depth, inline);
        const parts = [S('stack(', { ...m, role: 'fn', note: 'stack(a, b) plays the drum rows at the same time.' })];
        live.forEach((x, i) => {
          parts.push(NL(depth + 1), ...trackExpr(x, depth + 1));
          if (i < live.length - 1) parts.push(S(',', m));
        });
        parts.push(NL(depth), S(')', m));
        return chain(parts, calls, depth, inline);
      }
      case 'acid': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'sound');
        acidNode = acidNode || n;
        const spec = def.params[0];
        const c = knobCall(n, spec, 'acidenv', depth, { say: `acidenv(${fmt(p.amount)}) is the squelch: the filter opens by ${fmt(p.amount)} × 9 on each note, then falls back (decay 0.12). It is defined at the top of the code.` });
        return chain(up, [c], depth, inline);
      }
      case 'duck': {
        const compileAll = (port) => wiresInto(g, n.id, port).map((w) => through(n, nodeById(g, w.from.node), depth + 1, false)).filter(Boolean);
        const triggers = compileAll('kick'), leads = compileAll('lead');
        // one side switched off on purpose: the other side still plays, as it would in Strudel with that line muted
        const off = (port) => { const ws = wiresInto(g, n.id, port); return ws.length > 0 && ws.every((w) => mutedOut.has(w.from.node)); };
        if (!triggers.length && !(leads.length && off('kick'))) return silent(n, 'trigger');
        if (!leads.length && !(triggers.length && off('lead'))) return silent(n, 'ducked');
        const orbit = String(p.orbit);
        const trigCalls = [
          [S(`.duck(${q(orbit)})`, { ...m, role: 'knob', key: 'orbit', note: `duck("${orbit}") makes this sound push down whatever plays on orbit ${orbit}.` })],
          knobCall(n, def.params[1], 'duckdepth', depth + 1, { say: `duckdepth(${fmt(p.depth)}) is how far the ducked sound dips (1 = silent).` }),
          knobCall(n, def.params[2], 'duckattack', depth + 1, { say: `duckattack(${fmt(p.attack)}) is how long, in seconds, the ducked sound takes to swell back.` }),
        ];
        const leadCall = [[S(`.orbit(${orbit})`, { ...m, role: 'knob', key: 'orbit', note: `orbit(${orbit}) puts this sound on mix bus ${orbit}, the one the triggers duck.` })]];
        // the ducked sounds come first: an orbit only exists once something has played on it, and a trigger that fires before that logs "duck target orbit N does not exist"
        const items = [...leads.map((l) => chain(l, leadCall, depth + 1, false)), ...triggers.map((t) => chain(tagParts(t, 'trig', n.id), leads.length ? trigCalls : [], depth + 1, false))];
        const parts = [S('stack(', { ...m, role: 'fn', note: 'stack(a, b) plays the trigger and ducked sounds together; each trigger dips the sounds on the ducked orbit.' })];
        items.forEach((it, i) => { parts.push(NL(depth + 1), ...it); if (i < items.length - 1) parts.push(S(',', m)); });
        parts.push(NL(depth), S(')', m));
        return parts;
      }
      case 'pianoroll': case 'punchcard': case 'spiral': case 'pitchwheel': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'watch');
        return up; // a view: nothing is written to the code
      }
      case 'scope': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'watch');
        const id = scopeId(g, n);
        {   // only one analyser stays on a played sound: a Scope further along takes it over. Warn only when every played route from here to the Output goes through another Scope
          let clear = false, takenOver = false;
          const walk = (at, viaScope, seen) => {
            for (const w of g.wires) {
              if (w.from.node !== at || seen.has(w.to.node)) continue;
              const nx = nodeById(g, w.to.node); if (!nx) continue;
              const scoped = viaScope || nx.type === 'scope';
              if (nx.type === 'output') { if (scoped) takenOver = true; else clear = true; continue; }
              walk(nx.id, scoped, new Set([...seen, nx.id]));
            }
          };
          walk(n.id, false, new Set([n.id]));
          if (takenOver && !clear) issues.push({ node: n.id, msg: 'This Scope shows nothing: another Scope further along the same path takes the sound over. Keep one of them.' });
        }
        return chain(up, [[S(`.analyze(${id})`, { ...m, role: 'fn', note: `analyze(${id}) sends a copy of this sound to analyser ${id}, which the Scope module draws.` })]], depth, inline);
      }
      case 'synth': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'notes');
        const trig = input(n, 'rhythm', depth, true);
        if (!trig && wiresInto(g, n.id, 'rhythm').length) return silent(n, 'rhythm');
        const calls = [];
        if (trig) calls.push([S('.struct(', { ...m, role: 'fn', note: 'struct("x ~ x") puts the rhythm from the wire on the notes: x = hit, ~ = silence. Each hit plays the note that sits at that point of the cycle.' }), ...trig, S(')', m)]);
        {   // writing one stage changes what Strudel does with the others, so which ones are written follows from all four dials
          const write = p.env === 'off' ? [] : envToWrite(p);
          calls.push(...paramCalls(n, depth, ENV_KEYS.filter((k) => !write.includes(k)), write));
        }
        return chain(up, calls, depth, inline);
      }
      case 'codesource': {   // a whole pattern written as code, kept as written (see the Strudel Code (pattern) module)
        const t = String(p.code || '').trim();
        if (!t) return silent(n, 'code');
        const bad = guardCode(t);
        if (bad) { issues.push({ node: n.id, msg: 'Strudel Code (pattern) left out: ' + bad }); return silent(n, 'code'); }
        return [S(t, { ...m, role: 'fn', note: 'Strudel code kept exactly as written: this module holds a whole pattern that has no modules of its own.' })];
      }
      case 'sample': {
        const calls = [];
        const trig = input(n, 'in', depth, true);
        if (!trig && wiresInto(g, n.id, 'in').length) return silent(n, 'rhythm');
        const name = String(p.name ?? '').trim();
        if (!name) { issues.push({ node: n.id, msg: 'No sound is picked — silent. Pick one on the card.' }); mutedOut.add(n.id); return null; }   // silent on purpose, so Sequence and Arrange keep its turn as a rest (a blank part must not shorten the song)
        const base = [S('s(', { ...m, role: 'fn', note: `s("${name}") plays the sample(s) named inside. Mini-notation: *2 repeats, [a b] squeezes steps into one, ~ rests.` }), S(q(name), { ...m, role: 'mini' }), S(')', m)];
        if (trig && /[\s*\[\]~<>!?@(,]/.test(name.trim())) {
          const rhythmy = /[*\[\]~<>!?@(]/.test(name);
          if (rhythmy) issues.push({ node: n.id, msg: `Sample: the rhythm cable decides the timing, so the repeats/brackets in "${name}" no longer work as written. Keep only sound names here.` });
        }
        if (trig) calls.push([S('.struct(', { ...m, role: 'fn', note: 'struct("x ~ x") imposes the rhythm from the wire: x = hit, ~ = silence. Each hit plays whichever sound sits at that point of the cycle.' }), ...trig, S(')', m)]);
        if (p.fit === 'on') calls.push([S('.fit()', { ...m, role: 'knob', key: 'fit', note: 'fit() stretches the sample so it lasts exactly as long as its step: a loop then fills the whole cycle.' })]);
        calls.push(...paramCalls(n, depth, [...(sliceTrim.has(n.id) ? ['name', 'begin', 'end'] : ['name']), ...(n.params.env === 'on' ? [] : ['attack', 'decay', 'sustain', 'release'])]));   // the envelope is written only when its switch is on, and then only the stages above 0
        return chain(base, calls, depth, inline);
      }
      case 'samplesource': {   // the code holds only the generated sound name, never an address: the address lives in the module, and the player only has the sound once it was allowed and loaded
        const spec = String(p.src || '').trim();
        if (!spec) return silent(n, 'file', `${nodeLabel(n)} has no file yet — silent. Paste the address of a .wav file on GitHub, then allow it.`);
        const ps = parseSampleSpec(spec);
        if (!ps.ok) { issues.push({ node: n.id, msg: `Sample Source: ${ps.why}.` }); return silent(n, 'a valid GitHub file'); }
        const trig = input(n, 'in', depth, true);
        if (!trig && wiresInto(g, n.id, 'in').length) return silent(n, 'rhythm');
        const sname = sampleNameSync(spec), alias = aliasFor(ps), calls = [];
        const base = [S('s(', { ...m, role: 'fn', note: `s("${alias}") plays the file ${ps.canonical}, named in the samples({…}) line at the top: in Strudel that line loads it from GitHub, so this code plays on strudel.cc too. Inside Patchboard the file only plays once it has been allowed and downloaded in this module.` }), S(q(alias), { ...m, role: 'mini', run: q(sname) }), S(')', m)];
        if (trig) calls.push([S('.struct(', { ...m, role: 'fn', note: 'struct("x ~ x") imposes the rhythm from the wire: x = hit, ~ = silence.' }), ...trig, S(')', m)]);
        if (p.fit === 'on') calls.push([S('.fit()', { ...m, role: 'knob', key: 'fit', note: 'fit() stretches the file so it lasts exactly as long as its step: a loop then fills the whole cycle.' })]);
        calls.push(...paramCalls(n, depth, [...(sliceTrim.has(n.id) ? ['src', 'begin', 'end'] : ['src']), ...(n.params.env === 'on' ? [] : ['attack', 'decay', 'sustain', 'release'])]));
        return chain(base, calls, depth, inline);
      }
      case 'fast': case 'slow': case 'ply': case 'late': case 'clip': case 'degrade': case 'transpose': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'input');
        const c = knobCall(n, def.params[0], def.params[0].call, depth, { say: SAY[def.params[0].call](p.n) });
        return chain(up, [c], depth, inline);
      }
      case 'code': {   // method calls kept as written (see the Strudel Code module)
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'input');
        const t = String(p.code || '').trim();
        if (!t) return up;
        const bad = guardCalls(t);
        if (bad) { issues.push({ node: n.id, msg: 'Strudel Code left out: ' + bad }); return up; }
        return chain(up, [[S(t, { ...m, role: 'fn', note: 'Strudel code kept exactly as written: this module holds method calls that have no module of their own.' })]], depth, inline);
      }
      case 'notefilter': {   // only some notes (or all but them): the same steps as the notes, high where a picked note plays, written as .mask("...")
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'input');
        const pk = new Set((Array.isArray(p.pcs) ? p.pcs : []).map((v, i) => (v ? i : -1)).filter((i) => i >= 0));
        if (!pk.size) { issues.push({ node: n.id, msg: 'Note filter: no notes are picked, so every note passes. Pick the notes on the little keyboard.' }); return up; }
        const w0 = wiresInto(g, n.id, 'in')[0], src0 = w0 && nodeById(g, w0.from.node);
        const txt = noteFilterSource(g, n).state === 'ok' ? (p.mode === 'except' ? noteMask(src0, pk, 0, 1) : noteMask(src0, pk, 1, 0)) : null;
        if (!txt) { issues.push({ node: n.id, msg: src0?.type === 'notetext' && wiresInto(g, src0.id, 'p:text').length ? 'Note filter: the notes come from a cable, so there is no list to pick from. Every note passes.' : `Note filter: it needs to be plugged straight into a Melody Sequencer or a Note Pattern with plain note names${src0 && !['melody', 'notetext'].includes(src0.type) ? ` (${MODULES[src0.type]?.title || 'this module'} is in the way)` : ''}, so every note passes.` }); return up; }
        return chain(up, [[S('.mask(', { ...m, role: 'fn', note: 'mask("1 0 1") keeps the notes where it says 1 and silences the others. Here it is 1 on the picked notes.' }), S(q(txt), { ...m, role: 'mini' }), S(')', m)]], depth, inline);
      }
      case 'rev': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'input');
        return chain(up, [[S('.rev()', { ...m, role: 'fn', note: SAY.rev() })]], depth, inline);
      }
      case 'swing': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'input');
        return chain(up, [[S(`.swingBy(${fmt(p.amount)}, ${fmt(p.slices)})`, { ...m, role: 'knob', key: 'amount', note: SAY.swingBy(p.amount, p.slices) })]], depth, inline);
      }
      case 'euclid': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'input');
        const pulses = Math.min(p.pulses, p.steps);
        const rot = Math.max(0, Math.min(Math.floor(Number(p.rot) || 0), p.steps - 1)), held = p.legato === 'on', fname = held ? (rot ? 'euclidLegatoRot' : 'euclidLegato') : (rot ? 'euclidRot' : 'euclid');
        return chain(up, [[S(`.${fname}(${pulses},${p.steps}${rot ? ',' + rot : ''})`, { ...m, role: 'knob', key: 'pulses', note: `${fname}(${pulses},${p.steps}${rot ? ',' + rot : ''}) spreads ${pulses} hits as evenly as possible over ${p.steps} steps${rot ? `, starting ${rot} step${rot === 1 ? '' : 's'} later` : ''}${held ? ', each lasting until the next hit' : ''}.` })]], depth, inline);
      }
      case 'randnotes': {
        const key = effectiveKey(g, n);
        const sc = key.prog || `${key.root}${p.octave}:${String(key.scale).replace(/ /g, ':')}`;
        const base = [S('n(', { ...m, role: 'fn', note: 'n(…) with .scale() writes notes as steps of a scale: 0 is the root, 1 the next note, and so on.' }),
          S(`irand(${p.range}).segment(${p.steps})`, { ...m, role: 'knob', key: 'range', note: `irand(${p.range}) picks a random whole number from 0 to ${p.range - 1}: a step of the scale. segment(${p.steps}) takes ${p.steps} of them per cycle. It picks again on every cycle, so the melody is new each time.` }),
          S(')', m)];
        const calls = [[S(`.scale(${q(sc)})`, { ...m, role: 'fn', note: `scale("${sc}") turns the numbers into notes of ${key.root} ${key.scale}, starting at octave ${p.octave}.${key.wired ? ' The key comes from the Key module plugged in.' : ''}` })]];
        if (p.loop > 0) calls.push([S(`.ribbon(${p.loop}, 1)`, { ...m, role: 'knob', key: 'loop', note: `ribbon(${p.loop}, 1) takes cycle ${p.loop} of the random melody and repeats it forever, so it stops changing.` })]);
        { const pc = paceCall(n, m); if (pc) calls.push(pc); }
        return chain(base, calls, depth, inline);
      }
      case 'randrhythm': {
        const d = Math.min(1, Math.max(0, Number(p.density)));
        const mm = { ...m, role: 'mini', key: 'density' };
        const txt = `x*${p.steps}${d < 1 ? '?' + fmt(+(1 - d).toFixed(4)) : ''}`;
        const toks = [S('"', mm), S(txt, { ...mm, note: `"${txt}" is ${p.steps} steps per cycle${d < 1 ? `; the ?${fmt(+(1 - d).toFixed(4))} drops each step at random ${Math.round((1 - d) * 100)}% of the time, differently on every cycle` : ''}.` }), S('"', mm)];
        if (p.loop > 0) toks.push(S(`.ribbon(${p.loop}, 1)`, { ...m, role: 'knob', key: 'loop', note: `ribbon(${p.loop}, 1) takes cycle ${p.loop} of the random rhythm and repeats it forever, so it stops changing.` }));
        { const pc = paceCall(n, m); if (pc) toks.push(...pc); }
        return toks;
      }
      case 'shuffle': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'input');
        const mode = p.mode === 'scramble' ? 'scramble' : 'shuffle';
        const calls = [[S(`.${mode}(${p.n})`, { ...m, role: 'knob', key: 'n', note: mode === 'shuffle' ? `shuffle(${p.n}) cuts the cycle into ${p.n} slices and plays each exactly once, in a new order every cycle.` : `scramble(${p.n}) cuts the cycle into ${p.n} slices and plays ${p.n} of them picked at random, so some repeat and some are missing.` })]];
        if (p.loop > 0) calls.push([S(`.ribbon(${p.loop}, 1)`, { ...m, role: 'knob', key: 'loop', note: `ribbon(${p.loop}, 1) takes cycle ${p.loop} and repeats it forever, so the order stops changing.` })]);
        return chain(up, calls, depth, inline);
      }
      case 'sometimes': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'input');
        const f = SOMETIMES_FNS[p.fn] || SOMETIMES_FNS.ply2;
        if (f.notesOnly && outType(g, n.id) !== 'notes') issues.push({ node: n.id, msg: 'an octave jump in Sometimes only makes sense for notes' });
        const calls = [[S(`.sometimesBy(${fmt(p.p)}, ${f.code})`, { ...m, role: 'knob', key: 'p', note: `sometimesBy(${fmt(p.p)}, …) ${f.say} for about ${Math.round(p.p * 100)}% of the events, picked at random, and leaves the others alone.` })]];
        if (p.loop > 0) calls.push([S(`.ribbon(${p.loop}, 1)`, { ...m, role: 'knob', key: 'loop', note: `ribbon(${p.loop}, 1) takes cycle ${p.loop} and repeats it forever, so the choices stop changing.` })]);
        return chain(up, calls, depth, inline);
      }
      case 'slice': {
        const k = Math.max(2, Math.min(32, Math.round(Number(p.n)) || 4)), ord = String(p.order || '').replace(/[\r\n"\\]+/g, ' ').trim().slice(0, 500);
        if (!ord || !/^[-\d\s.~<>\[\]{}%!@*\/,]+$/.test(ord)) {   // the order is checked first: a Slice that cannot be written leaves the sound it was given exactly as it was, trim included
          const plain = input(n, 'in', depth, inline); if (!plain) return silent(n, 'sound');
          issues.push({ node: n.id, msg: `Slice: the order "${ord}" should be numbers and ~ in mini-notation, for example 0 2 1 3. The sound plays uncut until it is.` }); return plain;
        }
        const cut = sliceCut(g, n), fn = cut.fn;
        cut.trimmed.forEach((u) => sliceTrim.add(u.id));
        let up; try { up = input(n, 'in', depth, inline); } finally { cut.trimmed.forEach((u) => sliceTrim.delete(u.id)); }
        if (!up) return silent(n, 'sound');
        let first = String(k), cutsNote = '';
        const custom = cut.mode !== 'dropped' && fn === 'slice' ? sliceCuts(p, k, cut.mode === 'bounds' ? cut.range : [0, 1]) : { cuts: null, valid: !String(p.cuts ?? '').trim() };
        if (custom.cuts) {   // the dividers were dragged: the boundaries are written out, rising, from the start of the played part to its end
          const [b, e] = cut.mode === 'bounds' ? cut.range : [0, 1], r5 = (x) => String(Math.round(x * 1e5) / 1e5);
          first = '[' + [r5(b), ...custom.cuts.map(r5), r5(e)].join(', ') + ']';
          cutsNote = ` The ${k} parts were cut where you dragged the dividers, so the list holds the ${k + 1} boundaries.`;
        } else if (!custom.valid || (String(p.cuts ?? '').trim() && fn !== 'slice')) {
          issues.push({ node: n.id, msg: fn !== 'slice' ? 'Splice cannot take cuts you dragged (Strudel\'s splice takes only a number of parts): the parts are equal. Use Slice to keep the cuts.' : 'The cuts you dragged do not fit any more (the number of parts or the Source\'s start and end changed): the parts are equal. Press "Equal parts" under the picture to clear them.' });
        }
        if (custom.cuts) { /* written above */ } else
        if (cut.mode === 'bounds') {   // the parts are laid inside the trim: the boundaries are written out
          const [b, e] = cut.range;
          first = '[' + Array.from({ length: k + 1 }, (_, i) => String(Math.round((b + ((e - b) * i) / k) * 1e5) / 1e5)).join(', ') + ']';
          cutsNote = ` The ${k} parts are laid between the Source's start (${fmt(b)}) and end (${fmt(e)}), so the list holds the ${k + 1} boundaries.`;
        } else if (cut.mode === 'dropped') issues.push({ node: n.id, msg: cut.why === 'splice' ? 'Splice cuts the whole file, so the Source\'s start and end are not used (Strudel\'s splice cannot take part boundaries). Use Slice to cut only the part between the handles.' : 'The sounds that feed this Slice do not share one start and end (some are trimmed and some are not, or the trims differ), so their start and end are not used: it cuts each whole file.' });
        return chain(up, [[S(`.${fn}(${first}, ${q(ord)})`, { ...m, role: 'knob', key: 'order', note: (fn === 'splice' ? `splice(${first}, "${ord}") cuts the sound into ${k} equal parts and plays the ones the order names, each sped up or slowed down to fill its step. Parts are counted from 0.` : `slice(${first}, "${ord}") cuts the sound into ${k} equal parts and plays the ones the order names, at their own length. Parts are counted from 0.`) + cutsNote })]], depth, inline);
      }
      case 'mask': case 'chop': case 'loopat': case 'when': case 'superimpose': case 'off': case 'jux': case 'echo': case 'iter': case 'addnotes': case 'segment': case 'linger': case 'hurry': case 'chunk': case 'inside': case 'press': case 'palindrome': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'input');
        const [text, key, say] = CALLS[n.type](p);
        if (['when', 'superimpose', 'off', 'jux', 'chunk', 'inside'].includes(n.type) && layerFn(p).notesOnly && outType(g, n.id) !== 'notes') issues.push({ node: n.id, msg: `${MODULES[n.type].title}: "${layerFn(p).label}" only makes sense for notes` });
        if ((n.type === 'chop' || n.type === 'loopat') && outType(g, n.id) === 'notes') issues.push({ node: n.id, msg: `${MODULES[n.type].title} cuts recorded samples: it does nothing to a synth or piano melody.` });
        if (TRIGGER_ONLY[n.type] && outType(g, n.id) === 'trigger') issues.push({ node: n.id, msg: `${MODULES[n.type].title} is on a rhythm cable, so it ${TRIGGER_ONLY[n.type]}` });
        return chain(up, [[S(text, { ...m, role: 'knob', key, note: say })]], depth, inline);
      }
      case 'every': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'input');
        const f = EVERY_FNS[p.fn] || EVERY_FNS.rev;
        if (f.notesOnly && outType(g, n.id) !== 'notes') issues.push({ node: n.id, msg: 'transpose in Every N only makes sense for notes' });
        const call = p.when === 'last' ? 'lastOf' : 'every', which = p.when === 'last' ? `the last of every ${p.n} cycles` : `the first of every ${p.n} cycles`;
        return chain(up, [[S(`.${call}(${p.n}, ${f.code})`, { ...m, role: 'knob', key: 'n', note: `${call}(${p.n}, …): on ${which} it ${f.say}; other cycles play unchanged.` })]], depth, inline);
      }
      case 'stack': case 'cat': {
        const args = [], rests = [];
        let heard = 0;
        for (let i = 1; i <= p.n; i++) {
          const a = input(n, 'in' + i, depth + 1, false);
          if (a) { args.push(a); heard++; }
          else if (n.type === 'cat') { const r = mutedSection(n, 'in' + i); if (r) args.push(r); }
        }
        if (!heard) return silent(n, 'inputs');
        const fn = n.type;
        const say = n.type === 'stack' ? 'stack(a, b) plays the patterns at the same time.' : 'cat(a, b) plays one pattern per cycle, in order, then starts over.';
        const parts = [S(fn + '(', { ...m, role: 'fn', note: say })];
        args.forEach((a, i) => {
          parts.push(NL(depth + 1), ...a);
          if (i < args.length - 1) parts.push(S(',', m));
        });
        parts.push(NL(depth), S(')', m));
        return parts;
      }
      case 'mixer': {
        const strips = p.strips || [];
        const wired = [];
        for (let i = 1; i <= p.n; i++) if (wiresInto(g, n.id, 'in' + i).length) wired.push(i);
        const anySolo = wired.some((i) => strips[i - 1]?.solo);
        const args = [], heardStrips = [];   // the strips that really contributed code (not muted, not silenced by a solo)
        for (const i of wired) {
          const st = strips[i - 1] || { vol: 1, pan: 0.5 };
          if (st.mute || (anySolo && !st.solo)) continue;
          const a = input(n, 'in' + i, depth + 1, false);
          if (!a) continue;
          const calls = [];
          const mm = { ...m, role: 'knob', key: 'strips', step: i - 1 };
          if (st.vol !== 1) calls.push([S(`.postgain(${fmt(st.vol)})`, { ...mm, note: `postgain(${fmt(st.vol)}) is this strip's fader: it scales the part after its effects (1 = unchanged).` })]);
          if (st.pan !== 0.5) calls.push([S(`.pan(${fmt(st.pan)})`, { ...mm, note: `pan(${fmt(st.pan)}) is this strip's pan: 0 left, 0.5 middle, 1 right. It replaces any pan the part set itself.` })]);
          args.push(chain(tagParts(a, 'mix', n.id + ':in' + i), calls, depth + 1, false)); heardStrips.push(i);
        }
        if (!args.length) { if (wired.length) mutedOut.add(n.id); else issues.push({ node: n.id, msg: 'Mixer has nothing plugged into it — silent' }); return null; }
        if (outType(g, n.id) === 'trigger' && heardStrips.some((i) => (strips[i - 1]?.vol ?? 1) !== 1 || (strips[i - 1]?.pan ?? 0.5) !== 0.5)) issues.push({ node: n.id, msg: 'Mixer is on a rhythm cable, so only mute and solo work: the faders and pans are lost. Mix after the sounds to set levels.' });
        const parts = [S('stack(', { ...m, role: 'fn', note: 'stack(a, b) plays the parts at the same time; each strip adds its own .postgain() (fader) and .pan(). Muted strips, and strips silenced by a solo, are left out.' })];
        args.forEach((a, i) => { parts.push(NL(depth + 1), ...a); if (i < args.length - 1) parts.push(S(',', m)); });
        parts.push(NL(depth), S(')', m));
        return parts;
      }
      case 'arrange': {
        const args = [];
        const ow = wiresInto(g, n.id, 'order')[0], osrc = ow && nodeById(g, ow.from.node);
        if (osrc && osrc.type === 'numpat') {   // a Number Pattern decides which section plays when, and for how many cycles
          const plan = parseArrangeOrder(osrc.params.text, p.n, p.lens);
          plan.problems.forEach((msg) => issues.push({ node: osrc.id, msg: 'Arrange order: ' + msg }));
          const empty = new Set();
          for (const { sec, len } of plan.items) {
            const heardPart = input(n, 'in' + sec, depth + 1, false);   // written out again for each time the section plays
            const a = heardPart || mutedSection(n, 'in' + sec);
            if (a) args.push({ a, len, rest: !heardPart });
            else if (!empty.has(sec)) { empty.add(sec); issues.push({ node: n.id, msg: `Arrange order: section ${sec} has nothing plugged into it, so it is left out` }); }
          }
        } else {
          if (osrc) issues.push({ node: osrc.id, msg: 'Arrange order needs a Number Pattern (for example 1@4 2@8 1@4); other number sources are not used here' });
          for (let i = 1; i <= p.n; i++) {
            const heardPart = input(n, 'in' + i, depth + 1, false);
            const a = heardPart || mutedSection(n, 'in' + i);
            if (a) args.push({ a, len: Math.max(1, Math.round(Number(p.lens?.[i - 1]) || 4)), rest: !heardPart });
          }
        }
        if (args.every((x) => x.rest)) return silent(n, 'inputs');
        const parts = [S('arrange(', { ...m, role: 'fn', note: 'arrange([4, a], [8, b]) plays a for 4 cycles, then b for 8, then starts over: the sections of a song.' })];
        args.forEach(({ a, len }, i) => {
          parts.push(NL(depth + 1), S('[' + len + ', ', { ...m, role: 'knob', key: 'lens', note: `${len} is how many cycles this section lasts before the next one starts.` }), ...a, S(']', m));
          if (i < args.length - 1) parts.push(S(',', m));
        });
        parts.push(NL(depth), S(')', m));
        return parts;
      }
      case 'filter': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'sound');
        const t = p.type;
        const calls = [];
        const cut = knobCall(n, def.params[1], t, depth, { say: `${t}(${fmt(p.cutoff)}) ${{ lpf: 'lets frequencies below', hpf: 'lets frequencies above', bpf: 'lets frequencies around' }[t]} ${fmt(p.cutoff)} Hz through.` });
        calls.push(cut);
        { const qc = knobCall(n, def.params[2], t.replace('f', 'q'), depth, { say: `${t.replace('f', 'q')}(${fmt(p.q)}) is the resonance: a boost right at the cutoff.` }); if (qc) calls.push(qc); }
        if (p.ftype !== '12db') calls.push([S(`.ftype(${q(p.ftype)})`, { ...m, role: 'knob', key: 'ftype', note: `ftype("${p.ftype}") changes the filter's slope: ${p.ftype === 'ladder' ? 'the ladder filter is more aggressive' : '24 dB falls off more steeply than the default 12 dB'}.` })]);
        const envWired = wiresInto(g, n.id, 'p:env').length > 0;
        if (p.env > 0 || envWired) {
          const pre = t.slice(0, 2);
          const E = (key, call, v, say) => [S(`.${pre}${call}(${fmt(v)})`, { ...m, role: 'knob', key, note: say })];
          calls.push(knobCall(n, { ...def.params[4], always: true }, pre + 'env', depth, { say: `${pre}env(${fmt(p.env)}) opens the filter by ${fmt(p.env)} on every note, then it falls back: the squelch.` }));
          calls.push(E('fa', 'a', p.fa, `${pre}a(${fmt(p.fa)}) is how long the filter takes to open.`));
          calls.push(E('fd', 'd', p.fd, `${pre}d(${fmt(p.fd)}) is how long it takes to fall back.`));
          calls.push(E('fs', 's', p.fs, `${pre}s(${fmt(p.fs)}) is the level it settles at.`));
        }
        return chain(up, calls, depth, inline);
      }
      case 'tremolo': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'sound');
        const name = p.sync === 'sync' ? 'tremolosync' : 'tremolo';
        const unit = p.sync === 'sync' ? 'per cycle, locked to the tempo' : 'Hz';
        const rate = knobCall(n, def.params[1], name, depth, { say: `${name}(${fmt(p.rate)}) wobbles the volume ${fmt(p.rate)} times ${p.sync === 'sync' ? 'per cycle, locked to the tempo' : 'per second'}.` });
        return chain(up, [rate, ...paramCalls(n, depth)], depth, inline);
      }
      case 'phaser': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'sound');
        const rate = knobCall(n, def.params[0], 'phaser', depth, { say: `phaser(${fmt(p.rate)}) sweeps the phaser ${fmt(p.rate)} times per second.` });
        return chain(up, [rate, ...paramCalls(n, depth)], depth, inline);
      }
      case 'compressor': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'sound');
        const v = [p.threshold, p.ratio, p.knee, p.attack, p.release].map(fmt).join(':');
        return chain(up, [[S(`.compressor(${q(v)})`, { ...m, role: 'knob', key: 'threshold', note: `compressor("${v}") is threshold:ratio:knee:attack:release. Sounds louder than ${fmt(p.threshold)} dB are turned down ${fmt(p.ratio)} to 1.` })]], depth, inline);
      }
      case 'color': {   // only changes how the views after it are drawn: Strudel keeps it as a control and never plays it
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'sound');
        return chain(up, [[S(`.color(${q(p.color)})`, { ...m, role: 'knob', key: 'color', note: `color("${p.color}") paints this part in the piano roll and punchcard of strudel.cc. It does not change the sound.` })]], depth, inline);
      }
      case 'orbit': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'sound');
        // a Duck puts its ducked sounds on an orbit of its own, which would override this one
        const seen = new Set(), todo = [n.id];
        while (todo.length) { const id = todo.pop(); for (const w of g.wires) if (w.from.node === id && !seen.has(w.to.node)) { seen.add(w.to.node); if (nodeById(g, w.to.node)?.type === 'duck' && w.to.port === 'lead') issues.push({ node: n.id, msg: 'this Orbit feeds a Duck, which sets its own orbit and overrides it' }); todo.push(w.to.node); } }
        return chain(up, [[S(`.orbit(${p.n})`, { ...m, role: 'knob', key: 'n', note: `orbit(${p.n}) puts this sound on mix bus ${p.n}: reverb and delay are shared by everything on the same orbit.` })]], depth, inline);
      }
      case 'fx': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'sound');
        const off = def.params.filter((s) => s.call && !p[s.key + '_on']).map((s) => s.key);
        return chain(up, paramCalls(n, depth, off), depth, inline);
      }
      case 'take': {   // a recording, written as a pattern (see takecode.js)
        const ev = Array.isArray(p.events) ? p.events : [];
        if (!ev.length) return silent(n, 'recording', `${nodeLabel(n)} has no notes yet — silent. Press Re-record, or add notes in the take editor.`);
        const key = effectiveKey(g, n), moved = key ? inKey(ev, { root: p.refroot, scale: p.refscale }, key) : null;   // a plugged-in Key moves the notes into that key; the Take's own notes stay as they were played
        const r = takeToPattern({ bpm: p.bpm, beatsPerBar: p.beats, events: moved ? moved.events : ev, length: Number(p.len) > 0 ? Number(p.len) : undefined }, { grid: Number(p.grid) || 4 });
        const say = `Your recording "${p.name || 'Take'}": ${r.notes} note${r.notes === 1 ? '' : 's'} over ${r.bars} bar${r.bars === 1 ? '' : 's'}, snapped to the grid and written as a pattern.` + (moved && !moved.same ? ` The Key moved it from ${moved.from.root} ${moved.from.scale} to ${moved.to.root} ${moved.to.scale}; unplug the Key to get the notes as you played them.` : '');
        // the quoted notes are mini-notation: written as their own pieces, so the code panel lights up each note as it plays (like a Note Pattern)
        const tag = S(`/* Take "${String(p.name || 'Take').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 40)}" snap ${Number(p.grid) || 4} bpm ${Number(p.bpm) || 120} beats ${Number(p.beats) || 4} bars ${r.bars} */ `, { ...m, role: 'comment', note: 'A comment that says this pattern is a recording from a Take module, so pasting the code back brings the Take back.' });
        return [tag, ...r.pattern.split(/("(?:[^"\\]|\\.)*")/).filter((x) => x !== '').map((part) => S(part, part.startsWith('"') ? { ...m, role: 'mini', note: say } : { ...m, role: 'fn', note: say }))];
      }
      case 'harmonics': {   // the loudness of each harmonic: .partials([1, 0.5, 0.33, ...]), optionally louder only on some notes
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'sound');
        const cl = (v) => Math.round(Math.min(1, Math.max(0, Number(v) || 0)) * 100) / 100;
        const arr = (Array.isArray(p.partials) ? p.partials : []).slice(0, 16).map(cl), acc = (Array.isArray(p.accent) ? p.accent : []).slice(0, 16).map(cl);
        const picked = new Set((Array.isArray(p.accentNotes) ? p.accentNotes : []).map((v, i) => (v ? i : -1)).filter((i) => i >= 0));
        // extra harmonics on some notes only: the bar of that harmonic becomes a pattern with the same steps as the notes, high where the note is one of the picked ones
        let maskOf = null;
        // "Only some notes": the picked notes use their own bars and every other note keeps the Instrument's own sound (its natural harmonics)
        let instWave = null;
        { let cur = n; for (let hop = 0; hop < 8 && cur; hop++) { const w = wiresInto(g, cur.id, 'in')[0], src = w && nodeById(g, w.from.node); if (!src) break; if (src.type === 'synth') { instWave = src.params.wave; break; } cur = src; } }
        const natural = (k) => (p.base !== 'user' ? 1 : instWave === 'sawtooth' ? 1 / k : instWave === 'square' ? (k % 2 ? 1 / k : 0) : instWave === 'triangle' ? (k % 2 ? 1 / (k * k) : 0) : k === 1 ? 1 : 0);
        const some = p.scope === 'some' && picked.size > 0;
        if (p.scope === 'some' && !picked.size) issues.push({ node: n.id, msg: 'Harmonics: "Only some notes" is on but no notes are picked, so every note keeps the bars of All notes. Pick the notes on the little keyboard.' });
        if (some) {
          const src = accentSource(n);
          maskOf = src && src.ok ? (hi, lo) => noteMask(src.node, picked, hi, lo) : null;
          if (!maskOf || maskOf(1, 0) === null) { issues.push({ node: n.id, msg: `Harmonics: "only some notes" needs the Instrument plugged straight into a Melody Sequencer or a Note Pattern with plain note names${src && !src.ok ? ' (' + src.why + ')' : ''}, so the extra harmonics are left out.` }); maskOf = null; }
          if (maskOf && p.base === 'user' && instWave && !DRAWABLE.has(instWave)) issues.push({ node: n.id, msg: `Harmonics: the ${instWave} sound cannot be kept on the other notes. In this mode every note is a wave drawn from bars, so the notes you did not pick play as a plain tone. Use a sine, sawtooth, square or triangle Instrument to keep their sound.` });
        }
        {   // a low-pass filter in front takes the high harmonics away: say so, because then the bars seem to do nothing
          const lim = audibleLimit(g, n, picked.size ? picked : null), useAcc = !!maskOf;
          const loud = (useAcc ? acc.map((v, i) => [i + 1, v, lim.maxHarmonicPicked, lim.pickedHz || lim.lowestHz]) : arr.map((v, i) => [i + 1, v, lim.maxHarmonic, lim.lowestHz])).filter(([k, v, mx]) => v >= 0.05 && k > mx);
          if (lim.cutoff < 20000 && loud.length) { const ks = [...new Set(loud.map((x) => x[0]))].sort((a, b) => a - b); issues.push({ node: n.id, msg: `Harmonics: the filter before this module cuts at ${Math.round(lim.cutoff)} Hz, so harmonic${ks.length === 1 ? '' : 's'} ${ks.join(', ')} (about ${Math.round(Math.min(...loud.map((x) => x[2] * x[3])))} Hz and up on the notes it plays) will come out much quieter or not at all. Raise the Instrument's lpf to hear ${ks.length === 1 ? 'it' : 'them'}.` }); }
        }
        // "All notes": the bars as drawn. "Only some notes": [the picked notes' bar, the Instrument's own bar] for every harmonic
        const pairs = some && maskOf ? Array.from({ length: 16 }, (_, i) => [acc[i] ?? 0, cl(natural(i + 1))]) : arr.map((v) => [v, v]);
        let last = Math.max(pairs.length, 1); while (last > 1 && pairs[last - 1][0] === 0 && pairs[last - 1][1] === 0) last--;
        const items = pairs.slice(0, last).map(([own, other]) => (own === other ? String(own) : JSON.stringify(maskOf(own, other))));
        const calls = [];
        if (p.base !== 'user') {   // filtering only works on the basic waves of the Instrument before this module
          let cur = n, wave = null;
          for (let hop = 0; hop < 8 && cur; hop++) { const w = wiresInto(g, cur.id, 'in')[0], src = w && nodeById(g, w.from.node); if (!src) break; if (src.type === 'synth') { wave = src.params.wave; break; } cur = src; }
          if (wave && !['sawtooth', 'square', 'triangle'].includes(wave)) issues.push({ node: n.id, msg: `Harmonics: filtering only works on a sawtooth, square or triangle wave, and this Instrument plays "${wave}", so you will hear no change. Choose "made from the bars" instead.` });
        }
        if (p.base === 'user') calls.push([S('.s("user")', { ...m, role: 'knob', key: 'base', note: 'sound("user") makes a wave out of nothing but the harmonics listed in partials.' })]);
        calls.push([S(`.partials([${items.join(', ')}])`, { ...m, role: 'knob', key: 'partials', note: 'partials([...]) is how loud each harmonic is: the first number is the note itself, the second the octave above, the third the octave and a fifth, and so on. A harmonic that is not listed is silent. A quoted list of numbers is a pattern with the same steps as the notes: that harmonic is louder only on the notes that were picked.' })]);
        return chain(up, calls, depth, inline);
      }
      case 'delay': case 'reverb': case 'distortion': case 'pan': case 'vibrato': case 'pulsewidth': case 'vowel': case 'djf': case 'lofi': case 'pitchenv': case 'fm': {
        const up = input(n, 'in', depth, inline);
        if (!up) return silent(n, 'sound');
        if (n.type === 'djf') {   // Strudel's DJ filter is a filter on the whole orbit (mix bus), so it also filters every other sound that plays on the same orbit
          const before = new Set(), todo = [n.id];
          while (todo.length) { const id = todo.pop(); for (const w of g.wires) if (w.to.node === id && !before.has(w.from.node)) { before.add(w.from.node); todo.push(w.from.node); } }
          const mates = g.nodes.filter((x) => !before.has(x.id) && x.id !== n.id && MODULES[x.type]?.cat === 'source' && !x.muted);
          if (mates.length && ![...before].some((id) => nodeById(g, id)?.type === 'orbit')) issues.push({ node: n.id, msg: `The DJ filter filters the whole orbit it plays on, so it also changes ${mates.length === 1 ? 'the other sound' : 'the other ' + mates.length + ' sounds'} on this board (the drums too). Put an Orbit module (set to 2) in front of it so only this part is filtered.` });
        }
        if (n.type === 'pulsewidth') {   // the width only exists on the pulse oscillator
          const seen = new Set(), todo = [n.id], other = [];
          while (todo.length) {
            const id = todo.pop();
            for (const w of g.wires) {
              if (w.to.node !== id || w.to.port.startsWith('p:') || seen.has(w.from.node)) continue;
              seen.add(w.from.node);
              const u = nodeById(g, w.from.node);
              if (!u) continue;
              if (u.type === 'synth') { if (String(u.params.wave) !== 'pulse') other.push(`the Instrument "${u.params.wave}"`); }
              else if (u.type === 'sample' || u.type === 'drums') other.push(u.type === 'drums' ? 'the Drum Machine' : 'a Sample');
              else todo.push(u.id);
            }
          }
          if (other.length) issues.push({ node: n.id, msg: `Pulse width has no effect on ${[...new Set(other)].join(' and ')}: it only shapes the pulse wave. Set the Instrument's sound to pulse.` });
        }
        if (n.type === 'fm') {   // FM shakes an oscillator, so it does nothing on a recorded sound (a sample, a drum, a gm_ instrument or the piano)
          const seen = new Set(), todo = [n.id], bad = [], bright = [];
          while (todo.length) {
            const id = todo.pop();
            for (const w of g.wires) {
              if (w.to.node !== id || w.to.port.startsWith('p:') || seen.has(w.from.node)) continue;
              seen.add(w.from.node);
              const u = nodeById(g, w.from.node);
              if (!u) continue;
              if (u.type === 'synth') { if (!FM_WAVES.has(String(u.params.wave))) bad.push(`the Instrument "${u.params.wave}"`); else if (['sawtooth', 'saw', 'square', 'sqr', 'supersaw', 'pulse'].includes(String(u.params.wave))) bright.push(u.params.wave); }
              else if (u.type === 'sample' || u.type === 'drums') bad.push(u.type === 'drums' ? 'the Drum Machine' : 'a Sample');
              else todo.push(u.id);
            }
          }
          if (!bad.length && bright.length) issues.push({ node: n.id, msg: `FM on a ${bright[0]} wave is harsh, because the wave already has bright overtones. A sine (or triangle) with a small index (0.5 to 3) is the clean starting point.` });
          if (bad.length) issues.push({ node: n.id, msg: `FM has no effect on ${[...new Set(bad)].join(' and ')}: it is a recorded sound, and FM only shakes a synth wave. Set the Instrument's sound to sine, sawtooth, square, triangle or supersaw.` });
        }
        return chain(up, paramCalls(n, depth), depth, inline);
      }
      case 'macro': {
        const v = Math.min(Math.max(Number(p.value), 0), 1);
        return [S(`slider(${fmt(v)}, 0, 1)`, { ...m, role: 'knob', key: 'value', note: `slider(${fmt(v)}, 0, 1) is the macro: one number from 0 to 1 that you can move. Each knob it drives maps it to its own range.` })];
      }
      case 'slider': {
        const lo = Number(p.min), hi = Number(p.max);
        const val = Math.min(Math.max(p.value, lo), hi);
        return [S(`slider(${fmt(val)}, ${fmt(lo)}, ${fmt(hi)})`, { ...m, role: 'knob', key: 'value', note: `slider(${fmt(val)}, ${fmt(lo)}, ${fmt(hi)}) is a number you can move; in strudel.cc it becomes a real slider.` })];
      }
      case 'random': return randomTokens(n, null);
      case 'wave': {
        const slow = p.slow !== 1 ? `.slow(${fmt(p.slow)})` : '';
        return [S(`${p.shape}.range(${fmt(Number(p.min))}, ${fmt(Number(p.max))})${slow}`, { ...m, role: 'fn', note: `${p.shape}.range(low, high) is a number that moves by itself between low and high${slow ? '; slow() sets how many cycles one sweep takes' : ''}.` })];
      }
      case 'numpat':
        return [S(q(p.text || '0'), { ...m, role: 'mini', note: 'a pattern of numbers; <a b> alternates one per cycle.' })];
      default:
        return null;
    }
  }

  function silent(n, what, msg) {
    if (g.wires.some((w) => w.to.node === n.id && mutedOut.has(w.from.node))) { mutedOut.add(n.id); return null; }
    issues.push({ node: n.id, msg: msg || `${nodeLabel(n)} has nothing plugged into its ${what} input — silent` });
    return null;
  }

  // A muted source (and what is fed only by it) stays in the code as a commented-out $: block: the same board with its sound makers switched on, the one line for this cable.
  function mutedLines(src) {
    if (!mutedOut.has(src.id)) return null;
    const alt = { ...g, nodes: g.nodes.map((x) => (x.muted && MUTE_KIND[x.type] === 'silence' ? { ...x, muted: false } : x)) };
    const keep = [spent, cap];
    let r = null;
    try { r = compileTap(alt, src.id); } catch (e) { if (e === OVER) throw e; r = null; } finally { [spent, cap] = keep; }
    const at = r && !r.error ? r.code.indexOf('$: ') : -1;
    if (at < 0) return null;
    const out = [];
    r.code.slice(at).split('\n').forEach((line, i) => { if (i) out.push(NL(0)); out.push(S('// ' + line, { node: src.id, role: 'off' })); });
    return out;
  }

  // ---------- top level ----------
  const parts = [];
  const outputs = g.nodes.filter((n) => n.type === 'output');
  const head = [];
  let played = 0;
  for (const o of outputs) {
    const beats = o.params.beats ?? 4;
    head.push(S(`setcpm(${fmt(o.params.bpm)}/${beats})`, { node: o.id, role: 'knob', key: 'bpm', note: `setcpm(${fmt(o.params.bpm)}/${beats}) sets the tempo: ${fmt(o.params.bpm)} beats per minute, ${beats} beats per cycle.` }));
    const ws = wiresInto(g, o.id, 'in')
      .map((w) => ({ w, src: nodeById(g, w.from.node) }))
      .filter((x) => x.src);   // in cable order, like every other input that takes several cables: moving a module on the board must not change the code (0018 F2)
    const blocks = [];
    for (const { src } of ws) {
      const expr = compileNode(src, 0, false);
      if (!expr) { const off = mutedLines(src); if (off) blocks.push(off); continue; }
      blocks.push([S('$: ', { node: o.id, role: 'label', note: '$: starts a pattern that plays in parallel with the other $: lines.' }), ...expr]);
      played++;
    }
    if (!ws.length) issues.push({ node: o.id, msg: 'nothing is wired into Output — silent' });
    parts.push(...head.splice(0));
    const masterCalls = [];
    const mk = (key, name, say) => { if (o.params[key] > 0) masterCalls.push(S(`.${name}(${fmt(o.params[key])})`, { node: o.id, role: 'knob', key, note: say(o.params[key]) })); };
    const volWired = numInput(o, MODULES.output.params.find((s) => s.key === 'mvol'), o.params.mvol, 0);
    // a second .postgain() would replace a part's own level (a Mixer strip, typed code), not scale it, so the master volume is always written as .mul(postgain(v))
    const pgOpen = '.mul(postgain(', pgClose = '))';
    if (volWired) masterCalls.push(S(pgOpen, { node: o.id, role: 'knob', key: 'mvol', note: 'mul(postgain(…)) is the master volume, driven by a number cable, so it changes while playing.' }), ...volWired, S(pgClose, { node: o.id, role: 'knob', key: 'mvol' }));
    else if (o.params.mvol !== 1) masterCalls.push(S(`${pgOpen}${fmt(o.params.mvol)}${pgClose}`, { node: o.id, role: 'knob', key: 'mvol', note: `mul(postgain(${fmt(o.params.mvol)})) is the master volume: it multiplies every part's level after its effects, so the balance between parts stays (1 = unchanged).` }));
    mk('mphaser', 'phaser', (v) => `phaser(${fmt(v)}) on everything: all() applies it to every pattern.`);
    mk('mtrem', 'tremolo', (v) => `tremolo(${fmt(v)}) on everything.`);
    if (acidNode && !parts.some((x) => x.acidHeader)) parts.push(NL(0), NL(0), { ...S("register('acidenv', (x, pat) => pat.lpf(100).lpenv(x * 9).lps(.2).lpd(.12))", { node: acidNode.id, role: 'fn', note: 'register() teaches Strudel a new method: acidenv(x) = a 100 Hz low-pass whose cutoff opens by x × 9 on each note (lpenv), holds at 20% (lps) and falls over 0.12 s (lpd).' }), acidHeader: true });
    if (masterCalls.length) parts.push(NL(0), NL(0), S('all(x => x', { node: o.id, role: 'fn', note: 'all(x => x.effect()) applies an effect to every pattern at once: a global effect.' }), ...masterCalls, S(')', { node: o.id }));
    for (const b of blocks) parts.push(NL(0), NL(0), ...b);
  }
  if (sourceAlias.size) {   // one samples({...}, 'github:owner/repo/ref') line per repository and ref, at the top; Patchboard does not run these lines (it loads each file itself, after it was allowed)
    const groups = new Map();
    for (const [spec, alias] of sourceAlias) { const ps = parseSampleSpec(spec); if (!ps.ok) continue; const key = `${ps.owner}/${ps.repo}/${ps.ref}`; if (!groups.has(key)) groups.set(key, []); groups.get(key).push([alias, ps.path]); }
    const owner = g.nodes.find((x) => x.type === 'samplesource' && parseSampleSpec(String(x.params.src || '').trim()).ok);
    const sq = (t) => "'" + t + "'";   // single quotes: Strudel reads a double-quoted string as a mini-notation pattern, which these paths and addresses are not
    const lines = [...groups].map(([key, files]) => `samples({ ${files.map(([a, f]) => `${a}: [${sq(f)}]`).join(', ')} }, ${sq('github:' + key)})`);
    const mh = { node: owner ? owner.id : outputs[0]?.id, role: 'fn', run: '', note: "samples({…}, 'github:owner/repo/ref') tells Strudel to load these files from GitHub and call each one by the name before the colon. Patchboard does not run this line itself: it loads each file in its Source module, after you allow it." };
    const top = [];
    lines.forEach((t, i) => { if (i) top.push({ nl: 0, runSkip: true }); top.push({ ...S(t, mh) }); });
    top.push({ nl: 0, runSkip: true }, { nl: 0, runSkip: true });
    parts.unshift(...top);
  }
  if (!outputs.length) parts.push(S(EMPTY_NOTE));
  else if (!played) parts.push(NL(0), NL(0), S('// nothing to play yet: wire a sound into Output'));

  return flatten(parts, issues, played);
}

// The code for what travels on ONE cable: the pattern that comes out of module `nodeId`, written as its own $: line. It is the same compiler, run on a copy of the board in which
// only that module is wired to the Output (everything upstream stays: its parameter cables, the Key, shared branches). This is a RAW TAP, not a final voice: what happens
// further down is deliberately left out, and `outside` says which of it exists, so nobody mistakes the tap for what you hear.
//   { code, issues, outside: { downstream: [titles], master: bool, mixer: bool, orbit: bool, sharedOrbit: [numbers] } } or { error }
export function compileTap(g, nodeId) {
  const node = nodeById(g, nodeId), out = g.nodes.find((n) => n.type === 'output');
  if (!node || !out || node.type === 'output') return { error: 'there is no cable to tap here' };
  if (!MODULES[node.type].out) return { error: 'this module has no output' };
  const after = new Set(), todo = [nodeId];
  while (todo.length) { const id = todo.pop(); for (const w of g.wires) if (w.from.node === id && !after.has(w.to.node)) { after.add(w.to.node); todo.push(w.to.node); } }
  const downstream = [...after].filter((id) => id !== out.id).map((id) => nodeById(g, id)).filter(Boolean);
  // no master volume or master effect on a raw tap: neither the settings nor a cable driving them (the tempo and beats stay, so the cycles mean the same)
  const MASTER_WIRE = /^p:(mvol|mphaser|mtrem|mchorus)$/, masterWired = g.wires.some((w) => w.to.node === out.id && MASTER_WIRE.test(w.to.port));
  // one Output exactly: a board that somehow holds two (an imported file can) is tapped with only the first, and the others and their cables are left out of the copy
  const extra = new Set(g.nodes.filter((n) => n.type === 'output' && n.id !== out.id).map((n) => n.id));
  const copy = {
    ...g,
    nodes: g.nodes.filter((n) => !extra.has(n.id)).map((n) => (n.id === out.id ? { ...n, params: { ...n.params, mvol: 1, mphaser: 0, mtrem: 0, mchorus: 0 } } : n)),
    wires: [...g.wires.filter((w) => !extra.has(w.to.node) && !extra.has(w.from.node) && !(w.to.node === out.id && (w.to.port === 'in' || MASTER_WIRE.test(w.to.port)))), { id: '_tap', from: { node: nodeId, port: 'out' }, to: { node: out.id, port: 'in' } }],
  };
  // the mix bus is shared by name, not by cable: another Orbit module with the same number puts other parts on the same reverb, delay and DJ filter
  const before = new Set([nodeId]), up = [nodeId];
  while (up.length) { const id = up.pop(); for (const w of g.wires) if (w.to.node === id && !before.has(w.from.node)) { before.add(w.from.node); up.push(w.from.node); } }
  // Only what is clearly shared is named, and the answer is labelled partial (routing: 'partial'): other Orbit modules and Strudel Code that set the same orbit number, if they are on and reach the Output.
  // Not analysed: other parts that simply use the default orbit, Duck routing between parts, or an orbit set inside code the tapped chain contains.
  const mine = new Set([...before].map((id) => nodeById(g, id)).filter((n) => n && n.type === 'orbit').map((n) => n.params.n)); if (!mine.size) mine.add(1);   // no Orbit module upstream: the default orbit
  const reachesOut = (id) => { const seen = new Set([id]), st = [id]; while (st.length) { const x = st.pop(); if (x === out.id) return true; for (const w of g.wires) if (w.from.node === x && !seen.has(w.to.node)) { seen.add(w.to.node); st.push(w.to.node); } } return false; };
  const stripComments = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');   // an orbit named in a comment is not a route
  const orbitsOf = (n) => (n.type === 'orbit' ? [n.params.n] : (n.type === 'code' || n.type === 'codesource') ? [...stripComments(n.params.code).matchAll(/\.orbit\(\s*(\d+)/g)].map((m) => Number(m[1])) : []);
  // a peer counts only if something that makes sound is switched on upstream of it, and no other Orbit module lies between it and the Output (that one decides the orbit)
  const upstreamOf = (id) => { const seen = new Set([id]), st = [id]; while (st.length) { const x = st.pop(); for (const w of g.wires) if (w.to.node === x && !seen.has(w.from.node)) { seen.add(w.from.node); st.push(w.from.node); } } return seen; };
  const soundOn = (id) => [...upstreamOf(id)].some((x) => { const m = nodeById(g, x); return m && !m.muted && MODULES[m.type].cat === 'source'; });
  const orbitDownstream = (id) => { const seen = new Set([id]), st = [id]; while (st.length) { const x = st.pop(); for (const w of g.wires) if (w.from.node === x && !seen.has(w.to.node)) { seen.add(w.to.node); st.push(w.to.node); const m = nodeById(g, w.to.node); if (m && m.type === 'orbit') return true; } } return false; };
  const sharedOrbit = [...new Set(g.nodes.filter((n) => !before.has(n.id) && !n.muted && reachesOut(n.id) && soundOn(n.id) && !(n.type === 'orbit' && orbitDownstream(n.id))).flatMap(orbitsOf).filter((o) => mine.has(o)))].sort((x, y) => x - y);
  const r = compile(copy);
  return {
    code: r.code, run: r.run, issues: r.issues,
    outside: {
      downstream: downstream.map((n) => MODULES[n.type].title),
      master: out.params.mvol !== 1 || out.params.mphaser > 0 || out.params.mtrem > 0 || masterWired,
      mixer: downstream.some((n) => n.type === 'mixer'),
      orbit: downstream.some((n) => n.type === 'orbit' || n.type === 'duck') || sharedOrbit.length > 0,
      sharedOrbit,   // orbit numbers that other active parts of the board are clearly set to as well (reverb, delay and DJ filter are shared there)
      routing: 'partial',   // the routing analysis above is a structural hint, not an account of the final mix
    },
  };
}

const FM_SAY = {
  fm3: (v) => `fm3(${fmt(v)}) adds a third modulator that shakes the second: four-operator FM.`,
  fm4: (v) => `fm4(${fmt(v)}) adds a fourth modulator that shakes the third.`,
  fmh3: (v) => `fmh3(${fmt(v)}) is the third modulator's pitch relative to the note.`,
  fmh4: (v) => `fmh4(${fmt(v)}) is the fourth modulator's pitch relative to the note.`,
  fm33: (v) => `fm33(${fmt(v)}) feeds the third modulator back into itself; keep it small.`,
  fm44: (v) => `fm44(${fmt(v)}) feeds the fourth modulator back into itself; keep it small.`,
};
for (const i of [1, 2, 3, 4]) for (const j of [0, 1, 2, 3, 4]) if (j !== i && i !== j + 1) FM_SAY[`fm${i}${j}`] = (v) => `fm${i}${j}(${fmt(v)}) sends modulator ${i} into ${j ? 'modulator ' + j : 'the note'} directly (the FM matrix).`;
// The ten transform modules that write one method call each: [text, which knob the code panel nudges, what it does in plain words].
const maskText = (t) => String(t || '').replace(/[\r\n"\\]+/g, ' ').trim().slice(0, 500) || '1';
const layerFn = (p) => LAYER_FNS[p.fn] || LAYER_FNS.rev;
// what a module still does when the cable it sits on carries only hits: the rest of its job is done to the sound, which is not there yet
const TRIGGER_ONLY = {
  echo: 'only adds hits, at full volume: the fade is lost. Put Echo after the sound to hear it fade.',
  loopat: 'only changes when the hits land: it does not fit the sample to the cycles. Put Loop at after the sound.',
  hurry: 'only changes when the hits land: the sample does not speed up. Put Hurry after the sound.',
};
const CALLS = {
  mask: (p) => [`.mask(${q(maskText(p.pat))})`, 'pat', `mask("${maskText(p.pat)}") plays the pattern only where the mask is 1 and is silent where it is 0.`],
  chop: (p) => [`.${p.mode === 'striate' ? 'striate' : 'chop'}(${fmt(p.n)})`, 'n', p.mode === 'striate' ? `striate(${fmt(p.n)}) cuts each sound into ${fmt(p.n)} slices and interleaves them.` : `chop(${fmt(p.n)}) cuts each sound into ${fmt(p.n)} slices that play one after the other.`],
  loopat: (p) => [`.loopAt(${fmt(p.n)})`, 'n', `loopAt(${fmt(p.n)}) fits the whole sample to ${fmt(p.n)} cycle${p.n === 1 ? '' : 's'}, changing its speed to match.`],
  when: (p) => [`.when(${q(maskText(p.pat))}, ${layerFn(p).code})`, 'pat', `when("${maskText(p.pat)}", …) in the cycles where the mask is 1, ${layerFn(p).say}; other cycles play unchanged.`],
  superimpose: (p) => [`.superimpose(${layerFn(p).code})`, 'fn', `superimpose(…) plays the pattern and, on top of it, a copy that ${layerFn(p).say}.`],
  off: (p) => [`.off(${fmt(p.t)}, ${layerFn(p).code})`, 't', `off(${fmt(p.t)}, …) plays the pattern and a copy ${fmt(p.t)} of a cycle later that ${layerFn(p).say}.`],
  jux: (p) => [p.width === 1 ? `.jux(${layerFn(p).code})` : `.juxBy(${fmt(p.width)}, ${layerFn(p).code})`, 'width', `${p.width === 1 ? 'jux' : 'juxBy'}(…) plays the pattern on the left and a copy that ${layerFn(p).say} on the right.`],
  echo: (p) => [`.echo(${fmt(p.times)}, ${fmt(p.time)}, ${fmt(p.fb)})`, 'times', `echo(${fmt(p.times)}, ${fmt(p.time)}, ${fmt(p.fb)}) plays each event ${fmt(p.times)} ${p.times === 1 ? 'time' : 'times'} in all: once as written, then ${fmt(p.times - 1)} ${p.times === 2 ? 'repeat' : 'repeats'} ${fmt(p.time)} of a cycle apart, each at ${fmt(p.fb)} of the volume of the one before.`],
  iter: (p) => [`.${p.mode === 'iterBack' ? 'iterBack' : 'iter'}(${fmt(p.n)})`, 'n', `${p.mode === 'iterBack' ? 'iterBack' : 'iter'}(${fmt(p.n)}) starts the pattern one step ${p.mode === 'iterBack' ? 'earlier' : 'later'} each cycle, back at the start after ${fmt(p.n)} cycles.`],
  palindrome: () => ['.palindrome()', null, 'palindrome() plays the pattern forwards in one cycle and backwards in the next, over and over.'],
  segment: (p) => [`.segment(${fmt(p.n)})`, 'n', `segment(${fmt(p.n)}) looks at the pattern ${fmt(p.n)} times a cycle and plays what it finds each time.`],
  linger: (p) => [`.linger(${fmt(p.t)})`, 't', `linger(${fmt(p.t)}) keeps the first ${fmt(p.t)} of each cycle and repeats it to fill the cycle.`],
  hurry: (p) => [`.hurry(${fmt(p.n)})`, 'n', `hurry(${fmt(p.n)}) plays the pattern ${fmt(p.n)}× as fast and the samples ${fmt(p.n)}× as fast too, so they rise in pitch.`],
  chunk: (p) => [`.${p.mode === 'chunkBack' ? 'chunkBack' : 'chunk'}(${fmt(p.n)}, ${layerFn(p).code})`, 'n', `${p.mode === 'chunkBack' ? 'chunkBack' : 'chunk'}(${fmt(p.n)}, …) splits each cycle into ${fmt(p.n)} parts and, one part per cycle${p.mode === 'chunkBack' ? ' going backwards' : ''}, ${layerFn(p).say}.`],
  inside: (p) => [`.${p.mode === 'outside' ? 'outside' : 'inside'}(${fmt(p.n)}, ${layerFn(p).code})`, 'n', `${p.mode === 'outside' ? 'outside' : 'inside'}(${fmt(p.n)}, …) works ${p.mode === 'outside' ? `across ${fmt(p.n)} cycles at once` : `on each ${fmt(p.n)}th of a cycle as if it were a cycle`}: ${layerFn(p).say}.`],
  press: (p) => [`.pressBy(${fmt(p.by)})`, 'by', `pressBy(${fmt(p.by)}) starts each event ${fmt(p.by)} of the way through its step.`],
  addnotes: (p) => [`.add(note(${q(maskText(p.pat))}))`, 'pat', `add(note("${maskText(p.pat)}")) moves every note up by that many semitones, following the pattern.`],
};

const SAY = {
  ...FM_SAY,
  fast: (n) => `fast(${ratio(n)}) plays the pattern ${ratio(n)}× as quickly.`,
  slow: (n) => `slow(${ratio(n)}) stretches the pattern to take ${ratio(n)}× as long.`,
  degradeBy: (n) => `degradeBy(${fmt(n)}) randomly drops about ${Math.round(n * 100)}% of the events, a different set each cycle.`,
  clip: (n) => (Number(n) === 1 ? 'clip(1) makes each note last exactly its step.' : `clip(${fmt(n)}) makes each note last ${fmt(n)}× its step: ${n < 1 ? 'short and detached' : 'long enough to ring on into the next'}. A sample is cut off when the time is up. legato(${fmt(n)}) means the same.`),
  late: (n) => (Number(n) === 0 ? 'late(0) leaves the timing alone.' : `late(${fmt(n)}) nudges every event ${fmt(Math.abs(n))} of a cycle ${n < 0 ? 'earlier' : 'later'}.`),
  swingBy: (a, k) => `swingBy(${fmt(a)}, ${fmt(k)}) cuts each cycle into ${fmt(k)} slices and delays the second half of each by ${fmt(a)} of that half: a swing or shuffle feel. 0 is straight.`,
  ply: (n) => `ply(${fmt(n)}) repeats every event ${fmt(n)} times in the space of one.`,
  transpose: (n) => `transpose(${fmt(n)}) moves every note ${fmt(Math.abs(n))} semitones ${n < 0 ? 'down' : 'up'}.`,
  rev: () => 'rev() plays each cycle backwards.',
  s: (v) => `s("${v}") picks the sound: the oscillator or sample name.`,
  bank: (v) => `bank("${v}") picks the drum machine the sample names come from.`,
  attack: (v) => `attack(${fmt(v)}) fades the sound in over ${fmt(v)} seconds.`,
  decay: (v) => `decay(${fmt(v)}) lets it fall away over ${fmt(v)} seconds.`,
  sustain: (v) => `sustain(${fmt(v)}) is the level held while a note lasts.`,
  release: (v) => `release(${fmt(v)}) fades out over ${fmt(v)} seconds after the note ends.`,
  lpf: (v) => `lpf(${fmt(v)}) is a low-pass filter: it cuts frequencies above ${fmt(v)} Hz.`,
  lpq: (v) => `lpq(${fmt(v)}) is the filter's resonance.`,
  detune: (v) => `detune(${fmt(v)}) spreads the supersaw voices apart.`,
  noise: (v) => `noise(${fmt(v)}) mixes hiss into the wave.`,
  gain: (v) => `gain(${fmt(v)}) sets the volume (1 is normal).`,
  vib: (v) => `vib(${fmt(v)}) wobbles the pitch ${fmt(v)} times per second.`,
  pw: (v) => `pw(${fmt(v)}) is how wide each pulse is (0.5 is a square wave; smaller sounds thinner and more nasal). It only affects the pulse wave.`,
  pwrate: (v) => `pwrate(${fmt(v)}) swings the pulse width ${fmt(v)} times per second.`,
  pwsweep: (v) => `pwsweep(${fmt(v)}) is how far the width swings either side of its middle.`,
  vibmod: (v) => `vibmod(${fmt(v)}) is how far the pitch moves, in semitones.`,
  vowel: (v) => `vowel("${v}") shapes the sound like the vowel "${v}".`,
  djf: (v) => `djf(${fmt(v)}): below 0.5 is a low-pass, above 0.5 a high-pass.`,
  coarse: (v) => `coarse(${fmt(v)}) divides the sample rate by ${fmt(v)}: gritty lo-fi.`,
  shape: (v) => `shape(${fmt(v)}) is wave-shaping distortion (it can get loud).`,
  penv: (v) => `penv(${fmt(v)}) bends the pitch by ${fmt(v)} semitones at the start of each note, then it settles.`,
  pattack: (v) => `pattack(${fmt(v)}) is how long the pitch takes to reach its bend.`,
  pdecay: (v) => `pdecay(${fmt(v)}) is how long the bend takes to settle.`,
  fm: (v) => `fm(${fmt(v)}) is the FM index: how strongly one oscillator modulates another.`,
  fmh: (v) => `fmh(${fmt(v)}) is the modulator's pitch relative to the note.`,
  fmsustain: (v) => `fmsustain(${fmt(v)}) is how much of the FM brightness is held while the note lasts.`,
  fm2: (v) => `fm2(${fmt(v)}) adds a second modulator on top of the first: three-operator FM.`,
  fm11: (v) => `fm11(${fmt(v)}) feeds the first modulator back into itself: a harsher, grittier tone.`,
  fm22: (v) => `fm22(${fmt(v)}) feeds the second modulator back into itself; keep it small (0.05 to 0.3) or it turns noisy.`,
  fmh2: (v) => `fmh2(${fmt(v)}) is the second modulator's pitch relative to the note.`,
  fmdecay: (v) => `fmdecay(${fmt(v)}) is how fast the FM brightness dies away.`,
  pan: (v) => `pan(${fmt(v)}) places the sound in stereo: 0 left, 0.5 middle, 1 right.`,
  tremolodepth: (v) => `tremolodepth(${fmt(v)}) is how deep the volume dips go.`,
  tremoloshape: (v) => `tremoloshape("${v}") is the wobble's waveform.`,
  phaserdepth: (v) => `phaserdepth(${fmt(v)}) is how strong the phaser effect is.`,
  phasercenter: (v) => `phasercenter(${fmt(v)}) is the middle frequency of the sweep, in Hz.`,
  phasersweep: (v) => `phasersweep(${fmt(v)}) is how far the sweep travels.`,
  speed: (v) => `speed(${fmt(v)}) plays the sample ${fmt(v)}× as fast, which also raises its pitch.`,
  delay: (v) => `delay(${fmt(v)}) is how loud the echoes are.`,
  delaytime: (v) => `delaytime(${fmt(v)}) is the gap between echoes, in seconds.`,
  delayfeedback: (v) => `delayfeedback(${fmt(v)}) is how much of each echo feeds the next.`,
  room: (v) => `room(${fmt(v)}) is how much reverb is mixed in.`,
  roomsize: (v) => `roomsize(${fmt(v)}) is how big the room is.`,
  distort: (v) => `distort(${fmt(v)}) overdrives the sound.`,
  crush: (v) => `crush(${fmt(v)}) reduces the sound to ${fmt(v)} bits: lo-fi crunch.`,
};

function flatten(parts, issues, played) {
  let code = '', run = '';   // run is what the app evaluates: the same code with each Source's readable name swapped for its hashed one and the samples({...}) lines left out
  const segments = [];
  const notes = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.soft && (i + 1 >= parts.length || parts[i + 1].nl !== undefined)) continue;
    if (p.nl !== undefined) {
      code += '\n' + '  '.repeat(p.nl);
      if (!p.runSkip) run += '\n' + '  '.repeat(p.nl);
      continue;
    }
    const from = code.length, rfrom = run.length;
    code += p.t; run += p.run !== undefined ? p.run : p.t;
    // rfrom/rto are the same place in `run` (what Strudel really evaluates and reports event positions in); from/to are the place in the text shown
    if (p.node) segments.push({ from, to: code.length, rfrom, rto: run.length, node: p.node, role: p.role, key: p.key, step: p.step, track: p.track, mix: p.mix, trig: p.trig });
    if (p.note) notes.push({ at: from, node: p.node, key: p.key, text: p.note });
  }
  // collapse runs of 3+ newlines produced by empty indents, trim trailing whitespace
  const lines = [];
  let pos = 0;
  for (const text of code.split('\n')) {
    lines.push({ from: pos, to: pos + text.length, text, notes: [] });
    pos += text.length + 1;
  }
  for (const n of notes) {
    const line = lines.find((l) => n.at >= l.from && n.at <= l.to);
    if (line) line.notes.push(n);
  }
  return { code, run, segments, lines, issues, played };
}

