import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Disposable } from '../engine/core';

// ------------------------------------------------------------------ objects

/**
 * A sheet of paper: subdivided, curled at the edges, with a soft fold across
 * the middle, so the flashlight rakes across it like real paper. Built facing
 * +Z (text readable from +Z); the back is plain paper.
 */
export function makePaper(map: THREE.Texture, w: number, h: number, seed = 1, curl = 1): THREE.Group {
  const geo = new THREE.PlaneGeometry(w, h, 12, 16);
  const pos = geo.getAttribute('position');
  let s = seed * 9301 + 49297;
  const rand = (): number => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const cornerLift = [rand(), rand(), rand(), rand()];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / (w / 2); // -1..1
    const y = pos.getY(i) / (h / 2);
    let z = curl * (0.006 * x * x + 0.004 * y * y) * Math.max(w, h) * 4; // edges lift off the surface
    z += -0.0025 * Math.max(0, 1 - Math.abs(y) * 9) * curl; // the fold dips
    // dog-eared corners
    const c = (x > 0 ? 1 : 0) + (y > 0 ? 2 : 0);
    const cornerness = Math.max(0, Math.abs(x) + Math.abs(y) - 1.45);
    z += cornerness * cornerness * 0.03 * (cornerLift[c] ?? 0) * curl;
    z += (rand() - 0.5) * 0.0006; // crumple
    pos.setZ(i, z);
  }
  geo.computeVertexNormals();
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const front = new THREE.MeshStandardMaterial({ map, roughness: 0.93, metalness: 0, side: THREE.FrontSide });
  const back = new THREE.MeshStandardMaterial({ color: '#c9bc9c', roughness: 0.95, metalness: 0, side: THREE.BackSide });
  const g = new THREE.Group();
  const a = new THREE.Mesh(geo, front);
  const b = new THREE.Mesh(geo, back);
  a.receiveShadow = b.receiveShadow = true;
  a.castShadow = true;
  g.add(a, b);
  g.userData.size = [w, h];
  return g;
}

/** A quarter-inch tape box: printed form on the lid, scuffed cardboard sides. */
export function makeTapeBox(label: THREE.Texture, card: THREE.Material, _reelMat?: THREE.Material): THREE.Group {
  label.colorSpace = THREE.SRGBColorSpace;
  label.anisotropy = 8;
  const lid = new THREE.MeshStandardMaterial({ map: label, roughness: 0.85 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.024, 0.19), [card, card, lid, card, card, card]);
  box.castShadow = true;
  box.receiveShadow = true;
  const g = new THREE.Group();
  g.add(box);
  return g;
}

/** A cartridge fuse: ceramic body with a printed band, brass end caps and blade tags. Lies along X. */
export function makeFuse(label: THREE.Texture, metal: THREE.Material): THREE.Group {
  label.colorSpace = THREE.SRGBColorSpace;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.05, 24, 1, true), new THREE.MeshStandardMaterial({ map: label, roughness: 0.6 }));
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    parts.push(new THREE.CylinderGeometry(0.0128, 0.0128, 0.011, 20).translate(0, side * 0.03, 0));
    parts.push(new THREE.CylinderGeometry(0.0133, 0.0133, 0.002, 20).translate(0, side * 0.0255, 0)); // ridge
    parts.push(new THREE.BoxGeometry(0.004, 0.012, 0.016).translate(0, side * 0.041, 0)); // blade tag
  }
  const caps = new THREE.Mesh(mergeGeometries(parts, false) ?? new THREE.BufferGeometry(), metal);
  for (const p of parts) p.dispose();
  const g = new THREE.Group();
  const holder = new THREE.Group();
  holder.add(body, caps);
  holder.rotation.z = Math.PI / 2;
  g.add(holder);
  g.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  return g;
}

// ------------------------------------------------------------------ inspection

export type InspectMode = 'read' | 'show';

interface Active {
  obj: THREE.Object3D;
  mode: InspectMode;
  from: THREE.Matrix4;
  t: number;
  closing: boolean;
  closeT: number;
  auto: number;
  onClosed: () => void;
  dist: number;
  tiltX: number;
  tiltY: number;
  spin: number;
}

/**
 * Brings an object up in front of the eyes: a note to read, an item just
 * picked up. It animates from where the object lay to a spot in front of the
 * camera and back again (notes) or down out of view (items, into the pocket).
 * A small warm light comes with it so it can be read without the torch.
 */
export class Inspector implements Disposable {
  private active: Active | null = null;
  private readonly light = new THREE.PointLight('#ffd9a8', 0, 1.1, 2);
  private readonly fwd = new THREE.Vector3();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly fromPos = new THREE.Vector3();
  private readonly fromQuat = new THREE.Quaternion();
  private readonly fromScale = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly targetQuat = new THREE.Quaternion();
  private readonly tilt = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
  ) {
    scene.add(this.light);
  }

  get open(): boolean {
    return this.active !== null;
  }

  get mode(): InspectMode | null {
    return this.active?.mode ?? null;
  }

  /** The distance to focus the lens at while something is held up. */
  get focusDistance(): number {
    return this.active?.dist ?? 0;
  }

  /**
   * `obj` must already be in world space where it lies (it is added to the scene here).
   * `auto` > 0 closes by itself after that many seconds (items).
   */
  inspect(obj: THREE.Object3D, mode: InspectMode, onClosed: () => void = () => undefined, auto = 0): void {
    this.finish();
    obj.updateMatrixWorld(true);
    const size = (obj.userData.size as number[] | undefined) ?? [0.15, 0.15];
    this.active = {
      obj,
      mode,
      from: obj.matrixWorld.clone(),
      t: 0,
      closing: false,
      closeT: 0,
      auto,
      onClosed,
      // a page is held so it fills most of the view; small items closer
      dist: mode === 'read' ? Math.max(0.2, Math.max(size[0]! * 1.15, size[1]! * 0.95)) : 0.19,
      tiltX: 0,
      tiltY: 0,
      spin: 0,
    };
    obj.traverse((o) => (o.frustumCulled = false));
    this.scene.add(obj);
  }

  close(): void {
    if (this.active && !this.active.closing) this.active.closing = true;
  }

  /** `lookX/Y` (radians from the look input) turn the held object a little. */
  update(dt: number, lookX: number, lookY: number): void {
    const a = this.active;
    this.light.intensity = 0;
    if (!a) return;
    if (a.closing) a.closeT += dt;
    else {
      a.t += dt;
      if (a.auto > 0 && a.t >= a.auto) a.closing = true;
    }
    a.tiltY = THREE.MathUtils.clamp(a.tiltY + lookX * 1.5, -0.5, 0.5);
    a.tiltX = THREE.MathUtils.clamp(a.tiltX + lookY * 1.5, -0.4, 0.4);
    if (a.mode === 'show') a.spin += dt * 1.6;

    // the pose in front of the eyes
    this.camera.getWorldDirection(this.fwd);
    this.target.copy(this.camera.position).addScaledVector(this.fwd, a.dist);
    this.target.y -= a.mode === 'read' ? 0.01 : 0.03;
    this.targetQuat.copy(this.camera.quaternion);
    if (a.mode === 'show') {
      // items: turned slowly in the hand, label toward the eyes for most of the turn
      this.tilt.setFromEuler(this.euler.set(0.75 + a.tiltX, a.spin + a.tiltY, 0.15, 'XYZ'));
    } else this.tilt.setFromEuler(this.euler.set(-0.08 + a.tiltX, a.tiltY, 0.02, 'XYZ'));
    this.targetQuat.multiply(this.tilt);

    a.from.decompose(this.fromPos, this.fromQuat, this.fromScale);
    const ease = (k: number): number => k * k * (3 - 2 * k);
    let k = ease(Math.min(1, a.t / 0.45));
    if (a.closing) {
      const c = ease(Math.min(1, a.closeT / 0.35));
      if (a.mode === 'show') {
        // into the pocket: down and out of view
        this.target.addScaledVector(this.camera.up, -0.25 * c);
        this.target.addScaledVector(this.fwd, -0.1 * c);
      } else k = 1 - c;
      if (a.closeT >= 0.35) {
        this.finish();
        return;
      }
    }
    this.tmpPos.lerpVectors(this.fromPos, this.target, k);
    this.tmpQuat.slerpQuaternions(this.fromQuat, this.targetQuat, k);
    this.tmpScale.copy(this.fromScale);
    a.obj.position.copy(this.tmpPos);
    a.obj.quaternion.copy(this.tmpQuat);
    a.obj.scale.copy(this.tmpScale);
    a.obj.updateMatrixWorld(true);
    // reading light, a little above and behind the page
    this.light.position.copy(this.camera.position).addScaledVector(this.camera.up, 0.12);
    this.light.intensity = (a.mode === 'read' ? 0.3 : 0.45) * k;
  }

  dispose(): void {
    this.finish();
    this.scene.remove(this.light);
    this.light.dispose();
  }

  private finish(): void {
    const a = this.active;
    if (!a) return;
    this.active = null;
    this.scene.remove(a.obj);
    a.onClosed();
  }
}

/** A brass key on a ring with a card tag (the tag's label is the texture). Lies flat, along X. */
export function makeKey(tag: THREE.Texture | null, metal: THREE.Material, paper: THREE.Material): THREE.Group {
  const parts: THREE.BufferGeometry[] = [];
  // bow (a flat ring), shank and bit
  parts.push(new THREE.TorusGeometry(0.011, 0.0035, 8, 20).rotateX(Math.PI / 2).translate(-0.028, 0, 0));
  parts.push(new THREE.BoxGeometry(0.046, 0.003, 0.006).translate(0.006, 0, 0));
  parts.push(new THREE.BoxGeometry(0.008, 0.003, 0.012).translate(0.022, 0, 0.007));
  parts.push(new THREE.BoxGeometry(0.005, 0.003, 0.008).translate(0.012, 0, 0.005));
  // the split ring the tag hangs on
  parts.push(new THREE.TorusGeometry(0.008, 0.0012, 6, 16).rotateX(Math.PI / 2).translate(-0.046, 0, 0));
  const key = new THREE.Mesh(mergeGeometries(parts, false) ?? new THREE.BufferGeometry(), metal);
  for (const p of parts) p.dispose();
  const g = new THREE.Group();
  g.add(key);
  if (tag) {
    tag.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.MeshStandardMaterial({ map: tag, roughness: 0.9 });
    const card = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.0012, 0.028), [paper, paper, face, paper, paper, paper]);
    card.position.set(-0.078, -0.001, 0.004);
    card.rotation.y = 0.25;
    g.add(card);
  }
  g.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  return g;
}
