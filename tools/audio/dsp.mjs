// Small offline DSP helpers for the audio build scripts: mono 16-bit WAV in and out,
// RBJ biquad filters, and a seeded random source. No dependencies.
import { readFileSync, writeFileSync } from 'node:fs';

export const RATE = 44100;

/** Write mono float samples (-1..1) as a 16-bit PCM WAV. */
export function writeWav(path, data, rate = RATE) {
  const n = data.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(data[i] * 32767))), 44 + i * 2);
  writeFileSync(path, buf);
}

/** Read a 16-bit PCM WAV (first channel) as floats. */
export function readWav(path) {
  const buf = readFileSync(path);
  let p = 12;
  let channels = 1;
  let rate = RATE;
  while (p < buf.length - 8) {
    const id = buf.toString('ascii', p, p + 4);
    const size = buf.readUInt32LE(p + 4);
    if (id === 'fmt ') {
      channels = buf.readUInt16LE(p + 10);
      rate = buf.readUInt32LE(p + 12);
    } else if (id === 'data') {
      const n = Math.floor(size / 2 / channels);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(p + 8 + i * 2 * channels) / 32768;
      return { data: out, rate };
    }
    p += 8 + size + (size % 2);
  }
  throw new Error(`no audio data in ${path}`);
}

/** Seeded random in 0..1 (mulberry32), so builds are repeatable. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An RBJ biquad, run over a whole buffer in place. type: 'lp' | 'hp' | 'bp' (constant peak gain). */
export function biquad(data, type, freq, q = 0.707, rate = RATE) {
  const w = (2 * Math.PI * freq) / rate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === 'lp') [b0, b1, b2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
  else if (type === 'hp') [b0, b1, b2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  else [b0, b1, b2] = [alpha, 0, -alpha];
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    data[i] = y;
  }
  return data;
}

/** A bandpass whose centre moves: `freqAt(i)` gives the centre frequency for sample i. */
export function sweepBandpass(data, freqAt, q, rate = RATE) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < data.length; i++) {
    const w = (2 * Math.PI * freqAt(i)) / rate;
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    const x = data[i];
    const y = (alpha * x - alpha * x2 + 2 * Math.cos(w) * y1 - (1 - alpha) * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    data[i] = y;
  }
  return data;
}

export function normalise(data, peak = 0.9) {
  let m = 0;
  for (const v of data) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < data.length; i++) data[i] = (data[i] / m) * peak;
  return data;
}

/** Make a buffer loop seamlessly: crossfade its last `seconds` into its start, then drop them. */
export function loopify(data, seconds, rate = RATE) {
  const n = Math.floor(seconds * rate);
  const out = data.slice(0, data.length - n);
  for (let i = 0; i < n; i++) {
    const k = i / n;
    out[i] = out[i] * Math.sqrt(k) + data[data.length - n + i] * Math.sqrt(1 - k);
  }
  return out;
}

/**
 * A skipping-record stutter: at each of `points` (seconds), a grain of `grain` seconds is
 * repeated `times` extra times, as if the copy of the voice caught on something.
 */
export function stutter(data, points, grain = 0.09, times = 2, rate = RATE) {
  const g = Math.floor(grain * rate);
  const parts = [];
  let from = 0;
  for (const t of [...points].sort((a, b) => a - b)) {
    const at = Math.floor(t * rate);
    if (at <= from || at + g >= data.length) continue;
    parts.push(data.slice(from, at + g));
    for (let k = 0; k < times; k++) {
      const piece = data.slice(at, at + g);
      const fade = Math.min(64, g >> 2);
      for (let i = 0; i < fade; i++) {
        piece[i] *= i / fade;
        piece[g - 1 - i] *= i / fade;
      }
      parts.push(piece);
    }
    from = at + g;
  }
  parts.push(data.slice(from));
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
