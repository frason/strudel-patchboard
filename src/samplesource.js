// Sample Source (Feature H), step 1: the ONE parser for a GitHub audio-file reference. The importer, checkBoard and the engine entry point must all call
// parseSampleSpec, so they cannot disagree about what a spec means. Design: docs/design-sample-source.md (revision 2, owner answers in D30).
//
//   github:OWNER/REPO@REF/PATH/TO/FILE.wav
//
// Nothing here fetches anything. It only decides whether a string is acceptable and builds the one address that would be fetched.
const PART = /^[A-Za-z0-9_.-]+$/;
const HEX40 = /^[0-9a-f]{40}$/;
export const SPEC_LIMITS = { owner: 39, repo: 100, ref: 60, segment: 60, segments: 6, total: 300 };
export const SAMPLE_EXT = ['wav'];   // WAV only in the first version (D30): the header gives the decoded size before any decoding

const no = (why) => ({ ok: false, why });
const bad = (s) => !s || /^\.+$/.test(s) || s.endsWith('.') || !PART.test(s);   // empty, ".", "..", a trailing dot, or any character outside the list

export function parseSampleSpec(spec) {
  if (typeof spec !== 'string') return no('the reference is not text');
  if (spec.length > SPEC_LIMITS.total) return no('the reference is too long');
  if (!spec.startsWith('github:')) return no('only github: references are accepted');
  const parts = spec.slice(7).split('/');
  if (parts.length < 3) return no('expected github:OWNER/REPO@REF/PATH/FILE.wav');
  const [owner, repoRef, ...path] = parts;
  const at = repoRef.split('@');
  if (at.length !== 2) return no('the repository must be followed by exactly one @REF');
  const [repo, ref] = at;
  if (bad(owner) || owner.length > SPEC_LIMITS.owner) return no('the owner name is not acceptable');
  if (bad(repo) || repo.length > SPEC_LIMITS.repo) return no('the repository name is not acceptable');
  if (bad(ref) || ref.length > SPEC_LIMITS.ref) return no('the branch, tag or commit is not acceptable');
  if (!path.length || path.length > SPEC_LIMITS.segments) return no('the file path must have 1 to ' + SPEC_LIMITS.segments + ' parts');
  if (path.some((x) => bad(x) || x.length > SPEC_LIMITS.segment)) return no('the file path has a part that is not acceptable');
  const file = path[path.length - 1], ext = file.includes('.') ? file.slice(file.lastIndexOf('.') + 1).toLowerCase() : '';
  if (!SAMPLE_EXT.includes(ext)) return no('only .wav files are accepted for now');
  const expected = `/${owner}/${repo}/${ref}/${path.join('/')}`;
  let u;
  try { u = new URL('https://raw.githubusercontent.com' + expected); } catch { return no('the address could not be built'); }
  // The browser normalises dot parts, percent codes and the like; the built address must be exactly the one the pieces name.
  if (u.origin !== 'https://raw.githubusercontent.com' || u.pathname !== expected || u.username || u.password || u.search || u.hash) return no('the address does not match the reference');
  return { ok: true, owner, repo, ref, path: path.join('/'), canonical: `github:${owner}/${repo}@${ref}/${path.join('/')}`, url: u.href, pinned: HEX40.test(ref), identity: `${owner}/${repo}` };
}

// The name the compiled code uses for this file: pbsrc_ plus the full SHA-256 of the canonical spec (64 hex characters; 8 collided in Codex's test, 0013 F3).
// A spec hash names a reference, not the bytes: a branch can return different bytes later.
export async function sampleName(spec) {
  const p = parseSampleSpec(spec);
  if (!p.ok) return null;
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(p.canonical)));
  return 'pbsrc_' + [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const isSampleName = (s) => typeof s === 'string' && /^pbsrc_[0-9a-f]{64}$/.test(s);

// ---- WAV header preflight (step 2) ----
// Read ONLY the header, before anything is decoded or allocated, and refuse a file whose decoded audio could pass the caps. Decoding cannot be cancelled once
// started (0013 F2: a 15,785-byte FLAC decoded to 34.5 MB), which is why the first version takes WAV only: the header states the length.
export const WAV_LIMITS = { bytes: 5 * 1024 * 1024, seconds: 60, decodedBytes: 30 * 1024 * 1024, channels: 2, contextRate: 96000 };   // proposals, accepted in D30
// Decoded memory is estimated as the browser would hold it: 32-bit floats per channel, resampled to the audio context rate (worst case 96 kHz).
export function wavPreflight(bytes, limits = WAV_LIMITS) {
  const fail = (why) => ({ ok: false, why });
  if (!(bytes instanceof Uint8Array)) return fail('not a byte array');
  if (bytes.length > limits.bytes) return fail('the file is larger than ' + Math.round(limits.bytes / 1048576) + ' MB');
  if (bytes.length < 44) return fail('too short to be a WAV file');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), tag = (o) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return fail('not a RIFF/WAVE file');
  let pos = 12, fmt = null, dataBytes = null;
  while (pos + 8 <= bytes.length && dataBytes === null) {
    const id = tag(pos), size = dv.getUint32(pos + 4, true), body = pos + 8;
    if (id === 'fmt ') {
      if (size < 16 || body + 16 > bytes.length) return fail('the format chunk is damaged');
      let format = dv.getUint16(body, true);
      if (format === 0xfffe) { if (size < 40 || body + 26 > bytes.length) return fail('the format chunk is damaged'); format = dv.getUint16(body + 24, true); }   // extensible: the sub-format says PCM or float
      fmt = { format, channels: dv.getUint16(body + 2, true), rate: dv.getUint32(body + 4, true), blockAlign: dv.getUint16(body + 12, true), bits: dv.getUint16(body + 14, true) };
    } else if (id === 'data') dataBytes = Math.min(size, bytes.length - body);   // a size larger than the file (streamed WAVs) counts only what is there
    pos = body + size + (size & 1);
    if (pos > 0xffffffff) break;
  }
  if (!fmt) return fail('no format chunk before the audio');
  if (dataBytes === null) return fail('no audio chunk');
  if (![1, 3].includes(fmt.format)) return fail('only uncompressed PCM or float WAV files are accepted');
  if (![8, 16, 24, 32].includes(fmt.bits) || (fmt.format === 3 && fmt.bits !== 32)) return fail('an unsupported sample size');
  if (fmt.channels < 1 || fmt.channels > limits.channels) return fail('only mono or stereo files are accepted');
  if (fmt.rate < 3000 || fmt.rate > 192000) return fail('an unsupported sample rate');
  if (fmt.blockAlign !== fmt.channels * (fmt.bits >> 3)) return fail('the format chunk does not add up');
  const frames = Math.floor(dataBytes / fmt.blockAlign), seconds = frames / fmt.rate;
  if (!frames) return fail('the file has no audio');
  if (seconds > limits.seconds) return fail('longer than ' + limits.seconds + ' seconds');
  const decodedBytes = Math.ceil(seconds * limits.contextRate) * fmt.channels * 4;
  if (decodedBytes > limits.decodedBytes) return fail('would use more than ' + Math.round(limits.decodedBytes / 1048576) + ' MB of memory once decoded');
  return { ok: true, channels: fmt.channels, rate: fmt.rate, bits: fmt.bits, frames, seconds, decodedBytes };
}

// ---- Source manager (step 3) ----
// ONE object owns the whole path for each canonical spec: consent, bounded fetch, header preflight, one-at-a-time decode, registration. There is no second route: the
// address is never handed to a general sample loader. Everything outside (fetch, decode, register, storage) is passed in, so this file runs in Node tests and the
// browser wiring (a later step) only supplies the real ones.
//
// States: new (nothing happens; the module says "Not downloaded. Allow github.com/OWNER/REPO?"), loading, ready, declined, error.
// Consent rules (design section 4): a module the person adds or edits themselves (origin 'own') is allowed by that act. A module that ARRIVES (link, file, library,
// import, undo, AI) is new, whatever the board says: permission is never read from board data. The only thing that lets an arriving spec load is this browser's own earlier
// approval of the exact same commit-pinned spec, kept in storage (up to 24). A branch or tag spec is never remembered.
export const MANAGER_LIMITS = { ...WAV_LIMITS, files: 4, boardBytes: 12 * 1024 * 1024, residentBytes: 40 * 1024 * 1024, remembered: 24 };
const APPROVED_KEY = 'pb.sampleapproved';

export function createSourceManager({ fetch: fetchFn, decode, register, unregister = () => {}, storage = null, limits = MANAGER_LIMITS } = {}) {
  const entries = new Map();          // canonical -> { spec, state, why, gen, abort, name, bytes, decodedBytes, used }
  const names = new Map();            // registered name -> canonical (the registry owns names: a name never changes meaning)
  let boardBytes = 0, tick = 0, decodeChain = Promise.resolve(), decoding = 0, maxDecoding = 0;
  const store = storage || (() => { try { return globalThis.localStorage; } catch { return null; } })();

  const remembered = () => { try { const a = JSON.parse(store?.getItem(APPROVED_KEY) || '[]'); return Array.isArray(a) ? a.filter((x) => parseSampleSpec(x).ok && parseSampleSpec(x).pinned).slice(0, limits.remembered) : []; } catch { return []; } };
  const remember = (canonical) => { try { const all = [...new Set([...remembered(), canonical])].slice(-limits.remembered); store?.setItem(APPROVED_KEY, JSON.stringify(all)); } catch { /* private mode: allowed for this visit only */ } };
  const forgetApproval = (canonical) => { try { store?.setItem(APPROVED_KEY, JSON.stringify(remembered().filter((x) => x !== canonical))); } catch { /* ignore */ } };
  const view = (e) => ({ state: e.state, why: e.why || '', name: e.name || null, bytes: e.bytes || 0, decodedBytes: e.decodedBytes || 0, pinned: e.spec.pinned, identity: e.spec.identity, canonical: e.spec.canonical });
  const resident = () => [...entries.values()].filter((e) => e.state === 'ready').reduce((a, e) => a + e.decodedBytes, 0);

  function drop(e, keepState) {   // forget everything this entry holds: cancel the work, free the byte counters, unregister the sound
    e.gen++;
    try { e.abort?.abort(); } catch { /* already finished */ }
    e.abort = null;
    if (e.counted) { boardBytes -= e.counted; e.counted = 0; }
    if (e.name && names.get(e.name) === e.spec.canonical) { names.delete(e.name); try { unregister(e.name); } catch { /* ignore */ } }
    e.name = null; e.decodedBytes = 0; e.bytes = 0;
    if (!keepState) e.state = 'new';
  }
  function evict(except) {   // the resident decoded budget: least recently used ready sources go first
    while (resident() > limits.residentBytes) {
      const victim = [...entries.values()].filter((e) => e.state === 'ready' && e !== except).sort((a, b) => a.used - b.used)[0];
      if (!victim) return false;
      drop(victim, true); victim.state = 'new'; victim.why = 'Released to make room for another sound; allow it again to reload.';
    }
    return true;
  }

  // A bounded read: counts bytes as they arrive (a length header may be absent or a lie), stops at the per-file cap, and charges the shared board counter.
  async function readBounded(e, response) {
    const chunks = []; let got = 0;
    // a refused file gives back what it held at once, so a parallel download is not refused because of it
    const take = (n) => { if (got + n > limits.bytes) { boardBytes -= e.counted || 0; e.counted = 0; throw new Error('the file is larger than ' + Math.round(limits.bytes / 1048576) + ' MB'); } if (boardBytes + n > limits.boardBytes) { boardBytes -= e.counted || 0; e.counted = 0; throw new Error('this board already uses its share of downloaded audio'); } got += n; boardBytes += n; e.counted = (e.counted || 0) + n; };
    const len = Number(response.headers?.get?.('content-length'));
    if (Number.isFinite(len) && len > limits.bytes) throw new Error('the file is larger than ' + Math.round(limits.bytes / 1048576) + ' MB');
    if (response.body?.getReader) {
      const rd = response.body.getReader();
      for (;;) { const { done, value } = await rd.read(); if (done) break; take(value.byteLength); chunks.push(value); }
    } else { const buf = new Uint8Array(await response.arrayBuffer()); take(buf.byteLength); chunks.push(buf); }
    const out = new Uint8Array(got); let o = 0; for (const c of chunks) { out.set(c, o); o += c.byteLength; }
    return out;
  }

  async function load(e) {
    const gen = ++e.gen, stale = () => e.gen !== gen;
    e.state = 'loading'; e.why = ''; e.abort = new AbortController();
    const fail = (why) => { if (stale()) return view(e); drop(e, true); e.state = 'error'; e.why = why; return view(e); };
    if ([...entries.values()].filter((x) => x !== e && ['loading', 'ready'].includes(x.state)).length >= limits.files) return fail('A board can use at most ' + limits.files + ' downloaded sounds.');
    let bytes;
    try {
      const res = await fetchFn(e.spec.url, { redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'default', signal: e.abort.signal });
      if (stale()) return view(e);
      if (!res || !res.ok) return fail('GitHub did not give the file (' + (res?.status ?? 'no answer') + ').');
      bytes = await readBounded(e, res);
    } catch (err) { return fail(stale() ? '' : 'Could not download: ' + (err?.message || 'failed') + '.'); }
    if (stale()) return view(e);
    const pre = wavPreflight(bytes, limits);
    if (!pre.ok) return fail('This file cannot be used: ' + pre.why + '.');
    e.bytes = bytes.byteLength;
    // one decode at a time, and a late result is dropped
    const run = decodeChain.then(async () => {
      if (stale()) return null;
      decoding++; maxDecoding = Math.max(maxDecoding, decoding);
      try { return await decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), pre); } finally { decoding--; }
    });
    decodeChain = run.catch(() => {});
    let decoded;
    try { decoded = await run; } catch (err) { return fail('Could not decode: ' + (err?.message || 'failed') + '.'); }
    if (stale() || decoded === null) return view(e);
    const name = await sampleName(e.spec.canonical);
    if (stale()) return view(e);
    if (names.has(name) && names.get(name) !== e.spec.canonical) return fail('That sound name is already used for a different file.');
    e.decodedBytes = Number(decoded?.bytes) || pre.decodedBytes;
    e.state = 'ready'; e.used = ++tick;
    if (!evict(e)) return fail('Not enough room for this sound once decoded.');
    names.set(name, e.spec.canonical);
    try { await register(name, decoded, e.spec.canonical); } catch (err) { names.delete(name); return fail('Could not register the sound: ' + (err?.message || 'failed') + '.'); }
    if (stale()) { names.delete(name); try { unregister(name); } catch { /* ignore */ } return view(e); }
    e.name = name; e.why = '';
    return view(e);
  }

  const entry = (spec) => { const p = parseSampleSpec(spec); if (!p.ok) return null; if (!entries.has(p.canonical)) entries.set(p.canonical, { spec: p, state: 'new', why: '', gen: 0, abort: null, name: null, bytes: 0, decodedBytes: 0, counted: 0, used: 0 }); return entries.get(p.canonical); };

  return {
    // What a module shows. Never starts anything.
    status(spec) { const e = entry(spec); return e ? view(e) : { state: 'error', why: parseSampleSpec(spec).why || 'not a valid reference' }; },
    // origin 'own': the person added or confirmed this spec in the module's field. origin 'arrival': it came with a board.
    async request(spec, { origin = 'arrival' } = {}) {
      const e = entry(spec);
      if (!e) return { state: 'error', why: parseSampleSpec(spec).why || 'not a valid reference' };
      if (['loading', 'ready'].includes(e.state)) { e.used = ++tick; return view(e); }
      if (origin === 'own') { if (e.spec.pinned) remember(e.spec.canonical); return load(e); }
      if (e.state === 'declined') return view(e);
      if (e.spec.pinned && remembered().includes(e.spec.canonical)) return load(e);
      e.state = 'new'; e.why = 'Not downloaded. Allow github.com/' + e.spec.identity + '?';
      return view(e);
    },
    // The person said no (or changed their mind): cancel, free, forget the approval, unregister.
    decline(spec) { const e = entry(spec); if (!e) return; drop(e, true); e.state = 'declined'; e.why = 'Not allowed.'; forgetApproval(e.spec.canonical); return view(e); },
    // The board changed or the module was edited: cancel anything running and free what it held (no approval is touched).
    release(spec) { const e = entry(spec); if (!e) return; drop(e); e.why = ''; return view(e); },
    releaseAll() { for (const e of entries.values()) drop(e); },
    stats() { return { boardBytes, residentBytes: resident(), maxDecoding, names: [...names.keys()], remembered: remembered() }; },
  };
}
