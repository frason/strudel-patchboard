// Rooms (G2) phase 1: the server's logic run in Node against simulated sockets. No Cloudflare, no network. Run: npm run test:rooms
import { readFileSync } from 'node:fs';
import { createRoom, createBudget, createControls, ADMIN, cleanName, can, ROOM_LIMITS, DAY, MAKE } from '../worker/roomlogic.js';
import { newRoomSecrets, authorize, rotate, sha256hex, verifyTurnstile } from '../worker/roomauth.js';
import { emptyGraph, makeNode } from '../src/graph.js';
import { diffGraph, createRoomCore, bytesOf } from '../src/roomops.js';
import { LIMITS } from '../src/validate.js';

let failures = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond || !extra ? '' : '  [' + extra + ']')); if (!cond) failures++; };
let clock = 1_000_000; const now = () => clock;
const board = () => { const g = emptyGraph(), a = makeNode('melody', 10, 10), s = makeNode('synth', 200, 10), o = makeNode('output', 400, 10); g.nodes.push(a, s, o); g.wires.push({ id: 'w0', from: { node: a.id, port: 'out' }, to: { node: s.id, port: 'in' } }, { id: 'w1', from: { node: s.id, port: 'out' }, to: { node: o.id, port: 'in' } }); return g; };
const sock = () => { const c = { got: [], closed: null, meta: undefined, send(t) { c.got.push(JSON.parse(t)); }, close(why) { c.closed = why; } }; return c; };
const last = (c, t) => [...c.got].reverse().find((m) => m.t === t);
// older checks name changes 'a1' and say hello without a tab; the server now needs `<tab>:<number>` and a tab, so those are filled in here (the same old name is the same new id). { raw: true } sends as is.
const legacy = new Map();
const say = (room, c, m) => {
  if (m && typeof m === 'object' && !m.raw) {
    if (m.t === 'hello' && m.tab === undefined) m = { ...m, tab: m.clientId };
    else if (m.t === 'ops' && c.meta?.tab && !/^[A-Za-z0-9_-]{1,64}:[1-9][0-9]*$/.test(m.opId)) { const k = c.meta.tab + '|' + m.opId; if (!legacy.has(k)) legacy.set(k, legacy.size + 1000); m = { ...m, opId: c.meta.tab + ':' + legacy.get(k) }; }
  } else if (m && typeof m === 'object') { m = { ...m }; delete m.raw; }
  return room.message(c, typeof m === 'string' ? m : JSON.stringify(m));
};
const link = (value) => ({ kind: 'link', value });
let seq = 0;
async function join(room, value, name = 'Ann', clientId = 'c' + ++seq) { const c = sock(); room.open(c); await say(room, c, { t: 'hello', v: 1, credential: link(value), name, clientId, rev: 0 }); c.id = clientId; return c; }
const edit = (g, f) => { const b = JSON.parse(JSON.stringify(g)); f(b); return diffGraph(g, b); };

// ---- authorize: good and hostile credentials ----
const S = await newRoomSecrets();
check('authorize: the three links give owner, editor and viewer', (await authorize(link(S.links.maker), S.facts)).role === 'owner' && (await authorize(link(S.links.edit), S.facts)).role === 'editor' && (await authorize(link(S.links.watch), S.facts)).role === 'viewer');
const hostile = [null, undefined, 'abc', {}, { kind: 'link' }, { kind: 'link', value: 5 }, { kind: 'link', value: '' }, { kind: 'link', value: 'z'.repeat(32) }, { kind: 'link', value: S.links.edit.toUpperCase() }, { kind: 'link', value: S.links.edit + '0' }, { kind: 'link', value: S.links.edit.slice(1) }, { kind: 'account', value: S.links.edit }, { kind: 'link', value: '__proto__' }, { kind: 'link', value: [S.links.edit] }, { kind: 'link', value: { toString: () => S.links.edit } }, { kind: 'link', value: sha256hex ? await sha256hex(S.links.edit) : '' }];
const refusals = []; for (const h of hostile) refusals.push(!!(await authorize(h, S.facts)).refused);
check('authorize: sixteen hostile or wrong credentials are all refused', refusals.every(Boolean), refusals.join());
check('the room stores only hashes of the links', !JSON.stringify(S.facts).includes(S.links.edit) && !JSON.stringify(S.facts).includes(S.links.maker) && /^[0-9a-f]{64}$/.test(S.facts.hashes.edit));

// ---- joining, roles, changes ----
{
  const secrets = await newRoomSecrets(), room = createRoom({ graph: board(), auth: { authorize, rotate }, now, facts: secrets.facts });
  const ann = await join(room, secrets.links.edit, 'Ann'), bob = await join(room, secrets.links.edit, 'Bob'), vic = await join(room, secrets.links.watch, 'Vic');
  check('welcome gives the role, the whole board, the revision and the people', last(ann, 'welcome')?.role === 'edit' && last(ann, 'welcome').graph.nodes.length === 3 && last(ann, 'welcome').rev === 0 && last(vic, 'welcome').role === 'watch');
  check('everybody already in is told when somebody joins', last(ann, 'people')?.people.length === 3 && last(bob, 'people')?.people.some((p) => p.name === 'Vic' && p.role === 'watch'));
  const ops1 = edit(room.graph, (g) => { g.nodes[0].x = 55; });
  await say(room, ann, { t: 'ops', opId: 'a1', ops: ops1 });
  check('an accepted change is acknowledged and sent to everybody else, in order', last(ann, 'ack')?.rev === 1 && last(bob, 'ops')?.rev === 1 && last(vic, 'ops')?.from === ann.id && !last(ann, 'ops') && room.graph.nodes[0].x === 55);
  const before = bob.got.length;
  await say(room, ann, { t: 'ops', opId: 'a1', ops: ops1 });
  check('a change sent twice is answered twice and applied once', last(ann, 'ack').rev === 1 && room.rev === 1 && bob.got.length === before);
  await say(room, vic, { t: 'ops', opId: 'v1', ops: edit(room.graph, (g) => { g.nodes[0].x = 1; }) });
  check('a watch link cannot change the board', /only watch/.test(last(vic, 'ack').reject) && room.graph.nodes[0].x === 55 && room.rev === 1);
  await say(room, bob, { t: 'ops', opId: 'b1', ops: [{ op: 'removeNode', id: 'nope' }, { op: 'addWire', wire: { id: 'wz', from: { node: 'zz', port: 'out' }, to: { node: 'yy', port: 'in' } } }] });
  check('a change that cannot make sense is refused as a whole, nothing is forwarded', !!last(bob, 'ack').reject && room.rev === 1 && !last(ann, 'ops'));
  check('a refused change moves nothing', room.rev === 1 && room.graph.nodes.length === 3);
  await say(room, ann, { t: 'presence', x: 5, y: 'NaN', sel: ['a', 'b"><x', 7, 'c'], editing: 'n1' });
  const pr = last(bob, 'presence');
  check('presence is cleaned, relayed to the others only, and not part of the revision', pr?.data.x === 5 && pr.data.y === null && pr.data.sel.join() === 'a,c' && !last(ann, 'presence') && room.rev === 1);
  await say(room, vic, { t: 'presence', x: 1, y: 1 });
  check('a person who only watches still has a cursor', last(bob, 'presence')?.from === vic.id);
  let relayed = 0; const mark = bob.got.length; for (let i = 0; i < 40; i++) await say(room, ann, { t: 'presence', x: i, y: i }); relayed = bob.got.length - mark;
  check('presence is limited to about ten a second', relayed >= 8 && relayed <= 12, String(relayed));
  clock += 2000;

  // ---- hostile frames ----
  const hostileFrames = ['{', '[]', 'null', '"x"', JSON.stringify({ t: 5 }), JSON.stringify({ t: 'launch' }), JSON.stringify({ t: 'ops' }), '{"t":"ops","opId":"x","ops":"no"}', '{"t":"ops","opId":"x","ops":[{"op":"setParam","id":"__proto__","key":"__proto__","value":1}]}', 'x'.repeat(ROOM_LIMITS.frame + 1)];
  const res = [];
  for (const f of hostileFrames) { const c = await join(room, secrets.links.edit, 'Zed', 'h' + ++seq).catch(() => null); if (!c || c.closed) { res.push('nojoin'); continue; } await say(room, c, f); res.push(c.closed || last(c, 'ack')?.reject || 'ignored'); room.closed(c); }
  check('hostile frames are refused or closed and the board is untouched', res.every((r) => r !== 'ignored' && r !== 'nojoin') && room.rev === 1 && room.graph.nodes.length === 3, res.join(' | '));
  check('no prototype pollution came of it', ({}).polluted === undefined && Object.keys(Object.prototype).length === 0);
  const strange = sock(); room.open(strange); await say(room, strange, { t: 'ops', opId: 'q', ops: [] });
  check('a connection that has not said hello gets nothing', strange.closed === 'say hello first');
  const idle = sock(); room.open(idle); clock += ROOM_LIMITS.helloMs + 1; room.sweep();
  check('a connection that never says hello is closed', idle.closed === 'no hello');
  const bad = sock(); room.open(bad); await say(room, bad, { t: 'hello', v: 1, credential: link('0'.repeat(32)), name: 'X', clientId: 'x1' });
  check('a wrong link is closed with a plain reason and sees no board', /not valid/.test(bad.closed) && !last(bad, 'welcome'));
  const v2 = sock(); room.open(v2); await say(room, v2, { t: 'hello', v: 2, credential: link(secrets.links.edit), name: 'X', clientId: 'x2' });
  check('a client of another version is told to reload', /reload/.test(v2.closed));
  const twin = sock(); room.open(twin); await say(room, twin, { t: 'hello', v: 1, credential: link(secrets.links.edit), name: 'Ann', clientId: ann.id });
  check('the same tab cannot join twice', /already/.test(twin.closed));
  const ann2 = await join(room, secrets.links.edit, 'Ann');
  check('two people with one name get distinct names', last(ann2, 'welcome') && room.count && last(bob, 'people').people.filter((p) => p.name.startsWith('Ann')).length === 2 && new Set(last(bob, 'people').people.map((p) => p.name)).size === last(bob, 'people').people.length);
  check('names are cleaned', cleanName('  <b>Sam</b>\u0007  Lee ') === 'bSamb Lee' && cleanName('') === 'Guest' && cleanName('x'.repeat(99)).length === 24 && cleanName(5) === 'Guest' && cleanName('Zoë  Ng') === 'Zoë Ng');

  // ---- rate limit ----
  const rl = await join(room, secrets.links.edit, 'Rate'); let refused = 0;
  for (let i = 0; i < 100; i++) { await say(room, rl, { t: 'ops', opId: 'r' + i, ops: edit(room.graph, (g) => { g.nodes[1].x = i; }) }); if (/too many/.test(last(rl, 'ack').reject || '')) refused++; }
  check('changes beyond a burst of 60 in an instant are refused', refused >= 30 && refused <= 45, String(refused));
  clock += 10_000;
}

// ---- limits on people ----
{
  const secrets = await newRoomSecrets(), room = createRoom({ graph: board(), auth: { authorize, rotate }, now, facts: secrets.facts });
  const editors = []; for (let i = 0; i < 7; i++) editors.push(await join(room, secrets.links.edit, 'E' + i));
  check('at most six people edit; the seventh is told to watch instead', editors.slice(0, 6).every((c) => !c.closed) && /watch/.test(editors[6].closed || ''));
  const w1 = await join(room, secrets.links.watch, 'W1'), w2 = await join(room, secrets.links.watch, 'W2'), w3 = await join(room, secrets.links.watch, 'W3');
  check('watchers fill the room up to eight, the ninth is refused', !w1.closed && !w2.closed && /full/.test(w3.closed || ''));
  check('every person gets a colour of their own', new Set(editors.slice(0, 6).map((c) => c.meta.color)).size === 6);
}

// ---- reset, delete, kill switch, expiry, saving ----
{
  const secrets = await newRoomSecrets(), auth = { authorize, rotate }, room = createRoom({ graph: board(), auth, now, facts: secrets.facts });
  const ed = await join(room, secrets.links.edit, 'Ed'), mk = await join(room, secrets.links.maker, 'Maker');
  check('the private maker key makes the owner, who also edits', last(mk, 'welcome').maker === true && last(mk, 'welcome').role === 'edit' && last(ed, 'welcome').maker === false);
  await say(room, ed, { t: 'reset' });
  check('an editor cannot reset the links or delete the room', !!last(ed, 'error') && !ed.closed && !mk.closed);
  await say(room, ed, { t: 'delete' });
  check('an editor cannot delete the room', !room.isDeleted);
  await say(room, mk, { t: 'reset' });
  const fresh = last(mk, 'reset').links;
  check('reset closes everyone at once and answers the maker with the new links', ed.closed && mk.closed && /reset/.test(ed.closed) && fresh.edit && fresh.watch && room.count === 0);
  const old = await join(room, secrets.links.edit, 'Old'), neu = await join(room, fresh.edit, 'New'), mk2 = await join(room, secrets.links.maker, 'Maker');
  check('after a reset the old links stop working, the new ones and the maker key work', !!old.closed && !neu.closed && !mk2.closed);
  room.setEnabled(false);
  check('the kill switch closes everyone with a plain reason and refuses new people', /switched off/.test(neu.closed) && /switched off/.test((await join(room, fresh.edit, 'Late')).closed));
  room.setEnabled(true);
  const back = await join(room, fresh.edit, 'Back'); check('and the switch can be turned back on', !back.closed);
  await say(room, back, { t: 'ops', opId: 's1', ops: edit(room.graph, (g) => { g.nodes[0].x = 77; }) });
  check('saving is batched: a change is not due at once, it is after five seconds', room.due(now()) === false && room.due(now() + 5001) === true);
  const snap = room.snapshot(); room.saved(now() + 5001);
  check('after a save nothing is due', room.due(now() + 99999) === false);
  const woke = createRoom({ snapshot: JSON.parse(JSON.stringify(snap)), auth, now, facts: snap.facts });
  check('a room woken from its snapshot has the same board and keeps counting revisions', woke.graph.nodes[0].x === 77 && woke.rev === snap.rev && snap.rev >= 1);
  const again = await join(woke, fresh.edit, 'Again'); await say(woke, again, { t: 'ops', opId: 'z', ops: edit(woke.graph, (g) => { g.nodes[0].x = 3; }) });
  check('and the next change is the next revision', last(again, 'ack').rev === snap.rev + 1);
  [mk2, back, again].forEach((c) => { room.closed(c); woke.closed(c); });
  room.closed(mk2); room.closed(back);
  const t0 = now(); check('a room with nobody in it is due to be saved and to be deleted 24 hours later', room.due() && room.alarmAt() >= t0 && room.alarmAt() - t0 <= ROOM_LIMITS.lifeMs && !room.expired(t0 + ROOM_LIMITS.lifeMs - 2000));
  check('it expires after the day', room.expired(room.alarmAt() + 1));
  const comeback = await join(room, fresh.edit, 'Early');
  check('somebody returning stops the countdown', room.alarmAt() === null && !room.expired(room.alarmAt() ?? 0 + 1e12));
  const del = await join(room, secrets.links.maker, 'Maker3'); await say(room, del, { t: 'delete' });
  check('the maker can delete the room: everyone is closed and it is gone', room.isDeleted && comeback.closed === 'the room was deleted' && room.expired());
}

// ---- the identity seam: handlers work with a fake authorizer and never see a secret ----
{
  const fake = { async authorize(cred) { return cred && cred.kind === 'account' ? { principal: { kind: 'account', id: 'u-' + cred.value }, role: cred.value === 'boss' ? 'owner' : 'editor' } : { refused: 'sign in' }; }, async rotate() { return { edit: 'e', watch: 'w' }; } };
  const room = createRoom({ graph: board(), auth: fake, now });
  const c = sock(); room.open(c); await say(room, c, { t: 'hello', v: 1, credential: { kind: 'account', value: 'boss' }, name: 'Boss', clientId: 'acct1' });
  check('with account-kind principals the handlers work without any secret', last(c, 'welcome')?.maker === true && c.meta.principal.kind === 'account' && !!c.meta.clientId);
  await say(room, c, { t: 'ops', opId: 'k', ops: edit(room.graph, (g) => { g.nodes[0].x = 9; }) });
  check('and a change by that person is applied', room.graph.nodes[0].x === 9);
  const src = readFileSync(new URL('../worker/roomlogic.js', import.meta.url), 'utf8');
  check('roomlogic.js never mentions a secret or a digest (only roomauth.js reads them)', !/token|hash|sha-?256|secret/i.test(src), (src.match(/token|hash|sha-?256|secret/i) || [''])[0]);
  check('abilities are a closed table', can('owner', 'resetLinks') && can('editor', 'edit') && !can('editor', 'delete') && !can('viewer', 'edit') && can('viewer', 'watch') && !can('nobody', 'watch'));
}

// ---- the free plan's daily allowance ----
{
  let day = '2026-12-02'; const b = createBudget({}, () => day);
  check('a new day starts with room to make rooms', b.canMakeRoom() && b.used() === 0);
  b.request(89_000); check('under 90% of the requests a room can still be made', b.canMakeRoom());
  b.request(2000); check('at 90% new rooms are refused', !b.canMakeRoom());
  day = '2026-12-03'; check('the next day the counters start again', b.canMakeRoom() && b.state().requests === 0);
  b.message(2_000_000); check('two million incoming messages count as 100,000 requests', Math.abs(b.used() - 1) < 1e-9 && !b.canMakeRoom());
  day = '2026-12-04'; b.active(DAY.gbSeconds / DAY.room * 0.95); check('about 28 hours of active room time refuse a new room', !b.canMakeRoom());
}

// ---- the operator's controls (admin page) ----
{
  const { adminOk } = await import('../worker/roomauth.js');
  check('the admin password: right one passes, wrong, empty, missing and a short expected one do not', await adminOk('a-long-enough-token-1', 'a-long-enough-token-1') && !(await adminOk('a-long-enough-token-2', 'a-long-enough-token-1')) && !(await adminOk('', 'a-long-enough-token-1')) && !(await adminOk('x', undefined)) && !(await adminOk('short', 'short')));
  let t = 5_000_000; const c = createControls({}, () => t), id = (n) => String(n).padStart(32, '0').replace(/0/g, 'a').slice(0, 31) + (n % 10);
  const A = 'a'.repeat(32), B = 'b'.repeat(32);
  check('nothing is switched off to begin with', c.entering(A) === null && c.creating() === null && c.ruleFor(A) === null);
  c.set({ paused: true }); check('pausing refuses new rooms but not joining', !!c.creating() && c.entering(A) === null); c.set({ paused: false });
  c.set({ killAll: true }); check('closing every room refuses joining and tells every room to close', /switched off/.test(c.entering(A)) && c.ruleFor(B) === 'close'); c.set({ killAll: false });
  check('one room can be closed, deleted and reopened; a bad id or action is refused', c.kill(A, 'close') && c.entering(A) === 'this room was closed' && c.ruleFor(A) === 'close' && c.entering(B) === null && c.kill(A, 'delete') && c.ruleFor(A) === 'delete' && c.kill(A, 'open') && c.ruleFor(A) === null && !c.kill('nope', 'close') && !c.kill(A, 'burn'));
  c.note(A, { people: 2, rev: 3, bytes: 1200, created: t - 1000, messages: 5 }); c.note(A, { people: 3, messages: 7 });
  const r = c.rooms()[0]; check('a room reports in with counts only, and they add up', r.id === A && r.people === 3 && r.msgs === 12 && r.created === t - 1000 && Object.keys(r).sort().join() === 'bytes,created,id,msgs,people,rev,rule,seen');
  c.note(A, { gone: true }); check('a room that has gone leaves the list', c.rooms().length === 0);
  for (let i = 0; i < ADMIN.keep + 20; i++) { t += 10; c.note(id(i), { people: 1 }); }
  check('the index is bounded and keeps the most recently seen rooms', c.rooms().length <= ADMIN.keep);
  t += ADMIN.forgetMs + 1; c.note(B, { people: 1 }); check('a room not heard from for two days is forgotten', c.rooms().length === 1 && c.rooms()[0].id === B);
  const f = createControls({}, () => t); for (let i = 0; i < ADMIN.failsEach - 1; i++) f.fail('w1');
  check('four wrong guesses do not lock', !f.locked('w1')); f.fail('w1');
  check('five wrong guesses lock that address and no other', f.locked('w1') && !f.locked('w2'));
  t += ADMIN.windowMs + 1; check('the lock ends after 15 minutes', !f.locked('w1'));
  { const h = createControls({}, () => t); for (let i = 0; i < ADMIN.failsAll; i++) h.fail('y' + i); check('D90: the global lock is separate from an address lock, so a fresh address is not locked on its own', h.lockedAll() && !h.lockedHere('fresh') && h.lockedHere('y0') === false); h.fail('y0'); }
  const g = createControls({}, () => t); for (let i = 0; i < ADMIN.failsAll; i++) g.fail('x' + i); check('sixty wrong guesses from anybody lock everybody', g.locked('x0') && g.locked('fresh'));
  const s1 = createControls({}, () => t); s1.set({ paused: true, killAll: true }); s1.kill(A, 'delete'); s1.note(B, { people: 1 }); const back = createControls(JSON.parse(JSON.stringify(s1.state())), () => t);
  check('the controls survive being saved and loaded', back.creating() && /switched off/.test(back.entering(A)) && back.ruleFor(A) === 'delete' && back.rooms().length === 1);
}

// ---- 0021 F1: who may make rooms ----
{
  let day = '2026-12-02', t = 1_000_000; const b = createBudget({}, () => day);
  const tries = (who, n) => Array.from({ length: n }, () => b.reserve(who, t));
  check('one address gets six attempts in an hour, the seventh is refused with a plain reason', tries('a', 6).every((r) => r.ok) && (() => { const r = b.reserve('a', t); return !r.ok && /last hour/.test(r.why); })());
  check('another address is not affected by it', b.reserve('b', t).ok);
  t += 3600_000; check('after an hour the address may try again', b.reserve('a', t).ok);
  for (let i = 0; i < 3; i++) { t += 3600_000; tries('a', 6); }   // hourly resets: the day count is what stops it
  check('twenty a day is the most for one address, whatever the hour', (() => { const r = b.reserve('a', t + 3600_000); return !r.ok && /in a day/.test(r.why); })());
  check('every attempt is counted as a request, a refusal too, so the day sees what the door is costing', b.state().requests >= 4 * 6 + 20);
  day = '2026-12-03'; check('the next day forgets every address', b.reserve('a', t).ok && Object.keys(b.state().addrs).length === 1);
  // the table is bounded: after MAKE.table addresses the rest share one stricter bucket
  const c = createBudget({}, () => day); for (let i = 0; i < MAKE.table; i++) c.reserve('x' + i, t);
  const over = []; for (let i = 0; i < MAKE.overflowPerDay + 5; i++) over.push(c.reserve('new' + i, t).ok);
  check('past the table size new addresses share one bucket with its own daily cap, and the table does not grow', Object.keys(c.state().addrs).length === MAKE.table && over.slice(0, MAKE.overflowPerDay).every(Boolean) && !over[MAKE.overflowPerDay]);
  const d = createBudget({}, () => day); d.request(91_000); check('the day\'s allowance still stops everybody first', !d.reserve('z', t).ok && /allowance/.test(d.reserve('z', t).why));
}

// ---- Turnstile: the check that a person starts a room (D89) ----
{
  const asks = []; const reply = (status, body) => async (url, o) => { asks.push({ url, body: String(o.body), signal: !!o.signal }); return { ok: status === 200, status, json: async () => body }; };
  const good = 'a'.repeat(40);
  check('Turnstile: a missing, short or non-text proof is refused (403) without asking anyone', (await Promise.all([undefined, null, '', 'short', 5, {}, 'x'.repeat(3000)].map((t) => verifyTurnstile('s', t, reply(200, { success: true }))))).every((r) => !r.ok && r.status === 403) && asks.length === 0);
  const ok = await verifyTurnstile('SECRET', good, reply(200, { success: true }));
  check('Turnstile: Cloudflare says success: the room may be made, and only the secret and the proof are sent', ok.ok === true && asks.length === 1 && asks[0].url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify' && new URLSearchParams(asks[0].body).get('secret') === 'SECRET' && new URLSearchParams(asks[0].body).get('response') === good && [...new URLSearchParams(asks[0].body).keys()].length === 2 && asks[0].signal);
  const no = await verifyTurnstile('s', good, reply(200, { success: false, 'error-codes': ['timeout-or-duplicate'] }));
  check('Turnstile: a proof Cloudflare rejects (or one already used) is refused (403)', !no.ok && no.status === 403);
  check('Turnstile: success must be exactly true', !(await verifyTurnstile('s', good, reply(200, { success: 'true' }))).ok && !(await verifyTurnstile('s', good, reply(200, {}))).ok);
  const down = await verifyTurnstile('s', good, reply(500, {})), thrown = await verifyTurnstile('s', good, async () => { throw new Error('offline'); }), junk = await verifyTurnstile('s', good, async () => ({ ok: true, json: async () => { throw new Error('not json'); } }));
  check('Turnstile: when Cloudflare cannot be reached or answers badly, no room is made (503 for an error, 403 for nonsense): it fails closed', !down.ok && down.status === 503 && !thrown.ok && thrown.status === 503 && !junk.ok && junk.status === 403);
}

// ---- handoff 0022: what the first hardening still missed (D84) ----
{
  const mk = async () => { const secrets = await newRoomSecrets(), room = createRoom({ graph: board(), auth: { authorize, rotate }, now, facts: secrets.facts }); return { secrets, room }; };
  const hi = async (room, value, tab, clientId, seqNo = 0) => { const c = sock(); room.open(c); await say(room, c, { t: 'hello', v: 1, raw: true, credential: link(value), name: clientId, clientId, tab, seq: seqNo, rev: 0 }); c.id = clientId; return c; };
  const setx = (room, x) => edit(room.graph, (g) => { g.nodes[0].x = x; });
  const raw = (room, c, opId, x) => say(room, c, { t: 'ops', raw: true, opId, ops: setx(room, x) });
  const ack = (c) => last(c, 'ack');
  // F1: sixteen other tabs come and go after the first one left; its change then arrives again from a page that says it had sent change 1
  { const { secrets, room } = await mk(); let a = await hi(room, secrets.links.edit, 'old', 'a1'); await raw(room, a, 'old:1', 11); room.closed(a);
    for (let i = 0; i < 17; i++) { const c = await hi(room, secrets.links.edit, 'new' + i, 'n' + i); await raw(room, c, 'new' + i + ':1', 20 + i); room.closed(c); }
    a = await hi(room, secrets.links.edit, 'old', 'a2', 1); await raw(room, a, 'old:1', 11);
    check('0022 F1: after 17 other tabs the first one is forgotten, yet its resend (the page says it had sent change 1) is refused with a refresh and never overwrites newer music', room.graph.nodes[0].x === 36 && ack(a).resync === true && room.snapshot().outcomes.length <= 16, 'x=' + room.graph.nodes[0].x);
    await raw(room, a, 'old:2', 50); check('0022 F1: a new change from that same tab (a higher number) runs normally', room.graph.nodes[0].x === 50 && !ack(a).reject); }
  // second pass F1: a move that only makes the numbers longer must not push an accepted board over the size a board may have (it could not be woken from storage)
  { const g = emptyGraph(); for (let i = 0; i < 380; i++) g.nodes.push(makeNode('code', 0, 0));
    const per = Math.floor((LIMITS.bytes - 1 - bytesOf({ nodes: g.nodes, wires: [], groups: [] })) / g.nodes.length);
    g.nodes.forEach((n) => { n.params.code += ' '.repeat(per); });
    let pad = LIMITS.bytes - 1 - bytesOf({ nodes: g.nodes, wires: [], groups: [] }); for (let i = 0; pad > 0 && i < g.nodes.length; i++) { const k = Math.min(pad, 1); g.nodes[i].params.code += ' '.repeat(k); pad -= k; }
    const start = bytesOf({ nodes: g.nodes, wires: [], groups: [] });
    const core = createRoomCore(g), before = core.graph.nodes.map((n) => n.x).join();
    const r = core.receive(g.nodes.map((n) => ({ op: 'setField', id: n.id, key: 'x', value: 1_000_000 })));
    check('0022 second pass F1: a board just under the size limit is accepted as it is (' + start + ' bytes)', start <= LIMITS.bytes && start > LIMITS.bytes - 100, String(start));
    check('0022 second pass F1: a move that would make it larger than a board may be is refused whole, and nothing changed', r.ok === false && /larger than a board may be/.test(r.reason) && core.graph.nodes.map((n) => n.x).join() === before && core.rev === 0, JSON.stringify(r).slice(0, 160));
    check('0022 second pass F1: the board that was kept can still be woken from its snapshot', (() => { try { createRoom({ snapshot: JSON.parse(JSON.stringify({ graph: core.graph, rev: core.rev })), auth: { authorize, rotate }, now }); return true; } catch { return false; } })());
    const small = createRoomCore(board()), r2 = small.receive([{ op: 'setField', id: small.graph.nodes[0].id, key: 'x', value: 1_000_000 }]); check('0022 second pass F1: an ordinary move still works', r2.ok && small.graph.nodes[0].x === 1_000_000); }
  // second pass F2: the real client's hello says what it sent only when the send worked; the server's own history of a tab it still remembers decides, so an undelivered change is not thrown away
  { const { secrets, room } = await mk(); let a = await hi(room, secrets.links.edit, 'keep', 'k1'); await raw(room, a, 'keep:1', 11); room.closed(a);
    a = await hi(room, secrets.links.edit, 'keep', 'k2', 2); await raw(room, a, 'keep:2', 22);
    check('0022 second pass F2: a tab the server still remembers keeps its history: a hello that says change 2 was sent does not refuse change 2, which never arrived', room.graph.nodes[0].x === 22 && !ack(a).reject && !ack(a).resync, JSON.stringify(ack(a))); }
  // F3: a viewer with the same tab id cannot disturb an editor's replay state; it is refused before any state is touched
  { const { secrets, room } = await mk(); const v = await hi(room, secrets.links.watch, 'victim', 'v1'), e = await hi(room, secrets.links.edit, 'victim', 'e1');
    check('0022 F3: the same tab id from a different kind of person is not let in beside the editor', v.closed === null ? e.closed !== null : /already in the room/.test(e.closed || v.closed || ''), String(v.closed) + '/' + String(e.closed));
    const w = (v.closed ? e : v);   // whichever got in
    const watcher = w === e ? null : v;
    if (watcher) { await raw(room, watcher, 'victim:9007199254740991', 99); room.closed(watcher); }
    const e2 = await hi(room, secrets.links.edit, 'victim', 'e2'); await raw(room, e2, 'victim:1', 11);
    check('0022 F3: after a watcher used the editor\'s tab id and a huge number, the editor\'s change 1 still runs', room.graph.nodes[0].x === 11 && !ack(e2).reject, JSON.stringify(ack(e2))); }
  // F3: a watcher cannot move an editor's barrier or answers even by trying to edit
  { const { secrets, room } = await mk(); const v = await hi(room, secrets.links.watch, 'tw', 'v1'); await raw(room, v, 'tw:9', 5);
    check('0022 F3: a watcher\'s change is refused plainly and leaves nothing in the replay memory', /can only watch/.test(ack(v).reject) && room.snapshot().outcomes.length === 0); }
  // the same tab from the same kind of person: the new line replaces the old
  { const { secrets, room } = await mk(); const a = await hi(room, secrets.links.edit, 'same', 'a1'), b = await hi(room, secrets.links.edit, 'same', 'a2');
    check('0022 F3: the same editor tab connecting again replaces its dead line', a.closed === 'this tab connected again' && b.closed === null && last(b, 'welcome')); }
  // F4: ids that are not what this app sends are refused, never trimmed or silently unprotected
  { const { secrets, room } = await mk(); const none = sock(); room.open(none); await say(room, none, { t: 'hello', v: 1, raw: true, credential: link(secrets.links.edit), name: 'x', clientId: 'x1', rev: 0 });
    check('0022 F4: a hello without a tab is closed with a plain reason', /out of date/.test(none.closed || ''), String(none.closed));
    const long = sock(); room.open(long); await say(room, long, { t: 'hello', v: 1, raw: true, credential: link(secrets.links.edit), name: 'x', clientId: 'x2', tab: 'x'.repeat(65), rev: 0 });
    const num = sock(); room.open(num); await say(room, num, { t: 'hello', v: 1, raw: true, credential: link(secrets.links.edit), name: 'x', clientId: 'x3', tab: 42, rev: 0 });
    check('0022 F4: a 65-character tab and a numeric tab are refused too', !!long.closed && !!num.closed);
    const c = await hi(room, secrets.links.edit, 'good', 'g1'); const bad = ['good', 'good:0', 'good:01', 'good:1.5', 'good:-1', 'good:abc', 'other:1', 'good:' + '9'.repeat(30), ':1', 'good:1:2'.replace('1:2', 'x'), 'a'.repeat(120) + ':1'];
    let refused = 0; for (const id of bad) { await raw(room, c, id, 7); if (/valid id/.test(ack(c).reject || '')) refused++; }
    check('0022 F4: change ids that are not "<this tab>:<positive whole number>" are refused (' + refused + ' of ' + bad.length + ')', refused === bad.length && room.graph.nodes[0].x === 10, refused + '/' + bad.length); }
}

// ---- handoff 0021: a change sent again, a connection that was removed, the clocks that must start (D80) ----
{
  const mk = async () => { const secrets = await newRoomSecrets(), room = createRoom({ graph: board(), auth: { authorize, rotate }, now, facts: secrets.facts }); return { secrets, room }; };
  const hi = async (room, value, tab, clientId) => { const c = sock(); room.open(c); await say(room, c, { t: 'hello', v: 1, credential: link(value), name: clientId, clientId, tab, rev: 0 }); c.id = clientId; return c; };
  const setx = (room, x) => edit(room.graph, (g) => { g.nodes[0].x = x; });
  // F2: the answer to a lost acknowledgement must not overwrite a newer edit
  { const { secrets, room } = await mk(); const e1 = await hi(room, secrets.links.edit, 'tabE', 'e1'), m = await hi(room, secrets.links.edit, 'tabM', 'm1');
    await say(room, e1, { t: 'ops', opId: 'tabE:1', ops: setx(room, 11) }); await say(room, m, { t: 'ops', opId: 'tabM:1', ops: setx(room, 20) });
    const stale = { t: 'ops', opId: 'tabE:1', ops: edit({ ...room.graph, nodes: room.graph.nodes.map((n, i) => (i ? n : { ...n, x: 20 })) }, (g) => { g.nodes[0].x = 11; }) };
    room.closed(e1); const e2 = await hi(room, secrets.links.edit, 'tabE', 'e2'); await say(room, e2, stale);
    check('D80 F2: a change sent again on a new connection gets its first answer and does not overwrite a newer edit', room.graph.nodes[0].x === 20 && last(e2, 'ack').rev === 1 && last(e2, 'ack').again === true && room.rev === 2);
    // 31 later answers push the first one out of memory: an id no longer remembered is refused, not run
    for (let i = 2; i <= 33; i++) { clock += 40; await say(room, e2, { t: 'ops', opId: `tabE:${i}`, ops: setx(room, 100 + i) }); }
    const rev = room.rev; await say(room, e2, { t: 'ops', opId: 'tabE:1', ops: setx(room, 5) });
    check('D80 F2: an id that is no longer remembered is refused with a refresh, never run as new work', last(e2, 'ack').resync === true && !!last(e2, 'ack').reject && room.rev === rev && room.graph.nodes[0].x === 133);
    // what each tab was told survives a sleeping room
    const snap = JSON.parse(JSON.stringify(room.snapshot())), woke = createRoom({ snapshot: snap, auth: { authorize, rotate }, now, facts: snap.facts }); const e3 = await hi(woke, secrets.links.edit, 'tabE', 'e3');
    await say(woke, e3, { t: 'ops', opId: 'tabE:33', ops: setx(woke, 1) }); const w2 = last(e3, 'ack');
    check('D80 F2: a room woken from its snapshot still knows what each tab was told (the repeat is answered, not run)', w2.again === true && woke.graph.nodes[0].x === 133 && snap.outcomes.length === 2);
  }
  // F7: a connection removed by a reset carries no authority, even for a message already on its way; a hello waiting for its link check does not join after a reset
  { const { secrets, room } = await mk(); const e = await hi(room, secrets.links.edit, 'tabE', 'e1'), m = await hi(room, secrets.links.maker, 'tabM', 'm1');
    await say(room, m, { t: 'reset' }); const rev = room.rev; await say(room, e, { t: 'ops', opId: 'tabE:1', ops: setx(room, 55) }); await say(room, e, { t: 'presence', x: 1, y: 1 });
    check('D80 F7: after a reset a message on an old connection changes nothing', room.rev === rev && room.graph.nodes[0].x === 10 && room.count === 0);
    const slow = { authorize: (c, f) => new Promise((r) => setTimeout(() => r(authorize(c, f)), 30)), rotate };
    const r2 = createRoom({ graph: board(), auth: slow, now, facts: secrets.facts }), late = sock(); r2.open(late);
    const pending = say(r2, late, { t: 'hello', v: 1, credential: link(secrets.links.edit), name: 'Late', clientId: 'late', rev: 0 }), mk2 = sock(); r2.open(mk2);
    await say(r2, mk2, { t: 'hello', v: 1, credential: link(secrets.links.maker), name: 'M', clientId: 'mm', rev: 0 }); await say(r2, mk2, { t: 'reset' }); await pending;
    check('D80 F7: a hello whose link was being checked when the links were reset does not join', !last(late, 'welcome') && r2.count === 0); }
  // F6: sockets that never say hello are bounded, and a room whose last person was closed out starts its deletion clock
  { const { secrets, room } = await mk(); const many = []; for (let i = 0; i < 20; i++) { const c = sock(); room.open(c); many.push(c); }
    check('D80 F6: at most sixteen sockets can wait without saying hello', many.filter((c) => c.closed).length === 4);
    clock += 11000; room.sweep(); check('D80 F6: and the rest are closed when their time is up', many.every((c) => c.closed));
    const first = room.helloAt(); check('D80 F6: with nobody waiting there is no hello deadline', first === null);
    const c = sock(); room.open(c); check('D80 F6: a waiting socket gives the alarm its deadline', room.helloAt() === clock + ROOM_LIMITS.helloMs); }
  // F8: after the kill switch closed everybody the deletion clock runs
  { const { secrets, room } = await mk(); await hi(room, secrets.links.edit, 'tabE', 'e1'); check('D80 F8: with somebody in there is no deletion pending', room.alarmAt() === null);
    room.setEnabled(false); check('D80 F8: when the switch closes the last person the 24-hour clock starts', room.alarmAt() !== null && room.alarmAt() >= clock + ROOM_LIMITS.lifeMs - 5); }
}
// ---- cost of one change on a big board (the free plan allows a few milliseconds of CPU per message) ----
{
  const g = emptyGraph(); for (let i = 0; i < 380; i++) g.nodes.push(makeNode(i % 2 ? 'synth' : 'melody', i * 3, i));
  const secrets = await newRoomSecrets(), room = createRoom({ graph: g, auth: { authorize, rotate }, now, facts: secrets.facts });
  const c = await join(room, secrets.links.edit, 'Big'); const times = [];
  for (let i = 0; i < 20; i++) { clock += 1000; const ops = edit(room.graph, (b) => { b.nodes[5].x = 1000 + i; }); const t = performance.now(); await say(room, c, { t: 'ops', opId: 'big' + i, ops }); times.push(performance.now() - t); }
  times.sort((a, b) => a - b); const med = times[10];
  console.log(`     (one change on a 380-module board: median ${med.toFixed(2)} ms, worst ${times[19].toFixed(2)} ms in Node)`);
  check('one change on a 380-module board is answered, and fast enough to leave room under the free plan CPU limit', last(c, 'ack').rev === 20 && med < 10, med.toFixed(2));
}
if (failures) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log('\nrooms server logic: all ok');
