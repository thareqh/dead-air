import * as THREE from 'three';
import type { Disposable } from '../engine/core';

interface Target {
  readonly position: THREE.Vector3;
  readonly taken: boolean;
}

/**
 * A small glint on things that can be picked up (fuses, tapes), seen only when the torch beam
 * crosses them: the reason the eye stops on a fuse on a dark desk, without a marker floating over
 * it. Walls and furniture hide it (it is depth tested), so it never gives away a hidden item.
 */
export class Glints implements Disposable {
  private readonly items: Array<{ target: Target; sprite: THREE.Sprite; mat: THREE.SpriteMaterial; phase: number }> = [];
  private readonly texture: THREE.Texture;
  private readonly to = new THREE.Vector3();
  private time = 0;

  constructor(private readonly scene: THREE.Scene) {
    this.texture = makeGlintTexture();
  }

  add(target: Target): void {
    const mat = new THREE.SpriteMaterial({ map: this.texture, color: '#fff2d8', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(target.position).add(new THREE.Vector3(0, 0.035, 0));
    sprite.scale.setScalar(0.06);
    sprite.renderOrder = 15;
    this.scene.add(sprite);
    this.items.push({ target, sprite, mat, phase: Math.random() * 6.28 });
  }

  /** `beamDir` is where the torch points; `lit` whether it is on (and bright enough to catch anything). */
  update(dt: number, eye: THREE.Vector3, beamDir: THREE.Vector3, lit: boolean): void {
    this.time += dt;
    const inner = Math.cos((5 * Math.PI) / 180);
    const outer = Math.cos((15 * Math.PI) / 180);
    for (const it of this.items) {
      if (it.target.taken) {
        it.sprite.visible = false;
        continue;
      }
      this.to.copy(it.sprite.position).sub(eye);
      const dist = this.to.length();
      const c = dist > 1e-3 ? this.to.dot(beamDir) / dist : 0;
      const beam = THREE.MathUtils.clamp((c - outer) / (inner - outer), 0, 1);
      const near = THREE.MathUtils.clamp(1 - (dist - 1) / 6, 0, 1);
      const pulse = 0.6 + 0.4 * Math.sin(this.time * 2.6 + it.phase);
      const target = lit ? beam * beam * near * pulse : 0;
      it.mat.opacity += (target - it.mat.opacity) * Math.min(1, dt * 10);
      it.sprite.visible = it.mat.opacity > 0.01;
      it.sprite.scale.setScalar(0.035 + 0.05 * beam);
      it.mat.rotation = this.time * 0.4 + it.phase;
    }
  }

  dispose(): void {
    for (const it of this.items) {
      this.scene.remove(it.sprite);
      it.mat.dispose();
    }
    this.texture.dispose();
  }
}

/** A soft four-pointed star with a bright core. */
function makeGlintTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const core = g.createRadialGradient(32, 32, 0, 32, 32, 14);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = core;
  g.fillRect(0, 0, 64, 64);
  g.globalCompositeOperation = 'lighter';
  for (const [w, h] of [[30, 1.6], [1.6, 30]] as const) {
    const ray = g.createRadialGradient(32, 32, 0, 32, 32, 30);
    ray.addColorStop(0, 'rgba(255,255,255,0.9)');
    ray.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = ray;
    g.beginPath();
    g.ellipse(32, 32, w, h, 0, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
