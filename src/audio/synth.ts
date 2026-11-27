/**
 * PLACEHOLDER SOUNDS, generated in code.
 *
 * Everything here stands in for recorded CC0 audio that will be sourced for
 * M5 (see docs/ASSETS.md). They exist so the audio engine, reverb and mix can
 * be built and judged now. Nothing here is downloaded.
 */

export type Surface = 'concrete' | 'lino' | 'carpet' | 'metal' | 'water' | 'snow' | 'wood';

interface StepRecipe {
  /** seconds */
  length: number;
  /** low-pass cutoff of the body thump, Hz */
  body: number;
  /** level and band of the scuff/click on top */
  scuff: number;
  scuffHz: number;
  decay: number;
}

const STEP: Record<Surface, StepRecipe> = {
  concrete: { length: 0.16, body: 220, scuff: 0.35, scuffHz: 2600, decay: 38 },
  lino: { length: 0.15, body: 260, scuff: 0.5, scuffHz: 3400, decay: 42 },
  carpet: { length: 0.14, body: 140, scuff: 0.12, scuffHz: 900, decay: 50 },
  metal: { length: 0.3, body: 420, scuff: 0.6, scuffHz: 5200, decay: 16 },
  water: { length: 0.4, body: 600, scuff: 0.9, scuffHz: 1800, decay: 11 },
  snow: { length: 0.28, body: 300, scuff: 0.8, scuffHz: 1200, decay: 17 },
  wood: { length: 0.18, body: 180, scuff: 0.4, scuffHz: 2000, decay: 30 },
};

/** One-pole low-pass in place. */
function lowpass(data: Float32Array, cutoff: number, rate: number): void {
  const a = 1 - Math.exp((-2 * Math.PI * cutoff) / rate);
  let y = 0;
  for (let i = 0; i < data.length; i++) {
    y += a * (data[i]! - y);
    data[i] = y;
  }
}

function highpass(data: Float32Array, cutoff: number, rate: number): void {
  const a = 1 - Math.exp((-2 * Math.PI * cutoff) / rate);
  let y = 0;
  for (let i = 0; i < data.length; i++) {
    y += a * (data[i]! - y);
    data[i] = data[i]! - y;
  }
}

/** A few variations of a footstep on a surface. */
export function makeFootsteps(ctx: BaseAudioContext, surface: Surface, variations = 4): AudioBuffer[] {
  const r = STEP[surface];
  const rate = ctx.sampleRate;
  const out: AudioBuffer[] = [];
  for (let v = 0; v < variations; v++) {
    const n = Math.floor(r.length * rate);
    const body = new Float32Array(n);
    const scuff = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      body[i] = Math.random() * 2 - 1;
      scuff[i] = Math.random() * 2 - 1;
    }
    lowpass(body, r.body * (0.85 + Math.random() * 0.3), rate);
    lowpass(body, r.body * 1.5, rate);
    lowpass(scuff, r.scuffHz * (0.8 + Math.random() * 0.4), rate);
    highpass(scuff, r.scuffHz * 0.25, rate);
    const buf = ctx.createBuffer(1, n, rate);
    const d = buf.getChannelData(0);
    const scuffDelay = Math.floor((0.008 + Math.random() * 0.012) * rate);
    let peak = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      const attack = Math.min(1, t / 0.003);
      let s = body[i]! * Math.exp(-t * r.decay) * 3.5 * attack;
      if (i >= scuffDelay) s += scuff[i]! * Math.exp(-((i - scuffDelay) / rate) * r.decay * 1.6) * r.scuff;
      d[i] = s;
      peak = Math.max(peak, Math.abs(s));
    }
    for (let i = 0; i < n; i++) d[i] = (d[i]! / (peak || 1)) * 0.9;
    out.push(buf);
  }
  return out;
}

/** Seamless loop of low room rumble with mains hum and its harmonics. */
export function makeRoomTone(ctx: BaseAudioContext, seconds = 6): AudioBuffer {
  const rate = ctx.sampleRate;
  const n = Math.floor(seconds * rate);
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  lowpass(d, 140, rate);
  lowpass(d, 220, rate);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    // whole numbers of cycles in the loop, so it repeats without a click
    const hum = Math.sin(2 * Math.PI * 50 * t) * 0.05 + Math.sin(2 * Math.PI * 100 * t) * 0.022 + Math.sin(2 * Math.PI * 150 * t) * 0.01;
    d[i] = d[i]! * 2.2 + hum;
  }
  // 0.24 s = 12 whole cycles of 50 Hz, so the hum stays in phase across the seam
  return loopBuffer(ctx, d, Math.floor(0.24 * rate));
}

/** Seamless loop of gusting wind, to be played from outside a window. */
export function makeWind(ctx: BaseAudioContext, seconds = 9): AudioBuffer {
  const rate = ctx.sampleRate;
  const n = Math.floor(seconds * rate);
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  lowpass(d, 900, rate);
  highpass(d, 120, rate);
  for (let i = 0; i < n; i++) {
    const t = i / seconds / rate;
    const gust = 0.45 + 0.3 * Math.sin(2 * Math.PI * t * 2) + 0.25 * Math.sin(2 * Math.PI * t * 5 + 1.3);
    d[i] = d[i]! * gust * 1.6;
  }
  return loopBuffer(ctx, d, Math.floor(0.4 * rate));
}

/** Blend the tail into the head and drop the tail, so a noise loop has no seam. */
function loopBuffer(ctx: BaseAudioContext, d: Float32Array, fade: number): AudioBuffer {
  const n = d.length - fade;
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const out = buf.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const w = i < fade ? i / fade : 1;
    out[i] = d[i]! * w + (i < fade ? d[n + i]! * (1 - w) : 0);
  }
  return buf;
}

/** Algorithmic reverb impulse: decaying, progressively darker stereo noise. */
export function makeImpulse(ctx: BaseAudioContext, seconds: number, dampHz: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const n = Math.floor(seconds * rate);
  const buf = ctx.createBuffer(2, n, rate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) {
      const t = i / n;
      d[i] = (Math.random() * 2 - 1) * (1 - t) ** 3.2;
    }
    lowpass(d, dampHz, rate);
    // a few early reflections
    for (let k = 0; k < 6; k++) {
      const at = Math.floor((0.004 + Math.random() * 0.03 * (1 + seconds)) * rate);
      if (at < n) d[at] = d[at]! + (Math.random() > 0.5 ? 1 : -1) * (0.6 - k * 0.08);
    }
  }
  return buf;
}

export type EffectName =
  | 'doorOpen' | 'doorSlow' | 'doorSlam' | 'ratchet' | 'pickup' | 'heartbeat' | 'lockerIn' | 'switch'
  | 'whisper' | 'exhale' | 'knock' | 'static' | 'sting' | 'stepHeavy' | 'scrape'
  | 'tinnitus' | 'musicBox' | 'phone' | 'swell' | 'creak' | 'drip' | 'tick';

const midi = (m: number): number => 440 * 2 ** ((m - 69) / 12);

/** PLACEHOLDER one-shot effects until recordings are sourced (M5). */
export function makeEffect(ctx: BaseAudioContext, name: EffectName): AudioBuffer {
  const rate = ctx.sampleRate;
  const make = (seconds: number, fn: (t: number, i: number) => number, lp = 0, hp = 0): AudioBuffer => {
    const n = Math.floor(seconds * rate);
    const d = new Float32Array(n);
    for (let i = 0; i < n; i++) d[i] = fn(i / rate, i);
    if (lp) lowpass(d, lp, rate);
    if (hp) highpass(d, hp, rate);
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]!));
    const buf = ctx.createBuffer(1, n, rate);
    const out = buf.getChannelData(0);
    for (let i = 0; i < n; i++) out[i] = (d[i]! / (peak || 1)) * 0.9;
    return buf;
  };
  const noise = (): number => Math.random() * 2 - 1;
  switch (name) {
    case 'doorOpen': // latch click then a short dry creak
      return make(0.7, (t) => (t < 0.03 ? noise() * 2 : 0) + Math.sin(2 * Math.PI * (310 + 140 * t) * t) * noise() * Math.exp(-t * 5) * Math.min(1, t * 20), 2400, 180);
    case 'doorSlow': // long, quiet creak
      return make(1.8, (t) => Math.sin(2 * Math.PI * (180 + 60 * Math.sin(t * 3)) * t) * (0.4 + 0.6 * noise()) * Math.sin((Math.PI * t) / 1.8) * 0.5, 1500, 120);
    case 'doorSlam':
      return make(0.9, (t) => noise() * Math.exp(-t * 14) * 2 + Math.sin(2 * Math.PI * 62 * t) * Math.exp(-t * 9) * 3, 1800, 30);
    case 'ratchet': // one click of the crank
      return make(0.06, (t) => noise() * Math.exp(-t * 90), 5200, 900);
    case 'pickup':
      return make(0.18, (t) => noise() * Math.exp(-t * 30) * 0.6 + Math.sin(2 * Math.PI * 520 * t) * Math.exp(-t * 22) * 0.3, 3200, 200);
    case 'lockerIn':
      return make(0.6, (t) => noise() * Math.exp(-t * 9) + Math.sin(2 * Math.PI * 140 * t) * Math.exp(-t * 12), 2600, 90);
    case 'switch':
      return make(0.05, (t) => noise() * Math.exp(-t * 110), 4200, 600);
    case 'whisper': {
      // breathy syllables with no words: the ear tries to find speech in it
      const syll = Array.from({ length: 5 + Math.floor(Math.random() * 3) }, (_, k) => ({ at: 0.08 + k * (0.17 + Math.random() * 0.1), len: 0.09 + Math.random() * 0.1 }));
      return make(1.7, (t) => {
        let env = 0;
        for (const s of syll) if (t > s.at && t < s.at + s.len) env = Math.max(env, Math.sin((Math.PI * (t - s.at)) / s.len));
        return noise() * env;
      }, 3600, 1100);
    }
    case 'exhale': // a slow breath out, close by
      return make(1.6, (t) => noise() * Math.sin((Math.PI * t) / 1.6) ** 2, 1100, 250);
    case 'knock': // three knuckle raps on wood or metal
      return make(1.0, (t) => {
        let v = 0;
        for (const at of [0, 0.27, 0.54]) if (t >= at) v += Math.sin(2 * Math.PI * 128 * (t - at)) * Math.exp(-(t - at) * 34) + noise() * Math.exp(-(t - at) * 80) * 0.5;
        return v;
      }, 1400, 60);
    case 'static': // a radio waking up for a second
      return make(1.1, (t) => noise() * (0.35 + 0.65 * Math.abs(Math.sin(t * 37) * Math.sin(t * 11.3))) * Math.min(1, t * 30) * Math.exp(-t * 1.6), 6000, 1400);
    case 'sting': // low, sour swell that cuts off
      return make(1.5, (t) => (Math.sin(2 * Math.PI * 55 * t) + Math.sin(2 * Math.PI * 58.3 * t) * 0.9 + Math.sin(2 * Math.PI * 82.4 * t) * 0.5 + noise() * 0.25) * Math.min(1, (t / 1.1) ** 3) * (t > 1.1 ? Math.exp(-(t - 1.1) * 18) : 1), 900, 30);
    case 'stepHeavy': // a slow, weighty footfall with a drag after it
      return make(0.7, (t) => noise() * Math.exp(-t * 22) * 2.2 + Math.sin(2 * Math.PI * 52 * t) * Math.exp(-t * 16) * 2 + (t > 0.18 ? noise() * 0.25 * Math.exp(-(t - 0.18) * 7) : 0), 420, 30);
    case 'scrape': // something dragged across the floor above
      return make(2.2, (t) => noise() * (0.5 + 0.5 * Math.sin(t * 43)) * Math.sin((Math.PI * t) / 2.2), 700, 160);
    case 'tinnitus': // the ringing in the ears after a shock, inside the head
      return make(5, (t) => (Math.sin(2 * Math.PI * 7300 * t) + Math.sin(2 * Math.PI * 7342 * t) * 0.7) * Math.min(1, t / 0.04) * Math.exp(-t * 0.65));
    case 'swell': // a breath of sound drawn in backwards, cut off dead
      return make(1.4, (t) => noise() * (t / 1.4) ** 4 * (1 + Math.sin(2 * Math.PI * 3 * t) * 0.2), 2600, 200);
    case 'musicBox': {
      // An original phrase on a music box whose spring is running down: each note later and
      // flatter than the last, and it stops before the tune resolves.
      const tune = [76, 72, 69, 71, 72, 76, 74, 71, 68];
      let at = 0.2;
      const notes = tune.map((m, k) => {
        const n = { at, f: midi(m) * (1 - k * 0.0035) * (1 + (Math.random() - 0.5) * 0.006) };
        at += 0.42 * (1 + k * 0.11);
        return n;
      });
      return make(at + 2.2, (t) => {
        let v = 0;
        for (const n of notes) {
          const u = t - n.at;
          if (u < 0 || u > 2.5) continue;
          const w = 1 + 0.004 * Math.sin(2 * Math.PI * 0.6 * t); // warble
          v += Math.sin(2 * Math.PI * n.f * w * u) * Math.exp(-u * 2.4)
            + Math.sin(2 * Math.PI * n.f * 2.76 * w * u) * 0.32 * Math.exp(-u * 7)
            + Math.sin(2 * Math.PI * n.f * 5.4 * w * u) * 0.12 * Math.exp(-u * 15)
            + noise() * 0.08 * Math.exp(-u * 300);
        }
        return v;
      });
    }
    case 'phone': {
      // An old office telephone's bells: brrr-brrr ... brrr-brrr, four rings, from another room.
      const on = (t: number): number => {
        const c = t % 3;
        const seg = (a: number, b: number): number => (c >= a && c < b ? 1 : c >= b && c < b + 0.25 ? Math.exp(-(c - b) * 14) : 0);
        return Math.max(seg(0, 0.4), seg(0.6, 1.0));
      };
      return make(12, (t) => {
        const strike = 0.55 + 0.45 * Math.abs(Math.sin(Math.PI * 21 * t));
        return on(t) * strike * (Math.sin(2 * Math.PI * 1150 * t) + Math.sin(2 * Math.PI * 1490 * t) * 0.7 + Math.sin(2 * Math.PI * 2650 * t) * 0.25);
      }, 5000, 300);
    }
    case 'creak': {
      // timber or steel under strain: a stick-slip judder whose rate wanders, through a hollow body
      const n = Math.floor(1.3 * rate);
      const d = new Float32Array(n);
      let next = 0;
      const base = 70 + Math.random() * 110;
      for (let i = 0; i < n; i++) {
        const t = i / rate;
        if (i >= next) {
          d[i] = 1;
          next = i + Math.floor(rate / (base * (1 + 0.6 * Math.sin(t * 5.3) + 0.3 * Math.sin(t * 13.1))));
        }
      }
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const t = i / rate;
        out[i] = d[i]! * Math.sin((Math.PI * t) / 1.3) ** 0.7;
      }
      // a few body resonances
      const res = (f: number, q: number): Float32Array => {
        const y = out.slice();
        const w = (2 * Math.PI * f) / rate;
        const alpha = Math.sin(w) / (2 * q);
        let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
        for (let i = 0; i < n; i++) {
          const x = out[i]!;
          const v = (alpha * x - alpha * x2 + 2 * Math.cos(w) * y1 - (1 - alpha) * y2) / (1 + alpha);
          x2 = x1; x1 = x; y2 = y1; y1 = v;
          y[i] = v;
        }
        return y;
      };
      const a = res(420 + Math.random() * 300, 9);
      const b = res(1100 + Math.random() * 500, 12);
      return make(1.3, (_t, i) => a[i]! + b[i]! * 0.5);
    }
    case 'drip': // a single drop into standing water, somewhere in the dark
      return make(0.35, (t) => Math.sin(2 * Math.PI * (700 + 2400 * Math.min(1, t / 0.02)) * t) * Math.exp(-t * 38) + noise() * Math.exp(-t * 90) * 0.15, 6000, 300);
    case 'tick': // a cooling pipe ticking
      return make(0.2, (t) => (noise() * Math.exp(-t * 400) + Math.sin(2 * Math.PI * 2600 * t) * Math.exp(-t * 60) * 0.6 + Math.sin(2 * Math.PI * 4100 * t) * Math.exp(-t * 90) * 0.3), 8000, 500);
    case 'heartbeat': // lub-dub
    default:
      return make(0.42, (t) => Math.sin(2 * Math.PI * 48 * t) * Math.exp(-t * 26) + (t > 0.16 ? Math.sin(2 * Math.PI * 42 * (t - 0.16)) * Math.exp(-(t - 0.16) * 30) * 0.7 : 0), 160);
  }
}

/** Seamless low drone for the tension layer: beating sub-bass tones under slow dark noise. */
export function makeDrone(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const seconds = 8;
  const n = Math.floor(seconds * rate);
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  lowpass(d, 170, rate);
  lowpass(d, 240, rate);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    // whole cycles over the 7 s that survive the loop crossfade
    const tones = Math.sin(2 * Math.PI * 41 * t) * 0.5 + Math.sin(2 * Math.PI * 44 * t) * 0.42 + Math.sin(2 * Math.PI * 62 * t) * 0.2 + Math.sin(2 * Math.PI * 87 * t) * 0.06;
    d[i] = tones * 0.5 + d[i]! * 3.0 * (0.6 + 0.4 * Math.sin((2 * Math.PI * t) / 7));
  }
  return loopBuffer(ctx, d, rate);
}

export type MusicLayer = 'unease' | 'pulse' | 'perc' | 'riser';

/**
 * PLACEHOLDER adaptive music, synthesised. Every layer is exactly 8 s (16 beats at 120 bpm)
 * so the layers stay locked together when started at the same moment.
 *   unease : a bowed string cluster, three notes a semitone apart, one in tremolo (it might be near)
 *   pulse  : a slow low thud on every other beat with a dry tick (it is searching)
 *   perc   : driving low drums and metal on the off-beats (it is chasing you)
 *   riser  : an endless rising glissando that never arrives (it is chasing you)
 */
export function makeMusicLayer(ctx: BaseAudioContext, layer: MusicLayer): AudioBuffer {
  const rate = ctx.sampleRate;
  const seconds = 8;
  const n = Math.floor(seconds * rate);
  const d = new Float32Array(n);
  const beat = 0.5;
  if (layer === 'unease') {
    // Bowed strings, close-miked: C, C# and D together, a tritone above in tremolo. Every
    // frequency and modulation is a whole number of cycles in 8 s, so the loop has no seam.
    const bow = new Float32Array(n);
    for (let i = 0; i < n; i++) bow[i] = Math.random() * 2 - 1;
    lowpass(bow, 3200, rate);
    highpass(bow, 1200, rate);
    const voices = [
      { f: 261.625, vib: 0.375, amp: 1, trem: 0 },
      { f: 277.25, vib: 0.5, amp: 0.85, trem: 0 },
      { f: 293.625, vib: 0.625, amp: 0.7, trem: 0 },
      { f: 369.875, vib: 0.25, amp: 0.45, trem: 6 },
    ];
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      const swell = 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / seconds); // one breath per loop, silent at the seam
      let v = 0;
      for (const vo of voices) {
        const ph = 2 * Math.PI * vo.f * t + 0.004 * vo.f / vo.vib * Math.sin(2 * Math.PI * vo.vib * t);
        let saw = 0;
        for (let h = 1; h <= 9; h++) saw += Math.sin(ph * h) / h ** 1.15;
        const trem = vo.trem ? 0.55 + 0.45 * Math.sin(2 * Math.PI * vo.trem * t) : 1;
        v += saw * vo.amp * trem;
      }
      d[i] = (v * 0.3 + bow[i]! * 0.12) * swell;
    }
    lowpass(d, 4200, rate);
  } else if (layer === 'riser') {
    // Shepard-Risset: eight octaves of a tone all rising together, faded in at the bottom and out
    // at the top; after 8 s every one has risen an octave and the chord is where it began.
    const f0 = 27.5;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      let v = 0;
      for (let k = 0; k < 8; k++) {
        const oct = k + t / seconds;
        const f = f0 * 2 ** oct;
        // phase of an exponential sweep: integral of f0 * 2^(k + t/T) dt
        const ph = (2 * Math.PI * f0 * 2 ** k * seconds * (2 ** (t / seconds) - 1)) / Math.LN2;
        const w = Math.exp(-(((oct - 4) / 1.6) ** 2));
        v += Math.sin(ph) * w * (f > 6000 ? 0 : 1);
      }
      d[i] = v;
    }
    return loopBuffer(ctx, d, Math.floor(0.25 * rate));
  } else if (layer === 'pulse') {
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      const inBeat = t % (beat * 2);
      const thud = Math.sin(2 * Math.PI * (52 - inBeat * 20) * inBeat) * Math.exp(-inBeat * 9);
      const tk = (t + beat) % (beat * 2);
      const tick = (Math.random() * 2 - 1) * Math.exp(-tk * 160) * 0.35;
      d[i] = thud + tick;
    }
    lowpass(d, 3000, rate);
  } else {
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      const step = Math.floor(t / (beat / 2)); // eighth notes
      const tb = t % (beat / 2);
      let v = 0;
      // low drum on 1, the "and" of 2, and 3: a stumbling run
      if (step % 8 === 0 || step % 8 === 3 || step % 8 === 4 || step % 8 === 6) v += Math.sin(2 * Math.PI * (70 - tb * 60) * tb) * Math.exp(-tb * 14) * 1.2;
      // metal on the off-beats
      if (step % 2 === 1) v += (Math.sin(2 * Math.PI * 1720 * tb) * 0.3 + Math.sin(2 * Math.PI * 2390 * tb) * 0.2 + (Math.random() * 2 - 1) * 0.25) * Math.exp(-tb * 22);
      // a rising wash over each bar
      const bar = (t % 2) / 2;
      v += (Math.random() * 2 - 1) * bar * bar * 0.12;
      d[i] = v;
    }
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]!));
  const buf = ctx.createBuffer(1, n, rate);
  const out = buf.getChannelData(0);
  for (let i = 0; i < n; i++) out[i] = (d[i]! / (peak || 1)) * 0.85;
  return buf;
}
