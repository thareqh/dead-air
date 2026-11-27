"""Speak lines with Kokoro (offline, on the CPU).

Run with a Python that has kokoro-onnx installed:
  python tools/audio/kokoro_render.py jobs.json

jobs.json: [{"out": "x.wav", "voice": "bf_emma", "speed": 0.95, "text": "..."}]
British voices (b*) are spoken with en-gb phonemes, the rest en-us.

Model files come from %USERPROFILE%/.cache/kokoro-onnx (kokoro-v1.0.onnx, voices-v1.0.bin);
nothing is downloaded. Kokoro-82M weights: Apache-2.0 (hexgrad).
"""
import json
import os
import sys

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

CACHE = os.path.join(os.path.expanduser('~'), '.cache', 'kokoro-onnx')


def main():
    jobs = json.load(open(sys.argv[1], encoding='utf-8'))
    k = Kokoro(os.path.join(CACHE, 'kokoro-v1.0.onnx'), os.path.join(CACHE, 'voices-v1.0.bin'))
    for i, job in enumerate(jobs):
        voice = job['voice']
        lang = 'en-gb' if voice.startswith('b') else 'en-us'
        samples, rate = k.create(job['text'], voice=voice, speed=float(job.get('speed', 1.0)), lang=lang)
        samples = np.asarray(samples, dtype=np.float32)
        peak = float(np.max(np.abs(samples))) or 1.0
        sf.write(job['out'], samples / peak * 0.9, rate, subtype='PCM_16')
    print(f'[kokoro] spoke {len(jobs)} lines', flush=True)


if __name__ == '__main__':
    main()
