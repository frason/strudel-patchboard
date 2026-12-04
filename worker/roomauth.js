// Rooms (G2), phase 1: the ONE place that reads a link secret (docs/design-rooms.md section 4a). roomlogic.js never sees a secret: it asks authorize() who someone is.
// Pure apart from Web Crypto (available in Workers, browsers and Node 20+). No Cloudflare calls.
//
//   newRoomSecrets()               -> { id, links: { edit, watch, maker }, facts }   the links are shown once; `facts` is what the room stores (hashes only)
//   authorize(credential, facts)   -> { principal, role, name? } | { refused }        role: 'owner' (maker key) | 'editor' | 'viewer'
//   rotate(facts)                  -> { edit, watch }                                 new edit and watch secrets; the old ones stop working; the maker key stays
const HEX = /^[0-9a-f]{32}$/;
const te = new TextEncoder();

export const randomHex = (bytes = 16) => { const b = new Uint8Array(bytes); globalThis.crypto.getRandomValues(b); return [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); };
export async function sha256hex(text) {
  const d = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', te.encode(String(text))));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}
// no early exit: the time does not say how many characters matched
function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function newRoomSecrets() {
  const links = { edit: randomHex(), watch: randomHex(), maker: randomHex() };
  const facts = { createdBy: '', hashes: { edit: await sha256hex(links.edit), watch: await sha256hex(links.watch), maker: await sha256hex(links.maker) } };
  return { id: randomHex(), links, facts };
}

export async function rotate(facts) {
  const edit = randomHex(), watch = randomHex();
  facts.hashes = { ...facts.hashes, edit: await sha256hex(edit), watch: await sha256hex(watch) };
  return { edit, watch };
}

// credential: { kind: 'link', value: '<32 hex>' } today. A later login would be another kind; nothing else in the protocol changes.
export async function authorize(credential, facts) {
  if (!credential || typeof credential !== 'object' || credential.kind !== 'link') return { refused: 'that link is not valid' };
  const v = credential.value;
  if (typeof v !== 'string' || !HEX.test(v) || !facts || !facts.hashes) return { refused: 'that link is not valid' };
  const h = await sha256hex(v), hs = facts.hashes;
  const isMaker = sameText(h, hs.maker), isEdit = sameText(h, hs.edit), isWatch = sameText(h, hs.watch);   // all three are compared, always
  if (isMaker) return { principal: { kind: 'link', id: null }, role: 'owner' };
  if (isEdit) return { principal: { kind: 'link', id: null }, role: 'editor' };
  if (isWatch) return { principal: { kind: 'link', id: null }, role: 'viewer' };
  return { refused: 'that link is not valid, or it was reset' };
}

// the operator's password for the admin page: compared by digest, in constant time; with none set there is no admin at all
export async function adminOk(given, expected) {
  if (typeof expected !== 'string' || expected.length < 16 || typeof given !== 'string') return false;
  return sameText(await sha256hex(given), await sha256hex(expected));
}

// Cloudflare Turnstile: the page's one-time proof that a person (not a script) is starting a room. Checked by asking Cloudflare; it fails closed (no room) when the check cannot be made.
// A missing or odd-looking proof is refused without asking anyone. Cloudflare itself refuses a proof that was already used.
export async function verifyTurnstile(secret, token, fetcher = globalThis.fetch) {
  if (typeof token !== 'string' || token.length < 10 || token.length > 2048) return { ok: false, status: 403, why: 'the check that you are a person did not come with the request: reload the page and try again' };
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 4000);
  try {
    const r = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ secret, response: token }).toString(), signal: stop.signal });
    if (!r.ok) return { ok: false, status: 503, why: 'the check that you are a person could not be made: try again in a moment' };
    const j = await r.json().catch(() => null);
    return j && j.success === true ? { ok: true } : { ok: false, status: 403, why: 'the check that you are a person did not pass: reload the page and try again' };
  } catch { return { ok: false, status: 503, why: 'the check that you are a person could not be made: try again in a moment' }; }
  finally { clearTimeout(timer); }
}

