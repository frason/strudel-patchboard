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
