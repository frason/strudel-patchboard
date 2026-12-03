// Pages Function: the admin page's calls go to the rooms Worker through the service binding ROOMS (see functions/api/room.js). The Worker checks the password.
export const onRequest = ({ request, env }) => (env.ROOMS ? env.ROOMS.fetch(request) : new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers: { 'content-type': 'application/json; charset=utf-8' } }));
