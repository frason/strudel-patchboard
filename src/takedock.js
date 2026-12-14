// The Take editor: a full-width view at the bottom of the screen for working on one Take's notes.
//   piano roll with a bar ruler and a piano on the left, a velocity lane, selecting (click, shift-click, drag a box), moving, resizing, copying,
//   quantize with strength, legato, transpose, stretch, reverse, zoom, the key it was played in, and the playhead while the music plays.
// The notes live in the Take module's params (events); every change goes through `edit`, which the app stores as one undo step per gesture.
import { icon } from './icons.js';
import { MODULES, ROOTS, SCALES, TAKE_GRIDS } from './modules.js';
import { effectiveKey, nodeById } from './graph.js';
import * as E from './takeedit.js';
import { detectKey, referenceKey, inKey } from './takekey.js';

const KEYW = 54, RULER = 24, VELH = 60, MINROW = 6, MAXROW = 44;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BLACK = new Set([1, 3, 6, 8, 10]);
const nn = (n) => NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
const store_ = (k, d) => { try { const v = localStorage.getItem('pb.td.' + k); return v === null ? d : Number(v); } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem('pb.td.' + k, String(v)); } catch { /* private mode */ } };

// opts: { host, store, h, edit(id, events), setParams(id, patch), rerecord(id), restore(id, i), undo(), redo(), toast(msg) }
export function createTakeDock(opts) {
  const { store, h } = opts;
  let id = null, sel = new Set(), tool = 'draw', clip = [], cursor = 0, head = null, dirty = false, raf = 0;
  let px = store_('px', 48), rh = store_('rh', 16), rhE = rh, x0 = 0, lo = 48;   // pixels per beat, pixels per row, first beat shown, lowest note shown
  let showKey = true, showScale = true, drag = null, hover = null, lastSpan = 16;
  let audio = null;

  const node = () => (id ? nodeById(store.graph, id) : null);
  const P = () => node()?.params || {};
  const evs = () => (Array.isArray(P().events) ? P().events : []);
  const bpb = () => Number(P().beats) || 4;
  const grid = () => Number(P().grid) || 4;
  const keyIn = () => { const n = node(); return n ? effectiveKey(store.graph, n) : null; };
  const ref = () => referenceKey(evs(), { root: P().refroot, scale: P().refscale });

  // ---------- the pieces ----------
  const roll = h('canvas', { class: 'td-roll', tabindex: 0, role: 'application', 'aria-label': 'Piano roll of this take. Click to add notes, drag to move them, Delete removes the selected notes.' });
  const vel = h('canvas', { class: 'td-vel', 'aria-label': 'How hard each note is played. Drag a bar up or down.' });
  const hscroll = h('input', { type: 'range', class: 'td-hscroll', min: 0, max: 100, step: 0.01, value: 0, 'aria-label': 'Scroll through the take' });
  const status = h('span', { class: 'td-status', role: 'status' });
  const stage = h('div', { class: 'td-stage' }, roll, vel, hscroll);
  const bar = h('div', { class: 'td-bar' });
  const grip = h('div', { class: 'td-grip', role: 'separator', 'aria-orientation': 'horizontal', 'aria-label': 'Resize the take editor', tabindex: 0, title: 'Drag to resize (double-click to reset)' });
  const root = h('section', { class: 'takedock', id: 'takedock', hidden: true, 'aria-label': 'Take editor' }, grip, bar, stage);
  opts.host.append(root);
  const ctx = roll.getContext('2d'), vctx = vel.getContext('2d');

  // ---------- small control makers ----------
  const stop = (el) => { el.addEventListener('keydown', (e) => e.stopPropagation()); return el; };
  const btn = (label, title, fn, cls = '') => { const b = h('button', { type: 'button', class: 'btn sm ' + cls, title }, label); b.addEventListener('click', () => { fn(); roll.focus({ preventScroll: true }); }); return b; };
  const sel_ = (label, options, onchange, title = '') => { const s = stop(h('select', { class: 'sel td-sel', 'aria-label': label, title: title || label }, ...options.map((o) => (Array.isArray(o) ? h('option', { value: String(o[0]) }, o[1]) : h('option', { value: String(o) }, String(o)))))); s.addEventListener('change', () => onchange(s.value)); return s; };
  const num_ = (label, min, max, step, onchange, w = 58) => { const i = stop(h('input', { type: 'number', class: 'txt td-num', min, max, step, 'aria-label': label, title: label })); i.style.width = w + 'px'; i.addEventListener('change', () => { const v = Number(i.value); if (Number.isFinite(v)) onchange(clamp(v, min, max)); }); return i; };
  const grp = (title, ...kids) => h('div', { class: 'td-grp' }, h('span', { class: 'td-gt' }, title), ...kids);
  const check = (label, on, fn, title = '') => { const c = h('input', { type: 'checkbox', checked: on }); c.addEventListener('change', () => fn(c.checked)); return h('label', { class: 'td-chk', title }, c, ' ' + label); };

  const nameIn = stop(h('input', { type: 'text', class: 'txt td-name', maxlength: 40, 'aria-label': 'Name of this take' }));
  nameIn.addEventListener('change', () => id && opts.setParams(id, { name: nameIn.value.trim() || 'Take' }));
  const closeBtn = h('button', { type: 'button', class: 'btn sm td-close', title: 'Close the editor', 'aria-label': 'Close the take editor' }, icon('close', 13));
  closeBtn.addEventListener('click', () => close());
  const toolDraw = btn([icon('draw', 13), ' Draw'], 'Click empty space to add a note. Drag a note to move it. Hold Shift and drag to select several.', () => setTool('draw'));
  const toolSel = btn([icon('marquee', 13), ' Select'], 'Drag a box to select notes. Drag a selected note to move all of them.', () => setTool('select'));
  const undoB = btn(icon('undo', 14), 'Undo', () => opts.undo()), redoB = btn(icon('redo', 14), 'Redo', () => opts.redo());
  undoB.setAttribute('aria-label', 'Undo'); redoB.setAttribute('aria-label', 'Redo');
  const oldSel = stop(h('select', { class: 'sel td-sel', 'aria-label': 'Earlier takes' }));
  oldSel.addEventListener('change', () => { const i = Number(oldSel.value); oldSel.value = ''; if (Number.isInteger(i) && id) opts.restore(id, i); });
  const bpmIn = num_('Tempo of the take in beats per minute', 20, 300, 1, (v) => id && opts.setParams(id, { bpm: v }), 56);
  const beatsIn = num_('Beats in a bar', 1, 12, 1, (v) => id && opts.setParams(id, { beats: Math.round(v) }), 44);
  // the length of the take in whole bars. Shorter than the last note cuts the notes that are past the end (Undo brings them back); 0 follows the last note.
  function applyLength(bars) {
    if (!id) return;
    bars = Math.round(clamp(bars, 0, 512));
    if (bars === 0) return opts.setLength(id, 0);
    const end = bars * bpb(), r = E.trimTo(evs(), end);
    opts.setLength(id, end, r.removed || r.cut ? r.events : null);
    if (r.removed || r.cut) say(`cut at bar ${bars + 1}: ${r.removed} note${r.removed === 1 ? '' : 's'} removed, ${r.cut} shortened (Undo brings them back)`);
  }
  const barsIn = num_('Length of the take in bars (0 follows the last note)', 0, 512, 1, (v) => applyLength(v), 52);
  const curBars = () => E.takeBars(evs(), bpb(), P().len);
  const barsLabel = h('span', { class: 'td-barslabel', 'aria-live': 'polite' }, '');
  const lenGrp = h('span', { class: 'td-grp td-len', title: 'How long the take is, in bars. You can also drag the end line on the roll.' },
    btn('−', 'One bar shorter', () => applyLength(curBars() - 1)), barsLabel, btn('+', 'One bar longer', () => applyLength(curBars() + 1)));
  const snapSel = sel_('Snap to', TAKE_GRIDS, (v) => id && opts.setParams(id, { grid: Number(v) }), 'How finely notes snap to the beat, in the editor and in the code');
  const qStrength = stop(h('input', { type: 'range', min: 0, max: 100, step: 5, value: 100, class: 'td-range', 'aria-label': 'Quantize strength', title: 'How far each note moves toward the grid: 100% puts it exactly on a step' }));
  const qVal = h('span', { class: 'td-val' }, '100%');
  qStrength.addEventListener('input', () => { qVal.textContent = qStrength.value + '%'; });
  const qStart = true; let qLen = false;
  const doQuantize = () => change(E.quantize(evs(), sel, { grid: grid(), strength: Number(qStrength.value) / 100, start: qStart, length: qLen }), 'quantized');
  const velIn = stop(h('input', { type: 'range', min: 0, max: 100, step: 1, value: 80, class: 'td-range', 'aria-label': 'Loudness for the selected notes' }));
  velIn.addEventListener('input', () => change(E.setVelocity(evs(), sel, Number(velIn.value) / 100), '', true));
  const refRoot = sel_('Key it was played in', ['auto', ...ROOTS], (v) => id && opts.setParams(id, { refroot: v }), 'The key you played in. Auto reads it from your notes.');
  const refScale = sel_('Scale it was played in', ['auto', ...Object.keys(SCALES)], (v) => id && opts.setParams(id, { refscale: v }));
  const keyInfo = h('span', { class: 'td-keyinfo' });
  const zoomX = stop(h('input', { type: 'range', min: 12, max: 200, step: 1, value: px, class: 'td-range', 'aria-label': 'Zoom in time' }));
  zoomX.addEventListener('input', () => { setZoom(Number(zoomX.value)); });
  const zoomY = stop(h('input', { type: 'range', min: MINROW, max: MAXROW, step: 1, value: rh, class: 'td-range', 'aria-label': 'Height of the note rows' }));
  zoomY.addEventListener('input', () => { rh = Number(zoomY.value); keep('rh', rh); redraw(); });

  // the main row is what is used all the time and stays on one line; "More" opens the rest under it
  const cell = (title, ...kids) => h('div', { class: 'td-cell' }, h('div', { class: 'td-cap' }, title), h('div', { class: 'td-ctl' }, ...kids));
  const more = h('div', { class: 'td-more', id: 'td-more', hidden: true },
    cell('Tempo and length', h('label', {}, bpmIn, ' BPM'), h('label', {}, beatsIn, ' beats'), h('label', {}, barsIn, ' bars (0 = follow the notes)')),
    cell('Quantize (to the snap)', h('label', {}, 'strength ', qStrength, ' ', qVal), check('lengths too', false, (v) => { qLen = v; }, 'Also snap how long each note lasts')),
    cell('Move or stretch', btn('−12', 'Down an octave', () => move(0, -12)), btn('−1', 'Down a half step', () => move(0, -1)), btn('+1', 'Up a half step', () => move(0, 1)), btn('+12', 'Up an octave', () => move(0, 12)),
      btn('×½', 'Twice as fast', () => change(E.stretch(evs(), sel, 0.5), 'stretched')), btn('×2', 'Twice as slow', () => change(E.stretch(evs(), sel, 2), 'stretched')), btn('Reverse', 'Play the selected notes backwards', () => change(E.reverse(evs(), sel), 'reversed'))),
    cell('Loudness of selected', velIn),
    cell('Played in', refRoot, refScale, btn('Detect', 'Read the key from your notes and write it into these two boxes', () => detect()), keyInfo),
    cell('Earlier takes', oldSel));
  const moreBtn = h('button', { type: 'button', class: 'btn sm td-morebtn', 'aria-expanded': 'false', 'aria-controls': 'td-more', title: 'Tempo, quantize options, transpose, stretch, loudness and the key' }, 'More ▾');
  const setMore = (on) => { more.hidden = !on; moreBtn.replaceChildren('More ', icon(on ? 'up' : 'down', 12)); moreBtn.setAttribute('aria-expanded', String(on)); keep('more', on ? 1 : 0); redraw(); };
  moreBtn.addEventListener('click', () => setMore(more.hidden));
  const zl = (t, el) => h('label', { class: 'td-zoom' }, t, el);
  const row1 = h('div', { class: 'td-row td-main' }, nameIn,
    grp('tool', toolDraw, toolSel), h('span', { class: 'td-pair' }, undoB, redoB),
    grp('snap', snapSel), h('span', { class: 'td-pair' }, btn('Quantize', 'Move the selected notes (or all of them) toward the grid. Options are under More. Undo puts them back.', doQuantize, 'td-go'), btn('Legato', 'Each selected note lasts until the next one starts', () => change(E.legato(evs(), sel), 'legato')), btn('Delete', 'Remove the selected notes (Delete)', () => del())),
    lenGrp,
    grp('zoom', zl('↔', zoomX), zl('↕', zoomY), btn('Fit', 'Show the whole take', () => fit())),
    h('span', { class: 'sp' }), status, btn([icon('record', 11), ' Re-record'], 'Play this take again. The one you replace is kept under Earlier takes (under More).', () => id && opts.rerecord(id), 'td-rec'), moreBtn, closeBtn);
  bar.append(row1, more);
  setMore(store_('more', 0) === 1);

  // ---------- state helpers ----------
  const setTool = (t) => { tool = t; toolDraw.classList.toggle('on', t === 'draw'); toolSel.classList.toggle('on', t === 'select'); roll.style.cursor = t === 'draw' ? 'crosshair' : 'default'; };
  function change(next, msg, soft = false) { if (!id) return; opts.edit(id, next, soft ? 'td:vel' : null); if (msg) say(msg + (sel.size ? ` ${sel.size} note${sel.size === 1 ? '' : 's'}` : ' all notes')); }
  function move(dt, dn) { change(E.nudge(evs(), sel, dt, dn)); }
  function del() { if (!sel.size) return; const r = E.remove(evs(), sel); sel = r.sel; change(r.events); }
  function duplicate() { const r = E.duplicate(evs(), sel, { grid: grid() }); if (!r.sel.size) return; sel = r.sel; change(r.events); }
  function detect() { const d = detectKey(evs()); if (!d || !id) return say('No notes to read a key from'); opts.setParams(id, { refroot: d.root, refscale: d.scale }); say(`Played in ${d.root} ${d.scale} (${Math.round(d.fit * 100)}% of the notes fit)`); }
  let said = '', saidAt = 0, counts = '';
  function say(t) { said = t; saidAt = Date.now(); status.textContent = t; }
  const geom = () => { const W = roll.clientWidth, H = roll.clientHeight, rows = Math.max(4, Math.round((H - RULER) / rh)); rhE = (H - RULER) / rows; return { W, H, rows, span: Math.max(1, (W - KEYW) / px) }; };
  const clampView = () => { const g = geom(), end = Math.max(bpb() * 2, E.takeBars(evs(), bpb(), P().len) * bpb() + bpb()); x0 = clamp(x0, 0, Math.max(0, end - g.span * 0.25)); lo = clamp(lo, 0, 127 - g.rows + 1); lastSpan = end; };
  function setZoom(v, anchorBeat) { const g = geom(), a = anchorBeat ?? x0 + g.span / 2, f = (a - x0) / g.span; px = clamp(v, 12, 200); keep('px', px); const g2 = geom(); x0 = a - f * g2.span; zoomX.value = px; clampView(); redraw(); }
  function fit() {
    const ev = evs(), g = geom();
    if (!ev.length) { x0 = 0; lo = 48; return redraw(); }
    const end = Math.max(...ev.map((e) => e.t + e.d)), a = Math.min(...ev.map((e) => e.n)), b = Math.max(...ev.map((e) => e.n));
    px = clamp(Math.floor((g.W - KEYW - 26) / Math.max(bpb(), end, curBars() * bpb())), 12, 200);   // the whole take, with its end line in view
    zoomX.value = px; x0 = 0;
    rh = clamp(Math.floor((g.H - RULER) / (b - a + 3)), MINROW, MAXROW); keep('rh', rh); zoomY.value = rh;   // as many rows as the notes span, when they fit
    lo = clamp(Math.floor((a + b) / 2 - geom().rows / 2), 0, 127); redraw();
  }
  const xOf = (beat) => KEYW + (beat - x0) * px;
  const yOf = (n) => RULER + (geom().rows - 1 - (n - lo)) * rhE;
  const beatOf = (x) => x0 + (x - KEYW) / px;
  const noteOf = (y) => lo + geom().rows - 1 - Math.floor((y - RULER) / rhE);
  const posOf = (e, el = roll) => { const r = el.getBoundingClientRect(); return { x: (e.clientX - r.left) * (el.clientWidth / r.width), y: (e.clientY - r.top) * (el.clientHeight / r.height) }; };

  // ---------- audition ----------
  function tone(n, v = 0.8) {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
      o.type = 'triangle'; o.frequency.value = 440 * 2 ** ((n - 69) / 12);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18 * Math.max(0.2, v), t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.4);
    } catch { /* no audio available */ }
  }

  // ---------- drawing ----------
  function redraw() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); }
  function size(c, cx, w, hgt) { const d = Math.min(2, window.devicePixelRatio || 1), W = Math.round(w * d), H = Math.round(hgt * d); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } cx.setTransform(d, 0, 0, d, 0, 0); }
  function paint() {
    if (root.hidden || !id) return;
    const n = node(); if (!n) return close();
    const W = roll.clientWidth, H = roll.clientHeight; if (!W || !H) return;
    size(roll, ctx, W, H); size(vel, vctx, vel.clientWidth, vel.clientHeight);
    clampView();
    const g = geom(), ev = evs(), c = ctx, key = keyIn(), r = ref(), A = SCALES[r.scale] || SCALES.major, rp = Math.max(0, ROOTS.indexOf(r.root));
    c.clearRect(0, 0, W, H); c.fillStyle = '#0b0f13'; c.fillRect(0, 0, W, H);
    // rows: black keys darker, the key it was played in tinted, the root marked
    for (let k = 0; k < g.rows; k++) {
      const m = lo + k, y = yOf(m), pc = ((m % 12) + 12) % 12, inScale = A.includes((pc - rp + 12) % 12);
      c.fillStyle = BLACK.has(pc) ? '#0d1217' : '#10161c'; c.fillRect(KEYW, y, W - KEYW, rhE);
      if (showScale && inScale) { c.fillStyle = (pc - rp + 12) % 12 === 0 ? 'rgba(120,214,139,.16)' : 'rgba(120,214,139,.06)'; c.fillRect(KEYW, y, W - KEYW, rhE); }
      c.fillStyle = '#1a232b'; c.fillRect(KEYW, y + rhE - 1, W - KEYW, 1);
    }
    // beat and bar lines; finer lines for the snap grid when there is room
    const first = Math.floor(x0), last = Math.ceil(x0 + g.span), gr = grid();
    for (let b = first; b <= last; b++) {
      const x = xOf(b), bar = b % bpb() === 0;
      if (px / gr >= 7 && px >= 30) for (let s = 1; s < gr; s++) { c.strokeStyle = '#141b22'; c.beginPath(); c.moveTo(xOf(b + s / gr), RULER); c.lineTo(xOf(b + s / gr), H); c.stroke(); }
      c.strokeStyle = bar ? '#46586a' : '#1e2831'; c.lineWidth = bar ? 1.5 : 1; c.beginPath(); c.moveTo(x, RULER); c.lineTo(x, H); c.stroke(); c.lineWidth = 1;
    }
    // where the take ends
    const endBeat = (drag?.endBars ? drag.endBars : E.takeBars(ev, bpb(), P().len)) * bpb();
    c.fillStyle = 'rgba(0,0,0,.35)'; if (xOf(endBeat) < W) c.fillRect(Math.max(KEYW, xOf(endBeat)), RULER, W, H);
    { const ex = xOf(endBeat); if (ex >= KEYW && ex <= W) { c.strokeStyle = '#78d68b'; c.lineWidth = 2; c.beginPath(); c.moveTo(ex, 0); c.lineTo(ex, H); c.stroke(); c.lineWidth = 1; c.fillStyle = '#78d68b'; c.beginPath(); c.moveTo(ex - 9, 1); c.lineTo(ex, 1); c.lineTo(ex, RULER - 3); c.lineTo(ex - 9, RULER - 9); c.closePath(); c.fill(); c.fillStyle = '#0b0f13'; c.font = '700 10px ui-monospace, Menlo, monospace'; c.textAlign = 'right'; c.fillText('end', ex - 11, 15); } }
    // With a Key plugged in the pink notes are what you hear (filled) and the orange ones, drawn as outlines, are what was played: they are the ones you edit
    const mv = key && showKey ? inKey(ev, { root: P().refroot, scale: P().refscale }, key) : null, moved = !!mv && !mv.same;
    if (moved) mv.events.forEach((m, i) => {
      const o = ev[i], x = xOf(o.t), w = Math.max(4, o.d * px - 1), y = yOf(m.n); if (x + w < KEYW || x > W || y < RULER - rhE || y > H) return;
      const x1 = Math.max(KEYW, x), w1 = w - (x1 - x);
      c.fillStyle = `rgba(232,121,201,${0.45 + 0.55 * clamp(o.v, 0, 1)})`; c.fillRect(x1, y + 1, w1, rhE - 2);
      if (w1 > 26 && rhE >= 12) { c.fillStyle = 'rgba(40,6,28,.9)'; c.font = '600 11px ui-monospace, Menlo, monospace'; c.textAlign = 'left'; c.fillText(nn(m.n), x1 + 3, y + rhE - 4); }
    });
    // the notes as played
    ev.forEach((e, i) => {
      const x = xOf(e.t), w = Math.max(4, e.d * px - 1), y = yOf(e.n); if (x + w < KEYW || x > W || y < RULER - rhE || y > H) return;
      const on = sel.has(i), x1 = Math.max(KEYW, x), w1 = w - (x1 - x);
      if (moved) { c.strokeStyle = on ? '#fff' : `rgba(240,176,96,${0.55 + 0.45 * clamp(e.v, 0, 1)})`; c.lineWidth = on ? 2 : 1.5; c.strokeRect(x1 + 0.75, y + 1.75, Math.max(2, w1 - 1.5), rhE - 3.5); c.lineWidth = 1; if (on) { c.fillStyle = 'rgba(255,214,140,.25)'; c.fillRect(x1 + 1, y + 2, w1 - 2, rhE - 4); } return; }
      c.fillStyle = on ? `rgba(255,214,140,${0.55 + 0.45 * e.v})` : `rgba(232,168,90,${0.35 + 0.65 * clamp(e.v, 0, 1)})`; c.fillRect(x1, y + 1, w1, rhE - 2);
      if (on) { c.strokeStyle = '#fff'; c.strokeRect(x1 + 0.5, y + 1.5, w1 - 1, rhE - 3); }
      if (w1 > 26 && rhE >= 12) { c.fillStyle = 'rgba(20,14,6,.85)'; c.font = '600 11px ui-monospace, Menlo, monospace'; c.textAlign = 'left'; c.fillText(nn(e.n), x1 + 3, y + rhE - 4); }
    });
    // the piano
    for (let k = 0; k < g.rows; k++) {
      const m = lo + k, y = yOf(m), pc = ((m % 12) + 12) % 12;
      c.fillStyle = BLACK.has(pc) ? '#1b2128' : '#d8dee4'; c.fillRect(0, y, KEYW - 2, rhE - 1);
      if (pc === 0 || rhE >= 14) { c.fillStyle = BLACK.has(pc) ? '#9aa7b3' : '#3b4651'; c.font = '10px ui-monospace, Menlo, monospace'; c.textAlign = 'right'; if (pc === 0 || rhE >= 16) c.fillText(nn(m), KEYW - 6, y + rhE - 4); }
    }
    // the ruler: bar numbers, then the cursor and the playhead
    c.fillStyle = '#141b22'; c.fillRect(0, 0, W, RULER); c.fillStyle = '#6f8290'; c.font = '11px ui-monospace, Menlo, monospace'; c.textAlign = 'left';
    for (let b = first; b <= last; b++) { if (b % bpb() === 0 && xOf(b) >= KEYW - 2) { c.fillStyle = '#e6ebf0'; c.font = '700 12px ui-monospace, Menlo, monospace'; c.fillText(String(b / bpb() + 1), xOf(b) + 5, 16); c.fillStyle = '#6f8290'; c.font = '11px ui-monospace, Menlo, monospace'; } else if (px >= 60 && xOf(b) >= KEYW) { c.fillStyle = '#56667a'; c.fillText('·' + String((b % bpb()) + 1), xOf(b) + 3, 16); c.fillStyle = '#6f8290'; } }
    c.fillStyle = '#0b0f13'; c.fillRect(0, 0, KEYW, RULER); c.fillStyle = '#6f8290'; c.textAlign = 'center'; c.fillText('bar', KEYW / 2, 16);
    if (drag?.box) { const b = drag.box; c.fillStyle = 'rgba(120,214,139,.12)'; c.strokeStyle = 'rgba(120,214,139,.9)'; c.fillRect(Math.min(b.x1, b.x2), Math.min(b.y1, b.y2), Math.abs(b.x2 - b.x1), Math.abs(b.y2 - b.y1)); c.strokeRect(Math.min(b.x1, b.x2) + .5, Math.min(b.y1, b.y2) + .5, Math.abs(b.x2 - b.x1), Math.abs(b.y2 - b.y1)); }
    if (cursor >= x0 && cursor <= x0 + g.span) { c.strokeStyle = 'rgba(120,214,139,.8)'; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(xOf(cursor), 0); c.lineTo(xOf(cursor), H); c.stroke(); c.setLineDash([]); }
    if (head !== null) { const x = xOf(head); if (x >= KEYW && x <= W) { c.strokeStyle = '#ff5a4d'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); c.lineWidth = 1; } }
    // the velocity lane: one bar for each note, under the note
    const VW = vel.clientWidth, VH = vel.clientHeight, v = vctx; v.clearRect(0, 0, VW, VH); v.fillStyle = '#0b0f13'; v.fillRect(0, 0, VW, VH);
    v.fillStyle = '#0b0f13'; v.fillRect(0, 0, KEYW, VH); v.fillStyle = '#6f8290'; v.font = '10px ui-monospace, Menlo, monospace'; v.textAlign = 'center'; v.fillText('loud', KEYW / 2, 13); v.fillText('soft', KEYW / 2, VH - 6);
    for (const q of [0.25, 0.5, 0.75]) { v.fillStyle = '#18212a'; v.fillRect(KEYW, VH - 4 - q * (VH - 8), VW - KEYW, 1); }
    for (let b = first; b <= last; b++) { v.strokeStyle = b % bpb() === 0 ? '#3a4a58' : '#18212a'; v.beginPath(); v.moveTo(xOf(b), 0); v.lineTo(xOf(b), VH); v.stroke(); }
    ev.forEach((e, i) => { const x = xOf(e.t); if (x < KEYW - 4 || x > VW) return; const hh = e.v * (VH - 8), on = sel.has(i); v.fillStyle = on ? '#ffd68c' : '#e8a85a'; v.fillRect(x, VH - 4 - hh, 5, hh); v.fillRect(x - 2, VH - 6 - hh, 9, 4); });
    // the sliders and the readouts
    const total = Math.max(1, lastSpan), maxX0 = Math.max(0, total - g.span * 0.25);
    hscroll.max = String(maxX0 || 1); hscroll.value = String(x0); hscroll.disabled = maxX0 <= 0;
    const sub = Date.now() - saidAt < 4000 ? said : hover ? `bar ${Math.floor(hover.beat / bpb()) + 1}, beat ${(Math.floor(hover.beat) % bpb()) + 1}${hover.beat % 1 ? '.' + Math.round((hover.beat % 1) * 100) : ''} · ${nn(hover.n)}` : counts;
    if (status.textContent !== sub) status.textContent = sub;
  }

  // ---------- the roll: pointer ----------
  roll.addEventListener('pointermove', (e) => {
    if (drag) return;
    const p = posOf(e), beat = beatOf(p.x), n = noteOf(p.y);
    hover = p.x >= KEYW && p.y >= RULER ? { beat: Math.max(0, beat), n } : null;
    if (p.x >= KEYW && Math.abs(p.x - xOf(curBars() * bpb())) <= 4) { roll.style.cursor = 'ew-resize'; roll.title = 'Drag to change how long the take is'; redraw(); return; }
    roll.title = '';
    if (hover) { const i = E.noteAt(evs(), beat, n); roll.style.cursor = i >= 0 ? ((evs()[i].t + evs()[i].d - beat) * px <= 7 ? 'ew-resize' : 'grab') : tool === 'draw' ? 'crosshair' : 'default'; }
    redraw();
  });
  roll.addEventListener('pointerleave', () => { hover = null; redraw(); });
  roll.addEventListener('pointerdown', (e) => {
    e.preventDefault(); roll.focus({ preventScroll: true });
    const p = posOf(e), ev = evs().map((x) => ({ ...x })), gr = grid(), step = 1 / gr, snap = (b) => Math.max(0, E.snapBeat(b, gr));
    const endX = xOf(curBars() * bpb());
    if (p.x >= KEYW && Math.abs(p.x - endX) <= 7 && (p.y < RULER || E.noteAt(ev, beatOf(p.x), noteOf(p.y)) < 0 || Math.abs(p.x - endX) <= 3)) {   // the end line: drag it to the bar you want
      try { roll.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      drag = { endBars: curBars() }; redraw();
      const move = (m) => { const q = posOf(m); drag.endBars = Math.max(1, Math.round(beatOf(q.x) / bpb())); redraw(); say(`ends after bar ${drag.endBars}`); };
      const up = () => { roll.removeEventListener('pointermove', move); roll.removeEventListener('pointerup', up); roll.removeEventListener('pointercancel', up); const to = drag.endBars; drag = null; if (to !== curBars()) applyLength(to); redraw(); };
      roll.addEventListener('pointermove', move); roll.addEventListener('pointerup', up); roll.addEventListener('pointercancel', up);
      return;
    }
    if (p.x < KEYW && p.y >= RULER) { const n = noteOf(p.y); tone(n); return; }                                         // the piano: hear the note
    if (p.y < RULER) { cursor = Math.max(0, snap(beatOf(p.x))); redraw(); return; }                                    // the ruler: put the cursor there
    const beat = beatOf(p.x), n = noteOf(p.y), i = E.noteAt(ev, beat, n);
    const finish = (up, move) => { roll.removeEventListener('pointermove', move); roll.removeEventListener('pointerup', up); roll.removeEventListener('pointercancel', up); drag = null; redraw(); };
    try { roll.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    cursor = Math.max(0, snap(beat));
    if (i >= 0) {   // a note: select it, then move it or lengthen it
      const mode = (ev[i].t + ev[i].d - beat) * px <= 7 ? 'size' : 'move';
      if (e.shiftKey) { if (sel.has(i)) sel.delete(i); else sel.add(i); } else if (!sel.has(i)) sel = new Set([i]);
      if (e.shiftKey && !sel.has(i)) { redraw(); return; }
      let base = ev, sets = new Set(sel), copied = false, lastN = ev[i].n;
      drag = { mode };
      if (mode === 'move') tone(ev[i].n, ev[i].v);
      redraw();
      const move = (m) => {
        const q = posOf(m), db = beatOf(q.x) - beat, dn = noteOf(q.y) - n;
        if (!copied && m.altKey && mode === 'move' && (Math.abs(db) > 0.01 || dn)) {   // Alt: drag a copy and leave the original where it was
          const r = E.paste(ev, [...sets].map((k) => ev[k]), Math.min(...[...sets].map((k) => ev[k].t)));
          base = r.events; sets = new Set(r.sel); sel = new Set(r.sel); copied = true;
        }
        const out = base.map((x) => ({ ...x }));
        let ddt = snap(ev[i].t + db) - ev[i].t;
        const minT = Math.min(...[...sets].map((k) => base[k].t)); if (minT + ddt < 0) ddt = -minT;
        for (const k of sets) {
          if (mode === 'size') out[k] = { ...base[k], d: Math.max(step, E.snapBeat(base[k].d + db, gr)) };
          else out[k] = { ...base[k], t: Math.round((base[k].t + ddt) * 1000) / 1000, n: clamp(base[k].n + dn, 0, 127) };
        }
        opts.edit(id, out, 'td:drag');
        const k0 = copied ? ev.length : i;
        if (mode === 'move' && out[k0] && out[k0].n !== lastN) { lastN = out[k0].n; tone(lastN, out[k0].v); }
      };
      const up = () => finish(up, move);
      roll.addEventListener('pointermove', move); roll.addEventListener('pointerup', up); roll.addEventListener('pointercancel', up);
      return;
    }
    if (tool === 'select' || e.shiftKey) {   // empty space: drag a box
      const add = e.shiftKey, before = new Set(sel); if (!add) sel = new Set();
      drag = { box: { x1: p.x, y1: p.y, x2: p.x, y2: p.y } }; redraw();
      const move = (m) => {
        const q = posOf(m); drag.box.x2 = clamp(q.x, KEYW, roll.clientWidth); drag.box.y2 = clamp(q.y, RULER, roll.clientHeight);
        const b = drag.box, hit = E.inBox(evs(), beatOf(b.x1), beatOf(b.x2), noteOf(b.y1), noteOf(b.y2));
        sel = add ? new Set([...before, ...hit]) : hit; redraw();
      };
      const up = () => { finish(up, move); say(sel.size ? `${sel.size} note${sel.size === 1 ? '' : 's'} selected` : ''); };
      roll.addEventListener('pointermove', move); roll.addEventListener('pointerup', up); roll.addEventListener('pointercancel', up);
      return;
    }
    // draw: a new note one step long that the drag can lengthen
    sel = new Set([ev.length]);
    ev.push({ t: snap(beat), d: step, n: clamp(n, 0, 127), v: Number(velIn.value) / 100 || 0.8 });
    opts.edit(id, ev.map((x) => ({ ...x })), 'td:draw'); tone(n);
    drag = { mode: 'new' };
    const t0 = ev[ev.length - 1].t;
    const move = (m) => { const q = posOf(m), d = Math.max(step, E.snapBeat(beatOf(q.x) - t0, gr)), out = ev.map((x) => ({ ...x })); out[out.length - 1].d = d; opts.edit(id, out, 'td:draw'); };
    const up = () => finish(up, move);
    roll.addEventListener('pointermove', move); roll.addEventListener('pointerup', up); roll.addEventListener('pointercancel', up);
  });
  roll.addEventListener('dblclick', (e) => { const p = posOf(e); if (p.x < KEYW || p.y < RULER) return; const i = E.noteAt(evs(), beatOf(p.x), noteOf(p.y)); if (i >= 0) { sel = new Set([i]); del(); } });   // double-click a note: remove it
  roll.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { const p = posOf(e); setZoom(px * (e.deltaY < 0 ? 1.12 : 1 / 1.12), beatOf(p.x)); return; }
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) x0 += (e.deltaX || e.deltaY) / px; else lo += Math.round(-e.deltaY / Math.max(8, rhE)) || (e.deltaY < 0 ? 1 : -1);
    clampView(); redraw();
  }, { passive: false });
  hscroll.addEventListener('input', () => { x0 = Number(hscroll.value); redraw(); });
  hscroll.addEventListener('keydown', (e) => e.stopPropagation());

  // ---------- the velocity lane ----------
  vel.addEventListener('pointerdown', (e) => {
    e.preventDefault(); const p0 = posOf(e, vel); if (p0.x < KEYW) return;
    try { vel.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    let held = -1;   // the note this drag last changed, so a chord does not hand the drag from one of its notes to another
    const paintTo = (q) => {
      const v = clamp(1 - (q.y - 4) / (vel.clientHeight - 8), 0, 1), k = E.velTarget(evs(), sel, beatOf(q.x), v, { px, held }); if (k < 0) return;
      held = k;
      const out = evs().map((x) => ({ ...x })), targets = sel.has(k) && sel.size > 1 ? sel : new Set([k]);
      for (const j of targets) out[j].v = Math.round(v * 100) / 100;
      opts.edit(id, out, 'td:vel'); velIn.value = Math.round(v * 100);
    };
    paintTo(p0);
    const move = (m) => paintTo(posOf(m, vel)), up = () => { vel.removeEventListener('pointermove', move); vel.removeEventListener('pointerup', up); vel.removeEventListener('pointercancel', up); };
    vel.addEventListener('pointermove', move); vel.addEventListener('pointerup', up); vel.addEventListener('pointercancel', up);
  });

  // ---------- keyboard (while the roll has focus) ----------
  roll.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), step = 1 / grid();
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    if (mod && k === 'a') { done(); sel = new Set(evs().map((_, i) => i)); redraw(); }
    else if (mod && k === 'd') { done(); duplicate(); }
    else if (mod && (k === 'c' || k === 'x')) { done(); clip = evs().filter((_, i) => sel.has(i)).map((x) => ({ ...x })); say(`${clip.length} note${clip.length === 1 ? '' : 's'} copied`); if (k === 'x') del(); }
    else if (mod && k === 'v') { done(); if (!clip.length) return; const r = E.paste(evs(), clip, cursor); sel = r.sel; change(r.events); say(`${clip.length} note${clip.length === 1 ? '' : 's'} pasted at the cursor`); }
    else if (mod && k === 'z') { done(); if (e.shiftKey) opts.redo(); else opts.undo(); }
    else if (mod && k === 'y') { done(); opts.redo(); }
    else if (k === 'delete' || k === 'backspace') { done(); del(); }
    else if (k === 'escape') { done(); if (sel.size) { sel = new Set(); redraw(); } else close(); }
    else if (k === 'arrowleft' || k === 'arrowright') { done(); move((k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? bpb() : step), 0); }
    else if (k === 'arrowup' || k === 'arrowdown') { done(); move(0, (k === 'arrowup' ? 1 : -1) * (e.shiftKey ? 12 : 1)); }
  });

  // ---------- the bar at the top: resize ----------
  const MINH = 230, maxH = () => Math.round(window.innerHeight * 0.7);
  const setH = (v, save = true) => { v = clamp(Math.round(v), MINH, maxH()); root.style.setProperty('--tdh', v + 'px'); if (save) keep('h', v); redraw(); requestAnimationFrame(() => opts.afterResize?.()); };
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault(); try { grip.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    const move = (m) => setH(window.innerHeight - m.clientY), up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  });
  grip.addEventListener('dblclick', () => setH(Math.max(420, Math.round(window.innerHeight * 0.48))));
  grip.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); setH(root.getBoundingClientRect().height + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 96 : 24)); } });
  setH(Math.min(store_('h', 0) || 1e9, Math.round(window.innerHeight * 0.55), Math.max(380, Math.round(window.innerHeight * 0.48))), false);
  let needFit = false;
  new ResizeObserver(() => { if (needFit && roll.clientHeight > 40 && roll.clientWidth > 100) { needFit = false; fit(); } else redraw(); }).observe(stage);
  window.addEventListener('resize', () => { if (!root.hidden) setH(root.getBoundingClientRect().height, false); });

  // ---------- the controls follow the module ----------
  function sync() {
    const n = node(); if (!n) return close();
    const p = n.params, ev = Array.isArray(p.events) ? p.events : [];
    sel = new Set([...sel].filter((i) => i < ev.length));
    if (document.activeElement !== nameIn) nameIn.value = p.name || 'Take';
    if (document.activeElement !== bpmIn) bpmIn.value = Math.round(p.bpm);
    if (document.activeElement !== beatsIn) beatsIn.value = p.beats;
    barsLabel.textContent = `${E.takeBars(ev, Number(p.beats) || 4, p.len)} bar${E.takeBars(ev, Number(p.beats) || 4, p.len) === 1 ? '' : 's'}`;
    if (document.activeElement !== barsIn) barsIn.value = Number(p.len) > 0 ? Math.round(Number(p.len) / (Number(p.beats) || 4)) : 0;
    snapSel.value = String(p.grid);
    refRoot.value = String(p.refroot || 'auto'); refScale.value = String(p.refscale || 'auto');
    const r = ref(), key = effectiveKey(store.graph, n);
    keyInfo.textContent = `${r.root} ${r.scale}` + (r.auto ? ' (read from the notes)' : '') + (key ? ` → ${key.root} ${key.scale}` : ' · plug a Key in to move it');
    const vs = Array.isArray(p.versions) ? p.versions : [];
    oldSel.replaceChildren(h('option', { value: '' }, vs.length ? `Earlier takes (${vs.length})` : 'No earlier takes'), ...vs.map((v, i) => h('option', { value: String(i) }, `${i + 1}. ${v.events.length} notes`)));
    oldSel.disabled = !vs.length;
    undoB.disabled = !store.canUndo; redoB.disabled = !store.canRedo;
    nameIn.title = `${ev.length} note${ev.length === 1 ? '' : 's'} · ${E.takeBars(ev, Number(p.beats) || 4, p.len)} bar${E.takeBars(ev, Number(p.beats) || 4, p.len) === 1 ? '' : 's'}`;
    counts = `${ev.length} note${ev.length === 1 ? '' : 's'} · ${E.takeBars(ev, Number(p.beats) || 4, p.len)} bar${E.takeBars(ev, Number(p.beats) || 4, p.len) === 1 ? '' : 's'}`;
    if (sel.size) { const f = ev[[...sel][0]]; if (f && document.activeElement !== velIn) velIn.value = Math.round(f.v * 100); }
  }
  store.subscribe(() => { if (id) { sync(); redraw(); } });

  // ---------- open and close ----------
  function open(nodeId) {
    const n = nodeById(store.graph, nodeId); if (!n || n.type !== 'take') return;
    const changed = id !== nodeId; id = nodeId; if (changed) { sel = new Set(); cursor = 0; head = null; }
    root.hidden = false; document.getElementById('app')?.classList.add('takedock-open'); setTool(tool); sync();
    if (changed) needFit = true;
    requestAnimationFrame(() => { if (needFit && roll.clientHeight > 40) { needFit = false; fit(); } else redraw(); opts.afterResize?.(); roll.focus({ preventScroll: true }); });
  }
  function close() { if (root.hidden && !id) return; root.hidden = true; id = null; head = null; document.getElementById('app')?.classList.remove('takedock-open'); requestAnimationFrame(() => opts.afterResize?.()); }
  return {
    open, close, get id() { return id; }, get isOpen() { return !root.hidden; },
    setHead(nodeId, beat) { if (nodeId !== id) return; if (beat === head) return; head = beat; redraw(); },
    clearHead() { if (head !== null) { head = null; redraw(); } },
    _test: { fit, get sel() { return sel; }, set sel(v) { sel = v; }, geom, xOf, yOf },
  };
}
