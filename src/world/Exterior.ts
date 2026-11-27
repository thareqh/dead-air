import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Disposable } from '../engine/core';

/** Where the windows are and what is out there (level JSON → fx.exterior). */
export interface ExteriorDef {
  /** each window's centre and which way it looks along z (+1 or -1) */
  windows: Array<{ c: number[]; out: number; size: number[] }>;
  /** the yard floodlight on its pole: lamp position and the point on the ground it lights */
  lamp: { at: number[]; aim: number[] };
  /** the radio mast's foot */
  mast: number[];
  /** the access road (x) and the gate fence across it (z), seen from the south windows */
  road: { x: number; gateZ: number };
}

const GROUND_Y = -0.35;
/** the snowy night: what everything fades into toward the horizon */
const HAZE = new THREE.Color('#30353e'); // the sky's own horizon colour, so land and sky meet without a seam

const HAZE_GLSL = /* glsl */ `
  uniform vec3 uHaze;
  vec3 haze(vec3 col, vec3 world) {
    float d = length(world.xz - cameraPosition.xz);
    return mix(col, uHaze, smoothstep(12.0, 95.0, d) * 0.92);
  }`;

const NOISE_GLSL = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }`;

/**
 * What the windows look out on: a real snowy night instead of a painted card. A clouded sky with
 * the moon somewhere behind it, a snowfield with drifts, pines at every distance, the yard
 * floodlight on its pole with snow falling through its cone, the radio mast with its red beacons,
 * the access road and the gate. Unlit materials with their own distance haze (the indoor fog would
 * black it all out), one draw call per kind of thing. The windows themselves get dirty glass that
 * catches the torch.
 */
export class Exterior implements Disposable {
  readonly group = new THREE.Group();
  private readonly owned: Array<{ dispose(): void }> = [];
  private readonly time = { value: 0 };
  private readonly px = { value: 600 };
  private readonly beacons: THREE.MeshBasicMaterial[] = [];
  private readonly snows: Array<{ geo: THREE.BufferGeometry; vel: Float32Array; box: number[] }> = [];
  private t = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly def: ExteriorDef,
  ) {
    this.group.name = 'exterior';
    this.buildSky();
    this.buildGround();
    this.buildTrees();
    this.buildLamp();
    this.buildMast();
    this.buildRoadAndGate();
    for (const w of def.windows) {
      this.buildSnow(w);
      this.buildGlass(w);
    }
    scene.add(this.group);
  }

  update(dt: number, pixelHeight: number): void {
    this.t += dt;
    this.time.value = this.t;
    this.px.value = pixelHeight;
    const on = this.t % 2.2 < 0.7;
    for (const m of this.beacons) m.color.setRGB(on ? 1 : 0.06, on ? 0.12 : 0.01, on ? 0.06 : 0.005);
    for (const s of this.snows) {
      const pos = s.geo.getAttribute('position') as THREE.BufferAttribute;
      const a = pos.array as Float32Array;
      const [x0, x1, y0, y1, z0, z1] = s.box as [number, number, number, number, number, number];
      const gust = 0.6 + 0.4 * Math.sin(this.t * 0.37);
      for (let i = 0; i < a.length; i += 3) {
        a[i] = a[i]! + s.vel[i]! * dt * gust;
        a[i + 1] = a[i + 1]! + s.vel[i + 1]! * dt;
        a[i + 2] = a[i + 2]! + s.vel[i + 2]! * dt;
        if (a[i + 1]! < y0) {
          a[i + 1] = y1;
          a[i] = x0 + Math.random() * (x1 - x0);
          a[i + 2] = z0 + Math.random() * (z1 - z0);
        }
        if (a[i]! > x1) a[i] = x0;
        else if (a[i]! < x0) a[i] = x1;
      }
      pos.needsUpdate = true;
    }
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const o of this.owned) o.dispose();
  }

  private keep<T extends { dispose(): void }>(x: T): T {
    this.owned.push(x);
    return x;
  }

  // ------------------------------------------------------------------ sky, snowfield, pines (shared with the opening film)
  private buildSky(): void {
    const sky = makeNightSky(this.time);
    this.keep(sky.geometry);
    this.keep(sky.material as THREE.Material);
    this.group.add(sky);
  }

  private buildGround(): void {
    const L = this.def.lamp;
    const ground = makeSnowfield(240, { lamp: new THREE.Vector2(L.aim[0] ?? 0, L.aim[2] ?? 0), road: { x: this.def.road.x, z: -7 } });
    ground.position.y = GROUND_Y;
    this.keep(ground.geometry);
    this.keep(ground.material as THREE.Material);
    this.group.add(ground);
  }

  private buildTrees(): void {
    const roadX = this.def.road.x;
    const forest = makeForest(170, 17, GROUND_Y, (rnd) => {
      const side = rnd() < 0.5 ? 1 : -1;
      const z = side * (14 + Math.pow(rnd(), 0.8) * 80);
      const x = (rnd() - 0.5) * 180;
      if (Math.abs(x) < 16 && Math.abs(z) < 11) return null; // the building and its yard
      if (side < 0 && Math.abs(x - roadX) < 6) return null; // the road's cutting
      return [x, z];
    }, new THREE.Vector3(...(this.def.lamp.aim as [number, number, number])));
    this.keep(forest.geometry);
    this.keep(forest.material as THREE.Material);
    this.group.add(forest);
  }

  // ------------------------------------------------------------------ the yard floodlight: pole, lamp, and its cone through the snow
  private buildLamp(): void {
    const L = this.def.lamp;
    const at = new THREE.Vector3(...(L.at as [number, number, number]));
    const aim = new THREE.Vector3(...(L.aim as [number, number, number]));
    const dark = this.keep(new THREE.MeshBasicMaterial({ color: '#05070a', fog: false }));
    const pole = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(0.09, 0.13, at.y - GROUND_Y, 6)), dark);
    pole.position.set(at.x, (at.y + GROUND_Y) / 2, at.z);
    const head = new THREE.Mesh(this.keep(new THREE.BoxGeometry(0.7, 0.25, 0.45)), dark);
    head.position.copy(at).add(new THREE.Vector3(0, 0.1, 0));
    head.lookAt(aim);
    const lens = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(0.55, 0.3)), this.keep(new THREE.MeshBasicMaterial({ color: new THREE.Color('#dfe8ff').multiplyScalar(4), fog: false })));
    lens.position.copy(at);
    lens.lookAt(aim);
    this.group.add(pole, head, lens);
    // the visible cone: additive, brightest near the lamp, soft at its edges
    const len = at.distanceTo(aim) * 1.05;
    const coneGeo = this.keep(new THREE.ConeGeometry(len * 0.42, len, 24, 1, true));
    coneGeo.translate(0, -len / 2, 0);
    const coneMat = this.keep(
      new THREE.ShaderMaterial({
        uniforms: { uTime: this.time },
        vertexShader: /* glsl */ `
          varying float vAlong; varying vec3 vN; varying vec3 vWorld;
          void main() { vAlong = -position.y; vN = normalize(normalMatrix * normal); vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          varying float vAlong; varying vec3 vN; varying vec3 vWorld;
          ${NOISE_GLSL}
          void main() {
            vec3 toCam = normalize(cameraPosition - vWorld);
            float edge = pow(1.0 - abs(dot(vN, normalize((viewMatrix * vec4(toCam, 0.0)).xyz))), 1.5);
            float soft = 1.0 - edge;
            float fall = exp(-vAlong * 0.12);
            float swirl = 0.75 + 0.25 * noise(vWorld.xy * 0.8 + vec2(0.0, uTime * 0.6));
            gl_FragColor = vec4(vec3(0.55, 0.62, 0.75) * soft * fall * swirl * 0.22, 1.0);
          }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.copy(at);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), aim.clone().sub(at).normalize());
    this.group.add(cone);
    // a halo around the lamp itself
    const glow = new THREE.Sprite(this.keep(new THREE.SpriteMaterial({ map: this.keep(radialTexture()), color: '#c9d6f0', blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.9 })));
    glow.position.copy(at);
    glow.scale.setScalar(4.5);
    this.group.add(glow);
  }

  // ------------------------------------------------------------------ the mast: lattice, beacons at the top and halfway
  private buildMast(): void {
    const [mx, , mz] = this.def.mast as [number, number, number];
    const H = 44;
    const parts: THREE.BufferGeometry[] = [];
    const leg = (y: number): number => 1.8 * (1 - (y / H) * 0.8);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const) parts.push(beam(new THREE.Vector3(sx * leg(0), 0, sz * leg(0)), new THREE.Vector3(sx * leg(H), H, sz * leg(H)), 0.14));
    for (let y = 0; y < H; y += 3.5) {
      const a = leg(y);
      const b = leg(y + 3.5);
      parts.push(beam(new THREE.Vector3(a, y, a), new THREE.Vector3(-b, y + 3.5, b), 0.06));
      parts.push(beam(new THREE.Vector3(-a, y, -a), new THREE.Vector3(b, y + 3.5, -b), 0.06));
      parts.push(beam(new THREE.Vector3(a, y, -a), new THREE.Vector3(b, y + 3.5, b), 0.06));
      parts.push(beam(new THREE.Vector3(-a, y, a), new THREE.Vector3(-b, y + 3.5, -b), 0.06));
    }
    const geo = this.keep(mergeGeometries(parts, false) ?? new THREE.BufferGeometry());
    for (const p of parts) p.dispose();
    const mat = this.keep(
      new THREE.ShaderMaterial({
        uniforms: { uHaze: { value: HAZE } },
        vertexShader: /* glsl */ `varying vec3 vWorld; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: /* glsl */ `varying vec3 vWorld; ${HAZE_GLSL} void main() { gl_FragColor = vec4(haze(vec3(0.008, 0.01, 0.012), vWorld), 1.0); }`,
      }),
    );
    const mast = new THREE.Mesh(geo, mat);
    mast.position.set(mx, GROUND_Y, mz);
    this.group.add(mast);
    const bGeo = this.keep(new THREE.SphereGeometry(0.35, 10, 8));
    for (const y of [H + 0.3, H * 0.52]) {
      const m = this.keep(new THREE.MeshBasicMaterial({ color: '#ff2a1a', fog: false }));
      this.beacons.push(m);
      const b = new THREE.Mesh(bGeo, m);
      b.position.set(mx, GROUND_Y + y, mz);
      this.group.add(b);
    }
  }

  // ------------------------------------------------------------------ south: the road out, its marker posts, the gate and fence
  private buildRoadAndGate(): void {
    const { x, gateZ } = this.def.road;
    const parts: THREE.BufferGeometry[] = [];
    const post = (px: number, pz: number, h: number, w = 0.1): void => {
      const g = new THREE.BoxGeometry(w, h, w);
      g.translate(px, GROUND_Y + h / 2, pz);
      parts.push(g);
    };
    for (let k = 0; k < 6; k++) for (const s of [-1, 1]) post(x + s * 3.4, -12 - k * 8, 1.2, 0.08);
    for (let fx = -60; fx <= 60; fx += 3) if (Math.abs(fx - x) > 3) post(fx, gateZ, 2.2, 0.08);
    post(x - 3, gateZ, 1.6, 0.16);
    post(x + 3, gateZ, 1.6, 0.16);
    const bar = new THREE.BoxGeometry(6, 0.12, 0.08);
    bar.translate(x, GROUND_Y + 1.0, gateZ);
    parts.push(bar);
    const geo = this.keep(mergeGeometries(parts, false) ?? new THREE.BufferGeometry());
    for (const p of parts) p.dispose();
    const mat = this.keep(
      new THREE.ShaderMaterial({
        uniforms: { uHaze: { value: HAZE } },
        vertexShader: /* glsl */ `varying vec3 vWorld; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: /* glsl */ `varying vec3 vWorld; ${HAZE_GLSL} void main() { gl_FragColor = vec4(haze(vec3(0.01, 0.012, 0.014), vWorld), 1.0); }`,
      }),
    );
    this.group.add(new THREE.Mesh(geo, mat));
    // the fence wire: a strip of chain-link between the posts, hazed with the rest
    const fenceTex = this.keep(fenceTexture());
    const fence = new THREE.Mesh(
      this.keep(new THREE.PlaneGeometry(120, 2.1)),
      this.keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(HAZE).multiplyScalar(0.55), alphaMap: fenceTex, alphaTest: 0.5, transparent: false, fog: false, side: THREE.DoubleSide })),
    );
    fence.position.set(0, GROUND_Y + 1.1, gateZ - 0.05);
    this.group.add(fence);
  }

  // ------------------------------------------------------------------ snow falling past each window, bright in the floodlight
  private buildSnow(w: ExteriorDef['windows'][number]): void {
    const count = 1400;
    const [cx, , cz] = w.c as [number, number, number];
    const out = w.out;
    const box = [cx - 12, cx + 12, GROUND_Y, 10, out > 0 ? cz + 0.4 : cz - 26, out > 0 ? cz + 26 : cz - 0.4];
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = box[0]! + Math.random() * (box[1]! - box[0]!);
      pos[i * 3 + 1] = box[2]! + Math.random() * (box[3]! - box[2]!);
      pos[i * 3 + 2] = box[4]! + Math.random() * (box[5]! - box[4]!);
      vel[i * 3] = 0.6 + Math.random() * 0.5;
      vel[i * 3 + 1] = -(0.7 + Math.random() * 0.6);
      vel[i * 3 + 2] = (Math.random() - 0.5) * 0.3;
    }
    const geo = this.keep(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const L = this.def.lamp;
    const mat = this.keep(
      new THREE.ShaderMaterial({
        uniforms: { uPx: this.px, uLamp: { value: new THREE.Vector3(...(L.at as [number, number, number])) }, uAim: { value: new THREE.Vector3(...(L.aim as [number, number, number])) } },
        vertexShader: /* glsl */ `
          uniform float uPx; uniform vec3 uLamp; uniform vec3 uAim;
          varying float vI;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vec3 d = normalize(w.xyz - uLamp);
            float inCone = smoothstep(0.88, 0.97, dot(d, normalize(uAim - uLamp)));
            float nearLamp = 1.0 / (1.0 + 0.004 * dot(w.xyz - uLamp, w.xyz - uLamp));
            vI = 0.16 + inCone * nearLamp * 1.6;
            vec4 mv = viewMatrix * w;
            float size = 0.5 + fract(sin(float(gl_VertexID) * 12.9898) * 43758.5453);
            gl_PointSize = clamp(0.03 * size * uPx / -mv.z, 1.0, 9.0);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          varying float vI;
          void main() {
            float a = smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5));
            gl_FragColor = vec4(vec3(0.8, 0.86, 0.95) * vI, a * min(vI, 1.0));
          }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.group.add(pts);
    this.snows.push({ geo, vel, box });
  }

  // ------------------------------------------------------------------ the glass: smeared, frosted at the corners, catching the torch
  private buildGlass(w: ExteriorDef['windows'][number]): void {
    const [cx, cy, cz] = w.c as [number, number, number];
    const [gw, gh] = [(w.size[0] ?? 1.6) - 0.06, (w.size[1] ?? 1.2) - 0.06];
    const tex = this.keep(glassTexture());
    const mat = this.keep(
      new THREE.MeshStandardMaterial({ color: '#c8d2dc', map: tex, alphaMap: tex, transparent: true, opacity: 1, roughness: 0.35, metalness: 0, depthWrite: false }),
    );
    const glass = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(gw, gh)), mat);
    glass.position.set(cx, cy, cz + w.out * 0.032);
    if (w.out > 0) glass.rotation.y = Math.PI; // face back into the room
    glass.renderOrder = 5;
    this.group.add(glass);
  }
}

// ------------------------------------------------------------------ helpers

function beam(a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.BoxGeometry(r, len, r);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
  return g;
}

function radialTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.2, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function fenceTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 32, 32);
  g.strokeStyle = '#fff';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(32, 32);
  g.moveTo(32, 0);
  g.lineTo(0, 32);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(240, 4);
  return t;
}

/**
 * Old window glass: mostly clear, with rain-dried streaks, finger smears and frost creeping in
 * from the lower corners. The texture is both colour and alpha (bright = opaque grime).
 */
function glassTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 384;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgb(18,18,18)'; // faintly visible even where clean
  g.fillRect(0, 0, 512, 384);
  // streaks running down from old rain
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * 512;
    const len = 40 + Math.random() * 220;
    const y = Math.random() * 120;
    const grad = g.createLinearGradient(x, y, x, y + len);
    grad.addColorStop(0, 'rgba(120,120,120,0)');
    grad.addColorStop(0.3, `rgba(130,130,130,${0.1 + Math.random() * 0.15})`);
    grad.addColorStop(1, 'rgba(120,120,120,0)');
    g.fillStyle = grad;
    g.fillRect(x, y, 1 + Math.random() * 2.5, len);
  }
  // smears and dust
  for (let i = 0; i < 14; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 384;
    const r = 20 + Math.random() * 60;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(110,110,110,${0.08 + Math.random() * 0.1})`);
    grad.addColorStop(1, 'rgba(110,110,110,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // frost from the bottom corners
  for (const cx of [0, 512]) {
    const grad = g.createRadialGradient(cx, 384, 10, cx, 384, 210);
    grad.addColorStop(0, 'rgba(225,230,240,0.85)');
    grad.addColorStop(0.5, 'rgba(200,210,225,0.3)');
    grad.addColorStop(1, 'rgba(200,210,225,0)');
    g.fillStyle = grad;
    g.fillRect(cx - 220, 160, 440, 230);
    for (let i = 0; i < 260; i++) {
      const a = Math.random() * Math.PI;
      const rr = Math.random() * 190;
      g.fillStyle = `rgba(235,240,248,${Math.random() * 0.5})`;
      g.fillRect(cx + Math.cos(a) * rr * (cx ? -1 : 1), 384 - Math.sin(a) * rr, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ------------------------------------------------------------------ the landscape, reusable (the windows and the opening film share it)

/** Low cloud over a snowy night, lit from behind by a moon. Centre it on the viewer. */
export function makeNightSky(time: { value: number }, radius = 110): THREE.Mesh {
  const geo = new THREE.SphereGeometry(radius, 48, 24);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uMoon: { value: new THREE.Vector3(-0.45, 0.32, 0.83).normalize() } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uMoon;
      varying vec3 vDir;
      ${NOISE_GLSL}
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        // snow-light glow low on the horizon, near black overhead
        vec3 col = mix(vec3(0.034, 0.04, 0.054), vec3(0.005, 0.006, 0.01), pow(h, 0.55));
        // cloud deck, slowly drifting
        vec2 p = d.xz / (d.y + 0.25) * 1.6 + vec2(uTime * 0.008, uTime * 0.003);
        float c = fbm(p);
        float m = max(dot(d, uMoon), 0.0);
        float glow = pow(m, 18.0) * 0.55 + pow(m, 4.0) * 0.12;
        // thinner cloud lets the moon through; thick cloud gets a silver rim near it
        float thin = smoothstep(0.62, 0.38, c);
        col += vec3(0.24, 0.27, 0.33) * glow * (0.35 + 0.65 * thin);
        col += vec3(0.022, 0.026, 0.034) * smoothstep(0.45, 0.75, c) * (0.3 + glow * 3.0) * (1.0 - h * 0.5);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  return sky;
}

export interface SnowfieldOptions {
  /** where a floodlight's pool falls on the snow */
  lamp?: THREE.Vector2;
  /** ploughed ruts along a road at x, running toward -z from z */
  road?: { x: number; z: number };
  /** a car's headlights: position, direction, and a 0..1 level to switch them off */
  head?: { pos: THREE.Vector3; dir: THREE.Vector3; level: { value: number } };
  /** metres the snow's pattern has slid along z (a moving car) */
  scroll?: { value: number };
}

/** Wind-drifted snow, unlit but for the lights it is told about, fading into the haze. */
export function makeSnowfield(size: number, opts: SnowfieldOptions = {}): THREE.Mesh {
  const lamp = opts.lamp ?? null;
  const road = opts.road ?? null;
  const geo = new THREE.PlaneGeometry(size, size, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uHaze: { value: HAZE },
      uLamp: { value: lamp ?? new THREE.Vector2(1e5, 1e5) },
      uRoad: { value: road ? new THREE.Vector2(road.x, road.z) : new THREE.Vector2(1e5, -1e5) },
      uHeadPos: { value: opts.head?.pos ?? new THREE.Vector3(0, -1e5, 0) },
      uHeadDir: { value: opts.head?.dir ?? new THREE.Vector3(0, 0, -1) },
      uHeadLevel: opts.head?.level ?? { value: 0 },
      uScroll: opts.scroll ?? { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec2 uLamp; uniform vec2 uRoad;
      uniform vec3 uHeadPos; uniform vec3 uHeadDir; uniform float uHeadLevel; uniform float uScroll;
      varying vec3 vWorld;
      ${NOISE_GLSL}
      ${HAZE_GLSL}
      void main() {
        vec2 p = vWorld.xz + vec2(0.0, uScroll);
        // wind-carved drifts: long ridges with soft shading
        float drift = fbm(vec2(p.x * 0.09 + p.y * 0.03, p.y * 0.22));
        float fine = noise(p * 2.7);
        vec3 snow = vec3(0.045, 0.053, 0.072) * (0.7 + 0.6 * drift) * (0.92 + 0.1 * fine);
        // a floodlight's pool on the snow, cold and hard-edged
        float r = length(p - uLamp);
        snow += vec3(0.62, 0.70, 0.82) * (smoothstep(12.0, 2.0, r) * 0.22 + smoothstep(4.5, 0.0, r) * 0.25) * (0.8 + 0.3 * drift);
        // a ploughed road: two ruts
        float onRoad = smoothstep(3.2, 2.6, abs(p.x - uRoad.x)) * step(vWorld.z, uRoad.y);
        float ruts = smoothstep(0.5, 0.15, abs(abs(p.x - uRoad.x) - 0.8)) * onRoad;
        snow *= 1.0 - ruts * 0.35;
        // headlights: a long pool ahead of the car
        vec3 hd = vWorld - uHeadPos;
        float hdist = length(hd);
        float hc = dot(hd / max(hdist, 0.001), uHeadDir);
        snow += vec3(0.95, 0.93, 0.86) * smoothstep(0.84, 0.97, hc) * uHeadLevel * 2.2 / (1.0 + 0.02 * hdist * hdist) * (0.85 + 0.3 * drift) * (1.0 - ruts * 0.4);
        gl_FragColor = vec4(haze(snow, vWorld), 1.0);
      }`,
  });
  const ground = new THREE.Mesh(geo, mat);
  ground.renderOrder = -9;
  return ground;
}

/**
 * Pines as one merged mesh: tiers of cones with snow on their upper faces, fading into the haze.
 * `where` returns a spot for a tree (or null to skip one); `lamp` lights the trees near it.
 */
export function makeForest(count: number, seed: number, groundY: number, where: (rnd: () => number) => [number, number] | [number, number, number] | null, lamp: THREE.Vector3 | null): THREE.Mesh {
  let s0 = seed;
  const rnd = (): number => ((s0 = (s0 * 16807) % 2147483647) / 2147483647);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const spot = where(rnd);
    if (!spot) continue;
    const [x, z] = spot;
    const base = spot[2] ?? groundY;
    const s = 0.8 + rnd() * 0.9;
    const tiers = 5 + Math.floor(rnd() * 3);
    const lean = (rnd() - 0.5) * 0.06;
    for (let k = 0; k < tiers; k++) {
      const f = k / tiers;
      const r = (1.9 - f * 1.5) * s * (0.85 + rnd() * 0.3);
      const cone = new THREE.ConeGeometry(r, 2.6 * s, 7, 1, true);
      cone.rotateY(rnd() * 6.28);
      cone.translate(x + lean * k, base + 1.4 * s + f * 7.5 * s, z);
      parts.push(cone.toNonIndexed());
      cone.dispose();
    }
    const trunk = new THREE.CylinderGeometry(0.15 * s, 0.22 * s, 2.2 * s, 5);
    trunk.translate(x, base + 1.1 * s, z);
    parts.push(trunk.toNonIndexed());
    trunk.dispose();
  }
  const geo = (parts.length ? mergeGeometries(parts, false) : null) ?? new THREE.BufferGeometry();
  for (const g of parts) g.dispose();
  if (parts.length) geo.computeVertexNormals();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uHaze: { value: HAZE }, uLamp: { value: lamp ?? new THREE.Vector3(1e5, 0, 1e5) } },
    vertexShader: /* glsl */ `
      varying vec3 vWorld; varying vec3 vN;
      void main() { vN = normal; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLamp;
      varying vec3 vWorld; varying vec3 vN;
      ${NOISE_GLSL}
      ${HAZE_GLSL}
      void main() {
        float up = clamp(normalize(vN).y, 0.0, 1.0);
        float speck = noise(vWorld.xz * 3.0 + vWorld.y * 2.0);
        vec3 col = mix(vec3(0.004, 0.006, 0.005), vec3(0.045, 0.052, 0.066), smoothstep(0.35, 0.75, up) * (0.6 + 0.4 * speck));
        float lit = smoothstep(16.0, 3.0, length(vWorld.xz - uLamp.xz));
        col += vec3(0.12, 0.14, 0.17) * lit * (0.2 + up);
        gl_FragColor = vec4(haze(col, vWorld), 1.0);
      }`,
  });
  return new THREE.Mesh(geo, mat);
}
