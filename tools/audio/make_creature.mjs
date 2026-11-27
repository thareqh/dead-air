// Renders the Listener's voice and the building's stolen voices.
// Run: node tools/audio/make_creature.mjs [--engine=kokoro|chatterbox|sapi]
//
// Nothing is downloaded. Everything is synthesised here or made from AI speech of the game's own
// characters (tools/audio/speak.mjs: Kokoro by default, Chatterbox on the GPU, or the Windows
// voices), then processed with ffmpeg:
//
//   breath      a wet, rattling breath with vocal fry (loops). It stops when it listens.
//   click_1..4  the wet clicks it makes while it listens
//   inhale      three short sniffs and a long breath in: tasting the air for you
//   shriek      the scream when it hears you and runs
//   groan_1..3  words it has taken, smeared an octave down and three times too slow
//   babble      everyone it took, talking at once, backwards (loops)
//   whisper_*   whispered words in your ear ("Turn around.")
//   laugh       a breathy laugh in Mara's own voice
//   evp_1..2    a voice inside radio static
//
// Output: public/assets/audio/creature/<name>.ogg
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RATE, biquad, loopify, normalise, readWav, seeded, stutter, sweepBandpass, writeWav } from './dsp.mjs';
import { pickEngine, speak } from './speak.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const outDir = join(root, 'public/assets/audio/creature');
mkdirSync(outDir, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'deadair-creature-'));
const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
const tmp = (name) => join(work, name);
// the speech voices pad their output with silence; trim both ends before anything stretches it
const TRIM = 'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse';
const WHISPER = "afftfilt=real='hypot(re,im)*cos((random(0)*2-1)*2*3.14)':imag='hypot(re,im)*sin((random(1)*2-1)*2*3.14)':win_size=128:overlap=0.8";
const ogg = (wav, name, af = 'anull') => {
  ff(['-i', wav, '-af', `${af},alimiter=limit=0.95`, '-ac', '1', '-ar', String(RATE), '-c:a', 'libvorbis', '-q:a', '4', join(outDir, `${name}.ogg`)]);
  console.log(`[creature] ${name}`);
};
const rnd = seeded(1987);
const noise = () => rnd() * 2 - 1;

// ---------------------------------------------------------------- speech sources
const story = JSON.parse(readFileSync(join(root, 'src/data/story.json'), 'utf8'));
const voices = JSON.parse(readFileSync(join(root, 'src/data/voices.json'), 'utf8'));
// who says what: the creature's groans are Renn's voice (it was Renn); the whispers are the people
// it took; the laugh is Mara's own
const speech = {
  groan_1: ['renn', 'Hello.'],
  groan_2: ['renn', 'Somebody.'],
  groan_3: ['toby', 'Mara.'],
  whisper_mara: ['toby', 'Mara.'],
  whisper_behind: ['ellen', 'Behind you.'],
  whisper_hears: ['okonjo', 'It hears you.'],
  whisper_breathe: ['toby', "Don't breathe."],
  whisper_turn: ['renn', 'Turn around.'],
  whisper_here: ['ellen', "I'm here. I'm still here."],
  laugh: ['mara', 'Ha. Ha. Ha. Ha.'],
  evp_1: ['lasko', 'Get out.'],
  evp_2: ['okonjo', 'We are all still here.'],
};
const engine = pickEngine(process.argv.slice(2));
const cast = Object.keys(voices.characters);
// every line anyone says in the game, for the babble
const allLines = [
  ...Object.values(story.tapes).flatMap((t) => t.lines.map((l) => l.text)),
  ...Object.values(voices.clips).flatMap((c) => (c.lines ?? []).map((l) => l.text)),
];
const jobs = [
  ...Object.entries(speech).map(([id, [name, text]]) => ({ out: tmp(`${id}_src.wav`), name, ch: voices.characters[name], text, speed: 0.9 })),
  ...allLines.map((text, i) => {
    const name = cast[i % cast.length];
    return { out: tmp(`babble_${i}.wav`), name, ch: voices.characters[name], text, speed: 0.9 + (i % 4) * 0.06 };
  }),
];
console.log(`[creature] speaking ${jobs.length} lines (${engine})`);
speak(jobs, engine, root, work);

// ---------------------------------------------------------------- breath (loop)
{
  // two breaths, not quite alike: a breath in through a slack mouth, a long rattling breath out
  const cycles = [
    { inhale: [0.25, 2.2], exhale: [2.75, 3.4] },
    { inhale: [6.6, 1.9], exhale: [8.85, 3.8] },
  ];
  const n = Math.floor(13.3 * RATE);
  const inBuf = new Float32Array(n);
  const exBuf = new Float32Array(n);
  for (const c of cycles) {
    const [i0, il] = c.inhale;
    for (let i = Math.floor(i0 * RATE); i < Math.floor((i0 + il) * RATE); i++) {
      const k = (i / RATE - i0) / il;
      inBuf[i] = noise() * Math.sin(Math.PI * k) ** 1.5 * (0.8 + 0.2 * Math.sin(i / RATE * 40));
    }
    const [e0, el] = c.exhale;
    // vocal fry: a slow, jittery train of glottal pops, each one a short resonant burst
    let t = e0;
    while (t < e0 + el) {
      const k = (t - e0) / el;
      const env = Math.sin(Math.PI * Math.min(1, k * 1.2)) ** 1.2;
      const f = 300 + rnd() * 250;
      const start = Math.floor(t * RATE);
      for (let j = 0; j < 0.03 * RATE && start + j < n; j++) {
        const u = j / RATE;
        exBuf[start + j] += Math.sin(2 * Math.PI * f * u) * Math.exp(-u * 160) * env * 0.9;
      }
      t += 1 / (26 + 14 * Math.sin(k * 9) + rnd() * 9);
    }
    for (let i = Math.floor(e0 * RATE); i < Math.floor((e0 + el) * RATE); i++) {
      const k = (i / RATE - e0) / el;
      exBuf[i] += noise() * 0.35 * Math.sin(Math.PI * k) ** 1.3;
    }
  }
  sweepBandpass(inBuf, (i) => 650 + 900 * ((i / RATE) % 6.5) / 6.5, 2.2);
  const f1 = biquad(exBuf.slice(), 'bp', 480, 3);
  const f2 = biquad(exBuf.slice(), 'bp', 1150, 4);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = inBuf[i] * 0.7 + f1[i] + f2[i] * 0.6;
  writeWav(tmp('breath.wav'), normalise(out));
  ogg(tmp('breath.wav'), 'breath', 'highpass=f=70,lowpass=f=6500,acompressor=threshold=0.2:ratio=2');
}

// ---------------------------------------------------------------- clicks
for (let v = 1; v <= 4; v++) {
  const n = Math.floor(0.32 * RATE);
  const a = new Float32Array(n);
  const pops = v % 2 ? [0.01] : [0.01, 0.07 + rnd() * 0.05];
  for (const p of pops) for (let j = 0; j < 0.003 * RATE; j++) a[Math.floor(p * RATE) + j] += noise() * 3;
  const r1 = biquad(a.slice(), 'bp', 1000 + rnd() * 1200, 12);
  const r2 = biquad(a.slice(), 'bp', 380 + rnd() * 300, 6);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = i / RATE - 0.045;
    const squelch = u > 0 ? noise() * Math.exp(-u * 35) * 0.25 : 0;
    out[i] = r1[i] + r2[i] * 0.8 + squelch;
  }
  biquad(out, 'lp', 5000);
  writeWav(tmp(`click_${v}.wav`), normalise(out));
  ogg(tmp(`click_${v}.wav`), `click_${v}`);
}

// ---------------------------------------------------------------- inhale: tasting the air
{
  const n = Math.floor(1.6 * RATE);
  const out = new Float32Array(n);
  const sniffs = [[0.02, 0.11], [0.2, 0.1], [0.37, 0.12], [0.6, 0.85]];
  for (const [s, l] of sniffs) {
    for (let i = Math.floor(s * RATE); i < Math.floor((s + l) * RATE); i++) {
      const k = (i / RATE - s) / l;
      out[i] = noise() * Math.sin(Math.PI * k) ** (l > 0.5 ? 0.8 : 2);
    }
  }
  sweepBandpass(out, (i) => 1100 + 1900 * Math.min(1, i / n), 3);
  writeWav(tmp('inhale.wav'), normalise(out));
  ogg(tmp('inhale.wav'), 'inhale', 'highpass=f=300');
}

// ---------------------------------------------------------------- shriek
{
  const pre = 0.55;
  const len = 2.3;
  const n = Math.floor((pre + len) * RATE);
  const src = new Float32Array(n);
  const sub = new Float32Array(n);
  const asp = new Float32Array(n);
  let ph1 = 0, ph2 = 0, ph3 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    if (t < pre) {
      asp[i] = noise() * (t / pre) ** 3 * 0.8; // drawn in, backwards
      continue;
    }
    const u = t - pre;
    const f0 = (u < 0.14 ? 380 + (880 - 380) * (u / 0.14) : 880 - 260 * Math.min(1, (u - 0.14) / 2)) * (1 + 0.04 * Math.sin(2 * Math.PI * 8.5 * u) + (rnd() - 0.5) * 0.02);
    ph1 += (2 * Math.PI * f0) / RATE;
    ph2 += (2 * Math.PI * f0 * 1.059) / RATE;
    ph3 += (2 * Math.PI * f0 * 0.5) / RATE;
    const env = Math.min(1, u / 0.04) * (u > len - 0.45 ? Math.max(0, (len - u) / 0.45) : 1);
    let saw = 0;
    for (let h = 1; h <= 12; h++) saw += (Math.sin(ph1 * h) + Math.sin(ph2 * h) * 0.7) / h;
    src[i] = saw * env * (1 + 0.5 * Math.sin(2 * Math.PI * 70 * u)); // rough, like a torn throat
    sub[i] = Math.sin(ph3) * Math.sign(Math.sin(ph3 * 3)) * env * (0.6 + 0.4 * Math.sin(2 * Math.PI * 33 * u));
    asp[i] = noise() * env * 0.35;
  }
  const out = new Float32Array(n);
  const a = biquad(src.slice(), 'bp', 820, 5);
  const b = biquad(src.slice(), 'bp', 1200, 7);
  const c = biquad(src.slice(), 'bp', 2900, 9);
  const s = biquad(sub, 'lp', 700);
  const h = biquad(asp, 'bp', 2400, 1.2);
  for (let i = 0; i < n; i++) out[i] = a[i] + b[i] * 0.8 + c[i] * 0.45 + s[i] * 0.35 + h[i];
  writeWav(tmp('shriek.wav'), normalise(out));
  ogg(tmp('shriek.wav'), 'shriek', 'asoftclip=type=tanh:param=1.6,flanger=delay=2:depth=3:speed=0.4,highpass=f=140,acompressor=threshold=0.15:ratio=4,volume=1.4');
}

// ---------------------------------------------------------------- groans: stolen words, smeared
for (const id of ['groan_1', 'groan_2', 'groan_3']) {
  ff([
    '-i', tmp(`${id}_src.wav`),
    '-filter_complex',
    `[0:a]${TRIM},rubberband=tempo=0.36:pitch=0.52,vibrato=f=4.2:d=0.25,asplit=2[v][w];[w]${WHISPER},highpass=f=300,volume=1.6[ws];` +
      `[v]lowpass=f=2200,volume=1.2[vs];[vs][ws]amix=inputs=2:normalize=0,aecho=0.8:0.7:90|210:0.3|0.18[o]`,
    '-map', '[o]', tmp(`${id}.wav`),
  ]);
  ogg(tmp(`${id}.wav`), id, 'highpass=f=60,afade=t=in:d=0.25,areverse,afade=t=in:d=0.6,areverse');
}

// ---------------------------------------------------------------- babble (loop): everyone it took
{
  const len = 18;
  const n = Math.floor(len * RATE);
  const mix = new Float32Array(n);
  allLines.forEach((_, i) => {
    const { data } = readWav(tmp(`babble_${i}.wav`));
    const rate = 0.68 + rnd() * 0.45; // pitch and speed together, like a tape at the wrong speed
    const gain = 0.25 + rnd() * 0.55;
    const at = Math.floor(rnd() * n);
    const m = Math.floor(data.length / rate);
    for (let j = 0; j < m; j++) {
      const s = data.length - 1 - j * rate; // backwards
      const k = Math.floor(s);
      if (k < 1) break;
      const v = data[k] + (data[k - 1] - data[k]) * (k - s);
      mix[(at + j) % n] += v * gain;
    }
  });
  biquad(mix, 'lp', 1700);
  biquad(mix, 'hp', 140);
  writeWav(tmp('babble_mix.wav'), normalise(loopify(mix, 2)));
  ff([
    '-i', tmp('babble_mix.wav'),
    '-filter_complex', `[0:a]asplit=2[v][w];[w]${WHISPER},highpass=f=500,volume=1.4[ws];[v][ws]amix=inputs=2:normalize=0[o]`,
    '-map', '[o]', tmp('babble.wav'),
  ]);
  ogg(tmp('babble.wav'), 'babble', 'acompressor=threshold=0.2:ratio=3');
}

// ---------------------------------------------------------------- whispers in the ear
for (const id of Object.keys(speech).filter((k) => k.startsWith('whisper_'))) {
  // whispered, drawn out, with its own echo arriving just before the words
  ff([
    '-i', tmp(`${id}_src.wav`),
    '-af', `${TRIM},rubberband=tempo=0.82,${WHISPER},highpass=f=320,lowpass=f=7500,areverse,aecho=0.8:0.5:120|260:0.25|0.12,areverse,volume=3`,
    tmp(`${id}.wav`),
  ]);
  ogg(tmp(`${id}.wav`), id, 'afade=t=in:d=0.05');
}

// ---------------------------------------------------------------- laugh, in Mara's voice
{
  const { data } = readWav(tmp('laugh_src.wav'));
  writeWav(tmp('laugh_st.wav'), stutter(data, [0.5, 1.6], 0.08, 3));
  ff([
    '-i', tmp('laugh_st.wav'),
    '-filter_complex',
    `[0:a]${TRIM},rubberband=pitch=0.82:tempo=0.9,asplit=2[v][w];[w]${WHISPER},highpass=f=400,volume=2[ws];` +
      `[v]lowpass=f=3200,volume=0.7[vs];[vs][ws]amix=inputs=2:normalize=0,areverse,aecho=0.8:0.8:180|400:0.4|0.2,areverse[o]`,
    '-map', '[o]', tmp('laugh.wav'),
  ]);
  ogg(tmp('laugh.wav'), 'laugh');
}

// ---------------------------------------------------------------- voices inside radio static
for (const id of ['evp_1', 'evp_2']) {
  const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', tmp(`${id}_src.wav`)]).toString()) + 1.6;
  ff([
    '-i', tmp(`${id}_src.wav`),
    '-f', 'lavfi', '-i', `anoisesrc=color=white:amplitude=0.4:r=${RATE}:d=${dur.toFixed(2)}`,
    '-filter_complex',
    `[0:a]${TRIM},adelay=800|800,rubberband=pitch=0.9,highpass=f=500,lowpass=f=2400,afreqshift=shift=-35,tremolo=f=7:d=0.5,volume=2.2[v];` +
      `[1:a]highpass=f=900,lowpass=f=5500,tremolo=f=13:d=0.7,volume=0.35[n];[n][v]amix=inputs=2:duration=first:normalize=0[o]`,
    '-map', '[o]', tmp(`${id}.wav`),
  ]);
  ogg(tmp(`${id}.wav`), id, 'afade=t=in:d=0.1,areverse,afade=t=in:d=0.3,areverse');
}

rmSync(work, { recursive: true, force: true });
console.log('[creature] done');
