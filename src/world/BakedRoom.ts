import * as THREE from 'three';
import type { DressingDef } from './Dressing';
import type { ExteriorDef } from './Exterior';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Disposable } from '../engine/core';
import type { Physics } from '../engine/Physics';
import type { Spawn } from '../gameplay/PlayerController';
import { useAmbientCube, type ModelDef } from './Props';
import { BOX_FACES, boxFaces, chartUV, cylBasis, layoutRoom, roomHash, type AtlasDef, type Chart, type PrimDef } from './roomLayout';

export interface MaterialDef {
  tex?: string;
  scale?: number;
  tint?: string;
  color?: string;
  roughness?: number;
}

export interface RoomFx {
  fog: { color: string; density: number };
  exposure: number;
  probe?: number[];
  /** flat ambient irradiance for moving objects, linear RGB */
  dynamicAmbient?: number[];
  skyCard?: SkyCardDef;
  skyCards?: SkyCardDef[];
  /** the real view out of the windows (src/world/Exterior.ts) */
  exterior?: ExteriorDef;
  shaft?: { c: number[]; u: number[]; v: number[]; dir: number[]; length: number; color: string; intensity: number };
  dust?: { count: number; size: number } | null;
}

export interface DoorDef {
  id: string; hinge: number[]; width: number; height: number; thickness: number; openYawDeg: number; m: string; locked?: boolean; baseYawDeg?: number;
  /** locked until this item is carried ('key:lift') */
  key?: string;
  /** locked until this story flag is set */
  flag?: string;
  /** using it (once unlocked) ends the chapter */
  exit?: boolean;
  /** string key shown when it will not open */
  lockedText?: string;
}
export interface ReadableDef { id: string; kind: string; at: number[]; size: number[]; yawDeg?: number; wall?: boolean }
export interface KeypadDef { id: string; at: number[]; code: string; unlocks: string; yawDeg?: number }
export interface FuseBoxDef { id: string; at: number[]; needs: string[]; unlocks: string }
export interface SkyCardDef { c: number[]; size: number[]; top: string; bottom: string; intensity: number }
export interface HidingSpotDef { id: string; kind: string; at: number[]; eye: number[]; yawDeg: number; exit: number[] }
export interface PickupDef { id: string; item: string; p: number[]; shape: string }
export interface CheckpointDef { id: string; min: number[]; max: number[]; spawn: Spawn }
export interface RoomEntities {
  doors?: DoorDef[];
  hidingSpots?: HidingSpotDef[];
  pickups?: PickupDef[];
  checkpoints?: CheckpointDef[];
  readables?: ReadableDef[];
  /** signs, plans and writing on the walls (src/world/Dressing.ts) */
  dressing?: DressingDef[];
  points?: Record<string, number[]>;
  sightingZone?: { min: number[]; max: number[] };
  keypads?: KeypadDef[];
  fuseBox?: FuseBoxDef;
  debugThreat?: number[];
  listener?: { spawn: number[]; patrol: number[][]; nav: { minX: number; maxX: number; minZ: number; maxZ: number }; wakeOn?: string; entrances?: number[][] };
  /** rooms whose noises never reach it while their door is shut */
  quietZones?: Array<{ min: number[]; max: number[]; door: string }>;
  /** wall radios that can be switched on to draw it away */
  radios?: Array<{ id: string; at: number[] }>;
  /** Chapter 2: the reel reader in the listening booth */
  reader?: { id: string; at: number[]; radius: number; decks?: number[][] };
  /** Chapter 3: the drain valves (in wall order), the flood water, and the way out */
  valves?: Array<{ id: string; at: number[]; plate: number; pipe: string; yawDeg: number }>;
  water?: { zones: Array<{ min: number[]; max: number[] }>; level: number; floorY?: number };
  /** Chapter 4: the three tuning consoles, and the main console's two choices */
  consoles?: Array<{ id: string; at: number[]; band: string; yawDeg: number; screen?: number[]; dial?: number[]; face?: number }>;
  mainConsole?: { deck: number[]; reel: number[]; yawDeg: number };
  /** Chapter 3: Toby's locker (keypad on the front, door hinged on its left) */
  tobyLocker?: { at: number[]; hinge: number[]; width: number; height: number; code: string; keypad: number[] };
  /** areas that trigger a story beat the first time the player enters */
  triggers?: Array<{ id: string; min: number[]; max: number[] }>;
  /** places where a figure may be glimpsed: feet position and facing */
  apparitions?: Array<{ p: number[]; yawDeg: number }>;
  /** where unseen sounds come from: other rooms, the floor above */
  soundSpots?: { far: number[][]; above: number[][]; knock: number[][]; radio: number[] };
}

export interface RoomDef {
  id: string;
  name: string;
  spawn: Spawn;
  reverb: string;
  surface: string;
  atlas: AtlasDef;
  materials: Record<string, MaterialDef>;
  bake: { emax: number };
  fx: RoomFx;
  prims: PrimDef[];
  models?: ModelDef[];
  /** true when geometry and lightmaps come from tools/blender/bake_room.py (public/assets/rooms). */
  blender?: boolean;
  /** Real-time lights without shadows (budget: two in view besides the flashlight). */
  entities?: RoomEntities;
  /** rooms, for hiding furniture the player cannot see; the first zone is the hub the others open onto */
  /**
   * Rooms, for drawing only what can be seen. Each opens on the first (the hub) through `via` (a door,
   * or null for an archway), unless `noHub`; `links` join it to other rooms directly (the loops).
   */
  zones?: Array<{ id: string; min: number[]; max: number[]; via: string | null; noHub?: boolean; links?: Array<{ to: string; door: string | null }> }>;
  dynLights?: Array<{ type?: string; p: number[]; dir?: number[]; color: string; intensity: number; distance: number; angleDeg?: number; flicker?: boolean }>;
}

interface Builder {
  pos: number[];
  nrm: number[];
  uv: number[];
  uv1: number[];
  col: number[];
  idx: number[];
}

const newBuilder = (): Builder => ({ pos: [], nrm: [], uv: [], uv1: [], col: [], idx: [] });

/**
 * Baked surfaces already hold the room's light in their lightmaps. Of the real-time lights they need
 * the torch (the spot lights) and the first ROOM_POINT_LIGHTS point lights: the floor's two lamps and
 * the floor script's glow, which the game adds to the scene before anything else. The helper lights by
 * the camera (the close-up lamp, the reading light, the fills on the hand and the recorder) are for
 * things that move and are held close; the walls skip them. Nothing on screen changes, but a phone's
 * GPU pays for every light on every pixel, and the baked room is most of the pixels.
 */
export const ROOM_POINT_LIGHTS = 3;
const POINT_LOOP = 'for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {';
function onlyRoomLights(mat: THREE.Material): void {
  mat.onBeforeCompile = (shader) => {
    const n = Math.min((shader as unknown as { numPointLights?: number }).numPointLights ?? 0, ROOM_POINT_LIGHTS);
    if (n <= 0) return;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_begin>',
      THREE.ShaderChunk.lights_fragment_begin.replace(POINT_LOOP, `for ( int i = 0; i < ${n}; i ++ ) {`),
    );
  };
  mat.customProgramCacheKey = () => `room-lights-${ROOM_POINT_LIGHTS}`;
}

/**
 * A room built from box/cylinder primitives with PBR materials and a baked
 * lightmap. Static geometry is merged into one mesh per material.
 */
export class BakedRoom implements Disposable {
  readonly group = new THREE.Group();
  readonly spawn: Spawn;
  private readonly owned: Array<{ dispose(): void }> = [];
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private readonly flicker: Array<{ light: THREE.SpotLight; base: number }> = [];
  private time = 0;
  private readonly materialMap = new Map<string, THREE.MeshStandardMaterial>();
  private readonly litMaterials: THREE.MeshStandardMaterial[] = [];
  /** lightmaps for the architecture and the furniture, without and with the mains lights (powered ones optional) */
  private readonly maps: { arch: { off: THREE.Texture | null; on: THREE.Texture | null }; props: { off: THREE.Texture | null; on: THREE.Texture | null } } = {
    arch: { off: null, on: null },
    props: { off: null, on: null },
  };
  private readonly archLit: THREE.MeshStandardMaterial[] = [];
  private readonly propsLit: THREE.MeshStandardMaterial[] = [];
  private readonly tubeMaterials: THREE.MeshStandardMaterial[] = [];
  /** each tube's position and, during a blackout, when it goes out */
  private readonly tubes: Array<{ mat: THREE.MeshStandardMaterial; x: number; z: number; offAt: number }> = [];
  private blackout = -1;
  private powered = false;
  private readonly zoneMeshes = new Map<string, THREE.Mesh[]>();
  /** 0..1: how badly the mains lights are struggling (the Listener's signal does this) */
  interference = 0;
  /** accessibility: no rapid stutter or strobing */
  reduceFlashing = false;

  /** where this room sits in the building (all its own coordinates are local to it) */
  readonly offset = new THREE.Vector3();

  private constructor(
    readonly def: RoomDef,
    private readonly scene: THREE.Scene,
  ) {
    this.spawn = def.spawn;
    this.group.name = `room:${def.id}`;
  }

  /**
   * `offset` places the room in the building. `pooledLights`: the room's real-time lights are left to
   * the caller, which keeps one small set and moves it to whichever floor the player is on (a light
   * hidden or added mid-game recompiles every material).
   */
  static async load(def: RoomDef, scene: THREE.Scene, physics: Physics, maxAnisotropy: number, opts: { offset?: THREE.Vector3; pooledLights?: boolean } = {}): Promise<BakedRoom> {
    const room = new BakedRoom(def, scene);
    if (opts.offset) room.offset.copy(opts.offset);
    const off = room.offset;
    const base = import.meta.env.BASE_URL;
    const loader = new THREE.TextureLoader();
    const layout = layoutRoom(def.prims, def.atlas);

    const loadLightmap = async (url: string): Promise<THREE.Texture> => {
      const tex = await loader.loadAsync(url);
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace; // values are sRGB-encoded irradiance / emax
      tex.channel = 1;
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      room.owned.push(tex);
      return tex;
    };

    // Warn (do not fail) when the lightmap on disk was baked for different geometry.
    if (!def.blender) try {
      const meta = (await (await fetch(`${base}assets/lightmaps/${def.id}.json`)).json()) as { hash: string };
      if (meta.hash !== roomHash(def.prims, def.atlas)) {
        console.warn(`[room:${def.id}] lightmap is stale. Run: node tools/bake-lightmap.mjs ${def.id}`);
      }
    } catch {
      console.warn(`[room:${def.id}] no lightmap metadata found`);
    }

    const lightMap = await loadLightmap(def.blender ? `${base}assets/rooms/${def.id}_arch.png` : `${base}assets/lightmaps/${def.id}.png`);
    room.maps.arch.off = lightMap;
    if (def.blender) room.maps.arch.on = await loadLightmap(`${base}assets/rooms/${def.id}_arch_power.png`).catch(() => null);

    // ---- materials
    const materials = new Map<string, THREE.MeshStandardMaterial>();
    const scales = new Map<string, number>();
    await Promise.all(
      Object.entries(def.materials).map(async ([key, m]) => {
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(m.tint ?? m.color ?? '#ffffff'),
          roughness: m.roughness ?? 1,
          metalness: 0,
          lightMap,
          lightMapIntensity: def.bake.emax,
        });
        scales.set(key, m.scale ?? 1);
        if (m.tex) {
          const [diff, nor, arm] = await Promise.all(
            ['diff', 'nor', 'arm'].map((s) => loader.loadAsync(`${base}assets/textures/${m.tex}_${s}.jpg`)),
          );
          for (const t of [diff!, nor!, arm!]) {
            t.wrapS = t.wrapT = THREE.RepeatWrapping;
            t.anisotropy = Math.min(8, maxAnisotropy);
            room.owned.push(t);
          }
          diff!.colorSpace = THREE.SRGBColorSpace;
          mat.map = diff!;
          mat.normalMap = nor!;
          // Packed ORM: R = occlusion, G = roughness, B = metalness
          mat.aoMap = arm!;
          mat.roughnessMap = arm!;
          mat.metalnessMap = arm!;
          mat.metalness = 1;
        }
        materials.set(key, mat);
        room.materialMap.set(key, mat);
        room.litMaterials.push(mat);
        onlyRoomLights(mat);
        room.archLit.push(mat);
        room.owned.push(mat);
      }),
    );

    // ---- geometry, merged per material
    const builders = new Map<string, Builder>();
    const glow = newBuilder();
    const colour = new THREE.Color();
    def.prims.forEach((prim, pi) => {
      if (prim.collide && prim.t === 'box') {
        const at = v3(prim.p);
        physics.addStaticBox({ x: at.x + off.x, y: at.y + off.y, z: at.z + off.z }, v3(prim.s ?? []), prim.yaw ?? 0);
      }
      if (prim.emissive) {
        colour.set(prim.emissive).multiplyScalar(prim.emissiveIntensity ?? 1);
        addEmissiveBox(glow, prim, colour);
        return;
      }
      if (def.blender || prim.m === 'none' || !materials.has(prim.m)) return;
      let b = builders.get(prim.m);
      if (!b) builders.set(prim.m, (b = newBuilder()));
      const scale = scales.get(prim.m) ?? 1;
      if (prim.t === 'cyl') addCylinder(b, prim, pi, layout.charts, layout.chartOf, layout.size, scale);
      else {
        for (const fi of boxFaces(prim)) {
          const ch = layout.charts[layout.chartOf[pi * 8 + fi]!];
          if (ch) addQuad(b, ch, layout.size, scale);
        }
      }
    });

    for (const [key, b] of builders) {
      const geo = toGeometry(b, false);
      const mesh = new THREE.Mesh(geo, materials.get(key));
      mesh.name = `static:${key}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      room.group.add(mesh);
      room.owned.push(geo);
    }
    if (glow.idx.length) {
      const geo = toGeometry(glow, true);
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'static:emissive';
      room.group.add(mesh);
      room.owned.push(geo, mat);
    }

    if (def.blender) await room.loadBlenderExport(base, materials, loadLightmap, loader, maxAnisotropy);

    for (const l of opts.pooledLights ? [] : (def.dynLights ?? [])) {
      if (l.type === 'point') {
        // a small real-time light (no shadow): lets moving things, the creature above all, catch the glow
        const point = new THREE.PointLight(l.color, l.intensity, l.distance, 2);
        point.position.set(l.p[0] ?? 0, l.p[1] ?? 0, l.p[2] ?? 0);
        room.group.add(point);
        room.owned.push(point);
        continue;
      }
      const dir = l.dir ?? [0, -1, 0];
      const spot = new THREE.SpotLight(l.color, l.intensity, l.distance, ((l.angleDeg ?? 60) * Math.PI) / 180, 0.6, 2);
      spot.position.set(l.p[0] ?? 0, l.p[1] ?? 0, l.p[2] ?? 0);
      spot.target.position.set((l.p[0] ?? 0) + (dir[0] ?? 0), (l.p[1] ?? 0) + (dir[1] ?? -1), (l.p[2] ?? 0) + (dir[2] ?? 0));
      room.group.add(spot, spot.target);
      room.owned.push(spot);
      room.flicker.push({ light: spot, base: l.intensity });
    }

    room.group.position.copy(off);
    scene.add(room.group);
    return room;
  }

  /** Make this room's reflection probe the scene's environment (the player has come into it). */
  useEnvironment(intensity: number): void {
    if (!this.envTarget) return;
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = intensity;
  }

  /**
   * Geometry modelled, simplified and lit in Blender: one GLB holding the
   * architecture and the furniture, each with a second UV set for its lightmap.
   */
  private async loadBlenderExport(
    base: string,
    archMaterials: Map<string, THREE.MeshStandardMaterial>,
    loadLightmap: (url: string) => Promise<THREE.Texture>,
    loader: THREE.TextureLoader,
    maxAnisotropy: number,
  ): Promise<void> {
    const dir = `${base}assets/rooms/`;
    const id = this.def.id;
    interface Entry { model: string; blend?: boolean; emissive?: number; diff?: string; nor?: string; arm?: string }
    const [gltf, manifest, propsLm] = await Promise.all([
      new GLTFLoader().loadAsync(`${dir}${id}.glb`),
      fetch(`${dir}${id}.json`).then((r) => r.json() as Promise<{ emax: number; materials: Record<string, Entry> }>),
      loadLightmap(`${dir}${id}_props.png`),
    ]);
    this.maps.props.off = propsLm;
    this.maps.props.on = await loadLightmap(`${dir}${id}_props_power.png`).catch(() => null);

    const texCache = new Map<string, Promise<THREE.Texture>>();
    const tex = (model: string, file: string, srgb: boolean): Promise<THREE.Texture> => {
      const url = `${base}assets/models/${model}/textures/${file}`;
      let p = texCache.get(url);
      if (!p) {
        p = loader.loadAsync(url).then((t) => {
          t.flipY = false; // glTF UV convention
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = Math.min(8, maxAnisotropy);
          if (srgb) t.colorSpace = THREE.SRGBColorSpace;
          this.owned.push(t);
          return t;
        });
        texCache.set(url, p);
      }
      return p;
    };

    const propMaterials = new Map<string, THREE.MeshStandardMaterial>();
    await Promise.all(
      Object.entries(manifest.materials).map(async ([name, e]) => {
        const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, lightMap: propsLm, lightMapIntensity: manifest.emax });
        if (e.diff) mat.map = await tex(e.model, e.diff, true);
        if (e.nor) mat.normalMap = await tex(e.model, e.nor, false);
        if (e.arm) {
          const arm = await tex(e.model, e.arm, false);
          mat.aoMap = arm;
          mat.roughnessMap = arm;
          mat.metalnessMap = arm;
          mat.metalness = 1;
        }
        if (e.blend) {
          mat.transparent = true;
          mat.opacity = 0.35;
          mat.depthWrite = false;
        }
        // the lamp's bulb material: glows when the level says the lamp is on
        if ((e.emissive ?? 0) > 0 && name.split('__')[0]!.endsWith('_light')) {
          mat.emissive.set('#ffb468');
          mat.emissiveIntensity = e.emissive ?? 0;
        }
        propMaterials.set(name, mat);
        this.litMaterials.push(mat);
        onlyRoomLights(mat);
        this.propsLit.push(mat);
        if (name.includes('fluorescent') && name.includes('glass')) {
          this.tubeMaterials.push(mat);
          const md = this.def.models?.[Number(name.split('__')[1])];
          this.tubes.push({ mat, x: md?.p[0] ?? 0, z: md?.p[2] ?? 0, offAt: 0 });
        }
        this.owned.push(mat);
      }),
    );

    gltf.scene.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const mesh of meshes) {
      const placeholder = mesh.material as THREE.Material;
      const mat = archMaterials.get(placeholder.name) ?? propMaterials.get(placeholder.name);
      placeholder.dispose();
      if (!mat) {
        console.warn(`[room:${id}] no material for "${placeholder.name}"`);
        continue;
      }
      mesh.material = mat;
      if (propMaterials.has(placeholder.name)) {
        // remember which room this piece of furniture stands in
        mesh.geometry.computeBoundingBox();
        const c = mesh.geometry.boundingBox!.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
        const zone = (this.def.zones ?? []).find((z) => c.x >= z.min[0]! && c.x <= z.max[0]! && c.z >= z.min[1]! && c.z <= z.max[1]!);
        if (zone) {
          const list = this.zoneMeshes.get(zone.id) ?? [];
          list.push(mesh);
          this.zoneMeshes.set(zone.id, list);
        }
      }
      // Architecture always casts flashlight shadows; of the furniture, only the large pieces do.
      const instance = Number(placeholder.name.split('__')[1]);
      const big = propMaterials.has(placeholder.name) ? !!this.def.models?.[instance]?.shadow : true;
      mesh.castShadow = big && !mat.transparent;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.owned.push(mesh.geometry);
    }
    this.group.add(gltf.scene);
  }

  /**
   * Capture a reflection probe from the middle of the room and use it as the
   * environment, so metal and glossy surfaces reflect this room rather than a
   * generic sky. Call once after loading, with dynamic lights off.
   */
  bakeReflectionProbe(gl: THREE.WebGLRenderer, at: THREE.Vector3, intensity: number): void {
    const cubeTarget = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
    const cubeCam = new THREE.CubeCamera(0.05, 40, cubeTarget);
    cubeCam.position.copy(at);
    const prevEnv = this.scene.environment;
    this.scene.environment = null;
    cubeCam.update(gl, this.scene);
    const pmrem = new THREE.PMREMGenerator(gl);
    this.envTarget?.dispose();
    this.envTarget = pmrem.fromCubemap(cubeTarget.texture);
    pmrem.dispose();
    cubeTarget.dispose();
    this.scene.environment = this.envTarget.texture ?? prevEnv;
    this.scene.environmentIntensity = intensity;
  }

  /**
   * A copy of a room material for something that moves (doors, pickups). It has no
   * lightmap, so it takes a flat baked-ambient colour plus real-time lights.
   */
  dynamicMaterial(key: string): THREE.MeshStandardMaterial {
    const src = this.materialMap.get(key);
    const mat = src ? src.clone() : new THREE.MeshStandardMaterial({ color: '#777777', roughness: 0.8 });
    mat.lightMap = null;
    const a = this.def.fx.dynamicAmbient ?? [0.05, 0.06, 0.08];
    const c = new THREE.Vector3(a[0], a[1], a[2]);
    useAmbientCube(mat, [c, c, c.clone().multiplyScalar(1.3), c.clone().multiplyScalar(0.6), c, c]);
    this.owned.push(mat);
    return mat;
  }

  /**
   * Room-based visibility. Furniture is drawn only in the room the player is in and in rooms
   * they can see into: through an archway, or through a door that is not shut.
   * `isOpen(doorId)` reports whether a door is at all ajar.
   */
  private portals: Map<string, Array<[string, string | null]>> | null = null;

  updateVisibility(wx: number, wz: number, isOpen: (doorId: string) => boolean): number {
    const x = wx - this.offset.x;
    const z = wz - this.offset.z;
    const zones = this.def.zones;
    if (!zones || zones.length === 0) return 0;
    const hub = zones[0]!;
    const here = zones.find((zn) => x >= zn.min[0]! && x <= zn.max[0]! && z >= zn.min[1]! && z <= zn.max[1]!) ?? hub;
    if (!this.portals) {
      // which rooms open on which, and through what
      this.portals = new Map(zones.map((zn) => [zn.id, [] as Array<[string, string | null]>]));
      const join = (a: string, b: string, door: string | null): void => {
        this.portals?.get(a)?.push([b, door]);
        this.portals?.get(b)?.push([a, door]);
      };
      for (const zn of zones) {
        if (zn !== hub && !zn.noHub) join(zn.id, hub.id, zn.via);
        for (const l of zn.links ?? []) join(zn.id, l.to, l.door);
      }
    }
    // the rooms you can see into from here: through open ways, up to three rooms off
    const seen = new Set<string>([here.id]);
    let frontier = [here.id];
    for (let depth = 0; depth < 3 && frontier.length; depth++) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const [to, door] of this.portals.get(id) ?? []) {
          if (seen.has(to) || (door !== null && !isOpen(door))) continue;
          seen.add(to);
          next.push(to);
        }
      }
      frontier = next;
    }
    let shown = 0;
    for (const zn of zones) {
      const visible = seen.has(zn.id);
      if (visible) shown++;
      for (const m of this.zoneMeshes.get(zn.id) ?? []) m.visible = visible;
    }
    return shown;
  }

  /** The tubes go out one after another from (fromX) along x, over `seconds`, then the room is dark. */
  killTubes(worldX: number, seconds: number): void {
    if (!this.powered) return;
    const fromX = worldX - this.offset.x;
    const far = Math.max(...this.tubes.map((tb) => Math.abs(tb.x - fromX)), 1);
    for (const tb of this.tubes) tb.offAt = (Math.abs(tb.x - fromX) / far) * seconds;
    this.blackout = 0;
  }

  /** true when a lightmap baked with the mains lights exists for this room */
  get hasPoweredBake(): boolean {
    return !!this.maps.arch.on;
  }

  /** Point every material at the unpowered or powered lightmap. */
  private useMaps(on: boolean): void {
    const pick = (m: { off: THREE.Texture | null; on: THREE.Texture | null }): THREE.Texture | null => (on && m.on ? m.on : m.off);
    const arch = pick(this.maps.arch);
    const props = pick(this.maps.props);
    for (const m of this.archLit) if (arch) m.lightMap = arch;
    for (const m of this.propsLit) if (props) m.lightMap = props;
  }

  /** The lightmap brightness for a given share of the tubes lit (0..1). */
  private poweredIntensity(level: number): number {
    const emax = this.def.bake.emax;
    // with a powered bake the light really comes from the tubes; without one, lift the dark bake instead
    return this.hasPoweredBake ? emax * (0.08 + 0.92 * level) : emax * (1 + 1.4 * level);
  }

  /** Mains power: the ceiling tubes come on and the building's own light replaces the moonlight. */
  setPower(on: boolean): void {
    this.powered = on;
    this.blackout = -1;
    for (const m of this.tubeMaterials) {
      m.emissive.set(on ? '#cfe0ff' : '#000000');
      m.emissiveIntensity = on ? 2.2 : 0;
    }
    this.useMaps(on);
    const k = on ? this.poweredIntensity(1) : this.def.bake.emax;
    for (const m of this.litMaterials) m.lightMapIntensity = k;
  }

  /** Tired tungsten: a slow waver with the odd brief dip. */
  update(dt: number): void {
    this.time += dt;
    const t = this.time;
    if (this.powered && this.blackout >= 0) {
      // blackout in progress: each tube spits and dies at its time; the room's light falls with them
      this.blackout += dt;
      let lit = 0;
      for (const tb of this.tubes) {
        const left = tb.offAt - this.blackout;
        const on = left > 0.35 ? 1 : left > 0 ? (this.reduceFlashing ? left / 0.35 : Math.sin(t * 90 + tb.x) > 0 ? 1.4 : 0.05) : 0;
        tb.mat.emissiveIntensity = 2.2 * on;
        if (left > 0) lit++;
      }
      const k = this.poweredIntensity(lit / Math.max(1, this.tubes.length));
      for (const m of this.litMaterials) m.lightMapIntensity = k;
      if (lit === 0) this.setPower(false);
    } else if (this.powered) {
      // old tubes buzz and stutter; near the Listener they almost fail
      const stutter = !this.reduceFlashing && Math.sin(t * 47) * Math.sin(t * 13.7) > 0.86 - this.interference * 0.7 ? 0.25 : 1;
      const level = stutter * (1 - this.interference * 0.6);
      for (const m of this.tubeMaterials) m.emissiveIntensity = 2.2 * level;
      const k = this.poweredIntensity(level);
      for (const m of this.litMaterials) m.lightMapIntensity = k;
    }
    const waver = 0.04 * Math.sin(t * 9.1) + 0.03 * Math.sin(t * 23.7 + 1.3);
    const dip = Math.sin(t * 0.83) > 0.992 || Math.sin(t * 1.37 + 2) > 0.996 ? 0.45 : 0;
    for (const f of this.flicker) f.light.intensity = f.base * (1 + waver - dip);
  }

  dispose(): void {
    this.scene.remove(this.group);
    if (this.envTarget) {
      if (this.scene.environment === this.envTarget.texture) this.scene.environment = null;
      this.envTarget.dispose();
    }
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
  }
}

const v3 = (a: number[]): { x: number; y: number; z: number } => ({ x: a[0] ?? 0, y: a[1] ?? 0, z: a[2] ?? 0 });

function toGeometry(b: Builder, withColour: boolean): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
  if (withColour) geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  else {
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    geo.setAttribute('uv1', new THREE.Float32BufferAttribute(b.uv1, 2));
  }
  geo.setIndex(b.idx);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

const CORNERS: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

/** One lightmapped rectangle. Texture UVs are world-anchored so neighbouring pieces line up. */
function addQuad(b: Builder, ch: Chart, size: number, scale: number): void {
  const base = b.pos.length / 3;
  for (const [a, c] of CORNERS) {
    let du = 0;
    let dv = 0;
    for (let k = 0; k < 3; k++) {
      const p = ch.c[k]! + ch.u[k]! * a * ch.hu + ch.v[k]! * c * ch.hv;
      b.pos.push(p);
      b.nrm.push(ch.n[k]!);
      du += p * ch.u[k]!;
      dv += p * ch.v[k]!;
    }
    b.uv.push(du / scale, dv / scale);
    chartUV(ch, a, c, size, b.uv1, b.uv1.length);
  }
  b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function addCylinder(b: Builder, prim: PrimDef, pi: number, charts: Chart[], chartOf: Int32Array, size: number, scale: number): void {
  const r = prim.r ?? 0.1;
  const h = prim.h ?? 1;
  const { A, B, C } = cylBasis(prim.axis);
  const c = [prim.p[0] ?? 0, prim.p[1] ?? 0, prim.p[2] ?? 0];
  const segs = Math.max(8, Math.min(20, Math.round(r * 70)));
  const side = charts[chartOf[pi * 8]!]!;
  let base = b.pos.length / 3;
  for (let k = 0; k <= segs; k++) {
    const ta = k / segs;
    const phi = ta * Math.PI * 2;
    const cs = Math.cos(phi);
    const sn = Math.sin(phi);
    for (const end of [-1, 1]) {
      for (let a = 0; a < 3; a++) {
        const radial = B[a]! * cs + C[a]! * sn;
        b.pos.push(c[a]! + A[a]! * (h / 2) * end + radial * r);
        b.nrm.push(radial);
      }
      b.uv.push((phi * r) / scale, (end * h) / 2 / scale);
      b.uv1.push((side.x + 0.5 + ta * (side.w - 1)) / size, (side.y + 0.5 + ((end + 1) / 2) * (side.h - 1)) / size);
    }
  }
  for (let k = 0; k < segs; k++) {
    const i = base + k * 2;
    b.idx.push(i, i + 2, i + 3, i, i + 3, i + 1);
  }
  for (const sign of [1, -1]) {
    const cap = charts[chartOf[pi * 8 + (sign > 0 ? 1 : 2)]!]!;
    base = b.pos.length / 3;
    for (let a = 0; a < 3; a++) {
      b.pos.push(cap.c[a]!);
      b.nrm.push(cap.n[a]!);
    }
    b.uv.push(0, 0);
    chartUV(cap, 0, 0, size, b.uv1, b.uv1.length);
    for (let k = 0; k <= segs; k++) {
      const phi = (k / segs) * Math.PI * 2;
      const cs = Math.cos(phi);
      const sn = Math.sin(phi);
      for (let a = 0; a < 3; a++) {
        b.pos.push(cap.c[a]! + (B[a]! * cs + C[a]! * sn) * r);
        b.nrm.push(cap.n[a]!);
      }
      b.uv.push((cs * r) / scale, (sn * r) / scale);
      chartUV(cap, cs, sn, size, b.uv1, b.uv1.length);
    }
    for (let k = 0; k < segs; k++) {
      if (sign > 0) b.idx.push(base, base + 1 + k, base + 2 + k);
      else b.idx.push(base, base + 2 + k, base + 1 + k);
    }
  }
}

/** Small unlit glowing box (lamp bulbs, indicator lights). Bright values feed bloom. */
function addEmissiveBox(b: Builder, prim: PrimDef, colour: THREE.Color): void {
  const half = [(prim.s?.[0] ?? 0.1) / 2, (prim.s?.[1] ?? 0.1) / 2, (prim.s?.[2] ?? 0.1) / 2];
  const yaw = ((prim.yaw ?? 0) * Math.PI) / 180;
  const cs = Math.cos(yaw);
  const sn = Math.sin(yaw);
  for (const f of BOX_FACES) {
    const base = b.pos.length / 3;
    for (const [a, c] of CORNERS) {
      const l = [0, 0, 0];
      for (let k = 0; k < 3; k++) l[k] = f.n[k]! * half[f.in]! + f.u[k]! * a * half[f.iu]! + f.v[k]! * c * half[f.iv]!;
      b.pos.push((prim.p[0] ?? 0) + l[0]! * cs + l[2]! * sn, (prim.p[1] ?? 0) + l[1]!, (prim.p[2] ?? 0) - l[0]! * sn + l[2]! * cs);
      b.nrm.push(f.n[0] * cs + f.n[2] * sn, f.n[1], -f.n[0] * sn + f.n[2] * cs);
      b.col.push(colour.r, colour.g, colour.b);
    }
    b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}
