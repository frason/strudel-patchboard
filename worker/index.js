// Rooms (G2), phase 2: the Cloudflare wiring around worker/roomlogic.js. This file is only glue (sockets, storage, the alarm); every rule lives in roomlogic.js and roomauth.js,
// which are tested in plain Node (npm run test:rooms). Deployed as its own Worker (worker/wrangler.toml); the site reaches it through a Pages Function and a service binding.
// Routes:  POST /api/room                    make a room from the maker's board -> { id, links: { edit, watch, maker } } (the links are shown once)
//          GET  /api/room/<id>  (WebSocket)  join
import { DurableObject } from 'cloudflare:workers';
import { createRoom, createBudget } from './roomlogic.js';
import { authorize, rotate, newRoomSecrets } from './roomauth.js';
import { LIMITS } from '../src/validate.js';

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
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(a); if (mapped) a = mapped[1];   // an IPv4 address written the IPv6 way is the same person
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(a) && a.split('.').every((n) => Number(n) <= 255)) return a;
  if (!/^[0-9a-f:]+$/.test(a) || !a.includes(':') || (a.match(/::/g) || []).length > 1) return 'unknown';
  const [head, tail = ''] = a.split('::'), h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  if ([...h, ...t].some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return 'unknown';
  const groups = a.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  if (groups.length !== 8) return 'unknown';
  return groups.slice(0, 4).map((g) => g.padStart(4, '0')).join(':');
}
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export default {
  async fetch(request, env) {
    const url = new URL(request.url), parts = url.pathname.split('/').filter(Boolean);   // ['api', 'room', id?]
    if (parts[0] !== 'api' || parts[1] !== 'room' || parts.length > 3) return json({ error: 'not found' }, 404);
    if (off(env)) return json({ error: 'rooms are switched off for now' }, 503);
    if (!sameSite(request)) return json({ error: 'not allowed from that page' }, 403);
    if (parts.length === 2) {
      if (request.method !== 'POST') return json({ error: 'use POST' }, 405);
      const reg = env.REGISTRY.get(env.REGISTRY.idFromName('day'));
      // admission first, before a byte of the body is read: one atomic step in the Registry (the day's allowance and this address's own); every attempt counts, an oversize or broken one too
      const res = await (await reg.fetch('https://registry/reserve', { method: 'POST', body: JSON.stringify({ addr: addressOf(request) }) })).json();
      if (!res.ok) return json({ error: res.why || 'try again later' }, 429);
      const max = LIMITS.bytes + 4096;
      if (Number(request.headers.get('content-length') || 0) > max) return json({ error: 'that board is too large to share' }, 413);   // an early answer; the count below is the real bound
      const text = await readBounded(request, max);
      if (text === null) return json({ error: 'that board is too large to share' }, 413);
      let body; try { body = JSON.parse(text); } catch { return json({ error: 'bad request' }, 400); }
      if (!body || typeof body.graph !== 'object') return json({ error: 'the board is missing' }, 400);
      const secrets = await newRoomSecrets();
      const stub = env.ROOM.get(env.ROOM.idFromName(secrets.id));
      const r = await stub.fetch('https://room/init', { method: 'POST', body: JSON.stringify({ graph: body.graph, facts: secrets.facts }) });
      if (!r.ok) return json({ error: (await r.json().catch(() => ({}))).error || 'the room could not be made' }, 400);
      return json({ id: secrets.id, links: secrets.links }, 201);
    }
    const id = parts[2];
    if (!ID.test(id)) return json({ error: 'not found' }, 404);
    if (request.headers.get('upgrade') !== 'websocket') return json({ error: 'a WebSocket is needed' }, 426);
    return env.ROOM.get(env.ROOM.idFromName(id)).fetch(new Request('https://room/ws', request));
  },
};

// ---- one room ----
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.conns = new WeakMap(); this.msgs = 0; this.reported = Date.now();
    this.ready = ctx.blockConcurrencyWhile(async () => { const snap = await ctx.storage.get('snap'); if (snap) this.boot(snap); });
  }
  boot(snap) {
    this.room = createRoom({ snapshot: snap, auth: { authorize, rotate }, facts: snap.facts, onMeta: (c) => { try { c.ws.serializeAttachment(c.meta); } catch { /* it will say hello again */ } } });
    for (const ws of this.ctx.getWebSockets()) this.room.open(this.wrap(ws));   // a room woken from sleep: its people are still connected
    this.room.setEnabled(!off(this.env));
  }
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
      await this.save(); await this.after(); return json({ ok: true });   // the 24-hour deletion is scheduled even if nobody ever joins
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
    this.msgs++; this.room.setEnabled(!off(this.env));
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
    this.room.setEnabled(!off(this.env)); this.room.sweep();
    if (this.room.expired()) { for (const ws of this.ctx.getWebSockets()) try { ws.close(1000, 'the room has ended'); } catch { /* closed */ } await this.ctx.storage.deleteAll(); this.room = null; return; }
    await this.after();
    await this.report();   // the day's counters: after the save and the next alarm are set, so a slow Registry cannot hold either up
  }
  async save() { await this.ctx.storage.put('snap', this.room.snapshot()); this.room.saved(); await this.report(); }
  // the day's counters live in one object (each room cannot see the others); told in batches, with the saves
  async report() {
    const now = Date.now(), seconds = this.room.count ? (now - this.reported) / 1000 : 0, messages = this.msgs; this.msgs = 0; this.reported = now;
    if (!messages && !seconds) return;
    try { await this.env.REGISTRY.get(this.env.REGISTRY.idFromName('day')).fetch('https://registry/usage', { method: 'POST', body: JSON.stringify({ messages, seconds }) }); } catch { this.msgs += messages; }   // the count is a guide, not a gate; what was not told is told next time
  }
  async after() {
    if (this.room.isDeleted) { await this.ctx.storage.deleteAll(); this.room = null; return; }
    if (this.room.due()) await this.save();
    // one alarm for the earliest of: the batched save, the hello deadline, the 24-hour deletion, and (while people are in) a once-a-minute look at the kill switch
    const t = Date.now(), at = [this.room.saveAt(), this.room.alarmAt(), this.room.helloAt()].filter((x) => x !== null);
    if (this.room.count) at.push(t + 60000);
    const want = at.length ? Math.min(...at) : null, cur = await this.ctx.storage.getAlarm();
    if (want !== null && (cur === null || cur > want)) await this.ctx.storage.setAlarm(Math.max(want, t + 50));   // an alarm that is early is harmless: it looks and sets the next
    else if (want === null && cur !== null) await this.ctx.storage.deleteAlarm();
  }
}

// ---- the day's allowance (one object, named "day") ----
export class Registry extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.ready = ctx.blockConcurrencyWhile(async () => { this.budget = createBudget(await ctx.storage.get('budget') || {}); this.salt = await ctx.storage.get('salt'); if (!this.salt) { this.salt = hex(crypto.getRandomValues(new Uint8Array(16))); await ctx.storage.put('salt', this.salt); } }); }
  async fetch(request) {
    await this.ready; const path = new URL(request.url).pathname;
    if (path === '/reserve') {
      const b = await request.json().catch(() => ({})), day = this.budget.state().day;
      const who = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(this.salt + '|' + day + '|' + String(b.addr || 'unknown')))).slice(0, 16);
      const r = this.budget.reserve(who);
      await this.ctx.storage.put('budget', this.budget.state());
      return json(r);
    }
    if (path === '/usage') { const b = await request.json().catch(() => ({})); this.budget.message(Math.max(0, Number(b.messages) || 0)); this.budget.active(Math.max(0, Number(b.seconds) || 0)); }
    else return json({ error: 'not found' }, 404);
    await this.ctx.storage.put('budget', this.budget.state());
    return json({ ok: true, used: this.budget.used() });
  }
}
