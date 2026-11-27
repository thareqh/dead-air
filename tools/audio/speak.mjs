// One way to speak lines for the audio build scripts, with three engines:
//
//   chatterbox  Resemble AI's Chatterbox (MIT) on the GPU: clones each character's reference
//               voice (tools/audio/refs, made by Kokoro) and acts the line. Best, and heavy:
//               needs about 3 GB of free GPU and system memory.
//   kokoro      Kokoro-82M (Apache-2.0) on the CPU. Natural, quick, always fits. The default.
//   sapi        The Windows built-in voices (David, Zira). Last resort.
//
// Pick one with --engine=<name>. Every output is 44.1 kHz mono 16-bit WAV.
// All of them are offline: nothing is downloaded.
import { execFileSync } from 'node:child_process';
import { existsSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const KOKORO_DIR = join(homedir(), '.cache', 'kokoro-onnx');
const CHATTERBOX_PY = process.env.CHATTERBOX_PYTHON || join(homedir(), '.cache', 'upmass-chatterbox', 'Scripts', 'python.exe');
const PYTHON = process.env.KOKORO_PYTHON || 'python';

function hasKokoro() {
  if (!existsSync(join(KOKORO_DIR, 'kokoro-v1.0.onnx')) || !existsSync(join(KOKORO_DIR, 'voices-v1.0.bin'))) return false;
  try {
    execFileSync(PYTHON, ['-c', 'import kokoro_onnx, soundfile'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** The engine asked for on the command line, or the best one available. */
export function pickEngine(args) {
  const asked = args.find((a) => a.startsWith('--engine='))?.split('=')[1];
  if (asked) {
    if (asked === 'chatterbox' && !existsSync(CHATTERBOX_PY)) throw new Error(`no Chatterbox Python at ${CHATTERBOX_PY} (set CHATTERBOX_PYTHON)`);
    if (asked === 'kokoro' && !hasKokoro()) throw new Error('Kokoro is not available (kokoro-onnx and the model files in ~/.cache/kokoro-onnx)');
    return asked;
  }
  return hasKokoro() ? 'kokoro' : 'sapi';
}

/** Is this engine a neural one (no character pitch-shifting needed)? */
export const isNeural = (engine) => engine !== 'sapi';

/**
 * Speak every job. job: { out, name (character key), ch (voices.json character), text,
 * speed?: multiplier, exaggeration?: override, seed? }.
 */
export function speak(jobs, engine, root, work) {
  if (!jobs.length) return;
  const file = join(work, `speak_${engine}_${Date.now()}.json`);
  const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] });
  if (engine === 'sapi') {
    writeFileSync(file, JSON.stringify(jobs.map((j) => ({ out: j.out, voice: j.ch.tts, rate: j.ch.rate, text: j.text }))), 'utf8');
    run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'tools/audio/sapi_render.ps1'), '-Jobs', file]);
  } else if (engine === 'kokoro') {
    writeFileSync(file, JSON.stringify(jobs.map((j) => ({ out: j.out, voice: j.ch.neural.kokoro, speed: (j.ch.neural.speed ?? 1) * (j.speed ?? 1), text: j.text }))), 'utf8');
    run(PYTHON, [join(root, 'tools/audio/kokoro_render.py'), file]);
  } else if (engine === 'chatterbox') {
    const missing = [...new Set(jobs.map((j) => j.name))].filter((n) => !existsSync(join(root, 'tools/audio/refs', `${n}.wav`)));
    if (missing.length) run(PYTHON, [join(root, 'tools/audio/kokoro_refs.py'), ...missing]);
    writeFileSync(
      file,
      JSON.stringify(
        jobs.map((j, i) => ({
          out: j.out,
          ref: join(root, 'tools/audio/refs', `${j.name}.wav`),
          text: j.text,
          exaggeration: j.exaggeration ?? j.ch.neural.exaggeration ?? 0.5,
          cfg: j.ch.neural.cfg ?? 0.5,
          seed: j.seed ?? i + 1,
        })),
      ),
      'utf8',
    );
    run(CHATTERBOX_PY, [join(root, 'tools/audio/chatterbox_render.py'), file]);
  } else throw new Error(`unknown engine ${engine}`);
  // the same format for everything downstream
  for (const j of jobs) {
    const tmp = `${j.out}.44k.wav`;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', j.out, '-ac', '1', '-ar', '44100', '-c:a', 'pcm_s16le', tmp], { stdio: ['ignore', 'ignore', 'inherit'] });
    renameSync(tmp, j.out);
  }
}
