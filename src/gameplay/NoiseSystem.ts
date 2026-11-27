import { TUNING } from '../engine/core';

const N = TUNING.noise;
export type NoiseKind = keyof typeof N.radius;

export interface NoiseEvent {
  kind: NoiseKind;
  x: number;
  y: number;
  z: number;
  /** metres at which this sound can no longer be heard */
  radius: number;
  /** system time (seconds) when it happened */
  time: number;
}

/**
 * Every sound the player makes becomes a noise event with a radius. The
 * Listener's hearing (M4) and the on-screen noise indicator both read from
 * here. Pure logic: no rendering, no audio.
 */
export class NoiseSystem {
  readonly events: NoiseEvent[] = [];
  time = 0;
  /** multiplier from the surface underfoot (water doubles footsteps) */
  surfaceMultiplier = 1;
  onEmit: ((e: NoiseEvent) => void) | null = null;

  emit(kind: NoiseKind, x: number, y: number, z: number, scale = 1): NoiseEvent {
    const isStep = kind === 'crouchStep' || kind === 'walkStep' || kind === 'sprintStep';
    const radius = N.radius[kind] * scale * (isStep ? this.surfaceMultiplier : 1);
    const e: NoiseEvent = { kind, x, y, z, radius, time: this.time };
    if (radius > 0) {
      this.events.push(e);
      this.onEmit?.(e);
    }
    return e;
  }

  update(dt: number): void {
    this.time += dt;
    const cutoff = this.time - N.memorySeconds;
    while (this.events.length && this.events[0]!.time < cutoff) this.events.shift();
  }

  /**
   * How loud an event is to something `distance` metres away along the
   * walkable path: 1 at the source, 0 at the radius. The caller supplies path
   * distance (not straight-line), which is how walls muffle sound.
   */
  static loudness(e: NoiseEvent, distance: number): number {
    if (e.radius <= 0) return 0;
    return Math.min(1, Math.max(0, 1 - distance / e.radius));
  }

  /** Radius of the loudest recent noise, fading out; drives the HUD indicator. */
  currentRadius(): number {
    let r = 0;
    for (let i = this.events.length - 1; i >= 0; i--) {
      const e = this.events[i]!;
      const age = this.time - e.time;
      if (age > N.indicatorSeconds) break;
      r = Math.max(r, e.radius * (1 - age / N.indicatorSeconds));
    }
    return r;
  }

  /** True if any noise louder than `minRadius` happened in the last `seconds`. */
  heardWithin(seconds: number, minRadius = 0): boolean {
    for (let i = this.events.length - 1; i >= 0; i--) {
      const e = this.events[i]!;
      if (this.time - e.time > seconds) return false;
      if (e.radius > minRadius) return true;
    }
    return false;
  }
}
