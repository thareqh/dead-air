import * as THREE from 'three';
import { TUNING, type StringKey } from '../engine/core';
import type { Input } from '../engine/Input';
import type { Physics } from '../engine/Physics';

export interface Interactable {
  id: string;
  /** world point the player aims at */
  position: THREE.Vector3;
  /** aim tolerance in metres */
  radius: number;
  prompt(): StringKey;
  enabled(): boolean;
  /** quick press */
  onTap(): void;
  /** press and hold; if absent, a hold counts as a tap */
  onHold?(): void;
  /** shown only while this is the current target (colour-blind-safe outline) */
  highlight?: THREE.Object3D;
}

const RANGE = TUNING.player.interact.range;
const HOLD = TUNING.interact.holdThreshold;

/**
 * Looks along the centre of the screen for the nearest thing within reach
 * that is not behind a wall, shows its outline, and turns the interact button
 * into a tap or a hold on it.
 */
export class Interaction {
  current: Interactable | null = null;
  private readonly items: Interactable[] = [];
  private readonly dir = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private heldFor = 0;
  private wasHeld = false;
  private holdFired = false;
  private pressedOn: Interactable | null = null;
  /** when false nothing can be targeted (cinematics) */
  active = true;

  constructor(
    private readonly camera: THREE.Camera,
    private readonly input: Input,
    private readonly physics: Physics,
  ) {}

  add(item: Interactable): void {
    this.items.push(item);
    if (item.highlight) item.highlight.visible = false;
  }

  remove(item: Interactable): void {
    const i = this.items.indexOf(item);
    if (i >= 0) this.items.splice(i, 1);
    if (item.highlight) item.highlight.visible = false;
    if (this.current === item) this.current = null;
  }

  update(frameDt: number): void {
    const next = this.active ? this.findTarget() : null;
    if (next !== this.current) {
      if (this.current?.highlight) this.current.highlight.visible = false;
      if (next?.highlight) next.highlight.visible = true;
      this.current = next;
    }

    const held = this.input.isHeld('interact');
    this.input.consumePressed('interact');
    if (held && !this.wasHeld) {
      this.heldFor = 0;
      this.holdFired = false;
      this.pressedOn = this.current;
    }
    if (held) {
      this.heldFor += frameDt;
      const t = this.pressedOn;
      if (t && !this.holdFired && this.heldFor >= HOLD && t === this.current && t.enabled()) {
        this.holdFired = true;
        if (t.onHold) t.onHold();
        else t.onTap();
      }
    } else if (this.wasHeld) {
      const t = this.pressedOn;
      if (t && !this.holdFired && t === this.current && t.enabled()) t.onTap();
      this.pressedOn = null;
    }
    this.wasHeld = held;
  }

  private findTarget(): Interactable | null {
    this.camera.getWorldDirection(this.dir);
    const origin = this.camera.position;
    let best: Interactable | null = null;
    let bestScore = Infinity;
    for (const it of this.items) {
      if (!it.enabled()) continue;
      this.to.copy(it.position).sub(origin);
      const along = this.to.dot(this.dir);
      if (along < 0 || along > RANGE + it.radius) continue;
      const off = Math.sqrt(Math.max(0, this.to.lengthSq() - along * along));
      if (off > it.radius) continue;
      // blocked if something solid sits clearly in front of the target
      const dist = this.to.length();
      this.to.multiplyScalar(1 / dist);
      const hit = this.physics.castRay(origin, this.to, dist);
      if (hit !== null && hit < dist - it.radius - 0.08) continue;
      const score = off + along * 0.05;
      if (score < bestScore) {
        bestScore = score;
        best = it;
      }
    }
    return best;
  }
}
