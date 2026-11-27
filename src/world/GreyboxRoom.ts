import * as THREE from 'three';
import type { Disposable } from '../engine/core';
import type { Physics } from '../engine/Physics';
import type { QualityPreset } from '../engine/Quality';
import type { Spawn } from '../gameplay/PlayerController';

export interface GreyboxLevel {
  id: string;
  spawn: Spawn;
  ambient: { sky: string; ground: string; intensity: number };
  floorGrid: { size: number[]; cell: number };
  lights: Array<{
    type: string;
    p: number[];
    color: string;
    intensity: number;
    distance: number;
    target?: number[];
    angleDeg?: number;
    shadow?: boolean;
  }>;
  boxes: Array<{ n: string; p: number[]; s: number[]; c: string }>;
}

const v3 = (a: number[]): THREE.Vector3 => new THREE.Vector3(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0);

/**
 * Grey-box test room built from JSON. All boxes are one instanced mesh
 * (one draw call) with matching static colliders. Development only: the
 * shipped chapters use the modular kit instead.
 */
export class GreyboxRoom implements Disposable {
  readonly group = new THREE.Group();
  readonly spawn: Spawn;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly shadowLights: THREE.SpotLight[] = [];

  constructor(
    level: GreyboxLevel,
    private readonly scene: THREE.Scene,
    physics: Physics,
  ) {
    this.spawn = level.spawn;
    this.group.name = `level:${level.id}`;

    // Boxes: one instanced mesh, per-instance colour.
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
    const mesh = new THREE.InstancedMesh(geo, mat, level.boxes.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const colour = new THREE.Color();
    level.boxes.forEach((b, i) => {
      const p = v3(b.p);
      const s = v3(b.s);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, colour.set(b.c));
      physics.addStaticBox(p, s);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    this.group.add(mesh);
    this.disposables.push(geo, mat, mesh);

    // 1 m floor grid for judging scale and speed.
    const gridTex = makeGridTexture();
    gridTex.repeat.set((level.floorGrid.size[0] ?? 1) / level.floorGrid.cell, (level.floorGrid.size[1] ?? 1) / level.floorGrid.cell);
    const gridGeo = new THREE.PlaneGeometry(level.floorGrid.size[0], level.floorGrid.size[1]);
    const gridMat = new THREE.MeshBasicMaterial({ map: gridTex, transparent: true, opacity: 0.35, depthWrite: false });
    const grid = new THREE.Mesh(gridGeo, gridMat);
    grid.rotation.x = -Math.PI / 2;
    grid.position.y = 0.002;
    this.group.add(grid);
    this.disposables.push(gridTex, gridGeo, gridMat);

    // Lights
    const hemi = new THREE.HemisphereLight(level.ambient.sky, level.ambient.ground, level.ambient.intensity);
    this.group.add(hemi);
    for (const l of level.lights) {
      if (l.type === 'spot') {
        const spot = new THREE.SpotLight(l.color, l.intensity, l.distance, ((l.angleDeg ?? 30) * Math.PI) / 180, 0.4, 2);
        spot.position.copy(v3(l.p));
        spot.target.position.copy(v3(l.target ?? [0, 0, 0]));
        spot.shadow.bias = -0.0005;
        spot.shadow.camera.near = 0.2;
        spot.shadow.camera.far = l.distance;
        this.group.add(spot, spot.target);
        if (l.shadow) this.shadowLights.push(spot);
        this.disposables.push(spot);
      } else {
        const point = new THREE.PointLight(l.color, l.intensity, l.distance, 2);
        point.position.copy(v3(l.p));
        this.group.add(point);
        this.disposables.push(point);
      }
    }

    scene.add(this.group);
  }

  /** Shadow budget follows the quality preset. */
  applyQuality(preset: QualityPreset): void {
    for (const light of this.shadowLights) {
      const on = preset.shadows !== 'none';
      light.castShadow = on;
      if (on && light.shadow.mapSize.x !== preset.shadowMapSize) {
        light.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
        light.shadow.map?.dispose();
        light.shadow.map = null;
      }
    }
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    // Colliders are freed with the chapter's physics world.
  }
}

function makeGridTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
