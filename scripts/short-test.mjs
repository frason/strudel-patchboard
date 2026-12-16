// Short links (D135): the server's rules run in Node against real SQLite (node:sqlite) loaded from worker/schema.sql. No Cloudflare, no network. Run: npm run test:short
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createLink, getLink, listLinks, removeLink, nameLink, checkData, idFromHash, sha256hex, SHORT } from '../worker/shortlogic.js';
import { makeShareFragment, SHARE_PREFIX } from '../src/share.js';
import { emptyGraph, makeNode } from '../src/graph.js';
import { shortIdOf, shortUrl, makeShort, loadShort } from '../src/shortlink.js';

let failures = 0;
const check = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond || !extra ? '' : '  [' + extra + ']')); if (!cond) failures++; };

// D1 shape over node:sqlite: prepare(sql).bind(...).run() -> { meta: { changes } }, first() -> row or null, all() -> { results }
function d1() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8'));
  raw.exec(readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8'));   // safe to run twice
  const stmt = (sql) => (...a) => ({ run: async () => ({ meta: { changes: Number(raw.prepare(sql).run(...a).changes) } }), first: async () => raw.prepare(sql).get(...a) ?? null, all: async () => ({ results: raw.prepare(sql).all(...a) }) });
  return { raw, prepare: (sql) => ({ bind: stmt(sql), ...stmt(sql)() }) };
}
const frag = async (tweak = 0) => { const g = emptyGraph(), a = makeNode('melody', 10, 10), s = makeNode('synth', 200, 10), o = makeNode('output', 400, 10); a.params.octave = 3 + (tweak % 3); a.params.steps = 4 + tweak; g.nodes.push(a, s, o); const r = await makeShareFragment(g); return r.fragment.slice(SHARE_PREFIX.length); };
const deflate = async (obj) => { const bytes = new Uint8Array(await new Response(new Blob([new TextEncoder().encode(typeof obj === 'string' ? obj : JSON.stringify(obj))]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };

// ---- what is accepted ----
const good = await frag(0);
check('a real share link body is accepted', (await checkData(good)).ok === true);
const bad = [['not text', 5], ['empty', ''], ['bad characters', 'abc def!'], ['not base64 of a deflate', 'AAAAAAAA'], ['a deflate that is not JSON', await deflate('hello')],
  ['JSON without the board envelope', await deflate({ v: 1, kind: 'something-else', graph: {} })], ['a board with no graph', await deflate({ v: 1, kind: 'patchboard-board' })],
  ['a graph that is not a board', await deflate({ v: 1, kind: 'patchboard-board', graph: { nodes: 'x' } })], ['an old version', await deflate({ v: 0, kind: 'patchboard-board', graph: {} })]];
for (const [name, v] of bad) { const r = await checkData(v); check('refused: ' + name, !!r.error && r.status >= 400, JSON.stringify(r)); }
check('refused: longer than a long link may be', (await checkData('A'.repeat(SHORT.maxChars + 1))).status === 413);
const bomb = await deflate('{"v":1,"kind":"patchboard-board","graph":{"pad":"' + 'a'.repeat(3_000_000) + '"}}');
const rb = await checkData(bomb); check('refused: a small link that unpacks past the size limit is stopped while unpacking', rb.status === 413 && bomb.length < SHORT.maxChars, JSON.stringify(rb));

// ---- making and opening ----
{
  const db = d1(), t0 = 1_700_000_000_000;
  const a = await createLink(db, { data: good, addr: '1.2.3.4', now: t0, sweep: false });
  check('a link is made: 8 letters and digits', /^[0-9A-Za-z]{8}$/.test(a.id) && a.fresh === true, JSON.stringify(a));
  const b = await createLink(db, { data: good, addr: '5.6.7.8', now: t0 + 5, sweep: false });
  check('the same board again gives the same link, from anyone, stored once', b.id === a.id && b.fresh === false && db.raw.prepare('SELECT COUNT(*) c FROM links').get().c === 1);
  const c = await createLink(db, { data: await frag(1), addr: '1.2.3.4', now: t0 + 10, sweep: false });
  check('a different board gets a different link', c.id && c.id !== a.id);
  const o = await getLink(db, a.id, t0 + 100); await o.after;
  check('opening a link gives back exactly the stored board text', o.data === good && o.id === a.id);
  await (await getLink(db, a.id, t0 + 200)).after;
  const row = db.raw.prepare('SELECT opened, last_opened FROM links WHERE id = ?').get(a.id);
  check('opens are counted', row.opened === 2 && row.last_opened === t0 + 200, JSON.stringify(row));
  const miss = await getLink(db, 'zzzzzzzz'); check('an unknown link is not found', miss.status === 404);
  check('a link id with odd characters is not found (nothing reaches the query)', (await getLink(db, "x'; DROP TABLE links;--")).status === 404 && db.raw.prepare('SELECT COUNT(*) c FROM links').get().c === 2);
  check('only a hash of the address is kept, never the address', !JSON.stringify(db.raw.prepare('SELECT * FROM rate').all()).includes('1.2.3.4') && !JSON.stringify(db.raw.prepare('SELECT * FROM meta').all()).includes('1.2.3.4'));
  const list = await listLinks(db); check('the admin list shows both links, newest first, with the counts', list.total === 2 && list.links[0].id === c.id && list.opens === 2 && list.bytes > 0);
}

// ---- limits ----
{
  const db = d1(), t0 = 1_700_000_000_000;
  let last; for (let i = 0; i < SHORT.perHour; i++) last = await createLink(db, { data: good, addr: '9.9.9.9', now: t0 + i, sweep: false });
  check(`${SHORT.perHour} attempts in an hour are allowed (a repeated board counts too)`, !!last.id);
  const over = await createLink(db, { data: good, addr: '9.9.9.9', now: t0 + 50, sweep: false });
  check('the next one in the hour is refused with 429', over.status === 429 && /last hour/.test(over.error), JSON.stringify(over));
  check('another address is not affected', !!(await createLink(db, { data: good, addr: '9.9.9.8', now: t0 + 60, sweep: false })).id);
  check('an hour later the same address may make links again', !!(await createLink(db, { data: good, addr: '9.9.9.9', now: t0 + 3_700_000, sweep: false })).id);
  const day = Math.floor(t0 / 86_400_000), d0 = day * 86_400_000;
  let r; for (let h = 0; h < 5 && !(r && r.status === 429 && /day/.test(r.error)); h++) for (let i = 0; i < SHORT.perHour && !(r && r.status === 429 && /day/.test(r.error)); i++) r = await createLink(db, { data: good, addr: '7.7.7.7', now: d0 + h * 3_700_000 + i, sweep: false });
  check('one person is held to a day\'s allowance too (429, "tomorrow")', r && r.status === 429 && /tomorrow/.test(r.error), JSON.stringify(r));
  const was = SHORT.perDayAll; SHORT.perDayAll = 2;
  const dd = d1(), now = day * 86_400_000 + 5000; await createLink(dd, { data: await frag(0), addr: 'a', now, sweep: false }); await createLink(dd, { data: await frag(1), addr: 'b', now, sweep: false });
  const full = await createLink(dd, { data: await frag(2), addr: 'c', now, sweep: false });
  SHORT.perDayAll = was; check('the day\'s total for everybody is capped (503), but an existing board still resolves to its link', full.status === 503 && !!(await createLink(dd, { data: await frag(0), addr: 'd', now, sweep: false })).id);
  const was2 = SHORT.maxRows; SHORT.maxRows = 1; const mm = d1(); await createLink(mm, { data: good, addr: 'a', now: t0, sweep: false });
  const fullRows = await createLink(mm, { data: await frag(1), addr: 'b', now: t0 + 1, sweep: false }); SHORT.maxRows = was2;
  check('the table has a size cap', fullRows.status === 503);
  const sw = d1(); await createLink(sw, { data: good, addr: 'a', now: t0, sweep: false });
  await createLink(sw, { data: good, addr: 'a', now: t0 + 10 * 86_400_000, sweep: true });
  check('old rate rows are swept', sw.raw.prepare("SELECT COUNT(*) c FROM rate WHERE (kind = 'h' AND win = ?) OR (kind = 'd' AND win = ?)").get(Math.floor(t0 / 3_600_000), Math.floor(t0 / 86_400_000)).c === 0);
}

// ---- two boards on one id: the longer id ----
{
  const db = d1(), hash = await sha256hex(good), id8 = idFromHash(hash, 8);
  db.raw.prepare('INSERT INTO links (id, hash, data, bytes, created) VALUES (?, ?, ?, 1, 1)').run(id8, 'f'.repeat(64), 'x');
  const r = await createLink(db, { data: good, addr: 'a', now: 5, sweep: false });
  check('if another board already holds the id, this one gets a longer one', r.id.length === 10 && r.id.startsWith(id8.slice(0, 8)) && (await getLink(db, r.id)).data === good, JSON.stringify(r));
}

// ---- the admin ----
{
  const db = d1(), t0 = 1_700_000_000_000, a = await createLink(db, { data: good, addr: 'a', now: t0, sweep: false }), c = await createLink(db, { data: await frag(1), addr: 'a', now: t0 + 1, sweep: false });
  check('a name can be given and opens the link (case does not matter)', (await nameLink(db, a.id, 'Trance-Demo')).alias === 'trance-demo' && (await getLink(db, 'TRANCE-demo')).id === a.id);
  check('a name already used is refused (409)', (await nameLink(db, c.id, 'trance-demo')).status === 409);
  db.raw.prepare('INSERT INTO links (id, hash, data, bytes, created) VALUES (?, ?, ?, 1, 1)').run('abcd1234', 'e'.repeat(64), 'x');
  check('a name that is another link\'s id is refused', (await nameLink(db, c.id, 'abcd1234')).status === 409);
  check('bad names are refused: spaces, symbols, one letter, a leading hyphen, too long', (await Promise.all(['a b', 'a/b', 'a', '-ab', 'x'.repeat(33)].map((n) => nameLink(db, c.id, n)))).every((r) => r.status === 400));
  check('a name is cleared with an empty one', (await nameLink(db, a.id, '')).alias === null && (await getLink(db, 'trance-demo')).status === 404);
  check('an id with odd characters never reaches the query', (await removeLink(db, "x'; --")).status === 400 && (await nameLink(db, '1 OR 1=1', 'abc')).status === 400);
  await nameLink(db, a.id, 'keepme');
  check('removing a link empties it and frees its name', (await removeLink(db, a.id)).ok === true && (await getLink(db, a.id)).status === 410 && (await getLink(db, 'keepme')).status === 404 && db.raw.prepare('SELECT data, bytes FROM links WHERE id = ?').get(a.id).data === '');
  check('the same board cannot be put back by making the link again', (await createLink(db, { data: good, addr: 'z', now: t0 + 9, sweep: false })).status === 410);
  const l = await listLinks(db); check('the list counts only links that are still there', l.total === 2 && l.links.length === 3 && l.links.some((x) => x.gone === 1));
  check('removing a link that is not there says so', (await removeLink(db, 'AAAAAAAA')).status === 404);
}

// ---- the page's side ----
check('a short address is read from the path', shortIdOf('/s/aB3dE9xZ') === 'aB3dE9xZ' && shortIdOf('/s/aB3dE9xZ/') === 'aB3dE9xZ' && shortIdOf('/s/trance-demo') === 'trance-demo');
check('other paths are not short links', [null, '/', '/s/', '/s', '/s/a', '/s/a/b', '/about', '/s/a b', '/x/s/abc'].every((p) => shortIdOf(p) === null));
{
  const sent = []; const fake = (status, body) => async (url, init) => { sent.push({ url, init }); return { ok: status < 300, status, json: async () => body }; };
  const ok = await makeShort(SHARE_PREFIX + good, { origin: 'https://x.test', fetchFn: fake(201, { id: 'aB3dE9xZ' }), token: 'tok' });
  check('making a short link posts only the board text, with the Turnstile proof when there is one, and returns the address', ok.url === 'https://x.test/s/aB3dE9xZ' && JSON.parse(sent[0].init.body).data === good && Object.keys(JSON.parse(sent[0].init.body)).join() === 'data' && sent[0].init.headers['x-turnstile'] === 'tok');
  check('a refusal from the server is shown in plain words', (await makeShort(SHARE_PREFIX + good, { origin: 'x', fetchFn: fake(429, { error: 'you have made several links' }) })).error === 'You have made several links.');
  check('a lost connection is said, not thrown', /Could not reach/.test((await makeShort(SHARE_PREFIX + good, { origin: 'x', fetchFn: async () => { throw new Error('offline'); } })).error));
  check('opening: the board text comes back as a share fragment, ready for the usual checks', (await loadShort('aB3dE9xZ', { fetchFn: fake(200, { data: good }) })).fragment === SHARE_PREFIX + good);
  check('opening: a missing or removed link gives the server\'s words', (await loadShort('nope', { fetchFn: fake(410, { error: 'that short link has been removed' }) })).error === 'That short link has been removed.');
}
check('a short link is made from the address of the site', shortUrl('https://strudel-patchboard.pages.dev', 'aB3dE9xZ') === 'https://strudel-patchboard.pages.dev/s/aB3dE9xZ');

process.exit(failures ? 1 : 0);
