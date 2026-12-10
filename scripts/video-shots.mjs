// Product screenshots for the intro video (docs/video/SCRIPT.md): `npm run build && node --import ./scripts/stub-loader.mjs scripts/video-shots.mjs`
// Writes 2x PNGs to .video/shots (ignored by git). Headless Chrome; nothing is played, so no sound and little CPU.
import fs from 'node:fs';
import { startBrowser, sleep } from './cdp.mjs';
import { LESSONS } from '../src/starters.js';
const OUT = new URL('../.video/shots/', import.meta.url).pathname; fs.mkdirSync(OUT, { recursive: true });
const { connect, stopAll } = await startBrowser({ port: 4190, debug: 9350 });
const c = await connect();
await c.send('Page.enable');
await c.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false });
const shot = async (name) => { const r = await c.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1600, height: 900, scale: 1 }, captureBeyondViewport: false }); fs.writeFileSync(OUT + name + '.png', Buffer.from(r.data, 'base64')); console.log('wrote', name); };
const SHOTS = [['whole-song', 'board-whole-song', true], ['harmony', 'board-key', true], ['trance', 'board-trance', false], ['filter', 'board-filter', true]];
for (const [id, name, code] of SHOTS) {
  const l = LESSONS.find((x) => x.id === id); if (!l) { console.log('no lesson', id); continue; }
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.clear(); localStorage.setItem('pb.autosave', ${JSON.stringify(JSON.stringify(l.graph()))}); localStorage.setItem('pb.introSeen', '1'); localStorage.setItem('pb.codeShown', ${code ? "'1'" : "'0'"}); } catch (e) {}` });
  await c.send('Page.navigate', { url: 'http://127.0.0.1:4190/' }); await sleep(3500);
  await c.evalJs(`document.querySelector('.board-fit, [title="Fit the board in view"]')?.click(); 0`); await sleep(1200);
  await shot(name);
}
stopAll(); process.exit(0);
