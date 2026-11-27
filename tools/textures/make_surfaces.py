"""
Surface textures for the archive shelving, the transmitter cabinets and the steel lockers:
diffuse, normal and ARM (ambient occlusion, roughness, metalness) maps, tiling, in the same
form as the Poly Haven textures the levels already use (public/assets/textures/<name>_{diff,nor,arm}.jpg).

The levels project textures by world position (tools/blender/bake_room.py: UV = world / scale), so each
texture is drawn to a known real size and lines up with the geometry's spacing:
  tape_spines        1.92 m tile: shelves every 0.48 m, boxes from 0.095 m above each shelf
  transmitter_panel  1.20 m tile: rack modules from the floor up
  painted_steel      1.20 m tile: painted steel (cabinets, lockers, shelving), a seam every 0.60 m

Run: python tools/textures/make_surfaces.py
"""
import math
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'assets', 'textures')
FONTS = 'C:/Windows/Fonts/'


def font(name, size):
    for f in (name, 'arialn.ttf', 'arial.ttf'):
        try:
            return ImageFont.truetype(FONTS + f, size)
        except OSError:
            continue
    return ImageFont.load_default()


def noise(n, scale, seed):
    """Smooth value noise in [0, 1], tiling, n x n."""
    rng = np.random.default_rng(seed)
    g = rng.random((scale, scale))
    x = np.linspace(0, scale, n, endpoint=False)
    i0 = np.floor(x).astype(int) % scale
    i1 = (i0 + 1) % scale
    f = x - np.floor(x)
    f = f * f * (3 - 2 * f)
    a = g[i0][:, i0] * (1 - f)[None, :] + g[i0][:, i1] * f[None, :]
    b = g[i1][:, i0] * (1 - f)[None, :] + g[i1][:, i1] * f[None, :]
    return a * (1 - f)[:, None] + b * f[:, None]


def fbm(n, seed, octaves=(4, 8, 16, 32, 64)):
    out = np.zeros((n, n))
    w = 1.0
    tot = 0
    for k, s in enumerate(octaves):
        out += noise(n, s, seed + k) * w
        tot += w
        w *= 0.55
    return out / tot


def height_to_normal(h, strength):
    """Tangent-space normal map from a height field (OpenGL convention, Y up)."""
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * strength
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * strength
    nz = np.ones_like(h)
    l = np.sqrt(dx * dx + dy * dy + nz * nz)
    nrm = np.stack([-dx / l, dy / l, nz / l], axis=-1)
    return Image.fromarray(((nrm * 0.5 + 0.5) * 255).astype(np.uint8))


def save(name, diff, height, rough, ao, metal=None, strength=6.0):
    n = diff.size[0]
    diff.convert('RGB').save(os.path.join(OUT, name + '_diff.jpg'), quality=90)
    height_to_normal(height, strength).save(os.path.join(OUT, name + '_nor.jpg'), quality=92)
    m = metal if metal is not None else np.zeros((n, n))
    arm = np.stack([ao, rough, m], axis=-1)
    Image.fromarray((np.clip(arm, 0, 1) * 255).astype(np.uint8)).save(os.path.join(OUT, name + '_arm.jpg'), quality=92)
    avg = np.asarray(diff.convert('RGB')).reshape(-1, 3).mean(axis=0) / 255.0
    lin = tuple(round(float(((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92), 3) for c in avg)
    print('%s: %dpx, linear average %s' % (name, n, lin))


# ---------------------------------------------------------------- tape spines
def tape_spines(n=2048, metres=1.92, seed=11):
    rnd = random.Random(seed)
    ppm = n / metres
    img = Image.new('RGB', (n, n), (40, 34, 28))
    d = ImageDraw.Draw(img)
    height = np.zeros((n, n))
    rough = np.full((n, n), 0.86)
    ao = np.ones((n, n))
    hand = [font('Inkfree.ttf', 26), font('segoepr.ttf', 22), font('Inkfree.ttf', 30)]
    stamp = font('arialnb.ttf', 16)
    boards = [(0.095 + k * 0.48) for k in range(4)]  # box bottoms within the tile (world y)
    COLOURS = [(150, 120, 82), (160, 130, 90), (136, 108, 74), (172, 150, 112), (118, 112, 92), (96, 100, 82), (128, 58, 44), (42, 40, 38), (155, 146, 120)]
    for b in boards:
        y0 = n - int((b + 0.34) * ppm)  # top of the band (image rows grow downward)
        y1 = n - int(b * ppm)
        x = 0
        run = rnd.choice(COLOURS)
        while x < n:
            w = int(rnd.uniform(0.024, 0.05) * ppm)
            if rnd.random() < 0.3:
                run = rnd.choice(COLOURS)
            col = tuple(max(0, min(255, c + rnd.randint(-14, 14))) for c in run)
            if rnd.random() < 0.05:  # a gap: one box out, the back of the shelf in shadow
                d.rectangle([x, y0, x + w, y1], fill=(14, 12, 10))
                ao[y0:y1, x:x + w] = 0.35
                x += w
                continue
            # the box spine, a little proud of its neighbours or sunk back
            d.rectangle([x, y0 + rnd.randint(0, int(0.08 * ppm)), x + w - 2, y1], fill=col)
            height[y0:y1, x:x + w - 2] = rnd.uniform(0.2, 0.6)
            d.line([x + w - 2, y0, x + w - 2, y1], fill=(18, 15, 12), width=2)
            ao[y0:y1, max(0, x + w - 4):x + w] *= 0.55
            # paper label low on the spine, written in pen
            if rnd.random() < 0.85:
                lw = w - 6
                ly0 = y1 - int(rnd.uniform(0.14, 0.2) * ppm)
                ly1 = ly0 + int(rnd.uniform(0.07, 0.1) * ppm)
                paper = (226 + rnd.randint(-20, 8), 218 + rnd.randint(-22, 6), 196 + rnd.randint(-26, 4))
                d.rectangle([x + 3, ly0, x + 3 + lw, ly1], fill=paper)
                height[ly0:ly1, x + 3:x + 3 + lw] += 0.15
                rough[ly0:ly1, x + 3:x + 3 + lw] = 0.75
                # the number, written along the spine
                txt = rnd.choice(['%d' % rnd.randint(1, 412), 'R%d' % rnd.randint(10, 99), '%d/%d' % (rnd.randint(1, 28), rnd.randint(1, 12)), 'A-%d' % rnd.randint(1, 60), '87', '86', 'ns', 'Lsk', 'HO'])
                tile = Image.new('RGBA', (ly1 - ly0, lw), (0, 0, 0, 0))
                td = ImageDraw.Draw(tile)
                td.text((4, -2), txt, font=rnd.choice(hand), fill=(28, 34, 70, 230) if rnd.random() < 0.8 else (120, 20, 16, 230))
                tile = tile.rotate(90, expand=True)
                img.paste(tile, (x + 3, ly0), tile)
            # coloured dot or tape band now and then
            if rnd.random() < 0.18:
                cy = y1 - int(0.26 * ppm)
                d.ellipse([x + w // 2 - 5, cy - 5, x + w // 2 + 5, cy + 5], fill=rnd.choice([(170, 40, 30), (40, 90, 160), (220, 190, 60), (60, 130, 70)]))
            if rnd.random() < 0.12:
                ty = y0 + int(rnd.uniform(0.02, 0.08) * ppm)
                d.rectangle([x, ty, x + w - 2, ty + 12], fill=(200, 180, 120))
            if rnd.random() < 0.08:
                d.text((x + 4, y0 + 20), 'N.B.S.A.', font=stamp, fill=(50, 40, 30))
            x += w
        # dust settles on the box tops and darkens the bottoms
        ao[y0:y0 + 6, :] *= 0.8
        ao[y1 - 10:y1, :] *= 0.75
    # wear: grime, fibre, scuffs
    g = fbm(n, seed + 5)
    arr = np.asarray(img).astype(np.float32)
    arr *= (0.78 + 0.32 * g)[..., None]
    fibre = np.random.default_rng(seed).random((n, n)) * 16 - 8
    arr += fibre[..., None]
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    height = np.asarray(Image.fromarray((height * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32) / 255 + g * 0.05
    save('tape_spines', img, height, rough + (g - 0.5) * 0.1, ao * (0.85 + 0.15 * g), strength=5.0)


# ---------------------------------------------------------------- transmitter panels
def transmitter_panel(n=2048, metres=1.2, seed=23):
    rnd = random.Random(seed)
    ppm = n / metres
    base = (74, 84, 80)
    img = Image.new('RGB', (n, n), base)
    d = ImageDraw.Draw(img)
    height = np.full((n, n), 0.5)
    rough = np.full((n, n), 0.55)
    metal = np.full((n, n), 0.15)
    ao = np.ones((n, n))
    label = font('arialnb.ttf', 22)
    small = font('arialn.ttf', 16)
    y = 0.0
    while y < metres - 0.01:
        h = rnd.choice([0.044, 0.089, 0.133, 0.178, 0.222])  # rack units
        h = min(h, metres - y)
        top = n - int((y + h) * ppm)
        bot = n - int(y * ppm)
        shade = rnd.randint(-10, 10)
        face = (base[0] + shade, base[1] + shade, base[2] + shade - 2)
        d.rectangle([0, top, n, bot], fill=face)
        d.line([0, top, n, top], fill=(150, 160, 155), width=2)
        d.line([0, bot - 2, n, bot - 2], fill=(20, 24, 22), width=3)
        height[top:top + 3, :] = 0.8
        height[bot - 3:bot, :] = 0.2
        ao[bot - 6:bot, :] *= 0.6
        kind = rnd.random()
        for x0 in range(0, n, int(0.6 * ppm)):
            x1 = x0 + int(0.6 * ppm)
            # screws at each end of the module
            for sx in (x0 + 18, x1 - 18):
                for sy in ((top + 14, bot - 14) if bot - top > 60 else ((top + bot) // 2,)):
                    d.ellipse([sx - 6, sy - 6, sx + 6, sy + 6], fill=(150, 150, 140))
                    d.line([sx - 5, sy - 1, sx + 5, sy + 1], fill=(40, 40, 36), width=2)
                    height[sy - 6:sy + 6, sx - 6:sx + 6] = 0.9
                    metal[sy - 6:sy + 6, sx - 6:sx + 6] = 0.9
            if kind < 0.35 and bot - top > 70:
                # louvres
                for ly in range(top + 24, bot - 18, 14):
                    d.rectangle([x0 + 50, ly, x1 - 50, ly + 6], fill=(18, 20, 19))
                    height[ly:ly + 6, x0 + 50:x1 - 50] = 0.1
                    ao[ly:ly + 8, x0 + 50:x1 - 50] *= 0.5
            elif kind < 0.7:
                # engraved labels and toggles
                for k in range(4):
                    cx = x0 + 90 + k * int((x1 - x0 - 140) / 3)
                    cy = (top + bot) // 2
                    d.ellipse([cx - 10, cy - 10, cx + 10, cy + 10], fill=(30, 30, 30))
                    d.rectangle([cx - 3, cy - 22, cx + 3, cy], fill=(190, 190, 180))
                    height[cy - 10:cy + 10, cx - 10:cx + 10] = 0.75
                    txt = rnd.choice(['FIL', 'HT', 'PLATE', 'BIAS', 'AUX', 'MOD', 'LOCK', 'TX', 'RX', 'GAIN'])
                    d.text((cx - 18, cy + 14), txt, font=small, fill=(225, 225, 215))
            else:
                # a plate with a name engraved on it
                px0 = x0 + 70
                py0 = top + 10
                d.rectangle([px0, py0, px0 + 260, py0 + 34], fill=(40, 44, 42))
                d.text((px0 + 10, py0 + 6), rnd.choice(['P.A. STAGE 2', 'EXCITER', 'MONITOR RX', 'CARRIER 5.170', 'H.T. SUPPLY', 'DUMMY LOAD']), font=label, fill=(220, 220, 210))
        y += h
    # wear: paint chips, grime streaks running down, finger marks
    g = fbm(n, seed + 3)
    streak = noise(n, 64, seed + 9)
    streak = np.repeat(streak.mean(axis=0, keepdims=True), n, axis=0) * 0.6 + g * 0.4
    arr = np.asarray(img).astype(np.float32)
    arr *= (0.8 + 0.28 * g)[..., None]
    arr *= (0.88 + 0.16 * streak)[..., None]
    chips = (fbm(n, seed + 21, (96, 192, 384)) > 0.74)
    arr[chips] = arr[chips] * 0.55 + np.array([96, 94, 86]) * 0.45
    metal[chips] = 0.6
    rough[chips] = 0.4
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    save('transmitter_panel', img, height + g * 0.08, rough + (g - 0.5) * 0.12, ao, metal, strength=4.0)


# ---------------------------------------------------------------- painted steel: cabinets, lockers, shelving
def painted_steel(n=2048, metres=1.2, seed=37):
    rnd = random.Random(seed)
    ppm = n / metres
    base = (88, 104, 96)
    img = Image.new('RGB', (n, n), base)
    d = ImageDraw.Draw(img)
    height = np.full((n, n), 0.5)
    rough = np.full((n, n), 0.5)
    metal = np.full((n, n), 0.2)
    ao = np.ones((n, n))
    # a faint pressed seam every 0.6 m, as on any steel cabinet run
    for x in range(0, n, int(0.6 * ppm)):
        d.line([x, 0, x, n], fill=(70, 84, 77), width=2)
        height[:, x:x + 2] = 0.35
    g = fbm(n, seed + 1)
    arr = np.asarray(img).astype(np.float32)
    arr *= (0.76 + 0.32 * g)[..., None]
    # dents and scratches
    sc = Image.new('L', (n, n), 0)
    sd = ImageDraw.Draw(sc)
    for i in range(240):
        x = rnd.randint(0, n)
        y = rnd.randint(0, n)
        sd.line([x, y, x + rnd.randint(-120, 120), y + rnd.randint(-20, 20)], fill=rnd.randint(80, 200), width=rnd.choice([1, 1, 2]))
    s = np.asarray(sc).astype(np.float32) / 255
    arr = arr * (1 - s[..., None] * 0.5) + np.array([170, 165, 150]) * s[..., None] * 0.5
    chips = (fbm(n, seed + 11, (96, 192, 384)) > 0.75)
    arr[chips] = arr[chips] * 0.5 + np.array([92, 62, 44]) * 0.5  # rust where the paint is gone
    rough[chips] = 0.8
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    save('painted_steel', img, height + g * 0.06 - s * 0.05, rough + (g - 0.5) * 0.1, ao, metal, strength=4.0)


if __name__ == '__main__':
    tape_spines()
    transmitter_panel()
    painted_steel()
