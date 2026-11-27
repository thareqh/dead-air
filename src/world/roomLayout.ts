/**
 * Shared, dependency-free description of a baked room: primitives, their
 * faces, and where each face lives in the lightmap atlas.
 *
 * Imported by BOTH the game (to build geometry + lightmap UVs) and the
 * offline baker in tools/ (to know which world point each texel represents),
 * so the two can never disagree. Keep this file free of imports and of
 * non-erasable TypeScript so Node can run it directly.
 */

export interface PrimDef {
  /** 'box' or 'cyl' */
  t: string;
  /** centre */
  p: number[];
  /** box: full size */
  s?: number[];
  /** cylinder: radius, height, axis ('x' | 'y' | 'z') */
  r?: number;
  h?: number;
  axis?: string;
  /** box: rotation about Y in degrees */
  yaw?: number;
  /** material key */
  m: string;
  /** box: which faces exist. Default: all except the bottom when resting on y=0. */
  faces?: string[];
  collide?: boolean;
  /** lightmap density multiplier */
  lm?: number;
  /** unlit glowing surface, e.g. "#ffb060"; not lightmapped */
  emissive?: string;
  emissiveIntensity?: number;
  /** comment for humans */
  n?: string;
}

export interface AtlasDef {
  texelsPerMeter: number;
  padding: number;
  /** how far (m) edge texels are pulled inside the face before sampling */
  inset: number;
}

export type Vec = [number, number, number];

/** kind 0: flat rectangle (box face or cylinder cap). kind 1: cylinder side. */
export interface Chart {
  prim: number;
  face: number;
  kind: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** flat: face centre. side: cylinder centre. */
  c: Vec;
  /** flat: normal. side: axis. */
  n: Vec;
  u: Vec;
  v: Vec;
  /** flat: half extents along u and v. side: hu = radius, hv = half height. */
  hu: number;
  hv: number;
}

export interface RoomLayout {
  size: number;
  charts: Chart[];
  /** chart index for (prim * 8 + face), or -1 */
  chartOf: Int32Array;
}

export const FACE_NAMES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];

/** Per box face: normal, u, v (u x v = n) and which half-size indexes span u and v. */
export const BOX_FACES: Array<{ n: Vec; u: Vec; v: Vec; iu: number; iv: number; in: number }> = [
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0], iu: 2, iv: 1, in: 0 },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], iu: 2, iv: 1, in: 0 },
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1], iu: 0, iv: 2, in: 1 },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], iu: 0, iv: 2, in: 1 },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], iu: 0, iv: 1, in: 2 },
  { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0], iu: 0, iv: 1, in: 2 },
];

/** Cylinder basis (axis A, then B, C with B x C = A). */
export function cylBasis(axis: string | undefined): { A: Vec; B: Vec; C: Vec } {
  if (axis === 'x') return { A: [1, 0, 0], B: [0, 1, 0], C: [0, 0, 1] };
  if (axis === 'z') return { A: [0, 0, 1], B: [1, 0, 0], C: [0, 1, 0] };
  return { A: [0, 1, 0], B: [0, 0, 1], C: [1, 0, 0] };
}

/** Rotate a vector about Y (three.js convention). */
export function rotY(v: Vec, deg: number): Vec {
  if (!deg) return v;
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

function num(a: number[] | undefined, i: number): number {
  return a?.[i] ?? 0;
}

/** Faces a box actually has. */
export function boxFaces(prim: PrimDef): number[] {
  if (prim.faces) return prim.faces.map((f) => FACE_NAMES.indexOf(f)).filter((i) => i >= 0);
  const bottom = num(prim.p, 1) - num(prim.s, 1) / 2;
  return bottom < 0.005 ? [0, 1, 2, 4, 5] : [0, 1, 2, 3, 4, 5];
}

/** Deterministic chart list + shelf packing. Same input always gives the same atlas. */
export function layoutRoom(prims: PrimDef[], atlas: AtlasDef): RoomLayout {
  const charts: Chart[] = [];
  const texels = (len: number, lm: number): number =>
    Math.max(2, Math.ceil(len * atlas.texelsPerMeter * lm) + 1);

  prims.forEach((prim, pi) => {
    if (prim.emissive) return;
    const lm = prim.lm ?? 1;
    const p: Vec = [num(prim.p, 0), num(prim.p, 1), num(prim.p, 2)];
    if (prim.t === 'cyl') {
      const r = prim.r ?? 0.1;
      const h = prim.h ?? 1;
      const { A, B, C } = cylBasis(prim.axis);
      charts.push({
        prim: pi, face: 0, kind: 1, x: 0, y: 0,
        w: texels(2 * Math.PI * r, lm), h: texels(h, lm),
        c: p, n: A, u: B, v: C, hu: r, hv: h / 2,
      });
      for (const sign of [1, -1]) {
        charts.push({
          prim: pi, face: sign > 0 ? 1 : 2, kind: 0, x: 0, y: 0,
          w: texels(2 * r, lm), h: texels(2 * r, lm),
          c: [p[0] + A[0] * (h / 2) * sign, p[1] + A[1] * (h / 2) * sign, p[2] + A[2] * (h / 2) * sign],
          n: [A[0] * sign, A[1] * sign, A[2] * sign], u: B, v: C, hu: r, hv: r,
        });
      }
      return;
    }
    const half = [num(prim.s, 0) / 2, num(prim.s, 1) / 2, num(prim.s, 2) / 2];
    for (const fi of boxFaces(prim)) {
      const f = BOX_FACES[fi]!;
      const n = rotY(f.n, prim.yaw ?? 0);
      const hn = half[f.in]!;
      const local: Vec = [f.n[0] * hn, f.n[1] * hn, f.n[2] * hn];
      const off = rotY(local, prim.yaw ?? 0);
      const hu = half[f.iu]!;
      const hv = half[f.iv]!;
      charts.push({
        prim: pi, face: fi, kind: 0, x: 0, y: 0,
        w: texels(hu * 2, lm), h: texels(hv * 2, lm),
        c: [p[0] + off[0], p[1] + off[1], p[2] + off[2]],
        n, u: rotY(f.u, prim.yaw ?? 0), v: rotY(f.v, prim.yaw ?? 0), hu, hv,
      });
    }
  });

  // Shelf packing, tallest first; ties broken by original order (stable).
  const order = charts.map((_, i) => i).sort((a, b) => charts[b]!.h - charts[a]!.h || a - b);
  let size = 128;
  for (;;) {
    let x = atlas.padding;
    let y = atlas.padding;
    let shelf = 0;
    let fits = true;
    for (const i of order) {
      const ch = charts[i]!;
      if (ch.w + atlas.padding * 2 > size) {
        fits = false;
        break;
      }
      if (x + ch.w + atlas.padding > size) {
        x = atlas.padding;
        y += shelf + atlas.padding;
        shelf = 0;
      }
      if (y + ch.h + atlas.padding > size) {
        fits = false;
        break;
      }
      ch.x = x;
      ch.y = y;
      x += ch.w + atlas.padding;
      shelf = Math.max(shelf, ch.h);
    }
    if (fits) break;
    size *= 2;
    if (size > 4096) throw new Error('Lightmap atlas does not fit in 4096');
  }

  const chartOf = new Int32Array(prims.length * 8).fill(-1);
  charts.forEach((ch, i) => (chartOf[ch.prim * 8 + ch.face] = i));
  return { size, charts, chartOf };
}

/**
 * Lightmap UV for a point on a flat chart, a and b in [-1, 1] across the face.
 * Corners map to the centres of the first/last texel, so bilinear filtering
 * never reads outside the chart.
 */
export function chartUV(ch: Chart, a: number, b: number, size: number, out: number[], o: number): void {
  out[o] = (ch.x + 0.5 + ((a + 1) / 2) * (ch.w - 1)) / size;
  out[o + 1] = (ch.y + 0.5 + ((b + 1) / 2) * (ch.h - 1)) / size;
}

/** World position and normal represented by texel (i, j) of a chart. */
export function chartSample(ch: Chart, i: number, j: number, inset: number, pos: number[], nrm: number[]): void {
  const ta = ch.w > 1 ? i / (ch.w - 1) : 0.5;
  const tb = ch.h > 1 ? j / (ch.h - 1) : 0.5;
  if (ch.kind === 1) {
    const phi = ta * Math.PI * 2;
    const cs = Math.cos(phi);
    const sn = Math.sin(phi);
    const lim = Math.max(0, ch.hv - Math.min(inset, ch.hv * 0.5));
    const t = Math.max(-lim, Math.min(lim, (tb * 2 - 1) * ch.hv));
    for (let k = 0; k < 3; k++) {
      const radial = ch.u[k]! * cs + ch.v[k]! * sn;
      nrm[k] = radial;
      pos[k] = ch.c[k]! + ch.n[k]! * t + radial * ch.hu;
    }
    return;
  }
  const limU = Math.max(0, ch.hu - Math.min(inset, ch.hu * 0.5));
  const limV = Math.max(0, ch.hv - Math.min(inset, ch.hv * 0.5));
  const a = Math.max(-limU, Math.min(limU, (ta * 2 - 1) * ch.hu));
  const b = Math.max(-limV, Math.min(limV, (tb * 2 - 1) * ch.hv));
  for (let k = 0; k < 3; k++) {
    nrm[k] = ch.n[k]!;
    pos[k] = ch.c[k]! + ch.u[k]! * a + ch.v[k]! * b;
  }
}

/** Cheap fingerprint of the geometry that a bake depends on; detects stale lightmaps. */
export function roomHash(prims: PrimDef[], atlas: AtlasDef): string {
  const text = JSON.stringify(prims.map((p) => [p.t, p.p, p.s, p.r, p.h, p.axis, p.yaw, p.faces, p.lm, p.emissive ? 1 : 0])) + JSON.stringify(atlas);
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(16);
}
