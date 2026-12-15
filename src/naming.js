// What a module plays, in a few words, so two of the same kind can be told apart. One place for the header, the zoomed-out
// label, the connect sheet and chips, the song map lanes and the module search. Pure: reads the graph, changes nothing.
import { MODULES, CATEGORIES, EVERY_FNS, MUTE_KIND, stepHas, playedNotes, ratio } from './modules.js';
import { effectiveKey } from './graph.js';
import { chordSymbol } from './chords.js';
import { labelOf } from './instruments.js';

const DRUMS = { bd: 'kick', sd: 'snare', hh: 'hat', oh: 'open hat', cp: 'clap', rim: 'rim', cr: 'crash', rd: 'ride', lt: 'low tom', mt: 'mid tom', ht: 'high tom', cb: 'cowbell', sh: 'shaker', tb: 'tambourine' };

const clip = (s, n = 24) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const list = (names, max = 3) => (names.length > max ? names.slice(0, max).join(' · ') + ` +${names.length - max}` : names.join(' · '));
const soundWord = (name) => clip(DRUMS[name] || labelOf(name));
const wired = (g, n, key) => g.wires.some((w) => w.to.node === n.id && w.to.port === 'p:' + key);
const byId = (g, id) => g.nodes.find((n) => n.id === id);

// the sound names written in a mini-notation text such as "bd*2 [sd hh:3]", each once
// (names are split only where mini-notation splits them, so foo-bar and 808bd each stay one sound; plain numbers and rests are not names)
const soundsIn = (text) => [...new Set(String(text ?? '').split(/[\s\[\]{}()<>,*/@!?|:%]+/).filter((t) => t && !/^[\d.\-~_]+$/.test(t)))];

// the one Instrument these notes end up in; '' when there is none or more than one sound (then naming it would mislead)
function instrumentFor(g, id) {
  const seen = new Set([id]), queue = [id], sounds = new Set();
  while (queue.length) {
    const at = queue.shift();
    for (const w of g.wires) {
      if (w.from.node !== at || w.to.port.startsWith('p:') || w.to.port === 'key' || seen.has(w.to.node)) continue;
      const to = byId(g, w.to.node);
      if (!to) continue;
      seen.add(to.id);
      if (MODULES[to.type]?.cat === 'source') sounds.add(to.type === 'synth' ? String(to.params.wave || '') : '?');
      else queue.push(to.id);
    }
  }
  const [only] = sounds;
  return sounds.size === 1 && only !== '?' && only ? labelOf(only) : '';
}

const keyOf = (g, n) => {
  const w = g.wires.find((x) => x.to.node === n.id && x.to.port === 'key'), k = (w && byId(g, w.from.node)) || n;
  const { root, scale } = k.params || {};
  return root && scale && scale !== 'off' ? `${root} ${scale}` : '';
};

const notesOf = (n) => (n.params.cells ? clip(playedNotes(n, false).flat().slice(0, 4).join(' ')) : '');

const SUMMARY = {
  sample(g, n) {
    const names = soundsIn(n.params.name);
    return names.length ? list(names.map(soundWord)) : '';
  },
  samplesource: (g, n) => clip(String(n.params.src || '').split('/').pop().replace(/\.[a-z0-9]+$/i, '')),
  synth: (g, n) => (n.params.wave ? labelOf(String(n.params.wave)) : ''),
  drums: (g, n) => list((n.params.tracks || []).filter((t) => !t.mute && (t.cells || []).some((c) => stepHas(c, false, false))).map((t) => soundWord(t.name))),   // a hit inside a split step counts
  melody(g, n) {
    const to = instrumentFor(g, n.id);
    return to ? `for ${to}` : keyOf(g, n) || notesOf(n);
  },
  notetext(g, n) {
    const to = instrumentFor(g, n.id);
    return to ? `for ${to}` : wired(g, n, 'text') ? 'from a cable' : clip(n.params.text, 18);
  },
  randnotes(g, n) {
    const to = instrumentFor(g, n.id);
    return to ? `for ${to}` : keyOf(g, n);
  },
  chords(g, n) {   // the chords that play, read as the compiler reads them: with a Key plugged in they are worked out from it
    const key = effectiveKey(g, n), cells = n.params.cells || [], steps = Math.min(Number(n.params.steps) || cells.length, cells.length), out = [];
    for (let i = 0; i < steps; i++) {
      const c = cells[i] || {}, sym = key ? chordSymbol(key, c.d) : c.sym;
      if (sym) { out.push(sym); i += Math.max(1, Math.min(c.len || 1, steps - i)) - 1; }
    }
    return clip(out.join(' '));
  },
  take: (g, n) => (n.params.name && n.params.name !== 'Take' ? clip(n.params.name) : ''),
  hitpattern: (g, n) => clip(n.params.text, 18),
  numpat: (g, n) => clip(n.params.text, 18),
  key: (g, n) => keyOf(g, n),
  euclid: (g, n) => (wired(g, n, 'pulses') || wired(g, n, 'steps') ? '' : `${Math.min(n.params.pulses, n.params.steps)} of ${n.params.steps}`),
  every(g, n) {
    const what = EVERY_FNS[n.params.fn]?.label;
    return what && !wired(g, n, 'n') ? `${what} · ${n.params.when === 'last' ? 'last' : 'first'} of ${n.params.n}` : what || '';
  },
  filter(g, n) {
    const type = { lpf: 'low-pass', hpf: 'high-pass', bpf: 'band-pass' }[n.params.type] || '';
    const hz = Number(n.params.cutoff);
    return !type || wired(g, n, 'cutoff') || !Number.isFinite(hz) ? type : `${type} ${hz >= 1000 ? +(hz / 1000).toFixed(1) + ' kHz' : Math.round(hz) + ' Hz'}`;
  },
  fast: (g, n) => (wired(g, n, 'n') ? '' : `rate ×${ratio(n.params.n)}`),
  slow: (g, n) => (wired(g, n, 'n') ? '' : `duration ×${ratio(n.params.n)}`),
  ply: (g, n) => (wired(g, n, 'n') ? '' : `×${n.params.n}`),
  transpose: (g, n) => (wired(g, n, 'n') ? '' : `${n.params.n > 0 ? '+' : ''}${n.params.n}`),
};

export function summaryOf(g, n) {
  return (n && SUMMARY[n.type]?.(g, { ...n, params: n.params || {} })) || '';
}

// A voice in the song map is often the last effect in a chain. Name it after the sound at the start of the chain when there is just one.
export function voiceName(g, id) {
  const node = byId(g, id);
  if (!node) return '';
  const seen = new Set(), sources = [];
  let changed = false;   // something on the way can swap the sound, so the Instrument's own name would not be true
  const walk = (at) => {
    if (seen.has(at)) return;
    seen.add(at);
    const n = byId(g, at);
    if (!n) return;
    if (MODULES[n.type]?.cat === 'source') { sources.push(n); return; }
    if (n.type === 'code' || (n.type === 'harmonics' && n.params?.base !== 'keep')) changed = true;
    for (const w of g.wires) if (w.to.node === at && !w.to.port.startsWith('p:') && w.to.port !== 'key') walk(w.from.node);
  };
  walk(id);
  const sound = sources.length === 1 && !changed ? summaryOf(g, sources[0]) : '';
  if (sound) return sound;
  const own = summaryOf(g, node);
  return (MODULES[node.type]?.title || node.type) + (own ? ` · ${own}` : '');
}

// ---------- is there provably nothing to hear? ----------
const onlyRests = (text) => /^[\s~\-_\[\]<>(),]*$/.test(String(text ?? ''));
function emptySource(g, n) {
  if (n.type === 'melody') return !!n.params.cells && !playedNotes(n, !!effectiveKey(g, n)).flat().length;
  if (n.type === 'drums') return !(n.params.tracks || []).some((t) => !t.mute && (t.cells || []).some((c) => stepHas(c, false, false)));
  if (n.type === 'notetext') return !wired(g, n, 'text') && onlyRests(n.params.text);
  if (n.type === 'sample') return !wired(g, n, 'name') && onlyRests(n.params.name);
  return false;
}
// true when every way into the Output is muted, empty, turned down to nothing or masked out entirely (or the master volume is 0)
export function nothingToHear(g) {
  const out = g.nodes.find((n) => n.type === 'output');
  if (!out) return true;
  if (Number(out.params?.mvol) === 0 && !wired(g, out, 'mvol')) return true;
  const seen = new Map();
  const audible = (id) => {
    if (seen.has(id)) return seen.get(id);
    seen.set(id, false);   // a loop of cables adds no sound of its own
    const n = byId(g, id);
    if (!n) return false;
    const ins = g.wires.filter((w) => w.to.node === id && !w.to.port.startsWith('p:') && w.to.port !== 'key');
    let yes;
    if (n.muted && MUTE_KIND[n.type] === 'silence') yes = false;
    else if (!n.muted && Number(n.params?.gain) === 0 && !wired(g, n, 'gain')) yes = false;
    else if (!n.muted && n.type === 'mask' && !wired(g, n, 'pat') && /^[\s0~]+$/.test(String(n.params.pat ?? ''))) yes = false;
    else if (ins.length) yes = ins.map((w) => audible(w.from.node)).some(Boolean);
    else yes = !emptySource(g, n);
    seen.set(id, yes);
    return yes;
  };
  return !g.wires.some((w) => w.to.node === out.id && w.to.port === 'in' && audible(w.from.node));
}

// ---------- one search for the module list and the add menu ----------
const CAT_NAME = Object.fromEntries(CATEGORIES);
// 0: the title starts with the words; 1: the title or type holds them; 2: the group or description does; null: no match
export function moduleRank(type, def, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return 0;
  const title = def.title.toLowerCase();
  if (title.startsWith(q)) return 0;
  if (title.includes(q) || type.includes(q) || def.aka?.includes(q)) return 1;
  if (q.length < 4) return null;   // two or three letters are in most descriptions ("out"), which would bury the module of that name
  return (CAT_NAME[def.cat] || (def.cat === 'my' ? 'My modules' : '')).toLowerCase().includes(q) || String(def.blurb || '').toLowerCase().includes(q) ? 2 : null;
}
// with nothing typed the add menu starts with these, and ends with the ones that need code
export const STARTERS = ['drums', 'melody', 'synth', 'sample', 'chords', 'reverb', 'filter', 'delay'];
export const CODE_TYPES = ['codesource', 'code'];
