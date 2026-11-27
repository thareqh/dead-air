import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AudioManager } from '../audio/AudioManager';
import type { Disposable } from '../engine/core';
import { makePaper } from '../gameplay/Inspector';
import { makeForest, makeNightSky, makeSnowfield } from '../world/Exterior';

/**
 * The opening film: a camera that leaves the player's body and shots staged
 * on small sets out of sight below the level (Mara's desk, the night road,
 * the gate), plus one shot filmed in the station itself (the switchboard
 * room, 1987). The timeline that drives it (cuts, captions, voices) lives in
 * src/data/sequences.json as the `opening` sequence; this class only knows
 * how to frame and light each shot.
 */

type V3 = [number, number, number];
interface Key {
  t: number;
  pos: V3;
  look: V3;
  fov?: number;
  /** distance the lens focuses at, metres */
  focus?: number;
}
type SetName = 'station' | 'flat' | 'road' | 'gate';
interface Shot {
  set: SetName;
  keys: Key[];
  /** handheld wobble, metres */
  shake?: number;
  /** exposure multiplier */
  exposure?: number;
}

/** Where the sets are built: far below the level, so nothing of one is seen from another. */
const FLAT = new THREE.Vector3(0, -80, 0);
const ROAD = new THREE.Vector3(0, -80, 200);
const GATE = new THREE.Vector3(0, -80, 500);
const FOG: Record<Exclude<SetName, 'station'>, [string, number]> = {
  flat: ['#05060a', 0.05],
  road: ['#06080c', 0.035],
  gate: ['#0a0d13', 0.011],
};

export interface StationRefs {
  /** the switchboard desk's radio and the doorway the thing stands in */
  radio: THREE.Vector3;
  doorway: THREE.Vector3;
  /** a still copy of the creature (ListenerBody.makeFigure) */
  figure: THREE.Object3D | null;
}

export class Cinematic implements Disposable {
  active = false;
  /** where the lens should focus this frame */
  focus = 2;
  /** exposure multiplier for this shot */
  exposure = 1;
  /** whether the hand torch is lit (the 1987 shot is Toby's torch) and how bright */
  torch = false;
  torchLevel = 1;

  private readonly root = new THREE.Group();
  private readonly sets = new Map<SetName, THREE.Group>();
  private readonly owned: Array<{ dispose(): void }> = [];
  private readonly lights: THREE.Light[] = [];
  private shotName = '';
  private shot: Shot | null = null;
  private time = 0;
  private readonly skyTime = { value: 0 };
  private readonly headLevel = { value: 1 };
  private readonly roadScroll = { value: 0 };
  private shotTime = 0;
  private prepared: Promise<void> | null = null;
  private savedFog: { color: THREE.Color; density: number } | null = null;
  private station: StationRefs | null = null;
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly lookAt = new THREE.Vector3();
  // moving parts
  private snow: Snow | null = null;
  private gateSnow: Snow | null = null;
  private readonly scrolling: THREE.Object3D[] = [];
  private trackTex: THREE.Texture | null = null;
  private wiper: THREE.Object3D | null = null;
  private wiperPhase = 0;
  private headlights: THREE.SpotLight[] = [];
  private headlightLevel = 1;
  private beacons: Array<{ mesh: THREE.Mesh; light: THREE.PointLight; phase: number }> = [];
  private lamp: THREE.SpotLight | null = null;
  private blinds: THREE.SpotLight | null = null;
  private dashGlow: THREE.PointLight | null = null;
  private engine: AudioBufferSourceNode | null = null;
  private flicker = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly audio: AudioManager,
  ) {
    this.root.name = 'cinematic';
    this.root.visible = false;
  }

  /** Load and build every set (once). Call while the screen is black. */
  prepare(station: StationRefs): Promise<void> {
    this.station = station;
    this.prepared ??= this.build();
    return this.prepared;
  }

  start(): void {
    this.active = true;
    this.root.visible = true;
    this.scene.add(this.root);
    if (this.station?.figure) {
      const f = this.station.figure;
      f.position.set(this.station.doorway.x, 0, this.station.doorway.z);
      this.scene.add(f);
      f.visible = false;
    }
    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (fog) this.savedFog = { color: fog.color.clone(), density: fog.density };
  }

  end(): void {
    this.active = false;
    this.root.visible = false;
    this.scene.remove(this.root);
    if (this.station?.figure) this.scene.remove(this.station.figure);
    this.restoreFog();
    this.stopEngine();
    this.torch = false;
    this.shot = null;
  }

  /** Cut to a shot by name. */
  play(name: string): void {
    const shot = SHOTS[name];
    if (!shot) return;
    this.shotName = name;
    this.shot = shot;
    this.shotTime = 0;
    for (const [set, g] of this.sets) g.visible = set === shot.set;
    if (this.station?.figure) this.station.figure.visible = shot.set === 'station' && name !== 'station87';
    this.torch = shot.set === 'station';
    this.torchLevel = 0.9; // a dying torch, close to the desk
    this.exposure = shot.exposure ?? 1;
    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (fog && shot.set !== 'station') {
      fog.color.set(FOG[shot.set][0]);
      fog.density = FOG[shot.set][1];
      this.scene.background = fog.color;
    } else this.restoreFog();
    for (const l of this.lights) l.userData.on = l.userData.set === shot.set;
    if (shot.set === 'road' || shot.set === 'gate') {
      this.headlightLevel = 1;
      this.startEngine();
    } else this.stopEngine();
  }

  /** The torch stutters and dies (end of the 1987 shot). */
  torchDies(): void {
    this.flicker = 1.2;
  }

  /** The engine stops and the headlights go out (arrival). */
  headlightsOff(): void {
    this.headlightLevel = 0;
    this.stopEngine();
    this.oneShot(makeClunk(this.audio.context), 0.7);
  }

  update(dt: number, pixelHeight: number): void {
    if (!this.active || !this.shot) return;
    this.time += dt;
    this.skyTime.value = this.time;
    this.headLevel.value = this.headlightLevel;
    this.shotTime += dt;
    this.frameCamera(this.shot, this.shotTime);
    // torch flicker, then dark
    if (this.flicker > 0) {
      this.flicker -= dt;
      const n = Math.sin(this.time * 57) * Math.sin(this.time * 21.7);
      this.torchLevel = this.flicker <= 0 ? 0 : n > 0.2 ? 0.9 : n > -0.3 ? 0.25 : 0.01;
      if (this.flicker <= 0) this.torch = false;
    }
    // lights belonging to the visible set fade up; the others stay dark
    for (const l of this.lights) {
      let target = (l.userData.on ? 1 : 0) * (l.userData.base as number);
      if (l.userData.headlight) target *= this.headlightLevel;
      l.intensity += (target - l.intensity) * Math.min(1, dt * (l.userData.headlight ? 18 : 6));
    }
    if (this.dashGlow) this.dashGlow.intensity *= this.headlightLevel > 0 ? 1 : 0.0;
    for (const b of this.beacons) {
      const on = (this.time + b.phase) % 1.8 < 0.55;
      (b.mesh.material as THREE.MeshBasicMaterial).color.setScalar(on ? 1 : 0.08).multiply(new THREE.Color('#ff2a1a'));
      b.light.intensity = this.shot.set === 'gate' && on ? 6 : 0;
    }
    // the road streams past; the wipers sweep; snow falls through the lights
    if (this.shot.set === 'road') {
      const speed = 13;
      for (const o of this.scrolling) {
        o.position.z += speed * dt;
        if (o.position.z > 6) o.position.z -= 160;
      }
      this.roadScroll.value += speed * dt;
    }
    if (this.wiper && (this.shot.set === 'road' || (this.shot.set === 'gate' && this.headlightLevel > 0))) {
      this.wiperPhase += dt / 1.7;
      const k = 0.5 - 0.5 * Math.cos(this.wiperPhase * Math.PI * 2);
      this.wiper.rotation.z = 0.15 + k * 1.75;
      if (Math.floor(this.wiperPhase * 2) !== Math.floor((this.wiperPhase - dt / 1.7) * 2)) this.oneShot(makeWiper(this.audio.context), 0.16);
    }
    const fovPx = (pixelHeight * 0.5) / Math.tan((this.camera.fov * Math.PI) / 360);
    if (this.snow) stepSnow(this.snow, dt, this.shot.set === 'road' ? 13 : 0, fovPx);
    if (this.gateSnow) {
      stepSnow(this.gateSnow, dt, 0, fovPx);
      this.gateSnow.mat.uniforms.uHead!.value = this.headlightLevel;
    }
    if (this.snow) this.snow.mat.uniforms.uHead!.value = 1.6;
  }

  dispose(): void {
    this.end();
    for (const o of this.owned) o.dispose();
  }

  // ------------------------------------------------------------------ camera

  private frameCamera(shot: Shot, t: number): void {
    const keys = shot.keys;
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1]!.t) i++;
    const a = keys[i]!;
    const b = keys[Math.min(i + 1, keys.length - 1)]!;
    const span = Math.max(1e-3, b.t - a.t);
    let k = Math.min(1, Math.max(0, (t - a.t) / span));
    k = k * k * (3 - 2 * k);
    const origin = this.originOf(shot.set);
    this.tmpA.set(...a.pos).lerp(this.tmpB.set(...b.pos), k).add(origin);
    this.lookAt.set(...a.look).lerp(this.tmpB.set(...b.look), k).add(origin);
    const s = shot.shake ?? 0;
    if (s > 0) {
      const w = this.time;
      this.tmpA.x += (Math.sin(w * 1.3) * 0.6 + Math.sin(w * 3.1) * 0.3) * s;
      this.tmpA.y += (Math.sin(w * 1.7 + 1) * 0.6 + Math.sin(w * 4.3) * 0.25) * s;
      this.lookAt.x += Math.sin(w * 0.9 + 2) * s * 1.5;
      this.lookAt.y += Math.sin(w * 1.1 + 3) * s * 1.2;
    }
    this.camera.position.copy(this.tmpA);
    this.camera.lookAt(this.lookAt);
    const fov = (a.fov ?? 45) + ((b.fov ?? a.fov ?? 45) - (a.fov ?? 45)) * k;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.focus = (a.focus ?? 3) + ((b.focus ?? a.focus ?? 3) - (a.focus ?? 3)) * k;
    this.camera.updateMatrixWorld();
  }

  private originOf(set: SetName): THREE.Vector3 {
    if (set === 'flat') return FLAT;
    if (set === 'road') return ROAD;
    if (set === 'gate') return GATE;
    // the station shot is framed relative to the radio on the switchboard desk
    return this.station?.radio ?? new THREE.Vector3();
  }

  private restoreFog(): void {
    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (fog && this.savedFog) {
      fog.color.copy(this.savedFog.color);
      fog.density = this.savedFog.density;
      this.scene.background = fog.color;
    }
  }

  // ------------------------------------------------------------------ sound (made here; the shared audio files are left alone)

  private startEngine(): void {
    if (this.engine) return;
    const ctx = this.audio.context;
    if (!ctx) return;
    this.engine = this.audio.playBed(makeEngine(ctx), { loop: true, gain: 0.32 });
  }

  private stopEngine(): void {
    try {
      this.engine?.stop();
    } catch {
      // already stopped
    }
    this.engine = null;
  }

  private oneShot(buf: AudioBuffer | null, gain: number): void {
    if (buf) this.audio.playBed(buf, { loop: false, gain });
  }

  // ------------------------------------------------------------------ the sets

  private addLight<T extends THREE.Light>(light: T, set: SetName, parent: THREE.Object3D, headlight = false): T {
    light.userData = { set, base: light.intensity, on: false, headlight };
    light.intensity = 0;
    parent.add(light);
    this.lights.push(light);
    return light;
  }

  private async build(): Promise<void> {
    const base = `${import.meta.env.BASE_URL}assets/`;
    const tex = new THREE.TextureLoader();
    const loadTex = async (url: string, srgb = true, repeat = 0): Promise<THREE.Texture> => {
      const t = await tex.loadAsync(base + url);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      if (repeat) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(repeat, repeat);
      }
      this.owned.push(t);
      return t;
    };
    const gltf = new GLTFLoader();
    const model = async (name: string): Promise<THREE.Object3D> => {
      const g = await gltf.loadAsync(`${base}models/${name}/${name}.gltf`);
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      return g.scene;
    };
    const [desk, lamp, player, clock, clipTex, envTex, cassTex, signTex, plaster, plasterN, lino] = await Promise.all([
      model('metal_office_desk'),
      model('desk_lamp_arm_01'),
      model('portable_cassette_player'),
      model('wall_clock'),
      loadTex('textures/paper/cine_clipping.jpg'),
      loadTex('textures/paper/cine_envelope.jpg'),
      loadTex('textures/paper/cine_cassette.jpg'),
      loadTex('textures/paper/cine_sign.jpg'),
      loadTex('textures/painted_plaster_wall_diff.jpg', true, 3),
      loadTex('textures/painted_plaster_wall_nor.jpg', false, 3),
      loadTex('textures/old_linoleum_flooring_01_diff.jpg', true, 4),
    ]);
    this.buildFlat(desk, lamp, player, clock, clipTex, envTex, cassTex, plaster, plasterN, lino);
    this.buildRoad();
    this.buildGate(signTex);
    for (const g of this.sets.values()) g.visible = false;
    // Lights belong to the film's root, not to the sets that are shown and hidden at each cut:
    // a hidden light changes the light count and stalls every cut while materials recompile.
    // Each set's lights are switched by intensity instead (userData.on).
    for (const l of this.lights) this.root.attach(l);
  }

  /** February 1994: Mara's desk at night. A lamp, the blind's shadow, the parcel and the tape. */
  private buildFlat(
    desk: THREE.Object3D, lamp: THREE.Object3D, player: THREE.Object3D, clock: THREE.Object3D,
    clipTex: THREE.Texture, envTex: THREE.Texture, cassTex: THREE.Texture,
    plaster: THREE.Texture, plasterN: THREE.Texture, lino: THREE.Texture,
  ): void {
    const g = new THREE.Group();
    g.position.copy(FLAT);
    const wallMat = new THREE.MeshStandardMaterial({ map: plaster, normalMap: plasterN, color: '#8f8a80', roughness: 0.95 });
    const floorMat = new THREE.MeshStandardMaterial({ map: lino, color: '#6a5f52', roughness: 0.9 });
    this.owned.push(wallMat, floorMat);
    const plane = (w: number, h: number, mat: THREE.Material): THREE.Mesh => {
      const geo = new THREE.PlaneGeometry(w, h);
      this.owned.push(geo);
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      return m;
    };
    const floor = plane(6, 6, floorMat);
    floor.rotation.x = -Math.PI / 2;
    const back = plane(6, 3, wallMat);
    back.position.set(0, 1.5, -0.55);
    const side = plane(6, 3, wallMat);
    side.position.set(-1.6, 1.5, 0);
    side.rotation.y = Math.PI / 2;
    g.add(floor, back, side, desk);
    desk.position.set(0, 0, 0);
    desk.updateMatrixWorld(true);
    const top = new THREE.Box3().setFromObject(desk).max.y; // everything sits on the real desk top
    lamp.position.set(-0.55, top, -0.2);
    lamp.rotation.y = 0.5;
    player.position.set(0.12, top, 0.02);
    player.rotation.y = -0.35;
    clock.position.set(0.55, 1.85, -0.54);
    g.add(lamp, player, clock);
    // the papers on the desk
    const clipping = makePaper(clipTex, 0.21, 0.3, 3, 0.6);
    clipping.rotation.set(-Math.PI / 2, 0, -0.18);
    clipping.position.set(0.42, top + 0.003, 0.12);
    const envelope = makePaper(envTex, 0.32, 0.225, 5, 0.3);
    envelope.rotation.set(-Math.PI / 2, 0, 0.12);
    envelope.position.set(-0.2, top + 0.004, 0.2);
    // the cassette, lying on the envelope with its label up
    const shell = new THREE.MeshStandardMaterial({ color: '#1c1c1e', roughness: 0.45 });
    const label = new THREE.MeshStandardMaterial({ map: cassTex, roughness: 0.8 });
    const cassGeo = new THREE.BoxGeometry(0.1, 0.012, 0.064);
    this.owned.push(shell, label, cassGeo);
    const cassette = new THREE.Mesh(cassGeo, [shell, shell, label, shell, shell, shell]);
    cassette.position.set(-0.16, top + 0.012, 0.2);
    cassette.rotation.y = 0.4;
    cassette.castShadow = true;
    g.add(clipping, envelope, cassette);
    // the desk lamp's pool of light, and the blind's slatted streetlight across the wall and desk
    this.lamp = this.addLight(new THREE.SpotLight('#ffcf94', 1.6, 4, 0.7, 0.7, 2), 'flat', g);
    this.lamp.position.set(-0.32, top + 0.45, -0.08);
    this.lamp.target.position.set(0.05, top, 0.15);
    g.add(this.lamp.target);
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(1024, 1024);
    this.lamp.shadow.bias = -0.0008;
    this.addLight(new THREE.PointLight('#ffb978', 0.12, 2.5, 2), 'flat', g).position.set(-0.2, 1.0, 0.4);
    this.blinds = this.addLight(new THREE.SpotLight('#8fa6cc', 1.4, 8, 0.42, 0.2, 1.5), 'flat', g);
    this.blinds.position.set(2.8, 2.1, 0.9);
    this.blinds.target.position.set(-0.2, 0.9, -0.4);
    g.add(this.blinds.target);
    this.blinds.map = makeBlindsCookie();
    this.owned.push(this.blinds.map);
    this.blinds.castShadow = true;
    this.blinds.shadow.mapSize.set(512, 512);
    this.root.add(g);
    this.sets.set('flat', g);
  }

  /** The drive up: a car's-eye view, the road streaming at the headlights, snow, the wipers. */
  private buildRoad(): void {
    const g = new THREE.Group();
    g.position.copy(ROAD);
    const dark = new THREE.MeshStandardMaterial({ color: '#0b0d0c', roughness: 0.9 });
    const reflector = new THREE.MeshBasicMaterial({ color: '#ff8a2a' });
    this.owned.push(dark, reflector);
    // the same night as through the station's windows: cloud, drifted snow, pines in the haze
    const head = { pos: new THREE.Vector3(0, 0.75, -1.8).add(ROAD), dir: new THREE.Vector3(0, -0.03, -1).normalize(), level: this.headLevel };
    const field = makeSnowfield(260, { road: { x: ROAD.x, z: ROAD.z + 6 }, head, scroll: this.roadScroll });
    field.position.set(0, 0, -90);
    const snowMat = field.material as THREE.Material;
    this.owned.push(field.geometry, snowMat);
    const sky = makeNightSky(this.skyTime, 100);
    this.owned.push(sky.geometry, sky.material as THREE.Material);
    g.add(field, sky);
    // marker posts with reflectors, and pines beyond the banks, streaming past
    const postGeo = new THREE.BoxGeometry(0.08, 1.2, 0.08);
    const refGeo = new THREE.PlaneGeometry(0.06, 0.14);
    const pineGeo = new THREE.ConeGeometry(1.6, 7, 7);
    const pineMat = makeForest(0, 1, 0, () => null, null).material as THREE.Material; // the pines' snow-dusted look
    this.owned.push(postGeo, refGeo, pineGeo, pineMat);
    for (let i = 0; i < 16; i++) {
      for (const x of [-3.4, 3.4]) {
        const post = new THREE.Group();
        const p = new THREE.Mesh(postGeo, dark);
        p.position.y = 0.6;
        const r = new THREE.Mesh(refGeo, reflector);
        r.position.set(0, 1.05, 0.045);
        post.add(p, r);
        post.position.set(x, 0, -i * 10 - (x > 0 ? 5 : 0));
        g.add(post);
        this.scrolling.push(post);
      }
    }
    let seed = 7;
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 46; i++) {
      const side = i % 2 ? 1 : -1;
      const pine = new THREE.Mesh(pineGeo, pineMat);
      const s = 0.7 + rnd() * 0.9;
      pine.scale.set(s, s * (0.9 + rnd() * 0.5), s);
      pine.position.set(side * (8 + rnd() * 22), 3 * s, -rnd() * 160);
      g.add(pine);
      this.scrolling.push(pine);
    }
    // headlights
    for (const x of [-0.75, 0.75]) {
      const h = this.addLight(new THREE.SpotLight('#fff1d6', 26, 70, 0.42, 0.55, 1.4), 'road', g, true);
      h.position.set(x, 0.75, -1.8);
      h.target.position.set(x * 0.4, 0, -28);
      g.add(h.target);
      this.headlights.push(h);
    }
    this.snow = makeSnow(1700, [-4.5, 4.5, 0, 2.6, -16, 1], new THREE.Vector3(0, 0.75, -1.8).add(ROAD), new THREE.Vector3(0, -0.12, -1).normalize(), 0.01, true);
    g.add(this.snow.points);
    this.owned.push(this.snow.points.geometry, this.snow.mat);
    if (this.snow.streaks) {
      g.add(this.snow.streaks);
      this.owned.push(this.snow.streaks.geometry, this.snow.streaks.material as THREE.Material);
    }
    this.addCar(g, 'road');
    this.root.add(g);
    this.sets.set('road', g);
  }

  /** Arrival: the gate, the sign in the headlights, and up on the ridge the station and its mast. */
  private buildGate(signTex: THREE.Texture): void {
    const g = new THREE.Group();
    g.position.copy(GATE);
    const head = { pos: new THREE.Vector3(0, 0.75, -1.8).add(GATE), dir: new THREE.Vector3(0, -0.06, -1).normalize(), level: this.headLevel };
    const field = makeSnowfield(260, { road: { x: GATE.x, z: GATE.z + 2 }, head });
    const snowMat = field.material as THREE.Material;
    const dark = new THREE.MeshStandardMaterial({ color: '#141617', roughness: 0.8, metalness: 0.2 });
    const building = new THREE.MeshStandardMaterial({ color: '#1a1c1f', roughness: 0.95 });
    const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.55, metalness: 0.1 });
    const barMat = new THREE.MeshStandardMaterial({ map: makeStripesTexture(), roughness: 0.6 });
    const fenceTex = makeFenceTexture();
    const fenceMat = new THREE.MeshStandardMaterial({ color: '#7d8186', alphaMap: fenceTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.6 });
    this.owned.push(field.geometry, snowMat, dark, building, signMat, barMat, barMat.map!, fenceTex, fenceMat);
    const geo = <T extends THREE.BufferGeometry>(x: T): T => {
      this.owned.push(x);
      return x;
    };
    // the ground: flat at the gate, then a long rise to the ridge
    const ground = field;
    ground.position.set(0, 0, -25);
    const sky = makeNightSky(this.skyTime, 105);
    this.owned.push(sky.geometry, sky.material as THREE.Material);
    g.add(sky);
    // pines behind the fence and up the slope, the road's cutting and the station left clear
    const slopeY = (z: number): number => Math.min(16, Math.max(0, ((-z - 52) / 70) * 16));
    const forest = makeForest(160, 23, 0, (rnd) => {
      const x = (rnd() - 0.5) * 180;
      const z = -14 - rnd() * 140;
      if (Math.abs(x) < 6) return null;
      if (x > -28 && x < 26 && z < -112) return null;
      return [x, z, slopeY(z)];
    }, null);
    this.owned.push(forest.geometry, forest.material as THREE.Material);
    g.add(forest);
    const slope = new THREE.Mesh(geo(new THREE.PlaneGeometry(200, 75)), snowMat);
    slope.rotation.x = -Math.PI / 2 + Math.atan2(16, 70);
    slope.position.set(0, 8, -90);
    g.add(ground, slope);
    // the gate: posts, a striped barrier, chain-link either side, and the sign
    for (const x of [-2.8, 2.8]) {
      const post = new THREE.Mesh(geo(new THREE.BoxGeometry(0.16, 1.4, 0.16)), dark);
      post.position.set(x, 0.7, -10);
      g.add(post);
    }
    const bar = new THREE.Mesh(geo(new THREE.BoxGeometry(5.6, 0.12, 0.08)), barMat);
    bar.position.set(0, 1.0, -10);
    g.add(bar);
    for (const x of [-17.8, 17.8]) {
      const fence = new THREE.Mesh(geo(new THREE.PlaneGeometry(30, 2.2)), fenceMat);
      fence.position.set(x, 1.1, -10.1);
      g.add(fence);
    }
    const sign = new THREE.Mesh(geo(new THREE.PlaneGeometry(1.3, 0.975)), signMat);
    sign.position.set(1.2, 1.55, -9.95);
    sign.rotation.set(0.02, -0.06, 0.015);
    g.add(sign);
    // the station on the ridge: a long low block, a taller wing, no lights
    const block = new THREE.Mesh(geo(new THREE.BoxGeometry(34, 8, 14)), building);
    block.position.set(-6, 20, -132);
    const wing = new THREE.Mesh(geo(new THREE.BoxGeometry(10, 13, 12)), building);
    wing.position.set(14, 22.5, -130);
    g.add(block, wing);
    // the mast: a lattice of four legs with cross-bracing, a red beacon at the top and halfway
    const parts: THREE.BufferGeometry[] = [];
    const H = 48;
    const legAt = (y: number): number => 2.2 * (1 - (y / H) * 0.85);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
      const top = new THREE.Vector3(sx! * legAt(H), H, sz! * legAt(H));
      const bot = new THREE.Vector3(sx! * legAt(0), 0, sz! * legAt(0));
      parts.push(beam(bot, top, 0.12));
    }
    for (let y = 0; y < H; y += 4) {
      const a = legAt(y);
      const b = legAt(y + 4);
      for (const [p, q] of [[[a, -a], [-b, -b]], [[-a, -a], [b, -b]], [[a, a], [-b, a > 0 ? b : -b]], [[a, -a], [b, b]]] as const) {
        parts.push(beam(new THREE.Vector3(p[0], y, p[1]), new THREE.Vector3(q[0], y + 4, q[1]), 0.05));
      }
    }
    const mastGeo = geo(mergeGeometries(parts, false) ?? new THREE.BufferGeometry());
    for (const p of parts) p.dispose();
    const mast = new THREE.Mesh(mastGeo, dark);
    mast.position.set(4, 24, -140);
    g.add(mast);
    const beaconGeo = geo(new THREE.SphereGeometry(0.45, 12, 8));
    for (const [y, phase] of [[H + 0.4, 0], [H * 0.5, 0.9]] as const) {
      const mat = new THREE.MeshBasicMaterial({ color: '#ff2a1a', fog: false });
      this.owned.push(mat);
      const mesh = new THREE.Mesh(beaconGeo, mat);
      mesh.position.set(4, 24 + y, -140);
      const light = new THREE.PointLight('#ff2a1a', 0, 40, 1.5);
      light.position.copy(mesh.position);
      g.add(mesh, light);
      this.beacons.push({ mesh, light, phase });
    }
    for (const x of [-0.75, 0.75]) {
      const h = this.addLight(new THREE.SpotLight('#fff1d6', 30, 60, 0.42, 0.55, 1.4), 'gate', g, true);
      h.position.set(x, 0.75, -1.8);
      h.target.position.set(x * 0.6, 0.6, -12);
      g.add(h.target);
      this.headlights.push(h);
    }
    this.gateSnow = makeSnow(2600, [-14, 14, 0, 12, -40, 2], new THREE.Vector3(0, 0.75, -1.8).add(GATE), new THREE.Vector3(0, -0.05, -1).normalize(), 0.05);
    g.add(this.gateSnow.points);
    this.owned.push(this.gateSnow.points.geometry, this.gateSnow.mat);
    this.addCar(g, 'gate');
    this.root.add(g);
    this.sets.set('gate', g);
  }

  /** The inside of the car, seen from the driver's seat: dashboard, wheel, pillars, mirror, a wiper. */
  private addCar(g: THREE.Group, set: SetName): void {
    const plastic = new THREE.MeshStandardMaterial({ color: '#0c0c0d', roughness: 0.75 });
    const glow = new THREE.MeshBasicMaterial({ color: '#ff9a3c' });
    const radio = new THREE.MeshBasicMaterial({ color: '#4dff9a' });
    this.owned.push(plastic, glow, radio);
    const box = (w: number, h: number, d: number): THREE.BufferGeometry => {
      const b = new THREE.BoxGeometry(w, h, d);
      this.owned.push(b);
      return b;
    };
    const dash = new THREE.Mesh(box(1.8, 0.28, 0.55), plastic);
    dash.position.set(0, 0.7, -0.62);
    const hood = new THREE.Mesh(box(1.7, 0.05, 1.2), plastic);
    hood.position.set(0, 0.72, -1.45);
    hood.rotation.x = 0.06;
    const wheelGeo = new THREE.TorusGeometry(0.19, 0.018, 8, 32);
    this.owned.push(wheelGeo);
    const wheel = new THREE.Mesh(wheelGeo, plastic);
    wheel.position.set(-0.36, 0.86, -0.36);
    wheel.rotation.x = -0.45;
    const roof = new THREE.Mesh(box(1.9, 0.08, 0.9), plastic);
    roof.position.set(0, 1.48, -0.2);
    const mirror = new THREE.Mesh(box(0.22, 0.07, 0.03), plastic);
    mirror.position.set(0.08, 1.36, -0.55);
    g.add(dash, hood, wheel, roof, mirror);
    for (const x of [-0.78, 0.78]) {
      const pillar = new THREE.Mesh(box(0.055, 0.75, 0.05), plastic);
      pillar.position.set(x * 1.1, 1.13, -0.6);
      pillar.rotation.x = -0.55;
      pillar.rotation.z = x < 0 ? -0.12 : 0.12;
      g.add(pillar);
    }
    const dial = new THREE.Mesh(box(0.1, 0.03, 0.005), glow);
    dial.position.set(-0.36, 0.83, -0.4);
    const band = new THREE.Mesh(box(0.12, 0.025, 0.005), radio);
    band.position.set(0.05, 0.8, -0.36);
    g.add(dial, band);
    this.dashGlow = this.addLight(new THREE.PointLight('#ff9a50', 0.08, 0.8, 2), set, g);
    this.dashGlow.position.set(-0.2, 0.9, -0.35);
    // one wiper, pivoting at the bottom of the windscreen
    const pivot = new THREE.Group();
    pivot.position.set(0.32, 0.86, -0.74);
    pivot.rotation.x = -0.55;
    const blade = new THREE.Mesh(box(0.012, 0.6, 0.012), plastic);
    blade.position.y = 0.3;
    pivot.add(blade);
    g.add(pivot);
    if (set === 'road') this.wiper = pivot;
    else {
      const parked = pivot.clone();
      parked.rotation.z = 0.15;
      g.remove(pivot);
      g.add(parked);
    }
  }
}

// ------------------------------------------------------------------ shots
// Positions are relative to the set's origin (the station shot: to the radio on the desk).

const SHOTS: Record<string, Shot> = {
  // 1987: close on the radio, torch shaking; Toby whispers into the tape recorder
  station87: {
    set: 'station', shake: 0.006, exposure: 1,
    keys: [
      { t: 0, pos: [-0.45, 0.55, -1.5], look: [0, 0.1, 0], fov: 46, focus: 1.5 },
      { t: 9, pos: [-0.25, 0.5, -1.3], look: [0.05, 0.1, 0], fov: 44, focus: 1.35 },
    ],
  },
  // the creak: the view swings round to the doorway, and something is standing in it
  station87turn: {
    set: 'station', shake: 0.012, exposure: 1,
    keys: [
      { t: 0, pos: [-0.25, 0.5, -1.3], look: [0.05, 0.1, 0], fov: 44, focus: 1.35 },
      { t: 1.6, pos: [-0.3, 0.55, -1.45], look: [-1.0, 0.75, -3.6], fov: 46, focus: 2.6 },
      { t: 6, pos: [-0.3, 0.53, -1.5], look: [-1.05, 0.8, -3.6], fov: 44, focus: 2.6 },
    ],
  },
  // 1994: across the desk, from the clipping to the parcel and its tape
  flatDolly: {
    set: 'flat', exposure: 0.75,
    keys: [
      { t: 0, pos: [0.62, 1.08, 0.62], look: [0.42, 0.78, 0.12], fov: 36, focus: 0.6 },
      { t: 7, pos: [0.3, 1.04, 0.66], look: [0.2, 0.78, 0.15], fov: 36, focus: 0.62 },
      { t: 13, pos: [-0.05, 1.02, 0.6], look: [-0.16, 0.79, 0.2], fov: 34, focus: 0.45 },
      { t: 17, pos: [-0.12, 1.0, 0.55], look: [-0.16, 0.79, 0.2], fov: 32, focus: 0.4 },
    ],
  },
  // the tape plays: a slow push in on the machine
  flatPush: {
    set: 'flat', exposure: 0.75,
    keys: [
      { t: 0, pos: [0.0, 1.02, 0.62], look: [0.12, 0.84, 0.02], fov: 34, focus: 0.62 },
      { t: 26, pos: [0.08, 0.94, 0.3], look: [0.12, 0.85, 0.02], fov: 30, focus: 0.3 },
    ],
  },
  road: {
    set: 'road', shake: 0.004, exposure: 1.05,
    keys: [
      { t: 0, pos: [-0.36, 1.18, 0], look: [-0.2, 0.9, -20], fov: 55, focus: 12 },
      { t: 14, pos: [-0.36, 1.18, 0], look: [0.0, 0.95, -20], fov: 52, focus: 12 },
    ],
  },
  // arrival: the sign in the headlights, then (lights off) up to the mast
  gate: {
    set: 'gate', shake: 0.002, exposure: 1.1,
    keys: [
      { t: 0, pos: [-0.36, 1.18, 0], look: [0.9, 1.35, -10], fov: 48, focus: 10 },
      { t: 8, pos: [-0.36, 1.18, 0], look: [1.1, 1.5, -10], fov: 38, focus: 10 },
      { t: 10, pos: [-0.36, 1.18, 0], look: [1.1, 1.5, -10], fov: 38, focus: 10 },
      { t: 14, pos: [-0.36, 1.2, 0], look: [3.2, 38, -140], fov: 46, focus: 80 },
      { t: 20, pos: [-0.36, 1.2, 0], look: [3.4, 40, -140], fov: 44, focus: 80 },
    ],
  },
};

// ------------------------------------------------------------------ helpers

/** A box stretched between two points (for the mast lattice). */
function beam(a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.BoxGeometry(r, len, r);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
  return g;
}

/** Venetian blinds: bright slats with dark gaps, for the streetlight through the window. */
function makeBlindsCookie(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(128, 128, 30, 128, 128, 128);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(1, '#000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#000';
  for (let y = 0; y < 256; y += 32) g.fillRect(0, y + 19, 256, 13);
  g.fillRect(122, 0, 6, 256); // the cord
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeTracksTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 512);
  for (const x of [30, 98]) {
    for (let y = 0; y < 512; y++) {
      const w = 14 + Math.sin(y * 0.05) * 2;
      g.fillStyle = `rgba(70,74,80,${0.45 + Math.random() * 0.2})`;
      g.fillRect(x - w / 2 + Math.sin(y * 0.013) * 3, y, w, 1);
    }
  }
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(120,124,130,${Math.random() * 0.25})`;
    g.fillRect(Math.random() * 128, Math.random() * 512, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 30);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeStripesTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 16;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#e8e2d6' : '#a8261c';
    g.fillRect(i * 32, 0, 32, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeFenceTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#fff';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(64, 64);
  g.moveTo(64, 0);
  g.lineTo(0, 64);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(160, 12);
  return t;
}

type Snow = { points: THREE.Points; vel: Float32Array; box: [number, number, number, number, number, number]; speed: number; mat: THREE.ShaderMaterial; streaks?: THREE.LineSegments };

/**
 * Snowflakes that show only where light falls on them: inside the headlight cone (strongest
 * near the car) plus a faint ambient. Positions are moved on the CPU.
 */
function makeSnow(count: number, box: [number, number, number, number, number, number], headPos: THREE.Vector3, headDir: THREE.Vector3, ambient: number, streak = false): Snow {
  const pos = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = box[0] + Math.random() * (box[1] - box[0]);
    pos[i * 3 + 1] = box[2] + Math.random() * (box[3] - box[2]);
    pos[i * 3 + 2] = box[4] + Math.random() * (box[5] - box[4]);
    vel[i * 3] = (Math.random() - 0.5) * 0.6;
    vel[i * 3 + 1] = -(0.6 + Math.random() * 0.9);
    vel[i * 3 + 2] = (Math.random() - 0.5) * 0.4;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uHeadPos: { value: headPos },
      uHeadDir: { value: headDir },
      uAmbient: { value: ambient },
      uHead: { value: 1 },
      uPx: { value: 600 },
      uGround: { value: headPos.y - 0.75 },
    },
    vertexShader: /* glsl */ `
      uniform vec3 uHeadPos; uniform vec3 uHeadDir; uniform float uAmbient; uniform float uHead; uniform float uPx; uniform float uGround;
      varying float vI;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec3 d = wp.xyz - uHeadPos;
        float dist = length(d);
        float c = dot(d / max(dist, 0.001), uHeadDir);
        float cone = smoothstep(0.78, 0.97, c) * smoothstep(2.1, 0.7, wp.y - uGround) * uHead * 3.0 / (1.0 + 0.045 * dist * dist);
        vI = uAmbient + cone;
        vec4 mv = viewMatrix * wp;
        float size = 0.45 + fract(sin(float(gl_VertexID) * 12.9898) * 43758.5453);
        gl_PointSize = clamp(0.016 * size * uPx / -mv.z, 1.0, 22.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vI;
      void main() {
        float r = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.05, r);
        gl_FragColor = vec4(vec3(0.92, 0.95, 1.0) * min(vI, 1.4), a * min(vI, 1.0));
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  const snow: Snow = { points, vel, box, speed: 0, mat };
  if (streak) {
    // each flake also draws a short line back along its travel: what a moving windscreen sees
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 6), 3));
    const ends = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) ends[i * 2] = 1;
    lines.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1));
    const lineMat = new THREE.ShaderMaterial({
      uniforms: mat.uniforms,
      vertexShader: /* glsl */ `
        uniform vec3 uHeadPos; uniform vec3 uHeadDir; uniform float uAmbient; uniform float uHead; uniform float uGround;
        attribute float aEnd;
        varying float vI; varying float vA;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vec3 d = wp.xyz - uHeadPos;
          float dist = length(d);
          float c = dot(d / max(dist, 0.001), uHeadDir);
          vI = uAmbient + smoothstep(0.78, 0.97, c) * smoothstep(2.1, 0.7, wp.y - uGround) * uHead * 3.0 / (1.0 + 0.045 * dist * dist);
          vA = aEnd;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        varying float vI; varying float vA;
        void main() { gl_FragColor = vec4(vec3(0.92, 0.95, 1.0) * min(vI, 1.4), min(vI, 1.0) * vA * 0.6); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    snow.streaks = new THREE.LineSegments(lines, lineMat);
    snow.streaks.frustumCulled = false;
  }
  return snow;
}

function stepSnow(s: Snow, dt: number, forward: number, fovPx: number): void {
  const pos = s.points.geometry.getAttribute('position') as THREE.BufferAttribute;
  const a = pos.array as Float32Array;
  const [x0, x1, y0, y1, z0, z1] = s.box;
  for (let i = 0; i < a.length; i += 3) {
    a[i] = a[i]! + s.vel[i]! * dt;
    a[i + 1] = a[i + 1]! + s.vel[i + 1]! * dt;
    a[i + 2] = a[i + 2]! + (s.vel[i + 2]! + forward) * dt;
    if (a[i + 1]! < y0) a[i + 1] = y1;
    if (a[i + 2]! > z1) a[i + 2] = z0;
    if (a[i]! < x0) a[i] = x1;
    else if (a[i]! > x1) a[i] = x0;
  }
  pos.needsUpdate = true;
  s.mat.uniforms.uPx!.value = fovPx;
  if (s.streaks) {
    const la = s.streaks.geometry.getAttribute('position') as THREE.BufferAttribute;
    const l = la.array as Float32Array;
    const k = 0.075; // the streak is where the flake was this long ago
    for (let i = 0, j = 0; i < a.length; i += 3, j += 6) {
      l[j] = a[i]!;
      l[j + 1] = a[i + 1]!;
      l[j + 2] = a[i + 2]!;
      l[j + 3] = a[i]! - s.vel[i]! * k;
      l[j + 4] = a[i + 1]! - s.vel[i + 1]! * k;
      l[j + 5] = a[i + 2]! - (s.vel[i + 2]! + forward) * k;
    }
    la.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ the car's sounds, synthesised here

function fill(ctx: BaseAudioContext, seconds: number, fn: (t: number) => number): AudioBuffer {
  const n = Math.floor(seconds * ctx.sampleRate);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    d[i] = fn(i / ctx.sampleRate);
    peak = Math.max(peak, Math.abs(d[i]!));
  }
  for (let i = 0; i < n; i++) d[i] = (d[i]! / (peak || 1)) * 0.9;
  return buf;
}

/** An old engine at a steady speed on a snowy road: low firing pulses, tyre roar, a looping 4 s. */
function makeEngine(ctx: BaseAudioContext): AudioBuffer {
  let lp = 0;
  let lp2 = 0;
  const f = 31.25; // whole cycles in 4 s, so it loops cleanly
  return fill(ctx, 4, (t) => {
    const fire = Math.sin(2 * Math.PI * f * t) * 0.6 + Math.sin(2 * Math.PI * f * 2 * t) * 0.35 + Math.sin(2 * Math.PI * f * 3 * t + 1) * 0.15;
    const pulse = 0.65 + 0.35 * Math.max(0, Math.sin(2 * Math.PI * f * 0.5 * t));
    lp += 0.02 * (Math.random() * 2 - 1 - lp);
    lp2 += 0.12 * (Math.random() * 2 - 1 - lp2);
    return fire * pulse * 0.7 + lp * 2.2 + lp2 * 0.25;
  });
}

function makeWiper(ctx: BaseAudioContext | null): AudioBuffer | null {
  if (!ctx) return null;
  return fill(ctx, 0.5, (t) => {
    const squeak = Math.sin(2 * Math.PI * (900 + 300 * t) * t) * Math.sin((Math.PI * t) / 0.5) * 0.25 * (0.5 + Math.random() * 0.5);
    const thud = t > 0.42 ? Math.sin(2 * Math.PI * 90 * (t - 0.42)) * Math.exp(-(t - 0.42) * 60) : 0;
    return squeak + thud * 0.8;
  });
}

function makeClunk(ctx: BaseAudioContext | null): AudioBuffer | null {
  if (!ctx) return null;
  let lp = 0;
  return fill(ctx, 1.2, (t) => {
    lp += 0.05 * (Math.random() * 2 - 1 - lp);
    // the engine dies: a last shudder, then a click from the key
    const die = Math.sin(2 * Math.PI * (32 - 20 * t) * t) * Math.exp(-t * 3.5);
    const click = t > 0.85 && t < 0.88 ? (Math.random() * 2 - 1) : 0;
    return die * 0.8 + lp * Math.exp(-t * 4) + click * 0.6;
  });
}
