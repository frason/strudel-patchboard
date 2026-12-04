// Public settings for rooms. The Turnstile SITE key is meant to be public (it is in the page); the matching secret key lives only on the Worker (TURNSTILE_SECRET).
// Empty: no check is shown and the page sends none (the Worker then must have no secret either, or it will refuse every new room).
export const TURNSTILE_SITE_KEY = '0x4AAAAAAGe74V3ipeRmDj6_';
