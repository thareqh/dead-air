"""Speak lines with Chatterbox (Resemble AI, MIT licence) on the GPU, cloning a reference voice.

Run with the Python environment that has chatterbox-tts installed, e.g.
  %USERPROFILE%/.cache/upmass-chatterbox/Scripts/python.exe tools/audio/chatterbox_render.py jobs.json

jobs.json: [{"out": "x.wav", "ref": "tools/audio/refs/mara.wav", "text": "...",
             "exaggeration": 0.5, "cfg": 0.5, "temperature": 0.8, "seed": 1}]

The model is loaded from the local Hugging Face cache only (from_local): nothing is downloaded.
Chatterbox marks its output with Resemble's inaudible Perth watermark.
"""
import glob
import json
import os
import sys
import time

os.environ.setdefault('HF_HUB_OFFLINE', '1')
import torch  # noqa: E402
import torchaudio  # noqa: E402
from chatterbox.tts import ChatterboxTTS  # noqa: E402


def snapshot_dir():
    hub = os.environ.get('HF_HUB_CACHE') or os.path.join(os.path.expanduser('~'), '.cache', 'huggingface', 'hub')
    dirs = sorted(glob.glob(os.path.join(hub, 'models--ResembleAI--chatterbox', 'snapshots', '*')))
    for d in dirs:
        if os.path.exists(os.path.join(d, 't3_cfg.safetensors')):
            return d
    raise SystemExit('Chatterbox model not found in the local Hugging Face cache')


def load_lean(ckpt, device):
    """ChatterboxTTS.from_local, but each model is built straight on the device and its weights
    copied in one file at a time, so system RAM never holds two copies of the 2 GB language model."""
    import gc
    from pathlib import Path

    from safetensors.torch import load_file
    from chatterbox.models.s3gen import S3Gen
    from chatterbox.models.t3 import T3
    from chatterbox.models.tokenizers import EnTokenizer
    from chatterbox.models.voice_encoder import VoiceEncoder
    from chatterbox.tts import Conditionals

    ckpt = Path(ckpt)

    def build(cls, name, strict=True):
        with torch.device(device):
            m = cls()
        state = load_file(str(ckpt / name))
        if 'model' in state.keys():
            state = state['model'][0]
        m.load_state_dict(state, strict=strict)
        del state
        gc.collect()
        return m.to(device).eval()

    ve = build(VoiceEncoder, 've.safetensors')
    t3 = build(T3, 't3_cfg.safetensors')
    s3gen = build(S3Gen, 's3gen.safetensors', strict=False)
    tokenizer = EnTokenizer(str(ckpt / 'tokenizer.json'))
    conds = Conditionals.load(ckpt / 'conds.pt', map_location=torch.device(device)).to(device) if (ckpt / 'conds.pt').exists() else None
    return ChatterboxTTS(t3, s3gen, ve, tokenizer, device, conds=conds)


def main():
    jobs = json.load(open(sys.argv[1], encoding='utf-8'))
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    print(f'[chatterbox] {len(jobs)} lines on {device}', flush=True)
    t0 = time.time()
    model = load_lean(snapshot_dir(), device)
    print(f'[chatterbox] model loaded in {time.time() - t0:.1f} s', flush=True)
    if device == 'cuda':
        print(f'[chatterbox] VRAM in use {torch.cuda.memory_allocated() / 2**30:.2f} GiB', flush=True)
    for i, job in enumerate(jobs):
        t1 = time.time()
        torch.manual_seed(int(job.get('seed', 1)))
        wav = model.generate(
            job['text'],
            audio_prompt_path=job['ref'],
            exaggeration=float(job.get('exaggeration', 0.5)),
            cfg_weight=float(job.get('cfg', 0.5)),
            temperature=float(job.get('temperature', 0.8)),
        )
        torchaudio.save(job['out'], wav.cpu(), model.sr)
        print(f'[chatterbox] {i + 1}/{len(jobs)} {os.path.basename(job["out"])} {wav.shape[-1] / model.sr:.1f} s of audio in {time.time() - t1:.1f} s', flush=True)
    if device == 'cuda':
        torch.cuda.empty_cache()


if __name__ == '__main__':
    main()
