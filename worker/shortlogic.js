// Short links (D135): every rule, as plain code around a D1-shaped database (prepare(sql).bind(...).run() / first() / all()), so it is tested in Node (npm run test:short)
// against real SQLite. worker/index.js is only the glue.
//
// What is stored is exactly what a long share link holds after "#share=": the board, deflated, as base64url (src/share.js). The server checks it is a board
// (size, unpacks within the limit, the envelope, validateShape) so the table cannot be used to keep other things. It does NOT compile the board or run the guard:
// that costs more CPU than the free plan allows, and whoever opens the link runs both anyway (src/share.js readShareFragment) before anything is loaded.
import { validateShape } from '../src/graph.js';
import { LIMITS } from '../src/validate.js';

export const SHORT = {
  maxChars: 24_000,        // the same limit as a long link (src/share.js MAX_LINK_CHARS)
  perHour: 20, perDay: 60, // links one address may make
  perDayAll: 3000,         // links made by everybody in a UTC day
  maxRows: 50_000,         // links kept in all
  idLen: 8,                // 8 characters of base62 from the hash: grows by two if two different boards ever share one
  alias: /^[a-z0-9][a-z0-9-]{1,31}$/,
};
const HOUR = 3_600_000, DAYMS = 86_400_000;
const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const sha256hex = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
// 8 to 14 characters of base62 from a hex hash
export function idFromHash(h, len = SHORT.idLen) {
  let n = BigInt('0x' + String(h).slice(0, 24)), out = '';
  for (let i = 0; i < len; i++) { out += B62[Number(n % 62n)]; n /= 62n; }
  return out;
}
const err = (error, status) => ({ error, status });

async function inflate(data, limit) {
  const s = atob(data.replace(/-/g, '+').replace(/_/g, '/')), bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = []; let size = 0;
  for (;;) { const { value, done } = await reader.read(); if (done) break; size += value.length; if (size > limit) { try { await reader.cancel(); } catch { /* gone */ } throw new Error('too large'); } parts.push(value); }
  const out = new Uint8Array(size); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return new TextDecoder().decode(out);
}

// the board text after "#share=": { ok: true } or { error, status }
export async function checkData(data) {
  if (typeof data !== 'string' || !data || !/^[A-Za-z0-9_-]+$/.test(data)) return err('that is not a board link', 400);
  if (data.length > SHORT.maxChars) return err('that board is too big for a link', 413);
  let text; try { text = await inflate(data, LIMITS.bytes); } catch (e) { return err(e && e.message === 'too large' ? 'that board is too big for a link' : 'that is not a board link', e && e.message === 'too large' ? 413 : 400); }
  let env; try { env = JSON.parse(text); } catch { return err('that is not a board link', 400); }
  if (!env || env.v !== 1 || env.kind !== 'patchboard-board' || !env.graph || typeof env.graph !== 'object') return err('that is not a board link', 400);
  try { validateShape(env.graph); } catch { return err('that is not a board link', 400); }
  return { ok: true };
}

async function saltOf(db) {
  const row = await db.prepare('SELECT v FROM meta WHERE k = ?1').bind('salt').first();
  if (row) return row.v;
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  await db.prepare('INSERT OR IGNORE INTO meta (k, v) VALUES (?1, ?2)').bind('salt', salt).run();
  return (await db.prepare('SELECT v FROM meta WHERE k = ?1').bind('salt').first()).v;
}
async function count(db, who, kind, win) {
  const row = await db.prepare('INSERT INTO rate (who, kind, win, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT (who, kind, win) DO UPDATE SET n = n + 1 RETURNING n').bind(who, kind, win).first();
  return row.n;
}

// make a link: { id, fresh } or { error, status }. `addr` is the person's address as the platform gives it; only a salted hash is ever stored.
export async function createLink(db, { data, addr, now = Date.now(), sweep = Math.random() < 0.02 }) {
  const ok = await checkData(data); if (ok.error) return ok;
  const salt = await saltOf(db), who = (await sha256hex(salt + '|' + String(addr || 'unknown'))).slice(0, 16), hourNo = Math.floor(now / HOUR), dayNo = Math.floor(now / DAYMS);
  // every attempt counts, a repeated one too
  if ((await count(db, who, 'h', hourNo)) > SHORT.perHour) return err('you have made several links in the last hour: try again a little later', 429);
  if ((await count(db, who, 'd', dayNo)) > SHORT.perDay) return err('you have made as many links as one person can in a day: try again tomorrow (UTC)', 429);
  if (sweep) await db.prepare("DELETE FROM rate WHERE (kind = 'h' AND win < ?1) OR (kind = 'd' AND win < ?2)").bind(hourNo - 48, dayNo - 3).run();
  const hash = await sha256hex(data);
  const same = await db.prepare('SELECT id, gone FROM links WHERE hash = ?1 LIMIT 1').bind(hash).first();   // the same board again: the same link, nothing stored twice
  if (same) return same.gone ? err('that board was removed and cannot be shared again', 410) : { id: same.id, fresh: false };
  const today = await db.prepare('SELECT COUNT(*) AS c FROM links WHERE created >= ?1').bind(dayNo * DAYMS).first();
  if (today.c >= SHORT.perDayAll) return err("today's short links are used up: try again tomorrow (UTC)", 503);
  const all = await db.prepare('SELECT COUNT(*) AS c FROM links').first();
  if (all.c >= SHORT.maxRows) return err('short links are full for now', 503);
  for (let len = SHORT.idLen; len <= SHORT.idLen + 6; len += 2) {
    const id = idFromHash(hash, len);
    const r = await db.prepare('INSERT OR IGNORE INTO links (id, hash, data, bytes, created) VALUES (?1, ?2, ?3, ?4, ?5)').bind(id, hash, data, data.length, now).run();
    if (r.meta && r.meta.changes) return { id, fresh: true };
    const row = await db.prepare('SELECT hash, gone FROM links WHERE id = ?1').bind(id).first();   // taken: by this same board (made a moment ago by someone else), or by another one (a longer id then)
    if (row && row.hash === hash) return row.gone ? err('that board was removed and cannot be shared again', 410) : { id, fresh: false };
  }
  return err('a link could not be made: try again', 500);
}

// open a link by its id or its name: { data, after } (`after` is the open count, to wait for in the background) or { error, status }
export async function getLink(db, key, now = Date.now()) {
  const k = String(key || '');
  if (!/^[A-Za-z0-9-]{2,40}$/.test(k)) return err('not found', 404);
  const row = await db.prepare('SELECT id, data, gone FROM links WHERE id = ?1 OR alias = ?2 ORDER BY (id = ?1) DESC LIMIT 1').bind(k, k.toLowerCase()).first();
  if (!row) return err('that short link does not exist', 404);
  if (row.gone) return err('that short link has been removed', 410);
  return { data: row.data, id: row.id, after: db.prepare('UPDATE links SET opened = opened + 1, last_opened = ?2 WHERE id = ?1').bind(row.id, now).run() };
}

// ---- the admin page ----
export async function listLinks(db, { limit = 100, offset = 0 } = {}) {
  const lim = Math.max(1, Math.min(200, Math.floor(Number(limit)) || 100)), off = Math.max(0, Math.floor(Number(offset)) || 0);
  const rows = (await db.prepare('SELECT id, alias, bytes, created, opened, last_opened, gone FROM links ORDER BY created DESC LIMIT ?1 OFFSET ?2').bind(lim, off).all()).results || [];
  const t = await db.prepare('SELECT COUNT(*) AS c, COALESCE(SUM(bytes), 0) AS b, COALESCE(SUM(opened), 0) AS o FROM links WHERE gone = 0').first();
  return { links: rows, total: t.c, bytes: t.b, opens: t.o, maxRows: SHORT.maxRows };
}
const IDISH = /^[A-Za-z0-9]{8,14}$/;
export async function removeLink(db, id) {
  if (!IDISH.test(String(id))) return err('that is not a link id', 400);
  const r = await db.prepare("UPDATE links SET gone = 1, data = '', bytes = 0, alias = NULL WHERE id = ?1").bind(id).run();
  return r.meta && r.meta.changes ? { ok: true } : err('there is no such link', 404);
}
export async function nameLink(db, id, alias) {
  if (!IDISH.test(String(id))) return err('that is not a link id', 400);
  const a = String(alias ?? '').trim().toLowerCase();
  if (a && !SHORT.alias.test(a)) return err('a name is 2 to 32 letters, digits or hyphens', 400);
  if (a && (await db.prepare('SELECT 1 AS x FROM links WHERE id = ?1').bind(a).first())) return err('that name is already a link id', 409);
  try {
    const r = await db.prepare('UPDATE links SET alias = ?2 WHERE id = ?1 AND gone = 0').bind(id, a || null).run();
    return r.meta && r.meta.changes ? { ok: true, alias: a || null } : err('there is no such link', 404);
  } catch { return err('that name is taken', 409); }
}
