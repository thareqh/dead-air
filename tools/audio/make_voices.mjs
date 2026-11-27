// Renders the voice clips listed in src/data/voices.json.
// Run: node tools/audio/make_voices.mjs [clipId ...] [--engine=kokoro|chatterbox|sapi]
//      node tools/audio/make_voices.mjs --script   (writes docs/VOICE_SCRIPT.md, the recording script)
//
// 1. Each line uses a recorded take if there is one in recordings/voice/
//    (<clipId>_<line number>.wav, .m4a, .mp3, .ogg, .flac or .webm; a phone voice memo is fine).
//    The take is cleaned (rumble cut, light denoise, silence trimmed, loudness levelled).
//    The creature's mimic lines reuse the take of the person it copies, word for word.
//    Lines with no take are spoken by an AI voice as a PLACEHOLDER (see tools/audio/speak.mjs):
//    Kokoro on the CPU by default, Chatterbox on the GPU with --engine=chatterbox (it acts the
//    lines, cloning each character's reference voice), or the Windows voices with --engine=sapi.
//    Nothing is downloaded.
// 2. ffmpeg pitch-shifts it to the character, joins the lines with pauses,
//    and processes the clip:
//      tape  : band-limited, wow and flutter, compressed, under tape hiss
//      live  : Mara speaking in the room, with a short reflection
//      mimic : the creature's copy of a voice: lowered, doubled, and with the
//              echo arriving BEFORE the words (it speaks three seconds early)
// 3. Output: public/assets/audio/voice/<id>.ogg and manifest.json, which
//    holds each clip's length and when each subtitle line starts and ends.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readWav, seeded, stutter, writeWav } from './dsp.mjs';
import { isNeural, pickEngine, speak } from './speak.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const voices = JSON.parse(readFileSync(join(root, 'src/data/voices.json'), 'utf8'));
const story = JSON.parse(readFileSync(join(root, 'src/data/story.json'), 'utf8'));
const outDir = join(root, 'public/assets/audio/voice');
mkdirSync(outDir, { recursive: true });
const manifestPath = join(outDir, 'manifest.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith('--'));
const engine = args.includes('--script') ? 'sapi' : pickEngine(args);
const recDir = join(root, 'recordings/voice');
const recFiles = existsSync(recDir) ? readdirSync(recDir) : [];
const AUDIO = /\.(wav|m4a|mp3|ogg|flac|webm|aac)$/i;
/** the recorded take for line n (1-based) of a clip, if any */
const takeFor = (id, n) => {
  const f = recFiles.find((name) => AUDIO.test(name) && name.replace(AUDIO, '').toLowerCase() === `${id}_${n}`.toLowerCase());
  return f ? join(recDir, f) : null;
};
const lineSource = (id, clip) =>
  clip.tape
    ? story.tapes[clip.tape].lines.map((l) => ({ voice: voices.speakers[l.speaker], speaker: l.speaker, text: l.text }))
    : clip.lines;

if (args.includes('--script')) {
  writeScript();
  process.exit(0);
}
const work = mkdtempSync(join(tmpdir(), 'deadair-voice-'));
const RATE = 44100;
// Phase-randomised spectrum: voiced speech becomes a whisper with the same words. It also hides
// most of what makes the placeholder speech voices sound robotic.
const WHISPER = "afftfilt=real='hypot(re,im)*cos((random(0)*2-1)*2*3.14)':imag='hypot(re,im)*sin((random(1)*2-1)*2*3.14)':win_size=128:overlap=0.8";
const rnd = seeded(1994);

const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
const duration = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());

// ---------------------------------------------------------------- collect lines
// every recorded take by who says it and what they say, so a mimic can reuse the original
const takesBySpeech = new Map();
for (const [id, clip] of Object.entries(voices.clips)) {
  if (clip.fx === 'mimic') continue;
  lineSource(id, clip).forEach((l, i) => {
    const take = takeFor(id, i + 1);
    if (take) takesBySpeech.set(`${l.voice}|${l.text.toLowerCase()}`, take);
  });
}
const clips = Object.entries(voices.clips).filter(([id]) => !only.length || only.includes(id));
const jobs = [];
let recorded = 0;
const plan = clips.map(([id, clip]) => {
  const lines = lineSource(id, clip).map((l, i) => {
    const ch = voices.characters[l.voice];
    if (!ch) throw new Error(`${id}: no character "${l.voice}" for speaker ${l.speaker}`);
    const take = takeFor(id, i + 1) ?? (clip.fx === 'mimic' ? takesBySpeech.get(`${l.voice}|${l.text.toLowerCase()}`) ?? null : null);
    const raw = take ?? join(work, `${id}_${i}_raw.wav`);
    if (take) recorded++;
    else
      jobs.push({
        out: raw, name: l.voice, ch, text: l.text,
        // Mara speaks slowly and quietly in the dark; the creature's copies are over-acted;
        // a clip can set its own pace (clips.<id>.speed)
        speed: (clip.speed ?? 1) * (clip.fx === 'live' ? 0.92 : 1),
        exaggeration: clip.fx === 'mimic' ? 0.85 : undefined,
      });
    const pitch = isNeural(engine) ? (ch.neural?.pitch ?? 1) : ch.pitch;
    return { ...l, raw, take: !!take, pitched: join(work, `${id}_${i}.wav`), pitch };
  });
  // clips.<id>.whisper (0..1): how much of each placeholder line is whispered; clips.<id>.gap: pause between lines
  return { id, fx: clip.fx, lines, whisper: clip.whisper ?? 0, gap: clip.gap };
});
console.log(`[voices] ${plan.length} clips: ${recorded} recorded lines, ${jobs.length} placeholder lines (${engine})`);
speak(jobs, engine, root, work);

// ---------------------------------------------------------------- per clip
const FX = {
  tape: { lead: 0.7, gap: 0.55, tail: 0.6 },
  live: { lead: 0.05, gap: 0.3, tail: 0.35 },
  mimic: { lead: 0.9, gap: 0.3, tail: 0.5 },
};
const silence = (file, seconds) => ff(['-f', 'lavfi', '-i', `anullsrc=r=${RATE}:cl=mono`, '-t', seconds.toFixed(3), file]);

for (const c of plan) {
  const shape = FX[c.fx];
  const parts = [];
  const timings = [];
  let t = shape.lead;
  const lead = join(work, `${c.id}_lead.wav`);
  silence(lead, shape.lead);
  parts.push(lead);
  c.lines.forEach((l, i) => {
    const trim = 'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse';
    if (l.take) {
      // a real take: cut rumble, light denoise, trim the silence either side, level the loudness
      ff(['-i', l.raw, '-af', `highpass=f=70,afftdn=nf=-30,${trim.replaceAll('-50dB', '-45dB')},loudnorm=I=-18:TP=-2:LRA=11`, '-ac', '1', '-ar', String(RATE), l.pitched]);
    } else {
      // placeholder: pitch the speech voice to the character, keeping its formants (less cartoonish)
      const shift = Math.abs(l.pitch - 1) > 0.005 ? `,rubberband=pitch=${l.pitch}:formant=preserved` : '';
      if (c.whisper > 0) {
        const w = Math.min(1, c.whisper);
        ff([
          '-i', l.raw,
          '-filter_complex',
          `[0:a]${trim}${shift},asplit=2[v][x];[x]${WHISPER},highpass=f=300,volume=${(w * 2.2).toFixed(2)}[ws];` +
            `[v]volume=${(1 - w * 0.9).toFixed(2)}[vs];[vs][ws]amix=inputs=2:normalize=0[o]`,
          '-map', '[o]', '-ac', '1', '-ar', String(RATE), l.pitched,
        ]);
      } else ff(['-i', l.raw, '-af', `${trim}${shift}`, '-ac', '1', '-ar', String(RATE), l.pitched]);
    }
    const d = duration(l.pitched);
    timings.push({ speaker: l.speaker, text: l.text, start: +t.toFixed(2), end: +(t + d).toFixed(2) });
    parts.push(l.pitched);
    t += d;
    if (i < c.lines.length - 1) {
      const pause = c.gap ?? shape.gap;
      const gap = join(work, `${c.id}_gap${i}.wav`);
      silence(gap, pause);
      parts.push(gap);
      t += pause;
    }
  });
  const tail = join(work, `${c.id}_tail.wav`);
  silence(tail, shape.tail);
  parts.push(tail);
  t += shape.tail;
  const listFile = join(work, `${c.id}_list.txt`);
  writeFileSync(listFile, parts.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n'));
  const joined = join(work, `${c.id}_joined.wav`);
  ff(['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', joined]);

  const out = join(outDir, `${c.id}.ogg`);
  const enc = ['-ac', '1', '-ar', String(RATE), '-c:a', 'libvorbis', '-q:a', '3', out];
  const placeholder = c.lines.some((l) => !l.take);
  if (c.fx === 'tape') {
    // An old reel: narrow band, wow and flutter, saturation, mains hum, hiss, crackle, and the
    // odd dropout where the oxide has worn thin.
    const total = t;
    const drops = Array.from({ length: Math.max(1, Math.round(total / 7)) }, () => {
      const at = 0.8 + rnd() * Math.max(0.1, total - 1.6);
      return `between(t,${at.toFixed(2)},${(at + 0.08 + rnd() * 0.14).toFixed(2)})`;
    });
    ff([
      '-i', joined,
      '-f', 'lavfi', '-i', `anoisesrc=color=pink:amplitude=0.05:r=${RATE}:d=${total.toFixed(3)}`,
      '-f', 'lavfi', '-i', `aevalsrc='0.012*sin(2*PI*50*t)+0.006*sin(2*PI*150*t)+0.003*sin(2*PI*250*t)':s=${RATE}:d=${total.toFixed(3)}`,
      '-f', 'lavfi', '-i', `anoisesrc=color=white:amplitude=1:r=${RATE}:d=${total.toFixed(3)}`,
      '-filter_complex',
      `[0:a]highpass=f=300,lowpass=f=3300,vibrato=f=0.7:d=0.07,vibrato=f=6.5:d=0.03,asoftclip=type=atan:param=1.3,acompressor=threshold=0.08:ratio=4:attack=5:release=120,volume=1.6,` +
        `volume='if(${drops.join('+')},0.18,1)':eval=frame[v];` +
        `[1:a]highpass=f=1500,lowpass=f=7000,volume=0.55[h];` +
        // crackle: sparse spikes picked out of white noise
        `[3:a]aeval='if(gt(abs(val(0)),0.9993),val(0),0)',highpass=f=1200,volume=0.5[c];` +
        `[v][h][2:a][c]amix=inputs=4:duration=first:normalize=0,alimiter=limit=0.9[o]`,
      '-map', '[o]', ...enc,
    ]);
  } else if (c.fx === 'live') {
    // Mara in the dark. The placeholder voice is half whispered: she is speaking under her breath
    // (and it hides the speech engine). A real take is left as the actor gave it.
    // (a natural AI voice only needs a breath of whisper; the Windows voices need a lot to hide them)
    const [voiced, whispered] = isNeural(engine) ? [0.85, 0.55] : [0.55, 1.5];
    const hush = placeholder
      ? `asplit=2[v][w];[w]${WHISPER},highpass=f=350,volume=${whispered}[ws];[v]volume=${voiced}[vs];[vs][ws]amix=inputs=2:normalize=0,`
      : '';
    ff([
      '-i', joined,
      '-filter_complex', `[0:a]${hush}highpass=f=90,lowpass=f=7000,aecho=0.85:0.6:28|61:0.16|0.08,acompressor=threshold=0.12:ratio=2.5,volume=1.2,alimiter=limit=0.9[o]`,
      '-map', '[o]', ...enc,
    ]);
  } else {
    // mimic: the creature's copy of a voice. It catches on a syllable like a skipping record, its
    // pitch is not quite right, there is a whisper of it underneath and a growl an octave down,
    // and its echoes arrive before the words do.
    const { data } = readWav(joined);
    const speechStart = shape.lead;
    const speechEnd = t - shape.tail;
    const points = [speechStart + (speechEnd - speechStart) * (0.2 + rnd() * 0.25)];
    if (speechEnd - speechStart > 1.2) points.push(speechStart + (speechEnd - speechStart) * (0.6 + rnd() * 0.25));
    const grain = 0.07 + rnd() * 0.05;
    const times = 2 + Math.floor(rnd() * 2);
    const stuttered = join(work, `${c.id}_stutter.wav`);
    writeWav(stuttered, stutter(data, points, grain, times));
    const added = points.length * grain * times;
    for (const tm of timings) tm.end = +(tm.end + added).toFixed(2);
    ff([
      '-i', stuttered,
      '-filter_complex',
      `[0:a]rubberband=pitch=0.9,vibrato=f=0.35:d=0.08,asplit=3[a][b][s];` +
        `[b]${WHISPER},highpass=f=400,volume=1.3[w];[s]rubberband=pitch=0.5,lowpass=f=700,volume=0.45[g];` +
        `[a][w][g]amix=inputs=3:normalize=0,areverse,aecho=0.8:0.9:140|290|470|700:0.5|0.36|0.24|0.14,areverse,` +
        `chorus=0.6:0.85:38|55:0.45|0.35:0.3|0.45:1.6|1.1,highpass=f=150,lowpass=f=4200,tremolo=f=11:d=0.25,acompressor=threshold=0.1:ratio=3,volume=1.4,alimiter=limit=0.9[o]`,
      '-map', '[o]', ...enc,
    ]);
  }
  const ai = c.lines.some((l) => !l.take);
  manifest[c.id] = { duration: +duration(out).toFixed(2), fx: c.fx, placeholder: ai, voice: ai ? `ai:${engine}` : 'recorded', lines: timings };
  console.log(`[voices] ${c.id.padEnd(16)} ${manifest[c.id].duration.toFixed(1)} s  ${c.fx}`);
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
rmSync(work, { recursive: true, force: true });
console.log(`[voices] wrote ${plan.length} clips and manifest.json`);

// ---------------------------------------------------------------- the recording script
function writeScript() {
  const out = [];
  out.push('# DEAD AIR: voice recording script', '');
  out.push('Generated by `node tools/audio/make_voices.mjs --script` from `src/data/voices.json` and `src/data/story.json`.', '');
  out.push('## How to record', '');
  out.push('- One line per file. Name each file exactly as shown (.wav, .m4a, .mp3, .ogg, .flac or .webm; a phone voice memo is fine) and put it in `recordings/voice/`.');
  out.push('- Quiet room with soft furnishings; phone or mic about a hand-span from the mouth, slightly to the side. No music, no fan.');
  out.push('- Leave a second of silence before and after. Do two or three takes and keep the best.');
  out.push('- Add no effects: the build adds the tape, room and creature treatments itself.');
  out.push('- Then run `node tools/audio/make_voices.mjs` and rebuild. Lines without a file keep the placeholder voice.');
  out.push("- The creature's lines (THE VOICE) reuse the original take of the person it copies, so they need no separate recording.", '');
  out.push('## Cast', '');
  for (const [key, ch] of Object.entries(voices.characters)) out.push(`- **${key}**: ${ch.direction ?? ''}`);
  out.push('');
  const byVoice = new Map();
  for (const [id, clip] of Object.entries(voices.clips)) {
    lineSource(id, clip).forEach((l, i) => {
      const list = byVoice.get(l.voice) ?? [];
      list.push({ file: `${id}_${i + 1}`, text: l.text, fx: clip.fx, have: !!takeFor(id, i + 1) });
      byVoice.set(l.voice, list);
    });
  }
  const how = { tape: 'on tape, dictated', live: 'aloud in the dark, quietly', mimic: 'creature copy: only if no original take exists' };
  for (const [voice, list] of byVoice) {
    out.push(`## ${voice}`, '');
    out.push('| File | Line | How | Done |', '|---|---|---|---|');
    for (const r of list) out.push(`| \`${r.file}\` | ${r.text.replace(/\|/g, '/')} | ${how[r.fx] ?? r.fx} | ${r.have ? 'yes' : ''} |`);
    out.push('');
  }
  const path = join(root, 'docs/VOICE_SCRIPT.md');
  writeFileSync(path, out.join('\n'));
  console.log(`[voices] wrote ${path}`);
}
