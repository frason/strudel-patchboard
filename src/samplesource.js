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
// A spec hash names a reference, not the bytes: a branch can return different bytes later. The hash is computed here, synchronously, because the compiler is synchronous.
const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
export function sha256Hex(text) {
  const msg = new TextEncoder().encode(text), len = msg.length, total = (((len + 9 + 63) >> 6) << 6), buf = new Uint8Array(total);
  buf.set(msg); buf[len] = 0x80;
  const dv = new DataView(buf.buffer); dv.setUint32(total - 8, Math.floor((len * 8) / 0x100000000)); dv.setUint32(total - 4, (len * 8) >>> 0);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]), w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) { const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0; }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25), ch = (e & f) ^ (~e & g), t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22), mj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + mj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return [...H].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
export function sampleNameSync(spec) {
  const p = parseSampleSpec(spec);
  return p.ok ? 'pbsrc_' + sha256Hex(p.canonical) : null;
}
export const sampleName = async (spec) => sampleNameSync(spec);
export const isSampleName = (s) => typeof s === 'string' && /^pbsrc_[0-9a-f]{64}$/.test(s);

// A web address the person pastes (a GitHub page link or a raw link) as the one reference the parser accepts. Only exact, plain forms:
//   https://github.com/OWNER/REPO/blob/REF/PATH   (also /raw/REF/PATH, and the ?raw=true GitHub adds)
//   https://raw.githubusercontent.com/OWNER/REPO/REF/PATH
// A branch with a slash in its name cannot be told apart from the path in such a link, so only a one-part REF works. Nothing is fetched here.
export function specFromUrl(text) {
  const t = String(text || '').trim();
  if (!t) return { ok: false, why: 'paste an address first' };
  if (t.startsWith('github:')) {
    // github:OWNER/REPO/blob/REF/PATH (what the website's page links look like with the scheme swapped): in a box that wants a file, a pack with a branch called blob or raw makes no sense, so it is read as the file link it is
    const q = t.slice(7).split('/');
    if (q.length >= 5 && (q[2] === 'blob' || q[2] === 'raw') && !t.includes('@')) { const p = parseSampleSpec(`github:${q[0]}/${q[1]}@${q[3]}/${q.slice(4).join('/')}`); return p.ok ? { ok: true, spec: p.canonical } : { ok: false, why: p.why }; }
    const p = parseSampleSpec(t); return p.ok ? { ok: true, spec: p.canonical } : { ok: false, why: p.why };
  }
  let u;
  try { u = new URL(t); } catch { return { ok: false, why: 'that is not a web address or a github: reference' }; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) return { ok: false, why: 'only plain https addresses are accepted' };
  if (u.search && u.search !== '?raw=true') return { ok: false, why: 'the address has extra parts after a ?' };
  const segs = u.pathname.split('/').slice(1);
  let owner, repo, ref, path;
  if (u.hostname === 'github.com' && (segs[2] === 'blob' || segs[2] === 'raw')) [owner, repo, , ref, ...path] = segs;
  else if (u.hostname === 'raw.githubusercontent.com' && !u.search) [owner, repo, ref, ...path] = segs;
  else return { ok: false, why: 'only github.com file links and raw.githubusercontent.com links are accepted' };
  if (!owner || !repo || !ref || !path?.length) return { ok: false, why: 'the address does not name a file in a repository' };
  const spec = `github:${owner}/${repo}@${ref}/${path.join('/')}`, p = parseSampleSpec(spec);
  return p.ok ? { ok: true, spec: p.canonical } : { ok: false, why: p.why };
}

// ---- WAV header preflight (step 2) ----
// Read ONLY the header, before anything is decoded or allocated, and refuse a file whose decoded audio could pass the caps. Decoding cannot be cancelled once
// started (0013 F2: a 15,785-byte FLAC decoded to 34.5 MB), which is why the first version takes WAV only: the header states the length.
export const WAV_LIMITS = { bytes: 5 * 1024 * 1024, seconds: 60, decodedBytes: 30 * 1024 * 1024, channels: 2, contextRate: 96000 };   // proposals, accepted in D30
// Decoded memory is estimated as the browser would hold it: 32-bit floats per channel, resampled to the audio context rate. `limits.contextRate` is the rate of the context
// that will decode (the manager passes the real one; 96 kHz when it is not known); a device running at 192 kHz holds twice what a 96 kHz estimate says (0015 F2).
export function wavPreflight(bytes, limits = WAV_LIMITS) {
  const fail = (why) => ({ ok: false, why });
  if (!(bytes instanceof Uint8Array)) return fail('not a byte array');
  if (bytes.length > limits.bytes) return fail('the file is larger than ' + Math.round(limits.bytes / 1048576) + ' MB');
  if (bytes.length < 44) return fail('too short to be a WAV file');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), tag = (o) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return fail('not a RIFF/WAVE file');
  let pos = 12, fmt = null, dataBytes = null;
  // The WHOLE container is read, not just up to the first data chunk: a second format or data chunk could make a decoder play something other than what was judged
  // (0015 F1: a 1.4 MB file with a 0.01 s chunk and then a 90 s one decoded to 34.5 MB). More than one of either is refused, and so is a chunk that runs past the end
  // of the file (except the last audio chunk, which streamed files leave over-long: only the bytes present count).
  while (pos + 8 <= bytes.length) {
    const id = tag(pos), size = dv.getUint32(pos + 4, true), body = pos + 8;
    if (id === 'fmt ') {
      if (fmt) return fail('the file has more than one format chunk');
      if (size < 16 || body + 16 > bytes.length) return fail('the format chunk is damaged');
      let format = dv.getUint16(body, true);
      if (format === 0xfffe) { if (size < 40 || body + 26 > bytes.length) return fail('the format chunk is damaged'); format = dv.getUint16(body + 24, true); }   // extensible: the sub-format says PCM or float
      fmt = { format, channels: dv.getUint16(body + 2, true), rate: dv.getUint32(body + 4, true), blockAlign: dv.getUint16(body + 12, true), bits: dv.getUint16(body + 14, true) };
    } else if (id === 'data') {
      if (dataBytes !== null) return fail('the file has more than one audio chunk');
      if (!fmt) return fail('the format chunk must come before the audio');
      dataBytes = Math.min(size, bytes.length - body);   // a size larger than the file (streamed WAVs) counts only what is there
      if (size > bytes.length - body) break;             // and nothing can follow it
    } else if (body + size > bytes.length) return fail('a chunk runs past the end of the file');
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

export function createSourceManager({ fetch: fetchFn, decode, register, unregister = () => {}, storage = null, limits = MANAGER_LIMITS, rate = null } = {}) {
  const entries = new Map();          // canonical -> { spec, state, why, gen, abort, name, bytes, decodedBytes, used }
  const names = new Map();            // registered name -> canonical (the registry owns names: a name never changes meaning)
  let boardBytes = 0, tick = 0, decodeChain = Promise.resolve(), decoding = 0, maxDecoding = 0;
  const subs = new Set(), emit = () => { for (const f of subs) { try { f(); } catch { /* a listener must not break loading */ } } };
  const store = storage || (() => { try { return globalThis.localStorage; } catch { return null; } })();

  const remembered = () => { try { const a = JSON.parse(store?.getItem(APPROVED_KEY) || '[]'); return Array.isArray(a) ? a.filter((x) => parseSampleSpec(x).ok && parseSampleSpec(x).pinned).slice(0, limits.remembered) : []; } catch { return []; } };
  const remember = (canonical) => { try { const all = [...new Set([...remembered(), canonical])].slice(-limits.remembered); store?.setItem(APPROVED_KEY, JSON.stringify(all)); } catch { /* private mode: allowed for this visit only */ } };
  const forgetApproval = (canonical) => { try { store?.setItem(APPROVED_KEY, JSON.stringify(remembered().filter((x) => x !== canonical))); } catch { /* ignore */ } };
  const view = (e) => ({ state: e.state, why: e.why || '', name: e.name || null, bytes: e.bytes || 0, decodedBytes: e.decodedBytes || 0, pinned: e.spec.pinned, identity: e.spec.identity, canonical: e.spec.canonical });
  const resident = () => [...entries.values()].filter((e) => e.state === 'ready').reduce((a, e) => a + e.decodedBytes + (e.extra || 0), 0);   // a reversed copy counts too (0015 F3)
  const liveRate = () => { try { const r = Number(rate?.()); return Number.isFinite(r) && r >= 8000 && r <= 384000 ? r : limits.contextRate; } catch { return limits.contextRate; } };

  function drop(e, keepState) {   // forget everything this entry holds: cancel the work, free the byte counters, unregister the sound
    e.gen++;
    try { e.abort?.abort(); } catch { /* already finished */ }
    e.abort = null;
    if (e.counted) { boardBytes -= e.counted; e.counted = 0; }
    if (e.name && names.get(e.name) === e.spec.canonical) { names.delete(e.name); try { unregister(e.name); } catch { /* ignore */ } }
    e.name = null; e.decodedBytes = 0; e.bytes = 0; e.extra = 0;
    if (!keepState) e.state = 'new';
  }
  function evict(except, more = 0) {   // the resident decoded budget (plus `more` about to be added): least recently used ready sources go first
    while (resident() + more > limits.residentBytes) {
      const victim = [...entries.values()].filter((e) => e.state === 'ready' && e !== except).sort((a, b) => a.used - b.used)[0];
      if (!victim) return false;
      drop(victim, true); victim.state = 'new'; victim.why = 'Released to make room for another sound; allow it again to reload.'; emit();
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
    e.state = 'loading'; e.why = ''; e.abort = new AbortController(); emit();
    const fail = (why) => { if (stale()) return view(e); drop(e, true); e.state = 'error'; e.why = why; emit(); return view(e); };
    if ([...entries.values()].filter((x) => x !== e && ['loading', 'ready'].includes(x.state)).length >= limits.files) return fail('A board can use at most ' + limits.files + ' downloaded sounds.');
    let bytes;
    try {
      const res = await fetchFn(e.spec.url, { redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'default', signal: e.abort.signal });
      if (stale()) return view(e);
      if (!res || !res.ok) return fail('GitHub did not give the file (' + (res?.status ?? 'no answer') + ').');
      bytes = await readBounded(e, res);
    } catch (err) { return fail(stale() ? '' : 'Could not download: ' + (err?.message || 'failed') + '.'); }
    if (stale()) return view(e);
    const pre = wavPreflight(bytes, { ...limits, contextRate: liveRate() });
    if (!pre.ok) return fail('This file cannot be used: ' + pre.why + '.');
    e.bytes = bytes.byteLength;
    // One whole admission at a time: making room, decoding, naming, counting and registering are ONE step of the queue, so the next file's room is judged only after this
    // one is ready and counted. (Serializing only the decoder call let a second file make room while the first one's buffer already existed but was not yet counted: two
    // 23 MB files reached 46 MB under a 40 MiB cap, 0018 F5.) A late result is dropped.
    const admit = async () => {
      if (stale()) return view(e);
      if (!evict(e, pre.decodedBytes)) return fail('Not enough room for this sound once decoded.');   // room is made BEFORE the allocation, not after it (0015 F3)
      decoding++; maxDecoding = Math.max(maxDecoding, decoding);
      let decoded;
      try { decoded = await decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), pre); } catch (err) { return fail('Could not decode: ' + (err?.message || 'failed') + '.'); } finally { decoding--; }
      if (stale() || decoded === null) return view(e);
      const name = await sampleName(e.spec.canonical);
      if (stale()) return view(e);
      if (names.has(name) && names.get(name) !== e.spec.canonical) return fail('That sound name is already used for a different file.');
      e.decodedBytes = Number(decoded?.bytes) || pre.decodedBytes;
      // the backstop: what the decoder really made, checked against the caps (the header check above is what protects the allocation; this catches a decoder that disagreed)
      if (e.decodedBytes > limits.decodedBytes || (Number(decoded?.seconds) || 0) > limits.seconds) return fail('This file decoded to more audio than a sound may use.');
      e.state = 'ready'; e.used = ++tick;
      if (!evict(e)) return fail('Not enough room for this sound once decoded.');
      names.set(name, e.spec.canonical);
      try { await register(name, decoded, e.spec.canonical); } catch (err) { names.delete(name); return fail('Could not register the sound: ' + (err?.message || 'failed') + '.'); }
      if (stale()) { names.delete(name); try { unregister(name); } catch { /* ignore */ } return view(e); }
      e.name = name; e.why = ''; emit();
      return view(e);
    };
    const done = decodeChain.then(admit);
    decodeChain = done.catch(() => {});
    return done;
  }

  const entry = (spec) => { const p = parseSampleSpec(spec); if (!p.ok) return null; if (!entries.has(p.canonical)) entries.set(p.canonical, { spec: p, state: 'new', why: '', gen: 0, abort: null, name: null, bytes: 0, decodedBytes: 0, counted: 0, used: 0 }); return entries.get(p.canonical); };

  // A sound that wants a second copy of its audio (a reversed one) asks first: the copy counts against the same resident budget, other sounds are released to make
  // room, and when there is still no room the answer is false and the copy must not be made (0015 F3). Asked once per sound; the copy goes when the sound does.
  function reserveExtra(name, bytes) {
    const e = entries.get(names.get(name));
    if (!e || e.state !== 'ready') return false;
    if (e.extra) return true;
    if (!evict(e, bytes)) return false;
    e.extra = bytes; return true;
  }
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
    decline(spec) { const e = entry(spec); if (!e) return; drop(e, true); e.state = 'declined'; e.why = 'Not allowed.'; forgetApproval(e.spec.canonical); emit(); return view(e); },
    // The board changed or the module was edited: cancel anything running and free what it held (no approval is touched).
    release(spec) { const e = entry(spec); if (!e) return; const was = e.state; drop(e); e.why = ''; if (was !== 'new') emit(); return view(e); },
    releaseAll() { for (const e of entries.values()) drop(e); emit(); },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    specs() { return [...entries.keys()]; },
    reserveExtra,
    stats() { return { boardBytes, residentBytes: resident(), maxDecoding, names: [...names.keys()], remembered: remembered() }; },
  };
}
