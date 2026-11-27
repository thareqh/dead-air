import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Disposable } from '../engine/core';

export interface ModelDef {
  id: string;
  /** position of the model's own origin */
  p: number[];
  yaw?: number;
  rx?: number;
  scale?: number;
  /** brightness of the model's light-emitting parts; 0 = switched off */
  emissive?: number;
  /** casts a shadow from the flashlight */
  shadow?: boolean;
}

interface ProbeFile {
  min: number[];
  spacing: number;
  dims: number[];
  data: number[];
}

/**
 * Baked lattice of "ambient cubes": irradiance arriving from +x -x +y -y +z -z
 * at each point. Objects without a lightmap sample it so they sit in the same
 * light as the room around them.
 */
export class ProbeGrid {
  constructor(private readonly f: ProbeFile) {}

  static async load(url: string): Promise<ProbeGrid | null> {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      return new ProbeGrid((await res.json()) as ProbeFile);
    } catch {
      return null;
    }
  }

  /** Trilinear sample into six colours. */
  sample(x: number, y: number, z: number, out: THREE.Vector3[]): void {
    const { min, spacing, dims, data } = this.f;
    const nx = dims[0] ?? 1;
    const ny = dims[1] ?? 1;
    const nz = dims[2] ?? 1;
    const g = [(x - (min[0] ?? 0)) / spacing, (y - (min[1] ?? 0)) / spacing, (z - (min[2] ?? 0)) / spacing];
    const n = [nx, ny, nz];
    const i0 = [0, 0, 0];
    const fr = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const c = Math.min(n[k]! - 1, Math.max(0, g[k]!));
      i0[k] = Math.min(n[k]! - 2 < 0 ? 0 : n[k]! - 2, Math.floor(c));
      fr[k] = c - i0[k]!;
    }
    for (const v of out) v.set(0, 0, 0);
    for (let c = 0; c < 8; c++) {
      const dx = c & 1;
      const dy = (c >> 1) & 1;
      const dz = (c >> 2) & 1;
      const ix = Math.min(nx - 1, i0[0]! + dx);
      const iy = Math.min(ny - 1, i0[1]! + dy);
      const iz = Math.min(nz - 1, i0[2]! + dz);
      const w = (dx ? fr[0]! : 1 - fr[0]!) * (dy ? fr[1]! : 1 - fr[1]!) * (dz ? fr[2]! : 1 - fr[2]!);
      if (w === 0) continue;
      const base = (ix + iy * nx + iz * nx * ny) * 18;
      for (let d = 0; d < 6; d++) {
        out[d]!.x += (data[base + d * 3] ?? 0) * w;
        out[d]!.y += (data[base + d * 3 + 1] ?? 0) * w;
        out[d]!.z += (data[base + d * 3 + 2] ?? 0) * w;
      }
    }
  }
}

const AMBIENT_GLSL = /* glsl */ `
{
  vec3 wn = normalize(inverseTransformDirection(geometryNormal, viewMatrix));
  vec3 sq = wn * wn;
  irradiance += sq.x * (wn.x >= 0.0 ? uAmbCube[0] : uAmbCube[1])
              + sq.y * (wn.y >= 0.0 ? uAmbCube[2] : uAmbCube[3])
              + sq.z * (wn.z >= 0.0 ? uAmbCube[4] : uAmbCube[5]);
}`;

/** Make a standard material receive baked ambient light from six directional colours. */
export function useAmbientCube(mat: THREE.MeshStandardMaterial, cube: THREE.Vector3[]): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAmbCube = { value: cube };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uAmbCube[6];')
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${AMBIENT_GLSL}`);
  };
  mat.customProgramCacheKey = () => 'ambient-cube';
  mat.needsUpdate = true;
}

/**
 * Static glTF props. Each model's meshes are merged per material (one draw
 * call per material instead of one per part) and lit by the probe grid plus
 * whatever real-time lights reach them.
 */
export class Props implements Disposable {
  readonly group = new THREE.Group();
  private readonly owned: Array<{ dispose(): void }> = [];
  triangles = 0;

  private constructor(private readonly scene: THREE.Scene) {
    this.group.name = 'props';
  }

  static async load(defs: ModelDef[], scene: THREE.Scene, probes: ProbeGrid | null, maxAnisotropy: number): Promise<Props> {
    const props = new Props(scene);
    const loader = new GLTFLoader();
    const base = `${import.meta.env.BASE_URL}assets/models/`;
    const ids = [...new Set(defs.map((d) => d.id))];
    const files = new Map<string, GLTF>();
    await Promise.all(ids.map(async (id) => files.set(id, await loader.loadAsync(`${base}${id}/${id}.gltf`))));

    // Textures and source geometry are shared between instances of a model.
    for (const gltf of files.values()) {
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        props.owned.push(mesh.geometry);
        const mat = mesh.material as THREE.MeshStandardMaterial;
        for (const t of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap, mat.emissiveMap]) {
          if (t && !props.owned.includes(t)) {
            t.anisotropy = Math.min(8, maxAnisotropy);
            props.owned.push(t);
          }
        }
      });
    }

    const centre = new THREE.Vector3();
    for (const def of defs) {
      const gltf = files.get(def.id)!;
      const holder = new THREE.Group();
      holder.name = `prop:${def.id}`;
      holder.position.set(def.p[0] ?? 0, def.p[1] ?? 0, def.p[2] ?? 0);
      holder.rotation.set(((def.rx ?? 0) * Math.PI) / 180, ((def.yaw ?? 0) * Math.PI) / 180, 0, 'YXZ');
      holder.scale.setScalar(def.scale ?? 1);

      // Group the model's parts by material, baking each part's own transform into its vertices.
      const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', mesh.geometry.getAttribute('position').clone());
        g.setAttribute('normal', mesh.geometry.getAttribute('normal').clone());
        const uv = mesh.geometry.getAttribute('uv');
        g.setAttribute('uv', uv ? uv.clone() : new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
        g.setIndex(mesh.geometry.index ? mesh.geometry.index.clone() : null);
        g.applyMatrix4(mesh.matrixWorld);
        const list = byMat.get(mesh.material as THREE.Material) ?? [];
        list.push(g.index ? g : g);
        byMat.set(mesh.material as THREE.Material, list);
      });

      const cube = Array.from({ length: 6 }, () => new THREE.Vector3());
      for (const [srcMat, parts] of byMat) {
        const allIndexed = parts.every((g) => g.index);
        const merged = mergeGeometries(allIndexed ? parts : parts.map((g) => (g.index ? g.toNonIndexed() : g)), false);
        for (const g of parts) g.dispose();
        if (!merged) continue;
        merged.computeBoundingBox();
        merged.computeBoundingSphere();
        const mat = (srcMat as THREE.MeshStandardMaterial).clone();
        const emits = !!mat.emissiveMap || mat.emissive.getHex() !== 0;
        if (emits) {
          mat.emissiveIntensity = def.emissive ?? 0;
          if (mat.emissive.getHex() === 0) mat.emissive.set(0xffffff);
        }
        useAmbientCube(mat, cube);
        const mesh = new THREE.Mesh(merged, mat);
        mesh.castShadow = !!def.shadow && !mat.transparent;
        mesh.receiveShadow = true;
        holder.add(mesh);
        props.owned.push(merged, mat);
        props.triangles += (merged.index ? merged.index.count : merged.getAttribute('position').count) / 3;
      }

      holder.updateMatrixWorld(true);
      // Sample the probes a little above the centre: under-floor and in-wall probes are unreliable.
      new THREE.Box3().setFromObject(holder).getCenter(centre);
      probes?.sample(centre.x, centre.y, centre.z, cube);
      holder.traverse((o) => (o.matrixAutoUpdate = false));
      props.group.add(holder);
    }

    scene.add(props.group);
    return props;
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
  }
}
