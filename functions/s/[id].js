// Pages Function: /s/<id> serves the app itself, with the address kept as it is. The page reads the id from the path, fetches /api/short/<id>, and asks before opening
// anything (src/main.js openShortLink). Only GET and HEAD; everything else is refused.
export const onRequest = async ({ request, env }) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('use GET', { status: 405 });
  const res = await env.ASSETS.fetch(new Request(new URL('/', request.url), { method: request.method, headers: request.headers }));
  const out = new Response(res.body, res);
  out.headers.set('cache-control', 'no-cache');
  out.headers.set('x-robots-tag', 'noindex');   // a person's board link is not something for a search engine
  return out;
};
