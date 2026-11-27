import RAPIER from '@dimforge/rapier3d-compat';
import { TUNING, type Disposable } from './core';

export type Vec3 = { x: number; y: number; z: number };

let ready: Promise<void> | null = null;

/** Thin wrapper over a Rapier world. One per loaded chapter; freed on dispose. */
export class Physics implements Disposable {
  readonly world: RAPIER.World;
  /** Rays skip this collider unless told otherwise: the player's own body, which the camera sits inside. */
  ignore: RAPIER.Collider | undefined;
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -TUNING.sim.gravity, z: 0 });
    this.world.timestep = 1 / TUNING.sim.hz;
  }

  /** The WASM module is initialised once and reused across chapters. */
  static async create(): Promise<Physics> {
    ready ??= RAPIER.init();
    await ready;
    return new Physics();
  }

  addStaticBox(center: Vec3, size: Vec3, yawDeg = 0): RAPIER.Collider {
    const half = (yawDeg * Math.PI) / 360;
    const desc = RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
      .setTranslation(center.x, center.y, center.z)
      .setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) });
    return this.world.createCollider(desc);
  }

  step(): void {
    this.world.step();
  }

  /** Distance to the first hit along `dir` (unit length), or null. */
  castRay(origin: Vec3, dir: Vec3, maxDist: number, exclude?: RAPIER.Collider): number | null {
    this.ray.origin = origin;
    this.ray.dir = dir;
    const hit = this.world.castRay(this.ray, maxDist, true, undefined, undefined, exclude ?? this.ignore);
    return hit ? hit.timeOfImpact : null;
  }

  dispose(): void {
    this.world.free();
  }
}

export { RAPIER };
