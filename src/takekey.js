// A Take in a Key: the notes you played, read as steps of the key you played them in, written as steps of the key that is plugged in.
// Nothing here changes the Take. The recorded notes stay as they are; this makes a new list of notes for the code, so unplugging the Key brings back exactly what was played.
//
//   - every note is a step of the reference key (a scale degree) plus a number of half steps above that step (0 for a note in the scale, more for a note outside it)
//   - the new note is the same step of the new key, plus the same half steps, in the same octave range (the key moves by the shortest way, at most a tritone)
//   - a scale with a different number of notes (a pentatonic from a seven-note scale) maps step i to step round(i * newLength / oldLength)
import { SCALES, ROOTS } from './modules.js';

const mod = (a, b) => ((a % b) + b) % b;
export const rootPc = (r) => Math.max(0, ROOTS.indexOf(String(r)));
// scales that are tried when the key is detected, most ordinary first
const GUESS = ['major', 'minor', 'dorian', 'mixolydian', 'lydian', 'phrygian', 'harmonic minor', 'major pentatonic', 'minor pentatonic', 'blues'];

// the key and scale a list of notes (MIDI numbers) sits in best: the one with the most playing time inside it.
// `only` can fix the root ({ root: 'D' }) or the scale ({ scale: 'minor' }) and the other is found. Ties go to the earlier scale in GUESS, the smaller scale, and the key that starts on the lowest note.
// Returns { root, scale, fit } with fit from 0 to 1 (how much of the playing time is inside the scale), or null for no notes.
export function detectKey(events, only = {}) {
  const ev = (events || []).filter((e) => e && Number.isFinite(e.n));
  if (!ev.length) return null;
  const w = Array(12).fill(0); let total = 0;
  for (const e of ev) { const d = Math.max(0.05, Number(e.d) || 0.25); w[mod(e.n, 12)] += d; total += d; }
  const bass = ev.reduce((a, e) => (e.n < a.n ? e : a), ev[0]);
  let best = null;
  for (const scale of GUESS) {
    if (only.scale && only.scale !== scale) continue;
    for (let r = 0; r < 12; r++) {
      if (only.root && only.root !== ROOTS[r]) continue;
      const iv = SCALES[scale].map((x) => mod(x + r, 12)); let inside = 0; for (const p of iv) inside += w[p];
      const fit = inside / total, score = fit - iv.length * 0.0005 + (mod(bass.n, 12) === r ? 0.002 : 0);
      if (!best || score > best.score + 1e-9) best = { root: ROOTS[r], scale, fit, score };
    }
  }
  return best && { root: best.root, scale: best.scale, fit: Math.round(best.fit * 1000) / 1000 };
}

// one note from the reference key to the new key
export function mapNote(n, from, to) {
  const A = SCALES[from.scale] || SCALES.major, B = SCALES[to.scale] || SCALES.major;
  const ra = rootPc(from.root), rb = rootPc(to.root);
  const rel = n - ra, base = n - mod(rel, 12), pc = mod(rel, 12);   // base: the root note of the octave the note is in, in the reference key
  let i = 0; for (let k = 0; k < A.length; k++) if (A[k] <= pc) i = k;
  const off = pc - A[i];
  const j = A.length === B.length ? i : Math.min(B.length - 1, Math.round((i * B.length) / A.length));
  const shift = mod(rb - ra + 6, 12) - 6;
  return Math.min(127, Math.max(0, base + shift + B[j] + off));
}

// the key a Take was played in: what the person chose, with 'auto' (root or scale) found from the notes
export function referenceKey(events, ref = {}) {
  const root = ROOTS.includes(ref.root) ? ref.root : null, scale = ref.scale && SCALES[ref.scale] ? ref.scale : null;
  if (root && scale) return { root, scale, auto: false };
  const d = detectKey(events, { root, scale }) || { root: root || 'C', scale: scale || 'major', fit: 1 };
  return { root: d.root, scale: d.scale, auto: true, fit: d.fit };
}

// the notes of a Take in the plugged-in key. Returns { events, from, to, same }; `same` means the new key is the reference key, so nothing moved.
export function inKey(events, ref, to) {
  const from = referenceKey(events, ref), same = from.root === to.root && from.scale === to.scale;
  return { events: same ? events : events.map((e) => ({ ...e, n: mapNote(e.n, from, to) })), from, to: { root: to.root, scale: to.scale }, same };
}
