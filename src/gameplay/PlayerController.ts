import * as THREE from 'three';
import { clamp, damp, TUNING, type Disposable } from '../engine/core';
import type { EventBus } from '../engine/EventBus';
import type { Input } from '../engine/Input';
import { RAPIER, type Physics } from '../engine/Physics';
import type { Settings } from '../engine/Settings';
import { Stamina } from './Stamina';

const P = TUNING.player;
const C = TUNING.camera;
const DEG = Math.PI / 180;
const UP = { x: 0, y: 1, z: 0 };

export interface Spawn {
  x: number;
  y: number;
  z: number;
  yawDeg: number;
}

/**
 * First-person body: kinematic capsule moved by Rapier's character controller.
 * Simulation runs in fixedUpdate; the camera is placed in frameUpdate using
 * interpolation so motion stays smooth at any display rate.
 */
export class PlayerController implements Disposable {
  /** Feet position. */
  readonly position = new THREE.Vector3();
  readonly stamina = new Stamina();
  yaw = 0;
  pitch = 0;
  grounded = false;
  crouched = false;
  sprinting = false;
  /** Measured horizontal speed in m/s (after collision). */
  speed = 0;

  private readonly prev = new THREE.Vector3();
  private readonly vel = new THREE.Vector3();
  private readonly body: RAPIER.RigidBody;
  private readonly collider: RAPIER.Collider;
  private readonly controller: RAPIER.KinematicCharacterController;
  private readonly move = { x: 0, y: 0 };
  private readonly look = { x: 0, y: 0 };
  private bodyHeight = P.bodyHeight.stand;
  private eye = P.eyeHeight.stand;
  private bobPhase = 0;
  private bobAmp = 0;
  private lean = 0;
  private dip = 0;
  private fov = C.fov.base;
  private stepDistance = 0;
  private idleTime = 0;
  /** 1 normally; the recorder slows you down while it is raised. */
  speedMultiplier = 1;
  /** true while being hunted: the view widens further */
  chased = false;
  /** narrow the view to look closely at something (a wall plaque); null = normal */
  zoomFov: number | null = null;
  /** When true the body does not move (hiding, cinematics). Looking still works. */
  controlLocked = false;
  /** a cinematic has taken the controls (independent of hiding and menus) */
  cinematicLock = false;
  private shakeAmount = 0;
  private shakeLeft = 0;
  private shakeDur = 1;
  /** Restrict looking to a window around a direction (inside a locker). Angles in radians. */
  lookLimit: { yaw: number; yawRange: number; pitchRange: number } | null = null;
  /** When set, the camera sits here instead of on the body (inside a hiding spot). */
  readonly cameraOverride = new THREE.Vector3();
  useCameraOverride = false;

  constructor(
    private readonly physics: Physics,
    private readonly input: Input,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly settings: Settings,
    private readonly bus: EventBus,
    spawn: Spawn,
  ) {
    const world = physics.world;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(this.bodyHeight / 2 - P.capsuleRadius, P.capsuleRadius),
      this.body,
    );
    physics.ignore = this.collider;
    this.controller = world.createCharacterController(P.controllerOffset);
    this.controller.enableAutostep(P.autostep.maxHeight, P.autostep.minWidth, false);
    this.controller.enableSnapToGround(P.snapToGround);
    this.controller.setMaxSlopeClimbAngle(P.maxSlopeDeg * DEG);
    this.teleport(spawn);
  }

  /** Camera shake (impacts, the creature close by). Scaled down by the reduce-shake setting. */
  shake(amount: number, seconds: number): void {
    this.shakeAmount = Math.max(this.shakeAmount * (this.shakeLeft / this.shakeDur), amount);
    this.shakeLeft = this.shakeDur = Math.max(0.05, seconds);
  }

  teleport(spawn: Spawn): void {
    this.position.set(spawn.x, spawn.y, spawn.z);
    this.prev.copy(this.position);
    this.vel.set(0, 0, 0);
    this.yaw = spawn.yawDeg * DEG;
    this.pitch = 0;
    this.syncBody(true);
  }

  fixedUpdate(dt: number): void {
    this.prev.copy(this.position);
    if (this.controlLocked || this.cinematicLock) {
      this.speed = 0;
      this.sprinting = false;
      this.stamina.update(dt, false);
      this.vel.set(0, 0, 0);
      return;
    }

    if (this.input.consumePressed('crouch')) {
      if (!this.crouched) this.setCrouched(true);
      else if (this.canStand()) this.setCrouched(false);
    }

    this.input.getMove(this.move);
    const moving = Math.hypot(this.move.x, this.move.y) > 0.1;
    const wantSprint = this.input.isHeld('sprint') && this.move.y > 0.1 && !this.crouched && moving;
    const wasExhausted = this.stamina.exhausted;
    this.sprinting = this.stamina.update(dt, wantSprint);
    if (this.stamina.exhausted !== wasExhausted) {
      this.bus.emit('player:exhausted', { exhausted: this.stamina.exhausted });
    }

    const target = (this.crouched ? P.speed.crouch : this.sprinting ? P.speed.sprint : P.speed.walk) * this.speedMultiplier;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // yaw 0 faces -Z; forward = (-sin, -cos), right = (cos, -sin)
    const tx = (-sin * this.move.y + cos * this.move.x) * target;
    const tz = (-cos * this.move.y - sin * this.move.x) * target;
    const maxDelta = P.accel * dt;
    const dx = tx - this.vel.x;
    const dz = tz - this.vel.z;
    const dLen = Math.hypot(dx, dz);
    if (dLen <= maxDelta) {
      this.vel.x = tx;
      this.vel.z = tz;
    } else {
      this.vel.x += (dx / dLen) * maxDelta;
      this.vel.z += (dz / dLen) * maxDelta;
    }

    // No downward push while grounded: snap-to-ground keeps contact, and a
    // constant push makes Rapier's controller stall for a step now and then.
    if (this.grounded) this.vel.y = 0;
    else this.vel.y -= TUNING.sim.gravity * dt;
    const fallSpeed = -this.vel.y;

    this.controller.computeColliderMovement(this.collider, {
      x: this.vel.x * dt,
      y: this.vel.y * dt,
      z: this.vel.z * dt,
    });
    const mv = this.controller.computedMovement();
    const wasGrounded = this.grounded;
    this.grounded = this.controller.computedGrounded();
    if (this.grounded) {
      if (!wasGrounded && fallSpeed > 2) {
        this.dip = Math.min(C.landDip, fallSpeed * 0.02);
        this.bus.emit('player:landed', { speed: fallSpeed });
      }
    }

    this.position.x += mv.x;
    this.position.y += mv.y;
    this.position.z += mv.z;
    this.speed = Math.hypot(mv.x, mv.z) / dt;

    // Footfalls are distance based, so they stay in time with the head bob at any speed.
    if (this.grounded && this.speed > 0.3) {
      const gait = this.crouched ? 'crouch' : this.sprinting ? 'sprint' : 'walk';
      this.stepDistance += this.speed * dt;
      if (this.stepDistance >= TUNING.audio.step[gait]) {
        this.stepDistance = 0;
        this.bus.emit('player:step', { gait, x: this.position.x, y: this.position.y, z: this.position.z });
      }
    } else if (this.speed < 0.1) {
      this.stepDistance = TUNING.audio.step.walk * 0.6; // first step comes quickly after standing still
    }
    this.syncBody(false);
  }

  frameUpdate(frameDt: number, alpha: number): void {
    this.input.consumeLook(this.look);
    this.yaw -= this.look.x;
    this.pitch = clamp(this.pitch - this.look.y, -P.pitchLimitDeg * DEG, P.pitchLimitDeg * DEG);
    if (this.lookLimit) {
      const l = this.lookLimit;
      let d = this.yaw - l.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw = l.yaw + clamp(d, -l.yawRange, l.yawRange);
      this.pitch = clamp(this.pitch, -l.pitchRange, l.pitchRange);
    }

    const eyeTarget = this.crouched ? P.eyeHeight.crouch : P.eyeHeight.stand;
    this.eye = damp(this.eye, eyeTarget, C.eyeLerp, frameDt);
    this.dip = damp(this.dip, 0, 8, frameDt);

    // Head bob
    const bobOn = this.settings.data.headBob && this.grounded && this.speed > 0.2;
    const ampTarget = !bobOn ? 0 : this.crouched ? C.bob.crouch : this.sprinting ? C.bob.sprint : C.bob.walk;
    this.bobAmp = damp(this.bobAmp, ampTarget, 8, frameDt);
    this.bobPhase += (this.speed * frameDt * Math.PI) / C.bob.stepLength;
    // Breathing: the camera is never perfectly still, even standing.
    this.idleTime += frameDt;
    const breath = this.settings.data.headBob ? Math.sin(this.idleTime * Math.PI * 2 * C.idle.hz) : 0;
    const bobY = Math.sin(this.bobPhase * 2) * this.bobAmp + breath * C.idle.bobY;
    const bobX = Math.sin(this.bobPhase) * this.bobAmp * 0.5;

    // Interpolated body position
    const x = this.prev.x + (this.position.x - this.prev.x) * alpha;
    const y = this.prev.y + (this.position.y - this.prev.y) * alpha;
    const z = this.prev.z + (this.position.z - this.prev.z) * alpha;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);

    // Peek: lean sideways, but never push the camera through a wall.
    const leanTarget = (this.input.isHeld('peekRight') ? 1 : 0) - (this.input.isHeld('peekLeft') ? 1 : 0);
    this.lean = damp(this.lean, leanTarget, P.peek.speed, frameDt);
    let side = this.lean * P.peek.offset;
    if (Math.abs(side) > 0.01) {
      const sign = Math.sign(side);
      const hit = this.physics.castRay(
        { x, y: y + this.eye, z },
        { x: cos * sign, y: 0, z: -sin * sign },
        P.peek.offset + 0.2,
        this.collider,
      );
      if (hit !== null) side = sign * Math.min(Math.abs(side), Math.max(0, hit - 0.2));
    }
    side += bobX;

    if (this.useCameraOverride) this.camera.position.set(this.cameraOverride.x, this.cameraOverride.y + bobY, this.cameraOverride.z);
    else this.camera.position.set(x + cos * side, y + this.eye - this.dip + bobY, z - sin * side);
    const idleRoll = Math.sin(this.idleTime * Math.PI * 2 * C.idle.hz * 0.63 + 1.1) * C.idle.rollDeg * DEG * (this.settings.data.headBob ? 1 : 0);
    let sx = 0;
    let sy = 0;
    if (this.shakeLeft > 0) {
      this.shakeLeft = Math.max(0, this.shakeLeft - frameDt);
      const k = this.shakeAmount * (this.shakeLeft / this.shakeDur) * (this.settings.data.reduceShake ? 0.2 : 1) * 0.035;
      sx = (Math.random() - 0.5) * k;
      sy = (Math.random() - 0.5) * k;
    }
    this.camera.rotation.set(this.pitch + sy, this.yaw + sx, -this.lean * P.peek.rollDeg * DEG + idleRoll, 'YXZ');

    const fovTarget = this.zoomFov ?? (this.chased ? C.fov.chase : this.sprinting ? C.fov.sprint : C.fov.base);
    const fov = damp(this.fov, fovTarget, C.fov.speed, frameDt);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.fov = fov;
  }

  dispose(): void {
    const world = this.physics.world;
    world.removeCharacterController(this.controller);
    world.removeRigidBody(this.body); // also removes the attached collider
  }

  private setCrouched(crouched: boolean): void {
    this.crouched = crouched;
    this.bodyHeight = crouched ? P.bodyHeight.crouch : P.bodyHeight.stand;
    this.collider.setHalfHeight(this.bodyHeight / 2 - P.capsuleRadius);
    this.syncBody(true);
  }

  private canStand(): boolean {
    const need = P.bodyHeight.stand - P.bodyHeight.crouch + 0.1;
    const origin = { x: this.position.x, y: this.position.y + P.bodyHeight.crouch - 0.05, z: this.position.z };
    return this.physics.castRay(origin, UP, need, this.collider) === null;
  }

  private syncBody(immediate: boolean): void {
    const centre = { x: this.position.x, y: this.position.y + this.bodyHeight / 2, z: this.position.z };
    if (immediate) this.body.setTranslation(centre, true);
    else this.body.setNextKinematicTranslation(centre);
  }
}
