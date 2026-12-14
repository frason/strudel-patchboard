// The FM picture. Two views of the same four operators (modulators 1 to 4 shake the note, or each other):
//   bars:    a map of the modulators in the sound, with the picked one's knobs and envelope under it (fmpicture.js).
//   routes:  the four discs in a square. Drag from one disc to another (or to the note) to connect them; drag the dot on an arrow
//            up or down to change how hard it shakes (down to 0 removes it); tap a dot to remove it; tap a disc to switch its feedback on or off.
// Every handle also works from the keyboard (Tab to it, then the arrow keys), and a number grid under the routes picture does the same.
import { buildFmPicture } from './fmpicture.js';
import { MODULES, FM_PRESETS, FM_ALGORITHMS, fmAlgorithmOf, FM_WAVE_NAMES, OWAVE, fmWaveFn, fmShape } from './modules.js';
const NS = 'http://www.w3.org/2000/svg';
const W = 240;
export const IDX = ['index', 'index2', 'index3', 'index4'];
export const HARM = ['harm', 'harm2', 'harm3', 'harm4'];
export const FB = ['fb1', 'fb2', 'fb3', 'fb4'];
// the parameter that holds "operator i shakes operator j" (j = 0 is the note you hear; i = j means feedback)
export const edgeKey = (i, j) => (i === j ? FB[i - 1] : i === j + 1 ? IDX[i - 1] : `r${i}${j}`);
const COLORS = { 1: '#7cc4ff', 2: '#c79bff', 3: '#5fd1b3', 4: '#ff8fb1' };
const el = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); kids.forEach((c) => e.append(c)); return e; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const idx1 = (v) => clamp(Math.round(v * 10) / 10, 0, 16);
const fb2 = (v) => clamp(Math.round(v * 100) / 100, 0, 1);

const viewMemory = new Map();   // which tab (bars or routes) each FM module was showing, so a redraw of the module does not flip it back
const selMemory = new Map(), howOpen = new Set();
const presetMemory = new Map();   // the preset last loaded into a module and the settings it left, so the box keeps its name until something is changed
const soundOf = (p) => MODULES.fm.params.filter((s) => s.kind !== 'view').map((s) => p[s.key] ?? s.def).join();   // the picked modulator, and whether the explanation is open
// the knobs under the picture: the picked modulator's fm, fmh and feedback
const OP_KEYS = [1, 2, 3, 4].map((i) => [IDX[i - 1], HARM[i - 1], FB[i - 1]]);
export const FM_OP_KEYS = OP_KEYS.flat();
export function buildFmDiagram(node, ctl, { store, hooks, h, relayout }) {
  const paramsOf = () => (store.graph.nodes.find((x) => x.id === node.id) || node).params;
  // a setting with a number cable in it is not edited here: the cable's value is what plays, so the picture shows that and says where to change it
  const cableFrom = (k) => { const g = store.graph, w = g.wires.find((x) => x.to.node === node.id && x.to.port === 'p:' + k); return w && g.nodes.find((x) => x.id === w.from.node); };
  const NAMES = { index: 'fm', harm: 'fmh', index2: 'fm2', harm2: 'fmh2', fb1: 'fm11', fb2: 'fm22' };
  const cableNote = h('div', { class: 'fm-cables', role: 'status' });
  const paintCables = () => {
    const by = Object.keys(NAMES).map((k) => [k, cableFrom(k)]).filter(([, src]) => src);
    cableNote.textContent = by.length ? by.map(([k, src]) => `${NAMES[k]} comes from ${MODULES[src.type].title}${src.type === 'slider' || src.type === 'macro' ? '' : ' and changes while playing'}`).join(' · ') + '. Change it there.' : '';
    cableNote.style.display = by.length ? '' : 'none';
  };
  const set = (k, v) => { if (!cableFrom(k) && paramsOf()[k] !== v) hooks.setParam(node.id, k, v); };
  const amt = (p, i, j) => +p[edgeKey(i, j)] || 0;
  const outOf = (p, i) => { let s = 0; for (let j = 0; j <= 4; j++) if (j !== i) s += amt(p, i, j); return s; };
  const mid = 'fmarr' + node.id;
  const defs = () => el('defs', {}, el('marker', { id: mid, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, markerUnits: 'userSpaceOnUse', orient: 'auto' }, el('path', { d: 'M0 0L8 4L0 8z', class: 'fm-arrowhead' })));
  // one pointer drag: onMove gets the movement since the press (in picture units); onEnd says whether the pointer moved at all
  const drag = (svg, target, onMove, onEnd, onStart) => target.addEventListener('pointerdown', (e) => {
    e.stopPropagation(); e.preventDefault();
    const box = svg.getBoundingClientRect(), sx = W / box.width, x0 = e.clientX, y0 = e.clientY, start = { ...paramsOf() };
    let moved = false;
    try { target.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    store.gesture?.();   // one drag is one undo step
    onStart?.({ start, box, sx });
    const move = (ev) => { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 4) moved = true; onMove({ dx: (ev.clientX - x0) * sx, dy: (y0 - ev.clientY) * sx, x: (ev.clientX - box.left) * sx, y: (ev.clientY - box.top) * sx, start, moved }); };
    const up = (ev) => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); onEnd?.({ moved, start, x: (ev.clientX - box.left) * sx, y: (ev.clientY - box.top) * sx }); };
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
  });
  // keyboard: Tab to a handle, arrow keys to change it (shift = bigger steps)
  const keys = (target, label, onKey) => {
    target.setAttribute('tabindex', '0'); target.setAttribute('role', 'slider'); target.setAttribute('aria-label', label);
    target.addEventListener('keydown', (e) => {
      e.stopPropagation();
      const dir = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] }[e.key];
      if (!dir && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault(); onKey(dir || [0, 0], e.shiftKey, e.key);
    });
    target.addEventListener('pointerdown', () => target.blur?.(), { capture: true });
  };

  const R = 19;   // disc radius
  // ======================= routes view =======================
  const POS = { 1: [62, 128], 2: [178, 128], 3: [178, 58], 4: [62, 58] }, NOTE = [120, 188], RH = 214;
  const routes = (() => {
    const svg = el('svg', { class: 'fmdiagram fmroutes', viewBox: `0 0 ${W} ${RH}`, role: 'group', 'aria-label': 'FM operators, routing view' });
    svg.append(defs());
    const hint = el('text', { class: 'fm-read', x: 6, y: 12 });
    const HINT = 'drag disc → disc to connect · tap = feedback';
    svg.append(hint);
    svg.append(el('g', { class: 'fm-op fm-car' }, el('rect', { class: 'fm-circle', x: NOTE[0] - 46, y: NOTE[1] - 12, width: 92, height: 24, rx: 12 }), el('text', { class: 'fm-txt', x: NOTE[0], y: NOTE[1] + 4, 'text-anchor': 'middle' }, 'note you hear')));
    const temp = el('line', { class: 'fm-temp' }); temp.style.display = 'none';
    // every possible arrow (16), drawn only while its amount is above zero
    const edges = {};
    for (let i = 1; i <= 4; i++) for (let j = 0; j <= 4; j++) {
      if (i === j) continue;
      const g = el('g', { class: 'fm-edge', style: `--c: ${COLORS[i]}` });
      const path = el('path', { class: 'fm-link', 'marker-end': `url(#${mid})` });
      const dot = el('circle', { class: 'fm-eh', r: 6 }, el('title', {}, `Drag up or down to change how hard modulator ${i} shakes ${j ? 'modulator ' + j : 'the note'}. Tap to remove.`));
      const lab = el('text', { class: 'fm-idx', 'text-anchor': 'middle' });
      g.append(path, dot, lab); svg.append(g);
      edges[i + '-' + j] = { i, j, g, path, dot, lab };
      drag(svg, dot, ({ dy, start }) => { set(edgeKey(i, j), idx1(start[edgeKey(i, j)] + dy / 5)); hint.textContent = `modulator ${i} → ${j ? 'modulator ' + j : 'note'}: ${(+paramsOf()[edgeKey(i, j)]).toFixed(1)}`; },
        ({ moved }) => { hint.textContent = HINT; if (!moved) set(edgeKey(i, j), 0); });
      keys(dot, `Modulator ${i} into ${j ? 'modulator ' + j : 'the note'}. Up and down change it, Home removes it`, ([, dy], shift, k) => set(edgeKey(i, j), k === 'Home' ? 0 : idx1(paramsOf()[edgeKey(i, j)] + dy * (shift ? 2 : 0.5))));
    }
    const discs = [1, 2, 3, 4].map((i) => {
      const g = el('g', { class: `fm-op fm-m${i}`, style: `--c: ${COLORS[i]}` });
      const loop = el('path', { class: 'fm-loop' });
      const circ = el('circle', { class: 'fm-circle', r: R, cx: POS[i][0], cy: POS[i][1] }, el('title', {}, 'Drag to another disc or the note to connect. Tap for feedback on or off.'));
      const wave = el('path', { class: 'fm-wave' });
      const txt = el('text', { class: 'fm-txt', 'text-anchor': 'middle', x: POS[i][0], y: POS[i][1] + 4 });
      g.append(loop, circ, wave, txt); svg.append(g);
      drag(svg, circ, ({ x, y, moved }) => { if (!moved) return; temp.style.display = ''; temp.setAttribute('x1', POS[i][0]); temp.setAttribute('y1', POS[i][1]); temp.setAttribute('x2', x); temp.setAttribute('y2', y); temp.style.stroke = COLORS[i]; },
        ({ moved, x, y }) => {
          temp.style.display = 'none'; hint.textContent = HINT;
          if (!moved) { set(FB[i - 1], paramsOf()[FB[i - 1]] > 0 ? 0 : 0.15); return; }
          let to = null;
          for (let k = 1; k <= 4; k++) if (k !== i && Math.hypot(x - POS[k][0], y - POS[k][1]) < R + 10) to = k;
          if (to === null && Math.abs(x - NOTE[0]) < 52 && Math.abs(y - NOTE[1]) < 18) to = 0;
          if (to !== null && !(paramsOf()[edgeKey(i, to)] > 0)) set(edgeKey(i, to), 4);
        });
      keys(circ, `Operator ${i}. Enter or space turns its feedback on or off`, (_, __, k) => { if (k === 'Home') set(FB[i - 1], 0); });
      circ.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); set(FB[i - 1], paramsOf()[FB[i - 1]] > 0 ? 0 : 0.15); } });
      return { i, g, loop, circ, wave, txt };
    });
    svg.append(temp);
    hint.textContent = HINT;
    return {
      svg,
      draw(p) {
        for (const e of Object.values(edges)) {
          const a = amt(p, e.i, e.j), P0 = POS[e.i], P1 = e.j === 0 ? NOTE : POS[e.j];
          e.g.style.display = a > 0 ? '' : 'none';
          if (!(a > 0)) { e.dot.setAttribute('tabindex', '-1'); continue; }
          e.dot.setAttribute('tabindex', '0');
          const dx = P1[0] - P0[0], dy = P1[1] - P0[1], len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
          const endR = e.j === 0 ? 15 : R + 3;
          const s = [P0[0] + ux * (R + 1), P0[1] + uy * (R + 1)], t = [P1[0] - ux * endR, P1[1] - uy * endR];
          const c = [(s[0] + t[0]) / 2 - uy * 16, (s[1] + t[1]) / 2 + ux * 16];
          e.path.setAttribute('d', `M${s[0].toFixed(1)} ${s[1].toFixed(1)}Q${c[0].toFixed(1)} ${c[1].toFixed(1)} ${t[0].toFixed(1)} ${t[1].toFixed(1)}`);
          e.path.setAttribute('stroke-width', 1.2 + (a / 16) * 4.5);
          const mx = 0.25 * s[0] + 0.5 * c[0] + 0.25 * t[0], my = 0.25 * s[1] + 0.5 * c[1] + 0.25 * t[1];
          e.dot.setAttribute('cx', mx.toFixed(1)); e.dot.setAttribute('cy', my.toFixed(1));
          e.lab.setAttribute('x', mx.toFixed(1)); e.lab.setAttribute('y', (my - 9).toFixed(1)); e.lab.textContent = a.toFixed(1);
          e.dot.setAttribute('aria-valuenow', a); e.dot.setAttribute('aria-valuemin', 0); e.dot.setAttribute('aria-valuemax', 16);
        }
        for (const d of discs) {
          const i = d.i, [x, y] = POS[i], hv = p[HARM[i - 1]], active = outOf(p, i) > 0 || amt(p, 1, i) > 0 || [1, 2, 3, 4].some((k) => k !== i && amt(p, k, i) > 0);
          d.g.classList.toggle('off', !active);
          d.txt.textContent = `${i} ×${hv}`;
          const pts = [];
          for (let k = 0; k <= 60; k++) pts.push(`${(x - 12 + (24 * k) / 60).toFixed(1)} ${(y - 8 - fmWaveFn(p[OWAVE[i - 1]] || 'sine', (k / 60) * hv) * 3).toFixed(1)}`);
          d.wave.setAttribute('d', 'M' + pts.join('L'));
          const fbv = p[FB[i - 1]], dir = x < 120 ? -1 : 1, lx = x + dir * (R + 4), ly = y + (y < 90 ? -8 : 8), lr = 9;
          d.loop.setAttribute('d', `M${lx} ${ly - lr}A${lr} ${lr} 0 1 ${dir < 0 ? 0 : 1} ${lx} ${ly + lr}A${lr} ${lr} 0 1 ${dir < 0 ? 0 : 1} ${lx} ${ly - lr}`);
          d.loop.setAttribute('stroke-width', fbv > 0 ? 1 + fbv * 6 : 1); d.loop.classList.toggle('none', !(fbv > 0));
          d.circ.setAttribute('aria-label', `Operator ${i}, fmh ${hv}, feedback ${fbv > 0 ? fbv.toFixed(2) : 'off'}`);
        }
      },
    };
  })();

  // ======================= number grid (precise, keyboard and touch friendly) =======================
  const grid = (() => {
    const wrap = h('details', { class: 'fm-grid' }, h('summary', {}, 'number grid'));
    const table = h('div', { class: 'fm-gridtable' });
    const cells = {};
    const head = h('div', { class: 'fm-gr head' }, h('span', {}, 'from ↓  into →'), ...[0, 1, 2, 3, 4].map((j) => h('span', {}, j ? 'op ' + j : 'note')));
    table.append(head);
    for (let i = 1; i <= 4; i++) {
      const row = h('div', { class: 'fm-gr' }, h('span', { style: `color:${COLORS[i]}` }, 'op ' + i));
      for (let j = 0; j <= 4; j++) {
        const k = edgeKey(i, j), self = i === j;
        const inp = h('input', { class: 'txt num', type: 'number', min: 0, max: self ? 1 : 16, step: self ? 0.05 : 0.5, 'aria-label': `operator ${i} ${self ? 'feedback' : 'into ' + (j ? 'operator ' + j : 'the note')}` });
        inp.addEventListener('keydown', (e) => e.stopPropagation());
        inp.addEventListener('change', () => { if (inp.value !== '') set(k, clamp(Number(inp.value), 0, self ? 1 : 16)); });
        cells[k] = inp; row.append(inp);
      }
      table.append(row);
    }
    wrap.append(table);
    return { el: wrap, draw(p) { for (const [k, inp] of Object.entries(cells)) { inp.disabled = !!cableFrom(k); if (document.activeElement !== inp) inp.value = p[k] ?? 0; } } };
  })();

  // ======================= tabs =======================
  let view = viewMemory.get(node.id) || 'bars';
  const tabs = h('div', { class: 'fm-tabs', role: 'tablist' },
    ...[['bars', 'bars'], ['routes', 'routes']].map(([v, label]) => h('button', { class: 'fm-tab' + (v === view ? ' on' : ''), role: 'tab', 'aria-selected': String(v === view), dataset: { v }, onclick: () => show(v) }, label)));
  tabs.addEventListener('pointerdown', (e) => e.stopPropagation());
  // presets: pick one and every FM knob is set to it (all the others go back to their defaults first)
  const pick = h('select', { class: 'sel fm-presets', 'aria-label': 'FM preset', title: 'Load a ready-made FM sound. It replaces the FM settings; the Instrument above keeps its own.' },
    h('option', { value: '' }, 'Presets: pick a sound…'), ...FM_PRESETS.map((pr) => h('option', { value: pr.id, title: pr.tip }, pr.label)));
  pick.addEventListener('pointerdown', (e) => e.stopPropagation());
  pick.addEventListener('keydown', (e) => e.stopPropagation());
  pick.addEventListener('change', () => { const id = pick.value; if (!id) return; hooks.applyFmPreset(node.id, id); presetMemory.set(node.id, { id, sound: soundOf(paramsOf()) }); pick.value = id; });
  const paintPreset = (p) => { const m = presetMemory.get(node.id); pick.value = m && m.sound === soundOf(p) ? m.id : ''; };
  // algorithms: a small picture of who shakes whom; pick one and the arrows (indexes) are set to it
  const algoThumb = (links) => {
    const NSs = 'http://www.w3.org/2000/svg', Wd = 84, Ht = 62;
    const e = (t, a = {}) => { const x = document.createElementNS(NSs, t); for (const [k, v] of Object.entries(a)) x.setAttribute(k, v); return x; };
    const sv = e('svg', { viewBox: `0 0 ${Wd} ${Ht}`, width: Wd, height: Ht });
    const ops = [...new Set(links.flatMap(([a, b]) => [a, b]).filter((o) => o > 0))];
    const depth = new Map(); const dOf = (o) => { if (depth.has(o)) return depth.get(o); depth.set(o, 1); const d = Math.max(1, ...links.filter(([a]) => a === o).map(([, b]) => (b === 0 ? 1 : dOf(b) + 1))); depth.set(o, d); return d; };
    ops.forEach(dOf);
    const levels = Math.max(1, ...depth.values());
    const pos = new Map(); pos.set(0, [Wd / 2, Ht - 8]);
    for (let l = 1; l <= levels; l++) { const row = ops.filter((o) => depth.get(o) === l); row.forEach((o, i) => pos.set(o, [(Wd * (i + 1)) / (row.length + 1), Ht - 8 - (l * (Ht - 16)) / levels])); }
    links.forEach(([a, b]) => { const [x1, y1] = pos.get(a), [x2, y2] = pos.get(b); if (!pos.has(a) || !pos.has(b)) return; sv.append(e('line', { x1, y1: y1 + 5, x2, y2: y2 - 5, stroke: 'currentColor', 'stroke-width': 1.4, opacity: 0.8 })); });
    sv.append(e('rect', { x: pos.get(0)[0] - 6, y: pos.get(0)[1] - 4, width: 12, height: 8, rx: 2, fill: 'currentColor', opacity: 0.8 }));
    ops.forEach((o) => { const [x, y] = pos.get(o); sv.append(e('circle', { cx: x, cy: y, r: 6, fill: '#1d242c', stroke: 'currentColor', 'stroke-width': 1.4 })); const t = e('text', { x, y: y + 3, 'text-anchor': 'middle', 'font-size': 8, fill: 'currentColor' }); t.textContent = String(o); sv.append(t); });
    return sv;
  };
  const algoBtn = h('button', { type: 'button', class: 'btn sm fm-algo', title: 'Pick an algorithm: which operators shake which' }, 'Algorithm…');
  algoBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  let algoPop = null;
  const closeAlgo = () => { algoPop?.remove(); algoPop = null; document.removeEventListener('pointerdown', awayAlgo, true); };
  const awayAlgo = (e) => { if (algoPop && !algoPop.contains(e.target) && e.target !== algoBtn) closeAlgo(); };
  algoBtn.addEventListener('click', () => {
    if (algoPop) return closeAlgo();
    const cur = fmAlgorithmOf(paramsOf());
    const r = algoBtn.getBoundingClientRect();
    algoPop = h('div', { class: 'cpick presets fm-algopop', style: `left:${Math.max(8, Math.min(r.left, window.innerWidth - 340))}px;top:${Math.min(r.bottom + 6, window.innerHeight - 320)}px` },
      h('div', { class: 'cp-h' }, 'Algorithms: who shakes whom (the box is the note you hear)'),
      h('div', { class: 'preset-grid' }, FM_ALGORITHMS.map((al) => h('button', { class: 'preset-card' + (al.id === cur ? ' on' : ''), type: 'button', title: al.tip, onclick: () => { closeAlgo(); hooks.applyFmAlgorithm(node.id, al.id); } }, algoThumb(al.links), h('b', {}, al.label)))));
    document.body.append(algoPop);
    setTimeout(() => document.addEventListener('pointerdown', awayAlgo, true), 0);
  });
  const legendRoutes = h('div', { class: 'fm-legend' }, 'An arrow means “this disc shakes that one”. The number on it, and the dot you drag up or down, is how hard (0 removes it). ',
    'Drag from a disc onto another disc, or onto “note you hear”, to add an arrow. The ', h('b', { style: 'color:#ffb454' }, 'orange ring'),
    ' on a disc is its feedback: it shakes itself. Tap a disc to switch it on or off. A dashed disc has nothing connected, so it is not in the sound.');
  // the wave of the note, worked out from the settings (full brightness): what the oscilloscope would show for one held note
  const shapeCv = h('canvas', { class: 'fm-shape', width: 300, height: 70, role: 'img', 'aria-label': 'The wave of one note with these FM settings' });
  const shapeLab = h('div', { class: 'fm-shapelab' }, 'wave of one note, at full brightness');
  const carrierOf = () => {
    const g = store.graph; let cur = node.id;
    for (let k = 0; k < 8; k++) {
      const w = g.wires.find((x) => x.to.node === cur && !x.to.port.startsWith('p:')), u = w && g.nodes.find((n) => n.id === w.from.node);
      if (!u) return 'sine';
      if (u.type === 'synth') { const wv = String(u.params.wave); return FM_WAVE_NAMES.includes(wv) ? wv : wv === 'supersaw' || wv === 'saw' ? 'sawtooth' : wv === 'sqr' || wv === 'pulse' ? 'square' : wv === 'tri' ? 'triangle' : 'sine'; }
      cur = u.id;
    }
    return 'sine';
  };
  const drawShape = (p) => {
    const ctx = shapeCv.getContext('2d'), W2 = shapeCv.width, H2 = shapeCv.height, s = fmShape(p, carrierOf(), 1024, 2);
    ctx.clearRect(0, 0, W2, H2);
    ctx.strokeStyle = '#2a3440'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, H2 / 2); ctx.lineTo(W2, H2 / 2); ctx.stroke();
    ctx.strokeStyle = '#f3c9a0'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.beginPath();
    for (let x = 0; x < W2; x++) { const v = s[Math.floor((x * s.length) / W2)]; const y = H2 / 2 - v * (H2 / 2 - 5); if (x) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.stroke();
  };
  // one knob set on screen: the picked modulator's. A knob with a cable in it stays, so the cable has somewhere to land.
  const showKnobs = (sel) => OP_KEYS.forEach((keys, n) => keys.forEach((k, at) => {
    const cell = ctl.knobs[k]?.cell;
    if (!cell) return;
    cell.style.order = at;
    cell.style.display = n + 1 === sel || cableFrom(k) || cell.dataset.keep ? '' : 'none';
  }));
  const picture = buildFmPicture(node, ctl, { store, hooks, h, relayout, set, carrierOf, first: selMemory.get(node.id) || 1, onSel: (op) => { selMemory.set(node.id, op); showKnobs(op); } });
  // the knobs sit inside the card, between the map and the envelope: they are what edits the picked modulator
  const knobRow = ctl.knobs.index?.cell.parentElement;
  if (knobRow) picture.knobSlot.append(knobRow);
  ctl.fmShow = (key) => {   // so Show me can ring a knob of another modulator; it stays for as long as the ring does, even if a second change picks a different one
    const n = OP_KEYS.findIndex((keys) => keys.includes(key)), cell = ctl.knobs[key]?.cell;
    if (n < 0 || !cell) return;
    cell.dataset.keep = '1';
    setTimeout(() => { delete cell.dataset.keep; showKnobs(picture.sel()); }, 6000);
    picture.pick(n + 1); showKnobs(picture.sel());
  };
  const how = h('details', { class: 'fm-how', open: howOpen.has(node.id) }, h('summary', {}, 'how to read this picture'), picture.legend, legendRoutes);
  if (!howOpen.has(node.id)) how.removeAttribute('open');
  how.addEventListener('toggle', () => { if (how.open) howOpen.add(node.id); else howOpen.delete(node.id); relayout?.(); });
  how.addEventListener('pointerdown', (e) => e.stopPropagation());
  const wrap = h('div', { class: 'fmwrap fmcard' }, h('div', { class: 'fm-pickrow' }, pick, algoBtn), cableNote, tabs, picture.opRow, picture.el, routes.svg, grid.el, shapeLab, shapeCv, how);
  function show(v) {
    view = v; viewMemory.set(node.id, v);
    const pic = v === 'bars';
    picture.setView(pic);   // bars: the bars and the envelope under them; routes: just the envelope part, placed under the discs
    (pic ? picture.opRow : shapeCv).after(picture.el);
    if (ctl.envEl) ctl.envEl.style.display = 'none';   // the picture's own envelope strip and wave buttons replace the old block everywhere
    shapeLab.style.display = shapeCv.style.display = pic ? 'none' : '';
    routes.svg.style.display = v === 'routes' ? '' : 'none';
    grid.el.style.display = v === 'routes' ? '' : 'none';
    legendRoutes.style.display = v === 'routes' ? '' : 'none';
    tabs.querySelectorAll('.fm-tab').forEach((b) => { const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    relayout?.();
  }
  show(view);
  ctl.fmdiagram = { draw(p) { paintCables(); paintPreset(paramsOf()); showKnobs(picture.sel()); picture.draw(p); routes.draw(p); grid.draw(p); drawShape(p); } };
  ctl.fmdiagram.draw(node.params);
  return wrap;
}
