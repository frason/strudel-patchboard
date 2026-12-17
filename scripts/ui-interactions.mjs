// Real-input checks of the page, in headless Chrome against the dev server this script starts itself: `npm run test:ui` (needs Chrome; not part of `npm test`).
// It drives the page with REAL mouse and key events (Input.dispatchMouseEvent / dispatchKeyEvent), not dispatched ones: synthetic pointer events hid two faults of the velocity bars
// (a short bar could not be grabbed above its top, and the strip was rebuilt mid-drag so the drag stopped). Prints ok/FAIL lines; exit code 1 on any FAIL.
//   npm run test:ui
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 5198, DEBUG = 9557;
const CHROME = process.env.CHROME_BIN || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
if (!CHROME) { console.error('Chrome not found: set CHROME_BIN'); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = [];
const stop = () => { for (const p of procs) { try { p.kill('SIGKILL'); } catch { /* gone */ } } };
process.on('exit', stop);

procs.push(spawn(process.execPath, [new URL('../node_modules/vite/bin/vite.js', import.meta.url).pathname, '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], { cwd: new URL('..', import.meta.url).pathname, stdio: 'ignore' }));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-ui-'));
procs.push(spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${profile}`, '--no-first-run', '--window-size=1400,900', 'about:blank'], { stdio: 'ignore' }));
for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${DEBUG}/json/version`); await fetch(`http://127.0.0.1:${PORT}/`); break; } catch { await sleep(250); } }
const list = await (await fetch(`http://127.0.0.1:${DEBUG}/json/list`)).json();
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };
let fails = 0;
const check = (name, ok, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' ' + extra)); if (!ok) fails++; };
const mouse = (type, x, y, buttons = 0) => send('Input.dispatchMouseEvent', { type, x, y, button: buttons || type === 'mouseReleased' ? 'left' : 'none', buttons, clickCount: 1 });   // a release names the button that goes up
const key = async (k, code, vk, modifiers = 0) => { await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers }); };

await send('Page.enable'); await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` }); await sleep(6000);
await ev(`document.querySelector('.intro-back')?.remove()`);
const fit = () => ev(`(()=>{ const b=[...document.querySelectorAll('.zoom button')].find(x=>x.textContent==='fit'); b&&b.click(); })()`);
const node = (nid) => `[...document.querySelectorAll('.node')].find(e=>e.dataset.id==='${nid}')`;
const param = (nid, k) => ev(`window.__app.store.graph.nodes.find(n=>n.id==='${nid}').params['${k}']`);

// ---------- Note Pattern: velocity bars ----------
await ev(`(async()=>{ const G = await import('/src/graph.js'); window.__app.store.update((g)=>{ g.nodes=[]; g.wires=[]; const n=G.makeNode('notetext',20,20,{text:'c3 e3 ~ g3@2 c4', vel:''}); n.id='NT'; g.nodes.push(n); }); })()`);
await sleep(1500); await fit(); await sleep(500);
const cols = async () => JSON.parse(await ev(`JSON.stringify([...${node('NT')}.querySelectorAll('.rollvel .vcol')].map(c=>{const r=c.getBoundingClientRect(); return {x:r.left+r.width/2, top:r.top, bottom:r.bottom}}))`));
let cs = await cols();
check('Velocity: a Note Pattern shows one bar column for each of its four notes', cs.length === 4);
const c = cs[1], mid = (c.top + c.bottom) / 2;
await mouse('mouseMoved', c.x, mid); await mouse('mousePressed', c.x, mid, 1); await sleep(80);
await mouse('mouseMoved', c.x, c.bottom - 2, 1); await sleep(120); const down = await param('NT', 'vel');
await mouse('mouseMoved', c.x, c.top + 1, 1); await sleep(120); const up = await param('NT', 'vel');
await mouse('mouseReleased', c.x, c.top - 20, 0); await sleep(300);
check('Velocity: dragging a bar down lowers that note only (and every note gets a velocity)', /^1 0\.[01]\d* ~ 1@2 1$/.test(down), down);
check('Velocity: dragging the same bar back up raises it (the drag does not stop after one step)', /^1 0\.9\d* ~ 1@2 1$/.test(up), up);
cs = await cols(); const c3 = cs[2];
await mouse('mouseMoved', c3.x, c3.bottom - 2); await mouse('mousePressed', c3.x, c3.bottom - 2, 1); await mouse('mouseReleased', c3.x, c3.bottom - 2, 0); await sleep(300); const low = await param('NT', 'vel');
await mouse('mouseMoved', c3.x, c3.top + 1); await mouse('mousePressed', c3.x, c3.top + 1, 1); await mouse('mouseReleased', c3.x, c3.top + 1, 0); await sleep(300); const high = await param('NT', 'vel');
check('Velocity: a click near the bottom of a column lowers a note and a click near the top raises it again, above where the bar was', /0\.1@2/.test(low) && /0\.9\d*@2/.test(high), `${low} | ${high}`);

// ---------- Slice: dividers and click to hear ----------
await ev(`(async()=>{
  const G = await import('/src/graph.js'), M = await import('/src/sampleengine.js'); const st = window.__app.store;
  const rate=8000, n=rate*2, b=new Uint8Array(44+n), dv=new DataView(b.buffer), w4=(o,t)=>[...t].forEach((c,i)=>b[o+i]=c.charCodeAt(0));
  w4(0,'RIFF'); dv.setUint32(4,36+n,true); w4(8,'WAVE'); w4(12,'fmt '); dv.setUint32(16,16,true); dv.setUint16(20,1,true); dv.setUint16(22,1,true); dv.setUint32(24,rate,true); dv.setUint32(28,rate,true); dv.setUint16(32,1,true); dv.setUint16(34,8,true); w4(36,'data'); dv.setUint32(40,n,true);
  for(let i=0;i<n;i++){ const t=i/rate, k=Math.floor(t*4), env=Math.exp(-((t*4)%1)*5); b[44+i]=128+Math.round(110*env*Math.sin(2*Math.PI*(300+k*350)*t)); }
  const real = window.fetch; window.fetch = async (u, i) => String(u).includes('raw.githubusercontent.com/review') ? new Response(b, {status:200, headers:{'content-length':String(b.length)}}) : real(u, i);
  const spec = 'github:review/fixture@' + 'a'.repeat(40) + '/t.wav';
  st.update((g)=>{ g.nodes=[]; g.wires=[]; const so=G.makeNode('samplesource',0,0,{src:spec}); so.id='SO'; const sl=G.makeNode('slice',320,0,{n:4,order:'0 1 2 3',mode:'slice'}); sl.id='SL'; const o=G.makeNode('output',700,0,{}); o.id='OUT'; g.nodes.push(so,sl,o); g.wires.push({id:'wa',from:{node:'SO',port:'out'},to:{node:'SL',port:'in'}},{id:'wb',from:{node:'SL',port:'out'},to:{node:'OUT',port:'in'}}); });
  await M.sourceManager().request(spec,{origin:'own'});
  window.__heard = []; const h = window.__app.hooks; const orig = h.preview; h.preview = (x) => { window.__heard.push(x); return orig ? orig.call(h, x) : true; };
})()`);
await sleep(2000); await fit(); await sleep(600);
const pic = async () => JSON.parse(await ev(`JSON.stringify((()=>{ const cv=${node('SL')}.querySelector('canvas.slicepic'); const r=cv.getBoundingClientRect(); return {left:r.left, width:r.width, y:r.top+r.height/2, hidden:cv.hidden}; })())`));
let p = await pic();
check('Slice: the picture of the loaded file is shown', !p.hidden && p.width > 50);
const at = (f) => p.left + f * p.width;
await mouse('mouseMoved', at(0.5), p.y);
check('Slice: the pointer becomes a drag cursor only over a divider', (await ev(`${node('SL')}.querySelector('canvas.slicepic').style.cursor`)) === 'ew-resize');
await mouse('mouseMoved', at(0.62), p.y);
check('Slice: and not between dividers', (await ev(`${node('SL')}.querySelector('canvas.slicepic').style.cursor`)) === 'default');
await ev('window.__heard.length = 0');
await mouse('mouseMoved', at(0.5), p.y); await mouse('mousePressed', at(0.5), p.y, 1); await sleep(60);
await mouse('mouseMoved', at(0.4), p.y, 1); await sleep(120); await mouse('mouseReleased', at(0.4), p.y, 0); await sleep(300);
check('Slice: dragging the middle divider from 0.5 to 0.4 writes the cuts "0.25 0.4 0.75" and plays nothing', (await param('SL', 'cuts')) === '0.25 0.4 0.75' && (await ev('window.__heard.length')) === 0, await param('SL', 'cuts'));
await mouse('mouseMoved', at(0.4), p.y, 0); await mouse('mousePressed', at(0.4), p.y, 1); await sleep(60);
await mouse('mouseMoved', at(0.99), p.y, 1); await sleep(120); await mouse('mouseReleased', at(0.99), p.y, 0); await sleep(300);
const cuts2 = (await param('SL', 'cuts')).split(' ').map(Number);
check('Slice: a divider cannot be dragged past its neighbour', cuts2[1] < cuts2[2] && cuts2[1] > 0.4, cuts2.join(' '));
await ev(`${node('SL')}.querySelector('.slice-reset').click()`); await sleep(300);
check('Slice: "Equal parts" clears the cuts', (await param('SL', 'cuts')) === '');
await ev('window.__heard.length = 0');
await mouse('mouseMoved', at(0.37), p.y); await mouse('mousePressed', at(0.37), p.y, 1); await mouse('mouseReleased', at(0.37), p.y, 0); await sleep(300);
const heard = JSON.parse(await ev('JSON.stringify(window.__heard)'));
check('Slice: clicking inside the second part asks to hear exactly that part (0.25 to 0.5 of the file, half a second)', heard.length === 1 && Math.abs(heard[0].begin - 0.25) < 1e-6 && Math.abs(heard[0].end - 0.5) < 1e-6 && Math.abs(heard[0].dur - 0.5) < 0.02, JSON.stringify(heard));
await ev(`window.__app.store.update((g)=>{ const s=g.nodes.find(n=>n.id==='SO'); s.params.begin=0.5; s.params.end=1; })`); await sleep(600);
await ev('window.__heard.length = 0'); p = await pic();
await mouse('mouseMoved', at(0.1), p.y); await mouse('mousePressed', at(0.1), p.y, 1); await mouse('mouseReleased', at(0.1), p.y, 0); await sleep(300);
const trimmed = JSON.parse(await ev('JSON.stringify(window.__heard)'));
check('Slice: with the Source trimmed to its second half the first part is 0.5 to 0.625 of the file', trimmed.length === 1 && Math.abs(trimmed[0].begin - 0.5) < 1e-6 && Math.abs(trimmed[0].end - 0.625) < 1e-6, JSON.stringify(trimmed));

// ---------- Audio loop import ----------
await ev(`(()=>{ const sr=44100, bpm=120, step=60/bpm/4, bars=2, n=Math.round(sr*step*16*bars)+4000, x=new Float32Array(n); let seed=7; const rnd=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296)*2-1;
  const BD='x.....x...x.....', SD='....x.......x...', HH='x.x.x.x.x.x.x.x.';
  for (let b=0;b<bars;b++) for (let k=0;k<16;k++) { const s0=Math.round(((b*16+k)*step+0.02)*sr);
    if (BD[k]==='x') for (let i=0;i<0.25*sr;i++){ const t=i/sr; x[s0+i]+=0.9*Math.sin(2*Math.PI*(50*t+(120*(1-Math.exp(-t*25)))/25))*Math.exp(-t*14); }
    if (SD[k]==='x') for (let i=0;i<0.2*sr;i++){ const t=i/sr; x[s0+i]+=(0.55*rnd()+0.3*Math.sin(2*Math.PI*190*t))*Math.exp(-t*22); }
    if (HH[k]==='x') { let q=0; for (let i=0;i<0.05*sr;i++){ const t=i/sr, r=rnd(); x[s0+i]+=0.3*(r-q*0.95)*Math.exp(-t*90); q=r; } } }
  const buf=new ArrayBuffer(44+n*2), v=new DataView(buf), w=(o,t)=>{ for(let i=0;i<t.length;i++) v.setUint8(o+i,t.charCodeAt(i)); };
  w(0,'RIFF'); v.setUint32(4,36+n*2,true); w(8,'WAVEfmt '); v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,1,true); v.setUint32(24,sr,true); v.setUint32(28,sr*2,true); v.setUint16(32,2,true); v.setUint16(34,16,true); w(36,'data'); v.setUint32(40,n*2,true);
  for (let i=0;i<n;i++) v.setInt16(44+i*2, Math.max(-1,Math.min(1,x[i]))*32767, true);
  const dt=new DataTransfer(); dt.items.add(new File([buf],'test-loop.wav',{type:'audio/wav'}));
  const inp=document.getElementById('import-loop-file'); inp.files=dt.files; inp.dispatchEvent(new Event('change',{bubbles:true})); })()`);
await sleep(2500);
const loopOn = (k) => ev(`(()=>{ const r=[...document.querySelectorAll('#loop-grid .loop-row')].find(e=>e.firstChild.textContent==='${k}'); return r ? [...r.querySelectorAll('.loop-c')].map((c,i)=>c.classList.contains('on')?i:-1).filter(i=>i>=0).join(',') : null; })()`);
check('Audio loop: a dropped 120 BPM loop opens the dialog with a waveform and a tempo near 120', (await ev(`!!document.getElementById('loop-wave')`)) && Math.abs(Number(await ev(`document.getElementById('loop-bpm')?.value`)) - 120) <= 1, await ev(`document.getElementById('loop-bpm')?.value`));
check('Audio loop: the kick row is steps 0, 6, 10 and the snare row 4, 12', (await loopOn('bd')) === '0,6,10' && (await loopOn('sd')) === '4,12', `${await loopOn('bd')} | ${await loopOn('sd')}`);
await ev(`document.getElementById('loop-add').click()`); await sleep(500);
const made = JSON.parse(await ev(`JSON.stringify(window.__app.store.graph.nodes.filter(n=>n.type==='drums').map(n=>({steps:n.params.steps, rows:n.params.tracks.map(t=>t.name)})))`));
check('Audio loop: Add puts a 16-step Drum Machine with the rows found on the board', made.length >= 1 && made.some((m) => m.steps === 16 && m.rows.includes('bd') && m.rows.includes('sd')), JSON.stringify(made));

// ---------- Cmd+K ----------
await ev(`document.activeElement.blur?.()`);
const META = 4;
const showPalette = await ev(`(()=>{ const ps=document.querySelector('.pal-search'); return !!ps && ps.offsetParent!==null; })()`);
if (!showPalette) await ev(`document.getElementById('modules-toggle').click()`);
await sleep(400);
await key('k', 'KeyK', 75, META); await sleep(300);
check('Cmd+K with the module list showing puts the cursor in its search box', (await ev(`document.activeElement.className`)) === 'pal-search', await ev(`document.activeElement.className`));
await ev(`document.activeElement.blur(); document.getElementById('modules-toggle').click()`); await sleep(400);
await key('Escape', 'Escape', 27); await key('k', 'KeyK', 75, META); await sleep(400);
check('Cmd+K with the list hidden opens the add-module box with the cursor in it', /add-search/.test(await ev(`document.activeElement.className`)), await ev(`document.activeElement.className`));

// ---------- Cables: only a cable whose ends changed is rewritten (D143) ----------
await ev(`(async()=>{ const G = await import('/src/graph.js'); window.__app.store.update((g)=>{ g.nodes=[]; g.wires=[]; const a=G.makeNode('sample',20,20,{name:'bd*2'}); a.id='CA'; const b=G.makeNode('reverb',520,160,{room:0.3}); b.id='CB'; const c=G.makeNode('output',1000,20,{bpm:120,beats:4}); c.id='CC'; g.nodes.push(a,b,c); g.wires.push({id:'cw1',from:{node:'CA',port:'out'},to:{node:'CB',port:'in'}},{id:'cw2',from:{node:'CB',port:'out'},to:{node:'CC',port:'in'}}); }); })()`);
await sleep(1200);
const d0 = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('g.wire > path.cable')].map(x=>x.getAttribute('d')))`));
await ev(`window.__app.hooks.setParam('CB','room',0.8)`); await sleep(400);
const d1 = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('g.wire > path.cable')].map(x=>x.getAttribute('d')))`));
await ev(`window.__app.store.update((g)=>{ g.nodes.find(n=>n.id==='CB').x = 640; g.nodes.find(n=>n.id==='CB').y = 420; })`); await sleep(500);
const d2 = JSON.parse(await ev(`JSON.stringify([...document.querySelectorAll('g.wire > path.cable')].map(x=>x.getAttribute('d')))`));
check('Cables: two cables are drawn, each with a path', d0.length === 2 && d0.every((d) => /^M[\d.-]+ [\d.-]+ C/.test(d)), JSON.stringify(d0));
check('Cables: turning a knob leaves both cable paths exactly as they were', JSON.stringify(d0) === JSON.stringify(d1), JSON.stringify([d0, d1]));
check('Cables: moving a module rewrites both cables that are plugged into it', d2[0] !== d1[0] && d2[1] !== d1[1], JSON.stringify([d1, d2]));
await ev(`window.__app.store.update((g)=>{ g.wires = g.wires.filter(w=>w.id!=='cw1'); })`); await sleep(400);
const n3 = await ev(`document.querySelectorAll('g.wire > path.cable').length`);
check('Cables: removing a wire removes its cable and keeps the other', n3 === 1, String(n3));
await ev(`window.__app.store.update((g)=>{ g.wires.push({id:'cw3',from:{node:'CA',port:'out'},to:{node:'CB',port:'in'}}); })`); await sleep(400);
check('Cables: a wire added again is drawn', (await ev(`document.querySelectorAll('g.wire > path.cable').length`)) === 2);

console.log(fails ? `\n${fails} FAILED` : '\nall ok');
ws.close(); stop();
process.exit(fails ? 1 : 0);
