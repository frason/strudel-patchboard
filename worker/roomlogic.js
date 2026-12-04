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
  unjoined: 16,                         // sockets that have not said hello yet, all at once: more are refused
  tabs: 16, remembered: 30,             // per person-tab: how many answers are remembered (a change sent again is answered, never run again), and how many tabs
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
  // What each tab was told, kept across reconnects (the tab id is the client's own and survives a new connection) and across a sleeping room (it is saved with the board).
  // A change sent again gets its first answer and is never run again; an id at or below the highest this tab has had, but no longer remembered, is refused with a resync (never run as new work: D80).
  const tabs = new Map();          // tab -> { max, ans: Map(opId -> { rev, reject }) }
  if (snapshot && Array.isArray(snapshot.outcomes)) for (const [tab, t] of snapshot.outcomes.slice(0, L.tabs)) if (cleanId(tab) && t && Number.isFinite(t.max)) tabs.set(tab, { max: t.max, ans: new Map((t.ans || []).slice(-L.remembered).map(([id, rev, reject]) => [String(id), { rev, reject }])) });
  let gen = 0;                     // goes up on a reset: a hello that was waiting for its link to be checked must not join afterwards
  const tabMem = (tab) => {
    let m = tabs.get(tab);
    if (m) { tabs.delete(tab); tabs.set(tab, m); return m; }   // most recently used last
    m = { max: 0, ans: new Map() }; tabs.set(tab, m);
    if (tabs.size > L.tabs) { const live = new Set(joined().map((x) => x.meta.tab)); for (const k of tabs.keys()) if (!live.has(k) && k !== tab) { tabs.delete(k); break; } }   // the longest-unused tab that is not connected
    return m;
  };

  function restoreCore(s) { const c = createRoomCore(s.graph); if (s.rev) c.restoreRev?.(s.rev); return c; }
  const out = (c, m) => { try { c.send(JSON.stringify(m)); } catch { /* socket gone */ } };
  const closeWith = (c, why) => {
    out(c, { t: 'closed', why }); try { c.close(why); } catch { /* already closed */ }
    const was = conns.delete(c);
    c.meta = {};   // a connection that has been removed carries no authority, even if a message was already on its way (D80 F7)
    if (was && lastLeft === null && !joined().length) { lastLeft = now(); dirty = true; }   // the last person was closed out: the deletion clock starts
  };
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
    const g0 = gen, who = await auth.authorize(m.credential, facts);
    if (!conns.has(c) || g0 !== gen) return;   // closed, or the links were reset, while the link was being checked
    if (who.refused) return closeWith(c, who.refused);
    if (!can(who.role, 'watch')) return closeWith(c, 'this link does not let you in');
    if (joined().some((x) => x.meta.clientId === clientId)) return closeWith(c, 'this tab is already in the room');
    const editing = joined().filter((x) => can(x.meta.role, 'edit')).length;
    if (joined().length >= L.people) return closeWith(c, 'the room is full');
    if (can(who.role, 'edit') && editing >= L.editors) return closeWith(c, 'the room has no free place to edit: you can watch with the watch link');
    const used = new Set(joined().map((x) => x.meta.color)), color = COLORS.find((k) => !used.has(k)) || COLORS[joined().length % COLORS.length];
    const same = joined().filter((x) => x.meta.name === cleanName(m.name, '')).length;
    const tab = cleanId(m.tab);   // the page's own id for itself: a hello without a valid one is not from this app (0022 F4)
    if (!tab) return closeWith(c, 'this page is out of date: reload it');
    const twin = joined().find((x) => x.meta.tab === tab);   // the same tab again: the old line is probably dead but not noticed yet; the new one replaces it only for the same kind of person (0022 F3)
    if (twin) { if (can(twin.meta.role, 'edit') !== can(who.role, 'edit')) return closeWith(c, 'this tab is already in the room'); closeWith(twin, 'this tab connected again'); }
    if (can(who.role, 'edit')) { const known = tabs.has(tab), mem = tabMem(tab), said = Number(m.seq); if (!known && Number.isSafeInteger(said) && said > mem.max) mem.max = said; }   // 0022 F1: when the server has forgotten the tab (no history of what ran), what the page says it already sent is behind the barrier; a tab it still remembers needs none, its own history decides (second pass F2): it is refused and the page refreshes, never run over newer music
    c.meta = { clientId, tab, principal: who.principal, role: who.role, name: cleanName(m.name, `Guest ${joined().length + 1}`) + (same ? ` ${same + 1}` : ''), color };
    lastLeft = null;   // somebody is here: no deletion pending
    try { onMeta(c); } catch { /* the host could not remember it: a woken room then asks them to say hello again */ }
    out(c, { t: 'welcome', you: clientId, role: who.role === 'viewer' ? 'watch' : 'edit', maker: who.role === 'owner', rev: core.rev, graph: core.graph, people: people(), limits: { frame: L.frame, perSecond: L.perSecond } });
    others(c).forEach((x) => out(x, { t: 'people', people: people() }));
  }

  function ops(c, m) {
    const meta = c.meta; if (!meta?.clientId) return closeWith(c, 'say hello first');
    const opId = typeof m.opId === 'string' && m.opId.length <= 100 ? m.opId : '';
    const id = /^([A-Za-z0-9_-]{1,64}):([1-9][0-9]{0,15})$/.exec(opId), seq = id ? Number(id[2]) : NaN;
    if (!id || id[1] !== meta.tab || !Number.isSafeInteger(seq)) return out(c, { t: 'ack', opId: opId.slice(0, 80), reject: 'the change has no valid id' });   // never trimmed to something else, and always this tab's own (0022 F4)
    if (!can(meta.role, 'edit')) return out(c, { t: 'ack', opId, reject: 'this link can only watch' });   // before any replay state is touched: a watcher cannot disturb an editor's (0022 F3)
    const mem = tabMem(meta.tab);
    const done = (a) => { mem.ans.set(opId, { rev: a.rev ?? null, reject: a.reject || '' }); if (mem.ans.size > L.remembered) mem.ans.delete(mem.ans.keys().next().value); out(c, a); };
    if (mem.ans.has(opId)) { const k = mem.ans.get(opId); return out(c, k.reject ? { t: 'ack', opId, reject: k.reject } : { t: 'ack', opId, rev: k.rev, applied: [], dropped: [], again: true }); }   // its first answer; the client's fresh welcome already holds the change
    if (seq <= mem.max) return out(c, { t: 'ack', opId, reject: 'that change arrived too late to be checked, so it was not applied; your screen is being refreshed', resync: true });
    mem.max = seq;
    if (!allowance(c, 'chg', L.perSecond, L.burst)) return done({ t: 'ack', opId, reject: 'too many changes at once: slow down' });
    const r = core.receive(m.ops);
    if (!r.ok) return done({ t: 'ack', opId, reject: r.reason });
    const a = { t: 'ack', opId, rev: r.rev, applied: r.applied, dropped: r.dropped };
    dirty = true;   // what each tab was told is saved with the board
    if (r.applied.length) { others(c).forEach((x) => out(x, { t: 'ops', rev: r.rev, from: meta.clientId, applied: r.applied })); }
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
    const links = await auth.rotate(facts); gen++;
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
    open(c) {
      c.meta = c.meta || {};
      if (!c.meta.clientId && [...conns].filter((x) => !x.meta?.clientId).length >= L.unjoined) return closeWith(c, 'the room is busy: try again in a moment');   // sockets that never say hello cannot pile up
      conns.add(c); c.meta.openedAt = c.meta.openedAt ?? now();
    },
    async message(c, text) {
      if (!conns.has(c)) return;   // a connection that was closed or removed is not served, whatever was already on its way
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
    get enabled() { return enabled; },
    due(t = now()) { return dirty && (t - lastSaved >= L.saveEveryMs || !joined().length); },
    snapshot() { return { graph: core.graph, rev: core.rev, lastLeft, facts, outcomes: [...tabs].map(([tab, t]) => [tab, { max: t.max, ans: [...t.ans].map(([id, k]) => [id, k.rev, k.reject]) }]) }; },
    saved(t = now()) { dirty = false; lastSaved = t; onSave(); },
    saveAt() { return dirty ? lastSaved + L.saveEveryMs : null; },   // when the next batched save is due, if there is one
    alarmAt() { return lastLeft === null ? null : lastLeft + L.lifeMs; },
    // when the first connection that has not said hello runs out of time (so one alarm can cover it)
    helloAt() { let at = null; for (const c of conns) if (!c.meta?.clientId) { const t = (c.meta?.openedAt ?? now()) + L.helloMs; if (at === null || t < at) at = t; } return at; },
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
// Who may make rooms (0021 F1): each creation ATTEMPT counts, wherever it ends, and each address has a small hourly and daily allowance, so one person cannot spend the shared day.
// An address is only ever held as a short salted scramble (made in the Registry) that is forgotten when the day rolls over; at most `table` addresses are held, the rest share one stricter bucket.
export const MAKE = { perHour: 6, perDay: 20, table: 1000, overflowPerDay: 300 };
export function createBudget(state = {}, day = () => new Date().toISOString().slice(0, 10)) {
  const s = { day: state.day || day(), messages: state.messages || 0, requests: state.requests || 0, seconds: state.seconds || 0, addrs: state.addrs || {}, overflow: state.overflow || 0 };
  const roll = () => { const d = day(); if (s.day !== d) { s.day = d; s.messages = 0; s.requests = 0; s.seconds = 0; s.addrs = {}; s.overflow = 0; } };
  const used = () => Math.max((s.requests + s.messages / 20) / DAY.requests, (s.seconds * DAY.room) / DAY.gbSeconds);
  return {
    message(n = 1) { roll(); s.messages += n; }, request(n = 1) { roll(); s.requests += n; }, active(sec) { roll(); s.seconds += sec; },
    used() { roll(); return used(); },
    canMakeRoom() { roll(); return used() < DAY.refuseAt; },
    // one atomic step (the Registry is one object that answers one at a time): look at the day and the address, and count the attempt. `who` is that scrambled address, `now` milliseconds.
    reserve(who, now = Date.now()) {
      roll(); s.requests += 1;   // the attempt costs a request whatever happens
      if (used() >= DAY.refuseAt) return { ok: false, why: "today's room allowance is used up: try again tomorrow (UTC)" };
      let e = s.addrs[who];
      if (!e) {
        if (Object.keys(s.addrs).length >= MAKE.table) { if (s.overflow >= MAKE.overflowPerDay) return { ok: false, why: 'rooms are very busy right now: try again later' }; s.overflow++; s.requests += 2; return { ok: true }; }
        e = s.addrs[who] = [now, 0, 0];
      }
      if (now - e[0] >= 3600_000) { e[0] = now; e[1] = 0; }
      if (e[2] >= MAKE.perDay) return { ok: false, why: 'you have made as many rooms as one person can in a day: try again tomorrow (UTC)' };
      if (e[1] >= MAKE.perHour) return { ok: false, why: 'you have made several rooms in the last hour: try again a little later' };
      e[1]++; e[2]++; s.requests += 2;   // a made room costs about three requests in all (this one and the two that set it up)
      return { ok: true };
    },
    state() { roll(); return { ...s, addrs: { ...s.addrs } }; },
  };
}

// ---- the operator's controls (the admin page; one copy, kept in the Registry) ----
// What the operator has switched: new rooms paused, every room closed, single rooms closed or deleted; an index of the rooms that have reported in (no names, no boards, only counts);
// and a lockout for wrong guesses at the admin password. All of it is plain data so it can be tested without Cloudflare.
export const ADMIN = { keep: 500, forgetMs: 48 * 3600 * 1000, failsEach: 5, failsAll: 60, windowMs: 15 * 60 * 1000, who: 200 };
export function createControls(state = {}, now = () => Date.now()) {
  const s = { paused: !!state.paused, killAll: !!state.killAll, killed: { ...(state.killed || {}) }, rooms: { ...(state.rooms || {}) }, fails: { ...(state.fails || {}) }, all: state.all || [0, 0] };
  const isId = (id) => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);
  const trim = () => {   // the index stays bounded: forget old rooms, then the longest-quiet ones
    const t = now(); for (const [id, r] of Object.entries(s.rooms)) if (t - r.seen > ADMIN.forgetMs) delete s.rooms[id];
    const ids = Object.keys(s.rooms); if (ids.length > ADMIN.keep) ids.sort((a, b) => s.rooms[a].seen - s.rooms[b].seen).slice(0, ids.length - ADMIN.keep).forEach((id) => delete s.rooms[id]);
  };
  return {
    // may somebody join this room now? null, or the reason
    entering(id) { if (s.killAll) return 'rooms are switched off for now'; if (s.killed[id]) return 'this room was closed'; return null; },
    creating() { return s.paused ? 'new rooms are paused for now: try again later' : null; },
    ruleFor(id) { return s.killed[id] === 'delete' ? 'delete' : s.killAll || s.killed[id] ? 'close' : null; },
    set({ paused, killAll }) { if (paused !== undefined) s.paused = !!paused; if (killAll !== undefined) s.killAll = !!killAll; },
    kill(id, mode) { if (!isId(id)) return false; if (mode === 'open') delete s.killed[id]; else if (mode === 'close' || mode === 'delete') s.killed[id] = mode; else return false; return true; },
    // a room reporting in: counts only
    note(id, info) {
      if (!isId(id)) return;
      if (info.gone) { delete s.rooms[id]; if (s.killed[id] === 'delete') delete s.killed[id]; return; }
      const n = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : 0), old = s.rooms[id] || {};
      s.rooms[id] = { created: n(info.created) || old.created || now(), seen: now(), people: n(info.people), rev: n(info.rev), bytes: n(info.bytes) || old.bytes || 0, msgs: (old.msgs || 0) + n(info.messages) };
      trim();
    },
    rooms() { return Object.entries(s.rooms).map(([id, r]) => ({ id, ...r, rule: s.killed[id] || (s.killAll ? 'close' : null) })).sort((a, b) => b.seen - a.seen); },
    ids() { return Object.keys(s.rooms); },
    killedIds() { return Object.entries(s.killed).map(([id, mode]) => ({ id, mode })); },
    // wrong guesses at the password: five from one address in 15 minutes, or sixty from anybody, lock the page for that window
    locked(who) { const t = now(), f = s.fails[who], a = s.all; return (!!f && f[1] >= ADMIN.failsEach && t - f[0] < ADMIN.windowMs) || (a[1] >= ADMIN.failsAll && t - a[0] < ADMIN.windowMs); },
    // D90: the address's own lock is separate from the global one, so the operator can still get in from a fresh address while a flood of wrong guesses holds the global lock
    lockedHere(who) { const t = now(), f = s.fails[who]; return !!f && f[1] >= ADMIN.failsEach && t - f[0] < ADMIN.windowMs; },
    lockedAll() { const t = now(), a = s.all; return a[1] >= ADMIN.failsAll && t - a[0] < ADMIN.windowMs; },
    fail(who) {
      const t = now(), f = s.fails[who];
      if (!f || t - f[0] >= ADMIN.windowMs) s.fails[who] = [t, 1]; else f[1]++;
      if (t - s.all[0] >= ADMIN.windowMs) s.all = [t, 1]; else s.all[1]++;
      const ks = Object.keys(s.fails); if (ks.length > ADMIN.who) for (const k of ks.sort((a, b) => s.fails[a][0] - s.fails[b][0]).slice(0, ks.length - ADMIN.who)) delete s.fails[k];
    },
    state() { trim(); return { paused: s.paused, killAll: s.killAll, killed: { ...s.killed }, rooms: { ...s.rooms }, fails: { ...s.fails }, all: [...s.all] }; },
  };
}

