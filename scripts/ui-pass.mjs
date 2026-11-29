// A browser pass over the library and the share dialog, in headless Chrome on the production build: `npm run build && node --import ./scripts/stub-loader.mjs scripts/ui-pass.mjs [--phone]`
// For every library board: open the dialog, press "Run the checks" and read the labels; then open one board and read the code panel. Prints ok/FAIL lines; exit code 1 on any FAIL.
import { startBrowser, sleep } from './cdp.mjs';
const PHONE = process.argv.includes('--phone');
const { connect, stopAll } = await startBrowser({ port: 4183, debug: 9343, chromeArgs: [] });
const c = await connect(); let fails = 0;
const check = (name, ok, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' ' + extra)); if (!ok) fails++; };
await c.send('Page.enable'); await c.send('Runtime.enable');
await c.send('Emulation.setDeviceMetricsOverride', PHONE ? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } : { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.clear(); localStorage.setItem('pb.introSeen', '1'); } catch (e) {} window.__errs = []; window.addEventListener('error', (e) => window.__errs.push(String(e.message))); window.addEventListener('unhandledrejection', (e) => window.__errs.push(String(e.reason)));` });
await c.send('Page.navigate', { url: 'http://127.0.0.1:4183/' }); await sleep(2500);
const js = (s) => c.evalJs(s);
await js(`document.getElementById('learn-btn').click()`); await sleep(300);
await js(`document.getElementById('open-library').click()`); await sleep(600);
const ids = JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('[data-check]')].map((b) => b.dataset.check))`));
check('the library lists its boards (5 expected: song, trance, chords, whole-song, steps-vs-pace)', ids.length >= 5 && ids.includes('steps-vs-pace'), JSON.stringify(ids));
for (const id of ids) {
  await js(`document.querySelector('[data-check="${id}"]').click()`);
  let text = ''; for (let i = 0; i < 60; i++) { await sleep(500); text = await js(`(document.querySelector('[data-check="${id}"]').closest('.lib-entry, li, div[class*=lib], .imp-card') || document.querySelector('[data-check="${id}"]').parentElement.parentElement).innerText`); if (/✓|✗|failed/.test(text) && !/Checking/.test(text)) break; }
  check(`library "${id}": the checks finish with no failed label (a read that only folded events and so is not a full comparison is allowed: Trance)`, !/check failed|different event record/.test(text) && /✓/.test(text) && (!/✗/.test(text) || /match, but the read folded/.test(text)), text.replace(/\s+/g, ' ').slice(0, 900));
}
await js(`document.querySelector('[data-open="steps-vs-pace"]').click()`); await sleep(1200);
const code = await js(`document.getElementById('code-host').innerText`);
check('opening "Steps vs steady pace" shows the clap rhythm and the melody in the code', /s\("cp"\)/.test(code) && /note\("c3 e3 g3 e3/.test(code) && !/rim/.test(code), code.slice(0, 200));
check('the board has 10+ modules after opening it', (await js(`document.querySelectorAll('.node').length`)) >= 10);
const errs = JSON.parse(await js(`JSON.stringify(window.__errs)`));
check('no uncaught errors on the page', errs.length === 0, JSON.stringify(errs.slice(0, 3)));
stopAll(); process.exit(fails ? 1 : 0);
