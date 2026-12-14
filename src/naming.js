// What a module plays, in a few words, so two of the same kind can be told apart. One place for the header, the zoomed-out
// label, the connect sheet and chips, the song map lanes and the module search. Pure: reads the graph, changes nothing.
import { MODULES, CATEGORIES, EVERY_FNS, cellNotes, stepHas } from './modules.js';
import { effectiveKey } from './graph.js';
import { chordSymbol } from './chords.js';
import { labelOf } from './instruments.js';

const DRUMS = { bd: 'kick', sd: 'snare', hh: 'hat', oh: 'open hat', cp: 'clap', rim: 'rim', cr: 'crash', rd: 'ride', lt: 'low tom', mt: 'mid tom', ht: 'high tom', cb: 'cowbell', sh: 'shaker', tb: 'tambourine' };

const clip = (s, n = 24) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const list = (names, max = 3) => (names.length > max ? names.slice(0, max).join(' · ') + ` +${names.length - max}` : names.join(' · '));
const soundWord = (name) => DRUMS[name] || labelOf(name);
const wired = (g, n, key) => g.wires.some((w) => w.to.node === n.id && w.to.port === 'p:' + key);
const byId = (g, id) => g.nodes.find((n) => n.id === id);

// the sound names written in a mini-notation text such as "bd*2 [sd hh:3]", each once
const soundsIn = (text) => [...new Set((String(text ?? '').match(/[A-Za-z_][A-Za-z0-9_]*/g) || []))];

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

const notesOf = (n) => (n.params.cells || []).flatMap((c) => cellNotes(c).slice(0, 1)).slice(0, 4).join(' ');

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
    return to ? `for ${to}` : clip(n.params.text, 18);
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
  euclid: (g, n) => (wired(g, n, 'pulses') || wired(g, n, 'steps') ? '' : `${n.params.pulses} of ${n.params.steps}`),
  every(g, n) {
    const what = EVERY_FNS[n.params.fn]?.label;
    return what && !wired(g, n, 'n') ? `${what} every ${n.params.n}` : what || '';
  },
  filter(g, n) {
    const type = { lpf: 'low-pass', hpf: 'high-pass', bpf: 'band-pass' }[n.params.type] || '';
    const hz = Number(n.params.cutoff);
    return !type || wired(g, n, 'cutoff') || !Number.isFinite(hz) ? type : `${type} ${hz >= 1000 ? +(hz / 1000).toFixed(1) + ' kHz' : Math.round(hz) + ' Hz'}`;
  },
  fast: (g, n) => (wired(g, n, 'n') ? '' : `×${n.params.n}`),
  slow: (g, n) => (wired(g, n, 'n') ? '' : `×${n.params.n}`),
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

// ---------- one search for the module list and the add menu ----------
const CAT_NAME = Object.fromEntries(CATEGORIES);
// 0: the title starts with the words; 1: the title or type holds them; 2: the group or description does; null: no match
export function moduleRank(type, def, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return 0;
  const title = def.title.toLowerCase();
  if (title.startsWith(q)) return 0;
  if (title.includes(q) || type.includes(q)) return 1;
  if (q.length < 4) return null;   // two or three letters are in most descriptions ("out"), which would bury the module of that name
  return (CAT_NAME[def.cat] || (def.cat === 'my' ? 'My modules' : '')).toLowerCase().includes(q) || String(def.blurb || '').toLowerCase().includes(q) ? 2 : null;
}
// with nothing typed the add menu starts with these, and ends with the ones that need code
export const STARTERS = ['drums', 'melody', 'synth', 'sample', 'chords', 'reverb', 'filter', 'delay'];
export const CODE_TYPES = ['codesource', 'code'];
