// Rooms (G2), phase 1: what one Room does, as plain code with no Cloudflare calls (docs/design-rooms.md sections 4a, 6, 8, 10; D77).
// A Durable Object (phase 2) only wires sockets, storage and the alarm to this. Pure apart from the clock and the authorizer it is given.
// It never reads what a link is made of: who a person is comes from `auth.authorize` (roomauth.js, or a fake in tests).
//
//   const room = createRoom({ graph, auth, now, limits, facts, snapshot, onSave })
//   await room.message(conn, text)   a frame from a connection (conn: { send(text), close(reason), meta })
//   room.closed(conn)                a connection went away
//   room.due(now) / room.snapshot()  save batching (the free plan limits storage writes): save when due, then room.saved(now)
//   room.saveAt()                    when the next batched save is due
//   room.alarmAt() / room.expired(now)   when to delete (24 h after the last person left)
//   room.setEnabled(false)           the kill switch: everyone is closed with a plain reason
import { createRoomCore, bytesOf } from '../src/roomops.js';

export const ROOM_LIMITS = {
  people: 8, editors: 6,
  frame: 256 * 1024,                    // bytes, checked before parsing
  perSecond: 30, burst: 60,             // changes per person
  presencePerSecond: 10,
  nameMax: 24, selMax: 50,
  lifeMs: 24 * 3600 * 1000,             // after the last person left
  saveEveryMs: 5000,                    // storage is written in batches, not per change
  helloMs: 10000,                       // a connection that has not said hello by then is closed
};
const COLORS = ['#e8a838', '#4fc3f7', '#ef6f8b', '#8bd16a', '#b48ef0', '#f08f4a', '#4fd1b8', '#d4d46a'];
const ABILITIES = {                     // a closed table: a new kind of person is a new row, not a change in every handler
  owner: new Set(['edit', 'watch', 'resetLinks', 'delete']),
  editor: new Set(['edit', 'watch']),
  viewer: new Set(['watch']),
};
export const can = (role, ability) => !!ABILITIES[role]?.has(ability);

// a display name is text: control characters out, a few marks allowed, 1 to 24 characters
export function cleanName(v, fallback = 'Guest') {
  const s = (typeof v === 'string' ? v : '').normalize('NFC').replace(/[^\p{L}\p{N} .'_-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, ROOM_LIMITS.nameMax).trim();
  return s || fallback;
}
const num = (v, lo, hi) => (Number.isFinite(Number(v)) && v !== null && v !== '' && typeof v !== 'boolean' ? Math.min(hi, Math.max(lo, Number(v))) : null);
const cleanId = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null);

export function createRoom({ graph, auth, now = () => Date.now(), limits = {}, facts = {}, snapshot = null, onSave = () => {}, onMeta = () => {} } = {}) {
  const L = { ...ROOM_LIMITS, ...limits };
  let core = createRoomCore(snapshot ? snapshot.graph : graph), enabled = true, deleted = false;
  if (snapshot) core = restoreCore(snapshot);
  let lastLeft = snapshot ? snapshot.lastLeft ?? null : now(), dirty = false, lastSaved = now();
  const conns = new Set();
  const answers = new WeakMap();   // conn -> Map(opId -> answer): a change sent twice is answered twice and applied once

  function restoreCore(s) { const c = createRoomCore(s.graph); if (s.rev) c.restoreRev?.(s.rev); return c; }
  const out = (c, m) => { try { c.send(JSON.stringify(m)); } catch { /* socket gone */ } };
  const closeWith = (c, why) => { out(c, { t: 'closed', why }); try { c.close(why); } catch { /* already closed */ } conns.delete(c); };
  const joined = () => [...conns].filter((c) => c.meta?.clientId);
  const people = () => joined().map((c) => ({ clientId: c.meta.clientId, name: c.meta.name, color: c.meta.color, role: c.meta.role === 'viewer' ? 'watch' : 'edit' }));
  const others = (c) => joined().filter((x) => x !== c);
  const allowance = (c, key, perSecond, burst) => {   // a bucket that refills over time: 30 a second, a burst of 60
    const m = c.meta, t = now(), b = (m[key] ||= { v: burst, t });
    b.v = Math.min(burst, b.v + ((t - b.t) / 1000) * perSecond); b.t = t;
    if (b.v < 1) return false; b.v -= 1; return true;
  };

  async function hello(c, m) {
    if (c.meta?.clientId) return closeWith(c, 'already joined');
    if (!enabled) return closeWith(c, 'rooms are switched off for now');
    if (m.v !== 1) return closeWith(c, 'this version of the app does not match the room: reload the page');
    const clientId = cleanId(m.clientId); if (!clientId) return closeWith(c, 'bad hello');
    const who = await auth.authorize(m.credential, facts);
    if (who.refused) return closeWith(c, who.refused);
    if (!can(who.role, 'watch')) return closeWith(c, 'this link does not let you in');
    if (joined().some((x) => x.meta.clientId === clientId)) return closeWith(c, 'this tab is already in the room');
    const editing = joined().filter((x) => can(x.meta.role, 'edit')).length;
    if (joined().length >= L.people) return closeWith(c, 'the room is full');
    if (can(who.role, 'edit') && editing >= L.editors) return closeWith(c, 'the room has no free place to edit: you can watch with the watch link');
    const used = new Set(joined().map((x) => x.meta.color)), color = COLORS.find((k) => !used.has(k)) || COLORS[joined().length % COLORS.length];
    const same = joined().filter((x) => x.meta.name === cleanName(m.name, '')).length;
    c.meta = { clientId, principal: who.principal, role: who.role, name: cleanName(m.name, `Guest ${joined().length + 1}`) + (same ? ` ${same + 1}` : ''), color };
    lastLeft = null;   // somebody is here: no deletion pending
    try { onMeta(c); } catch { /* the host could not remember it: a woken room then asks them to say hello again */ }
    out(c, { t: 'welcome', you: clientId, role: who.role === 'viewer' ? 'watch' : 'edit', maker: who.role === 'owner', rev: core.rev, graph: core.graph, people: people(), limits: { frame: L.frame, perSecond: L.perSecond } });
    others(c).forEach((x) => out(x, { t: 'people', people: people() }));
  }

  function ops(c, m) {
    const meta = c.meta; if (!meta?.clientId) return closeWith(c, 'say hello first');
    const opId = typeof m.opId === 'string' ? m.opId.slice(0, 80) : '';
    if (!opId) return out(c, { t: 'ack', opId: '', reject: 'the change has no id' });
    const seen = answers.get(c) || answers.set(c, new Map()).get(c);
    if (seen.has(opId)) return out(c, seen.get(opId));
    const done = (a) => { seen.set(opId, a); if (seen.size > 50) seen.delete(seen.keys().next().value); out(c, a); };
    if (!can(meta.role, 'edit')) return done({ t: 'ack', opId, reject: 'this link can only watch' });
    if (!allowance(c, 'chg', L.perSecond, L.burst)) return done({ t: 'ack', opId, reject: 'too many changes at once: slow down' });
    const r = core.receive(m.ops);
    if (!r.ok) return done({ t: 'ack', opId, reject: r.reason });
    const a = { t: 'ack', opId, rev: r.rev, applied: r.applied, dropped: r.dropped };
    if (r.applied.length) { dirty = true; others(c).forEach((x) => out(x, { t: 'ops', rev: r.rev, from: meta.clientId, applied: r.applied })); }
    done(a);
  }

  function presence(c, m) {
    if (!c.meta?.clientId) return closeWith(c, 'say hello first');
    if (!allowance(c, 'pre', L.presencePerSecond, L.presencePerSecond)) return;   // dropped quietly: it is only a cursor
    const sel = Array.isArray(m.sel) ? m.sel.slice(0, L.selMax).map(cleanId).filter(Boolean) : [];
    const data = { x: num(m.x, -1e6, 1e6), y: num(m.y, -1e6, 1e6), sel, editing: cleanId(m.editing) };
    others(c).forEach((x) => out(x, { t: 'presence', from: c.meta.clientId, data }));   // never stored, never in rev
  }

  async function resetLinks(c) {
    if (!can(c.meta?.role, 'resetLinks')) return out(c, { t: 'error', why: 'only the person who made the room can do that' });
    const links = await auth.rotate(facts);
    out(c, { t: 'reset', links });
    for (const x of [...conns]) closeWith(x, 'the links were reset: use the new links to come back');   // reset closes everyone (D62)
    dirty = true; lastLeft = now();
  }
  function remove(c) {
    if (!can(c.meta?.role, 'delete')) return out(c, { t: 'error', why: 'only the person who made the room can do that' });
    deleted = true;
    for (const x of [...conns]) closeWith(x, 'the room was deleted');
  }

  const api = {
    open(c) { c.meta = c.meta || {}; conns.add(c); c.meta.openedAt = now(); },
    async message(c, text) {
      if (deleted) return closeWith(c, 'the room was deleted');
      if (!enabled) return closeWith(c, 'rooms are switched off for now');
      if (typeof text !== 'string' || bytesOf(text) > L.frame) return closeWith(c, 'that message is too large');
      let m; try { m = JSON.parse(text); } catch { return closeWith(c, 'bad message'); }
      if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.t !== 'string') return closeWith(c, 'bad message');
      switch (m.t) {
        case 'hello': return hello(c, m);
        case 'ops': return ops(c, m);
        case 'presence': return presence(c, m);
        case 'reset': return resetLinks(c);
        case 'delete': return remove(c);
        default: return closeWith(c, 'unknown message');   // unknown operations are refused
      }
    },
    closed(c) {
      const had = !!c.meta?.clientId; conns.delete(c);
      if (had) others(c).forEach((x) => out(x, { t: 'people', people: people() }));
      if (!joined().length) { lastLeft = now(); dirty = true; }
    },
    // a connection that never said hello is closed (called from a timer or the alarm)
    sweep() { const t = now(); for (const c of [...conns]) if (!c.meta?.clientId && t - (c.meta?.openedAt ?? t) > L.helloMs) closeWith(c, 'no hello'); },
    setEnabled(on) { enabled = !!on; if (!enabled) for (const c of [...conns]) closeWith(c, 'rooms are switched off for now'); },
    due(t = now()) { return dirty && (t - lastSaved >= L.saveEveryMs || !joined().length); },
    snapshot() { return { graph: core.graph, rev: core.rev, lastLeft, facts }; },
    saved(t = now()) { dirty = false; lastSaved = t; onSave(); },
    saveAt() { return dirty ? lastSaved + L.saveEveryMs : null; },   // when the next batched save is due, if there is one
    alarmAt() { return lastLeft === null ? null : lastLeft + L.lifeMs; },
    expired(t = now()) { return deleted || (lastLeft !== null && !joined().length && t >= lastLeft + L.lifeMs); },
    get rev() { return core.rev; },
    get graph() { return core.graph; },
    get count() { return joined().length; },
    get isDeleted() { return deleted; },
  };
  return api;
}

// ---- the day's allowance on the free plan, for the Worker that makes rooms (phase 2 keeps the counters in one place) ----
// Cloudflare Free: 100,000 requests a day (incoming WebSocket messages count 20 to 1) and about 13,000 GB-seconds. At 90% a new room is refused with a plain message; open rooms keep working.
export const DAY = { requests: 100_000, gbSeconds: 13_000, room: 0.128 /* GB of one object */, refuseAt: 0.9 };
export function createBudget(state = {}, day = () => new Date().toISOString().slice(0, 10)) {
  const s = { day: state.day || day(), messages: state.messages || 0, requests: state.requests || 0, seconds: state.seconds || 0 };
  const roll = () => { const d = day(); if (s.day !== d) { s.day = d; s.messages = 0; s.requests = 0; s.seconds = 0; } };
  const used = () => Math.max((s.requests + s.messages / 20) / DAY.requests, (s.seconds * DAY.room) / DAY.gbSeconds);
  return {
    message(n = 1) { roll(); s.messages += n; }, request(n = 1) { roll(); s.requests += n; }, active(sec) { roll(); s.seconds += sec; },
    used() { roll(); return used(); },
    canMakeRoom() { roll(); return used() < DAY.refuseAt; },
    state() { roll(); return { ...s }; },
  };
}
