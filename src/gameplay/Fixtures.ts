import * as THREE from 'three';
import type { Disposable, StringKey } from '../engine/core';
import type { Interactable } from './Interaction';

const OUTLINE = 0xdff6ff;
const DEG = Math.PI / 180;

export interface FixtureOptions {
  id: string;
  at: number[];
  radius?: number;
  prompt: () => StringKey;
  onTap: () => void;
  enabled?: () => boolean;
}

/**
 * Something fixed in the world that can be used: a note to read, a keypad,
 * the fuse box. It may have a small mesh of its own (a sheet of paper) or
 * just mark a spot on existing geometry.
 */
export class Fixture implements Interactable, Disposable {
  readonly id: string;
  readonly position = new THREE.Vector3();
  readonly radius: number;
  readonly group = new THREE.Group();
  highlight?: THREE.Object3D;
  private readonly owned: Array<{ dispose(): void }> = [];
  private readonly opts: FixtureOptions;

  constructor(
    private readonly scene: THREE.Scene,
    opts: FixtureOptions,
  ) {
    this.opts = opts;
    this.id = opts.id;
    this.radius = opts.radius ?? 0.3;
    this.position.set(opts.at[0] ?? 0, opts.at[1] ?? 0, opts.at[2] ?? 0);
    this.group.position.copy(this.position);
    scene.add(this.group);
  }

  prompt(): StringKey {
    return this.opts.prompt();
  }

  enabled(): boolean {
    return this.opts.enabled ? this.opts.enabled() : true;
  }

  onTap(): void {
    this.opts.onTap();
  }

  /** A sheet of paper: lying on a surface, or pinned flat to a wall facing +x. */
  addPaper(size: number[], yawDeg: number, material: THREE.Material, onWall = false): this {
    const geo = new THREE.BoxGeometry(size[0] ?? 0.2, 0.002, size[1] ?? 0.3);
    const mesh = new THREE.Mesh(geo, material);
    if (onWall) mesh.rotation.z = Math.PI / 2;
    else mesh.rotation.y = yawDeg * DEG;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.outline(geo, mesh);
    this.owned.push(geo);
    return this;
  }

  /** Put a ready-made object (a sheet of paper, a plaque) in this fixture, outlined by a box of `size`. */
  addObject(obj: THREE.Object3D, size: number[], yawDeg = 0): this {
    this.group.add(obj);
    const geo = new THREE.BoxGeometry(size[0] ?? 0.2, size[1] ?? 0.01, size[2] ?? 0.2);
    const holder = new THREE.Group();
    holder.rotation.y = (yawDeg * Math.PI) / 180;
    this.group.add(holder);
    this.outline(geo, holder);
    this.owned.push(geo);
    return this;
  }

  /** An invisible box outline, for fixtures that are part of the baked scenery. */
  addMarker(size: number[]): this {
    const geo = new THREE.BoxGeometry(size[0] ?? 0.3, size[1] ?? 0.3, size[2] ?? 0.1);
    const holder = new THREE.Group();
    this.group.add(holder);
    this.outline(geo, holder);
    this.owned.push(geo);
    return this;
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const o of this.owned) o.dispose();
  }

  private outline(geo: THREE.BufferGeometry, like: THREE.Object3D): void {
    const edges = new THREE.EdgesGeometry(geo, 30);
    const mat = new THREE.LineBasicMaterial({ color: OUTLINE, fog: false, transparent: true, opacity: 0.85 });
    const lines = new THREE.LineSegments(edges, mat);
    lines.rotation.copy(like.rotation);
    lines.visible = false;
    this.group.add(lines);
    this.highlight = lines;
    this.owned.push(edges, mat);
  }
}
