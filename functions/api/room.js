// Pages Function: makes a room. Forwards to the rooms Worker through the service binding ROOMS (set in the Pages project: Settings > Bindings > Service binding, name ROOMS).
// Without the binding the site still works and rooms answer "not set up".
export const onRequest = ({ request, env }) => (env.ROOMS ? env.ROOMS.fetch(request) : new Response(JSON.stringify({ error: 'rooms are not set up on this site yet' }), { status: 503, headers: { 'content-type': 'application/json; charset=utf-8' } }));
