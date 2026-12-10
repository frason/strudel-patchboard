// Close-ups and code-panel clips for the intro video: `npm run build && node --import ./scripts/stub-loader.mjs scripts/video-clips.mjs`
// Stills go to .video/shots, clip frames to .video/clips/<name>/NNN.png with timing in frames.txt (ffmpeg concat format). Headless Chrome; nothing is played.
import fs from 'node:fs';
import { startBrowser, sleep } from './cdp.mjs';
import { importStrudel } from '../src/importer.js';

const ROOT = new URL('../.video/', import.meta.url).pathname;
fs.mkdirSync(ROOT + 'shots', { recursive: true });
const DEMO = `setcpm(110/4)
$: n("0 2 4 7").scale("C:minor").s("sawtooth").penv(12).pdecay(.2).lpf(900).room(.5)
$: s("bd*2 hh sd hh").bank("RolandTR909")`;
const graph = importStrudel(DEMO, { sounds: () => true }).graph;

const { connect, stopAll } = await startBrowser({ port: 4191, debug: 9351 });
const c = await connect();
await c.send('Page.enable');
await c.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false });

const png = async (file, clip = { x: 0, y: 0, width: 1600, height: 900 }) => { const r = await c.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 }, captureBeyondViewport: false }); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); };
const still = async (name) => { await png(ROOT + 'shots/' + name + '.png'); console.log('still', name); };
let script = null;
const load = async (g, { intro = false, code = true } = {}) => {
  if (script) await c.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: script });
  script = (await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.clear(); localStorage.setItem('pb.autosave', ${JSON.stringify(JSON.stringify(g))}); ${intro ? '' : "localStorage.setItem('pb.introSeen', '1');"} localStorage.setItem('pb.codeShown', '${code ? 1 : 0}'); } catch (e) {}` })).identifier;
  await c.send('Page.navigate', { url: 'http://127.0.0.1:4191/' }); await sleep(3500);
  if (!intro) { for (const word of ['tidy', 'fit']) { await c.evalJs(`([...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '${word}') || { click() {} }).click(); 0`); await sleep(700); } }
};
const clipRec = (name) => {
  const dir = ROOT + 'clips/' + name + '/'; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const list = []; let i = 0;
  return {
    async frame(seconds) { const f = String(i++).padStart(3, '0') + '.png'; await png(dir + f); list.push(`file '${f}'\nduration ${seconds}`); },
    done() { fs.writeFileSync(dir + 'frames.txt', list.join('\n') + `\nfile '${String(i - 1).padStart(3, '0')}.png'\n`); console.log('clip', name, i, 'frames'); },
  };
};
// click the middle of the first element a page expression returns
const click = async (expr) => {
  const p = await c.evalJs(`(() => { const e = ${expr}; if (!e) return null; const r = e.getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]); })()`);
  if (!p) throw new Error('nothing to click: ' + expr);
  const [x, y] = JSON.parse(p);
  for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
};
const node = (title) => `[...document.querySelectorAll('.node')].find((n) => n.innerText.trim().startsWith(${JSON.stringify(title)}))`;
const titles = () => c.evalJs(`JSON.stringify([...document.querySelectorAll('.node')].map((n) => n.innerText.trim().split('\\n')[0]))`);

// ---- stills ----
await load(graph); await still('demo-board'); console.log('modules', await titles());
await load(graph, { code: false }); await still('demo-board-nocode');
await load(graph, { intro: true, code: false });
await still('intro-1');
for (let p = 2; p <= 4; p++) {
  await c.evalJs(`([...document.querySelectorAll('button')].find((b) => /^next/i.test(b.textContent.trim())) || {click(){}}).click(); 0`); await sleep(500); await still('intro-' + p);
}
await load(graph, { code: false });
await c.evalJs(`document.getElementById('import-btn').click(); 0`); await sleep(600);
await c.evalJs(`(() => { const a = document.getElementById('import-text'); if (a) { a.value = ${JSON.stringify(DEMO)}; a.dispatchEvent(new Event('input', { bubbles: true })); } })()`); await sleep(600);
await still('import');

// ---- still: the x-ray on the Instrument ----
await load(graph, { code: false });
await click(`${node('Instrument')}.querySelector('[aria-label="More"], [title="More"]')`); await sleep(300);
await c.evalJs(`[...document.querySelectorAll('.menu-item')].find((b) => /what comes out/i.test(b.textContent)).click(); 0`); await sleep(1500);
await still('xray');

// ---- clip: switch an effect off (its line becomes a comment) and on again ----
await load(graph);
const fx = await c.evalJs(`(() => { const n = [...document.querySelectorAll('.node')].find((n) => /^(Reverb|Filter|Pitch env)/.test(n.innerText.trim()) && n.querySelector('.n-mute')); if (!n) return ''; window.__fx = n; return n.innerText.trim().split('\\n')[0]; })()`);
console.log('effect', fx);
if (fx) {
  const r = clipRec('bypass');
  await r.frame(1.5); await click(`window.__fx.querySelector('.n-mute')`); await sleep(900); await r.frame(2.5);
  await click(`${node(fx)}.querySelector('.n-mute')`); await sleep(900); await r.frame(1.8); r.done();
}

// ---- clip: edit a number in the code and watch the board follow ----
await load(graph);
{
  const r = clipRec('edit');
  await r.frame(1.5);
  // click just after "900" and delete it with real keys: the editor ignores a selection set from outside
  const at = await c.evalJs(`(() => {
    const line = [...document.querySelectorAll('.cm-line')].find((l) => l.textContent.includes('.lpf(900)')); if (!line) return '';
    const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT); let t;
    while ((t = w.nextNode())) { const i = t.data.indexOf('900'); if (i >= 0) { const range = document.createRange(); range.setStart(t, i + 2); range.setEnd(t, i + 3); const b = range.getBoundingClientRect(); return JSON.stringify([b.right - 0.5, b.y + b.height / 2]); } }
    return ''; })()`);
  if (!at) throw new Error('lpf(900) not found in the code panel');
  const [x, y] = JSON.parse(at);
  for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  await sleep(400); await r.frame(0.8);
  for (let k = 0; k < 3; k++) { for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 }); await sleep(150); await r.frame(0.15); }
  for (const ch of '2400') { await c.send('Input.insertText', { text: ch }); await sleep(250); await r.frame(0.25); }
  await sleep(1500); await r.frame(2.5);
  console.log('code now has', await c.evalJs(`[...document.querySelectorAll('.cm-line')].map((l) => l.textContent).find((t) => t.includes('.lpf(')) || 'no lpf line'`));
  r.done();
}
stopAll(); process.exit(0);
