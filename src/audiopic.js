// The picture of a sample: its waveform on top and a spectrogram under it (time left to right, pitch bottom to top on a log scale, brightness = loudness).
// Everything here is plain arithmetic on numbers, so it runs in Node tests; drawing onto a canvas is in `paintPicture`. Used by the Sample Source module now and by
// Slice and Splice later, so a person can see what they are cutting up.
import { fft } from './dsp.js';

export const FMIN = 40, FMAX = 12000, DB_RANGE = 70;   // the pitch range shown and how many dB below the loudest point is still drawn (the same as the console spectrogram)

// the mono mix (average of the channels) of an AudioBuffer-like { numberOfChannels, getChannelData(i), sampleRate, length }
export function monoOf(buf) {
  const n = buf.length, ch = buf.numberOfChannels, out = new Float32Array(n);
  for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i] / ch; }
  return out;
}

// the lowest and highest sample in each of `width` columns (-1..1), as [min0, max0, min1, max1, ...]
export function peaksOf(x, width) {
  const out = new Float32Array(width * 2), n = x.length;
  for (let c = 0; c < width; c++) {
    const a = Math.floor((c * n) / width), b = Math.max(a + 1, Math.floor(((c + 1) * n) / width));
    let lo = 0, hi = 0;
    for (let i = a; i < b && i < n; i++) { const v = x[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    out[c * 2] = lo; out[c * 2 + 1] = hi;
  }
  return out;
}

// intensity 0..255 for each pixel of a width x height spectrogram, row 0 = the highest pitch. Each column averages the power of three short windows spread across it,
// so a click between two columns' centres is not missed. The loudest point of the picture is full brightness; DB_RANGE below it is black.
export function spectrogramOf(x, sampleRate, width, height, size = 1024) {
  const n = x.length, hz = sampleRate / size, half = size / 2, win = new Float32Array(size);
  for (let i = 0; i < size; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  const fmax = Math.min(FMAX, sampleRate / 2 - 1), power = new Float32Array(width * height), re = new Float64Array(size), im = new Float64Array(size), bandPow = new Float64Array(half);
  // which spectrum bins feed each row (log pitch scale)
  const rowLo = new Int32Array(height), rowHi = new Int32Array(height);
  for (let r = 0; r < height; r++) {
    const f0 = FMIN * Math.pow(fmax / FMIN, 1 - (r + 1) / height), f1 = FMIN * Math.pow(fmax / FMIN, 1 - r / height);
    rowLo[r] = Math.max(1, Math.min(half - 1, Math.floor(f0 / hz))); rowHi[r] = Math.max(rowLo[r], Math.min(half - 1, Math.ceil(f1 / hz)));
  }
  let top = 1e-12;
  for (let c = 0; c < width; c++) {
    bandPow.fill(0);
    for (let k = 0; k < 3; k++) {
      const centre = Math.floor(((c + (k + 0.5) / 3) * n) / width), start = centre - half;
      for (let i = 0; i < size; i++) { const j = start + i; re[i] = j >= 0 && j < n ? x[j] * win[i] : 0; im[i] = 0; }
      fft(re, im);
      for (let b = 0; b < half; b++) bandPow[b] += (re[b] * re[b] + im[b] * im[b]) / 3;
    }
    for (let r = 0; r < height; r++) {
      let m = 0; for (let b = rowLo[r]; b <= rowHi[r]; b++) if (bandPow[b] > m) m = bandPow[b];
      power[r * width + c] = m; if (m > top) top = m;
    }
  }
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) { const d = 10 * Math.log10(Math.max(power[i], 1e-18) / top); out[i] = d <= -DB_RANGE ? 0 : Math.round(255 * (1 + d / DB_RANGE)); }
  return out;
}

// the whole picture of an AudioBuffer-like thing: { width, wave, spec, wavePx, specPx }
export function pictureOf(buf, width = 320, wavePx = 44, specPx = 72) {
  const x = monoOf(buf);
  return { width, wavePx, specPx, seconds: x.length / buf.sampleRate, wave: peaksOf(x, width), spec: spectrogramOf(x, buf.sampleRate, width, specPx) };
}

// draws the picture to a canvas (width x (wavePx + specPx)); an offscreen copy is what gets redrawn with the handles on top
export function paintPicture(canvas, pic, accent = '#f2a65a') {
  const { width: W, wavePx, specPx } = pic;
  canvas.width = W; canvas.height = wavePx + specPx;
  const g = canvas.getContext('2d');
  g.fillStyle = '#0b0f13'; g.fillRect(0, 0, W, wavePx + specPx);
  g.strokeStyle = accent; g.lineWidth = 1; g.beginPath();
  for (let c = 0; c < W; c++) { const lo = pic.wave[c * 2], hi = pic.wave[c * 2 + 1], mid = wavePx / 2; g.moveTo(c + 0.5, mid - hi * (mid - 2)); g.lineTo(c + 0.5, mid - lo * (mid - 2) + 0.5); }
  g.stroke();
  const img = g.createImageData(W, specPx);
  for (let i = 0; i < W * specPx; i++) {
    const v = pic.spec[i] / 255, o = i * 4;   // dark purple -> violet -> orange, like the console spectrogram's colours but brighter at the top end
    img.data[o] = Math.min(255, 18 + 237 * v * v); img.data[o + 1] = Math.min(255, 10 + 150 * v * v * v); img.data[o + 2] = Math.min(255, 40 + 150 * v * (1 - 0.7 * v)); img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, wavePx);
  return canvas;
}
