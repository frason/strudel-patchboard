// Pages Function: reads a short link's board text, through the service binding ROOMS (see functions/api/short.js).
export const onRequest = ({ request, env }) => (env.ROOMS ? env.ROOMS.fetch(request) : new Response(JSON.stringify({ error: 'short links are not set up on this site yet' }), { status: 503, headers: { 'content-type': 'application/json; charset=utf-8' } }));
