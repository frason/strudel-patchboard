// Rooms (G2), phase 2: the Cloudflare wiring around worker/roomlogic.js. This file is only glue (sockets, storage, the alarm); every rule lives in roomlogic.js and roomauth.js,
// which are tested in plain Node (npm run test:rooms). Deployed as its own Worker (worker/wrangler.toml); the site reaches it through a Pages Function and a service binding.
// Routes:  POST /api/room                    make a room from the maker's board -> { id, links: { edit, watch, maker } } (the links are shown once)
//          GET  /api/room/<id>  (WebSocket)  join
//          POST /api/short                   keep a board and get a short id (D135: the D1 database, binding DB)   GET /api/short/<id|name>  the board text
import { DurableObject } from 'cloudflare:workers';
import { createRoom, createBudget, createControls, DAY } from './roomlogic.js';
import { authorize, rotate, newRoomSecrets, adminOk, verifyTurnstile } from './roomauth.js';
import { LIMITS } from '../src/validate.js';
import { createLink, getLink, listLinks, removeLink, nameLink, SHORT } from './shortlogic.js';

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const ID = /^[0-9a-f]{32}$/;
const off = (env) => String(env.ROOMS_ENABLED ?? '1') === '0';
// a browser always sends Origin on a WebSocket; one from another site is refused (a page on another site must not open a socket with someone's link)
const sameSite = (request) => { const o = request.headers.get('origin'); if (!o) return true; try { const a = new URL(o), b = new URL(request.url); return a.protocol === b.protocol && a.host === b.host; } catch { return false; } };   // the whole origin: scheme, host and port
// the body of a request, never more than `max` bytes: counted as it arrives, so a missing or false Content-Length does not matter; null when it is over
async function readBounded(request, max) {
  const reader = request.body && request.body.getReader(); if (!reader) return '';
  const parts = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    n += value.byteLength; if (n > max) { try { await reader.cancel(); } catch { /* gone */ } return null; }
    parts.push(value);
  }
  const all = new Uint8Array(n); let at = 0; for (const p of parts) { all.set(p, at); at += p.byteLength; }
  return new TextDecoder().decode(all);
}

// the person's address, as far as the platform tells us (IPv6 by its /64: a person gets a whole range); the Registry only ever stores a salted hash of it
function addressOf(request) {
  let a = (request.headers.get('cf-connecting-ip') || '').trim().toLowerCase().slice(0, 64).replace(/%.*$/, '');   // a zone id (fe80::1%en0) is not part of the address
  const dotted = (t) => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(t) && t.split('.').every((n) => Number(n) <= 255) ? t.split('.').map(Number).join('.') : null;
  if (!a.includes(':')) return dotted(a) || 'unknown';
  const tailQuad = /(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(a);   // an IPv4 address written inside an IPv6 one: ::ffff:1.2.3.4
  if (tailQuad) { const q = dotted(tailQuad[1]); if (!q) return 'unknown'; const n = q.split('.').map(Number); a = a.slice(0, a.length - tailQuad[1].length) + ((n[0] << 8) | n[1]).toString(16) + ':' + ((n[2] << 8) | n[3]).toString(16); }
  if (!/^[0-9a-f:]+$/.test(a) || (a.match(/::/g) || []).length > 1 || /:::/.test(a)) return 'unknown';
  const [head, tail = ''] = a.split('::'), h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  if ([...h, ...t].some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return 'unknown';
  if (a.includes('::') && h.length + t.length > 7) return 'unknown';   // "::" stands for at least one group of zeros
  const groups = (a.includes('::') ? [...h, ...Array(8 - h.length - t.length).fill('0'), ...t] : h).map((g) => parseInt(g, 16));
  if (groups.length !== 8) return 'unknown';
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join('.');   // an IPv4 address in any spelling is the same person
  return groups.slice(0, 4).map((g) => g.toString(16).padStart(4, '0')).join(':');
}
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

// the admin page's calls: /api/admin/<state|pause|killall|room>. A password (the ADMIN_TOKEN secret) in the x-admin-token header; wrong guesses lock the page for 15 minutes.
// It can switch things off and count them; it never gets a room's keys or board, and cannot join a room.
async function admin(request, env, action) {
  if (!env.ADMIN_TOKEN) return json({ error: 'not found' }, 404);   // no password set: there is no admin
  if (!sameSite(request)) return json({ error: 'not allowed from that page' }, 403);
  const reg = env.REGISTRY.get(env.REGISTRY.idFromName('day')), addr = addressOf(request);
  const post = (path, body) => reg.fetch('https://registry/admin/' + path, { method: 'POST', body: JSON.stringify(body) });
  const gate = await (await post('gate', { addr })).json();
  if (gate.here) return json({ error: 'too many wrong attempts: try again in 15 minutes' }, 429);   // this address has guessed wrong five times: it is not even checked
  if (!(await adminOk(request.headers.get('x-admin-token') || '', env.ADMIN_TOKEN))) {
    if (gate.all) return json({ error: 'too many wrong attempts: try again in 15 minutes' }, 429);   // a flood of wrong guesses holds the global lock, but a right token from another address still gets in (D90)
    await post('fail', { addr }); return json({ error: 'that is not the right token' }, 401);
  }
  if (action === 'links' && request.method === 'GET') {   // the short links (D135): the list with counts, never the boards themselves
    if (!env.DB) return json({ error: 'short links are not set up: no database is bound' }, 503);
    const u = new URL(request.url); return json(await listLinks(env.DB, { limit: u.searchParams.get('limit'), offset: u.searchParams.get('offset') }));
  }
  if (action === 'state' && request.method === 'GET') return new Response(await (await reg.fetch('https://registry/admin/state')).text(), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  if (request.method !== 'POST' || !['pause', 'killall', 'room', 'linkdel', 'linkname'].includes(action)) return json({ error: 'not found' }, 404);
  const text = await readBounded(request, 2000); if (text === null) return json({ error: 'that request is too large' }, 413);
  let body; try { body = JSON.parse(text || '{}'); } catch { return json({ error: 'bad request' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'bad request' }, 400);
  if (action === 'linkdel' || action === 'linkname') {
    if (!env.DB) return json({ error: 'short links are not set up: no database is bound' }, 503);
    const r = action === 'linkdel' ? await removeLink(env.DB, body.id) : await nameLink(env.DB, body.id, body.alias);
    return json(r.error ? { error: r.error } : r, r.status || 200);
  }
  if ((action === 'pause' || action === 'killall') && typeof body.on !== 'boolean') return json({ error: 'say on: true or on: false' }, 400);   // a missing or damaged request never flips a switch (D90)
  const r = await post(action, body); return json(await r.json().catch(() => ({})), r.status);
}

// short links (D135). Making one is open to anyone (no login): the same-site check, the Turnstile proof when a secret is set, and per-address and daily limits in D1 (worker/shortlogic.js).
async function shortLinks(request, env, ctx, parts) {
  if (!env.DB) return json({ error: 'short links are not set up on this site yet' }, 503);
  if (String(env.SHORT_ENABLED ?? '1') === '0') return json({ error: 'short links are switched off for now' }, 503);
  if (parts.length === 3) {   // /api/short/<id or name>
    if (request.method !== 'GET') return json({ error: 'use GET' }, 405);
    const r = await getLink(env.DB, parts[2]);
    if (r.error) return json({ error: r.error }, r.status);
    ctx?.waitUntil?.(r.after.catch(() => {}));
    return new Response(JSON.stringify({ data: r.data }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' } });
  }
  if (request.method !== 'POST') return json({ error: 'use POST' }, 405);
  if (!sameSite(request)) return json({ error: 'not allowed from that page' }, 403);
  if (env.TURNSTILE_SECRET) { const v = await verifyTurnstile(env.TURNSTILE_SECRET, request.headers.get('x-turnstile')); if (!v.ok) return json({ error: v.why }, v.status); }
  const max = SHORT.maxChars + 200;
  if (Number(request.headers.get('content-length') || 0) > max) return json({ error: 'that board is too big for a link' }, 413);
  const text = await readBounded(request, max); if (text === null) return json({ error: 'that board is too big for a link' }, 413);
  let body; try { body = JSON.parse(text); } catch { return json({ error: 'bad request' }, 400); }
  if (!body || typeof body !== 'object' || typeof body.data !== 'string') return json({ error: 'the board is missing' }, 400);
  const r = await createLink(env.DB, { data: body.data, addr: addressOf(request) });
  return r.error ? json({ error: r.error }, r.status) : json({ id: r.id }, r.fresh ? 201 : 200);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), parts = url.pathname.split('/').filter(Boolean);   // ['api', 'room', id?]
    if (parts[0] === 'api' && parts[1] === 'admin' && parts.length === 3) return admin(request, env, parts[2]);
    if (parts[0] === 'api' && parts[1] === 'short' && parts.length <= 3) return shortLinks(request, env, ctx, parts);   // the operator's page: works even when the environment switch is off
    if (parts[0] !== 'api' || parts[1] !== 'room' || parts.length > 3) return json({ error: 'not found' }, 404);
    if (off(env)) return json({ error: 'rooms are switched off for now' }, 503);
    if (!sameSite(request)) return json({ error: 'not allowed from that page' }, 403);
    if (parts.length === 2) {
      if (request.method !== 'POST') return json({ error: 'use POST' }, 405);
      const reg = env.REGISTRY.get(env.REGISTRY.idFromName('day'));
      // admission first, before a byte of the body is read: one atomic step in the Registry (the day's allowance and this address's own); every attempt counts, an oversize or broken one too
      const res = await (await reg.fetch('https://registry/reserve', { method: 'POST', body: JSON.stringify({ addr: addressOf(request) }) })).json();
      if (!res.ok) return json({ error: res.why || 'try again later' }, res.status || 429);
      if (env.TURNSTILE_SECRET) { const v = await verifyTurnstile(env.TURNSTILE_SECRET, request.headers.get('x-turnstile')); if (!v.ok) return json({ error: v.why }, v.status); }   // after the address is counted, before a byte of the body is read; with no secret set there is no check (D89)
      const max = LIMITS.bytes + 4096;
      if (Number(request.headers.get('content-length') || 0) > max) return json({ error: 'that board is too large to share' }, 413);   // an early answer; the count below is the real bound
      const text = await readBounded(request, max);
      if (text === null) return json({ error: 'that board is too large to share' }, 413);
      let body; try { body = JSON.parse(text); } catch { return json({ error: 'bad request' }, 400); }
      if (!body || typeof body.graph !== 'object') return json({ error: 'the board is missing' }, 400);
      const secrets = await newRoomSecrets();
      const stub = env.ROOM.get(env.ROOM.idFromName(secrets.id));
      const r = await stub.fetch('https://room/init', { method: 'POST', body: JSON.stringify({ graph: body.graph, facts: secrets.facts, id: secrets.id }) });
      if (!r.ok) return json({ error: (await r.json().catch(() => ({}))).error || 'the room could not be made' }, 400);
      return json({ id: secrets.id, links: secrets.links }, 201);
    }
    const id = parts[2];
    if (!ID.test(id)) return json({ error: 'not found' }, 404);
    if (request.headers.get('upgrade') !== 'websocket') return json({ error: 'a WebSocket is needed' }, 426);
    const gate = await (await env.REGISTRY.get(env.REGISTRY.idFromName('day')).fetch('https://registry/enter?id=' + id)).json().catch(() => ({}));   // the operator may have closed this room, or every room
    if (gate.why) return json({ error: gate.why }, 503);
    return env.ROOM.get(env.ROOM.idFromName(id)).fetch(new Request('https://room/ws', request));
  },
};

// ---- one room ----
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.conns = new WeakMap(); this.msgs = 0; this.reported = Date.now();
    this.adminOff = false;   // the operator closed this room (in memory only: the Registry is what keeps new joins out)
    this.ready = ctx.blockConcurrencyWhile(async () => { this.meta = await ctx.storage.get('meta') || null; const snap = await ctx.storage.get('snap'); if (snap) this.boot(snap); });
  }
  boot(snap) {
    this.room = createRoom({ snapshot: snap, auth: { authorize, rotate }, facts: snap.facts, onMeta: (c) => { try { c.ws.serializeAttachment(c.meta); } catch { /* it will say hello again */ } } });
    for (const ws of this.ctx.getWebSockets()) this.room.open(this.wrap(ws));   // a room woken from sleep: its people are still connected
    this.apply();
  }
  apply() { this.room.setEnabled(!off(this.env) && !this.adminOff); }   // the environment switch and the operator's, together
  wrap(ws) {
    let c = this.conns.get(ws);
    if (!c) { c = { ws, meta: (() => { try { return ws.deserializeAttachment() || undefined; } catch { return undefined; } })(), send: (t) => ws.send(t), close: (why) => { try { ws.close(1000, String(why).slice(0, 120)); } catch { /* already closed */ } } }; this.conns.set(ws, c); }
    return c;
  }
  async fetch(request) {
    await this.ready;
    const path = new URL(request.url).pathname;
    if (path === '/init') {
      if (this.room) return json({ error: 'exists' }, 409);
      let body; try { body = await request.json(); this.room = createRoom({ graph: body.graph, auth: { authorize, rotate }, facts: body.facts, onMeta: (c) => { try { c.ws.serializeAttachment(c.meta); } catch { /* ignore */ } } }); }
      catch (e) { this.room = null; return json({ error: 'the board is not valid: ' + String((e && e.message) || e).slice(0, 120) }, 400); }
      if (typeof body.id === 'string' && /^[0-9a-f]{32}$/.test(body.id)) { this.meta = { id: body.id, created: Date.now() }; await this.ctx.storage.put('meta', this.meta); }
      await this.save(); await this.after(); await this.report(true); return json({ ok: true });   // the 24-hour deletion is scheduled even if nobody ever joins
    }
    if (path === '/admin') {   // from the Registry only: the operator closes, reopens or deletes this room
      if (!this.room) return json({ ok: true, none: true });
      const { mode } = await request.json().catch(() => ({}));
      await this.obey(mode === 'delete' ? 'delete' : mode === 'close' ? 'close' : null);
      return json({ ok: true });
    }
    if (path === '/ws') {
      if (!this.room) return json({ error: 'not found' }, 404);
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      this.room.open(this.wrap(pair[1])); this.msgs += 20;   // a connection is a request (messages count 20 to 1)
      await this.after();   // a socket that never says hello is closed by the next alarm
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return json({ error: 'not found' }, 404);
  }
  async webSocketMessage(ws, msg) {
    await this.ready; if (!this.room) return;
    this.msgs++; this.apply();
    await this.room.message(this.wrap(ws), typeof msg === 'string' ? msg : '\u0000binary');
    await this.after();
  }
  async webSocketClose(ws) {
    await this.ready; if (!this.room) return;
    this.room.closed(this.wrap(ws)); try { ws.close(); } catch { /* closed */ }
    await this.after();
  }
  async webSocketError(ws) { await this.webSocketClose(ws); }
  async alarm() {
    await this.ready; if (!this.room) return;
    this.apply(); this.room.sweep();
    if (this.room.expired()) { for (const ws of this.ctx.getWebSockets()) this.bye(ws, 'the room has ended'); await this.report(true, true); await this.ctx.storage.deleteAll(); this.room = null; return; }
    await this.after();
    await this.report(this.room.count > 0);   // the day's counters and the operator's word: after the save and the next alarm are set, so a slow Registry cannot hold either up
  }
  // end a connection the way the room's own rule does: the page is told why first, so it shows "closed" and not "reconnecting"
  bye(ws, why) { try { ws.send(JSON.stringify({ t: 'closed', why })); } catch { /* gone */ } try { ws.close(1000, why); } catch { /* closed */ } }
  async save() { await this.ctx.storage.put('snap', this.room.snapshot()); this.room.saved(); }   // the report comes after the next alarm is set (after), never before
  // the day's counters live in one object (each room cannot see the others); told in batches, with the saves
  // told in batches, with the saves and at the minute alarm. `force`: report even when there is nothing to count (a room made, people in, a room ending). The answer carries the operator's word for this room.
  async report(force = false, gone = false) {
    const now = Date.now(), seconds = (this.owed || 0) + (this.room && this.room.count ? (now - this.reported) / 1000 : 0), messages = this.msgs; this.msgs = 0; this.owed = 0; this.reported = now;
    if (!force && !messages && !seconds) return;
    // the board's size is measured only when the board has changed (it was measured on every report: a minute alarm in a busy room cost about 10 ms)
    let g = 0; if (this.room && !gone) { const rev = this.room.rev; if (!this.size || this.size.rev !== rev) this.size = { rev, bytes: JSON.stringify(this.room.graph).length }; g = this.size.bytes; }
    try {
      const r = await this.env.REGISTRY.get(this.env.REGISTRY.idFromName('day')).fetch('https://registry/usage', { method: 'POST', body: JSON.stringify({ messages, seconds, id: this.meta?.id, created: this.meta?.created, people: this.room ? this.room.count : 0, rev: this.room ? this.room.rev : 0, bytes: g, gone }) });
      if (!r.ok) throw new Error('not told');
      const said = await r.json().catch(() => ({})); if (!gone) await this.obey(said.rule || null);
    } catch { this.msgs += messages; this.owed = (this.owed || 0) + seconds; }   // failed answers count as failures too (second pass F4); if the answer was lost after the Registry counted it, the same usage can be counted twice: a guide, not a gate   // the count is a guide, not a gate; what was not told is told next time
  }
  // the operator's word: 'close' sends everyone out, 'delete' ends the room, nothing lets it be (and reopens one the operator had closed)
  async obey(rule) {
    if (!this.room) return;
    if (rule === 'delete') { for (const ws of this.ctx.getWebSockets()) this.bye(ws, 'this room was closed'); await this.report(true, true); await this.ctx.storage.deleteAll(); this.room = null; return; }
    const off_ = rule === 'close';
    if (off_ !== this.adminOff) { this.adminOff = off_; this.apply(); await this.after(); }
  }
  async after() {
    if (this.room.isDeleted) { await this.report(true, true); await this.ctx.storage.deleteAll(); this.room = null; return; }
    const saved = this.room.due(); if (saved) await this.save();
    // one alarm for the earliest of: the batched save, the hello deadline, the 24-hour deletion, and (while people are in) a once-a-minute look at the kill switch
    const t = Date.now(), at = [this.room.saveAt(), this.room.alarmAt(), this.room.helloAt()].filter((x) => x !== null);
    if (this.room.count) at.push(t + 60000);
    const want = at.length ? Math.min(...at) : null, cur = await this.ctx.storage.getAlarm();
    if (want !== null && (cur === null || cur > want)) await this.ctx.storage.setAlarm(Math.max(want, t + 50));   // an alarm that is early is harmless: it looks and sets the next
    else if (want === null && cur !== null) await this.ctx.storage.deleteAlarm();
    if (saved) await this.report();   // told with the save, but only once the snapshot is stored and the next alarm is set, so a slow Registry holds neither up (0022 second pass F3)
  }
}

// ---- the day's allowance and the operator's controls (one object, named "day") ----
export class Registry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ready = ctx.blockConcurrencyWhile(async () => {
      this.budget = createBudget(await ctx.storage.get('budget') || {}); this.ctl = createControls(await ctx.storage.get('controls') || {});
      this.salt = await ctx.storage.get('salt'); if (!this.salt) { this.salt = hex(crypto.getRandomValues(new Uint8Array(16))); await ctx.storage.put('salt', this.salt); }
    });
  }
  async who(addr, day) { return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(this.salt + '|' + day + '|' + String(addr || 'unknown')))).slice(0, 16); }
  saveControls() { return this.ctx.storage.put('controls', this.ctl.state()); }
  // tell rooms what the operator decided right now (a room that is not reached hears it at its next minute alarm); at most 200 at a time
  async push(ids, mode) {
    await Promise.allSettled(ids.slice(0, 200).map((id) => this.env.ROOM.get(this.env.ROOM.idFromName(id)).fetch('https://room/admin', { method: 'POST', body: JSON.stringify({ mode }) })));
  }
  async fetch(request) {
    await this.ready; const url = new URL(request.url), path = url.pathname, day = this.budget.state().day;
    const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};
    if (path === '/reserve') {
      const paused = this.ctl.creating(); if (paused) return json({ ok: false, why: paused, status: 503 });
      const r = this.budget.reserve(await this.who(body.addr, day));
      await this.ctx.storage.put('budget', this.budget.state());
      return json(r);
    }
    if (path === '/enter') return json({ why: this.ctl.entering(url.searchParams.get('id')) });
    if (path === '/usage') {
      this.budget.message(Math.max(0, Number(body.messages) || 0)); this.budget.active(Math.max(0, Number(body.seconds) || 0));
      if (body.id) { this.ctl.note(String(body.id), body); await this.saveControls(); }
      await this.ctx.storage.put('budget', this.budget.state());
      return json({ ok: true, used: this.budget.used(), rule: body.id ? this.ctl.ruleFor(String(body.id)) : null });
    }
    // ---- the admin page (the Worker has already checked the password) ----
    if (path === '/admin/gate') return json({ here: this.ctl.lockedHere(await this.who(body.addr, day)), all: this.ctl.lockedAll() });
    if (path === '/admin/fail') { this.ctl.fail(await this.who(body.addr, day)); await this.saveControls(); return json({ ok: true }); }
    if (path === '/admin/state') {
      const b = this.budget.state(), ro = this.ctl.rooms();
      return json({ day: b.day, used: this.budget.used(), refuseAt: DAY.refuseAt, requests: b.requests, messages: b.messages, seconds: b.seconds, addresses: Object.keys(b.addrs).length, overflow: b.overflow,
        paused: this.ctl.state().paused, killAll: this.ctl.state().killAll, killed: this.ctl.killedIds(), rooms: ro, people: ro.reduce((n, r) => n + r.people, 0), now: Date.now() });
    }
    if (path === '/admin/pause') { this.ctl.set({ paused: !!body.on }); await this.saveControls(); return json({ ok: true, paused: !!body.on }); }
    if (path === '/admin/killall') {
      const on = !!body.on; this.ctl.set({ killAll: on }); await this.saveControls();
      await this.push(this.ctl.ids(), on ? 'close' : 'open'); return json({ ok: true, killAll: on });
    }
    if (path === '/admin/room') {
      const id = String(body.id || ''), mode = ['close', 'delete', 'open'].includes(body.action) ? body.action : '';
      if (!mode || !this.ctl.kill(id, mode)) return json({ error: 'that is not a room or an action' }, 400);
      await this.saveControls(); await this.push([id], mode);
      return json({ ok: true, id, action: mode });
    }
    return json({ error: 'not found' }, 404);
  }
}
