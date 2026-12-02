// Audio to pattern, SPIKE (roadmap D): find the hits in a short percussive loop, tell kick from snare from hat, estimate the tempo and lay the hits on a 16th-note grid.
// Pure functions on a mono Float32Array: no DOM, no network, no decoding (the caller decodes). Local only. NOT a transcriber: it is for percussive loops, it is approximate,
// and every result carries what it is unsure about (`errMs`, `bpmCandidates`) so a screen can show the onsets over the waveform and let the person correct them.
//
//   detectOnsets(x, sampleRate)            -> [{ t, strength, centroid, kind: 'bd'|'sd'|'hh' }]  (t in seconds)
//   estimateBpm(onsets, duration)          -> { bpm, candidates: [{ bpm, score }] }
//   loopToPattern(x, sampleRate, options)  -> { bpm, steps, rows: { bd, sd, hh }, hits, errMs, onsets }
import { fft } from './dsp.js';

const SIZE = 1024, HOP = 256;
const hann = (() => { const w = new Float32Array(SIZE); for (let i = 0; i < SIZE; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE); return w; })();

// spectral flux per frame in three bands (how much each band's log spectrum grew since the frame before): low (kick), mid (snare body) and high (hats, snare noise)
const BANDS = [['bd', 30, 220], ['sd', 220, 3500], ['hh', 3500, 14000]];
function flux(x, sr) {
  const frames = Math.max(0, Math.floor((x.length - SIZE) / HOP) + 1), half = SIZE / 2, hz = sr / SIZE;
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE), prev = new Float64Array(half);
  const range = BANDS.map(([, a, b]) => [Math.max(1, Math.floor(a / hz)), Math.min(half - 1, Math.floor(b / hz))]);
  const env = BANDS.map(() => new Float32Array(frames));
  for (let f = 0; f < frames; f++) {
    const start = f * HOP;
    for (let i = 0; i < SIZE; i++) { re[i] = x[start + i] * hann[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k < BANDS.length; k++) {
      let sum = 0; const [lo, hi] = range[k];
      for (let b = lo; b <= hi; b++) { const m = Math.log(1 + 400 * Math.hypot(re[b], im[b]) / SIZE), d = m - prev[b]; prev[b] = m; if (d > 0) sum += d; }
      env[k][f] = sum / (hi - lo + 1);   // per bin, so a wide band is not louder than a narrow one
    }
  }
  return { env, hopSec: HOP / sr };
}

const median = (a) => { const s = [...a].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };

// peaks of one band's flux above an adaptive threshold (the median of the neighbourhood plus a multiple of its spread), one per minGap
function pickPeaks(env, hopSec, minGap, sensitivity) {
  const n = env.length, w = Math.max(4, Math.round(0.4 / hopSec)), gm = median(env), thr = new Float32Array(n);
  for (let i = 0; i < n; i++) { const seg = env.subarray(Math.max(0, i - w), Math.min(n, i + w + 1)), m = median(seg), dev = median(seg.map((v) => Math.abs(v - m))); thr[i] = m + (4 / sensitivity) * dev + 2.5 * gm + 1e-3; }
  const kept = [];
  for (let i = 1; i < n - 1; i++) {
    if (!(env[i] > thr[i] && env[i] >= env[i - 1] && env[i] > env[i + 1])) continue;
    const last = kept[kept.length - 1];
    if (last !== undefined && (i - last) * hopSec < minGap) { if (env[i] > env[last]) kept[kept.length - 1] = i; } else kept.push(i);
  }
  return kept;
}

export function detectOnsets(x, sr, { minGap = 0.06, sensitivity = 1, minStrength = 0.3 } = {}) {
  if (!(x instanceof Float32Array) || x.length < SIZE * 2) return [];
  const { env, hopSec } = flux(x, sr), out = [];
  BANDS.forEach(([kind], k) => {
    const peaks = pickPeaks(env[k], hopSec, minGap, sensitivity), top = Math.max(1e-9, ...peaks.map((i) => env[k][i]));
    for (const i of peaks) out.push({ t: (i * HOP + SIZE / 2) / sr, strength: env[k][i] / top, kind });
  });
  out.sort((a, b) => a.t - b.t);
  // weak hits are leakage between bands (a kick's click in the snare band, a hat in the kick band): under minStrength, or much weaker than the strongest hit within 35 ms, they go
  const strong = out.filter((o) => o.strength >= minStrength);
  const real = strong.filter((o) => !strong.some((q) => Math.abs(q.t - o.t) < 0.035 && q.strength * 0.55 > o.strength));
  out.length = 0; out.push(...real);
  // a snare is loud in every band: its noise would also read as a hat (and its thump as a kick). A hat or kick that sits within 35 ms of a strong snare-band hit, and is not much stronger than it, is part of the snare.
  return out.filter((o) => o.kind === 'sd' || !out.some((q) => q.kind === 'sd' && q.strength > 0.6 && Math.abs(q.t - o.t) < 0.035 && o.strength < q.strength * 1.3));
}

// tempo from the spacing of the hits: every interval between two hits votes for the tempo it could be one beat, a half or a double of; the busiest tempo in 70 to 180 wins
export function estimateBpm(onsets, duration = 0, { min = 70, max = 180 } = {}) {
  if (onsets.length < 3) return { bpm: 0, candidates: [] };
  const votes = new Map();
  for (let i = 0; i < onsets.length; i++) for (let j = i + 1; j < Math.min(onsets.length, i + 9); j++) {
    const d = onsets[j].t - onsets[i].t; if (d < 0.1) continue;
    for (const mult of [1, 2, 3, 4, 0.5, 0.25]) {
      let bpm = 60 / (d * mult); while (bpm < min) bpm *= 2; while (bpm > max) bpm /= 2;
      const key = Math.round(bpm * 2) / 2, wgt = Math.min(onsets[i].strength, onsets[j].strength) * (mult === 1 || mult === 2 || mult === 4 ? 1 : 0.6);
      votes.set(key, (votes.get(key) || 0) + wgt);
    }
  }
  // neighbouring keys are one tempo seen with a little noise: add them up
  const keys = [...votes.keys()].sort((a, b) => a - b), score = (k) => keys.filter((q) => Math.abs(q - k) <= 1).reduce((s, q) => s + votes.get(q), 0);
  const cand = keys.map((k) => ({ bpm: k, score: score(k) })).sort((a, b) => b.score - a.score);
  const out = []; for (const c of cand) if (!out.some((o) => Math.abs(o.bpm - c.bpm) <= 3)) out.push(c);
  const best = out[0]; if (!best) return { bpm: 0, candidates: [] };
  // refine: the mean of the votes that fall within one bpm of the winner
  const near = cand.filter((c) => Math.abs(c.bpm - best.bpm) <= 1), bpm = near.reduce((s, c) => s + c.bpm * c.score, 0) / near.reduce((s, c) => s + c.score, 0);
  return { bpm: Math.round(bpm * 10) / 10, candidates: out.slice(0, 4).map((c) => ({ bpm: c.bpm, score: Math.round(c.score * 100) / 100 })) };
}

// the loop as rows of a 16th-note grid. `bpm` may be given (tapped by the person); `steps` is how many 16ths the loop is (default: the length of the audio at that tempo, to the nearest 4)
export function loopToPattern(x, sr, { bpm = 0, steps = 0, sensitivity = 1 } = {}) {
  const onsets = detectOnsets(x, sr, { sensitivity }), duration = x.length / sr;
  if (!onsets.length) return { bpm: 0, steps: 0, rows: { bd: '', sd: '', hh: '' }, hits: 0, errMs: 0, onsets };
  const est = bpm > 0 ? { bpm, candidates: [] } : estimateBpm(onsets, duration);
  if (!(est.bpm > 0)) return { bpm: 0, steps: 0, rows: { bd: '', sd: '', hh: '' }, hits: 0, errMs: 0, onsets, candidates: est.candidates };
  const step = 60 / est.bpm / 4, t0 = (onsets.find((o) => o.kind === 'bd') || onsets[0]).t;   // the first kick (else the first hit) is where the grid starts
  const total = steps || Math.max(4, Math.round(duration / step / 4) * 4), rows = { bd: Array(total).fill('~'), sd: Array(total).fill('~'), hh: Array(total).fill('~') };
  let sq = 0, used = 0;
  for (const o of onsets) {
    const s = (o.t - t0) / step, k = Math.round(s), e = (s - k) * step * 1000;
    if (k < 0 || k >= total) continue;
    rows[o.kind][k] = 'x'; sq += e * e; used++;
  }
  return { bpm: est.bpm, steps: total, rows: { bd: rows.bd.join(' '), sd: rows.sd.join(' '), hh: rows.hh.join(' ') }, hits: used, errMs: used ? Math.round(Math.sqrt(sq / used) * 10) / 10 : 0, onsets, candidates: est.candidates };
}

// the detected rows as the tracks of a Drum Machine (16 steps = one bar of 16ths): `bar` picks which bar of a longer loop. Empty rows are left out.
export function resultToTracks(res, bar = 0) {
  const names = { bd: 'bd', sd: 'sd', hh: 'hh' }, from = bar * 16, tracks = [];
  for (const k of ['bd', 'sd', 'hh']) {
    const cells = String(res.rows[k] || '').split(' ').slice(from, from + 16);
    while (cells.length < 16) cells.push('~');
    if (cells.some((c) => c === 'x')) tracks.push({ name: names[k], mute: false, cells: cells.map((c) => ({ on: c === 'x' })) });
  }
  return { steps: 16, tracks, bars: Math.max(1, Math.ceil((res.steps || 0) / 16)) };
}
