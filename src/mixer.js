// The Mixer: one strip per input, in the same colour as its input jack on the left edge.
// Each strip has a fader (volume, written as .postgain(), 1 = unchanged), a pan, and mute and solo buttons.
// Drag a fader up and down, drag a pan sideways; double-click either to reset it. From the keyboard: Tab to a control, then the arrow keys
// (Home resets it). Mute silences a strip; solo silences every strip that is not solo.
// Each strip has its own input jack on the left of its fader, and a name (the box on top; empty shows "in 1" ...). The bar moves with the sound: a hit raises it and
// it falls back, drawn from the events that are really played (a picture of when and how loud, not a level meter). When a Duck module dips the sound on a strip,
// the dip hangs from the top of the bar and shrinks as the sound swells back (depth and attack of the Duck).
import { wiresInto } from './graph.js';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const VMAX = 1.5;

export function buildMixer(node, ctl, { store, hooks, h, jackFor }) {   // jackFor(i): the input jack of strip i, which sits in a column on the left edge
  const paramsOf = () => (store.graph.nodes.find((x) => x.id === node.id) || node).params;
  const stripsOf = () => (paramsOf().strips || []).map((s) => ({ vol: 1, pan: 0.5, mute: false, solo: false, label: '', ...s }));
  const patch = (i, change) => {
    const cur = stripsOf();
    cur[i] = { ...cur[i], ...change };
    hooks.setParam(node.id, 'strips', cur);
  };
  const n = node.params.n;
  const strips = Array.from({ length: n }, (_, i) => {
    const label = h('input', { class: 'mx-label', type: 'text', maxlength: '20', placeholder: 'in ' + (i + 1), 'aria-label': `name of input ${i + 1}`, title: 'name this input (optional)', spellcheck: 'false', autocomplete: 'off' });
    label.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') label.blur(); });
    label.addEventListener('pointerdown', (e) => e.stopPropagation());
    label.addEventListener('change', () => { const t = label.value.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 20); if ((stripsOf()[i].label || '') !== t) patch(i, { label: t }); });
    const fill = h('div', { class: 'mx-fill' }), unity = h('div', { class: 'mx-unity', title: 'unchanged (1)' });
    const meter = h('div', { class: 'mx-meter' }), gr = h('div', { class: 'mx-gr', title: 'ducked: a Duck module is lowering this sound' });
    const fader = h('div', { class: 'mx-fader', tabindex: '0', role: 'slider', 'aria-label': `input ${i + 1} volume`, 'aria-valuemin': '0', 'aria-valuemax': String(VMAX), title: 'volume: drag up and down, double-click for 1' }, fill, meter, gr, unity);
    const jack = jackFor ? jackFor(i) : null;
    const pump = h('canvas', { class: 'mx-pump', width: 96, height: 18, title: 'the last moments of this input: how it pumps' }); const hist = new Float32Array(48);
    const main = h('div', { class: 'mx-main' }, fader);
    const val = h('div', { class: 'mx-val' });
    const panMark = h('div', { class: 'mx-panmark' });
    const pan = h('div', { class: 'mx-pan', tabindex: '0', role: 'slider', 'aria-label': `input ${i + 1} pan`, 'aria-valuemin': '0', 'aria-valuemax': '1', title: 'pan: drag sideways, double-click for the middle' }, h('div', { class: 'mx-pancenter' }), panMark);
    const mute = h('button', { class: 'mx-btn mute', type: 'button', title: 'mute this input', 'aria-label': `mute input ${i + 1}`, 'aria-pressed': 'false' }, 'M');
    const solo = h('button', { class: 'mx-btn solo', type: 'button', title: 'solo this input: silences the others', 'aria-label': `solo input ${i + 1}`, 'aria-pressed': 'false' }, 'S');
    const el = h('div', { class: 'mx-strip', style: `--hue: ${(i * 57 + 200) % 360}` }, label, main, pump, val, pan, h('div', { class: 'mx-btns' }, mute, solo));
    // dragging: pointer position along the control gives the value; the control does not need to be hit exactly
    const dragCtl = (target, fromEvent) => {
      target.addEventListener('pointerdown', (e) => {
        e.stopPropagation(); e.preventDefault();
        try { target.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        fromEvent(e);
        const move = (ev) => fromEvent(ev);
        const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); };
        target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
      });
    };
    dragCtl(fader, (ev) => {
      const r = fader.getBoundingClientRect(), f = clamp(1 - (ev.clientY - r.top) / r.height, 0, 1);
      let v = Math.round(f * VMAX * 100) / 100;
      if (Math.abs(v - 1) < 0.04) v = 1;
      if (stripsOf()[i].vol !== v) patch(i, { vol: v });
    });
    dragCtl(pan, (ev) => {
      const r = pan.getBoundingClientRect(), f = clamp((ev.clientX - r.left) / r.width, 0, 1);
      let v = Math.round(f * 100) / 100;
      if (Math.abs(v - 0.5) < 0.05) v = 0.5;
      if (stripsOf()[i].pan !== v) patch(i, { pan: v });
    });
    fader.addEventListener('dblclick', () => patch(i, { vol: 1 }));
    pan.addEventListener('dblclick', () => patch(i, { pan: 0.5 }));
    const keyed = (target, fn) => target.addEventListener('keydown', (e) => {
      e.stopPropagation();
      const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
      if (!d && e.key !== 'Home') return;
      e.preventDefault(); fn(d || 0, e.shiftKey, e.key === 'Home');
    });
    keyed(fader, (d, sh, home) => patch(i, { vol: home ? 1 : clamp(Math.round((stripsOf()[i].vol + d * (sh ? 0.1 : 0.02)) * 100) / 100, 0, VMAX) }));
    keyed(pan, (d, sh, home) => patch(i, { pan: home ? 0.5 : clamp(Math.round((stripsOf()[i].pan + d * (sh ? 0.1 : 0.02)) * 100) / 100, 0, 1) }));
    for (const [b, key] of [[mute, 'mute'], [solo, 'solo']]) {
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('keydown', (e) => e.stopPropagation());
      b.addEventListener('click', () => patch(i, { [key]: !stripsOf()[i][key] }));
    }
    return { el, fill, val, fader, pan, panMark, mute, solo, label, meter, gr, jack, pump, hist, lastPush: 0, vol: 1, lvl: 0, t: 0, ms: 0, duck: null };
  });
  const rail = h('div', { class: 'mx-rail' }, strips.map((s, i) => h('div', { class: 'mx-rail-row arr-in', style: `--hue: ${(i * 57 + 200) % 360}` }, s.jack, h('span', { class: 'mx-num' }, String(i + 1)))));
  const root = h('div', { class: 'mixer', role: 'group', 'aria-label': 'mixer' }, rail, strips.map((s) => s.el));
  // animation: a hit sets the level and it falls; a duck dips by its depth and swells back over its attack. Runs only while something moves.
  let raf = 0;
  const drawPump = (s, d) => {
    const c = s.pump, x = c.getContext('2d'); if (!x) return;
    const w = c.width, hgt = c.height; x.clearRect(0, 0, w, hgt);
    const col = getComputedStyle(s.el).getPropertyValue('--hue').trim() || '200';
    x.beginPath(); x.moveTo(0, hgt);
    for (let k = 0; k < 48; k++) x.lineTo((k / 47) * w, hgt - Math.min(1, s.hist[k]) * (hgt - 2));
    x.lineTo(w, hgt); x.closePath(); x.fillStyle = `hsla(${col}, 70%, 62%, .45)`; x.fill();
    x.strokeStyle = `hsl(${col}, 75%, 70%)`; x.lineWidth = 1; x.stroke();
    if (d > 0.02) { x.fillStyle = '#f3c9a0'; x.fillRect(w - 3, 0, 3, 3); }   // a mark where the Duck is dipping it right now
  };
  const level = (s, now) => { if (!s.lvl) return 0; const age = now - s.t, hold = s.ms * 0.3, k = age < hold ? 1 : 1 - (age - hold) / (s.ms * 0.7 + 140); return k > 0 ? s.lvl * k : 0; };
  const dip = (s, now) => { if (!s.duck) return 0; const k = 1 - (now - s.duck.t) / (s.duck.attack * 1000); return k > 0 ? s.duck.depth * k : 0; };
  const frame = () => {
    raf = 0; if (!root.isConnected) return;   // the module was removed or rebuilt: its old view stops drawing
    const now = performance.now(); let busy = false;
    for (const s of strips) {
      const l = level(s, now), d = dip(s, now);
      if (!l) s.lvl = 0; if (!d) s.duck = null;
      s.meter.style.height = `${(clamp(l * (1 - d) * s.vol / VMAX, 0, 1) * 100).toFixed(1)}%`;
      s.gr.style.height = `${(d * 100).toFixed(1)}%`;
      if (now - s.lastPush >= 60) {   // the pump trace: the level as drawn, 48 samples, one every 60 ms
        s.lastPush = now; s.hist.copyWithin(0, 1); s.hist[47] = clamp(l * (1 - d), 0, 1); drawPump(s, d);
      }
      if (l || d || s.hist.some((x) => x > 0.01)) busy = true;
    }
    if (busy) raf = requestAnimationFrame(frame);
  };
  const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };
  ctl.mixer = {
    hit(i, lvl, ms) {
      const s = strips[i]; if (!s || s.el.classList.contains('silenced')) return;
      const now = performance.now(); s.lvl = Math.max(level(s, now), clamp(Number(lvl) || 0, 0, 1)); s.t = now; s.ms = clamp(Number(ms) || 150, 60, 1500); wake();
    },
    duck(i, depth, attack) {
      const s = strips[i]; if (!s || s.el.classList.contains('silenced')) return;
      s.duck = { t: performance.now(), depth: clamp(Number(depth) || 0, 0, 1), attack: clamp(Number(attack) || 0.16, 0.01, 1) }; wake();
    },
    draw(p) {
      const st = (p.strips || []);
      const wired = (i) => wiresInto(store.graph, node.id, 'in' + (i + 1)).length > 0;
      const anySolo = st.slice(0, n).some((s, i) => s && s.solo && wired(i));   // the compiler counts only strips with a cable in, so the picture does too
      strips.forEach((s, i) => {
        const v = { vol: 1, pan: 0.5, mute: false, solo: false, label: '', ...(st[i] || {}) };
        s.vol = v.vol;
        if (document.activeElement !== s.label) s.label.value = v.label || '';
        s.fill.style.height = `${(clamp(v.vol / VMAX, 0, 1) * 100).toFixed(1)}%`;
        s.val.textContent = v.vol.toFixed(2);
        s.fader.setAttribute('aria-valuenow', String(v.vol));
        s.pan.setAttribute('aria-valuenow', String(v.pan)); s.pan.setAttribute('aria-valuetext', v.pan === 0.5 ? 'centre' : v.pan < 0.5 ? `${Math.round((0.5 - v.pan) * 200)} percent left` : `${Math.round((v.pan - 0.5) * 200)} percent right`);
        s.panMark.style.left = `${(v.pan * 100).toFixed(1)}%`;
        s.mute.classList.toggle('on', v.mute); s.mute.setAttribute('aria-pressed', String(v.mute));
        s.solo.classList.toggle('on', v.solo); s.solo.setAttribute('aria-pressed', String(v.solo));
        const off = v.mute || (anySolo && !v.solo);
        s.el.classList.toggle('silenced', off);
        if (off) { s.lvl = 0; s.duck = null; s.hist.fill(0); s.meter.style.height = '0%'; s.gr.style.height = '0%'; drawPump(s, 0); }   // a strip that goes quiet stops showing sound at once
      });
    },
  };
  ctl.mixer.draw(node.params);
  return root;
}
