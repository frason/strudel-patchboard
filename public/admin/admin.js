// The operator's page for the rooms server. The token lives only in this tab (sessionStorage) and goes in the x-admin-token header; nothing here ever sees a room's keys or board.
(() => {
  const $ = (id) => document.getElementById(id);
  const mem = { token: '' };
  const store = { get() { try { return sessionStorage.getItem('pb.admin') || ''; } catch { return ''; } }, set(v) { try { v ? sessionStorage.setItem('pb.admin', v) : sessionStorage.removeItem('pb.admin'); } catch { /* private window */ } } };
  let timer = null, last = null;
  const ago = (t) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 90 ? s + ' s ago' : s < 5400 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; };
  const kb = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1000)) + ' KB');
  const num = (n) => Number(n).toLocaleString();
  async function call(path, body) {
    const r = await fetch('/api/admin/' + path, { method: body ? 'POST' : 'GET', headers: { 'x-admin-token': mem.token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'that did not work'), { status: r.status });
    return j;
  }
  const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); } for (const k of kids) e.append(k); return e; };
  function gauge(label, value, sub, frac) { const c = el('div', { class: 'card' }, el('span', {}, label), el('b', {}, value), el('span', {}, sub)); if (frac !== undefined) c.append(el('div', { class: 'meter' + (frac >= 0.9 ? ' hot' : '') }, el('i', { style: 'width:' + Math.min(100, Math.round(frac * 100)) + '%' }))); return c; }
  function paint(s) {
    last = s;
    $('stamp').textContent = 'UTC day ' + s.day + ', updated ' + new Date().toLocaleTimeString();
    $('gauges').replaceChildren(
      gauge('Free allowance used today', Math.round(s.used * 100) + '%', 'new rooms are refused at ' + Math.round(s.refuseAt * 100) + '%', s.used),
      gauge('People in rooms', num(s.people), num(s.rooms.length) + (s.rooms.length === 1 ? ' room' : ' rooms') + ' reporting'),
      gauge('Requests counted', num(s.requests), 'of 100,000 a day, plus ' + num(s.messages) + ' socket messages (20 count as 1)'),
      gauge('Room time', Math.round(s.seconds / 3600 * 10) / 10 + ' h', 'about 28 hours of continuous use fills the day'),
      gauge('Addresses seen', num(s.addresses), s.overflow ? num(s.overflow) + ' in the shared bucket' : 'creating rooms today'));
    const pause = $('pause'), kill = $('killall');
    pause.textContent = s.paused ? 'Allow new rooms again' : 'Pause new rooms'; pause.className = s.paused ? '' : 'ghost';
    kill.textContent = s.killAll ? 'Turn rooms back on' : 'Close every room'; kill.className = s.killAll ? '' : 'danger';
    const body = $('rooms'); body.replaceChildren();
    for (const r of s.rooms) {
      const closed = !!r.rule, row = el('tr', {}, el('td', {}, el('code', {}, r.id.slice(0, 8))), el('td', {}, String(r.people)), el('td', {}, ago(r.created)), el('td', {}, ago(r.seen)), el('td', {}, kb(r.bytes)),
        el('td', {}, el('span', { class: 'tag' + (closed ? ' closed' : '') }, closed ? (r.rule === 'delete' ? 'being deleted' : 'closed') : 'open')));
      const act = el('td', { class: 'act' });
      act.append(closed ? el('button', { class: 'ghost', onclick: () => run('room', { id: r.id, action: 'open' }) }, 'Reopen') : el('button', { class: 'ghost', onclick: () => ask('Close room ' + r.id.slice(0, 8) + '? Everyone in it is sent out.', () => run('room', { id: r.id, action: 'close' })) }, 'Close'),
        el('button', { class: 'danger', onclick: () => ask('Delete room ' + r.id.slice(0, 8) + '? Its board is removed and this cannot be undone.', () => run('room', { id: r.id, action: 'delete' })) }, 'Delete'));
      row.append(act); body.append(row);
    }
    $('empty').hidden = s.rooms.length > 0;
  }
  const ask = (text, f) => { if (confirm(text)) f(); };
  async function run(path, body) { try { await call(path, body); await load(); } catch (e) { fail(e); } }
  function fail(e) { if (e.status === 401 || e.status === 429) { signOut(); $('loginmsg').textContent = e.message; } else alert(e.message); }
  // short links (D135): a list with counts, a name to give, a link to remove. Never the boards.
  async function paintLinks() {
    let j;
    try { j = await call('links'); } catch (e) { if (e.status === 503) { $('linksum').textContent = 'Short links are not set up: the Worker has no database bound (see worker/schema.sql).'; $('linktable').hidden = true; $('linksempty').hidden = true; return; } throw e; }
    $('linksum').textContent = num(j.total) + ' of ' + num(j.maxRows) + ' links, ' + kb(j.bytes) + ' stored, opened ' + num(j.opens) + ' times.';
    const body = $('links'); body.replaceChildren();
    for (const l of j.links) {
      const link = l.gone ? el('span', { class: 'tag closed' }, 'removed ' + l.id) : el('a', { href: '/s/' + (l.alias || l.id), target: '_blank', rel: 'noopener' }, '/s/' + l.id);
      const act = el('td', { class: 'act' });
      if (!l.gone) act.append(
        el('button', { class: 'ghost', onclick: () => { const a = prompt('A name for ' + l.id + ' (2 to 32 letters, digits or hyphens; empty clears it):', l.alias || ''); if (a !== null) run('linkname', { id: l.id, alias: a }); } }, 'Name'),
        el('button', { class: 'danger', onclick: () => ask('Remove link ' + l.id + '? Its board is emptied and cannot come back, and the same board cannot be linked again.', () => run('linkdel', { id: l.id })) }, 'Remove'));
      body.append(el('tr', {}, el('td', {}, link), el('td', {}, l.alias || ''), el('td', {}, ago(l.created)), el('td', {}, num(l.opened)), el('td', {}, l.last_opened ? ago(l.last_opened) : ''), el('td', {}, l.gone ? '' : kb(l.bytes)), act));
    }
    $('linktable').hidden = !j.links.length; $('linksempty').hidden = j.links.length > 0;
  }
  async function load() { paint(await call('state')); await paintLinks(); }
  function signOut() { clearInterval(timer); mem.token = ''; store.set(''); $('panel').hidden = true; $('login').hidden = false; $('token').value = ''; }
  async function signIn(token) {
    mem.token = token; $('loginmsg').textContent = '';
    try { await load(); } catch (e) { mem.token = ''; store.set(''); $('loginmsg').textContent = e.status === 404 ? 'The admin page is not switched on for this site.' : e.message; return; }
    store.set(token); $('login').hidden = true; $('panel').hidden = false; $('token').value = '';
    clearInterval(timer); timer = setInterval(() => load().catch(fail), 15000);
  }
  $('login').addEventListener('submit', (e) => { e.preventDefault(); const t = $('token').value.trim(); if (t) signIn(t); });
  $('refresh').addEventListener('click', () => load().catch(fail));
  $('signout').addEventListener('click', signOut);
  $('pause').addEventListener('click', () => run('pause', { on: !(last && last.paused) }));
  $('killall').addEventListener('click', () => { const on = !(last && last.killAll); if (!on) return run('killall', { on }); ask('Close every room now? Everyone is sent out and nobody can join until you turn rooms back on.', () => run('killall', { on })); });
  const saved = store.get(); if (saved) signIn(saved);
})();
