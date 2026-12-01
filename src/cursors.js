// Rooms (G2), other people's pointers drawn on the board. The drawing and the pointer capture only: who is here is src/presence.js, and how
// messages travel is a `transport` handed in. Today the only transport is `fakeRoomTransport`, two tabs of the same browser talking over a
// BroadcastChannel, so the experience can be tried on one computer before any server exists (docs/design-rooms-experience.md section 12).
// Only a name and a position ever cross: no board, no files, no settings.
import { createPeers, createLimiter, cleanName, cleanRole } from './presence.js';

export function fakeRoomTransport(room = 'strudel-patchboard-fake-room') {
  if (typeof BroadcastChannel === 'undefined') return null;
  const ch = new BroadcastChannel(room);
  return { send: (m) => ch.postMessage(m), onmessage: (fn) => { ch.addEventListener('message', (e) => fn(e.data)); }, close: () => ch.close() };
}

export function startCursors({ board, transport, name, role = 'edit', onChange = () => {}, now = () => Date.now(), raf = (f) => requestAnimationFrame(f) }) {
  if (!transport) return null;
  const me = 'p' + Math.random().toString(36).slice(2, 10);
  const myName = cleanName(name), myRole = cleanRole(role);
  const peers = createPeers({ now }), limiter = createLimiter({ now });
  const layer = document.createElement('div');
  layer.className = 'cursors';
  layer.setAttribute('aria-hidden', 'true');
  board.world.append(layer);
  const els = new Map();   // id -> element

  const say = (m) => { try { transport.send({ ...m, from: me }); } catch { /* a closed channel: nothing to tell */ } };
  transport.onmessage((m) => {
    if (!m || typeof m !== 'object' || typeof m.from !== 'string' || m.from === me) return;
    if (m.t === 'hello') { const known = peers.all().some((p) => p.id === m.from); peers.join(m.from, m.name, m.role); if (!known) say({ t: 'hello', name: myName, role: myRole }); onChange(); }   // a newcomer learns of us by our answer
    else if (m.t === 'move') { if (!peers.all().some((p) => p.id === m.from)) { peers.join(m.from, m.name ?? 'Guest', m.role); say({ t: 'hello', name: myName, role: myRole }); onChange(); } peers.move(m.from, m.p); }
    else if (m.t === 'bye') { peers.leave(m.from); onChange(); }
  });

  const onMove = (e) => {
    const w = board.toWorld(e.clientX, e.clientY);
    const p = { x: Math.round(w.x * 10) / 10, y: Math.round(w.y * 10) / 10, editing: null };
    if (limiter.take(p)) say({ t: 'move', name: myName, p });
  };
  board.root.addEventListener('pointermove', onMove, { passive: true });
  const bye = () => say({ t: 'bye' });
  window.addEventListener('pagehide', bye);
  say({ t: 'hello', name: myName, role: myRole });

  let alive = true;
  const draw = () => {
    if (!alive) return;
    const seen = new Set();
    for (const c of peers.visible()) {
      seen.add(c.id);
      let el = els.get(c.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'cursor';
        el.innerHTML = '<svg width="16" height="20" viewBox="0 0 16 20"><path d="M1 1 L1 15 L5 11.5 L8 18 L10.5 17 L7.6 10.6 L13 10.6 Z" fill="currentColor" stroke="#0b0e12" stroke-width="1.2" stroke-linejoin="round"/></svg><span class="cursor-name"></span>';
        layer.append(el); els.set(c.id, el);
      }
      el.style.setProperty('--c', c.color);
      el.style.opacity = String(c.alpha);
      el.style.transform = `translate(${c.x}px,${c.y}px) scale(${1 / board.view.z})`;   // the flag keeps its size however far the board is zoomed
      const label = el.querySelector('.cursor-name');
      if (label.textContent !== c.name) label.textContent = c.name;
    }
    for (const [id, el] of els) if (!seen.has(id)) { el.remove(); els.delete(id); }
    raf(draw);
  };
  raf(draw);

  return {
    me, peers, name: myName, role: myRole,
    stop() { alive = false; bye(); board.root.removeEventListener('pointermove', onMove); window.removeEventListener('pagehide', bye); layer.remove(); transport.close?.(); },
  };
}
