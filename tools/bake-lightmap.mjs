// Offline lightmap baker. Run: node tools/bake-lightmap.mjs <levelId>
//
// Reads src/data/levels/<id>.json, traces direct light (sun, sky portal, point
// lights) plus diffuse bounces against the room's boxes, and writes
// public/assets/lightmaps/<id>.png (+ .json with a layout hash).
//
// The atlas layout comes from src/world/roomLayout.ts, the same module the
// game uses to build lightmap UVs, so texels and geometry always agree.
// Texel values are irradiance / emax, sRGB-encoded for precision in the darks.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chartSample, layoutRoom, roomHash } from '../src/world/roomLayout.ts';

const id = process.argv[2] ?? 'lookdev';
const root = new URL('..', import.meta.url);
const room = JSON.parse(readFileSync(new URL(`src/data/levels/${id}.json`, root), 'utf8'));
const B = room.bake;
const t0 = Date.now();

// ------------------------------------------------------------------ helpers
let seed = 0x9e3779b9;
const rnd = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const hex = (h) => [1, 3, 5].map((i) => srgbToLin(parseInt(h.slice(i, i + 2), 16) / 255));
const norm = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

// ------------------------------------------------------------------ material albedo
function textureAverage(tex) {
  const file = new URL(`public/assets/textures/${tex}_diff.jpg`, root);
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file.pathname.replace(/^\/([A-Za-z]:)/, '$1'), '-vf', 'scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  return [srgbToLin(raw[0] / 255), srgbToLin(raw[1] / 255), srgbToLin(raw[2] / 255)];
}
const albedo = {};
for (const [key, m] of Object.entries(room.materials)) {
  if (m.tex) {
    const avg = textureAverage(m.tex);
    const tint = m.tint ? hex(m.tint) : [1, 1, 1];
    albedo[key] = avg.map((c, i) => c * tint[i]);
  } else albedo[key] = hex(m.color);
}

// ------------------------------------------------------------------ occluders
const prims = room.prims;
const layout = layoutRoom(prims, room.atlas);
const size = layout.size;
const occ = [];
prims.forEach((p, i) => {
  if (p.m === 'none' || p.emissive) return;
  if (p.t === 'cyl') {
    const h2 = p.h / 2;
    const half = p.axis === 'x' ? [h2, p.r, p.r] : p.axis === 'z' ? [p.r, p.r, h2] : [p.r, h2, p.r];
    occ.push({ i, cyl: true, axis: p.axis ?? 'y', r: p.r, c: p.p, h: half, cs: 1, sn: 0, e: half });
  } else {
    const a = ((p.yaw ?? 0) * Math.PI) / 180;
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    const h = [p.s[0] / 2, p.s[1] / 2, p.s[2] / 2];
    occ.push({ i, cyl: false, c: p.p, h, cs, sn, rot: !!p.yaw, e: [Math.abs(h[0] * cs) + Math.abs(h[2] * sn), h[1], Math.abs(h[0] * sn) + Math.abs(h[2] * cs)] });
  }
});

const EPS = 1e-5;
let hitAxis = 0;
/** Ray vs box centred at the origin. Returns entry distance, or -1 (also when the origin is inside). */
function slab(ox, oy, oz, dx, dy, dz, hx, hy, hz) {
  let tmin = -Infinity;
  let tmax = Infinity;
  let ax = 0;
  if (Math.abs(dx) < 1e-9) {
    if (ox < -hx || ox > hx) return -1;
  } else {
    let t1 = (-hx - ox) / dx;
    let t2 = (hx - ox) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) { tmin = t1; ax = 0; }
    if (t2 < tmax) tmax = t2;
  }
  if (Math.abs(dy) < 1e-9) {
    if (oy < -hy || oy > hy) return -1;
  } else {
    let t1 = (-hy - oy) / dy;
    let t2 = (hy - oy) / dy;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) { tmin = t1; ax = 1; }
    if (t2 < tmax) tmax = t2;
  }
  if (Math.abs(dz) < 1e-9) {
    if (oz < -hz || oz > hz) return -1;
  } else {
    let t1 = (-hz - oz) / dz;
    let t2 = (hz - oz) / dz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) { tmin = t1; ax = 2; }
    if (t2 < tmax) tmax = t2;
  }
  if (tmin > tmax || tmin <= EPS) return -1;
  hitAxis = ax;
  return tmin;
}

let hitPrim = -1;
let hitFace = -1;
/** Nearest hit distance (Infinity if none). With `any`, returns at the first hit closer than maxT. */
function trace(ox, oy, oz, dx, dy, dz, maxT, any) {
  let best = maxT;
  hitPrim = -1;
  for (let k = 0; k < occ.length; k++) {
    const o = occ[k];
    const lx = ox - o.c[0];
    const ly = oy - o.c[1];
    const lz = oz - o.c[2];
    let t = slab(lx, ly, lz, dx, dy, dz, o.e[0], o.e[1], o.e[2]);
    if (t < 0 || t >= best) continue;
    let axis = hitAxis;
    let ddx = dx, ddy = dy, ddz = dz;
    if (o.rot) {
      const rx = lx * o.cs - lz * o.sn;
      const rz = lx * o.sn + lz * o.cs;
      ddx = dx * o.cs - dz * o.sn;
      ddz = dx * o.sn + dz * o.cs;
      t = slab(rx, ly, rz, ddx, dy, ddz, o.h[0], o.h[1], o.h[2]);
      if (t < 0 || t >= best) continue;
      axis = hitAxis;
    }
    if (any) return t;
    best = t;
    hitPrim = o.i;
    const d = axis === 0 ? ddx : axis === 1 ? ddy : ddz;
    hitFace = axis * 2 + (d > 0 ? 1 : 0);
    if (o.cyl) hitFace = -1;
  }
  return hitPrim >= 0 ? best : Infinity;
}

function insideAny(x, y, z, self) {
  for (const o of occ) {
    if (o.i === self) continue;
    const lx = x - o.c[0];
    const ly = y - o.c[1];
    const lz = z - o.c[2];
    if (o.cyl) {
      const [a, r1, r2] = o.axis === 'x' ? [lx, ly, lz] : o.axis === 'z' ? [lz, lx, ly] : [ly, lz, lx];
      if (Math.abs(a) < prims[o.i].h / 2 && r1 * r1 + r2 * r2 < o.r * o.r) return true;
      continue;
    }
    const rx = lx * o.cs - lz * o.sn;
    const rz = lx * o.sn + lz * o.cs;
    if (Math.abs(rx) < o.h[0] && Math.abs(ly) < o.h[1] && Math.abs(rz) < o.h[2]) return true;
  }
  return false;
}

// ------------------------------------------------------------------ texel samples
const N = size * size;
// one spare slot at index N is used as scratch space for light probes
const pos = new Float32Array(N * 3 + 3);
const nrm = new Float32Array(N * 3 + 3);
const valid = new Uint8Array(N); // 0 unused, 1 valid, 2 chart texel but buried in geometry
const texelPrim = new Int32Array(N).fill(-1);
const texels = [];
{
  const p = [0, 0, 0];
  const n = [0, 0, 0];
  for (const ch of layout.charts) {
    for (let j = 0; j < ch.h; j++)
      for (let i = 0; i < ch.w; i++) {
        const idx = (ch.y + j) * size + ch.x + i;
        chartSample(ch, i, j, room.atlas.inset, p, n);
        const px = p[0] + n[0] * 0.006, py = p[1] + n[1] * 0.006, pz = p[2] + n[2] * 0.006;
        pos.set([px, py, pz], idx * 3);
        nrm.set(n, idx * 3);
        texelPrim[idx] = ch.prim;
        if (insideAny(px, py, pz, ch.prim)) valid[idx] = 2;
        else {
          valid[idx] = 1;
          texels.push(idx);
        }
      }
  }
}
console.log(`[bake] ${id}: atlas ${size}, ${layout.charts.length} charts, ${texels.length} texels, ${occ.length} occluders`);

// ------------------------------------------------------------------ direct light
const lights = room.lights.filter((l) => !l.dynamic).map((l) => ({ ...l, rgb: hex(l.color), d: l.dir ? norm(l.dir) : null }));
function direct(idx, out) {
  const x = pos[idx * 3], y = pos[idx * 3 + 1], z = pos[idx * 3 + 2];
  const nx = nrm[idx * 3], ny = nrm[idx * 3 + 1], nz = nrm[idx * 3 + 2];
  let r = 0, g = 0, b = 0;
  for (const l of lights) {
    if (l.type === 'sun') {
      const spread = Math.tan(((l.spreadDeg ?? 1) * Math.PI) / 180);
      let sum = 0;
      for (let s = 0; s < B.directSamples; s++) {
        const w = norm([-l.d[0] + (rnd() - 0.5) * 2 * spread, -l.d[1] + (rnd() - 0.5) * 2 * spread, -l.d[2] + (rnd() - 0.5) * 2 * spread]);
        const c = nx * w[0] + ny * w[1] + nz * w[2];
        if (c <= 0) continue;
        if (trace(x, y, z, w[0], w[1], w[2], 100, true) === Infinity) sum += c;
      }
      const e = (l.irradiance * sum) / B.directSamples;
      r += l.rgb[0] * e; g += l.rgb[1] * e; b += l.rgb[2] * e;
    } else if (l.type === 'sky') {
      const side = Math.round(Math.sqrt(B.skySamples));
      const area = 4 * Math.hypot(...l.u) * Math.hypot(...l.v);
      let sum = 0;
      for (let a = 0; a < side; a++)
        for (let c2 = 0; c2 < side; c2++) {
          const fa = ((a + rnd()) / side) * 2 - 1;
          const fb = ((c2 + rnd()) / side) * 2 - 1;
          const qx = l.c[0] + l.u[0] * fa + l.v[0] * fb - x;
          const qy = l.c[1] + l.u[1] * fa + l.v[1] * fb - y;
          const qz = l.c[2] + l.u[2] * fa + l.v[2] * fb - z;
          const d2 = qx * qx + qy * qy + qz * qz;
          const d = Math.sqrt(d2);
          const wx = qx / d, wy = qy / d, wz = qz / d;
          const cx = nx * wx + ny * wy + nz * wz;
          const cl = -(l.nrm[0] * wx + l.nrm[1] * wy + l.nrm[2] * wz);
          if (cx <= 0 || cl <= 0) continue;
          if (trace(x, y, z, wx, wy, wz, d - 0.02, true) === Infinity) sum += (cx * cl) / Math.max(d2, 0.05);
        }
      const e = (l.radiance * area * sum) / (side * side);
      r += l.rgb[0] * e; g += l.rgb[1] * e; b += l.rgb[2] * e;
    } else {
      let sum = 0;
      const rad = l.radius ?? 0.02;
      for (let s = 0; s < B.directSamples; s++) {
        const qx = l.p[0] + (rnd() - 0.5) * 2 * rad - x;
        const qy = l.p[1] + (rnd() - 0.5) * 2 * rad - y;
        const qz = l.p[2] + (rnd() - 0.5) * 2 * rad - z;
        const d2 = qx * qx + qy * qy + qz * qz;
        const d = Math.sqrt(d2);
        const wx = qx / d, wy = qy / d, wz = qz / d;
        const c = nx * wx + ny * wy + nz * wz;
        if (c <= 0) continue;
        let att = 1;
        if (l.d) {
          const ca = -(l.d[0] * wx + l.d[1] * wy + l.d[2] * wz);
          const outer = Math.cos(((l.coneDeg ?? 60) * Math.PI) / 180);
          const inner = Math.cos(((l.coneDeg ?? 60) * 0.6 * Math.PI) / 180);
          const tt = Math.min(1, Math.max(0, (ca - outer) / (inner - outer)));
          att = tt * tt * (3 - 2 * tt);
          if (att <= 0) continue;
        }
        if (trace(x, y, z, wx, wy, wz, d - 0.02, true) === Infinity) sum += (c * att) / Math.max(d2, 0.01);
      }
      const e = (l.intensity * sum) / B.directSamples;
      r += l.rgb[0] * e; g += l.rgb[1] * e; b += l.rgb[2] * e;
    }
  }
  out[idx * 3] = r; out[idx * 3 + 1] = g; out[idx * 3 + 2] = b;
}

const directBuf = new Float32Array(N * 3 + 3);
for (const idx of texels) direct(idx, directBuf);
console.log(`[bake] direct done ${((Date.now() - t0) / 1000).toFixed(1)}s`);

// ------------------------------------------------------------------ bounces
function primAverages(buf) {
  const sum = new Float64Array(prims.length * 3);
  const cnt = new Float64Array(prims.length);
  for (const idx of texels) {
    const p = texelPrim[idx];
    sum[p * 3] += buf[idx * 3]; sum[p * 3 + 1] += buf[idx * 3 + 1]; sum[p * 3 + 2] += buf[idx * 3 + 2];
    cnt[p]++;
  }
  for (let p = 0; p < prims.length; p++) if (cnt[p]) for (let k = 0; k < 3; k++) sum[p * 3 + k] /= cnt[p];
  return sum;
}

const ao = new Float32Array(N); // fraction of the hemisphere that is open for at least aoDistance
function gather(prev, withAo) {
  const avg = primAverages(prev);
  const out = new Float32Array(N * 3);
  const aoDist = B.ambient?.aoDistance ?? 1.5;
  for (const idx of texels) {
    const x = pos[idx * 3], y = pos[idx * 3 + 1], z = pos[idx * 3 + 2];
    const nx = nrm[idx * 3], ny = nrm[idx * 3 + 1], nz = nrm[idx * 3 + 2];
    // tangent frame
    let tx, ty, tz;
    if (Math.abs(ny) < 0.9) { tx = nz; ty = 0; tz = -nx; } else { tx = 0; ty = -nz; tz = ny; }
    const tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    let r = 0, g = 0, b = 0, open = 0;
    for (let s = 0; s < B.gatherSamples; s++) {
      const u1 = rnd(), u2 = rnd() * Math.PI * 2;
      const rr = Math.sqrt(u1), ca = Math.cos(u2) * rr, sa = Math.sin(u2) * rr, up = Math.sqrt(1 - u1);
      const dx = tx * ca + bx * sa + nx * up, dy = ty * ca + by * sa + ny * up, dz = tz * ca + bz * sa + nz * up;
      const t = trace(x, y, z, dx, dy, dz, 60, false);
      if (t > aoDist) open++;
      if (t === Infinity) continue; // escaped through the window: sky is handled as direct light
      const hp = hitPrim;
      const al = albedo[prims[hp].m] ?? [0.3, 0.3, 0.3];
      let er = avg[hp * 3], eg = avg[hp * 3 + 1], eb = avg[hp * 3 + 2];
      const ci = hitFace >= 0 ? layout.chartOf[hp * 8 + hitFace] : -1;
      if (ci >= 0) {
        const ch = layout.charts[ci];
        const hx = x + dx * t - ch.c[0], hy = y + dy * t - ch.c[1], hz = z + dz * t - ch.c[2];
        const a = (hx * ch.u[0] + hy * ch.u[1] + hz * ch.u[2]) / ch.hu;
        const bb = (hx * ch.v[0] + hy * ch.v[1] + hz * ch.v[2]) / ch.hv;
        const i = Math.min(ch.w - 1, Math.max(0, Math.round(((a + 1) / 2) * (ch.w - 1))));
        const j = Math.min(ch.h - 1, Math.max(0, Math.round(((bb + 1) / 2) * (ch.h - 1))));
        const h = (ch.y + j) * size + ch.x + i;
        if (valid[h] === 1) { er = prev[h * 3]; eg = prev[h * 3 + 1]; eb = prev[h * 3 + 2]; }
      } else if (hitFace >= 0) { er = eg = eb = 0; } // a face that is never drawn (outside of a wall)
      r += al[0] * er; g += al[1] * eg; b += al[2] * eb;
    }
    out[idx * 3] = r / B.gatherSamples; out[idx * 3 + 1] = g / B.gatherSamples; out[idx * 3 + 2] = b / B.gatherSamples;
    if (withAo) ao[idx] = open / B.gatherSamples;
  }
  return out;
}

const indirect = new Float32Array(N * 3);
let prev = directBuf;
for (let bounce = 0; bounce < B.bounces; bounce++) {
  prev = gather(prev, bounce === 0);
  for (let k = 0; k < indirect.length; k++) indirect[k] += prev[k] * (B.bounceBoost ?? 1);
  console.log(`[bake] bounce ${bounce + 1} done ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

// ------------------------------------------------------------------ denoise indirect (per chart, valid texels only)
function blur(buf) {
  const out = new Float32Array(buf);
  for (const ch of layout.charts)
    for (let j = 0; j < ch.h; j++)
      for (let i = 0; i < ch.w; i++) {
        const idx = (ch.y + j) * size + ch.x + i;
        if (valid[idx] !== 1) continue;
        let r = 0, g = 0, b = 0, w = 0;
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= ch.w || jj >= ch.h) continue;
            const q = (ch.y + jj) * size + ch.x + ii;
            if (valid[q] !== 1) continue;
            const k = di === 0 && dj === 0 ? 4 : di === 0 || dj === 0 ? 2 : 1;
            r += buf[q * 3] * k; g += buf[q * 3 + 1] * k; b += buf[q * 3 + 2] * k; w += k;
          }
        out[idx * 3] = r / w; out[idx * 3 + 1] = g / w; out[idx * 3 + 2] = b / w;
      }
  return out;
}
// Artistic fill: a faint ambient term shaped by ambient occlusion, so unlit
// corners stay readable instead of going to pure black.
if (B.ambient) {
  const amb = hex(B.ambient.color).map((c) => c * B.ambient.irradiance);
  for (const idx of texels) for (let k = 0; k < 3; k++) indirect[idx * 3 + k] += amb[k] * ao[idx];
}
const smooth = blur(blur(indirect));
const total = new Float32Array(N * 3);
for (let k = 0; k < total.length; k++) total[k] = directBuf[k] + smooth[k];

// ------------------------------------------------------------------ fill buried texels, then padding
const filled = Uint8Array.from(valid, (v) => (v === 1 ? 1 : 0));
for (const ch of layout.charts) {
  for (let pass = 0; pass < ch.w + ch.h; pass++) {
    const todo = [];
    for (let j = 0; j < ch.h; j++)
      for (let i = 0; i < ch.w; i++) {
        const idx = (ch.y + j) * size + ch.x + i;
        if (filled[idx]) continue;
        let r = 0, g = 0, b = 0, w = 0;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ii = i + di, jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= ch.w || jj >= ch.h) continue;
          const q = (ch.y + jj) * size + ch.x + ii;
          if (!filled[q]) continue;
          r += total[q * 3]; g += total[q * 3 + 1]; b += total[q * 3 + 2]; w++;
        }
        if (w) todo.push([idx, r / w, g / w, b / w]);
      }
    if (!todo.length) break;
    for (const [idx, r, g, b] of todo) { total[idx * 3] = r; total[idx * 3 + 1] = g; total[idx * 3 + 2] = b; filled[idx] = 1; }
  }
  // replicate edges into the padding ring
  const P = room.atlas.padding;
  for (let j = -P; j < ch.h + P; j++)
    for (let i = -P; i < ch.w + P; i++) {
      if (i >= 0 && j >= 0 && i < ch.w && j < ch.h) continue;
      const si = Math.min(ch.w - 1, Math.max(0, i)), sj = Math.min(ch.h - 1, Math.max(0, j));
      const dst = (ch.y + j) * size + ch.x + i, src = (ch.y + sj) * size + ch.x + si;
      if (dst < 0 || dst >= N) continue;
      total[dst * 3] = total[src * 3]; total[dst * 3 + 1] = total[src * 3 + 1]; total[dst * 3 + 2] = total[src * 3 + 2];
    }
}

// ------------------------------------------------------------------ light probes
// A lattice of "ambient cubes" (irradiance arriving from +x -x +y -y +z -z).
// Models that have no lightmap UVs, and later anything that moves, are lit
// from the nearest probes so they sit in the same light as the room.
if (room.probes) {
  const P = room.probes;
  const [nx, ny, nz] = P.dims;
  const count = nx * ny * nz;
  const data = new Float32Array(count * 18);
  const ok = new Uint8Array(count);
  const avg = primAverages(total);
  const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const amb = B.ambient ? hex(B.ambient.color).map((c) => c * B.ambient.irradiance) : [0, 0, 0];
  const aoDist = B.ambient?.aoDistance ?? 1.5;
  const samples = P.samples ?? 48;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const pi = i + j * nx + k * nx * ny;
    const x = P.min[0] + i * P.spacing, y = P.min[1] + j * P.spacing, z = P.min[2] + k * P.spacing;
    if (insideAny(x, y, z, -1)) continue;
    ok[pi] = 1;
    dirs.forEach((d, di) => {
      pos.set([x, y, z], N * 3);
      nrm.set(d, N * 3);
      direct(N, directBuf);
      let r = directBuf[N * 3], g = directBuf[N * 3 + 1], b = directBuf[N * 3 + 2];
      let tx, ty, tz;
      if (Math.abs(d[1]) < 0.9) { tx = d[2]; ty = 0; tz = -d[0]; } else { tx = 0; ty = -d[2]; tz = d[1]; }
      const bx = d[1] * tz - d[2] * ty, by = d[2] * tx - d[0] * tz, bz = d[0] * ty - d[1] * tx;
      let ir = 0, ig = 0, ib = 0, open = 0;
      for (let s = 0; s < samples; s++) {
        const u1 = rnd(), u2 = rnd() * Math.PI * 2;
        const rr = Math.sqrt(u1), ca = Math.cos(u2) * rr, sa = Math.sin(u2) * rr, up = Math.sqrt(1 - u1);
        const dx = tx * ca + bx * sa + d[0] * up, dy = ty * ca + by * sa + d[1] * up, dz = tz * ca + bz * sa + d[2] * up;
        const t = trace(x, y, z, dx, dy, dz, 60, false);
        if (t > aoDist) open++;
        if (t === Infinity) continue;
        const hp = hitPrim;
        const al = albedo[prims[hp].m] ?? [0.3, 0.3, 0.3];
        let er = avg[hp * 3], eg = avg[hp * 3 + 1], eb = avg[hp * 3 + 2];
        const ci = hitFace >= 0 ? layout.chartOf[hp * 8 + hitFace] : -1;
        if (ci >= 0) {
          const ch = layout.charts[ci];
          const hx = x + dx * t - ch.c[0], hy = y + dy * t - ch.c[1], hz = z + dz * t - ch.c[2];
          const a = (hx * ch.u[0] + hy * ch.u[1] + hz * ch.u[2]) / ch.hu;
          const bb = (hx * ch.v[0] + hy * ch.v[1] + hz * ch.v[2]) / ch.hv;
          const ti = Math.min(ch.w - 1, Math.max(0, Math.round(((a + 1) / 2) * (ch.w - 1))));
          const tj = Math.min(ch.h - 1, Math.max(0, Math.round(((bb + 1) / 2) * (ch.h - 1))));
          const h = (ch.y + tj) * size + ch.x + ti;
          er = total[h * 3]; eg = total[h * 3 + 1]; eb = total[h * 3 + 2];
        }
        ir += al[0] * er; ig += al[1] * eg; ib += al[2] * eb;
      }
      const boost = B.bounceBoost ?? 1, o = open / samples;
      data[pi * 18 + di * 3] = r + (ir / samples) * boost + amb[0] * o;
      data[pi * 18 + di * 3 + 1] = g + (ig / samples) * boost + amb[1] * o;
      data[pi * 18 + di * 3 + 2] = b + (ib / samples) * boost + amb[2] * o;
    });
  }
  // probes buried in geometry copy their nearest valid neighbour
  for (let pi = 0; pi < count; pi++) {
    if (ok[pi]) continue;
    const i = pi % nx, j = Math.floor(pi / nx) % ny, k = Math.floor(pi / (nx * ny));
    let best = -1, bd = Infinity;
    for (let q = 0; q < count; q++) {
      if (!ok[q]) continue;
      const d2 = (q % nx - i) ** 2 + (Math.floor(q / nx) % ny - j) ** 2 + (Math.floor(q / (nx * ny)) - k) ** 2;
      if (d2 < bd) { bd = d2; best = q; }
    }
    if (best >= 0) data.copyWithin(pi * 18, best * 18, best * 18 + 18);
  }
  mkdirSync(new URL('public/assets/lightmaps/', root), { recursive: true });
  writeFileSync(new URL(`public/assets/lightmaps/${id}.probes.json`, root), JSON.stringify({ min: P.min, spacing: P.spacing, dims: P.dims, data: Array.from(data, (v) => Math.round(v * 10000) / 10000) }));
  console.log(`[bake] ${count} light probes done ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

// ------------------------------------------------------------------ encode
const rgb = Buffer.alloc(N * 3);
let peak = 0, clipped = 0;
for (let k = 0; k < N * 3; k++) {
  peak = Math.max(peak, total[k]);
  if (total[k] > B.emax) clipped++;
  const v = linToSrgb(Math.min(1, Math.max(0, total[k] / B.emax))) * 255 + (rnd() - 0.5);
  rgb[k] = Math.min(255, Math.max(0, Math.round(v)));
}
const outDir = new URL('public/assets/lightmaps/', root);
mkdirSync(outDir, { recursive: true });
const png = new URL(`${id}.png`, outDir).pathname.replace(/^\/([A-Za-z]:)/, '$1');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${size}x${size}`, '-i', '-', '-frames:v', '1', png], { input: rgb });
writeFileSync(new URL(`${id}.json`, outDir), JSON.stringify({ id, size, charts: layout.charts.length, hash: roomHash(prims, room.atlas), emax: B.emax }));
console.log(`[bake] wrote ${id}.png  peak irradiance ${peak.toFixed(2)} (emax ${B.emax}, ${clipped} clipped values)  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
