// Short links (D135): /s/<id> opens a board that is kept on the site's server (a D1 table behind the rooms Worker). The page's side, as plain functions so they are tested in Node.
// What the server keeps is exactly the text after "#share=" in a long share link; opening one goes through the same checks and the same "Open it?" question (src/main.js openSharedLink).
import { SHARE_PREFIX } from './share.js';

const PATH = /^\/s\/([A-Za-z0-9-]{2,40})\/?$/;
export const shortIdOf = (pathname) => { const m = PATH.exec(String(pathname || '')); return m ? m[1] : null; };
export const shortUrl = (origin, id) => `${origin}/s/${id}`;

// '#share=...' -> a short address. Returns { id, url } or { error }.
export async function makeShort(fragment, { origin, fetchFn = fetch, token = '' } = {}) {
  const f = String(fragment || '');
  if (!f.startsWith(SHARE_PREFIX)) return { error: 'There is no board to share.' };
  let r;
  try { r = await fetchFn('/api/short', { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-turnstile': token } : {}) }, body: JSON.stringify({ data: f.slice(SHARE_PREFIX.length) }) }); }
  catch { return { error: 'Could not reach the server. Check the connection and try again.' }; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) return { error: j.error ? j.error.charAt(0).toUpperCase() + j.error.slice(1) + '.' : 'The link could not be made.' };
  return { id: j.id, url: shortUrl(origin, j.id) };
}

// an id -> the '#share=...' text to open, or { error }
export async function loadShort(id, { fetchFn = fetch } = {}) {
  let r;
  try { r = await fetchFn('/api/short/' + encodeURIComponent(id)); } catch { return { error: 'Could not reach the server to open this short link.' }; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || typeof j.data !== 'string') return { error: j.error ? j.error.charAt(0).toUpperCase() + j.error.slice(1) + '.' : 'This short link could not be opened.' };
  return { fragment: SHARE_PREFIX + j.data };
}
