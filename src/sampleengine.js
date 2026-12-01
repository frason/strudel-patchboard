// Sample Source (step 4): the real browser parts the source manager (samplesource.js) is given: a fetch that goes nowhere else, a decode that uses the page's audio
// context, and a sound registration that plays OUR decoded buffer. The sound plays through the same envelope, pitch and cut-group steps as Strudel's own sample
// player (this is adapted from superdough's onTriggerSample, AGPL-3.0, the same licence as Strudel and as soundfonts.js), but it never asks the sample loader to fetch
// anything: the buffer was fetched, checked and decoded by the manager, and nothing else can name a different address (the sound name is a hash of the spec).
import { getAudioContext, registerSound, soundMap, getParamADSR, getADSRValues, getPitchEnvelope, getVibratoOscillator, onceEnded, releaseAudioNode, reverseBuffer } from '@strudel/web';
import { createSourceManager, isSampleName, sampleNameSync } from './samplesource.js';
import { pictureOf } from './audiopic.js';

const cutGroups = [];

function playOurs(name, entry, t, value, onended) {
  let { nudge = 0, cut, loop, clip = undefined, speed = 1, duration, begin = 0, end = 1, loopBegin = 0, loopEnd = 1 } = value;
  if (speed === 0) return;
  const ac = getAudioContext();
  const [attack, decay, sustain, release] = getADSRValues([value.attack, value.decay, value.sustain, value.release]);
  if (speed < 0 && !entry.reversed) {   // a reversed copy doubles this sound's memory: it is asked for from the same budget first, and without room the hit is skipped, not allowed to overshoot
    const b = entry.buffer;
    if (!sourceManager().reserveExtra(name, b.length * b.numberOfChannels * 4)) return;
    entry.reversed = reverseBuffer(b);
  }
  const buffer = speed < 0 ? entry.reversed : entry.buffer;
  const src = ac.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = Math.abs(speed) * (value.unit === 'c' ? buffer.duration : 1);
  const dur = buffer.duration, offset = begin * dur;
  if (loop) { src.loop = true; src.loopStart = loopBegin * dur; src.loopEnd = loopEnd * dur; }
  const sliceDuration = (end - begin) * (dur / src.playbackRate.value);
  if (ac.currentTime > t) { releaseAudioNode(src); return; }   // too late to start on time: drop it, as Strudel's player does
  const vib = getVibratoOscillator(src.detune, value, t);
  const time = t + nudge;
  src.start(time, offset);
  const envGain = ac.createGain();
  const node = src.connect(envGain);
  if (clip == null && loop == null && value.release == null) duration = sliceDuration;
  const holdEnd = t + duration;
  getParamADSR(node.gain, attack, decay, sustain, release, 0, 1, t, holdEnd, 'linear');
  getPitchEnvelope(src.detune, value, t, holdEnd);
  const out = ac.createGain();
  node.connect(out);
  onceEnded(src, () => { releaseAudioNode(src); vib?.stop(); releaseAudioNode(node); releaseAudioNode(out); onended(); });
  src.stop(holdEnd + release + 0.01);
  const handle = { node: out, nodes: { source: [src], ...vib?.nodes }, stop: (endTime) => src.stop(endTime) };
  if (cut !== undefined) {
    const prev = cutGroups[cut];
    if (prev) { prev.node.gain.setValueAtTime(1, time); prev.node.gain.linearRampToValueAtTime(0, time + 0.01); }
    cutGroups[cut] = handle;
  }
  return handle;
}

const decoded = new Map();   // sound name -> { buffer, reversed }
const pictures = new Map();  // sound name -> the waveform and spectrogram numbers (worked out once, in an idle moment)

export function removeSoundName(name) {
  const m = { ...soundMap.get() };
  if (m[name]) { delete m[name]; soundMap.set(m); }
  decoded.delete(name); pictures.delete(name);
}

// The registry owns the pbsrc_ names: after anything else has registered sounds (a sample pack the person approved, a samples() call in typed code), put back what the
// manager owns and remove any other pbsrc_ name, so a pack cannot make a hashed name play a different file.
// A Sample Source module on the board whose file is not loaded (not allowed yet, downloading, declined, or failed) still writes s("pbsrc_..."). Without an entry the player
// reports "sound not found" for it on every hit. So the name holds a placeholder that does nothing (a trigger that returns nothing is skipped silently), until the real sound
// replaces it. Placeholders exist only for names a module on the board uses.
let boardNames = new Set();
const registerPlaceholder = (name) => registerSound(name, () => undefined, { type: 'sample', pbsrc: true, placeholder: true });
export function ensurePlaceholders(names) {
  boardNames = new Set(names.filter(isSampleName));
  const map = soundMap.get();
  for (const name of Object.keys(map)) if (map[name]?.data?.placeholder && !boardNames.has(name)) removeSoundName(name);
  for (const name of boardNames) if (!soundMap.get()[name]) registerPlaceholder(name);
}

export function sweepSourceNames(owned) {
  const ownedSet = new Set(owned);
  for (const name of Object.keys(soundMap.get())) {
    if (!name.startsWith('pbsrc_')) continue;
    const data = soundMap.get()[name]?.data, ours = data?.pbsrc === true;
    if (ownedSet.has(name) && ours && !data.placeholder) continue;
    if (ours && data.placeholder && boardNames.has(name) && !ownedSet.has(name)) continue;
    if (ownedSet.has(name) && decoded.has(name)) { const m = { ...soundMap.get() }; delete m[name]; soundMap.set(m); registerOurs(name); }   // something else took our name: take it back
    else removeSoundName(name);                                                                                                             // nobody owns this name: it goes
  }
  ensurePlaceholders([...boardNames]);
}

function registerOurs(name) {
  registerSound(name, (t, value, onended) => playOurs(name, decoded.get(name), t, value, onended), { type: 'sample', pbsrc: true });   // no `samples` list, so nothing prefetches or downloads it
}

let manager = null;
export function sourceManager() {
  if (manager) return manager;
  manager = createSourceManager({
    fetch: (url, init) => fetch(url, init),
    rate: () => getAudioContext().sampleRate,   // the context that decodes sets how much memory a file takes, so the header check uses its real rate
    decode: async (bytes) => { const buffer = await getAudioContext().decodeAudioData(bytes); return { buffer, bytes: buffer.length * buffer.numberOfChannels * 4, seconds: buffer.duration }; },
    register: (name, d) => { if (!isSampleName(name)) throw new Error('not a Sample Source name'); decoded.set(name, { buffer: d.buffer }); registerOurs(name); },
    unregister: (name) => removeSoundName(name),
  });
  return manager;
}

export const ownedNames = () => (manager ? manager.stats().names : []);
export const soundEntry = (name) => soundMap.get()[name];   // what the player has under this name (the checks and the module's "ready" light read it)
export const audioNow = () => getAudioContext().currentTime;
export const _registerForeign = (name) => registerSound(name, () => {}, { type: 'sample' });   // for the tests only: stands in for a pack that registers a pbsrc_ name

// The picture of a loaded Sample Source file (waveform and spectrogram numbers), or null while it is not loaded. Worked out once per file and kept until the file is released.
export function soundPicture(spec) {
  const name = sampleNameSync(spec), d = name && decoded.get(name);
  if (!d) return Promise.resolve(null);
  if (pictures.has(name)) return Promise.resolve(pictures.get(name));
  return new Promise((resolve) => setTimeout(() => { try { const pic = pictureOf(d.buffer); pictures.set(name, pic); resolve(pic); } catch { resolve(null); } }, 0));
}
