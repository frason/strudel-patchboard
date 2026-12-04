// Rooms (G2) phase 2: the real Worker and Durable Objects, run locally by `wrangler dev` (workerd), with real WebSocket clients. Not part of `npm test` (it starts a server and takes ~30 s).
// Run: npm run test:rooms-live
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyGraph, makeNode } from '../src/graph.js';
import { diffGraph } from '../src/roomops.js';

let failures = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond || !extra ? '' : '  [' + extra + ']')); if (!cond) failures++; };
const PORT = 8790, BASE = `http://localhost:${PORT}`, persist = mkdtempSync(join(tmpdir(), 'rooms-live-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TOKEN = 'live-test-' + Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2);
let server = null;
async function start(extra = []) {
  server = spawn('npx', ['wrangler', 'dev', '--config', 'worker/wrangler.toml', '--port', String(PORT), '--local', '--persist-to', persist, '--var', 'ADMIN_TOKEN:' + TOKEN, ...extra], { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; server.stdout.on('data', (d) => (log += d)); server.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 120; i++) { if (/Ready on/.test(log)) return; if (server.exitCode !== null) throw new Error('wrangler stopped: ' + log.slice(-500)); await sleep(500); }
  throw new Error('wrangler did not start: ' + log.slice(-500));
}
async function stop() { if (!server) return; server.kill('SIGINT'); await new Promise((r) => { server.once('exit', r); setTimeout(r, 5000); }); server = null; await sleep(500); }
const board = () => { const g = emptyGraph(), a = makeNode('melody', 10, 10), s = makeNode('synth', 200, 10), o = makeNode('output', 400, 10); g.nodes.push(a, s, o); g.wires.push({ id: 'w0', from: { node: a.id, port: 'out' }, to: { node: s.id, port: 'in' } }); return g; };
// every request to make a room comes from its own made-up address unless the check names one (on Cloudflare the platform sets this header itself; locally it is ours to send)
{ const real = globalThis.fetch; let n = 0; globalThis.fetch = (u, o = {}) => (String(u).endsWith('/api/room') && o.method === 'POST' && !(o.headers && o.headers['cf-connecting-ip']) ? real(u, { ...o, headers: { ...(o.headers || {}), 'cf-connecting-ip': '10.1.' + (n >> 8) + '.' + (n++ & 255) } }) : real(u, o)); }
const make = (graph, headers = {}) => fetch(BASE + '/api/room', { method: 'POST', body: JSON.stringify({ graph }), headers });
function client(id, value, name, kind = 'link') {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/api/room/${id}`), c = { got: [], closed: null, ws, tab: 't' + Math.random().toString(16).slice(2, 10) };
    c.last = (t) => [...c.got].reverse().find((m) => m.t === t);
    c.send = (m) => ws.send(JSON.stringify(m));
    ws.onmessage = (e) => c.got.push(JSON.parse(e.data));
    ws.onclose = (e) => { c.closed = c.last('closed')?.why || e.reason || 'closed'; };
    ws.onerror = () => {};
    ws.onopen = () => { c.send({ t: 'hello', v: 1, credential: { kind, value }, name, clientId: 'c' + Math.random().toString(16).slice(2, 10), tab: c.tab, rev: 0 }); resolve(c); };
    setTimeout(() => resolve(c), 4000);
  });
}
const until = async (f, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await sleep(30); } return false; };
const edit = (g, f) => { const b = JSON.parse(JSON.stringify(g)); f(b); return diffGraph(g, b); };

try {
  await start();
  // ---- making a room ----
  const bad1 = await make({ nodes: 'no' }), bad2 = await make(board(), { origin: 'https://evil.example' }), bad3 = await fetch(BASE + '/api/room', { method: 'POST', body: 'not json' }), bad4 = await fetch(BASE + '/api/elsewhere');
  check('a broken board, another site\'s page, bad JSON and an unknown path are refused', bad1.status === 400 && bad2.status === 403 && bad3.status === 400 && bad4.status === 404, [bad1.status, bad2.status, bad3.status, bad4.status].join());
  const big = await fetch(BASE + '/api/room', { method: 'POST', body: JSON.stringify({ pad: 'x'.repeat(1_700_000) }) });
  check('a board over the size cap is refused before it is read', big.status === 413, String(big.status));
  // 0021 F1: one address may make only a few rooms an hour, wherever the attempt ends; another address is not affected; an IPv6 address counts by its /64
  { const same = { 'cf-connecting-ip': '203.0.113.9' }, st = [];
    for (let i = 0; i < 8; i++) st.push((await make(i % 2 ? { nodes: 'no' } : board(), same)).status);
    const other = await make(board(), { 'cf-connecting-ip': '203.0.113.10' });
    const v6 = []; for (let i = 0; i < 8; i++) v6.push((await make(board(), { 'cf-connecting-ip': '2001:db8:1:2:' + (i + 1) + '::' + i })).status);
    check('one address gets six attempts an hour (failed ones count too), then a plain 429; another address still can', st.slice(0, 6).every((x) => x === 201 || x === 400) && st[6] === 429 && st[7] === 429 && other.status === 201, st.join() + ' / ' + other.status);
    check('IPv6 addresses count by their /64: eight addresses in one range are limited together', v6.slice(0, 6).every((x) => x === 201) && v6[6] === 429, v6.join()); }
  // 0022 F2: admission comes before the body is read, so an oversize body costs the address an attempt too; and an IPv4 address written the IPv6 way is the same person
  { const ip = { 'cf-connecting-ip': '203.0.113.77' }, st = [];
    for (let i = 0; i < 8; i++) st.push((await fetch(BASE + '/api/room', { method: 'POST', headers: ip, body: JSON.stringify({ pad: 'x'.repeat(1_700_000) }) })).status);
    check('six oversize bodies are each refused (413) and counted: the seventh gets 429 before its body is read', st.slice(0, 6).every((x) => x === 413) && st[6] === 429 && st[7] === 429, st.join());
    const mp = []; for (let i = 0; i < 4; i++) mp.push((await make(board(), { 'cf-connecting-ip': '198.51.100.20' })).status);
    for (let i = 0; i < 4; i++) mp.push((await make(board(), { 'cf-connecting-ip': '::ffff:198.51.100.20' })).status);
    check('an IPv4 address and its IPv6-mapped form share one allowance (six, then 429)', mp.slice(0, 6).every((x) => x === 201) && mp[6] === 429, mp.join()); }
  // 0022 second pass F5: the same IPv4 address in every spelling is one person (dotted, hexadecimal, fully written out)
  { const sp = []; for (const ip of ['198.51.100.21', '::ffff:198.51.100.21', '::ffff:c633:6415', '0:0:0:0:0:ffff:c633:6415', '0:0:0:0:0:ffff:198.51.100.21', '::FFFF:C633:6415']) sp.push((await make(board(), { 'cf-connecting-ip': ip })).status);
    sp.push((await make(board(), { 'cf-connecting-ip': '198.51.100.21' })).status);
    check('an IPv4 address in dotted, hexadecimal and written-out IPv6 forms shares one allowance (six, then 429)', sp.slice(0, 6).every((x) => x === 201) && sp[6] === 429, sp.join()); }
  const made = await make(board()), room = await made.json();
  check('a room is made: an id and three links, shown once', made.status === 201 && /^[0-9a-f]{32}$/.test(room.id) && room.links.edit && room.links.watch && room.links.maker && new Set(Object.values(room.links)).size === 3);
  const plain = await fetch(`${BASE}/api/room/${room.id}`);
  check('the room address without a WebSocket is not a page', plain.status === 426);
  const ghost = await client('0'.repeat(32), room.links.edit, 'Ghost'); await sleep(800);
  check('a made-up room id gives no welcome', !ghost.last('welcome'));

  // ---- joining and editing ----
  const a = await client(room.id, room.links.edit, 'Ann'), b = await client(room.id, room.links.edit, 'Bob'), v = await client(room.id, room.links.watch, 'Vic');
  await until(() => a.last('welcome') && b.last('welcome') && v.last('welcome'));
  const w = a.last('welcome');
  check('three people get a welcome with the board, their role and each other', w?.role === 'edit' && w.graph.nodes.length === 3 && v.last('welcome')?.role === 'watch' && (await until(() => a.last('people')?.people.length === 3)));
  const ops = edit(w.graph, (g) => { g.nodes[0].x = 123; });
  a.send({ t: 'ops', opId: a.tab + ':1', ops });
  check('a change is acknowledged, and reaches the other editor and the watcher', await until(() => a.last('ack')?.rev === 1 && b.last('ops')?.rev === 1 && v.last('ops')?.rev === 1));
  v.send({ t: 'ops', opId: v.tab + ':1', ops: edit(w.graph, (g) => { g.nodes[0].x = 5; }) });
  check('a watch link cannot change the board', await until(() => /only watch/.test(v.last('ack')?.reject || '')));
  const stranger = await client(room.id, '0'.repeat(32), 'Eve');
  check('a wrong link is closed with a plain reason', await until(() => stranger.closed && /not valid/.test(stranger.closed)));
  a.send({ t: 'presence', x: 3, y: 4, sel: [] });
  check('a cursor reaches the others', await until(() => b.last('presence')?.data.x === 3));

  // ---- leaving, being saved, coming back after the server restarted ----
  [a, b, v].forEach((c) => c.ws.close());
  await sleep(1500);
  await stop(); await start();
  const back = await client(room.id, room.links.edit, 'Back');
  await until(() => back.last('welcome'));
  check('after the server restarted the room is still there with its board and revision', back.last('welcome')?.graph.nodes[0].x === 123 && back.last('welcome')?.rev === 1, JSON.stringify(back.got.slice(-1)).slice(0, 120));
  back.send({ t: 'ops', opId: back.tab + ':1', ops: edit(back.last('welcome').graph, (g) => { g.nodes[0].x = 124; }) });
  check('and the next change is revision 2', await until(() => back.last('ack')?.rev === 2));

  // ---- the maker resets the links ----
  const mk = await client(room.id, room.links.maker, 'Maker'); await until(() => mk.last('welcome'));
  mk.send({ t: 'reset' });
  check('the maker resets the links: new links come back and everyone is closed', await until(() => mk.last('reset') && back.closed && mk.closed) && /reset/.test(back.closed));
  const old = await client(room.id, room.links.edit, 'Old'), neu = await client(room.id, mk.last('reset').links.edit, 'New');
  check('the old links stop working and the new ones work', await until(() => old.closed && neu.last('welcome')) && !neu.closed);
  // ---- D80: the body is bounded as it arrives, a silent socket is closed by the alarm, the whole origin is compared ----
  { const chunk = new TextEncoder().encode(JSON.stringify({ graph: board(), pad: 'x'.repeat(1_700_000) }));
    const body = new ReadableStream({ start(c) { for (let i = 0; i < chunk.length; i += 65536) c.enqueue(chunk.slice(i, i + 65536)); c.close(); } });
    let status = 0; try { status = (await fetch(BASE + '/api/room', { method: 'POST', body, duplex: 'half' })).status; } catch { status = -1; }
    check('a creation body over the bound is refused (413) even when it arrives in chunks with no Content-Length', status === 413, String(status));
    const silent = await new Promise((resolve) => { const ws = new WebSocket(`ws://localhost:${PORT}/api/room/${room.id}`), r = { open: false, closedAt: null }; const t0 = Date.now(); ws.onopen = () => { r.open = true; }; ws.onclose = () => { r.closedAt = Date.now() - t0; resolve(r); }; setTimeout(() => resolve(r), 30000); });
    check('a socket that never says hello is closed by the alarm within about a minute', silent.open && silent.closedAt !== null && silent.closedAt < 30000, JSON.stringify(silent)); }
  // ---- deleting ----
  const mk2 = await client(room.id, room.links.maker, 'Maker'); await until(() => mk2.last('welcome'));
  mk2.send({ t: 'delete' });
  check('the maker deletes the room: everyone is closed', await until(() => mk2.closed && neu.closed));
  const gone = await client(room.id, mk2.last('reset')?.links?.edit || room.links.maker, 'Late');
  check('a deleted room cannot be joined', await until(() => gone.closed || !gone.last('welcome'), 1500) && !gone.last('welcome'));

  // ---- the operator's page: password, lockout, state, and what its buttons do ----
  { const A = (path, o = {}, ip = '192.0.2.50') => fetch(BASE + '/api/admin/' + path, { ...o, headers: { 'x-admin-token': TOKEN, 'cf-connecting-ip': ip, ...(o.body ? { 'content-type': 'application/json' } : {}), ...(o.headers || {}) } });
    const post = (path, body, ip) => A(path, { method: 'POST', body: JSON.stringify(body) }, ip);
    const none = await fetch(BASE + '/api/admin/state'), wrong = await A('state', { headers: { 'x-admin-token': 'nope' } }, '192.0.2.77');
    check('the admin page refuses a missing or wrong token (401)', none.status === 401 && wrong.status === 401, none.status + '/' + wrong.status);
    const tries = []; for (let i = 0; i < 6; i++) tries.push((await A('state', { headers: { 'x-admin-token': 'bad' + i } }, '192.0.2.78')).status);
    const locked = await A('state', {}, '192.0.2.78'), other = await A('state', {}, '192.0.2.79');
    check('five wrong guesses from one address lock it out for a while (429), even with the right token; another address is not affected', tries.slice(0, 5).every((x) => x === 401) && tries[5] === 429 && locked.status === 429 && other.status === 200, tries.join() + ' / ' + locked.status + ' / ' + other.status);
    const R = await (await make(board())).json(), R2 = await (await make(board())).json();
    const st = await (await A('state')).json();
    check('the state lists the rooms that have reported in, with counts only and no keys', st.rooms.some((r) => r.id === R.id) && !JSON.stringify(st).includes(R.links.edit) && typeof st.used === 'number' && st.paused === false && st.killAll === false, JSON.stringify(Object.keys(st)));
    const c1 = await client(R.id, R.links.edit, 'One'), c2 = await client(R2.id, R2.links.edit, 'Two'); await until(() => c1.last('welcome') && c2.last('welcome'));
    const cl = await post('room', { id: R.id, action: 'close' });
    check('closing one room sends its people out at once and leaves the other room alone', cl.status === 200 && await until(() => c1.closed, 3000) && !c2.closed, String(c1.closed) + '/' + String(c2.closed));
    const again = await client(R.id, R.links.edit, 'Again'); await until(() => again.closed, 2000);
    check('a closed room cannot be joined', !!again.closed && !again.last('welcome'));
    await post('room', { id: R.id, action: 'open' }); const back2 = await client(R.id, R.links.edit, 'Back'); await until(() => back2.last('welcome'), 3000);
    check('reopening lets people in again', !!back2.last('welcome') && !back2.closed);
    const pz = await post('pause', { on: true }), mk3 = await make(board()), still = await client(R2.id, R2.links.edit, 'Still'); await until(() => still.last('welcome'), 2000);
    await post('pause', { on: false }); const mk4 = await make(board());
    check('pausing stops new rooms (503) but not people joining existing ones; unpausing allows them', pz.status === 200 && mk3.status === 503 && !!still.last('welcome') && mk4.status === 201, mk3.status + '/' + mk4.status);
    await post('killall', { on: true });
    check('closing every room sends everybody out', await until(() => c2.closed && back2.closed && still.closed, 3000));
    const late = await client(R2.id, R2.links.edit, 'Late'); await until(() => late.closed, 2000);
    check('nobody can join while every room is closed, and turning it off lets them in', !!late.closed && !late.last('welcome') && (await post('killall', { on: false })).status === 200 && await (async () => { const x = await client(R2.id, R2.links.edit, 'Ok'); return await until(() => x.last('welcome'), 3000); })());
    const del = await post('room', { id: R2.id, action: 'delete' }); await sleep(500);
    const gone2 = await client(R2.id, R2.links.edit, 'Gone'); await until(() => gone2.closed || gone2.last('welcome'), 2000);
    const st2 = await (await A('state')).json();
    check('deleting a room removes it: it cannot be joined and it leaves the list', del.status === 200 && !gone2.last('welcome') && !st2.rooms.some((r) => r.id === R2.id), JSON.stringify(st2.rooms.map((r) => r.id.slice(0, 6))));
    const bad = await post('room', { id: 'zz', action: 'close' });
    check('the admin refuses an id that is not a room', bad.status === 400);
    // D90: a damaged or oversized request never flips a switch
    await post('killall', { on: true });
    const big = await post('killall', { on: false, pad: 'x'.repeat(3000) }), nob = await post('killall', {}), st3 = await (await A('state')).json();
    check('an oversized or incomplete switch request is refused and the switch stays on (413, 400)', big.status === 413 && nob.status === 400 && st3.killAll === true, big.status + '/' + nob.status + '/' + st3.killAll);
    await post('killall', { on: false }); }
  // ---- the kill switch ----
  await stop(); await start(['--var', 'ROOMS_ENABLED:0']);
  const off = await make(board());
  check('with the kill switch off no room is made', off.status === 503);
  // ---- Turnstile (D89): with a secret set, a room needs a proof Cloudflare accepts. Cloudflare's published test secrets always pass / always fail, so this needs a network ----
  await stop(); await start(['--var', 'TURNSTILE_SECRET:2x0000000000000000000000000000000AA']);
  const proof = { 'x-turnstile': 'XXXX.DUMMY.TOKEN.XXXX' };
  const none = await make(board()), failing = await make(board(), proof);
  check('with Turnstile on, a request with no proof is refused (403) before anything else', none.status === 403, String(none.status));
  check('with a secret that always fails, even a well-formed proof is refused (403)', failing.status === 403, String(failing.status));
  await stop(); await start(['--var', 'TURNSTILE_SECRET:1x0000000000000000000000000000000AA']);
  const passing = await make(board(), proof);
  check('with a secret that always passes, a proof makes the room (201)', passing.status === 201, String(passing.status));
  const noProof = await make(board());
  check('and a request with no proof is still refused when the secret would pass anything', noProof.status === 403, String(noProof.status));
} catch (e) { console.log('FAIL the live test stopped: ' + (e && e.stack || e)); failures++; }
finally { await stop(); rmSync(persist, { recursive: true, force: true }); }
if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log('\nrooms live: all ok');
