// Editing a Take's notes: plain functions on the list of notes, so the editor at the bottom of the screen and the tests use the same code.
//   events: [{ t, d, n, v }]   t and d in beats, n a MIDI note, v loudness 0 to 1
//   sel: a Set of positions in that list (the selected notes). An empty selection means "all notes" for the commands that act on a selection.
// Every function returns a new list and never changes the one it was given.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r3 = (x) => Math.round(x * 1000) / 1000;
const target = (events, sel) => (sel && sel.size ? sel : new Set(events.map((_, i) => i)));
const map = (events, sel, f) => { const s = target(events, sel); return events.map((e, i) => (s.has(i) ? f({ ...e }, i) : { ...e })); };

// where the notes are in a rectangle (beats from t0 to t1, notes from n0 to n1): used by the drag-a-box selection
export function inBox(events, t0, t1, n0, n1) {
  const lo = Math.min(t0, t1), hi = Math.max(t0, t1), a = Math.min(n0, n1), b = Math.max(n0, n1), out = new Set();
  events.forEach((e, i) => { if (e.n >= a && e.n <= b && e.t < hi && e.t + e.d > lo) out.add(i); });
  return out;
}
// the note under a point (the one drawn last wins)
export function noteAt(events, beat, n) {
  for (let i = events.length - 1; i >= 0; i--) { const e = events[i]; if (e.n === n && beat >= e.t && beat < e.t + e.d) return i; }
  return -1;
}

// Quantize: move each note toward the nearest step of the grid. strength 1 puts it exactly on the step, 0.5 goes half way, 0 does nothing.
export function quantize(events, sel, { grid = 4, strength = 1, start = true, length = true } = {}) {
  const g = Math.max(1, Number(grid) || 4), k = clamp(Number(strength), 0, 1), step = 1 / g;
  return map(events, sel, (e) => {
    if (start) { const to = Math.round(e.t * g) / g; e.t = r3(Math.max(0, e.t + (to - e.t) * k)); }
    if (length) { const to = Math.max(step, Math.round(e.d * g) / g); e.d = r3(Math.max(0.05, e.d + (to - e.d) * k)); }
    return e;
  });
}
// Legato: each note lasts until the next note starts (a note with nothing after it stays as it is)
export function legato(events, sel) {
  const starts = [...new Set(events.map((e) => e.t))].sort((a, b) => a - b);
  return map(events, sel, (e) => { const nx = starts.find((s) => s > e.t + 1e-6); if (nx !== undefined) e.d = r3(Math.max(0.05, nx - e.t)); return e; });
}
// Move by whole semitones. If any note would leave 0 to 127 nothing moves (no note is squashed against the edge).
export function transpose(events, sel, semis) {
  const s = target(events, sel), ok = events.every((e, i) => !s.has(i) || (e.n + semis >= 0 && e.n + semis <= 127));
  return ok ? map(events, sel, (e) => { e.n += semis; return e; }) : events.map((e) => ({ ...e }));
}
export const nudge = (events, sel, db, dn) => {
  const s = target(events, sel), minT = Math.min(...events.filter((_, i) => s.has(i)).map((e) => e.t));
  const dt = Number.isFinite(minT) ? Math.max(db, -minT) : db;
  return transpose(map(events, sel, (e) => { e.t = r3(e.t + dt); return e; }), sel, dn);
};
export const setVelocity = (events, sel, v) => map(events, sel, (e) => { e.v = r3(clamp(v, 0, 1)); return e; });
export const scaleVelocity = (events, sel, f) => map(events, sel, (e) => { e.v = r3(clamp(e.v * f, 0, 1)); return e; });
// Stretch in time around the start of the first selected note: factor 2 makes it twice as slow (everything twice as long, twice as far apart)
export function stretch(events, sel, factor) {
  const s = target(events, sel), f = clamp(Number(factor) || 1, 0.05, 16), t0 = Math.min(...events.filter((_, i) => s.has(i)).map((e) => e.t));
  return map(events, sel, (e) => { e.t = r3(t0 + (e.t - t0) * f); e.d = r3(Math.max(0.05, e.d * f)); return e; });
}
// Reverse in time inside the span of the selected notes
export function reverse(events, sel) {
  const s = target(events, sel), picked = events.filter((_, i) => s.has(i));
  if (!picked.length) return events.map((e) => ({ ...e }));
  const a = Math.min(...picked.map((e) => e.t)), b = Math.max(...picked.map((e) => e.t + e.d));
  return map(events, sel, (e) => { e.t = r3(a + b - (e.t + e.d)); return e; });
}
// Copy the selected notes right after themselves (the new ones are selected). Returns { events, sel }.
export function duplicate(events, sel, { grid = 4 } = {}) {
  const s = target(events, sel), picked = events.filter((_, i) => s.has(i));
  if (!picked.length) return { events: events.map((e) => ({ ...e })), sel: new Set() };
  const a = Math.min(...picked.map((e) => e.t)), b = Math.max(...picked.map((e) => e.t + e.d)), g = Math.max(1, Number(grid) || 4), shift = Math.max(1 / g, Math.ceil((b - a) * g - 1e-9) / g);
  return paste(events, picked, a + shift);
}
// Put copied notes (a list of notes) at a beat: the earliest of them lands there. Returns { events, sel } with the new notes selected.
export function paste(events, clip, beat) {
  if (!clip || !clip.length) return { events: events.map((e) => ({ ...e })), sel: new Set() };
  const a = Math.min(...clip.map((e) => e.t)), add = clip.map((e) => ({ t: r3(Math.max(0, beat) + (e.t - a)), d: e.d, n: e.n, v: e.v }));
  const out = [...events.map((e) => ({ ...e })), ...add];
  return { events: out, sel: new Set(add.map((_, i) => events.length + i)) };
}
// Delete the selected notes. Returns { events, sel } (the selection is empty afterwards).
export function remove(events, sel) {
  if (!sel || !sel.size) return { events: events.map((e) => ({ ...e })), sel: new Set() };
  return { events: events.filter((_, i) => !sel.has(i)).map((e) => ({ ...e })), sel: new Set() };
}
// where a Take ends, in whole bars, with its saved length counted
export const takeBars = (events, beatsPerBar, len = 0) => Math.max(1, Math.ceil(Math.max(Number(len) || 0, ...events.map((e) => e.t + e.d), 0) / (beatsPerBar || 4) - 1e-9));
// Cut the take short at a beat: notes that start at or after it are removed, a note that runs across it is shortened to end there. Returns { events, removed, cut }.
export function trimTo(events, end) {
  let removed = 0, cut = 0; const out = [];
  for (const e of events) {
    if (e.t >= end - 1e-6) { removed++; continue; }
    if (e.t + e.d > end + 1e-6) { cut++; out.push({ ...e, d: r3(Math.max(0.05, end - e.t)) }); } else out.push({ ...e });
  }
  return { events: out, removed, cut };
}
export const snapBeat = (beat, grid) => Math.round(beat * grid) / grid;

// Which note a press in the loudness lane means. Notes of a chord share a place, so: the one already being dragged, else a selected one (it is the one
// drawn highlighted), else the one whose loudness is nearest the pointer. -1 when no note starts within `reach` pixels.
export function velTarget(events, sel, beat, v, { px, held = -1, reach = 9 }) {
  const dist = (k) => Math.abs(events[k].t - beat) * px;
  const near = events.map((_, k) => k).filter((k) => dist(k) < reach);
  if (!near.length) return -1;
  const min = Math.min(...near.map(dist)), closest = near.filter((k) => dist(k) <= min + 1);
  if (closest.includes(held)) return held;
  const picked = near.filter((k) => sel.has(k)), from = picked.length ? picked : closest;
  return from.reduce((a, k) => (Math.abs(events[k].v - v) < Math.abs(events[a].v - v) ? k : a), from[0]);
}
