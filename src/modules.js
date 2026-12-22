// Module catalogue. Pure data + small helpers: no DOM, no Strudel.
// A module = typed ports + parameters. Each parameter with a `call` maps to one Strudel method argument.

export const PORT_TYPES = {
  notes: { color: '#f2b134', label: 'notes', hint: 'a melody: note names like c3 e3 g3' },
  trigger: { color: '#ef5b5b', label: 'trigger', hint: 'a rhythm: when things happen, no pitch or sound' },
  number: { color: '#4cc3f0', label: 'number', hint: 'a value or a changing value, plugs into a knob' },
  sound: { color: '#78d68b', label: 'sound', hint: 'something you can hear' },
  key: { color: '#e879c9', label: 'key', hint: 'a key and scale: which notes belong' },
};
export const PATTERN_TYPES = ['notes', 'trigger', 'sound'];

// A number as it is written in code. It never returns anything but digits, a minus sign, a point or an exponent: whatever else is passed
// (text, NaN, Infinity, an object) becomes 0, so a bad value can not turn into code.
// a rate as the code writes it: thirds stay exact ("1/3"), because three decimals would drift against the beat
export function ratio(v) {
  const n = Number(v), t = n * 3;
  return Number.isFinite(n) && Math.abs(t - Math.round(t)) < 1e-9 && Math.round(t) % 3 ? `${Math.round(t)}/3` : fmt(v);
}
// the values a dial with thirds can land on: its ordinary steps, and every third between them
export function thirdStops(spec, range) {
  const out = [];
  for (let v = Math.ceil(range.min / spec.step) * spec.step; v <= range.max + 1e-9; v += spec.step) out.push(Number(v.toFixed(6)));
  for (let k = Math.ceil(range.min * 3); k <= range.max * 3; k++) if (k % 3) out.push(k / 3);
  return out.sort((a, b) => a - b);
}
export function fmt(v) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
  if (!Number.isFinite(n)) return '0';
  return String(Number(n.toFixed(3)));
}

export const NOTE_NAMES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10], 'harmonic minor': [0, 2, 3, 5, 7, 8, 11],
  'major pentatonic': [0, 2, 4, 7, 9], 'minor pentatonic': [0, 3, 5, 7, 10], blues: [0, 3, 5, 6, 7, 10],
};
export const TAKE_GRIDS = [[1, 'quarter notes'], [2, '8ths'], [3, '8th triplets'], [4, '16ths'], [6, '16th triplets'], [8, '32nds'], [12, '16ths and triplets']];
export const ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const WAVES = ['sine', 'sawtooth', 'square', 'triangle', 'supersaw', 'piano'];
// the waves Strudel can mix hiss into with .noise(); supersaw, pulse and recorded sounds ignore it
export const NOISE_WAVES = '(sine|sin|sawtooth|saw|square|sqr|triangle|tri)';
// ---- FM operator waves ----
export const FM_WAVE_NAMES = ['sine', 'triangle', 'sawtooth', 'square'];
export const OWAVE = ['owave', 'owave2', 'owave3', 'owave4'];
// one wave at phase ph (any number; the whole part is ignored), from -1 to 1
export const fmWaveFn = (type, ph) => {
  const x = ph - Math.floor(ph);
  if (type === 'triangle') return 1 - 4 * Math.abs(x - 0.5);
  if (type === 'sawtooth') return 2 * x - 1;
  if (type === 'square') return x < 0.5 ? 1 : -1;
  return Math.sin(2 * Math.PI * x);
};
const BANKS = ['', 'RolandTR808', 'RolandTR909', 'RolandTR707', 'LinnDrum', 'AkaiLinn', 'CasioRZ1', 'KorgM1'];

// FM matrix routes that are not part of the plain chain 4 -> 3 -> 2 -> 1 -> note and are not feedback
export const ROUTES = [1, 2, 3, 4].flatMap((i) => [0, 1, 2, 3, 4].filter((j) => j !== i && i !== j + 1).map((j) => [i, j]));
// The Effects rack: one tile per effect, each with an on/off switch and an amount. Only switched-on tiles write a call.
export const FX_TILES = [
  { key: 'reverb', label: 'reverb', call: 'room', min: 0, max: 1, step: 0.01, def: 0.4, tip: 'how much room is mixed in (room)' },
  { key: 'delay', label: 'delay', call: 'delay', min: 0, max: 1, step: 0.01, def: 0.35, tip: 'how loud the echoes are (delay)' },
  { key: 'distort', label: 'distortion', call: 'distort', min: 0, max: 10, step: 0.1, def: 2, tip: 'how hard the sound is overdriven (distort)' },
  { key: 'phaser', label: 'phaser', call: 'phaser', min: 0.05, max: 12, step: 0.05, def: 1, log: true, unit: 'Hz', tip: 'sweeps per second (phaser)' },
  { key: 'tremolo', label: 'tremolo', call: 'tremolo', min: 0.25, max: 32, step: 0.25, def: 4, log: true, unit: 'Hz', tip: 'volume wobbles per second (tremolo)' },
];
const ADSR = (def = {}) => [
  { key: 'attack', label: 'attack', kind: 'knob', min: 0, max: 2, step: 0.001, def: def.attack ?? 0.001, call: 'attack', unit: 's', log: true, tip: 'seconds to fade in' },
  { key: 'decay', label: 'decay', kind: 'knob', min: 0, max: 2, step: 0.01, def: def.decay ?? 0.05, call: 'decay', unit: 's', tip: 'seconds to fall to the sustain level' },
  { key: 'sustain', label: 'sustain', kind: 'knob', min: 0, max: 1, step: 0.01, def: def.sustain ?? 0.6, call: 'sustain', tip: 'level held while the note lasts' },
  { key: 'release', label: 'release', kind: 'knob', min: 0, max: 3, step: 0.01, def: def.release ?? 0.01, call: 'release', unit: 's', tip: 'seconds to fade out after the note ends' },
];


const stepsParam = { key: 'steps', label: 'steps', kind: 'select', def: 8, options: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], num: true, fold: true };
const modeParam = {
  key: 'mode', label: 'play', kind: 'select', def: 'steps', fold: true,
  options: [['steps', 'all steps in a cycle'], ['turns', 'one step per cycle <>']],
};

// the Melody Sequencer's play options: the steps squeezed into one cycle, a steady pace (8 steps a cycle, so more steps make a longer loop), or one per cycle
const paceModeParam = { ...modeParam, options: [['steps', 'all steps in a cycle'], ['pace', 'steady pace (long loop)']] };
const melodyModeParam = { ...modeParam, options: [['steps', 'all steps in a cycle'], ['pace', 'steady pace (long loop)'], ['turns', 'one step per cycle <>']] };

export const EVERY_FNS = {
  rev: { code: 'rev', label: 'reverse', say: 'reverses the pattern' },
  fast2: { code: 'x=>x.fast(2)', label: 'rate ×2', say: 'plays it twice as fast' },
  slow2: { code: 'x=>x.slow(2)', label: 'rate ÷2', say: 'plays it half as fast' },
  ply2: { code: 'x=>x.ply(2)', label: 'repeat events ×2', say: 'repeats every event twice' },
  up12: { code: 'x=>x.transpose(12)', label: 'pitch +12 st', say: 'moves the notes up an octave', notesOnly: true },
};

// what the layering modules (When, Superimpose, Off, Jux) can do to a copy of the pattern: the same small list as Every N, plus a few musical ones
export const LAYER_FNS = {
  ...EVERY_FNS,
  down12: { code: 'x=>x.transpose(-12)', label: 'pitch −12 st', say: 'moves the notes down an octave', notesOnly: true },
  up7: { code: 'x=>x.transpose(7)', label: 'pitch +7 st', say: 'moves the notes up a fifth', notesOnly: true },
  late02: { code: 'x=>x.late(.02)', label: 'a hair later', say: 'plays it a hair later (a thicker sound)' },
};
const layerOptions = Object.entries(LAYER_FNS).map(([k, v]) => [k, v.label]);

// what Sometimes can do to the events it picks
export const SOMETIMES_FNS = {
  ply2: { code: 'x=>x.ply(2)', label: 'repeat events ×2', say: 'plays it twice' },
  up12: { code: 'x=>x.transpose(12)', label: 'pitch +12 st', say: 'jumps it up an octave', notesOnly: true },
  down12: { code: 'x=>x.transpose(-12)', label: 'pitch −12 st', say: 'drops it an octave', notesOnly: true },
  add12: { code: 'x=>x.add(note(12))', label: 'add(note(12))', say: 'adds 12 to the note, an octave up', notesOnly: true },
  add24: { code: 'x=>x.add(note(24))', label: 'add(note(24))', say: 'adds 24 to the note, two octaves up', notesOnly: true },
  fast2: { code: 'x=>x.fast(2)', label: 'rate ×2', say: 'squeezes it to double speed' },
  rev: { code: 'rev', label: 'reverse', say: 'reverses it' },
};
const freezeParam = { key: 'loop', label: 'freeze', kind: 'knob', min: 0, max: 99, step: 1, def: 0, tip: '0: different every cycle. 1 and up: pick that variation and repeat it every cycle (.ribbon(n, 1)).' };

// on Shuffle and Sometimes the same .ribbon() repeats the whole result, melody changes included, not just the random choices
const freezeCycleParam = { ...freezeParam, label: 'freeze cycle', tip: '0: keep playing new cycles. 1 and up: repeat that cycle of the result every cycle, so changing notes stop changing too (.ribbon(n, 1)).' };

export const MODULES = {
  // ---------- code that has no modules ----------
  codesource: {
    title: 'Strudel Code (pattern)', cat: 'source', out: 'sound',
    blurb: 'A whole Strudel pattern written as code, kept exactly as written: n("0 2 4").scale("C:minor").s("piano"). It is a sound on its own: plug it into the Output or into effects. Uses only Patchboard-approved Strudel calls, with plain numbers, text and x => x.call() functions.',
    more: [
      ['From pasted code', 'Code the importer could not turn into modules lands here, so the board still plays what the code plays.'],
    ],
    params: [{ key: 'code', label: 'code', kind: 'code', wrap: true, def: 'note("c3 e3 g3").s("sawtooth")', tip: 'a pattern: note(...), n(...), s(...), stack(...) ... followed by method calls' }],
  },
  // ---------- sequencers ----------
  melody: {
    title: 'Melody Sequencer', cat: 'sequencer', out: 'notes',
    blurb: 'Writes a note pattern. Each step is a note or a rest.',
    inputs: [{ id: 'key', type: 'key', label: 'key', required: false }],
    params: [
      stepsParam, { key: 'octave', label: 'view octave', kind: 'view', def: 3 }, { ...melodyModeParam, def: 'pace' },   // a new Melody Sequencer keeps a steady pace: more steps make a longer loop, not a faster one
      { key: 'root', label: 'key', kind: 'select', def: 'C', options: ROOTS, fold: true },
      { key: 'scale', label: 'scale', kind: 'select', def: 'major', options: [['off', 'off: note names'], ...Object.keys(SCALES)], fold: true },
    ],
    data: { cells: true },
  },
  take: {
    title: 'Take', cat: 'sequencer', out: 'notes', data: { take: true },
    blurb: 'A recording of you playing a keyboard. Plug a Key into it and the whole recording moves into that key; unplug it and your original notes are back. It keeps your notes exactly (when each started, how long it lasted, how hard you pressed), and writes them as a pattern snapped to the grid you choose. Press Re-record to play it again; the take you replace is kept under Earlier takes, so you can go back to it. Plug it into an Instrument.',
    inputs: [{ id: 'key', type: 'key', label: 'key', required: false }],
    params: [
      { key: 'name', label: 'name', kind: 'text', def: 'Take' },
      { key: 'grid', label: 'snap to', kind: 'select', def: 4, options: TAKE_GRIDS, num: true, tip: 'how finely your timing is snapped: 8ths are tidier, 16ths keep more of how you played' },
      { key: 'refroot', label: 'played in', kind: 'select', def: 'auto', options: ['auto', ...ROOTS], fold: true, tip: 'the key you played in. It only matters when a Key is plugged in: every note moves from this key to that one. Auto reads it from your notes.' },
      { key: 'refscale', label: 'scale', kind: 'select', def: 'auto', options: ['auto', ...Object.keys(SCALES)], fold: true, tip: 'the scale you played in (auto reads it from your notes)' },
    ],
  },
  hitpattern: {
    title: 'Hit Pattern', cat: 'sequencer', out: 'trigger', data: { hitstrip: true },
    blurb: 'A rhythm written as text: x is a hit and ~ a rest. Plug it into a Source\'s rhythm input, or an Instrument\'s to give a melody that rhythm.',
    more: [
      ['Writing a rhythm', 'Weights, repeats and brackets work ("x ~ x*2 [x x] ~@3"), and "<x [x x]>" alternates by cycle.'],
      ['When to use it', 'For patterns too long or detailed for the Rhythm Sequencer. It has no pitch and no sound. Code that spells out a long rhythm lands here.'],
    ],
    params: [{ key: 'text', label: 'hits', kind: 'text', wrap: true, def: 'x ~ x x' }],
  },
  notetext: {
    title: 'Note Pattern', cat: 'sequencer', out: 'notes', data: { noteroll: true },
    blurb: 'A melody written as text, for tunes too long or detailed for the step grid. Plug it into an Instrument.',
    more: [
      ['Writing notes', 'note("c4@3 e4 ~ [g3,b3]@2"): each word is a step, @3 holds a note for 3 steps, ~ is a rest and [a,b,c] plays a chord.'],
      ['Velocity', 'How hard each note is played, from 0 (quiet) to 1 (loud). Drag the bars under the notes, or type in the velocity box: one number per step, ~ for a rest, @2 to hold a step for two, with exactly the same steps as the notes ("0.8@3 0.5 ~ 0.7@2"). Leave it empty for full volume.'],
      ['Pasted code', 'Code that spells out a long melody lands here when it does not fit the Melody Sequencer.'],
    ],
    params: [
      { key: 'text', label: 'notes', kind: 'text', wrap: true, collapse: true, def: 'c3 e3 g3 c4', wire: true, min: 0, max: 127, step: 1, fresh: [48, 72] },   // a number cable here (a Wave) gives the notes instead of the text: 60 is middle C
      { key: 'segment', label: 'segment', kind: 'knob', min: 0.25, max: 128, step: 0.25, def: 8, call: 'segment', onlyWired: 'text', tip: 'how many notes are read from the cable in each cycle' },
      // with a scale, the cable's numbers are steps of that scale (0 is its first note, 7 the same note an octave up) instead of note numbers
      { key: 'scale', label: 'scale', kind: 'select', def: 'off', options: [['off', 'off: note numbers'], ...Object.keys(SCALES)], onlyWired: 'text' },
      { key: 'root', label: 'key', kind: 'select', def: 'C', options: ROOTS, onlyWired: 'text' },
      { key: 'octave', label: 'octave', kind: 'select', def: 3, options: [1, 2, 3, 4, 5], num: true, onlyWired: 'text' },
      { key: 'vel', label: 'velocity', kind: 'text', wrap: true, collapse: true, def: '', placeholder: '1 0.5 0.8 ~ 0.6', tip: 'optional: how hard each note is played, 0 to 1, with exactly the same steps as the notes' },
    ],
  },
  randnotes: {
    title: 'Random Notes', cat: 'sequencer', out: 'notes',
    inputs: [{ id: 'key', type: 'key', label: 'key', required: false }],
    blurb: 'Writes a melody for you: every step is a random note of the scale, new every cycle. Range is how many scale steps up from the root the notes may reach. Turn freeze up to 1 or more to pick one variation and repeat it. Plug in a Key to change the scale for everything at once.',
    params: [
      stepsParam, paceModeParam,
      { key: 'range', label: 'irand', kind: 'knob', min: 1, max: 14, step: 1, def: 7, always: true, tip: 'how many scale steps up from the root the notes can reach (1: every note is the root)' },
      { key: 'octave', label: 'octave', kind: 'select', def: 3, options: [1, 2, 3, 4, 5], num: true },
      freezeParam,
      { key: 'root', label: 'key', kind: 'select', def: 'C', options: ROOTS, fold: true },
      { key: 'scale', label: 'scale', kind: 'select', def: 'minor', options: Object.keys(SCALES), fold: true },
    ],
  },
  randrhythm: {
    title: 'Random Rhythm', cat: 'sequencer', out: 'trigger',
    blurb: 'Writes a rhythm for you: each step may or may not hit, at random, new every cycle. Density is how likely a step is to hit. It has no pitch and no sound, so plug it into a Source\'s rhythm input. Turn freeze up to 1 or more to repeat one variation.',
    params: [
      stepsParam, paceModeParam,
      { key: 'density', label: 'density', kind: 'knob', min: 0, max: 1, step: 0.05, def: 0.6, always: true, tip: 'how likely each step is to hit (1 = every step, 0 = none)' },
      freezeParam,
    ],
  },
  key: {
    title: 'Key', cat: 'sequencer', out: 'key',
    blurb: 'Sets the key and scale. Plug it into Melody Sequencers: their steps become scale degrees, so changing the key re-harmonises everything at once.',
    params: [
      { key: 'root', label: 'key', kind: 'select', def: 'C', options: ROOTS },
      { key: 'scale', label: 'scale', kind: 'select', def: 'minor', options: Object.keys(SCALES) },
      { key: 'prog', label: 'scale changes', kind: 'text', def: '', placeholder: 'one key all the way: or <C2:phrygian!7 D2:phrygian>', wrap: true, fold: true, tip: 'A scale that changes as the song goes, written as Strudel does: <C2:phrygian!7 D2:phrygian>. Melody Sequencers and Random Notes follow it; other modules use the key and scale above.' },
    ],
  },
  chords: {
    title: 'Chord Sequencer', cat: 'sequencer', out: 'notes',
    blurb: 'Write a chord progression with chord names, or with numbers in a key (plug in a Key). Each chord is voiced for you, so plug it straight into an Instrument.',
    inputs: [{ id: 'key', type: 'key', label: 'key', required: false }],
    params: [
      { key: 'steps', label: 'chords', kind: 'select', def: 4, options: [1, 2, 3, 4, 5, 6, 7, 8], num: true, fold: true },
      { key: 'mode', label: 'play', kind: 'select', def: 'turns', options: [['steps', 'all chords in a cycle'], ['turns', 'one chord per cycle <>']], fold: true },
      { key: 'register', label: 'mode', kind: 'select', def: '', options: [['', 'default'], ['above:c3', 'low'], ['above:c4', 'middle'], ['above:c5', 'high']], fold: true },
      { key: 'voice', label: 'mode (typed)', kind: 'text', def: '', fold: true, tip: 'how chords are placed around a note: above:c3, below:c5, duck:c4 or root:g2 (root also puts one note, G2 here, low down; the rest of the chord stays where it is). Replaces the register when set.' },
      { key: 'anchor', label: 'anchor', kind: 'text', def: '', fold: true, tip: 'the note chords are placed around, such as c5; leave empty for the default' },
      { key: 'offset', label: 'offset', kind: 'knob', min: -3, max: 3, step: 1, def: 0, fold: true, tip: 'use the next chord shape up (positive) or down (negative) in the voicing list' },
      { key: 'dict', label: 'dict', kind: 'select', def: '', options: [['', 'default (ireal)'], ['ireal-ext', 'ireal extended'], ['lefthand', 'left hand (seventh chords)'], ['legacy', 'legacy']], fold: true, tip: 'which list of chord shapes is used' },
    ],
    data: { cells: true, chords: true },
  },
  arp: {
    title: 'Arpeggiate', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: ['notes'], label: 'notes', required: true }],
    blurb: 'Plays the notes of a chord one after another instead of together. Plug in a chord: a Chord Sequencer, or a Note Pattern like [c3,e3,g3].',
    more: [
      ['The numbers', 'arp("0 1 2 1") picks the first, second, third, second note of the chord.'],
      ['Chord notes', 'The "chord notes" dial must match how many notes the chords have (3 for a triad, 4 for a seventh), or the top ones are left out. Straight after a Chord Sequencer in "one per cycle" mode, with chords that are not sus, 6 or 9, each chord\'s own notes are used and up, down, and up and down follow it, so the dial is not needed.'],
      ['A single note', 'It is played again at every step, so only the rhythm changes.'],
    ],
    params: [
      { key: 'style', label: 'arp', kind: 'select', def: '0 1 2 1', options: [['0 1 2', 'up'], ['2 1 0', 'down'], ['0 1 2 1', 'up and down'], ['0 2 1 2', 'weave'], ['0 [1 2]', 'up, quick end'], ['custom', 'custom…']] },
      { key: 'size', label: 'chord notes', kind: 'knob', min: 2, max: 6, step: 1, def: 3, hard: true, tip: 'how many notes each chord has: 3 for a triad, 4 for a seventh chord. Up, down and up and down use all of them; with too few, the top notes are never played' },
      { key: 'custom', label: 'custom', kind: 'text', def: '0 1 2 3', showWhen: { key: 'style', is: 'custom' } },
      { key: 'tones', label: 'chord notes from', kind: 'select', def: 'own', options: [['own', 'the chord only'], ['voicing', 'the full voicing']], fold: true, tip: 'the chord only: a Chord Sequencer right before this module gives just the chord\'s own notes, and up, down and up and down follow each chord (3 notes for a triad, 4 for a seventh). Chords the chord-only list lacks (sus, 6, 9) keep the full voicing. The full voicing: Strudel\'s default list, which has 4 or 5 notes with octave doublings (a C chord is E3 C4 E4 G4 C5), so the numbers pick positions in that list. Imported code that was written that way keeps this setting' },
    ],
  },
  rhythm: {
    title: 'Rhythm Sequencer', cat: 'sequencer', out: 'trigger',
    blurb: 'Writes a rhythm: when things happen. It has no pitch and no sound, so plug it into a Source\'s rhythm input.',
    params: [stepsParam, melodyModeParam],
    data: { cells: true },
  },

  drums: {
    title: 'Drum Machine', cat: 'source', out: 'sound',
    blurb: 'A grid with one row per drum sound. Click steps to place hits; each row becomes s("bd").struct("x ~ x ~"), stacked together.',
    params: [
      stepsParam, paceModeParam,
      { key: 'bank', label: 'bank', kind: 'select', def: '', options: BANKS, call: 'bank', str: true, fold: true },
      { key: 'gain', label: 'gain', kind: 'knob', min: 0, max: 1.5, step: 0.01, def: 1, call: 'gain', wire: true, tip: 'volume of the whole machine' },
      { key: 'pan', label: 'pan', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.5, call: 'pan', wire: true, tip: 'where the whole machine sits: left (0) to right (1)' },

    ],
    data: { tracks: true },
  },

  // ---------- sound makers ----------
  synth: {
    title: 'Instrument', cat: 'source', out: 'sound', data: { envelope: true },
    blurb: 'Plays notes with an instrument: a synth wave, a recorded piano, or one of 125 General MIDI instruments (guitar, strings, flute...). Whatever you pick is just the sound name in s("..."). Then shape it with the envelope and filter.',
    inputs: [{ id: 'in', type: 'notes', label: 'notes', required: true }, { id: 'rhythm', type: 'trigger', label: 'rhythm', required: false }],
    params: [
      { key: 'wave', label: 'sound', kind: 'instrument', def: 'sawtooth', call: 's', str: true, always: true },
      { key: 'env', label: 'envelope', kind: 'select', def: 'on', hide: true, options: [['on', 'on'], ['off', 'off']] },
      ...ADSR().map((p) => ({ ...p, fold: true })),
      { key: 'heard', label: 'envelope as heard', kind: 'view', hide: true, def: 1 },   // boards saved without it are brought up to date on loading (validate.js)
      { key: 'lpf', label: 'lpf', kind: 'knob', min: 50, max: 20000, step: 1, def: 20000, call: 'lpf', unit: 'Hz', log: true, wire: true, tip: 'low-pass filter cutoff (20000 = open)' },
      { key: 'lpq', label: 'lpq', kind: 'knob', min: 0, max: 30, step: 0.1, def: 1, call: 'lpq', wire: true, tip: 'filter resonance', fold: true },
      { key: 'detune', label: 'detune', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.18, call: 'detune', wire: true, onlyWave: 'supersaw', tip: 'spread of the stacked voices (supersaw only)', fold: true },
      { key: 'noise', label: 'noise', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0, call: 'noise', wire: true, onlySound: NOISE_WAVES, tip: 'mixes hiss into the wave: 0 is the wave alone, 1 is only hiss (sine, sawtooth, square and triangle)', fold: true },
      { key: 'density', label: 'density', kind: 'knob', min: 0.001, max: 100, step: 0.001, def: 0.02, call: 'density', log: true, wire: true, onlySound: 'crackle', tip: 'crackle only: how many clicks there are (0.02 is sparse, higher is busier)' },
      { key: 'gain', label: 'gain', kind: 'knob', min: 0, max: 1.5, step: 0.01, def: 1, call: 'gain', wire: true, tip: 'volume' },
      { key: 'pan', label: 'pan', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.5, call: 'pan', wire: true, tip: 'left (0) to right (1)' },
    ],
  },
  sample: {
    title: 'Source', cat: 'source', out: 'sound', data: { envelope: true },
    switchTo: 'samplesource',   // the same module with a switch at the top: Bank (sounds by name, this face) or GitHub file (a Sample Source)
    blurb: 'Plays a bank sound: drum or instrument samples by name. Type mini-notation like bd*2 [bd sd]; a rhythm cable is optional. Switch at the top for a GitHub WAV.',
    more: [
      ['Fit', 'Turn fit on to stretch a loop sample so it fills exactly its step (.fit()), like top:1/2.'],
    ],
    inputs: [{ id: 'in', type: 'trigger', label: 'rhythm', required: false }],
    params: [
      { key: 'env', label: 'envelope', kind: 'select', def: 'off', hide: true, options: [['off', 'off'], ['on', 'on']] },
      { key: 'name', label: 'sound', kind: 'text', def: 'bd', call: 's', str: true, always: true },
      { key: 'bank', label: 'bank', kind: 'select', def: '', options: BANKS, call: 'bank', str: true },
      { key: 'fit', label: 'fit', kind: 'select', def: 'off', options: [['off', 'off'], ['on', 'stretch to its step']], fold: true },
      { key: 'speed', label: 'speed', kind: 'knob', min: 0.25, max: 4, step: 0.05, def: 1, call: 'speed', log: true, tip: 'playback speed (changes pitch)' },
      { key: 'attack', label: 'attack', kind: 'knob', min: 0, max: 2, step: 0.001, def: 0, call: 'attack', unit: 's', log: true, tip: 'seconds to fade in (0 = none)', fold: true },
      { key: 'decay', label: 'decay', kind: 'knob', min: 0, max: 2, step: 0.01, def: 0, call: 'decay', unit: 's', tip: 'how long the sound takes to die away (0 = none: it plays at full level; any decay makes it fade to silence over that time)', fold: true },
      { key: 'sustain', label: 'sustain', kind: 'knob', min: -0.01, max: 1, step: 0.01, def: -0.01, call: 'sustain', wire: true, autoBelow0: true, tip: 'the level held after the decay. auto: full level, or silence if a decay is set', fold: true },
      { key: 'release', label: 'release', kind: 'knob', min: 0, max: 3, step: 0.01, def: 0, call: 'release', unit: 's', tip: 'seconds to fade out after the step ends (0 = none: the whole file plays; any release also cuts it at the end of its step)', fold: true },
      { key: 'n', label: 'n', kind: 'knob', min: -1, max: 63, step: 1, def: -1, call: 'n', wire: true, autoBelow0: true, fold: true, tip: 'which variation of the sound plays, counting from 0; auto = not written, which is the first one' },
      { key: 'cut', label: 'cut', kind: 'knob', min: 0, max: 8, step: 1, def: 0, call: 'cut', fold: true, tip: 'cut group: a new note stops the one still ringing in the same group, the way a closed hi-hat stops an open one (0 = off)' },
      { key: 'lpf', label: 'lpf', kind: 'knob', min: 50, max: 20000, step: 1, def: 20000, call: 'lpf', unit: 'Hz', log: true, wire: true, tip: 'low-pass filter cutoff (20000 = open)' },
      { key: 'density', label: 'density', kind: 'knob', min: 0.001, max: 100, step: 0.001, def: 0.02, call: 'density', log: true, wire: true, onlySound: 'crackle', tip: 'crackle only: how many clicks there are (0.02 is sparse, higher is busier)' },
      { key: 'gain', label: 'gain', kind: 'knob', min: 0, max: 1.5, step: 0.01, def: 1, call: 'gain', wire: true, tip: 'volume' },
      { key: 'pan', label: 'pan', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.5, call: 'pan', wire: true, tip: 'left (0) to right (1)' },
      { key: 'begin', label: 'begin', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0, call: 'begin', tip: 'where in the sample it starts: 0 is the very start, 0.5 halfway', fold: true },
      { key: 'end', label: 'end', kind: 'knob', min: 0, max: 1, step: 0.01, def: 1, call: 'end', tip: 'where in the sample it stops: 1 is the very end', fold: true },
    ],
  },
  samplesource: {
    title: 'Source', cat: 'source', out: 'sound', data: { envelope: true }, hidden: true,   // not its own tile in the palette: it is the "GitHub file" side of the Source module
    switchTo: 'sample',
    blurb: 'Plays one WAV file from GitHub that you have allowed. Paste its address; a rhythm cable is optional. You are responsible for the licence of any recording you use.',
    more: [
      ['The address', 'github:OWNER/REPO@REF/PATH/file.wav. WAV files only, up to 5 MB and 60 seconds. A commit id as the REF never changes; a branch or tag can change later, and the module says so.'],
      ['Fit', 'Turn fit on to stretch the file so it fills exactly its step (.fit()), like top:1/2. Good for a loop.'],
      ['Permission', 'Nothing downloads until you allow it, and a file that arrives with a shared board asks again.'],
      ['Sharing the code', 'The code panel writes a samples(…) line that names the file, and calls the file by that name, so the same code plays on strudel.cc, which loads the file itself. Here the file only plays once you have allowed it in this module.'],
    ],
    inputs: [{ id: 'in', type: 'trigger', label: 'rhythm', required: false }],
    params: [
      { key: 'env', label: 'envelope', kind: 'select', def: 'off', hide: true, options: [['off', 'off'], ['on', 'on']] },
      { key: 'src', label: 'GitHub file', kind: 'text', def: '', tip: 'github:OWNER/REPO@REF/PATH/file.wav' },
      { key: 'fit', label: 'fit', kind: 'select', def: 'off', options: [['off', 'off'], ['on', 'stretch to its step']], fold: true },
      { key: 'speed', label: 'speed', kind: 'knob', min: 0.25, max: 4, step: 0.05, def: 1, call: 'speed', log: true, tip: 'playback speed (changes pitch)' },
      { key: 'attack', label: 'attack', kind: 'knob', min: 0, max: 2, step: 0.001, def: 0, call: 'attack', unit: 's', log: true, tip: 'seconds to fade in (0 = none)', fold: true },
      { key: 'decay', label: 'decay', kind: 'knob', min: 0, max: 2, step: 0.01, def: 0, call: 'decay', unit: 's', tip: 'how long the sound takes to die away (0 = none: it plays at full level; any decay makes it fade to silence over that time)', fold: true },
      { key: 'sustain', label: 'sustain', kind: 'knob', min: -0.01, max: 1, step: 0.01, def: -0.01, call: 'sustain', wire: true, autoBelow0: true, tip: 'the level held after the decay. auto: full level, or silence if a decay is set', fold: true },
      { key: 'release', label: 'release', kind: 'knob', min: 0, max: 3, step: 0.01, def: 0, call: 'release', unit: 's', tip: 'seconds to fade out after the step ends (0 = none: the whole file plays; any release also cuts it at the end of its step)', fold: true },
      { key: 'cut', label: 'cut', kind: 'knob', min: 0, max: 8, step: 1, def: 0, call: 'cut', fold: true, tip: 'cut group: a new note stops the one still ringing in the same group, the way a closed hi-hat stops an open one (0 = off)' },
      { key: 'lpf', label: 'lpf', kind: 'knob', min: 50, max: 20000, step: 1, def: 20000, call: 'lpf', unit: 'Hz', log: true, wire: true, tip: 'low-pass filter cutoff (20000 = open)' },
      { key: 'gain', label: 'gain', kind: 'knob', min: 0, max: 1.5, step: 0.01, def: 1, call: 'gain', wire: true, tip: 'volume' },
      { key: 'pan', label: 'pan', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.5, call: 'pan', wire: true, tip: 'left (0) to right (1)' },
      { key: 'begin', label: 'begin', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0, call: 'begin', tip: 'where in the file it starts, as a fraction of the file: 0 is the very start, 0.5 halfway', fold: true },
      { key: 'end', label: 'end', kind: 'knob', min: 0, max: 1, step: 0.01, def: 1, call: 'end', tip: 'where in the file it stops, as a fraction of the file: 1 is the very end', fold: true },
    ],
  },

  // ---------- transformers (keep the type of what comes in) ----------
  fast: {
    title: 'Fast', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true, multi: true }],
    blurb: 'Speeds a pattern up: fast(2) plays it twice per cycle. Several patterns of the same kind can plug into it: they play together, all sped up the same.',
    params: [{ key: 'n', label: 'fast', thirds: true, kind: 'knob', min: 0.25, max: 16, step: 0.25, def: 2, call: 'fast', always: true, wire: true }],
  },
  slow: {
    title: 'Slow', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true, multi: true }],
    blurb: 'Slows a pattern down: slow(2) stretches it over two cycles. Several patterns of the same kind can plug into it: they play together, all slowed the same.',
    params: [{ key: 'n', label: 'slow', thirds: true, kind: 'knob', min: 0.25, max: 8, step: 0.25, def: 2, call: 'slow', always: true, wire: true }],
  },
  notefilter: {
    title: 'Note filter', cat: 'transform', out: 'through', data: { notefilter: true },
    inputs: [{ id: 'in', type: ['notes'], label: 'notes', required: true }],
    blurb: 'Lets only the notes you pick through, or everything except them. Plug it straight after a Melody Sequencer or a Note Pattern with plain note names.',
    more: [
      ['Picking', 'Pick on the little keyboard. A picked note counts in every octave, and a chord passes when any of its notes is picked.'],
      ['Give one note its own sound', 'Plug a Melody Sequencer or Note Pattern into two Instruments, put a Note filter in front of one set to "only picked notes", and give that chain its own Harmonics, Reverb or Delay.'],
    ],
    params: [{ key: 'mode', label: 'lets through', kind: 'select', def: 'only', options: [['only', 'only picked notes'], ['except', 'all but picked notes']] }],
  },
  rev: {
    title: 'Reverse', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Plays each cycle backwards.',
    params: [],
  },
  transpose: {
    title: 'Transpose', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: ['notes'], label: 'notes', required: true }],
    blurb: 'Moves every note up or down by a number of semitones.',
    params: [{ key: 'n', label: 'transpose', kind: 'knob', min: -24, max: 24, step: 1, def: 12, call: 'transpose', always: true, wire: true }],
  },
  ply: {
    title: 'Repeat', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Repeats every event: ply(2) plays each one twice in the same space.',
    params: [{ key: 'n', label: 'ply', kind: 'knob', min: 1, max: 8, step: 1, def: 2, call: 'ply', always: true, wire: true }],
  },
  late: {
    title: 'Late', cat: 'transform', out: 'through', data: { latepic: true },
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Nudges a pattern later in time, as a fraction of a cycle: late(0.02) lays everything back a hair, like a drummer who sits behind the beat. A negative number pushes it earlier. At 120 BPM with 4 beats per cycle a cycle lasts 2 seconds, so 0.01 is 20 milliseconds.',
    params: [{ key: 'n', label: 'late', kind: 'knob', min: -0.5, max: 0.5, step: 0.001, def: 0.02, call: 'late', always: true, wire: true, unit: 'cyc', tip: 'a fraction of a cycle; negative is earlier' }],
  },
  clip: {
    title: 'Note length', cat: 'transform', out: 'through', data: { clippic: true },
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Sets how long each note or hit lasts compared with its step: clip(1) is exactly the step, below 1 is short and detached (staccato), above 1 the notes ring on into the next step (legato). A sample is cut off when the time is up. legato(x) is another name for clip(x), and either is read from code.',
    params: [{ key: 'n', label: 'clip', unit: 'step', kind: 'knob', min: 0, max: 4, step: 0.05, def: 0.5, call: 'clip', always: true, wire: true, tip: 'multiplies the length of each note; 1 = the whole step' }],
  },
  code: {
    title: 'Strudel Code (transform)', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Strudel method calls that have no module of their own, applied to whatever is plugged in: .mask("1 0 1 1").seg(8). Uses only Patchboard-approved Strudel calls, with plain numbers, text and x => x.call() functions.',
    more: [
      ['From pasted code', 'Code the importer could not turn into modules lands here, kept as written, so the board still plays what the code plays.'],
    ],
    params: [{ key: 'code', label: 'calls', kind: 'code', wrap: true, def: '.mask("1 0 1 1")', tip: 'method calls starting with a dot, one after another' }],
  },
  swing: {
    title: 'Swing', cat: 'transform', out: 'through', data: { swingpic: true },
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Gives the pattern a swing or shuffle feel: swingBy(1/3, 4) cuts each cycle into 4 slices and delays the second half of every slice. The swing knob is how far, as a fraction of that half: 0 does nothing, about 0.33 is a classic triplet swing. Choose the slices so a half-slice is the note length you want to swing (4 slices swings eighth notes in a 4-beat cycle).',
    params: [
      { key: 'amount', label: 'swingBy', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.33, always: true, tip: '0 = straight, about 0.33 = swing' },
      { key: 'slices', label: 'slices', kind: 'knob', min: 1, max: 16, step: 1, def: 4, always: true, tip: 'slices per cycle; each is split in two halves' },
    ],
    call: 'swingBy',
  },
  degrade: {
    title: 'Degrade', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Randomly drops some events: degradeBy(0.25) loses about a quarter of them, differently each cycle.',
    params: [{ key: 'n', label: 'degradeBy', kind: 'knob', min: 0, max: 1, step: 0.05, def: 0.25, call: 'degradeBy', always: true, wire: true }],
  },
  shuffle: {
    title: 'Shuffle', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Cuts the pattern into slices and plays them in a new order every cycle. Shuffle plays every slice once; scramble picks slices at random, so some repeat and some are missing. Freeze picks one variation and repeats it.',
    params: [
      { key: 'mode', label: 'mode', kind: 'select', def: 'shuffle', options: [['shuffle', 'shuffle: once'], ['scramble', 'scramble: repeats']] },
      { key: 'n', label: 'slices', kind: 'knob', min: 2, max: 16, step: 1, def: 4, always: true, tip: 'how many slices the cycle is cut into' },
      freezeCycleParam,
    ],
  },
  sometimes: {
    title: 'Sometimes', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Changes some events at random and leaves the rest alone: sometimesBy(0.3, ...) changes about 3 in 10. Pick what happens to the chosen ones. Freeze picks one variation and repeats it.',
    params: [
      { key: 'p', label: 'sometimesBy', kind: 'knob', min: 0, max: 1, step: 0.05, def: 0.3, always: true, tip: 'how likely each event is to be changed' },
      { key: 'fn', label: 'change', kind: 'select', def: 'ply2', options: Object.entries(SOMETIMES_FNS).map(([v, f]) => [v, f.label]) },
      freezeCycleParam,
    ],
  },
  euclid: {
    title: 'Euclid', cat: 'transform', out: 'through', preview: 'euclid',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Spreads some hits as evenly as possible over some steps: euclid(3,8) is a classic rhythm. Rotate moves where the pattern starts, so the same rhythm lands in a different place (euclidRot). Held makes each hit last until the next one (euclidLegato), for long notes instead of short ones.',
    params: [
      { key: 'pulses', label: 'pulses', maxOf: (p) => Number(p.steps), kind: 'knob', min: 1, max: 16, step: 1, def: 3, always: true },
      { key: 'steps', label: 'steps', kind: 'knob', min: 1, max: 16, step: 1, def: 8, always: true },
      { key: 'rot', label: 'rotation', maxOf: (p) => Number(p.steps) - 1, kind: 'knob', min: 0, max: 15, step: 1, def: 0, fold: true, tip: 'start this many steps later in the rhythm' },
      { key: 'legato', label: 'euclidLegato', kind: 'select', def: 'off', options: [['off', 'a short hit'], ['on', 'until the next hit']], fold: true },
    ],
    call: 'euclid',
  },
  every: {
    title: 'Every N', cat: 'transform', out: 'through', preview: 'every',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Every Nth cycle, does something different to the pattern. Choose whether the changed cycle is the first of each group (every) or the last (lastOf): the last is the usual place for a fill.',
    params: [
      { key: 'n', label: 'every', name: (p) => (p.when === 'last' ? 'lastOf' : 'every'), kind: 'knob', min: 2, max: 16, step: 1, def: 4, always: true },
      { key: 'when', label: 'on the', kind: 'select', def: 'first', options: [['first', 'first cycle'], ['last', 'last cycle']] },
      { key: 'fn', label: 'then', kind: 'select', def: 'rev', options: Object.entries(EVERY_FNS).map(([k, v]) => [k, v.label]) },
    ],
    call: 'every',
  },
  mask: {
    title: 'Mask', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Lets the pattern through only where the mask says 1 and silences it where it says 0: mask("1 0 1 1") plays three of four steps, mask("<0 0 1 1>/16") brings it in after 32 cycles. Written as mini-notation, so < > and / work.',
    params: [{ key: 'pat', label: 'mask', kind: 'text', def: '1 0', always: true, tip: '1 plays, 0 is silent: "1 0 1 1", "<0 1>", "<0 0 1 1>/16". Left blank, everything plays' }],
  },
  chop: {
    title: 'Chop', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: ['notes', 'sound'], label: 'in', required: true }],   // not a rhythm: Chop and Jux change what a sound does, a bare rhythm has no sound to change, and the Source after it would lose every hit (0018 F1)
    blurb: 'Cuts every sound into pieces, for breaks and loops: chop(8) plays each sample as 8 short slices in a row; striate(8) interleaves the slices instead. For recorded samples.',
    params: [
      { key: 'n', label: 'chop', name: (p) => p.mode, kind: 'knob', min: 1, max: 64, step: 1, def: 8, always: true },
      { key: 'mode', label: 'how', kind: 'select', def: 'chop', options: [['chop', 'chop: in order'], ['striate', 'striate: weave']] },
    ],
  },
  slice: {
    title: 'Slice', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Cuts a recorded sound into parts and plays them in the order you write. Plug a Source into it.',
    more: [
      ['The order', 'slice(4, "0 2 1 3") plays the 1st, 3rd, 2nd and 4th quarter of the file, counting from 0. It is mini-notation, so ~ (rest), <a b>, [a b] and *2 work.'],
      ['Parts', 'Drag the dividers to make unequal parts. The order decides which part is heard at each moment; a rhythm plugged into the Source only switches moments on or off.'],
      ['Splice', 'Splice always uses equal parts of the whole file, and speeds or slows each so it fills its step, which keeps a break in time.'],
      ['Start and end', 'Slice keeps a start and end set on the Source when every sound feeding it shares them; otherwise it cuts each whole file. With one Source feeding it, the picture shows where the parts lie.'],
    ],
    params: [
      { key: 'n', label: 'slice', name: (p) => p.mode, kind: 'knob', min: 2, max: 32, step: 1, def: 4, always: true, tip: 'how many parts the sound is cut into' },
      { key: 'order', label: 'order', kind: 'text', def: '0 1 2 3', always: true, tip: 'which part plays at each step, counting from 0: "0 2 1 3", "0*2 ~ 3", "<0 1> 2"' },
      { key: 'cuts', label: 'cuts', kind: 'text', def: '', hide: true },   // where the dividers sit when they were dragged (parts - 1 positions in the file, 0 to 1, rising, as text); empty means equal parts
      { key: 'mode', label: 'how', kind: 'select', def: 'slice', options: [['slice', 'slice: as is'], ['splice', 'splice: fit step']] },
    ],
  },
  loopat: {
    title: 'Loop at', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Fits a recorded loop (a break) to a number of cycles: loopAt(2) plays the whole sample over two cycles, changing its speed to fit. For samples.',
    params: [{ key: 'n', label: 'loopAt', kind: 'knob', min: 0.25, max: 16, step: 0.25, def: 2, always: true }],
  },
  when: {
    title: 'When', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Does something different to the pattern in the cycles where a 1 comes up: when("<0 0 0 1>", rev) reverses every fourth cycle. Like Every N, but you choose the cycles yourself, with < > and ! in the mask.',
    params: [
      { key: 'pat', label: 'when', kind: 'text', def: '<0 0 0 1>', always: true, tip: '1 means "do it now": "<0 0 0 1>", "<0!7 1>", "<0!24 1!4 0!20>"' },
      { key: 'fn', label: 'then', kind: 'select', def: 'rev', options: layerOptions },
    ],
  },
  superimpose: {
    title: 'Superimpose', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Plays the pattern and, on top of it, a changed copy: superimpose(x => x.transpose(12)) adds the same notes an octave higher.',
    params: [{ key: 'fn', label: 'copy', kind: 'select', def: 'up12', options: layerOptions }],
  },
  off: {
    title: 'Off', aka: 'offset copy', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Plays the pattern and a copy of it shifted in time and changed: off(1/8, x => x.transpose(7)) adds an echo an eighth of a cycle later, a fifth higher.',
    params: [
      { key: 't', label: 'time', kind: 'knob', min: -1, max: 1, step: 0.0625, def: 0.125, always: true, unit: 'cyc', tip: 'a fraction of a cycle: 0.125 is an eighth; negative is earlier' },
      { key: 'fn', label: 'copy', kind: 'select', def: 'up7', options: layerOptions },
    ],
  },
  jux: {
    title: 'Jux', aka: 'stereo copy', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: ['notes', 'sound'], label: 'in', required: true }],   // not a rhythm: Chop and Jux change what a sound does, a bare rhythm has no sound to change, and the Source after it would lose every hit (0018 F1)
    blurb: 'Stereo trick: the pattern plays on the left and a changed copy plays on the right, jux(rev) puts it forwards on one side and backwards on the other. Width below 1 keeps the sides closer together. It sets the pan, so it replaces a Pan module on the same part.',
    params: [
      { key: 'width', label: 'juxBy', kind: 'knob', min: 0, max: 1, step: 0.05, def: 1, always: true },
      { key: 'fn', label: 'right side', kind: 'select', def: 'rev', options: layerOptions },
    ],
  },
  echo: {
    title: 'Echo', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Repeats every event a few times, each repeat quieter: echo(3, 1/8, 0.5) plays it three times in all (as written, then two repeats), an eighth of a cycle apart, each at half the volume of the one before. It works on the pattern, so it also echoes the notes, not just the sound. It sets the volume, so it replaces a gain on the same part.',
    params: [
      { key: 'times', label: 'times', kind: 'knob', min: 1, max: 8, step: 1, def: 3, always: true, tip: 'how many times each event plays, counting the first (1 = no echo)' },
      { key: 'time', label: 'time', kind: 'knob', min: 0.0625, max: 1, step: 0.0625, def: 0.125, always: true, unit: 'cyc', tip: 'a fraction of a cycle between repeats' },
      { key: 'fb', label: 'feedback', kind: 'knob', min: 0, max: 1, step: 0.05, def: 0.5, always: true, tip: 'each repeat is this much of the volume of the one before' },
    ],
  },
  iter: {
    title: 'Iter', aka: 'rotate each cycle', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Starts the pattern one step further along each cycle, so a melody slowly rotates: iter(4) comes back to the start after four cycles. Back reverses the direction.',
    params: [
      { key: 'n', label: 'iter', kind: 'knob', min: 2, max: 16, step: 1, def: 4, always: true },
      { key: 'mode', label: 'direction', kind: 'select', def: 'iter', options: [['iter', 'forward'], ['iterBack', 'back']] },
    ],
  },
  palindrome: {
    title: 'Palindrome', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Plays the pattern forwards, then backwards, and so on: one cycle forwards, the next one reversed. Over two cycles it makes a melody go there and back.',
    params: [],
  },
  segment: {
    title: 'Segment', aka: 'resample steps', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Looks at the pattern a fixed number of times per cycle and plays what it finds there: segment(8) looks eight evenly spaced places in each cycle (a pattern with gaps there gives fewer than eight, a chord gives its notes at each). It is how a smooth, changing value (a wave or a random number) becomes steps. It samples the pattern: a pattern that is already busier than that loses events, and a very large number is refused.',
    params: [{ hard: true, key: 'n', label: 'per cycle', kind: 'knob', min: 1, max: 64, step: 1, def: 8, always: true }],
  },
  linger: {
    title: 'Linger', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Keeps only the first part of each cycle and repeats it to fill the cycle: linger(0.25) loops the first quarter four times, a stutter.',
    params: [{ hard: true, key: 't', label: 'part kept', kind: 'knob', min: 0.0625, max: 1, step: 0.0625, def: 0.25, always: true, tip: 'a fraction of the cycle: 0.25 is the first quarter' }],
  },
  hurry: {
    title: 'Hurry', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Speeds the pattern up and plays the samples faster too, so they rise in pitch with it: hurry(2) is twice as fast and an octave higher. Below 1 it slows everything down. It multiplies the sample speed (hurry(2) on a sample already at speed 3 plays it at 6), so it stays as written on a line that also sets speed.',
    params: [{ hard: true, key: 'n', label: 'rate', kind: 'knob', min: 0.25, max: 8, step: 0.25, def: 2, always: true }],
  },
  chunk: {
    title: 'Chunk', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Splits each cycle into parts and changes one part per cycle, moving along: chunk(4, …) changes the first quarter in cycle one, the second in cycle two, and so on. Back runs the other way.',
    params: [
      { hard: true, key: 'n', label: 'parts', kind: 'knob', min: 2, max: 8, step: 1, def: 4, always: true },
      { key: 'fn', label: 'change', kind: 'select', def: 'up12', options: layerOptions },
      { key: 'mode', label: 'direction', kind: 'select', def: 'chunk', options: [['chunk', 'forward'], ['chunkBack', 'back']] },
    ],
  },
  inside: {
    title: 'Inside', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Changes the pattern as if it were stretched over several cycles, then squeezes it back: inside(2, rev) reverses each half-cycle on its own instead of the whole cycle. Outside is the opposite, working over several cycles at once.',
    params: [
      { hard: true, key: 'n', label: 'by', kind: 'knob', min: 2, max: 8, step: 1, def: 2, always: true },
      { key: 'fn', label: 'change', kind: 'select', def: 'rev', options: layerOptions },
      { key: 'mode', label: 'works', kind: 'select', def: 'inside', options: [['inside', 'inside each cycle'], ['outside', 'across several cycles']] },
    ],
  },
  press: {
    title: 'Press', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'in', required: true }],
    blurb: 'Moves each event later within its own slot, so it is played late and short: press at 0.5 starts every event halfway through its step. At 0 nothing moves. A way to put a groove on a straight pattern.',
    params: [{ hard: true, key: 'by', label: 'how late', unit: 'step', kind: 'knob', min: 0, max: 0.9, step: 0.05, def: 0.5, always: true, tip: 'the fraction of its step that each event waits' }],
  },
  addnotes: {
    title: 'Add notes', aka: 'transpose by a pattern', cat: 'transform', out: 'through',
    inputs: [{ id: 'in', type: ['notes'], label: 'notes', required: true }],
    blurb: 'Adds semitones to the notes, following a pattern: add(note("<0 3 7>")) moves every note up by 0, then 3, then 7 semitones, one value per cycle. A way to move a riff through a chord progression. Notes come out as numbers, which sound the same.',
    params: [{ key: 'pat', label: 'add', kind: 'text', def: '<0 3 7>', always: true, tip: 'numbers in mini-notation: "0 7", "<0 3 7>", "-12"' }],
  },

  // ---------- combiners ----------
  stack: {
    title: 'Stack', cat: 'combine', out: 'through',
    inputs: 'multi', blurb: 'Plays several patterns at the same time: stack(a, b).',
    params: [{ key: 'n', label: 'inputs', kind: 'select', def: 2, options: [2, 3, 4, 5, 6], num: true }],
  },
  mixer: {
    title: 'Mixer', cat: 'combine', out: 'through', data: { mixer: true },
    inputs: 'multi', blurb: 'Plays several parts at the same time, like Stack, with a fader, pan, mute and solo for each. Volume scales the part after its effects (postgain), so it keeps its own balance. The moving bars show when each input plays and how hard (drawn from the played notes, before the fader), not a measured level.',
    params: [{ key: 'n', label: 'inputs', kind: 'select', def: 3, options: [2, 3, 4, 5, 6], num: true }],
  },
  cat: {
    title: 'Sequence', cat: 'combine', out: 'through',
    inputs: 'multi', blurb: 'Plays patterns one after another, one cycle each: cat(a, b).',
    params: [{ key: 'n', label: 'inputs', kind: 'select', def: 2, options: [2, 3, 4, 5, 6], num: true }],
  },

  arrange: {
    title: 'Arrange', cat: 'combine', out: 'through', data: { arrange: true },
    inputs: 'multi', orderInput: true, blurb: 'Lays out a song: each input plays for its own number of cycles, one after another, then it starts over: arrange([4, a], [8, b]). Plug a Number Pattern into "order" to say which section plays when and for how long, like 1@4 2@8 1@4 (section 1 for 4 cycles, section 2 for 8, section 1 again for 4).',
    params: [{ key: 'n', label: 'sections', kind: 'select', def: 3, options: [2, 3, 4, 5, 6], num: true, fold: true }],
  },

  // ---------- effects ----------
  filter: {
    title: 'Filter', cat: 'effect', out: 'sound', preview: 'filter', data: { envelope: { a: 'fa', d: 'fd', s: 'fs', amt: 'env' } },
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Removes highs (lpf), lows (hpf) or everything but a band (bpf).',
    params: [
      { key: 'type', label: 'type', kind: 'select', def: 'lpf', options: [['lpf', 'low-pass'], ['hpf', 'high-pass'], ['bpf', 'band-pass']], icons: 'filter' },
      { key: 'cutoff', label: 'cutoff', kind: 'knob', min: 50, max: 20000, step: 1, def: 800, unit: 'Hz', log: true, always: true, wire: true, name: (p) => p.type },
      { key: 'q', label: 'resonance', kind: 'knob', min: 0, max: 30, step: 0.1, def: 1, wire: true, name: (p) => String(p.type).replace('f', 'q') },
      { key: 'ftype', label: 'ftype', kind: 'select', def: '12db', options: [['12db', '12 dB (gentle)'], ['24db', '24 dB (steeper)'], ['ladder', 'ladder (aggressive)']], fold: true },
      { key: 'env', label: 'lpenv', name: (p) => String(p.type).slice(0, 2) + 'env', kind: 'knob', min: 0, max: 8, step: 0.1, def: 0, wire: true, tip: 'filter envelope: how far each note opens the filter (0 = off)', fold: true },
      { key: 'fa', label: 'lpa', name: (p) => String(p.type).slice(0, 2) + 'a', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.01, unit: 's', tip: 'envelope attack', fold: true },
      { key: 'fd', label: 'lpd', name: (p) => String(p.type).slice(0, 2) + 'd', kind: 'knob', min: 0.01, max: 1, step: 0.01, def: 0.15, unit: 's', tip: 'envelope decay', fold: true },
      { key: 'fs', label: 'lps', name: (p) => String(p.type).slice(0, 2) + 's', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.2, tip: 'envelope sustain level', fold: true },
    ],
  },
  delay: {
    title: 'Delay', cat: 'effect', out: 'sound', data: { delaypic: true },
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Echoes: delay is how loud, delaytime how far apart, delayfeedback how much of each echo comes back again. Shared by everything on the same orbit.',
    params: [
      { key: 'mix', label: 'delay', kind: 'knob', min: 0, max: 2, step: 0.01, def: 0.4, call: 'delay', always: true, wire: true },
      { key: 'time', label: 'delaytime', kind: 'knob', min: -0.01, max: 1, step: 0.01, def: 0.25, call: 'delaytime', unit: 's', wire: true, always: true, autoBelow0: true, fresh: [0.05, 0.5], tip: 'the gap between echoes. auto: nothing is written and Strudel uses 3/16 of a cycle' },
      { key: 'heard', label: 'delay time as heard', kind: 'view', hide: true, def: 1 },
      { key: 'feedback', label: 'delayfeedback', kind: 'knob', min: 0, max: 0.95, step: 0.01, def: 0.5, call: 'delayfeedback', wire: true },
    ],
  },
  harmonics: {
    title: 'Harmonics', cat: 'effect', out: 'sound', data: { harmonics: true },
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Builds a sound from its harmonics: each bar is how loud one harmonic is. Put it after an Instrument.',
    more: [
      ['The bars', '1 is the note itself, 2 the octave above, 3 the octave and a fifth, 4 two octaves, and so on. Raise bar 3 and the fifth above the octave rings out; pull a bar to zero and it disappears.'],
      ['Build or filter', 'Build wave makes the wave from the bars alone, so you hear what you draw and the Instrument\'s own wave is replaced. Filter wave multiplies that wave\'s own harmonics by the bars, which only works on sawtooth, square and triangle. Both write .partials([...]).'],
      ['Only some notes', 'Pick notes on the little keyboard and draw their bars. The others keep the shape of the Instrument\'s wave if it is a sine, sawtooth, square or triangle (redrawn from bars, so close but not exact). A recorded or other sound, such as piano, cannot be kept: those notes play as a plain tone. Picking notes works when the Instrument is plugged straight into a Melody Sequencer or a Note Pattern.'],
    ],
    params: [{ key: 'base', label: 'wave', kind: 'select', def: 'user', options: [['user', 'build wave'], ['keep', 'filter wave']], tip: 'made from the bars: the Instrument\'s wave is replaced by one built from these bars. filter: the bars multiply the harmonics the Instrument\'s wave already has (sawtooth, square or triangle only).' }],
  },
  reverb: {
    title: 'Reverb', cat: 'effect', out: 'sound', data: { reverbpic: true },
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Adds a room around the sound: room is how much, roomsize how big. Shared by everything on the same orbit.',
    params: [
      { key: 'room', label: 'room', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.5, call: 'room', always: true, wire: true },
      { key: 'size', label: 'roomsize', kind: 'knob', min: 0, max: 10, step: 0.1, def: 2, call: 'roomsize', wire: true },
      { key: 'lp', label: 'roomlp', kind: 'knob', min: -100, max: 20000, step: 100, def: -100, unit: 'Hz', call: 'roomlp', autoBelow0: true, tip: 'low-pass on the reverb: lower makes a darker tail; auto = not written' },
      { key: 'dim', label: 'roomdim', kind: 'knob', min: -100, max: 20000, step: 100, def: -100, unit: 'Hz', call: 'roomdim', autoBelow0: true, tip: 'how fast the high end of the tail dies away: lower dims it sooner; auto = not written' },
    ],
  },
  distortion: {
    title: 'Distortion', cat: 'effect', out: 'sound', data: { distortionpic: true },
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Crunch: distort overdrives the sound, crush lowers its bit depth. Shape bends the wave the same way as distort but more gently: its top setting is about the same as distort 3.7, while distort keeps going up to a hard clip.',
    params: [
      { key: 'amount', label: 'distort', kind: 'knob', min: 0, max: 10, step: 0.1, def: 2, call: 'distort', always: true, wire: true },
      { key: 'level', label: 'distortvol', kind: 'knob', min: 0, max: 1.5, step: 0.01, def: 1, call: 'distortvol', tip: 'volume after the distortion (the second number in distort("2:0.5"))' },
      { key: 'crush', label: 'crush', kind: 'knob', min: 1, max: 16, step: 1, def: 16, call: 'crush', tip: 'bit depth (16 = clean)' },
      { key: 'shape', label: 'shape', kind: 'knob', min: 0, max: 0.95, step: 0.01, def: 0, call: 'shape', tip: 'wave-shaping distortion (it can get loud)' },
    ],
  },

  vibrato: {
    title: 'Vibrato', cat: 'effect', out: 'sound', data: { vibratopic: true },
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Wobbles the pitch up and down, like a singer or a violinist.',
    params: [
      { key: 'rate', label: 'vib', kind: 'knob', min: 0.5, max: 20, step: 0.1, def: 5, call: 'vib', unit: 'Hz', log: true, always: true, wire: true },
      { key: 'depth', label: 'vibmod', kind: 'knob', min: 0, max: 4, step: 0.05, def: 0.5, call: 'vibmod', unit: 'st', always: true, wire: true, tip: 'how far the pitch moves, in semitones' },
    ],
  },
  pulsewidth: {
    title: 'Pulse width', cat: 'effect', out: 'sound', data: { pulsepic: true },
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Shapes the Pulse wave: how wide each pulse is, and how much that width swings back and forth. A swinging width gives the swirling, nasal buzz of old home-computer chips (the SID in the Commodore 64). It only works on an Instrument set to the pulse wave.',
    params: [
      { key: 'width', label: 'pw', kind: 'knob', min: 0.05, max: 0.95, step: 0.01, def: 0.5, call: 'pw', always: true, wire: true, tip: 'how wide the pulse is: 0.5 is a square wave, small numbers sound thin and nasal (pw)' },
      { key: 'rate', label: 'pwrate', kind: 'knob', min: 0.1, max: 20, step: 0.1, def: 1, call: 'pwrate', unit: 'Hz', log: true, always: true, wire: true, tip: 'how many times a second the width swings (pwrate)' },
      { key: 'depth', label: 'pwsweep', kind: 'knob', min: 0, max: 0.45, step: 0.01, def: 0.3, call: 'pwsweep', always: true, wire: true, tip: 'how far the width swings either side of its middle: 0 holds it still (pwsweep)' },
    ],
  },
  vowel: {
    title: 'Vowel', cat: 'effect', out: 'sound',
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'A formant filter that makes the sound talk: it shapes it into a vowel like "ah" or "oo".',
    params: [{ key: 'vowel', label: 'vowel', kind: 'select', def: 'a', options: [['a', 'a (father)'], ['e', 'e (bed)'], ['i', 'i (see)'], ['o', 'o (go)'], ['u', 'u (too)'], 'ae', 'aa', 'oe', 'ue', 'y', 'uh', 'un', 'en', 'an', 'on'], call: 'vowel', str: true, always: true }],
  },
  djf: {
    title: 'DJ filter', cat: 'effect', out: 'sound',
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'One knob, like a DJ mixer: turn left of the middle for a low-pass, right of it for a high-pass. In Strudel this filter works on the whole orbit (mix bus) the sound plays on, so it also filters every other sound on the same orbit. To filter only one part, put an Orbit module in front of it.',
    params: [{ key: 'amount', label: 'djf', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.5, call: 'djf', always: true, wire: true, tip: 'below 0.5 low-pass, above 0.5 high-pass' }],
  },
  lofi: {
    title: 'Lo-fi', cat: 'effect', out: 'sound', data: { lofipic: true },
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Fake-resampling for a gritty, low-sample-rate sound (coarse): it keeps one sample in every few and holds it. Add bit-crushing with Distortion.',
    params: [
      { key: 'coarse', label: 'coarse', kind: 'knob', min: 1, max: 32, step: 1, def: 1, call: 'coarse', wire: true, tip: '1 = original, 2 = half the sample rate, ...' },
    ],
  },
  pitchenv: {
    title: 'Pitch env', aka: 'pitch envelope', cat: 'effect', out: 'sound', data: { pitchenvpic: true },
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Bends the pitch of every note and settles back: a downward bend makes kick-drum thumps and laser zaps.',
    params: [
      { key: 'amount', label: 'penv', kind: 'knob', min: -24, max: 24, step: 1, def: 12, call: 'penv', unit: 'st', always: true, wire: true, tip: 'semitones at the start of the note' },
      { key: 'attack', label: 'pattack', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.01, call: 'pattack', unit: 's', always: true },
      { key: 'decay', label: 'pdecay', kind: 'knob', min: 0.01, max: 1, step: 0.01, def: 0.2, call: 'pdecay', unit: 's', always: true },
    ],
  },
  fm: {
    title: 'FM', cat: 'effect', out: 'sound', data: { fmdiagram: true, envelope: true },
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'FM synthesis: one oscillator (the modulator) shakes the pitch of another (the note you hear) so fast that it adds new overtones, turning a plain sine into bells, electric pianos and growly basses. Index is how hard it shakes, harmonic is its pitch compared with the note, and decay and sustain say how long the brightness lasts. Use it after a synth wave, and start from a preset.',
    more: [
      ['What FM is', 'Frequency modulation: one oscillator (the modulator) wobbles the pitch of another (the carrier, the note you hear) hundreds of times a second. That is too fast to sound like vibrato. Instead it adds new overtones, so a plain sine wave can become a bell, an electric piano or a growling bass using only a few knobs. Put this module after an Instrument, ideally one set to a sine wave, because the sine is the cleanest thing to shake.'],
      ['The two knobs that matter', 'Index is how hard the modulator shakes. 0 is a pure sine; a little (1 to 3) adds warmth and edge; a lot (6 and up) is bright, harsh and metallic. Harmonic is the modulator\'s pitch compared with the note. Whole numbers (1, 2, 3, 4) keep the new overtones in tune with the note, so the sound is musical (bass, piano, organ). In-between values (3.5, 2.75) put the overtones between the notes, which is what bells, gongs and clangs sound like.'],
      ['One envelope for each operator', 'Under the picture, pick an operator (1 to 4) and draw its own brightness envelope: drag the top corner sideways for the attack, the second corner for the decay and the level it holds. Giving the modulators different shapes is what makes FM sound alive: a bright quick "tine" from operator 2 over a slowly fading body from operator 1 is an electric piano. An operator you have not shaped holds a steady level. The Algorithm button sets who shakes whom in one go.'],
      ['Decay and sustain: the brightness envelope', 'These shape how the index changes over a note, so they control how bright it is over time, not how loud. A short decay with sustain 0 starts bright and goes soft at once: a pluck, a marimba, a piano tine. A long decay and a high sustain stays bright while the note is held: brass and organ. The Instrument\'s own envelope, above this module, shapes the loudness, and the two work together.'],
      ['Four modulators, two views', 'There are four modulators. Pick one with the numbers above the picture; the knobs underneath are that one\'s. In the "bars" view each modulator in the sound is a bar above the note. In the "routes" view you can wire them any way you like: drag from one disc to another (or onto "note you hear") to add an arrow, and drag the dot on an arrow up or down for how hard it shakes. Several routes into the same disc add together.'],
      ['Feedback (the orange ring)', 'Feedback makes a modulator shake itself. Here that adds grit and noise that is not in tune with the note: a little (0.05 to 0.1) roughens a sound, more soon drowns the pitch. For a clean, buzzy tone, turn the index up instead. Tap a disc in the routes view to switch its feedback on or off. The orange arc or ring on a disc is its feedback amount.'],
      ['Presets and recipes', 'The Presets list at the top loads a ready-made sound: Electric piano, Bell, Bass, Brass, Marimba or Metal clang. Each one replaces all the FM settings, so use it as a starting point and then change it. Some recipes to try: a bass is index 3 to 4, harmonic 1, a short decay. A bell is harmonic 3.5 with a long decay and sustain 0. An electric piano is a soft 1:1 sound plus a second modulator at harmonic 14, a quick bright "tine". A glassy pad is low indexes with slow envelopes.'],
      ['Tips', 'Start with one modulator and get that right before adding more. If a sound is harsh or out of tune, lower the index or round the harmonic to a whole number. FM sounds change a lot with pitch, so listen at the pitch you will use. Give an FM part its own orbit if it has reverb or delay, so the effect stays on that part. Everything here is written as the .fm(), .fmh(), .fmdecay() and .fmsustain() methods (and fm2, fmh2 and so on) in the code panel, where you can see exactly what each knob does.'],
    ],
    params: [
      { key: 'index', label: 'fm', kind: 'knob', min: 0, max: 16, step: 0.1, def: 1.5, log: true, call: 'fm', always: true, wire: true, tip: 'how strong the modulation is (brightness). 0.5 to 3 sounds musical; above 6 turns harsh and metallic. The dial is finest near zero.' },
      { key: 'harm', label: 'fmh', kind: 'knob', min: 0.25, max: 16, step: 0.25, def: 1, call: 'fmh', always: true, wire: true, tip: 'modulator pitch relative to the note (whole numbers sound musical)' },
      { key: 'decay', label: 'fmdecay', kind: 'knob', min: 0.01, max: 2, step: 0.01, def: 0.4, call: 'fmdecay', always: true, unit: 's', tip: 'how fast the brightness dies away', fold: true },
      { key: 'sustain', label: 'fmsustain', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.4, call: 'fmsustain', always: true, tip: 'how much of the modulation is held while the note lasts (1 = all of it)', fold: true },
      { key: 'index2', label: 'fm2', kind: 'knob', min: 0, max: 16, step: 0.1, def: 0, log: true, call: 'fm2', wire: true, tip: 'a second modulator on top of the first (0 = off): three-operator FM', fold: true },
      { key: 'fb1', label: 'fm11', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0, call: 'fm11', wire: true, tip: 'the first modulator feeds back into itself (0 = off); adds grit and noise that is not in tune with the note', fold: true },
      { key: 'fb2', label: 'fm22', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0, call: 'fm22', wire: true, tip: 'the second modulator feeds back into itself (0 = off); adds grit and noise that is not in tune with the note; needs index and index 2 above 0 to be heard', fold: true },
      { key: 'harm2', label: 'fmh2', kind: 'knob', min: 0.25, max: 16, step: 0.25, def: 1, call: 'fmh2', wire: true, tip: 'the second modulator\'s pitch relative to the note', fold: true },
      { key: 'index3', label: 'fm3', kind: 'knob', min: 0, max: 16, step: 0.1, def: 0, log: true, call: 'fm3', tip: 'a third modulator that shakes the second (0 = off)', fold: true },
      { key: 'harm3', label: 'fmh3', kind: 'knob', min: 0.25, max: 16, step: 0.25, def: 1, call: 'fmh3', tip: 'the third modulator\'s pitch relative to the note', fold: true },
      { key: 'index4', label: 'fm4', kind: 'knob', min: 0, max: 16, step: 0.1, def: 0, log: true, call: 'fm4', tip: 'a fourth modulator that shakes the third (0 = off)', fold: true },
      { key: 'harm4', label: 'fmh4', kind: 'knob', min: 0.25, max: 16, step: 0.25, def: 1, call: 'fmh4', tip: 'the fourth modulator\'s pitch relative to the note', fold: true },
      { key: 'fb3', label: 'fm33', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0, call: 'fm33', tip: 'the third modulator feeds back into itself (0 = off); adds grit and noise that is not in tune with the note', fold: true },
      { key: 'fb4', label: 'fm44', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0, call: 'fm44', tip: 'the fourth modulator feeds back into itself (0 = off); adds grit and noise that is not in tune with the note', fold: true },
      // the other routes of the 4x4 matrix: modulator i into j (0 = the note). Edited in the routing view, so they have no knob.
      // the brightness envelope of each operator (operator 1's attack here; its decay and sustain are the two dials above). Operators 2 to 4 have no envelope until one of
      // their three values is changed (the modulator then holds a steady level, like before). Edited by drawing the shape, so the dials are hidden.
      { key: 'attack', label: 'fmattack', kind: 'knob', hide: true, min: 0, max: 2, step: 0.001, def: 0, call: 'fmattack', tip: 'seconds for the modulation to reach full strength' },
      ...[2, 3, 4].flatMap((k) => [
        { key: 'attack' + k, label: `attack ${k}`, kind: 'knob', hide: true, min: 0, max: 2, step: 0.001, def: 0, call: 'fmattack' + k },
        { key: 'decay' + k, label: `decay ${k}`, kind: 'knob', hide: true, min: 0.01, max: 2, step: 0.01, def: 0.2, call: 'fmdecay' + k },
        { key: 'sustain' + k, label: `sustain ${k}`, kind: 'knob', hide: true, min: 0, max: 1, step: 0.01, def: 1, call: 'fmsustain' + k },
      ]),
      { key: 'envop', label: 'envelope of', kind: 'view', hide: true, def: 1 },
      ...[1, 2, 3, 4].map((k) => ({ key: OWAVE[k - 1], label: `wave ${k}`, kind: 'select', hide: true, def: 'sine', options: FM_WAVE_NAMES.map((w) => [w, w]), str: true, call: 'fmwave' + (k === 1 ? '' : k), tip: `the wave operator ${k} plays (sine is the cleanest; the others add overtones of their own)` })),
      ...ROUTES.map(([i, j]) => ({ key: 'r' + i + j, label: 'fm' + i + ' into ' + (j ? 'op ' + j : 'note'), kind: 'knob', hide: true, min: 0, max: 16, step: 0.1, def: 0, call: 'fm' + i + j })),
    ],
  },
  pan: {
    title: 'Pan', cat: 'effect', out: 'sound',
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Places the sound in the stereo field: 0 is hard left, 0.5 the middle, 1 hard right. Plug a Wave into it for an auto-pan.',
    params: [{ key: 'pan', label: 'pan', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.5, call: 'pan', always: true, wire: true }],
  },
  fx: {
    title: 'Effects', cat: 'effect', out: 'sound', data: { fxrack: true },
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'A rack of effects in one module: reverb, delay, distortion, phaser and tremolo. Tap a tile to switch it on or off, drag across it to set its amount or speed. Only the tiles that are on appear in the code.',
    params: FX_TILES.flatMap((t) => [
      { key: t.key, label: t.label, kind: 'knob', hide: true, min: t.min, max: t.max, step: t.step, def: t.def, call: t.call, always: true, ...(t.log ? { log: true } : {}), tip: t.tip },
      { key: t.key + '_on', label: t.label + ' on', kind: 'toggle', hide: true, def: false },
    ]),
  },
  color: {
    title: 'Color', cat: 'effect', out: 'sound',
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Paints this part in the Piano Roll, Punchcard, Scope and other views after it. It never changes the sound: .color("#e879c9").',
    params: [{ key: 'color', label: 'color', kind: 'color', def: '#e879c9' }],
  },
  orbit: {
    title: 'Orbit', cat: 'effect', out: 'sound',
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Picks the mix bus (orbit) a sound plays on. Reverb and delay are shared by everything on the same orbit, so give a part its own orbit to keep its reverb and delay separate: .orbit(2).',
    params: [{ key: 'n', label: 'orbit', kind: 'select', def: 2, options: [1, 2, 3, 4, 5, 6, 7, 8], num: true }],
  },
  tremolo: {
    title: 'Tremolo', cat: 'effect', out: 'sound', data: { tremolopic: true },
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Amplitude modulation: the volume wobbles up and down. Set the speed in Hz, or lock it to the tempo.',
    params: [
      { key: 'sync', label: 'speed in', kind: 'select', def: 'hz', options: [['hz', 'Hz'], ['sync', 'wobbles per cycle']] },
      { key: 'rate', label: 'tremolo', name: (p) => (p.sync === 'sync' ? 'tremolosync' : 'tremolo'), kind: 'knob', min: 0.25, max: 32, step: 0.25, def: 4, log: true, always: true, wire: true, tip: 'how fast the volume wobbles' },
      { key: 'depth', label: 'tremolodepth', kind: 'knob', min: 0, max: 1, step: 0.01, def: 1, call: 'tremolodepth', wire: true, tip: 'how deep the dips go (1 = down to silence)' },
      { key: 'shape', label: 'tremoloshape', kind: 'select', def: '', options: ['', 'sine', 'triangle', 'square', 'sawtooth'], call: 'tremoloshape', str: true, icons: 'shape' },
    ],
  },
  phaser: {
    title: 'Phaser', cat: 'effect', out: 'sound', data: { phaserpic: true },
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'A swirling, sweeping sound made by moving notches through the frequencies.',
    params: [
      { key: 'rate', label: 'phaser', kind: 'knob', min: 0.05, max: 12, step: 0.05, def: 1, log: true, always: true, wire: true, tip: 'sweeps per second' },
      { key: 'depth', label: 'phaserdepth', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.75, call: 'phaserdepth', wire: true },
      { key: 'center', label: 'phasercenter', kind: 'knob', min: 100, max: 4000, step: 10, def: 1000, call: 'phasercenter', unit: 'Hz', log: true, tip: 'middle frequency of the sweep' },
      { key: 'sweep', label: 'phasersweep', unit: 'cents', kind: 'knob', min: 0, max: 4000, step: 10, def: 2000, call: 'phasersweep', tip: 'how far the sweep travels' },
    ],
  },
  compressor: {
    title: 'Compressor', cat: 'effect', out: 'sound', data: { compressorpic: true },
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'Evens out the volume: anything louder than the threshold is turned down by the ratio. Written as compressor("threshold:ratio:knee:attack:release").',
    params: [
      { key: 'threshold', label: 'threshold', kind: 'knob', min: -60, max: 0, step: 1, def: -20, unit: 'dB', always: true },
      { key: 'ratio', label: 'ratio', unit: ':1', kind: 'knob', min: 1, max: 20, step: 0.5, def: 4, always: true },
      { key: 'knee', label: 'knee', unit: 'dB', kind: 'knob', min: 0, max: 40, step: 1, def: 10, always: true, fold: true },
      { key: 'attack', label: 'attack', kind: 'knob', min: 0.001, max: 0.2, step: 0.001, def: 0.003, log: true, unit: 's', always: true, fold: true },
      { key: 'release', label: 'release', kind: 'knob', min: 0.01, max: 1, step: 0.01, def: 0.1, unit: 's', always: true, fold: true },
    ],
  },
  acid: {
    title: 'Acid', cat: 'effect', out: 'sound',
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true }],
    blurb: 'A 303-style squelch: a low filter that opens on every note and snaps shut again. Written as a small acidenv() helper at the top of the code, then .acidenv(amount). Plug a Slider into amount to play it live.',
    params: [{ key: 'amount', label: 'acidenv', kind: 'knob', min: 0, max: 1, step: 0.001, def: 0.5, call: 'acidenv', always: true, wire: true, tip: 'how far the filter opens on each note' }],
  },
  duck: {
    title: 'Duck', cat: 'effect', out: 'sound',
    inputs: [
      { id: 'kick', type: ['sound'], label: 'trigger sound', required: true, multi: true },
      { id: 'lead', type: ['sound'], label: 'ducked', required: true, multi: true },
    ],
    blurb: 'Sidechain: every hit of a trigger sound (usually the kick, but any sound works) dips the ducked sounds and lets them swell back. Plug one or several sounds into trigger and into ducked. The ducked sounds share one orbit (mix bus), which the triggers duck. Everything comes out together, so plug the output into Output.',
    params: [
      { key: 'orbit', label: 'orbit', kind: 'select', def: 3, options: [2, 3, 4, 5, 6, 7, 8], num: true },
      { key: 'depth', label: 'duckdepth', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.8, call: 'duckdepth', always: true, wire: true, tip: 'how far the ducked sound dips (1 = silent)' },
      { key: 'attack', label: 'duckattack', kind: 'knob', min: 0.01, max: 1, step: 0.01, def: 0.16, call: 'duckattack', unit: 's', always: true, wire: true, tip: 'how long it takes to swell back after each kick' },
    ],
  },

  // ---------- views (they draw what is playing; they do not change the sound or the code) ----------
  pianoroll: {
    title: 'Piano Roll', cat: 'view', out: 'through', canvas: 'roll',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'watch', required: true }],
    blurb: 'Shows the played events from this branch (notes or drum hits), scrolling past a playhead. View only: it passes the sound through untouched and adds nothing to the code.',
    params: [],
  },
  punchcard: {
    title: 'Punchcard', cat: 'view', out: 'through', canvas: 'punchcard',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'watch', required: true }],
    blurb: 'A grid of the played events from this branch: one row per pitch or sound, time left to right, two cycles at a time. View only: it passes the sound through untouched and adds nothing to the code.',
    params: [],
  },
  spiral: {
    title: 'Spiral', cat: 'view', out: 'through', canvas: 'spiral',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'watch', required: true }],
    blurb: 'The played events from this branch winding outwards, one turn per cycle, with a sweeping playhead. View only: it passes the sound through untouched and adds nothing to the code.',
    params: [],
  },
  pitchwheel: {
    title: 'Pitch Wheel', cat: 'view', out: 'through', canvas: 'pitchwheel',
    inputs: [{ id: 'in', type: PATTERN_TYPES, label: 'watch', required: true }],
    blurb: 'The twelve pitch classes on a circle: the pitched notes this branch is playing light up and join into a shape. Drums show nothing. View only: it passes the sound through untouched and adds nothing to the code.',
    params: [],
  },
  scope: {
    title: 'Scope', cat: 'view', out: 'through', canvas: 'scope',
    inputs: [{ id: 'in', type: ['sound'], label: 'watch', required: true }],
    blurb: 'An oscilloscope for this one sound. It writes .analyze() with its own number, which sends a copy of the sound to be drawn. A Scope further along the same path takes the sound over, so this one goes quiet.',
    params: [{ key: 'style', label: 'show', kind: 'select', def: 'wave', options: [['wave', 'waveform'], ['spectrum', 'spectrum']], ui: true }],
  },

  // ---------- number sources ----------
  slider: {
    title: 'Slider', cat: 'number', out: 'number',
    blurb: 'A number you can move while it plays: slider(value, min, max).',
    params: [
      { key: 'value', label: 'slider', kind: 'knob', step: 1, def: 800, always: true, dyn: true, call: 'slider', tip: 'drag left and right while it plays' },
      { key: 'min', label: 'min', kind: 'num', def: 200 },
      { key: 'max', label: 'max', kind: 'num', def: 4000 },
      { key: 'step', label: 'step', kind: 'num', def: 0, hide: true },   // 0 = pick a step from the range; set when the slider is plugged into a knob so it moves in that knob's steps
    ],
  },
  macro: {
    title: 'Macro', cat: 'number', out: 'number',
    blurb: 'One control for many knobs. Plug it into several knobs: in "sweep" mode it moves each knob across its own whole range (so one move opens a filter and brightens an FM sound together); in "multiply" mode it scales whatever each knob is set to (so one move changes the volume of several parts and keeps their balance).',
    params: [
      { key: 'value', label: 'amount', kind: 'knob', min: 0, max: 1, step: 0.01, def: 0.5, always: true, tip: 'drag left and right while it plays' },
      { key: 'mode', label: 'mode', kind: 'select', def: 'sweep', options: [['sweep', 'sweep range'], ['multiply', 'scale setting']] },
    ],
  },
  wave: {
    title: 'Wave', cat: 'number', out: 'number', preview: 'wave',
    blurb: 'A number that moves by itself: sine.range(200, 2000).slow(4) sweeps up and down.',
    params: [
      { key: 'shape', label: 'shape', kind: 'select', def: 'sine', options: ['sine', 'saw', 'tri', 'square', 'rand', 'perlin'], icons: 'shape' },
      { key: 'min', label: 'min', kind: 'num', def: 200 },
      { key: 'max', label: 'max', kind: 'num', def: 2000 },
      { key: 'slow', label: 'slow', kind: 'knob', min: 0.25, max: 16, step: 0.25, def: 4, unit: 'cyc', tip: 'cycles for one sweep' },
    ],
  },
  random: {
    title: 'Random', cat: 'number', out: 'number',
    blurb: 'A random number for any dial. It picks a new number every step by default; switch it to a new number every cycle, or to glide smoothly from one random value to the next. Plugged into a dial it takes that dial\'s range, and it can never go outside it.',
    params: [
      { key: 'rate', label: 'changes', kind: 'select', def: 'step', options: [['step', 'every step'], ['cycle', 'every cycle'], ['glide', 'glide smoothly']] },
      { key: 'steps', label: 'steps', kind: 'knob', min: 1, max: 16, step: 1, def: 4, onlyIf: { key: 'rate', is: 'step' }, tip: 'how many random numbers per cycle (every step)' },
      { key: 'slow', label: 'glide', kind: 'knob', min: 0.25, max: 16, step: 0.25, def: 2, unit: 'cyc', onlyIf: { key: 'rate', is: 'glide' }, tip: 'cycles for the value to wander (glide smoothly)' },
      { key: 'min', label: 'low', kind: 'num', def: 200 },
      { key: 'max', label: 'high', kind: 'num', def: 2000 },
      { key: 'whole', label: 'numbers', kind: 'select', def: 'any', options: [['any', 'any number'], ['whole', 'whole numbers only']] },
      { ...freezeParam, onlyIf: { key: 'rate', not: 'glide' } },
    ],
  },
  numpat: {
    title: 'Number Pattern', cat: 'number', out: 'number',
    blurb: 'A pattern of numbers in mini-notation, like <200 800> (one per cycle).',
    params: [{ key: 'text', label: 'numbers', kind: 'text', def: '<400 1200>' }],
  },

  // ---------- output ----------
  output: {
    title: 'Output', cat: 'output', out: null,
    inputs: [{ id: 'in', type: ['sound'], label: 'sound', required: true, multi: true }],
    blurb: 'The speakers. Every sound wired in becomes its own $: line, all playing together. The master knobs add one effect to everything at once: all(x => x.phaser(...)).',
    params: [
      { key: 'bpm', label: 'bpm', kind: 'knob', min: 40, max: 220, step: 0.1, def: 120, unit: 'bpm', always: true },
      { key: 'mvol', label: 'postgain', kind: 'knob', min: 0, max: 1.5, step: 0.01, def: 1, master: true, wire: true, tip: 'master volume: scales every part together and keeps their balance (1 = unchanged). Plug a slider in to ride the volume while it plays.' },
      { key: 'beats', label: 'beats / cycle', kind: 'select', def: 4, options: [2, 3, 4, 5, 6, 8], num: true, fold: true },
      { key: 'mphaser', label: 'phaser', kind: 'knob', min: 0, max: 8, step: 0.1, def: 0, master: true, tip: 'master phaser on everything (0 = off)', fold: true },
      { key: 'mtrem', label: 'tremolo', kind: 'knob', min: 0, max: 20, step: 0.25, def: 0, master: true, tip: 'master tremolo on everything (0 = off)', fold: true },
    ],
    single: true,
  },
};

export const CATEGORIES = [
  ['sequencer', 'Write'], ['source', 'Sounds'], ['transform', 'Transform'], ['combine', 'Combine'],
  ['effect', 'Effects'], ['view', 'Views'], ['number', 'Numbers'], ['output', 'Output'],
];

// the Write section of the module list, in small groups: what each one is for
export const PALETTE_GROUPS = {
  sequencer: [
    ['Melody', ['melody', 'notetext', 'take', 'randnotes']],
    ['Rhythm', ['rhythm', 'hitpattern', 'randrhythm']],
    ['Harmony', ['chords', 'key']],
  ],
  transform: [
    ['Time and feel', ['fast', 'slow', 'late', 'swing', 'shuffle', 'hurry', 'linger', 'iter', 'palindrome', 'rev']],
    ['Density and rhythm', ['ply', 'euclid', 'mask', 'degrade', 'press', 'segment', 'chop', 'slice', 'loopat']],
    ['Notes', ['transpose', 'notefilter', 'clip', 'addnotes', 'arp']],
    ['Layers', ['superimpose', 'off', 'jux', 'echo', 'inside', 'chunk']],
    ['Conditions', ['every', 'sometimes', 'when']],
    ['Code', ['code']],
  ],
  effect: [
    ['Tone', ['filter', 'djf', 'lofi', 'distortion', 'compressor', 'harmonics', 'pulsewidth', 'vowel', 'acid']],
    ['Space and level', ['reverb', 'delay', 'pan', 'orbit', 'duck']],
    ['Movement', ['vibrato', 'tremolo', 'phaser', 'pitchenv', 'fm']],
    ['Other', ['fx', 'color']],
  ],
};

// harmonics: how loud each of the first 16 harmonics is (0 to 1). 1 is the note itself, 2 the octave above, 3 the octave and a fifth ...
export const HARM_COUNT = 16;
const harmRow = (f) => Array.from({ length: HARM_COUNT }, (_, i) => Math.round(Math.min(1, Math.max(0, f(i + 1))) * 100) / 100);
export const HARM_PRESETS = {
  saw: { label: 'Saw', bars: harmRow((n) => 1 / n), tip: 'every harmonic, each quieter: bright and buzzy' },
  square: { label: 'Square', bars: harmRow((n) => (n % 2 ? 1 / n : 0)), tip: 'odd harmonics only: hollow and woody' },
  triangle: { label: 'Triangle', bars: harmRow((n) => (n % 2 ? 1 / (n * n) : 0)), tip: 'odd harmonics, falling fast: soft and flute-like' },
  hollow: { label: 'Hollow', bars: harmRow((n) => (n % 2 ? (n < 9 ? 0.8 : 0.3) : 0)), tip: 'odd harmonics held up: clarinet-like' },
  soft: { label: 'Soft', bars: harmRow((n) => [1, 0.3, 0.1][n - 1] || 0), tip: 'the note and two faint overtones' },
  bell: { label: 'Bell', bars: harmRow((n) => [1, 0, 0, 0.6, 0, 0.3, 0, 0.45, 0, 0.2, 0, 0.15][n - 1] || 0), tip: 'gaps and spikes: glassy and bell-like' },
  sine: { label: 'Sine', bars: harmRow((n) => (n === 1 ? 1 : 0)), tip: 'only the note itself' },
};
// Strudel fills in the envelope stages that are not written, and fills them differently for a synth wave, for a recorded sound, and when only
// some are written (superdough getADSRValues). An Instrument's four dials always hold what is heard: see heardEnv, used when a node is made or loaded.
export const ENV_KEYS = ['attack', 'decay', 'sustain', 'release'];
const SYNTH_WAVE = /^(sine|sin|square|sqr|triangle|tri|sawtooth|saw|supersaw|pulse|white|pink|brown|crackle|bytebeat|user|one)$/;
export const soundEnv = (wave) => ((String(wave).match(/[a-z_][a-z0-9_]*/gi) || []).every((w) => SYNTH_WAVE.test(w))
  ? { attack: 0.001, decay: 0.05, sustain: 0.6, release: 0.01 } : { attack: 0.001, decay: 0.001, sustain: 1, release: 0.01 });
export function heardEnv(set, wave) {
  const { attack: a, decay: d, sustain: s, release: r } = set;
  if (a === undefined && d === undefined && s === undefined && r === undefined) return soundEnv(wave);
  return { attack: a ?? 0.001, decay: d ?? 0.001, sustain: s ?? (d === undefined ? 1 : 0.001), release: r ?? 0.01 };
}
// The fewest stages that have to be written for Strudel to play these four: often none, or just the ones pasted code had.
const ENV_SETS = Array.from({ length: 16 }, (_, m) => ENV_KEYS.filter((_k, i) => m & (1 << i))).sort((a, b) => a.length - b.length);
export function envToWrite(p) {
  return ENV_SETS.find((keys) => { const h = heardEnv(Object.fromEntries(keys.map((k) => [k, p[k]])), p.wave); return ENV_KEYS.every((k) => h[k] === p[k]); }) || ENV_KEYS;
}

export function defaultParams(type) {
  const def = MODULES[type];
  const p = {};
  for (const s of def.params) p[s.key] = s.def;
  if (def.data?.tracks) p.tracks = defaultTracks(p.steps);
  if (def.data?.harmonics) { p.partials = HARM_PRESETS.saw.bars.slice(); p.accent = HARM_PRESETS.saw.bars.slice(); p.accentNotes = Array(12).fill(false); p.scope = 'all'; }
  if (def.data?.notefilter) p.pcs = Array(12).fill(false);
  if (def.data?.take) { p.events = []; p.bpm = 120; p.beats = 4; p.versions = []; }
  if (def.data?.arrange) p.lens = [4, 4, 4, 4, 4, 4];
  if (def.data?.mixer) p.strips = Array.from({ length: 6 }, () => ({ vol: 1, pan: 0.5, mute: false, solo: false }));
  if (def.data?.cells) {
    p.cells = makeCells(type, p.steps);
    if (type === 'melody') p.cells = p.cells.map((c, i) => (i % 2 === 0 ? { ...c, n: ['c', 'e', 'g', 'e'][(i / 2) % 4] + '3', d: [0, 2, 4, 2][(i / 2) % 4] } : c));
    if (type === 'rhythm') p.cells = p.cells.map((c, i) => ({ ...c, on: i % 2 === 0 }));
    if (type === 'chords') { const prog = [['C', 0], ['G', 4], ['Am', 5], ['F', 3]]; p.cells = p.cells.map((c, i) => ({ ...c, sym: prog[i % 4][0], d: { i: prog[i % 4][1], ext: '' } })); }
  }
  return p;
}

export function makeCells(type, n) {
  return Array.from({ length: n }, () => (type === 'chords' ? { sym: null, d: null, len: 1 } : type === 'melody' ? { n: null, d: null, len: 1, vel: 1 } : { on: false, len: 1 }));
}

// Making a pattern longer repeats what is already there (8 steps become 16 by playing the same 8 twice), so it can be varied from a working loop.
const copyOf = (c) => JSON.parse(JSON.stringify(c));
export function resizeCells(type, cells, n) {
  const out = cells.slice(0, n);
  const have = out.length;
  while (out.length < n) out.push(have ? copyOf(cells[out.length % have]) : makeCells(type, 1)[0]);
  return out;
}

// The Arrange order, written as numbers: "1@4 2@8 1" = section 1 for 4 cycles, section 2 for 8 cycles, section 1 for its own length.
// 1!2 repeats a token. Returns the plan and what could not be read.
export function parseArrangeOrder(text, n, lens = []) {
  const items = [], problems = [];
  for (const [ti, tok] of String(text || '').trim().split(/\s+/).filter(Boolean).entries()) {
    const m = /^(\d+)(?:@(\d+))?(?:!(\d+))?(?:@(\d+))?$/.exec(tok);   // 1@4, 1!2, 1@4!2 or 1!2@4
    if (!m) { problems.push(`"${tok}" is not understood: write a section number, then @ and the cycles (1@4)`); continue; }
    const sec = Number(m[1]), reps = m[3] ? Number(m[3]) : 1, lenTok = m[2] ?? m[4];
    if (sec < 1 || sec > n) { problems.push(`"${tok}": there is no section ${sec} (this Arrange has ${n})`); continue; }
    const len = lenTok ? Math.max(1, Number(lenTok)) : Math.max(1, Math.round(Number(lens[sec - 1]) || 4));
    for (let k = 0; k < Math.min(reps, 64); k++) items.push({ sec, len, tok: ti });
  }
  return { items, problems };
}

// The same order text with token number `tok` given a new length: "1@4 2@8" with token 1 -> 5 is "1@4 2@5" (a !repeat is kept)
export function withOrderLen(text, tok, len) {
  const toks = String(text || '').trim().split(/\s+/).filter(Boolean);
  const m = /^(\d+)(?:@(\d+))?(?:!(\d+))?(?:@(\d+))?$/.exec(toks[tok] || '');
  if (!m) return String(text || '');
  toks[tok] = `${m[1]}@${Math.max(1, Math.round(len))}${m[3] ? '!' + m[3] : ''}`;
  return toks.join(' ');
}

// Port list for one node: [{id, dir:'in'|'out', type|accept, label, required, multi, param?}]
// a dial that only means something for one sound (spec.onlySound): the sound picked in an Instrument, or typed in a Source
export const soundHas = (node, sound) => new RegExp('(^|[^a-z_])' + sound + '($|[^a-z_])').test(String(node.params.wave ?? node.params.name ?? ''));

// what a dial is called: the word Strudel writes for it (D110). A few follow a setting: the filter's cutoff is lpf, hpf or bpf
export const paramName = (spec, params) => (spec.name ? spec.name(params) : spec.label || spec.key);

// The plain-English name a click on a dial's name swaps to (D111). Keyed by the word on the dial; "module.dial" wins where the same word means something else.
const PLAIN = {
  gain: 'volume', pan: 'stereo', lpf: 'low-pass', hpf: 'high-pass', bpf: 'band-pass', lpq: 'resonance', hpq: 'resonance', bpq: 'resonance',
  lpenv: 'sweep', lpa: 'attack', lpd: 'decay', lps: 'sustain', hpa: 'attack', hpd: 'decay', hps: 'sustain', bpa: 'attack', bpd: 'decay', bps: 'sustain',
  n: 'variation', noise: 'hiss', cut: 'choke group', begin: 'start at', end: 'end at', irand: 'range',
  fast: 'times faster', slow: 'times slower', transpose: 'semitones', ply: 'repeats', late: 'delay by', clip: 'note length',
  swingBy: 'swing', degradeBy: 'drop', sometimesBy: 'chance', loopAt: 'cycles', juxBy: 'width', pressBy: 'how late',
  delay: 'echo level', delaytime: 'echo time', delayfeedback: 'feedback', hpenv: 'sweep', bpenv: 'sweep', lastOf: 'last of', 'randrhythm.density': 'hit chance',
  room: 'reverb', roomsize: 'room size', roomlp: 'tail tone', roomdim: 'tail damping',
  distort: 'drive', distortvol: 'out volume', crush: 'bit crush', shape: 'soft clip',
  vib: 'speed', vibmod: 'depth', pw: 'width', pwrate: 'sweep speed', pwsweep: 'sweep depth', djf: 'DJ filter', coarse: 'grit',
  penv: 'bend', pattack: 'attack', pdecay: 'decay',
  fm: 'amount', fmh: 'ratio', fmdecay: 'decay', fmsustain: 'sustain', fm2: 'amount 2', fmh2: 'ratio 2', fm3: 'amount 3', fmh3: 'ratio 3', fm4: 'amount 4', fmh4: 'ratio 4',
  fm11: 'feedback', fm22: 'feedback 2', fm33: 'feedback 3', fm44: 'feedback 4',
  tremolodepth: 'depth', phaser: 'speed', phaserdepth: 'depth', phasercenter: 'center', phasersweep: 'sweep',
  segment: 'notes per cycle', acidenv: 'amount', duckdepth: 'depth', duckattack: 'recover', bpm: 'tempo', postgain: 'volume',
  'tremolo.rate': 'speed', 'wave.slow': 'cycles',
};
export const plainName = (type, spec, params) => { const word = paramName(spec, params); const plain = PLAIN[`${type}.${spec.key}`] || PLAIN[word]; return plain && plain !== word ? plain : null; };

export function portsOf(node) {
  const def = MODULES[node.type];
  const ports = [];
  if (def.inputs === 'multi') {
    for (let i = 1; i <= node.params.n; i++) ports.push({ id: 'in' + i, dir: 'in', accept: 'same', label: 'in ' + i, required: false });
    if (def.orderInput) ports.push({ id: 'order', dir: 'in', accept: ['number'], label: 'order', required: false, order: true });   // a Number Pattern: which section plays when
  } else if (def.inputs) {
    for (const p of def.inputs) ports.push({ id: p.id, dir: 'in', accept: Array.isArray(p.type) ? p.type : [p.type], label: p.label, required: !!p.required, multi: !!p.multi });
  }
  for (const s of def.params) {
    if (s.wire) ports.push({ id: 'p:' + s.key, dir: 'in', accept: ['number'], label: paramName(s, node.params), param: s.key });
  }
  if (def.out) ports.push({ id: 'out', dir: 'out', label: 'out' });
  return ports;
}

// A melody step holds zero or more pitches (a chord): note names in n, scale degrees in d (used when a key is set).
// a flat name (eb2, bb3) is the same pitch as its sharp (d#2, a#3); the grid only has sharp rows, so a flat note is read as its sharp or it would get no square at all
const FLAT_TO_SHARP = { db: 'c#', eb: 'd#', gb: 'f#', ab: 'g#', bb: 'a#' };
const sharpName = (v) => (typeof v === 'string' ? v.replace(/^([a-g]b)(-?\d+)$/i, (_, f, o) => (FLAT_TO_SHARP[f.toLowerCase()] || f) + o) : v);
export const cellNotes = (c, deg = false) => { const v = deg ? c.d : c.n; return (Array.isArray(v) ? v : v === null || v === undefined ? [] : [v]).map(sharpName); };
export const noteRank = (name) => {
  const m = /^([a-g]#?)(-?\d+)$/.exec(sharpName(name));
  return m ? Number(m[2]) * 12 + NOTE_NAMES.indexOf(m[1]) : 0;
};

export const MAX_TRACKS = 8;
export function defaultTracks(steps) {
  const hits = { bd: [0, 4], sd: [2, 6], hh: [0, 2, 4, 6] };
  return Object.entries(hits).map(([name, at]) => ({ name, mute: false, cells: Array.from({ length: steps }, (_, i) => ({ on: at.includes(i * (8 / steps)) })) }));
}
// A drum row from text: 'x' hit, '~' rest, 'x*2' repeat, '[x x]' brackets.
export const drumRow = (name, pattern) => ({
  name, mute: false,
  cells: pattern.match(/\[[^\]]*\]|\S+/g).map((tok) => {
    if (tok.startsWith('[')) { const subs = tok.slice(1, -1).trim().split(/\s+/).map((t) => ({ on: t === 'x' })); return { on: false, x: 'sub' + subs.length, sub: subs }; }
    const m = /^x\*(\d)$/.exec(tok);
    return m ? { on: true, x: 'rep' + m[1] } : { on: tok === 'x' };
  }),
});
// Ready-made drum kits for the Drum Machine: a drum bank plus a groove. Loading one replaces the bank, steps and rows (gain and pan stay).
const kit = (id, label, tip, bank, rows) => ({ id, label, tip, params: { bank, steps: rows[0][1].match(/\[[^\]]*\]|\S+/g).length, tracks: rows.map(([n, p]) => drumRow(n, p)) } });
export const DRUM_PRESETS = [
  kit('rock', 'Rock beat', 'Kick on 1 and 3, snare on 2 and 4, steady hats (LinnDrum)', 'LinnDrum', [['bd', 'x ~ ~ ~ x ~ ~ ~'], ['sd', '~ ~ x ~ ~ ~ x ~'], ['hh', 'x x x x x x x x']]),
  kit('house', 'House (four on the floor)', 'Kick on every beat, clap on 2 and 4, open hats between (TR-909)', 'RolandTR909', [['bd', 'x ~ x ~ x ~ x ~'], ['cp', '~ ~ x ~ ~ ~ x ~'], ['oh', '~ x ~ x ~ x ~ x'], ['hh', 'x x x x x x x x']]),
  kit('techno', 'Techno', 'Driving kick, off-beat open hat, busy closed hats (TR-909)', 'RolandTR909', [['bd', 'x ~ x ~ x ~ x ~'], ['oh', '~ x ~ x ~ x ~ x'], ['hh', 'x*2 x x*2 x x*2 x x*2 x'], ['cp', '~ ~ ~ ~ x ~ ~ ~']]),
  kit('hiphop', 'Boom bap (hip hop)', 'Swung-feel kick pattern with a snare on 2 and 4 (TR-808)', 'RolandTR808', [['bd', 'x ~ ~ x ~ ~ x ~ ~ ~ x ~ ~ ~ ~ ~'], ['sd', '~ ~ ~ ~ x ~ ~ ~ ~ ~ ~ ~ x ~ ~ ~'], ['hh', 'x x x x x x x x x x x x x x x x']]),
  kit('trap', 'Trap', 'Sparse kick, snare on 3, rolling hats (TR-808)', 'RolandTR808', [['bd', 'x ~ ~ ~ ~ ~ x ~ ~ ~ x ~ ~ ~ ~ ~'], ['sd', '~ ~ ~ ~ ~ ~ ~ ~ x ~ ~ ~ ~ ~ ~ ~'], ['hh', 'x x x x x x x x x x x [x x] x x [x x x] x']]),
  kit('disco', 'Disco', 'Four-on-the-floor kick, open hat on the off-beat, snare on 2 and 4 (LinnDrum)', 'LinnDrum', [['bd', 'x ~ x ~ x ~ x ~'], ['sd', '~ ~ x ~ ~ ~ x ~'], ['oh', '~ x ~ x ~ x ~ x'], ['hh', 'x x x x x x x x']]),
  kit('breakbeat', 'Breakbeat', 'Syncopated kicks with a ghosted snare (TR-707)', 'RolandTR707', [['bd', 'x ~ ~ ~ ~ ~ x ~ ~ x x ~ ~ ~ ~ ~'], ['sd', '~ ~ ~ ~ x ~ ~ ~ ~ x ~ ~ x ~ ~ ~'], ['hh', 'x ~ x ~ x ~ x ~ x ~ x ~ x ~ x ~']]),
  kit('dnb', 'Drum and bass', 'Fast two-step: kick, then snare on 2 and 4 (TR-909)', 'RolandTR909', [['bd', 'x ~ ~ ~ ~ ~ ~ ~ ~ ~ x ~ ~ ~ ~ ~'], ['sd', '~ ~ ~ ~ x ~ ~ ~ ~ ~ ~ ~ x ~ ~ ~'], ['hh', 'x ~ x ~ x ~ x ~ x ~ x ~ x ~ x ~']]),
  kit('reggae', 'Reggae one drop', 'Nothing on beat 1; kick and snare land together on 3 (TR-707)', 'RolandTR707', [['bd', '~ ~ ~ ~ x ~ ~ ~'], ['sd', '~ ~ ~ ~ x ~ ~ ~'], ['hh', 'x x x x x x x x']]),
  kit('simple', 'Simple (kick and snare)', 'Just a kick on 1 and 3 and a snare on 2 and 4: the place to start', '', [['bd', 'x ~ ~ ~ x ~ ~ ~'], ['sd', '~ ~ x ~ ~ ~ x ~']]),
  kit('halftime', 'Half-time', 'Kick on 1, snare on 3 only, so everything feels half as fast (TR-808)', 'RolandTR808', [['bd', 'x ~ ~ ~ ~ ~ ~ ~ ~ ~ x ~ ~ ~ ~ ~'], ['sd', '~ ~ ~ ~ ~ ~ ~ ~ x ~ ~ ~ ~ ~ ~ ~'], ['hh', 'x ~ x ~ x ~ x ~ x ~ x ~ x ~ x ~']]),
  kit('funk', 'Funk', 'Syncopated kick, snare with ghost hits, busy hats (LinnDrum)', 'LinnDrum', [['bd', 'x ~ ~ ~ ~ ~ x ~ ~ x x ~ ~ ~ ~ ~'], ['sd', '~ ~ ~ ~ x ~ ~ x ~ ~ ~ ~ x ~ ~ ~'], ['hh', 'x x x x x x x x x x x x x x x x'], ['oh', '~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ x ~ ~ ~ ~']]),
  kit('dembow', 'Dembow (reggaeton)', 'Steady kick on every beat with the 3+3+2 snare pattern (TR-909)', 'RolandTR909', [['bd', 'x ~ ~ ~ x ~ ~ ~ x ~ ~ ~ x ~ ~ ~'], ['sd', '~ ~ ~ x ~ ~ x ~ ~ ~ ~ x ~ ~ x ~'], ['hh', 'x ~ x ~ x ~ x ~ x ~ x ~ x ~ x ~']]),
  kit('clave', 'Son clave groove', 'The 3-2 son clave on a rim sound over a steady kick and cowbell (TR-808)', 'RolandTR808', [['rim', 'x ~ ~ x ~ ~ x ~ ~ ~ x ~ x ~ ~ ~'], ['bd', 'x ~ ~ ~ x ~ ~ ~ x ~ ~ ~ x ~ ~ ~'], ['cb', '~ ~ x ~ ~ ~ x ~ ~ ~ x ~ ~ ~ x ~']]),
  kit('lofi', 'Lo-fi', 'A lazy, loose beat: late snare, wandering hats (TR-707)', 'RolandTR707', [['bd', 'x ~ ~ ~ ~ ~ x ~ ~ ~ x ~ ~ ~ ~ ~'], ['sd', '~ ~ ~ ~ x ~ ~ ~ ~ ~ ~ ~ x ~ ~ x'], ['hh', 'x ~ x ~ x ~ x x x ~ x ~ x ~ x ~']]),
  kit('chopped', 'Chopped break', 'A broken-up break with a snare that lands off the beat (TR-909)', 'RolandTR909', [['bd', 'x ~ x ~ ~ ~ ~ ~ ~ ~ x x ~ ~ ~ ~'], ['sd', '~ ~ ~ ~ x ~ ~ x ~ x ~ ~ x ~ ~ x'], ['hh', 'x ~ x ~ x ~ x ~ x ~ x ~ x ~ x ~']]),
  kit('blank', 'Blank (keep the rows)', 'Clears every step so you can draw your own, keeping a kick, snare and hat row', '', [['bd', '~ ~ ~ ~ ~ ~ ~ ~'], ['sd', '~ ~ ~ ~ ~ ~ ~ ~'], ['hh', '~ ~ ~ ~ ~ ~ ~ ~']]),
  kit('electro', 'Electro', 'Booming kick, clap, crisp hats (TR-808)', 'RolandTR808', [['bd', 'x ~ ~ ~ ~ ~ x ~ x ~ ~ ~ ~ ~ ~ ~'], ['cp', '~ ~ ~ ~ x ~ ~ ~ ~ ~ ~ ~ x ~ ~ ~'], ['hh', 'x ~ x x x ~ x x x ~ x x x ~ x x']]),
];

// Ready-made tunes for the Melody Sequencer, as scale degrees (0 is the key's root, null is a rest). Loading one sets the steps and notes;
// the key and scale stay. More than 8 steps run as a longer loop at the same pace.
const tune = (id, label, tip, degrees, { len = {}, octave } = {}) => ({ id, label, tip, octave, degrees, len });
export const MELODY_TEMPLATES = [
  tune('scale-up', 'Scale up', 'Eight steps climbing the scale', [0, 1, 2, 3, 4, 5, 6, 7]),
  tune('scale-down', 'Scale down', 'Eight steps walking back down', [7, 6, 5, 4, 3, 2, 1, 0]),
  tune('arp', 'Arpeggio', 'Root, third, fifth, octave and back: the notes of a chord one at a time', [0, 2, 4, 7, 4, 2, 0, null]),
  tune('hook', 'Pop hook', 'A short, catchy phrase that repeats and resolves home', [4, 4, 5, 4, 2, 0, null, 2]),
  tune('ostinato', 'Ostinato', 'A repeating figure that rocks between the root and a neighbour', [0, null, 0, 2, null, 0, null, 4]),
  tune('bassline', 'Bass line', 'Root and fifth, low down (try a bass or sine Instrument)', [0, null, 0, null, 4, null, 3, null], { octave: 2 }),
  tune('call', 'Call and answer', 'Sixteen steps: a question that rises, then an answer that settles', [0, 2, 4, 2, 0, 2, 4, null, 4, 5, 4, 2, 1, null, 0, null]),
  tune('lullaby', 'Lullaby', 'Slow, rocking and gentle, with long notes (16 steps)', [4, null, 4, null, 2, null, 4, null, 5, null, 3, null, 2, null, 0, null], { len: { 0: 2, 4: 2, 8: 2, 12: 2 } }),
  tune('riff', 'Minor riff', 'A gritty riff that leans on the low notes (works best in a minor key)', [0, 0, null, 2, 0, null, 3, null, 0, 0, null, 4, 3, null, 2, null]),
  tune('syncopated', 'Syncopated', 'Off-beat hits that push against the pulse', [0, null, null, 2, null, 4, null, null, 3, null, 2, null, null, 0, null, null]),
];

export function resizeTracks(tracks, n) {
  return tracks.map((t) => {
    const cells = t.cells.slice(0, n).map((c) => (c && typeof c === 'object' ? c : { on: !!c })), have = cells.length;   // a cell is an object; rows added by an older version held plain booleans, which cannot be clicked
    while (cells.length < n) cells.push(have ? copyOf(cells[cells.length % have]) : { on: false });
    return { ...t, cells };
  });
}

export const scaleCode = (root, scale) => `${root}3:${scale.replace(/ /g, ':')}`;
const mod = (a, b) => ((a % b) + b) % b;
// What the melody grid shows: chromatic note names, or the degrees of a scale. Same interface either way.
// The rows the Melody Sequencer shows: `rows` notes counted down from the top of the octave window (the C an octave above `octave`), so making the module taller
// adds notes at the bottom and leaves the ones already on screen where they are. The default is one octave plus the top C (13 rows; the scale's notes plus one with a key).
// root(i) says a row is a C (or scale degree 1) and oct(i) which octave it is in, for the octave lines and bands in the grid.
export const MIN_ROWS = 5, MAX_ROWS = 61;
export function pitchModel(key, octave, nr = null) {
  if (!key) {
    const top = octave * 12 + 12, rows = nr ? Math.max(MIN_ROWS, Math.min(MAX_ROWS, top + 1, Math.round(nr))) : 13, base = top - (rows - 1);
    return {
      degree: false, rows, pitchAt: (i) => NOTE_NAMES[(base + i) % 12] + Math.floor((base + i) / 12), root: (i) => (base + i) % 12 === 0, oct: (i) => Math.floor((base + i) / 12),
      label: (i) => NOTE_NAMES[(base + i) % 12].toUpperCase(), black: (i) => NOTE_NAMES[(base + i) % 12].includes('#'),
      rank: noteRank, view: (v) => Math.min(5, Math.max(1, Math.floor(noteRank(v) / 12))),
    };
  }
  const iv = SCALES[key.scale] || SCALES.major, len = iv.length, top = (octave - 3) * len + len;
  const rows = nr ? Math.max(MIN_ROWS, Math.min(MAX_ROWS, 5 * len + 1, Math.round(nr))) : len + 1, base = top - (rows - 1);
  const rootPc = NOTE_NAMES.indexOf(key.root.toLowerCase());
  return {
    degree: true, rows, len, pitchAt: (i) => base + i, root: (i) => mod(base + i, len) === 0, oct: (i) => 3 + Math.floor((base + i) / len),
    label: (i) => { const d = base + i; return `${mod(d, len) + 1} ${NOTE_NAMES[(rootPc + iv[mod(d, len)]) % 12].toUpperCase()}`; },
    black: () => false, rank: (v) => v, view: (v) => Math.min(5, Math.max(1, 3 + Math.floor(v / len))),
  };
}

// The octave (and number of rows) that puts a note on screen: the nearest octave with the rows as they are, else with the usual rows; null when the grid cannot reach it.
export function viewFor(key, octave, nr, pitch) {
  const near = [0, 1, 2, 3, 4, 5].sort((a, b) => Math.abs(a - octave) - Math.abs(b - octave));
  for (const rows of [...new Set([nr || null, null])]) {
    for (const o of near) {
      const m = pitchModel(key, o, rows), r = m.rank(pitch);
      if (r >= m.rank(m.pitchAt(0)) && r <= m.rank(m.pitchAt(m.rows - 1))) return { octave: o, nr: rows };
    }
  }
  return null;
}

// ---- repeats and brackets ----
// A step may carry x: 'rep2'..'rep4' (the step plays that many times: x*3) or 'sub2'..'sub12' (the step is split
// into that many equal parts: [x ~ x]). Parts live in cell.sub: objects shaped like the cell itself ({n,d} or {on}). A part may carry len > 1: it is held for that many parts (d3@2 in [d3@2 a1 a2]);
// the parts it covers are ignored when the step is written, just as the steps a held step covers are at the top level. X_STATES is only what clicking the step button cycles through.
export const X_STATES = ['', 'rep2', 'rep3', 'rep4', 'sub2', 'sub3', 'sub4'];
export const SUB_MAX = 12;   // the most parts a step can be split into: [a b c ... l]
export const parseX = (c) => { const m = /^(rep|sub)(\d{1,2})$/.exec(c.x || ''); return m ? { type: m[1], n: Number(m[2]) } : { type: '', n: 1 }; };
export const xLabel = (c) => { const x = parseX(c); return x.type === 'rep' ? '×' + x.n : x.type === 'sub' ? '[' + x.n + ']' : '–'; };
export const leafAt = (c, k) => (k < 0 || k === undefined ? c : (c.sub && c.sub[k]) || {});
export const leafHas = (leaf, deg, pitched) => (pitched ? cellNotes(leaf, deg).length > 0 : !!leaf.on);
export function stepHas(c, deg, pitched) {
  const x = parseX(c);
  if (x.type === 'sub') return Array.from({ length: x.n }, (_, k) => leafHas(leafAt(c, k), deg, pitched)).some(Boolean);
  return leafHas(c, deg, pitched);
}
// The steps a sequencer actually plays, the way the compiler reads them (stepTokens): a note with a length holds the steps after it, and a held step is skipped whole
// (its own note and its own length are ignored). A rest is one step. Returns the set of step numbers that are held under an earlier note.
export function heldSteps(cells, steps, deg, pitched) {
  const held = new Set();
  for (let i = 0; i < steps && i < cells.length; i++) {
    const c = cells[i], len = Math.max(1, Math.min(c.len || 1, steps - i)), rest = !stepHas(c, deg, pitched), run = rest ? 1 : len;
    for (let k = 1; k < run; k++) held.add(i + k);
    i += run - 1;
  }
  return held;
}
// The notes a melody really plays, per step: none from a held step, none from a part of a split step that an earlier part holds, none from parts past the split.
// The side map of the Melody Sequencer draws exactly these, so it never shows a note the grid and the sound do not have.
export function playedNotes(node, deg) {
  const { cells, steps } = node.params, held = heldSteps(cells, steps, deg, true), out = [];
  for (let i = 0; i < steps && i < cells.length; i++) {
    if (held.has(i)) { out.push([]); continue; }
    const c = cells[i], x = parseX(c), pitches = [];
    if (x.type === 'sub') {
      for (let j = 0; j < x.n; j++) { const lj = leafAt(c, j), ns = cellNotes(lj, deg); if (ns.length) { pitches.push(...ns); j += Math.max(1, Math.min(lj.len || 1, x.n - j)) - 1; } }
    } else pitches.push(...cellNotes(c, deg));
    out.push(pitches);
  }
  return out;
}
// width in px of a step slot that holds n sub-buttons
export const slotWidth = (n) => (n <= 1 ? 20 : n * 14 + (n - 1) * 2);

// What the speaker / power button on a module does: 'silence' mutes a source, 'bypass' lets the sound through untouched.
export const MUTE_KIND = Object.fromEntries([
  ...['melody', 'notetext', 'rhythm', 'hitpattern', 'chords', 'drums', 'synth', 'sample', 'samplesource', 'randnotes', 'randrhythm', 'codesource', 'take'].map((t) => [t, 'silence']),
  ...['fast', 'slow', 'rev', 'transpose', 'ply', 'late', 'swing', 'clip', 'degrade', 'euclid', 'every', 'arp', 'slice', 'filter', 'delay', 'reverb', 'distortion', 'acid', 'vibrato', 'pulsewidth', 'vowel', 'djf', 'lofi', 'pitchenv', 'fm', 'pan', 'tremolo', 'phaser', 'compressor', 'orbit', 'fx', 'shuffle', 'sometimes', 'code', 'color', 'harmonics', 'notefilter', 'mask', 'chop', 'loopat', 'when', 'superimpose', 'off', 'jux', 'echo', 'iter', 'addnotes', 'segment', 'linger', 'hurry', 'chunk', 'inside', 'press', 'palindrome'].map((t) => [t, 'bypass']),
]);

// FM presets: every FM knob is reset to its default and then these are applied, so a preset always sounds the same whatever was set before.
// They are starting points to hear what FM can do (the Instrument's envelope matters too: a bell wants a long release, a bass a short one).
// ---- FM operator waves and a preview of the note they make ----
// What one note looks like once the operators have shaken it, at full brightness: the same sums Strudel's oscillators do, worked out in code.
// The carrier plays once per unit of time; operator k plays harm[k] times faster, and each link shakes its target's pitch by (amount x the source's pitch).
export function fmShape(p, carrier = 'sine', N = 1024, cycles = 2) {
  const links = [];
  for (let i = 1; i <= 4; i++) for (let j = 0; j <= 4; j++) if (i !== j) { const v = Number(p[fmLinkKey(i, j)]); if (v > 0) links.push([i, j, v]); }
  const harm = [1, 2, 3, 4].map((i) => Number(p[i === 1 ? 'harm' : 'harm' + i]) || 1);
  const fb = [1, 2, 3, 4].map((i) => Number(p['fb' + i]) || 0);
  const wave = [1, 2, 3, 4].map((i) => p[OWAVE[i - 1]] || 'sine');
  const used = new Set();
  for (let pass = 0; pass < 4; pass++) for (const [i, j] of links) if (j === 0 || used.has(j)) used.add(i);
  const ops = [...used], phase = [0, 0, 0, 0, 0], out = [0, 0, 0, 0, 0], samples = new Float32Array(N * cycles);
  let cph = 0;
  for (let n = 0; n < samples.length; n++) {
    const freq = [0, 0, 0, 0, 0];
    for (const k of ops) freq[k] = harm[k - 1] + fb[k - 1] * out[k] * harm[k - 1];
    let cf = 1;
    for (const [i, j, v] of links) { if (!used.has(i)) continue; if (j === 0) cf += out[i] * v * harm[i - 1]; else freq[j] += out[i] * v * harm[i - 1]; }
    samples[n] = fmWaveFn(carrier, cph);
    cph += cf / N;
    for (const k of ops) { phase[k] += freq[k] / N; out[k] = fmWaveFn(wave[k - 1], phase[k]); }
  }
  return samples;
}

// ---- FM algorithms: which operator shakes which. A link is [from, to, amount]: "operator 2 shakes operator 1" is [2, 1, 1]; to 0 is the note itself. ----
// The chain links (1 to the note, 2 to 1, 3 to 2, 4 to 3) are the dials index, index2, index3, index4; every other link is a hidden route dial like r31.
export const fmLinkKey = (from, to) => (from === to + 1 ? (from === 1 ? 'index' : 'index' + from) : 'r' + from + to);
export const fmLinks = (p) => {
  const out = [];
  for (let i = 1; i <= 4; i++) for (let j = 0; j <= 4; j++) { if (i === j) continue; const k = fmLinkKey(i, j), v = Number(p[k]); if (v > 0) out.push([i, j, v]); }
  return out;
};
export const FM_ALGORITHMS = [
  { id: 'one', label: 'One shaker', tip: 'a single modulator shakes the note: the classic simple FM', links: [[1, 0, 1.5]] },
  { id: 'two', label: 'Two in a row', tip: '2 shakes 1, and 1 shakes the note: a bell or electric-piano start', links: [[1, 0, 1.5], [2, 1, 1]] },
  { id: 'three', label: 'Stack of three', tip: '3 shakes 2, 2 shakes 1, 1 shakes the note: a richer, moving tone', links: [[1, 0, 1.5], [2, 1, 1], [3, 2, 0.8]] },
  { id: 'four', label: 'Stack of four', tip: '4 shakes 3, 3 shakes 2, 2 shakes 1, 1 shakes the note: deep, evolving timbres (and the easiest to make harsh)', links: [[1, 0, 1.5], [2, 1, 1], [3, 2, 0.8], [4, 3, 0.6]] },
  { id: 'pair-stacks', label: 'Two stacks', tip: '2 shakes 1 and 4 shakes 3, and both 1 and 3 shake the note: two shakers that add together', links: [[1, 0, 1.2], [2, 1, 1], [3, 0, 1.2], [4, 3, 1]] },
  { id: 'fan-in', label: 'Three into one', tip: 'modulators 2, 3 and 4 all shake operator 1, which shakes the note', links: [[1, 0, 1.5], [2, 1, 0.8], [3, 1, 0.8], [4, 1, 0.5]] },
  { id: 'y', label: 'Y shape', tip: '4 shakes 3; 3 and 2 both shake 1; 1 shakes the note', links: [[1, 0, 1.5], [2, 1, 1], [3, 1, 1], [4, 3, 0.8]] },
  { id: 'all-note', label: 'All shake the note', tip: 'operators 1, 2 and 3 each shake the note directly: a bright, even sound', links: [[1, 0, 1], [2, 0, 0.8], [3, 0, 0.6]] },
];
// the algorithm whose links are exactly the ones switched on, or null
export const fmAlgorithmOf = (p) => { const on = fmLinks(p).map(([a, b]) => a + '>' + b).sort().join(','); return FM_ALGORITHMS.find((al) => al.links.map(([a, b]) => a + '>' + b).sort().join(',') === on)?.id ?? null; };

export const FM_PRESETS = [
  { id: 'epiano', label: 'Electric piano', tip: 'a soft tone (1:1) with a bright, quick "tine" on top (harmonic 14) that fades fast', params: { index: 2, harm: 1, decay: 0.5, sustain: 0.1, index2: 0.8, harm2: 14, decay2: 0.12, sustain2: 0 } },
  { id: 'bell', label: 'Bell', tip: 'an in-between harmonic (3.5) makes clangy overtones that do not line up with the note, which is what a bell sounds like', params: { index: 5, harm: 3.5, decay: 1.2, sustain: 0 } },
  { id: 'bass', label: 'Bass', tip: 'a 1:1 shake that is bright for an instant and then settles: a tight, punchy bass', params: { index: 3.5, harm: 1, decay: 0.18, sustain: 0.25 } },
  { id: 'brass', label: 'Brass', tip: 'a 1:1 shake that stays on while the note is held, so the tone stays bright and buzzy', params: { index: 3, harm: 1, decay: 0.6, sustain: 0.7 } },
  { id: 'marimba', label: 'Marimba', tip: 'a high harmonic (4) with a very short burst of brightness: a wooden "tok"', params: { index: 2.5, harm: 4, decay: 0.12, sustain: 0 } },
  { id: 'clang', label: 'Metal clang', tip: 'a big index with two in-between harmonics: harsh, metallic and not in tune', params: { index: 9, harm: 2.75, decay: 0.5, sustain: 0, index2: 4, harm2: 1.5, decay2: 0.9, sustain2: 0.2 } },
];

// every effect writes values onto each event, so the same setting written twice keeps only the later one (said once, behind "Read more")
const EFFECT_NOTE = ['When two set the same thing', 'These controls set values on each event. Setting the same value again further along replaces the earlier setting; a setting left at its default may leave an earlier one in force.'];
for (const def of Object.values(MODULES)) if (def.cat === 'effect') def.more = [...(def.more || []), EFFECT_NOTE];
