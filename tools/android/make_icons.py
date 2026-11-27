"""The app's launcher icon and splash, drawn here (original art, no assets).

The icon: a line of signal that goes flat in the middle (dead air), with the red mast beacon above.
The splash: the title, wide-spaced, warm on black, as on the title screen.

Run from the project root:  python tools/android/make_icons.py
Writes into android/app/src/main/res (mipmaps, adaptive-icon foreground, splash drawables).
"""
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RES = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res')
BG = (6, 6, 8)
INK = (217, 212, 200)
WARM = (217, 154, 78)
RED = (232, 44, 24)
SERIF = 'C:/Windows/Fonts/pala.ttf'


def signal(size, area, scale=4):
    """The mark, drawn at `scale`x on a transparent canvas: `area` is the fraction of the canvas it may use."""
    S = size * scale
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    pad = S * (1 - area) / 2
    x0, x1 = pad, S - pad
    cy = S * 0.56
    amp = (x1 - x0) * 0.2
    rnd = random.Random(1987)
    pts = []
    n = 160
    for i in range(n + 1):
        t = i / n
        x = x0 + (x1 - x0) * t
        # loud at the edges, dying away to a flat line across the middle
        env = max(0.0, abs(t - 0.5) * 2 - 0.34) / 0.66
        env = env ** 1.4
        y = cy + amp * env * (math.sin(t * 61) * 0.6 + (rnd.random() - 0.5) * 0.9)
        pts.append((x, y))
    w = max(2, int(S * 0.028))
    d.line(pts, fill=WARM + (255,), width=w, joint='curve')
    # the mast beacon, with a glow
    r = S * 0.05
    bx, by = S / 2, cy - (x1 - x0) * 0.34
    glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([bx - r * 3, by - r * 3, bx + r * 3, by + r * 3], fill=RED + (90,))
    glow = glow.filter(ImageFilter.GaussianBlur(r * 1.4))
    im = Image.alpha_composite(glow, im)
    d = ImageDraw.Draw(im)
    d.ellipse([bx - r, by - r, bx + r, by + r], fill=RED + (255,))
    return im.resize((size, size), Image.LANCZOS)


def save(im, *parts):
    p = os.path.join(RES, *parts)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    im.save(p)


DENSITY = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for name, k in DENSITY.items():
    # legacy square and round icons (48 dp)
    s = int(48 * k)
    sq = Image.new('RGBA', (s, s), BG + (255,))
    sq = Image.alpha_composite(sq, signal(s, 0.78))
    mask = Image.new('L', (s * 4, s * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s * 4 - 1, s * 4 - 1], radius=s * 4 * 0.16, fill=255)
    mask = mask.resize((s, s), Image.LANCZOS)
    rounded = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    rounded.paste(sq, (0, 0), mask)
    save(rounded, f'mipmap-{name}', 'ic_launcher.png')
    circ = Image.new('L', (s * 4, s * 4), 0)
    ImageDraw.Draw(circ).ellipse([0, 0, s * 4 - 1, s * 4 - 1], fill=255)
    circ = circ.resize((s, s), Image.LANCZOS)
    round_im = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    round_im.paste(sq, (0, 0), circ)
    save(round_im, f'mipmap-{name}', 'ic_launcher_round.png')
    # adaptive icon foreground (108 dp, the mark inside the 66 dp safe zone)
    f = int(108 * k)
    save(signal(f, 0.52), f'mipmap-{name}', 'ic_launcher_foreground.png')

# the adaptive icon's background
with open(os.path.join(RES, 'values', 'ic_launcher_background.xml'), 'w', encoding='utf-8', newline='\n') as fh:
    fh.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#060608</color>\n</resources>\n')


def splash(w, h):
    im = Image.new('RGB', (w, h), BG)
    d = ImageDraw.Draw(im)
    size = int(min(w, h) * 0.085)
    font = ImageFont.truetype(SERIF, size)
    text = 'D E A D   A I R'
    tw = d.textlength(text, font=font)
    d.text(((w - tw) / 2, h / 2 - size * 0.7), text, font=font, fill=INK)
    return im


for folder in os.listdir(RES):
    p = os.path.join(RES, folder, 'splash.png')
    if os.path.exists(p):
        w, h = Image.open(p).size
        splash(w, h).save(p)
print('icons and splash written to', RES)
