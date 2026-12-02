// Pages Function: joining a room (a WebSocket) goes to the rooms Worker through the service binding ROOMS. See functions/api/room.js.
export const onRequest = ({ request, env }) => (env.ROOMS ? env.ROOMS.fetch(request) : new Response(JSON.stringify({ error: 'rooms are not set up on this site yet' }), { status: 503, headers: { 'content-type': 'application/json; charset=utf-8' } }));
