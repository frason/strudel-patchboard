import { cleanParams } from './validate.js';

// Source module: turn a Bank (sample) into a GitHub file (samplesource) or back, in place. Shared settings carry over; the side being left is remembered on the node (alt).
export const SOURCE_SHARED = ['env', 'speed', 'attack', 'decay', 'sustain', 'release', 'cut', 'lpf', 'gain', 'pan', 'begin', 'end', 'fit'];   // env is the envelope's Off | On: the stage values without it would change the sound
export function flipSource(n, mode, src) {
  const keep = {}; for (const k of SOURCE_SHARED) if (n.params[k] !== undefined) keep[k] = n.params[k];
  const alt = n.alt || {};
  if (mode === 'file') {
    n.alt = { name: n.params.name, bank: n.params.bank, fit: n.params.fit };
    n.type = 'samplesource'; n.params = cleanParams('samplesource', { ...keep, src: src ?? alt.src ?? '' });
  } else {
    n.alt = { src: n.params.src || '' };
    n.type = 'sample'; n.params = cleanParams('sample', { ...keep, name: alt.name ?? 'bd', bank: alt.bank ?? '', fit: keep.fit ?? alt.fit ?? 'off' });
  }
}
