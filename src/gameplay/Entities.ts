import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AudioManager } from '../audio/AudioManager';
import { damp, TUNING, type Disposable, type StringKey } from '../engine/core';
import { RAPIER, type Physics } from '../engine/Physics';
import type { DoorDef, HidingSpotDef, PickupDef } from '../world/BakedRoom';
import type { Interactable } from './Interaction';
import type { NoiseSystem } from './NoiseSystem';
import type { PlayerController } from './PlayerController';

const D = TUNING.door;
const DEG = Math.PI / 180;
const OUTLINE = 0xdff6ff; // pale cyan-white: readable for all common colour-vision types

function outlineOf(geo: THREE.BufferGeometry): THREE.LineSegments {
  const lines = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), new THREE.LineBasicMaterial({ color: OUTLINE, fog: false, transparent: true, opacity: 0.85 }));
  lines.visible = false;
  return lines;
}

export type DoorMode = 'normal' | 'slow' | 'slam';

/**
 * A hinged door. Tap to open or close (audible), hold to ease it open
 * (nearly silent), sprint into it to slam it open (very loud).
 */
export class Door implements Disposable, Interactable {
  readonly id: string;
  readonly position = new THREE.Vector3();
  /** middle of the leaf, for things that need to know how close they are to the door */
  readonly centre = new THREE.Vector3();
  readonly radius = 0.45;
  readonly highlight: THREE.Object3D;
  /** 0 closed .. 1 open */
  openness = 0;
  locked = false;
  /** called when someone tries a locked door */
  onLocked: (() => void) | null = null;
  /** if set and it returns true, the press was handled (the stairwell door ends the chapter) */
  onUse: (() => boolean) | null = null;
  private target = 0;
  private duration: number = D.openSeconds;
  private readonly pivot = new THREE.Group();
  private readonly body: RAPIER.RigidBody;
  private readonly centreLocal: THREE.Vector3;
  private readonly owned: Array<{ dispose(): void }> = [];
  private readonly tmp = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly handleLocal: THREE.Vector3;

  constructor(
    private readonly def: DoorDef,
    private readonly scene: THREE.Scene,
    private readonly physics: Physics,
    wood: THREE.Material,
    metal: THREE.Material,
    private readonly noise: NoiseSystem,
    private readonly audio: AudioManager,
  ) {
    this.id = def.id;
    this.locked = def.locked ?? false;
    const { width: w, height: h, thickness: t } = def;
    this.pivot.position.set(def.hinge[0] ?? 0, def.hinge[1] ?? 0, def.hinge[2] ?? 0);
    // All the wooden parts become one mesh and all the metal parts another: two draw calls per door.
    const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rotX = 0): void => {
      if (rotX) geo.rotateX(rotX);
      geo.translate(x, y, z);
      const list = parts.get(mat) ?? [];
      list.push(geo);
      parts.set(mat, list);
    };
    const leafGeo = new THREE.BoxGeometry(w, h, t);
    add(leafGeo.clone(), wood, w / 2, h / 2, 0);
    // raised panel mouldings on both faces, a kick plate and handles
    for (const side of [-1, 1]) {
      const z = side * (t / 2 + 0.005);
      for (const [py, ph] of [[0.62, 0.7], [1.5, 0.82]] as const) {
        add(new THREE.BoxGeometry(0.026, ph, 0.012), wood, w / 2 - 0.3, py, z);
        add(new THREE.BoxGeometry(0.026, ph, 0.012), wood, w / 2 + 0.3, py, z);
        add(new THREE.BoxGeometry(0.626, 0.026, 0.012), wood, w / 2, py - ph / 2, z);
        add(new THREE.BoxGeometry(0.626, 0.026, 0.012), wood, w / 2, py + ph / 2, z);
      }
      add(new THREE.BoxGeometry(w - 0.06, 0.2, 0.004), metal, w / 2, 0.13, side * (t / 2 + 0.002));
      add(new THREE.CylinderGeometry(0.018, 0.018, 0.1, 12), metal, w - 0.09, 1.02, side * (t / 2 + 0.05), Math.PI / 2);
    }
    for (const [mat, geos] of parts) {
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      this.pivot.add(m);
      this.owned.push(merged);
    }
    this.owned.push(leafGeo);
    this.highlight = outlineOf(leafGeo);
    this.highlight.position.set(w / 2, h / 2, 0);
    this.pivot.add(this.highlight);
    scene.add(this.pivot);

    this.centreLocal = new THREE.Vector3(w / 2, h / 2, 0);
    this.handleLocal = new THREE.Vector3(w - 0.12, 1.05, 0);
    this.body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    physics.world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, t / 2), this.body);
    this.sync(true);
  }

  get isOpen(): boolean {
    return this.target > 0.5;
  }

  prompt(): StringKey {
    return this.locked ? 'prompt.locked' : this.isOpen ? 'prompt.close' : 'prompt.openHold';
  }

  enabled(): boolean {
    return true;
  }

  onTap(): void {
    this.use('normal');
  }

  onHold(): void {
    this.use('slow');
  }

  private use(mode: DoorMode): void {
    if (this.locked) {
      const p = this.position;
      this.audio.playEffect('switch', p.x, p.y, p.z, 0.9); // the handle rattles
      this.onLocked?.();
      return;
    }
    if (this.onUse?.()) return;
    this.move(this.isOpen ? 0 : 1, mode);
  }

  /** Set without sound or animation (loading a save). */
  setOpen(open: boolean): void {
    this.target = this.openness = open ? 1 : 0;
    this.sync(true);
  }

  move(target: number, mode: DoorMode): void {
    if (this.locked || target === this.target) return;
    this.target = target;
    this.duration = mode === 'slow' ? D.slowSeconds : mode === 'slam' ? D.slamSeconds : D.openSeconds;
    const p = this.position;
    this.noise.emit(mode === 'slow' ? 'doorSlow' : mode === 'slam' ? 'doorSlam' : 'doorNormal', p.x, p.y, p.z);
    this.audio.playEffect(mode === 'slow' ? 'doorSlow' : mode === 'slam' ? 'doorSlam' : 'doorOpen', p.x, p.y, p.z, mode === 'slow' ? 0.35 : mode === 'slam' ? 1.4 : 0.8);
  }

  fixedUpdate(dt: number, player: PlayerController): void {
    // sprinting into a closed door throws it open
    if (!this.isOpen && !this.locked && player.sprinting && player.speed > D.slamMinSpeed) {
      this.tmp.copy(this.centreLocal).applyQuaternion(this.pivot.quaternion).add(this.pivot.position);
      const dx = this.tmp.x - player.position.x;
      const dz = this.tmp.z - player.position.z;
      const dist = Math.abs(this.tmp.y - player.position.y) < 2.5 ? Math.hypot(dx, dz) : 99;
      const facing = (-Math.sin(player.yaw) * dx - Math.cos(player.yaw) * dz) / (dist || 1);
      if (dist < D.slamDistance && facing > 0.6) this.move(1, 'slam');
    }
    if (this.openness !== this.target) {
      const step = dt / this.duration;
      this.openness = Math.abs(this.target - this.openness) <= step ? this.target : this.openness + Math.sign(this.target - this.openness) * step;
      this.sync(false);
    }
  }

  dispose(): void {
    this.scene.remove(this.pivot);
    for (const o of this.owned) o.dispose();
    this.physics.world.removeRigidBody(this.body);
  }

  private sync(immediate: boolean): void {
    // ease in and out so the door does not start or stop like a machine
    const e = this.openness * this.openness * (3 - 2 * this.openness);
    this.pivot.rotation.y = ((this.def.baseYawDeg ?? 0) + e * this.def.openYawDeg) * DEG;
    this.pivot.updateMatrixWorld(true);
    this.tmp.copy(this.centreLocal).applyQuaternion(this.pivot.quaternion).add(this.pivot.position);
    this.quat.copy(this.pivot.quaternion);
    this.centre.copy(this.tmp);
    if (immediate) {
      this.body.setTranslation(this.tmp, true);
      this.body.setRotation(this.quat, true);
    } else {
      this.body.setNextKinematicTranslation(this.tmp);
      this.body.setNextKinematicRotation(this.quat);
    }
    this.position.copy(this.handleLocal).applyQuaternion(this.pivot.quaternion).add(this.pivot.position);
  }
}

/** A thing to pick up: a fuse, a tape, a key. */
export class Pickup implements Disposable, Interactable {
  readonly id: string;
  readonly item: string;
  readonly position = new THREE.Vector3();
  readonly radius: number = TUNING.interact.radius;
  readonly highlight: THREE.Object3D;
  taken = false;
  private readonly group = new THREE.Group();
  private readonly owned: Array<{ dispose(): void }> = [];

  constructor(
    def: PickupDef,
    private readonly scene: THREE.Scene,
    body: THREE.Material,
    metal: THREE.Material,
    private readonly onTake: (p: Pickup) => boolean,
    visual?: THREE.Object3D,
  ) {
    this.id = def.id;
    this.item = def.item;
    this.position.set(def.p[0] ?? 0, def.p[1] ?? 0, def.p[2] ?? 0);
    this.group.position.copy(this.position);
    let outlineGeo: THREE.BufferGeometry;
    if (visual) {
      this.group.add(visual);
      this.group.rotation.y = def.shape === 'tape' ? 0.5 : 0.7;
      outlineGeo = def.shape === 'tape' ? new THREE.BoxGeometry(0.19, 0.024, 0.19) : new THREE.BoxGeometry(0.1, 0.03, 0.03);
      this.owned.push(outlineGeo);
    } else if (def.shape === 'tape') {
      // a small reel in its box
      const box = new THREE.BoxGeometry(0.19, 0.022, 0.19);
      const reel = new THREE.CylinderGeometry(0.075, 0.075, 0.012, 24);
      const m1 = new THREE.Mesh(box, body);
      const m2 = new THREE.Mesh(reel, metal);
      m2.position.y = 0.017;
      this.group.add(m1, m2);
      this.group.rotation.y = 0.5;
      this.owned.push(box, reel);
      outlineGeo = box;
    } else {
      // cartridge fuse: ceramic barrel with two metal caps, lying on its side
      const barrel = new THREE.CylinderGeometry(0.011, 0.011, 0.05, 14);
      const cap = new THREE.CylinderGeometry(0.0125, 0.0125, 0.012, 14);
      const b = new THREE.Mesh(barrel, body);
      const c1 = new THREE.Mesh(cap, metal);
      const c2 = new THREE.Mesh(cap, metal);
      c1.position.y = 0.025;
      c2.position.y = -0.025;
      const holder = new THREE.Group();
      holder.add(b, c1, c2);
      holder.rotation.z = Math.PI / 2;
      holder.rotation.y = 0.7;
      this.group.add(holder);
      this.owned.push(barrel, cap);
      outlineGeo = new THREE.BoxGeometry(0.075, 0.03, 0.03);
      this.owned.push(outlineGeo);
    }
    this.group.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    this.highlight = outlineOf(outlineGeo);
    this.group.add(this.highlight);
    scene.add(this.group);
  }

  prompt(): StringKey {
    return 'prompt.take';
  }

  enabled(): boolean {
    return !this.taken;
  }

  onTap(): void {
    if (this.onTake(this)) this.setTaken(true);
  }

  /** The item as it lies, for the pick-up animation (shares geometry and materials). */
  cloneVisual(): THREE.Object3D {
    this.group.updateMatrixWorld(true);
    const c = new THREE.Group();
    for (const child of this.group.children) if (child !== this.highlight) c.add(child.clone());
    this.group.matrixWorld.decompose(c.position, c.quaternion, c.scale);
    return c;
  }

  setTaken(taken: boolean): void {
    this.taken = taken;
    this.group.visible = !taken;
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const o of this.owned) o.dispose();
  }
}

/** Climbing into a locker: the view moves inside and narrows to the vent slits. */
export class HidingSpot implements Interactable {
  readonly id: string;
  readonly position = new THREE.Vector3();
  readonly radius = 0.5;
  private readonly eye = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private t = 0;
  /** 'out' | 'entering' | 'in' | 'leaving' */
  state: 'out' | 'entering' | 'in' | 'leaving' = 'out';

  constructor(
    private readonly def: HidingSpotDef,
    private readonly player: PlayerController,
    private readonly camera: THREE.Camera,
    private readonly noise: NoiseSystem,
    private readonly audio: AudioManager,
  ) {
    this.id = def.id;
    this.position.set(def.at[0] ?? 0, def.at[1] ?? 0, def.at[2] ?? 0);
    this.eye.set(def.eye[0] ?? 0, def.eye[1] ?? 0, def.eye[2] ?? 0);
  }

  get hidden(): boolean {
    return this.state === 'in';
  }

  /** 0 outside .. 1 fully inside; drives the slit overlay */
  get amount(): number {
    return this.state === 'in' ? 1 : this.state === 'entering' ? this.t : this.state === 'leaving' ? 1 - this.t : 0;
  }

  prompt(): StringKey {
    return this.state === 'out' ? 'prompt.hide' : 'prompt.leave';
  }

  enabled(): boolean {
    return this.state === 'out' || this.state === 'in';
  }

  onTap(): void {
    if (this.state === 'out') {
      this.state = 'entering';
      this.t = 0;
      this.from.copy(this.camera.position);
      this.player.controlLocked = true;
      this.player.useCameraOverride = true;
      this.player.cameraOverride.copy(this.from);
      this.noise.emit('hideEnter', this.position.x, this.position.y, this.position.z);
      this.audio.playEffect('lockerIn', this.position.x, this.position.y, this.position.z, 0.6);
    } else if (this.state === 'in') {
      this.state = 'leaving';
      this.t = 0;
      this.player.lookLimit = null;
      this.from.set(this.def.exit[0] ?? 0, (this.def.exit[1] ?? 0) + TUNING.player.eyeHeight.stand, this.def.exit[2] ?? 0);
      this.noise.emit('hideEnter', this.position.x, this.position.y, this.position.z);
      this.audio.playEffect('lockerIn', this.position.x, this.position.y, this.position.z, 0.5);
    }
  }

  /** Leave instantly without animation (checkpoint reload). */
  forceOut(): void {
    if (this.state === 'out') return;
    this.state = 'out';
    this.player.lookLimit = null;
    this.player.useCameraOverride = false;
    this.player.controlLocked = false;
  }

  update(frameDt: number): void {
    if (this.state === 'entering') {
      this.t = Math.min(1, this.t + frameDt / TUNING.hiding.enterSeconds);
      const e = this.t * this.t * (3 - 2 * this.t);
      this.player.cameraOverride.lerpVectors(this.from, this.eye, e);
      this.player.yaw = damp(this.player.yaw, this.def.yawDeg * DEG, 8, frameDt);
      this.player.pitch = damp(this.player.pitch, 0, 8, frameDt);
      if (this.t >= 1) {
        this.state = 'in';
        this.player.yaw = this.def.yawDeg * DEG;
        this.player.lookLimit = { yaw: this.def.yawDeg * DEG, yawRange: TUNING.hiding.yawLimitDeg * DEG, pitchRange: TUNING.hiding.pitchLimitDeg * DEG };
      }
    } else if (this.state === 'leaving') {
      this.t = Math.min(1, this.t + frameDt / TUNING.hiding.enterSeconds);
      const e = this.t * this.t * (3 - 2 * this.t);
      this.player.cameraOverride.lerpVectors(this.eye, this.from, e);
      if (this.t >= 1) {
        this.state = 'out';
        this.player.teleport({ x: this.def.exit[0] ?? 0, y: this.def.exit[1] ?? 0, z: this.def.exit[2] ?? 0, yawDeg: this.player.yaw / DEG });
        this.player.useCameraOverride = false;
        this.player.controlLocked = false;
      }
    }
  }
}
