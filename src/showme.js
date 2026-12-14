// "Show me" as something you can watch: glide to the module, pause on it, make the change, then ring what changed and light its code.
import { MODULES, paramName } from './modules.js';

// what a lesson's change touches: one entry per setting that differs. Where modules sit is not a change.
export function changesBetween(before, after) {
  const out = [], was = new Map(before.nodes.map((n) => [n.id, n]));
  for (const n of after.nodes) {
    const old = was.get(n.id);
    if (!old) { out.push({ node: n.id, key: null, added: true, near: after.wires.find((w) => w.to.node === n.id)?.from.node, text: MODULES[n.type].title + ' added' }); continue; }
    if (!old.muted !== !n.muted) out.push({ node: n.id, key: null, text: n.muted ? 'muted' : 'unmuted' });
    for (const key of Object.keys(n.params)) {
      const a = old.params[key], b = n.params[key];
      if (JSON.stringify(a) === JSON.stringify(b)) continue;
      const spec = MODULES[n.type].params?.find((s) => s.key === key), name = spec ? paramName(spec, n.params) : key;
      const say = (v) => (typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v));
      const c = { node: n.id, key, text: `${name}: ${say(a)} → ${say(b)}` };
      if (key === 'tracks') { c.cells = b.flatMap((t, i) => t.cells.map((x, s) => (JSON.stringify(x) === JSON.stringify(a?.[i]?.cells[s]) ? null : [i, s])).filter(Boolean)); c.text = `${c.cells.length} ${c.cells.length === 1 ? 'step' : 'steps'} changed`; }
      else if (key === 'strips') { c.index = b.findIndex((s, i) => JSON.stringify(s) !== JSON.stringify(a?.[i])); c.text = b[c.index]?.mute ? `input ${c.index + 1} muted` : `input ${c.index + 1} changed`; }
      else if (key === 'lens') { const i = b.findIndex((v, k) => v !== a?.[k]); c.text = `section ${i + 1}: ${a?.[i]} → ${b[i]} cycles`; }
      else if (key === 'partials') c.text = 'new harmonics';
      else if (typeof b === 'boolean') c.text = `${key.replace(/_on$/, '')}: ${b ? 'on' : 'off'}`;
      out.push(c);
    }
  }
  return out;
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
let running = null;

export function stopShowing() { running?.end(); }

// apply() makes the change (one undo step) and returns what it changed (a module it adds gets its id only then); still() says whether the board is still the one we started on
export async function playShowMe({ board, panel, changes, apply, animate, still }) {
  running?.end();
  const marks = [], run = { over: false };
  run.end = () => {
    if (run.over) return;
    run.over = true;
    for (const [el, cls] of marks) cls ? el.classList.remove(cls) : el.remove();
    panel.setHover(null); board.setHover(null);
    if (running === run) running = null;
  };
  running = run;
  const mark = (el, cls) => { if (el) { el.classList.add(cls); marks.push([el, cls]); } };
  const first = changes[0], from = first.added ? first.near : first.node;

  board.glideTo(from, animate);
  mark(board.moduleEl(from), 'showme-target');
  if (animate) await wait(1100);
  if (run.over || !still()) return run.end();
  changes = apply();
  await frame();
  if (run.over || !changes.length) return run.end();
  const made = changes[0];
  if (made.added) { board.glideTo(made.node, animate); if (animate) await wait(350); }
  if (run.over) return;
  const home = board.moduleEl(made.node);
  mark(home, 'showme-target');
  for (const c of changes) for (const el of board.partsOf(c.node, c)) mark(el, 'showme-changed');
  if (home) {
    const tag = document.createElement('div');
    tag.className = 'showme-tag'; tag.setAttribute('role', 'status');
    tag.textContent = [...new Set(changes.map((c) => c.text))].join(' · ');   // the same change on several modules is said once
    home.append(tag); marks.push([tag, null]);
  }
  panel.setHover({ node: made.node, key: made.key });
  await wait(4000);
  run.end();
}
