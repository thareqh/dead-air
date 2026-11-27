import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Disposable } from '../engine/core';

/**
 * Mara's cassette recorder, held in the left hand. Raised, its microphone listens for the carrier
 * the creature hums, and the needle on its meter swings toward it; the same recorder plays the
 * tapes she finds. This replaces the old on-screen gauge: everything it shows is on the machine.
 * (Model: Poly Haven "portable_cassette_player", CC0; the meter is drawn live onto a small face.)
 */
export class Recorder3D implements Disposable {
  readonly group = new THREE.Group();
  private readonly held = new THREE.Group();
  private readonly canvas: HTMLCanvasElement;
  private readonly tex: THREE.CanvasTexture;
  private readonly lamp: THREE.Mesh;
  private readonly owned: Array<{ dispose(): void }> = [];
  /** its meter lamp's glow; stays in the scene (at zero) when the recorder is down */
  private readonly fill = new THREE.PointLight('#ffd7a0', 0, 0.4, 2);
  private k = 0;
  private needle = 0;
  private level = 0;
  private time = 0;
  private redraw = 0;

  constructor(
    scene: THREE.Scene,
    private readonly camera: THREE.Camera,
  ) {
    this.group.add(this.held);
    scene.add(this.group);
    // the meter: a little window on the recorder's face
    this.canvas = document.createElement('canvas');
    this.canvas.width = 256;
    this.canvas.height = 160;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(0.064, 0.04),
      new THREE.MeshStandardMaterial({ map: this.tex, emissiveMap: this.tex, emissive: '#ffffff', emissiveIntensity: 0.45, roughness: 0.25 }),
    );
    face.position.set(0.0, 0.0024, 0);
    face.rotation.x = -Math.PI / 2;
    face.renderOrder = 21;
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.004, 0.046), new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.5 }));
    bezel.renderOrder = 20;
    this.lamp = new THREE.Mesh(new THREE.SphereGeometry(0.0028, 10, 8), new THREE.MeshBasicMaterial({ color: '#3a0a06' }));
    this.lamp.position.set(0.042, 0.003, -0.018);
    this.lamp.renderOrder = 21;
    // the meter sits in the recorder's top edge, angled up at her
    const meter = new THREE.Group();
    meter.position.set(0.0, 0.068, 0.004);
    meter.add(bezel, face, this.lamp);
    this.held.add(meter);
    this.owned.push(face.geometry, face.material as THREE.Material, bezel.geometry, bezel.material as THREE.Material, this.lamp.geometry, this.lamp.material as THREE.Material, this.tex);
    // a little light of its own (the meter lamp), so it reads in the dark
    this.fill.position.set(-0.14, -0.15, -0.34);
    this.group.add(this.fill);
    this.held.visible = false;
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  async load(url: string): Promise<void> {
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      const model = gltf.scene;
      model.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.renderOrder = 20;
        m.frustumCulled = false;
        this.owned.push(m.geometry);
      });
      // stood on its end, face toward her, buttons up
      model.rotation.set(0, 0, 0);
      model.position.set(-0.02, -0.005, 0);
      this.held.add(model);
    } catch {
      // the meter still works without the body
    }
  }

  /**
   * @param raised 0..1 how far it is up
   * @param bearing radians: 0 ahead, positive right, beyond PI/2 behind
   * @param signal 0..1 carrier strength
   * @param playing a tape is playing on it
   */
  update(dt: number, raised: number, bearing: number, signal: number, playing: boolean): void {
    this.time += dt;
    const want = Math.max(raised, playing ? 0.55 : 0);
    this.k += (want - this.k) * Math.min(1, dt * 7);
    this.held.visible = this.k > 0.01;
    this.fill.intensity = this.held.visible ? 0.04 * this.k : 0;
    if (!this.held.visible) return;
    // follow the eye; rise from below the frame on the left
    this.group.position.copy(this.camera.position);
    this.group.quaternion.copy(this.camera.quaternion);
    const e = this.k * this.k * (3 - 2 * this.k);
    this.held.position.set(-0.16 + Math.sin(this.time * 1.3) * 0.002, -0.33 + e * 0.15 + Math.sin(this.time * 2.1) * 0.0015, -0.42);
    this.held.rotation.set(0.55, 0.38, 0.1);
    // the needle swings toward the carrier, sluggish like a real meter; the level kicks with the tape
    const target = playing ? (Math.sin(this.time * 9) * 0.5 + Math.sin(this.time * 23) * 0.3) * 0.6 : Math.max(-1, Math.min(1, bearing / (Math.PI / 2))) * Math.min(1, signal * 4);
    this.needle += (target - this.needle) * Math.min(1, dt * (playing ? 14 : 4));
    this.level += ((playing ? 0.6 + Math.random() * 0.4 : signal) - this.level) * Math.min(1, dt * 8);
    const lit = playing || (signal > 0.15 && Math.sin(this.time * (6 + signal * 20)) > 0);
    (this.lamp.material as THREE.MeshBasicMaterial).color.set(lit ? (playing ? '#3cff6a' : '#ff3a1c') : '#3a0a06');
    this.redraw -= dt;
    if (this.redraw > 0) return;
    this.redraw = 1 / 30;
    this.draw(playing, Math.abs(bearing) > Math.PI / 2 && signal > 0.05);
  }

  private draw(playing: boolean, behind: boolean): void {
    const g = this.canvas.getContext('2d');
    if (!g) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    g.fillStyle = '#d9cfa8';
    g.fillRect(0, 0, w, h);
    // the scale: an arc of ticks, red at the right-hand end
    const cx = w / 2;
    const cy = h * 1.05;
    const r = h * 0.82;
    g.lineWidth = 2;
    for (let i = 0; i <= 20; i++) {
      const a = -Math.PI / 2 + (i / 20 - 0.5) * 1.6;
      const long = i % 5 === 0;
      g.strokeStyle = i > 15 ? '#b0261a' : '#2a2620';
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      g.lineTo(cx + Math.cos(a) * (r - (long ? 18 : 10)), cy + Math.sin(a) * (r - (long ? 18 : 10)));
      g.stroke();
    }
    g.fillStyle = '#2a2620';
    g.font = 'bold 15px "Arial Narrow", Arial, sans-serif';
    g.textAlign = 'center';
    g.fillText(playing ? 'PLAY' : 'CARRIER', cx, h * 0.62);
    g.font = '12px "Arial Narrow", Arial, sans-serif';
    g.fillText('L', cx - r * 0.72, h * 0.5);
    g.fillText('R', cx + r * 0.72, h * 0.5);
    if (behind) {
      g.fillStyle = '#b0261a';
      g.fillText('BEHIND', cx, h * 0.8);
    }
    // the needle
    const a = -Math.PI / 2 + this.needle * 0.8;
    g.strokeStyle = '#111';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4));
    g.stroke();
    // level bar along the bottom
    g.fillStyle = 'rgba(40,36,30,0.25)';
    g.fillRect(16, h - 18, w - 32, 8);
    g.fillStyle = this.level > 0.75 ? '#b0261a' : '#2a2620';
    g.fillRect(16, h - 18, (w - 32) * Math.min(1, this.level), 8);
    this.tex.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
  }
}
