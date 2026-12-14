// For each lesson: what it is for (goal), one thing to try, and "Show me", which makes that change on the board. show(g) returns false when the
// module it needs is no longer on the board, and then changes nothing. Every change can be undone.
import { makeNode } from './graph.js';

const nth = (g, type, i = 0) => g.nodes.filter((n) => n.type === type)[i];
const set = (type, params, i = 0) => (g) => { const n = nth(g, type, i); if (!n) return false; Object.assign(n.params, params); return true; };
const all = (...steps) => (g) => steps.every((f) => f(g));
const newId = (g) => { let k = 1; while (g.wires.some((w) => w.id === 'try' + k)) k++; return 'try' + k; };
// put a new module straight after one that is there: whatever the old one fed is now fed by the new one
const after = (type, i, add, params) => (g) => {
  const src = nth(g, type, i); if (!src) return false;
  const n = makeNode(add, src.x + 340, src.y, params);
  for (const o of g.nodes) if (o.x > src.x) o.x += 340;   // make room for it, so nothing lands on top of anything (one undo step)
  for (const w of g.wires) if (w.from.node === src.id) w.from = { node: n.id, port: 'out' };
  g.nodes.push(n);
  g.wires.push({ id: newId(g), from: { node: src.id, port: 'out' }, to: { node: n.id, port: 'in' } });
  return true;
};
const row = (track, pattern) => (g) => {   // one row of the Drum Machine, written as x and ~
  const d = nth(g, 'drums'), t = d?.params.tracks?.[track]; if (!t) return false;
  const on = pattern.split(' ');
  t.cells = t.cells.map((c, i) => (!!c.on === (on[i] === 'x') ? c : { ...c, on: on[i] === 'x' }));   // untouched steps stay exactly as they were
  return true;
};
const note = (i, cell, change) => (g) => { const m = nth(g, 'melody', i), c = m?.params.cells?.[cell]; if (!c) return false; Object.assign(c, change); return true; };
const unmute = (type, i = 0) => (g) => { const n = nth(g, type, i); if (!n) return false; delete n.muted; return true; };

export const GUIDE = {
  'one-drum': { goal: 'Make the computer play one sound.', try: 'Play a snare instead of the kick.', show: set('sample', { name: 'sd' }) },
  sequence: { goal: 'Play one pattern, then another.', try: 'Give the second half eight hats instead of four.', show: set('sample', { name: 'hh hh hh hh hh hh hh hh' }, 1) },
  repeats: { goal: 'Fit more into one step.', try: 'Make the kick hit three times in its step.', show: set('sample', { name: 'bd*3 [bd sd]' }) },
  grid: { goal: 'Draw the rhythm instead of typing it.', try: 'Add a second snare on step 3.', show: row(1, '~ ~ x ~ ~ ~ x ~') },
  layers: { goal: 'Play several lines in one pattern.', try: 'Make the kick twice as busy.', show: set('sample', { name: '[bd]*8, [cp east] 808lt 808lc' }) },
  banks: { goal: 'Choose which drum machine plays.', try: 'Move the kick and clap to the TR-808.', show: set('sample', { bank: 'RolandTR808' }) },
  stack: { goal: 'Join patterns so they play together.', try: 'Double the hats.', show: set('sample', { name: 'hh*8' }, 1) },
  subdiv: { goal: 'Use repeats and brackets on the grid.', try: 'Let the snare play every second step.', show: row(1, '~ x ~ x ~ x ~ x') },
  notes: { goal: 'Play pitches, one after another.', try: 'Make it go four times as fast.', show: set('fast', { n: 4 }) },
  waveforms: { module: 3, goal: 'Hear what each basic wave sounds like.', try: 'Mix some noise into the sawtooth.', show: set('synth', { noise: 0.3 }) },
  instruments: { goal: 'Play the same notes on other instruments.', try: 'Give the flute part to a vibraphone.', show: set('synth', { wave: 'gm_vibraphone' }, 1) },
  harmony: { goal: 'Keep every part in one key.', try: 'Change the key from minor to major.', show: set('key', { scale: 'major' }) },
  chords: { goal: 'Write chords and break them into notes.', try: 'Play the broken chord from the top down.', show: set('arp', { style: '2 1 0 1' }) },
  filter: { goal: 'Take the edge off a sound and add echoes.', try: 'Close the filter until the sound is dull.', show: set('filter', { cutoff: 250 }) },
  envelopes: { module: 6, goal: 'Shape how a note starts and ends.', try: 'Turn the pluck into a swell.', show: set('synth', { attack: 0.5, sustain: 0.8, release: 0.8 }, 0) },
  'kick-bass': { module: 7, goal: 'Make a kick, a hat and a bass from plain waves and noise.', try: 'Stretch the kick\'s drop until you hear it as a slide.', show: set('pitchenv', { decay: 0.15 }) },
  'pulse-organ': { goal: 'Change the shape of a wave while it plays.', try: 'Make the pulse very thin.', show: set('pulsewidth', { width: 0.1 }) },
  harmonics: { goal: 'Build a sound from its overtones.', try: 'Load the bell shape.', show: set('harmonics', { partials: [1, 0, 0, 0, 0.6, 0, 0.4, 0, 0, 0.3, 0, 0, 0.2, 0, 0, 0] }) },
  'reverb-distortion': { module: 9, goal: 'Put a sound in a room and roughen another.', try: 'Make the room darker.', show: set('reverb', { lp: 2000 }) },
  sliders: { goal: 'Move a setting by hand while it plays.', try: 'Drag the slider down low.', show: set('slider', { value: 300 }) },
  duck: { goal: 'Let the kick push the other sounds down.', try: 'Make the dip deeper.', show: set('duck', { depth: 1 }) },
  'fx-rack': { goal: 'Switch effects on and off in one place.', try: 'Switch the reverb off.', show: set('fx', { reverb_on: false }) },
  mixer: { goal: 'Balance the parts.', try: 'Mute the melody.', show: (g) => { const m = nth(g, 'mixer'); if (!m?.params.strips?.[2]) return false; m.params.strips[2].mute = true; return true; } },
  macro: { goal: 'Turn several dials with one.', try: 'Push the macro most of the way up.', show: set('macro', { value: 0.85 }) },
  'slow-waves': { module: 10, goal: 'Let settings move by themselves.', try: 'Make the filter climb and snap back, like a build-up.', show: set('wave', { shape: 'saw' }) },
  song: { goal: 'Run a whole groove at once.', try: 'Give the hats a 3 in 8 rhythm.', show: set('euclid', { pulses: 3 }) },
  views: { goal: 'See what you are hearing.', try: 'Put a Scope after the Piano Roll.', show: after('pianoroll', 0, 'scope', { style: 'wave' }) },
  'random-notes': { goal: 'Let the computer make choices.', try: 'Freeze one melody you can come back to.', show: set('randnotes', { loop: 3 }) },
  'shuffle-sometimes': { goal: 'Vary a pattern without rewriting it.', try: 'Make the changes happen more often.', show: set('sometimes', { p: 0.8 }) },
  arrange: { module: 11, goal: 'Put sections in order to make a song.', try: 'Make the breakdown twice as long.', show: (g) => { const a = nth(g, 'arrange'); if (!a?.params.lens) return false; a.params.lens[2] = 8; return true; } },
  'whole-song': { goal: 'Read a finished track, part by part.', try: 'Slow the whole song down.', show: set('output', { bpm: 72 }) },
  trance: { goal: 'See the earlier ideas working together.', try: 'Speed it up.', show: set('output', { bpm: 145 }) },
  'play-live': { module: 12, goal: 'Bring parts in and out while it plays.', try: 'Bring in the hats.', show: unmute('sample', 1) },
  'other-filters': { module: 4, goal: 'Hear what each kind of filter takes away.', try: 'Push the high-pass up until only fizz is left.', show: set('filter', { cutoff: 3000 }) },
  'swing-chance': { module: 10, goal: 'Loosen up a stiff loop.', try: 'Swing it much harder.', show: set('swing', { amount: 0.5 }) },
  'chop-break': { module: 5, goal: 'Cut a drum loop into pieces and rearrange it.', try: 'Put the pieces back in order to hear the original.', show: set('slice', { order: '0 1 2 3 4 5 6 7' }) },
  'build-up': { module: 11, goal: 'Raise the tension, then let go.', try: 'Make the build twice as quick.', show: all(set('wave', { slow: 4 }, 0), set('wave', { slow: 4 }, 1), set('wave', { slow: 4 }, 2)) },
  'fm-basics': { goal: 'Make one wave shake another.', try: 'Shake it much harder.', show: set('fm', { index: 9 }) },
  'fm-presets': { goal: 'Hear how far FM settings reach.', try: 'Make the bell ring brighter.', show: set('fm', { index: 9 }, 1) },
  'fm-harmonic': { goal: 'Choose between tuned and clangy.', try: 'Turn the bell into a tuned sound.', show: set('fm', { harm: 2 }) },
  'fm-envelopes': { goal: 'Shape loudness and brightness separately.', try: 'Let the pluck stay bright for longer.', show: set('fm', { decay: 0.6 }) },
  'fm-stack': { goal: 'Stack modulators for growl.', try: 'Take the feedback away.', show: set('fm', { fb1: 0, fb2: 0 }) },
  'fm-orbits': { goal: 'Give each part its own space.', try: 'Shorten the bell\'s reverb.', show: set('reverb', { room: 0.2 }) },
  'fm-routing': { goal: 'Wire four operators your own way.', try: 'Add more of the second modulator.', show: set('fm', { index2: 3 }) },
  'feature-test': { goal: 'A board to try the newer features on.', try: null, show: null },
};
