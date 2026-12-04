// Cloudflare Turnstile in the start-a-room dialog: loaded only when the dialog opens and only when a site key is set (src/roomconfig.js).
// mount(container, onChange) returns { token(), reset(), remove() }; onChange is called with the token, or '' when it expired or failed.
import { TURNSTILE_SITE_KEY } from './roomconfig.js';

export const turnstileOn = () => !!TURNSTILE_SITE_KEY;
let loading = null;
function load() {
  if (globalThis.turnstile) return Promise.resolve(globalThis.turnstile);
  if (!loading) loading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true;
    s.onload = () => (globalThis.turnstile ? resolve(globalThis.turnstile) : reject(new Error('no turnstile')));
    s.onerror = () => { loading = null; reject(new Error('could not load')); };
    document.head.append(s);
  });
  return loading;
}
export function mountTurnstile(container, onChange = () => {}) {
  let id = null, token = '', dead = false;
  const set = (t) => { token = t || ''; try { onChange(token); } catch { /* the screen */ } };
  const ready = load().then((t) => { if (dead) return; id = t.render(container, { sitekey: TURNSTILE_SITE_KEY, callback: (x) => set(x), 'expired-callback': () => set(''), 'error-callback': () => set(''), theme: 'auto' }); }).catch(() => set(''));
  return {
    token: () => token,
    reset: () => { set(''); ready.then(() => { try { if (id !== null) globalThis.turnstile.reset(id); } catch { /* gone */ } }); },
    remove: () => { dead = true; ready.then(() => { try { if (id !== null) globalThis.turnstile.remove(id); } catch { /* gone */ } }); },
    failed: () => ready.then(() => id === null),
  };
}
