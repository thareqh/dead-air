import { clamp, TUNING } from '../engine/core';

/** Small visual inventory: six slots, items are plain ids such as "fuse15" or "tape:T04". */
export class Inventory {
  readonly slots: string[] = [];
  readonly capacity: number = TUNING.player.inventory.slots;

  get full(): boolean {
    return this.slots.length >= this.capacity;
  }

  has(item: string): boolean {
    return this.slots.includes(item);
  }

  count(prefix: string): number {
    return this.slots.filter((s) => s.startsWith(prefix)).length;
  }

  /** False when there is no room (the item stays in the world). */
  add(item: string): boolean {
    if (this.full) return false;
    this.slots.push(item);
    return true;
  }

  remove(item: string): boolean {
    const i = this.slots.indexOf(item);
    if (i < 0) return false;
    this.slots.splice(i, 1);
    return true;
  }

  toJSON(): string[] {
    return [...this.slots];
  }

  restore(items: readonly string[]): void {
    this.slots.length = 0;
    for (const it of items.slice(0, this.capacity)) this.slots.push(it);
  }
}

const F = TUNING.flashlight;

/**
 * The wind-up torch. It runs for 90 seconds, dims over the last 20, and
 * winding it back up takes 3 seconds of holding the button, which is loud.
 */
export class FlashlightCharge {
  /** seconds of light left */
  charge: number = F.chargeSeconds;
  /** 0..1 while the crank is being turned */
  windProgress = 0;
  winding = false;

  /**
   * @param on        the lamp is switched on
   * @param windHeld  the player is holding the wind button
   * @returns true on the frame a wind completes
   */
  update(dt: number, on: boolean, windHeld: boolean): boolean {
    this.winding = windHeld && this.charge < F.chargeSeconds - 0.5;
    if (this.winding) {
      this.windProgress += dt / F.windSeconds;
      if (this.windProgress >= 1) {
        this.windProgress = 0;
        this.charge = F.chargeSeconds;
        this.winding = false;
        return true;
      }
    } else {
      this.windProgress = 0;
      if (on) this.charge = Math.max(0, this.charge - dt);
    }
    return false;
  }

  /** 0 when flat, falling from 1 to a dim glow across the last 20 seconds. */
  get brightness(): number {
    if (this.charge <= 0) return 0;
    if (this.charge >= F.dimLastSeconds) return 1;
    return F.minBrightness + (1 - F.minBrightness) * (this.charge / F.dimLastSeconds);
  }

  get fraction(): number {
    return this.charge / F.chargeSeconds;
  }
}

const FEAR = TUNING.fear;

/** 0..1 dread value from how close the threat is and whether it is in view. */
export class FearSystem {
  value = 0;

  /** @param distance metres to the threat, or null when there is none */
  update(dt: number, distance: number | null, lineOfSight: boolean): number {
    let target = 0;
    if (distance !== null) {
      target = clamp((FEAR.startDistance - distance) / (FEAR.startDistance - FEAR.fullDistance), 0, 1);
      if (!lineOfSight) target *= FEAR.noSightFactor;
    }
    const rate = target > this.value ? FEAR.risePerSecond : FEAR.fallPerSecond;
    const step = rate * dt;
    this.value = Math.abs(target - this.value) <= step ? target : this.value + Math.sign(target - this.value) * step;
    return this.value;
  }

  get heartbeatBpm(): number {
    return FEAR.bpmCalm + (FEAR.bpmPanic - FEAR.bpmCalm) * this.value;
  }
}

const H = TUNING.player.holdBreath;

/** Holding your breath in a hiding spot: silent for up to 8 seconds, then a cooldown. */
export class Breath {
  /** seconds of held breath left */
  air: number = H.max;
  holding = false;
  cooldown = 0;

  update(dt: number, want: boolean): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (want && this.cooldown === 0 && this.air > 0) {
      this.holding = true;
      this.air = Math.max(0, this.air - dt);
      if (this.air === 0) {
        this.holding = false;
        this.cooldown = H.cooldown; // gasping: cannot hold again for a while
      }
      return;
    }
    if (this.holding && !want) this.cooldown = Math.max(this.cooldown, 1);
    this.holding = false;
    if (this.cooldown === 0 || !want) this.air = Math.min(H.max, this.air + (dt * H.max) / H.cooldown);
  }
}
