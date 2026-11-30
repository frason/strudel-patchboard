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
// keyboard: the module list headings and a cable's plus and delete buttons can be reached and used without a mouse (Chrome, desktop width only)
if (!PHONE) {
  const key = async (k, code, vk, text) => { for (const type of ['rawKeyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type: type === 'rawKeyDown' && text ? 'keyDown' : type, key: k, code, windowsVirtualKeyCode: vk, text: type === 'keyUp' ? undefined : text }); await sleep(120); };
  await js(`document.querySelector('.pal-search').focus()`); await key('Tab', 'Tab', 9);
  const was = await js(`document.activeElement.getAttribute('aria-expanded')`); await key('Enter', 'Enter', 13, '\r');
  check('keyboard: Tab reaches a module-list heading and Enter opens or closes it', was !== null && (await js(`document.activeElement.getAttribute('aria-expanded')`)) !== was);
  await key(' ', 'Space', 32, ' ');
  check('keyboard: Space on that heading folds it back and does not start the music', (await js(`document.activeElement.getAttribute('aria-expanded')`)) === was && !/playing/.test(await js(`document.getElementById('status')?.innerText || ''`)));
  const gap = JSON.parse(await js(`(() => { const g = document.querySelector('.wire'); g.classList.add('selwire'); const a = g.querySelector('.wdel circle').getBoundingClientRect(), b = g.querySelector('.wadd circle').getBoundingClientRect(); g.classList.remove('selwire'); return JSON.stringify({ gap: Math.max(a.left - b.right, b.left - a.right) }); })()`));
  check('the plus and delete buttons on a cable do not touch', gap.gap > 4, JSON.stringify(gap));
  const wires = await js(`document.querySelectorAll('.wire').length`);
  await js(`document.querySelector('.wire .cable-hit').focus()`); await key('Enter', 'Enter', 13, '\r');
  check('keyboard: Enter on a cable moves the focus to its plus button', /Add a module/.test(await js(`document.activeElement.getAttribute('aria-label') || ''`)));
  await key('Tab', 'Tab', 9);
  check('keyboard: the next Tab reaches the delete button', /Delete this connection/.test(await js(`document.activeElement.getAttribute('aria-label') || ''`)));
  await key('Enter', 'Enter', 13, '\r');
  check('keyboard: Enter on the delete button removes the cable', (await js(`document.querySelectorAll('.wire').length`)) === wires - 1, String(wires));
}
const errs = JSON.parse(await js(`JSON.stringify(window.__errs)`));
check('no uncaught errors on the page', errs.length === 0, JSON.stringify(errs.slice(0, 3)));
stopAll(); process.exit(fails ? 1 : 0);
