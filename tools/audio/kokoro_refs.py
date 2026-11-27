"""Make one reference voice per character with Kokoro (offline), for Chatterbox to clone.

Run with a Python that has kokoro-onnx installed:
  python tools/audio/kokoro_refs.py [character ...]

Reads src/data/voices.json (characters.<name>.neural.kokoro / speed) and the Kokoro model files
from %USERPROFILE%/.cache/kokoro-onnx (kokoro-v1.0.onnx, voices-v1.0.bin). Nothing is downloaded.
Writes tools/audio/refs/<character>.wav: about ten seconds of plain, calm speech.

Kokoro-82M weights: Apache-2.0 (hexgrad). The references are build inputs, never shipped.
"""
import json
import os
import sys

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CACHE = os.path.join(os.path.expanduser('~'), '.cache', 'kokoro-onnx')
OUT = os.path.join(ROOT, 'tools', 'audio', 'refs')
os.makedirs(OUT, exist_ok=True)

# Plain reading, no names from the game: Chatterbox copies the voice, not the words.
PASSAGE = (
    "The road was closed by the time we reached the ridge, so we walked the last part. "
    "It was very quiet up there. I remember thinking that I had never heard snow fall before, "
    "and then I realised I could."
)

voices = json.load(open(os.path.join(ROOT, 'src', 'data', 'voices.json'), encoding='utf-8'))
only = sys.argv[1:]
k = Kokoro(os.path.join(CACHE, 'kokoro-v1.0.onnx'), os.path.join(CACHE, 'voices-v1.0.bin'))
for name, ch in voices['characters'].items():
    if only and name not in only:
        continue
    n = ch.get('neural') or {}
    voice = n.get('kokoro')
    if not voice:
        continue
    lang = 'en-gb' if voice.startswith('b') else 'en-us'
    samples, rate = k.create(PASSAGE, voice=voice, speed=float(n.get('speed', 0.95)), lang=lang)
    samples = np.asarray(samples, dtype=np.float32)
    peak = float(np.max(np.abs(samples))) or 1.0
    path = os.path.join(OUT, f'{name}.wav')
    sf.write(path, samples / peak * 0.9, rate)
    print(f'[refs] {name:12s} {voice:12s} {len(samples) / rate:5.1f} s -> {path}', flush=True)
