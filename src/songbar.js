// The parts bar above the form map (T2): one strip per Arrange, on the same cycle scale as the map's lanes. Drag where a part ends, or use the arrow keys on it.
import { songArranges, songParts, movePartEnd, applyParts } from './formparts.js';
import { mapLeft, MAP_RIGHT } from './formmap.js';

// getGraph(): the board now. commit(change): run `change(draft)` as one board edit. keepTotal(): whether a part takes its cycles from the next one.
export function createSongBar({ h, getGraph, commit, keepTotal }) {
  const el = h('div', { class: 'fm-parts' });
  let cycles = 32, width = 600, dragging = false;

  function draw(c = cycles, w = width) {
    cycles = c; width = w;
    if (dragging) return;
    const g = getGraph(), arr = songArranges(g);
    el.replaceChildren(...arr.map((a, ai) => row(g, a.id, arr.length > 1 ? `Song ${ai + 1}` : 'Parts')));
    el.hidden = !arr.length;
  }

  function row(g, id, title) {
    const s = songParts(g, id);
    if (s.locked || !s.parts.length) return h('p', { class: 'imp-hint' }, `${title}: ${s.locked || 'nothing is plugged into this Arrange yet.'}`);
    const left = mapLeft(width), cw = (width - left - MAP_RIGHT) / cycles;
    const bar = h('div', { class: 'fm-bar', style: `width:${width}px` });
    const note = h('span', { class: 'fm-total' });
    bar.append(h('span', { class: 'fm-title', style: `width:${left - 6}px` }, title, note));
    const track = h('div', { class: 'fm-track', style: `left:${left}px;width:${width - left - MAP_RIGHT}px` });
    bar.append(track);
    const block = (p, x, ghost) => h('div', { class: 'fm-part' + (ghost ? ' ghost' : ''), style: `--hue:${((p.sec - 1) * 57 + 200) % 360};left:${x * cw}px;width:${p.len * cw}px` }, h('span', { class: 'fm-name' }, width < 500 ? p.name.split(' · ')[0] : p.name), h('span', { class: 'fm-len' }, String(p.len)));
    const blocks = s.parts.map((p) => block(p, p.start, false)), ghosts = h('div', {});
    const place = (now) => {
      now.parts.forEach((p, i) => { const b = blocks[i]; if (!b) return; b.style.left = p.start * cw + 'px'; b.style.width = p.len * cw + 'px'; b.querySelector('.fm-len').textContent = p.len; b.title = `${p.name}: cycles ${p.start + 1} to ${p.start + p.len}`; });
      // the song starts over at its end: the repeats are drawn faded, and are not dragged
      const out = []; for (let off = now.total, n = 0; off < cycles && n < 200; off += now.total) for (const p of now.parts) if (off + p.start < cycles && n++ < 200) out.push(block(p, off + p.start, true));
      ghosts.replaceChildren(...out);
      note.textContent = ` ${now.total} cycles` + (now.total > cycles ? ` (first ${cycles} shown)` : '');
    };
    track.append(ghosts, ...blocks);
    place(s);

    s.parts.forEach((p, i) => {
      const end = p.start + p.len;
      const grip = h('span', { class: 'fm-grip', role: 'slider', tabindex: '0', 'data-part': `${id}:${i}`, 'aria-label': `where ${p.name} ends`, 'aria-valuenow': end, 'aria-valuetext': `cycle ${end}, ${p.len} cycles long`, title: 'drag to change where this part ends (or focus it and use the arrow keys)' });
      blocks[i].append(grip);
      const send = (to) => { const opts = { keepTotal: keepTotal() }; if (movePartEnd(getGraph(), id, i, to, opts).length) commit((draft) => applyParts(draft, movePartEnd(draft, id, i, to, opts))); };
      grip.addEventListener('keydown', (e) => {
        const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (!d) return;
        e.preventDefault(); e.stopPropagation();
        const now = songParts(getGraph(), id).parts[i]; if (!now) return;
        send(now.start + now.len + d * (e.shiftKey ? 4 : 1) * (now.rep + 1));
        el.querySelector(`[data-part="${id}:${i}"]`)?.focus();
      });
      grip.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        const from = JSON.parse(JSON.stringify(getGraph())), opts = { keepTotal: keepTotal() };
        let to = end; dragging = true; grip.setPointerCapture(e.pointerId); grip.classList.add('on');
        const move = (ev) => {
          const t = Math.round((ev.clientX - track.getBoundingClientRect().left) / cw); if (t === to) return; to = t;
          const preview = JSON.parse(JSON.stringify(from)); applyParts(preview, movePartEnd(from, id, i, to, opts)); place(songParts(preview, id));
        };
        const done = (ev) => {
          grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', done); grip.removeEventListener('pointercancel', done);
          dragging = false; grip.classList.remove('on');
          if (ev.type === 'pointerup' && to !== end) send(to);
          draw();
        };
        grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', done); grip.addEventListener('pointercancel', done);
      });
    });
    return bar;
  }

  return { el, draw };
}
