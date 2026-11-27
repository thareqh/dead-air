import * as THREE from 'three';
import type { Disposable } from '../engine/core';
import type { RoomFx } from './BakedRoom';

const NOISE_GLSL = /* glsl */ `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}`;

const vec = (a: number[]): THREE.Vector3 => new THREE.Vector3(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0);

/**
 * Per-room atmosphere: exponential fog, the glowing view outside the window,
 * a cheap volumetric light shaft (additive cards with noise, no ray marching),
 * dust motes drifting in the shaft and snow falling outside.
 */
export class Atmosphere implements Disposable {
  readonly group = new THREE.Group();
  private readonly owned: Array<{ dispose(): void }> = [];
  private readonly timeUniforms: Array<{ value: number }> = [];
  private readonly pxUniforms: Array<{ value: number }> = [];
  private time = 0;

  constructor(
    fx: RoomFx,
    private readonly scene: THREE.Scene,
  ) {
    scene.fog = new THREE.FogExp2(fx.fog.color, fx.fog.density);
    scene.background = new THREE.Color(fx.fog.color);
    this.group.name = 'atmosphere';

    for (const card of [...(fx.skyCard ? [fx.skyCard] : []), ...(fx.skyCards ?? [])]) this.addSkyCard(card);
    if (fx.shaft) {
      if (fx.shaft.intensity > 0) this.addShaft(fx.shaft);
      if (fx.dust) this.addDust(fx.shaft, fx.dust.count, fx.dust.size);
    }
    scene.add(this.group);
  }

  /** `pixelHeight` is the drawing-buffer height, used to size point sprites. */
  update(dt: number, pixelHeight: number): void {
    this.time += dt;
    for (const u of this.timeUniforms) u.value = this.time;
    for (const u of this.pxUniforms) u.value = pixelHeight;
  }

  dispose(): void {
    this.scene.remove(this.group);
    this.scene.fog = null;
    for (const o of this.owned) o.dispose();
  }

  // -- the view outside: a bright gradient card, plus falling snow in front of it
  private addSkyCard(def: NonNullable<RoomFx['skyCard']>): void {
    const geo = new THREE.PlaneGeometry(def.size[0], def.size[1]);
    const top = new THREE.Color(def.top).multiplyScalar(def.intensity);
    const bottom = new THREE.Color(def.bottom).multiplyScalar(def.intensity);
    const colours: number[] = [];
    const posAttr = geo.getAttribute('position');
    for (let i = 0; i < posAttr.count; i++) {
      const c = posAttr.getY(i) > 0 ? top : bottom;
      colours.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(vec(def.c));
    this.group.add(mesh);
    this.owned.push(geo, mat);

    // snow between the glass and the card
    const count = 220;
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (def.c[0] ?? 0) + (Math.random() - 0.5) * (def.size[0] ?? 1) * 0.8;
      pos[i * 3 + 1] = (def.c[1] ?? 0) + (Math.random() - 0.5) * (def.size[1] ?? 1);
      pos[i * 3 + 2] = (def.c[2] ?? 0) + (Math.random() - 0.5) * 0.5;
      seed[i] = Math.random();
    }
    this.addPoints(pos, seed, 0.022, new THREE.Color('#dfe9ff').multiplyScalar(1.4), 0.55, def.size[1] ?? 4, (def.c[1] ?? 0) - (def.size[1] ?? 4) / 2);
  }

  // -- light shaft: a lattice of additive cards swept from the window along the light direction
  private addShaft(def: NonNullable<RoomFx['shaft']>): void {
    const c = vec(def.c);
    const u = vec(def.u);
    const v = vec(def.v);
    const d = vec(def.dir).normalize().multiplyScalar(def.length);
    const pos: number[] = [];
    const uv: number[] = [];
    const nrm: number[] = [];
    const idx: number[] = [];
    const card = (origin: THREE.Vector3, span: THREE.Vector3, normal: THREE.Vector3): void => {
      const base = pos.length / 3;
      const corners: Array<[number, number]> = [[-1, 0], [1, 0], [1, 1], [-1, 1]];
      for (const [a, t] of corners) {
        const p = origin.clone().addScaledVector(span, a).addScaledVector(d, t);
        pos.push(p.x, p.y, p.z);
        uv.push(a * 0.5 + 0.5, t);
        nrm.push(normal.x, normal.y, normal.z);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const nU = new THREE.Vector3().crossVectors(v, d).normalize();
    const nV = new THREE.Vector3().crossVectors(u, d).normalize();
    for (const a of [-0.8, -0.4, 0, 0.4, 0.8]) card(c.clone().addScaledVector(u, a), v, nU);
    for (const b of [-0.75, -0.25, 0.25, 0.75]) card(c.clone().addScaledVector(v, b), u, nV);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setIndex(idx);
    const uTime = { value: 0 };
    this.timeUniforms.push(uTime);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime, uColor: { value: new THREE.Color(def.color).multiplyScalar(def.intensity) } },
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vWorld; varying vec3 vN;
        void main() {
          vUv = uv; vN = normal;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uColor;
        varying vec2 vUv; varying vec3 vWorld; varying vec3 vN;
        ${NOISE_GLSL}
        void main() {
          // soft at the card's sides, strongest near the window, gone at the far end
          float sides = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x);
          float along = smoothstep(0.0, 0.06, vUv.y) * pow(1.0 - vUv.y, 1.6);
          // hide cards seen edge-on, and fade when the camera is very close
          vec3 toCam = cameraPosition - vWorld;
          float facing = abs(dot(normalize(vN), normalize(toCam)));
          float near = smoothstep(0.15, 0.9, length(toCam));
          float n = noise(vWorld.xy * 2.2 + vec2(uTime * 0.05, -uTime * 0.03)) * 0.6
                  + noise(vWorld.zy * 5.0 - vec2(uTime * 0.08, 0.0)) * 0.4;
          float a = sides * along * smoothstep(0.05, 0.6, facing) * near * (0.45 + n * 0.75);
          gl_FragColor = vec4(uColor * a, 1.0);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'light-shaft';
    mesh.renderOrder = 10;
    this.group.add(mesh);
    this.owned.push(geo, mat);
  }

  // -- dust motes, only inside the shaft where they would catch the light
  private addDust(shaft: NonNullable<RoomFx['shaft']>, count: number, size: number): void {
    const c = vec(shaft.c);
    const u = vec(shaft.u);
    const v = vec(shaft.v);
    const d = vec(shaft.dir).normalize().multiplyScalar(shaft.length);
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    const p = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const t = Math.random() ** 1.5 * 0.85;
      p.copy(c).addScaledVector(u, Math.random() * 2 - 1).addScaledVector(v, Math.random() * 2 - 1).addScaledVector(d, t);
      p.toArray(pos, i * 3);
      seed[i] = Math.random();
    }
    this.addPoints(pos, seed, size, new THREE.Color(shaft.color).multiplyScalar(1.6), 0, 0, 0);
  }

  /** Shared point-sprite material. fallSpeed > 0 makes the points fall and wrap (snow). */
  private addPoints(pos: Float32Array, seed: Float32Array, size: number, colour: THREE.Color, fallSpeed: number, wrap: number, floorY: number): void {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const uTime = { value: 0 };
    const uPx = { value: 400 };
    this.timeUniforms.push(uTime);
    this.pxUniforms.push(uPx);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime, uPx, uSize: { value: size }, uColor: { value: colour }, uFall: { value: fallSpeed }, uWrap: { value: wrap }, uFloor: { value: floorY } },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime, uPx, uSize, uFall, uWrap, uFloor;
        varying float vTwinkle;
        void main() {
          vec3 p = position;
          float ph = aSeed * 6.2831;
          p += vec3(sin(uTime * 0.21 + ph), cos(uTime * 0.17 + ph * 1.7), sin(uTime * 0.13 + ph * 2.3)) * (uFall > 0.0 ? 0.05 : 0.07);
          if (uFall > 0.0) p.y = uFloor + mod(p.y - uFloor - uTime * uFall * (0.6 + aSeed * 0.8), uWrap);
          vTwinkle = 0.55 + 0.45 * sin(uTime * (0.6 + aSeed) + ph * 3.0);
          vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uSize * (0.6 + aSeed * 0.8) * uPx * projectionMatrix[1][1] * 0.5 / -mv.z, 1.0, 24.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying float vTwinkle;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.2, r) * vTwinkle;
          gl_FragColor = vec4(uColor * a, 1.0);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false; // positions move in the vertex shader
    points.renderOrder = 11;
    this.group.add(points);
    this.owned.push(geo, mat);
  }
}
