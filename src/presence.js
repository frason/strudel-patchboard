// Rooms (G2), presence: who else is here and where their pointer is. Pure, no DOM, no network. See docs/design-rooms.md section 8 and
// docs/design-rooms-experience.md section 6. Presence is never stored and never part of the board: it is what a server would pass on and forget.
//
//   cleanName(text)            -> a display name that is safe to draw (letters, digits, spaces and a few marks; at most 24 characters)
//   cleanPresence(raw)         -> null, or { x, y, editing } with numbers clamped to the board and `editing` a short id or null
//   createLimiter(opts)        -> sends at most one pointer message per interval and skips tiny moves (the sender's rate limit)
//   createPeers(opts)          -> the list of other people: add, move, drop, and which of them to draw right now (a cursor fades when still)

export const PEOPLE_COLORS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#9775fa', '#f783ac'];   // eight, in the order they are given out (experience design section 6)
export const MAX_PEOPLE = 8;
export const NAME_MAX = 24;
export const COORD_LIMIT = 100000;   // a pointer further than this from the board's origin is not a real position
export const FADE_AFTER_MS = 5000;   // a pointer that has not moved for this long starts to fade
export const FADE_MS = 1500;         // and is gone this long after that
const MIN_GAP_MS = 50;               // at most 20 pointer messages a second per person
const MIN_MOVE = 2;                  // board units: smaller moves are not worth a message

export const cleanRole = (r) => (r === 'watch' ? 'watch' : 'edit');

export function cleanName(text, fallback = 'Guest') {
  const s = String(text ?? '').normalize('NFC').replace(/[^\p{L}\p{N} _.'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
  return s || fallback;
}

export function cleanPresence(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const x = Number(raw.x), y = Number(raw.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > COORD_LIMIT || Math.abs(y) > COORD_LIMIT) return null;
  const editing = typeof raw.editing === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(raw.editing) ? raw.editing : null;
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, editing };
}

export function createLimiter({ now = () => Date.now(), gap = MIN_GAP_MS, minMove = MIN_MOVE } = {}) {
  let lastAt = -Infinity, last = null;
  return {
    // true when this position should be sent now; the caller sends it and nothing else
    take(p) {
      const t = now();
      if (last && Math.hypot(p.x - last.x, p.y - last.y) < minMove && p.editing === last.editing) return false;
      if (t - lastAt < gap) return false;
      lastAt = t; last = { x: p.x, y: p.y, editing: p.editing ?? null };
      return true;
    },
    reset() { lastAt = -Infinity; last = null; },
  };
}

export function createPeers({ now = () => Date.now(), max = MAX_PEOPLE } = {}) {
  const peers = new Map();   // id -> { id, name, color, x, y, editing, seen, moved }
  const used = () => new Set([...peers.values()].map((p) => p.color));
  const nextColor = () => { const u = used(); return PEOPLE_COLORS.find((c) => !u.has(c)) ?? PEOPLE_COLORS[peers.size % PEOPLE_COLORS.length]; };
  return {
    // someone arrives, or says who they are again; a full room refuses the ninth person
    join(id, name, role) {
      id = String(id);
      const had = peers.get(id);
      if (had) { had.name = cleanName(name); if (role !== undefined) had.role = cleanRole(role); had.seen = now(); return had; }
      if (peers.size >= max) return null;
      const p = { id, name: cleanName(name), color: nextColor(), role: cleanRole(role), x: null, y: null, editing: null, seen: now(), moved: now() };
      peers.set(id, p);
      return p;
    },
    // a pointer message; ignored when the sender has not joined or the numbers are not a real position
    move(id, raw) {
      const p = peers.get(String(id)), v = cleanPresence(raw);
      if (!p || !v) return false;
      p.x = v.x; p.y = v.y; p.editing = v.editing; p.seen = p.moved = now();
      return true;
    },
    leave(id) { return peers.delete(String(id)); },
    clear() { peers.clear(); },
    get size() { return peers.size; },
    all() { return [...peers.values()]; },
    // the cursors to draw right now, each with an opacity from 1 down to 0 once the person has been still for a while
    visible() {
      const t = now(), out = [];
      for (const p of peers.values()) {
        if (p.x == null) continue;
        const still = t - p.moved - FADE_AFTER_MS;
        const alpha = still <= 0 ? 1 : Math.max(0, 1 - still / FADE_MS);
        if (alpha > 0) out.push({ id: p.id, name: p.name, color: p.color, x: p.x, y: p.y, editing: p.editing, alpha });
      }
      return out;
    },
  };
}
