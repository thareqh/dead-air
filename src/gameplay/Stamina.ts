import { TUNING } from '../engine/core';

export interface StaminaConfig {
  sprintSeconds: number;
  recoverSeconds: number;
  /** Fraction that must be recovered before sprinting is allowed again. */
  resumeAt: number;
}

/** Sprint stamina, 0..1. Pure logic, unit tested. */
export class Stamina {
  value = 1;
  exhausted = false;

  constructor(private readonly cfg: StaminaConfig = TUNING.player.stamina) {}

  /** Advance by dt. Returns true if the player is sprinting during this step. */
  update(dt: number, wantSprint: boolean): boolean {
    if (wantSprint && !this.exhausted && this.value > 0) {
      this.value -= dt / this.cfg.sprintSeconds;
      if (this.value <= 0) {
        this.value = 0;
        this.exhausted = true;
      }
      return true;
    }
    this.value = Math.min(1, this.value + dt / this.cfg.recoverSeconds);
    if (this.exhausted && this.value >= this.cfg.resumeAt) this.exhausted = false;
    return false;
  }
}
