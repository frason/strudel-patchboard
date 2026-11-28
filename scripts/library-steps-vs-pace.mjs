// Writes library/steps-vs-pace.json: a board for hearing the difference between the two sequencer pace modes. Run: node scripts/library-steps-vs-pace.mjs
import { writeFileSync } from 'node:fs';
const sample = (id, y, name, gain, muted) => ({ id, type: 'sample', x: 480, y, params: { name, bank: '', fit: 'off', speed: 1, attack: 0.001, decay: 0.05, release: 0.01, lpf: 20000, gain, pan: 0.5 }, ...(muted ? { muted: true } : {}) });
const hits = (on) => Array.from({ length: 16 }, (_, i) => ({ on: on.includes(i), len: 1 }));
const rhythm = (id, y, mode, steps, on) => ({ id, type: 'rhythm', x: 0, y, params: { steps, mode, cells: hits(on).slice(0, steps) } });
const notes = ['c3', 'e3', 'g3', 'e3', 'a3', 'g3', 'e3', 'd3', 'c3', 'e3', 'g3', 'b3', 'a3', 'g3', 'e3', 'd3'];
const melody = (id, y, mode, steps) => ({ id, type: 'melody', x: 0, y, params: { steps, octave: 3, mode, root: 'C', scale: 'off', cells: notes.map((n) => ({ n, d: null, len: 1, vel: 1 })).slice(0, steps) } });
const synth = (id, y, muted) => ({ id, type: 'synth', x: 480, y, params: { wave: 'triangle', attack: 0.001, decay: 0.05, sustain: 0.6, release: 0.3, lpf: 4000, lpq: 1, detune: 0.1, gain: 0.5, pan: 0.5 }, ...(muted ? { muted: true } : {}) });
const clap = [0, 3, 6, 10, 12];
const nodes = [
  rhythm('r0', 0, 'steps', 4, [0]), sample('s0', 0, 'bd', 1),                       // the cycle marker: one kick at the start of every cycle
  rhythm('r1', 240, 'steps', 16, clap), sample('s1', 240, 'cp', 0.8),              // drums, "all steps in a cycle": 16 steps squeeze into one cycle
  rhythm('r2', 480, 'pace', 16, clap), sample('s2', 480, 'rim', 0.8, true),        // the same drums at "steady pace": each step is 1/8 cycle, so 16 steps take two cycles
  melody('m1', 760, 'steps', 8), synth('y1', 760),                                   // melody, "all steps in a cycle"
  melody('m2', 1040, 'pace', 8), synth('y2', 1040, true),                            // melody, "steady pace"
  { id: 'out', type: 'output', x: 1000, y: 500, params: { bpm: 100, mvol: 1, beats: 4, mphaser: 0, mtrem: 0 } },
];
const wires = []; let w = 0;
for (const [r, s] of [['r0', 's0'], ['r1', 's1'], ['r2', 's2'], ['m1', 'y1'], ['m2', 'y2']]) { wires.push({ id: 'w' + w++, from: { node: r, port: 'out' }, to: { node: s, port: 'in' } }); wires.push({ id: 'w' + w++, from: { node: s, port: 'out' }, to: { node: 'out', port: 'in' } }); }
const about = 'Hear the two pace modes. The kick marks every cycle. Clap = a rhythm that squeezes all its steps into one cycle; Rim (muted) = the same rhythm at steady pace, where a step is always the same length and more steps make a longer loop. Same for the two melody lines. Unmute one and mute the other (the mute button on a module), then change the steps from 8 to 16 and back, and listen to what moves.';
writeFileSync(new URL('../library/steps-vs-pace.json', import.meta.url), JSON.stringify({ v: 1, kind: 'patchboard-library-entry', id: 'steps-vs-pace', title: 'Steps vs steady pace', about, by: 'Patchboard', graph: { v: 1, nodes, wires, groups: [] } }, null, 1) + '\n');
console.log('written');
