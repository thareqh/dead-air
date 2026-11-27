import * as THREE from 'three';
import type { Disposable } from '../engine/core';

/** A sign, a framed plan or writing on a wall (src/data/levels/*.json → entities.dressing). */
export interface DressingDef {
  /** texture name in public/assets/textures/paper/ (.jpg, or .png for decals) */
  tex: string;
  at: number[];
  /** the plane faces +z, turned by this about the vertical */
  yawDeg: number;
  /** width and height, metres */
  size: number[];
  /** see-through writing straight on the paint, rather than a plate or a frame */
  decal?: boolean;
}

/**
 * Hangs the level's dressing: door plates, the evacuation plan, marker on the walls. These are
 * not in the baked lighting; they take the room's dim ambient and the torch, like the furniture
 * that moves. `material` returns a fresh material lit that way (BakedRoom.dynamicMaterial).
 */
export class Dressing implements Disposable {
  readonly group = new THREE.Group();
  private readonly owned: Array<{ dispose(): void }> = [];

  constructor(private readonly scene: THREE.Scene) {
    this.group.name = 'dressing';
    scene.add(this.group);
  }

  async build(defs: DressingDef[], material: () => THREE.MeshStandardMaterial): Promise<void> {
    const loader = new THREE.TextureLoader();
    const base = `${import.meta.env.BASE_URL}assets/textures/paper/`;
    const edge = new THREE.MeshStandardMaterial({ color: '#1e1e1c', roughness: 0.6 });
    this.owned.push(edge);
    await Promise.all(
      defs.map(async (d) => {
        const tex = await loader.loadAsync(`${base}${d.tex}.${d.decal ? 'png' : 'jpg'}`).catch(() => null);
        if (!tex) return;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        const mat = material();
        mat.map = tex;
        // printed paper and laminate are pale: held a little down so the torch does not burn them out
        mat.color.set(d.decal ? '#ffffff' : '#a8a49c');
        mat.metalness = 0;
        const [w, h] = [d.size[0] ?? 0.3, d.size[1] ?? 0.1];
        let mesh: THREE.Mesh;
        if (d.decal) {
          // ink on paint: no thickness, drawn just over the wall
          mat.transparent = true;
          mat.depthWrite = false;
          mat.polygonOffset = true;
          mat.polygonOffsetFactor = -2;
          mat.roughness = 0.75;
          const geo = new THREE.PlaneGeometry(w, h);
          this.owned.push(geo);
          mesh = new THREE.Mesh(geo, mat);
        } else {
          // a plate or a frame: a thin slab with the picture on its face
          mat.roughness = d.tex === 'floorplan' ? 0.5 : 0.65; // the plan is under glass
          const depth = d.tex === 'floorplan' ? 0.018 : 0.005;
          const geo = new THREE.BoxGeometry(w, h, depth);
          geo.translate(0, 0, depth / 2);
          this.owned.push(geo);
          mesh = new THREE.Mesh(geo, [edge, edge, edge, edge, mat, edge]);
          mesh.castShadow = true;
        }
        mesh.receiveShadow = true;
        mesh.position.set(d.at[0] ?? 0, d.at[1] ?? 0, d.at[2] ?? 0);
        mesh.rotation.y = (d.yawDeg * Math.PI) / 180;
        this.owned.push(tex, mat);
        this.group.add(mesh);
      }),
    );
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const o of this.owned) o.dispose();
  }
}
