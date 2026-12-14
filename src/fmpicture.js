// The FM picture. Top: a map, one labelled bar per modulator in the sound with the note you hear at the bottom, and the real wave threading down through them,
//   each piece in its modulator's colour (a longer bar is a higher fmh, a wider wave a harder fm). Nothing is dragged there: tap a bar to pick that modulator,
//   and the knobs right under the map are its own. Bottom: the picked modulator's envelope (drag the first dot for the attack, the second for decay and sustain;
//   a dot shows where the note is now) and its wave shape. The two are separate drawings so the knobs can sit between them.
import { animate, put, putStyle, putText } from './anim.js';
import { fmStructure, fmEnv, fmHold, fmFlow } from './fmsignals.js';
import { OWAVE, FM_WAVE_NAMES, fmWaveFn } from './modules.js';
const NS = 'http://www.w3.org/2000/svg';
const W = 240, CX = 120;
const TOP = 18, STEP = 30, AMP = 24;                                // bars view: the first bar, the gap between bars (the wave under the note bar is one gap long too), how far the wave swings
const ENV_X0 = 12, ENV_X1 = 228, ENV_Y0 = 216, ENV_Y1 = 262, TMAX = 4;  // envelope strip (time runs on a square-root scale so short attacks are easy to set)
// the same colours as the routes and tune views: one per shaker, green for the note you hear
const COLORS = { 1: '#7cc4ff', 2: '#c79bff', 3: '#5fd1b3', 4: '#ff8fb1' }, NOTE_COLOR = '#8bd49c';
const colorOf = (op) => (op ? COLORS[op] : NOTE_COLOR);
const el = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const harmKey = (op) => (op === 1 ? 'harm' : 'harm' + op), sfx = (op) => (op === 1 ? '' : String(op));
const halfLen = (harm) => clamp(26 + 6 * Math.log2(Math.max(0.25, harm)), 8, 50);   // bars stay inside x 70 to 170, so the left edge is free for the numbers
const tX = (t) => ENV_X0 + (ENV_X1 - ENV_X0) * Math.sqrt(clamp(t, 0, TMAX) / TMAX);
const xT = (x) => TMAX * clamp((x - ENV_X0) / (ENV_X1 - ENV_X0), 0, 1) ** 2;
const vY = (v) => ENV_Y1 - clamp(v, 0, 1) * (ENV_Y1 - ENV_Y0);

export function buildFmPicture(node, ctl, { store, hooks, h, relayout, set, carrierOf, first = 1, onSel = () => {} }) {
  const paramsOf = () => (store.graph.nodes.find((x) => x.id === node.id) || node).params;
  const svg = el('svg', { class: 'fmpic', viewBox: `0 0 ${W} 120`, role: 'group', 'aria-label': 'FM map: each modulator as a bar above the note. Pick one to edit it' });
  const envSvg = el('svg', { class: 'fmpic fmenv', viewBox: `0 ${ENV_Y0 - 8} ${W} 62`, role: 'group', 'aria-label': 'Envelope of the picked modulator' });
  let P = paramsOf(), S = fmStructure(P), ys = [], sel = first, noteT = 0, hold = 2, phase = 0, last = 0, raf = 0, sig = '';
  const animated = () => !svg.closest('.no-anim');
  const envOf = (op) => (animated() && op ? fmEnv(P, op, noteT, hold) : 1);

  // one pointer drag on the envelope; onMove gets x and y in picture units
  const drag = (target, onMove) => target.addEventListener('pointerdown', (e) => {
    e.stopPropagation(); e.preventDefault();
    const box = envSvg.getBoundingClientRect(), s = W / box.width, x0 = e.clientX, y0 = e.clientY;
    let moved = false;
    try { target.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    store.gesture?.();   // one drag is one undo step
    const move = (ev) => { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 3) moved = true; if (moved) onMove((ev.clientX - box.left) * s, (ev.clientY - box.top) * s + ENV_Y0 - 8); };
    const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); };
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
  });

  // keyboard: Tab to a handle, arrow keys to change it (shift = bigger steps). onKey gets -1 or 1 for left/down or right/up, and 0 for Home.
  const keys = (target, label, onFocus, onKey) => {
    target.setAttribute('tabindex', '0'); target.setAttribute('role', 'slider'); target.setAttribute('aria-label', label);
    target.addEventListener('focus', onFocus);
    target.addEventListener('keydown', (e) => {
      const dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, Home: 0 }[e.key];
      if (dir === undefined) return;
      e.preventDefault(); e.stopPropagation(); onFocus(); onKey(dir, e.shiftKey);
    });
    target.addEventListener('pointerdown', () => target.blur?.(), { capture: true });
  };
  const value = (target, now, min, max, text) => { put(target, 'aria-valuenow', now); put(target, 'aria-valuemin', min); put(target, 'aria-valuemax', max); put(target, 'aria-valuetext', text); };
  const pickOp = (op) => () => { if (sel !== op) { sel = op; setSel(); } };

  // ================= the map =================
  const barsG = el('g'), axis = el('line', { class: 'fp-axis', x1: CX, x2: CX, y1: 6, y2: 150 });
  const rowG = el('g'), barG = el('g'), waveG = el('g'), hitG = el('g');
  let segRefs = [], rowRefs = {}, lastH = 0, paintWaves = () => {}, legendEl = null, isBars = true;
  barsG.append(rowG, axis, barG, waveG, hitG);
  const harmOf = (op) => Number(P[harmKey(op)]) || 1;
  const rebuild = () => {
    S = fmStructure(P);
    const n = S.rows.length;
    ys = S.rows.map((_, r) => TOP + STEP * (n === 1 ? 1 : r));
    const bottom = ys[n - 1] + STEP + 4;   // the map is only as tall as its rows
    axis.setAttribute('y2', bottom); svg.setAttribute('viewBox', `0 0 ${W} ${bottom}`);
    if (bottom !== lastH) { lastH = bottom; relayout?.(); }
    rowG.replaceChildren(); barG.replaceChildren(); hitG.replaceChildren(); waveG.replaceChildren(); rowRefs = {}; segRefs = [];
    S.rows.forEach((op, r) => {   // one piece of the wave per bar, in that modulator's colour (the last piece, below the note bar, is the note's own wave)
      const glow = el('path', { class: 'fp-wave fp-glow', fill: 'none' }), wave = el('path', { class: 'fp-wave', fill: 'none' });
      const c = colorOf(r < n - 1 ? op : 0); glow.style.setProperty('--c', c); wave.style.setProperty('--c', c);
      waveG.append(glow, wave); segRefs.push({ glow, wave });
    });
    S.rows.forEach((op, r) => {
      const y = ys[r], line = el('line', { class: 'fp-bar' + (op === 0 ? ' fp-note' : ''), y1: y, y2: y });
      const lab = el('text', { class: 'fp-lab', x: 6, y: y + 3 }); lab.textContent = op ? `modulator ${op}` : 'note';
      for (const x of [line, lab]) x.style.setProperty('--c', colorOf(op));
      barG.append(line, lab);
      const ref = rowRefs[op] = { line, lab };
      if (!op) return;
      ref.box = el('rect', { class: 'fp-row', x: 1, y: y - 13, width: W - 2, height: 26, rx: 5 }); ref.box.style.setProperty('--c', colorOf(op));
      rowG.append(ref.box);
      // at the right: what it shakes, when that is not simply the next bar down, and a mark while it also shakes itself
      ref.to = el('text', { class: 'fp-lab fp-mid', x: W - 8, 'text-anchor': 'end' }); ref.to.style.setProperty('--c', colorOf(op));
      ref.fb = el('text', { class: 'fp-lab fp-orange', x: W - 8, 'text-anchor': 'end' }); ref.fb.textContent = '↺ feedback';
      barG.append(ref.to, ref.fb);
      const hit = el('rect', { class: 'fp-pick', x: 0, y: y - 14, width: W, height: 28, tabindex: 0, role: 'button' });
      hit.addEventListener('pointerdown', (e) => e.stopPropagation());
      hit.addEventListener('click', () => pickOp(op)());
      hit.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); pickOp(op)(); } });
      ref.hit = hit; ref.y = y; ref.next = S.rows[r + 1];
      hitG.append(hit);
    });
  };
  const placeBars = () => {
    for (const op of S.rows) {
      const R = rowRefs[op], L = halfLen(op ? harmOf(op) : 1), e = envOf(op), on = op === sel;
      put(R.line, 'x1', CX - L); put(R.line, 'x2', CX + L);
      putStyle(R.line, 'opacity', String((on || !op ? 0.3 : 0.18) + 0.7 * e * (on || !op ? 1 : 0.6))); putStyle(R.line, 'strokeWidth', String(op ? 1.2 + 2 * e + (on ? 0.8 : 0) : 2.6));
      if (!op) continue;
      R.lab.classList.toggle('fp-faint', !on); R.box.classList.toggle('on', on);
      const targets = S.out(op).map((o) => o[1]), chain = targets.length === 1 && targets[0] === R.next;
      const to = chain || !targets.length ? '' : '→ ' + targets.map((j) => (j ? j : 'note')).join(', ');
      const fb = (Number(P['fb' + op]) || 0) > 0;
      putText(R.to, to); put(R.to, 'y', R.y + (fb && to ? -2 : 3));
      putStyle(R.fb, 'display', fb ? '' : 'none'); put(R.fb, 'y', R.y + (to ? 9 : 3));
      put(R.hit, 'aria-pressed', String(on));
      put(R.hit, 'aria-label', `Modulator ${op}: fmh ${harmOf(op)}${targets.length ? ', shakes ' + targets.map((j) => (j ? 'modulator ' + j : 'the note')).join(' and ') : ''}${fb ? ', with feedback' : ''}. Pick it to edit it`);
    }
  };
  const paintBars = () => {
    const n = S.rows.length, sim = fmFlow(P, S, envOf, phase * 0.12, 192, carrierOf());   // the wave runs down the map, towards the note
    const seg = (y0, y1, samples, tail, wide = 1) => {
      const m = samples.length; let d = '';
      for (let k = 0; k < m; k++) { const u = k / (m - 1), pinch = tail ? Math.min(1, u / 0.12) ** 0.6 : Math.sin(Math.PI * u) ** 0.6; d += (k ? 'L' : 'M') + (CX + AMP * wide * pinch * samples[k]).toFixed(1) + ' ' + (y0 + ((y1 - y0) * k) / (m - 1)).toFixed(1) + ' '; }
      return d;
    };
    for (let r = 0; r < n; r++) {
      // under a modulator is what it sends down: its wave times how hard it shakes (index, with the envelope), so a bigger index is a wider wave
      let wide = 1;
      if (r < n - 1) { const op = S.rows[r], sent = S.out(op).reduce((t, o) => t + o[2], 0); wide = clamp(0.15 + (sent * envOf(op)) / 3, 0.15, 1.5); }
      const d = r < n - 1 ? seg(ys[r], ys[r + 1], sim.ops[S.rows[r]] || sim.note, false, wide) : seg(ys[n - 1], ys[n - 1] + STEP, sim.note, true);
      put(segRefs[r].wave, 'd', d); put(segRefs[r].glow, 'd', d);
    }
    placeBars();
  };

  // ================= envelope strip =================
  const envG = el('g');
  const envArea = el('path', { class: 'fp-envfill' }), envLine = el('path', { class: 'fp-envline', fill: 'none' }), holdLine = el('line', { class: 'fp-axis', y1: ENV_Y0 - 4, y2: ENV_Y1 }), play = el('circle', { class: 'fp-tip', r: 3 });
  const base = el('line', { class: 'fp-axis', x1: ENV_X0, x2: ENV_X1, y1: ENV_Y1, y2: ENV_Y1 });
  const hA = el('circle', { class: 'fp-ring fp-grab', r: 5 }), hD = el('circle', { class: 'fp-ring fp-grab', r: 5 });
  envG.append(base, envArea, envLine, holdLine, play, hA, hD);
  const envVals = () => {
    const k = sfx(sel);
    return { a: Math.max(0, Number(P['attack' + k]) || 0), d: Math.max(0.01, Number(P['decay' + k] ?? (sel === 1 ? 0.4 : 0.2))), s: clamp(Number(P['sustain' + k] ?? (sel === 1 ? 0.4 : 1)), 0, 1) };
  };
  const envStep = (key, d, step, min, max) => set(key, Math.round(clamp((Number(P[key]) || 0) + d * step, min, max) * 1000) / 1000);
  keys(hA, 'Modulation envelope attack. Left and right change it', () => {}, (d, big) => { if (d) envStep('attack' + sfx(sel), d, big ? 0.1 : 0.01, 0, 2); });
  hD.setAttribute('tabindex', '0'); hD.setAttribute('role', 'slider'); hD.setAttribute('aria-label', 'Modulation envelope decay and sustain. Left and right change the decay, up and down the sustain level');
  hD.addEventListener('keydown', (e) => {
    const dx = { ArrowRight: 1, ArrowLeft: -1 }[e.key], dy = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (!dx && !dy) return;
    e.preventDefault(); e.stopPropagation();
    const v = envVals(), k = sfx(sel), big = e.shiftKey;
    if (dx) set('decay' + k, Math.round(clamp(v.d + dx * (big ? 0.1 : 0.01), 0.01, 2) * 100) / 100);
    if (dy) set('sustain' + k, Math.round(clamp(v.s + dy * (big ? 0.1 : 0.02), 0, 1) * 100) / 100);
  });
  for (const x of [hA, hD]) x.addEventListener('pointerdown', () => x.blur?.(), { capture: true });
  drag(hA, (x) => set('attack' + sfx(sel), Math.round(clamp(xT(x), 0, 2) * 1000) / 1000));
  drag(hD, (x, y) => {
    const v = envVals(), k = sfx(sel);
    set('decay' + k, Math.round(clamp(xT(x) - v.a, 0.01, 2) * 100) / 100);
    const sv = Math.round(clamp((ENV_Y1 - y) / (ENV_Y1 - ENV_Y0), 0, 1) * 100) / 100; set('sustain' + k, sv);
  });
  const paintEnv = () => {
    envG.style.setProperty('--c', colorOf(sel)); paintWaves();
    const v = envVals(), ta = v.a, td = v.a + v.d, hd = clamp(hold, td + 0.2, TMAX);
    // the engine's own curve (exponential stages, a very short release), sampled; with no envelope the level is simply steady
    const steady = v.s === 1 && !(ta > 0), times = [0];
    for (const [from, to] of [[0, ta], [ta, td]]) if (to > from) for (let i = 1; i <= 16; i++) times.push(from + ((to - from) * i) / 16);
    times.push(Math.max(times[times.length - 1], hd));
    const d = 'M' + times.map((t) => `${tX(t).toFixed(1)} ${vY(steady ? 1 : fmEnv(P, sel, t, hd)).toFixed(1)}`).join('L') + `L${tX(hd + 0.01).toFixed(1)} ${ENV_Y1}`;
    put(envLine, 'd', d); put(envArea, 'd', d + `L${tX(0)} ${ENV_Y1}Z`);
    put(hA, 'cx', tX(ta)); put(hA, 'cy', vY(1)); put(hD, 'cx', tX(td)); put(hD, 'cy', vY(v.s));
    put(holdLine, 'x1', tX(hd)); put(holdLine, 'x2', tX(hd));
    const e = animated() ? fmEnv(P, sel, noteT, hold) : v.s;
    put(play, 'cx', tX(animated() ? noteT : td)); put(play, 'cy', vY(e));
    const rd = steady ? 'steady: no envelope' : `attack ${v.a.toFixed(2)} s · decay ${v.d.toFixed(2)} s · sustain ${Math.round(v.s * 100)}%`;
    value(hA, v.a, 0, 2, `attack ${v.a.toFixed(2)} seconds`); value(hD, v.s, 0, 1, `decay ${v.d.toFixed(2)} seconds, sustain ${Math.round(v.s * 100)} percent`);
    if (envText.textContent !== rd) envText.textContent = rd;
  };
  function setSel() { paintChips(); paintAll(); onSel(sel); }

  svg.append(barsG); envSvg.append(envG);
  const paintAll = () => { if (isBars) paintBars(); paintEnv(); };
  // runs on the shared clock, only while the picture is on screen
  const anim = animate(envSvg, (now, dt, off) => {
    if (off) { paintAll(); return; }
    noteT = (noteT + dt) % (hold + 0.35); phase += 2 * Math.PI * 0.6 * dt;
    paintAll();
  }, { fps: 30 });
  const draw = (p) => {
    P = p || paramsOf();
    const s0 = fmStructure(P);
    hold = fmHold(P, s0.rows.filter(Boolean));
    const s = JSON.stringify([s0.rows, s0.links.map((l) => [l[0], l[1]])]);
    if (s !== sig) { const fresh = !sig; sig = s; rebuild(); if (fresh && !s0.rows.includes(sel) && s0.rows.length > 1) sel = s0.rows[0]; }   // only at first: a modulator turned down to 0 while you are on it stays picked
    S = s0;   // the route strengths change without a rebuild, so the wave must always be worked out from the latest ones
    paintChips(); paintAll(); anim.kick();
  };
  ctl.fmpicture = { draw };
  // ---- the buttons around the drawings ----
  const opBtns = [1, 2, 3, 4].map((op) => {
    const b = h('button', { type: 'button', class: 'fm-opb', style: `--c: ${COLORS[op]}`, title: `Modulator ${op}` }, String(op));
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('click', () => { sel = op; setSel(); });
    return { op, b };
  });
  const envText = h('div', { class: 'fm-envread' }), envHead = h('div', { class: 'fm-envhead' }), knobSlot = h('div', { class: 'fm-knobs' });
    function paintChips() {
    opBtns.forEach(({ op, b }) => { b.setAttribute('aria-pressed', String(op === sel)); b.classList.toggle('on', op === sel); b.classList.toggle('off', !S.rows.includes(op)); });
  }
  const legend = h('div', { class: 'fm-legend' }, h('b', {}, 'Bars'), ': one per modulator, the note you hear at the bottom. Tap one to pick it; the knobs under the map are its own. A longer bar is a higher pitch (', h('b', {}, 'fmh'), '). The wave under a bar is wider the harder that modulator shakes (', h('b', {}, 'fm'), '). ', h('b', { style: 'color:#ffb454' }, '↺ feedback'), ' marks one that also shakes itself (fm11, fm22 …), which adds grit and noise that is not in tune with the note. An arrow names what a modulator shakes when that is not the next bar down. Below the knobs, the ', h('b', {}, 'envelope'), ' of the picked modulator: drag the first dot for attack, the second for decay and sustain.');
  // the wave each shaker plays (sine, triangle, saw or square), for the picked shaker
  const glyph = (name) => {
    const sv = el('svg', { viewBox: '0 0 24 14', width: 24, height: 14 }), pa = el('path', { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linejoin': 'round' });
    let d = ''; for (let k = 0; k <= 48; k++) d += (k ? 'L' : 'M') + (1 + (22 * k) / 48).toFixed(1) + ' ' + (7 - fmWaveFn(name, k / 48) * 5).toFixed(1);
    pa.setAttribute('d', d); sv.append(pa); return sv;
  };
  const wbtns = FM_WAVE_NAMES.map((w) => h('button', { type: 'button', class: 'fm-wv', title: `The picked modulator plays a ${w} wave` + (w === 'sine' ? ' (the cleanest)' : ' (adds overtones of its own)'), onclick: () => { if (sel) set(OWAVE[sel - 1], w); } }, glyph(w)));
  const wlab = h('span', { class: 'fm-envl' }, 'wave of 1');
  const wrow = h('div', { class: 'fm-waverow fp-waverow', role: 'group', 'aria-label': 'The wave the picked modulator plays' }, wlab, wbtns);
  wrow.addEventListener('pointerdown', (e) => e.stopPropagation());
  paintWaves = () => { envHead.textContent = `how modulator ${sel} changes over a note`; wlab.textContent = `wave of ${sel}`; FM_WAVE_NAMES.forEach((w, i) => wbtns[i].classList.toggle('on', (P[OWAVE[sel - 1]] || 'sine') === w)); };
  legendEl = legend;
  const topRow = h('div', { class: 'fm-toprow' }, h('span', { class: 'fm-envl' }, 'modulator'), h('div', { class: 'fm-opbs', role: 'group', 'aria-label': 'Which modulator to edit' }, opBtns.map((x) => x.b)));
  topRow.addEventListener('pointerdown', (e) => e.stopPropagation());
  const wrap = h('div', { class: 'fmpicwrap' }, svg, knobSlot, envHead, envSvg, envText, wrow);
  draw(node.params);
  return { el: wrap, knobSlot, opRow: topRow, legend, sel: () => sel, pick(op) { if (op !== sel) { sel = op; setSel(); } }, draw, setView(bars) { isBars = !!bars; svg.style.display = isBars ? '' : 'none'; if (legendEl) legendEl.style.display = isBars ? '' : 'none'; draw(P); } };
}
