import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Disposable } from '../engine/core';
import type { CloseUpShot, Hot } from './CloseUp';

const LAYOUT = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'E'];
const SEG: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg',
  '-': 'g', E: 'afged', r: 'eg', O: 'abcdef', P: 'abfge', n: 'ceg', ' ': '',
};

let seed = 7;
const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  if (g) draw(g);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Brushed, scuffed steel with grime gathered at the edges and round the keys. */
function steelTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 448, (g) => {
    g.fillStyle = '#8d918f';
    g.fillRect(0, 0, 256, 448);
    for (let i = 0; i < 1400; i++) {
      const y = rnd() * 448;
      g.strokeStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '20,20,20'},${(0.03 + rnd() * 0.06).toFixed(3)})`;
      g.lineWidth = 0.6 + rnd();
      g.beginPath();
      g.moveTo(rnd() * 60 - 30, y);
      g.lineTo(256 + rnd() * 60, y + (rnd() - 0.5) * 2);
      g.stroke();
    }
    // grime: dark at the edges, a greasy patch where hands go
    const edge = g.createLinearGradient(0, 0, 0, 448);
    edge.addColorStop(0, 'rgba(30,26,20,0.35)');
    edge.addColorStop(0.12, 'rgba(30,26,20,0)');
    edge.addColorStop(0.85, 'rgba(30,26,20,0)');
    edge.addColorStop(1, 'rgba(30,26,20,0.45)');
    g.fillStyle = edge;
    g.fillRect(0, 0, 256, 448);
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `rgba(40,34,26,${(0.04 + rnd() * 0.08).toFixed(3)})`;
      g.beginPath();
      g.ellipse(60 + rnd() * 140, 170 + rnd() * 200, 8 + rnd() * 26, 5 + rnd() * 14, rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
    // scratches
    for (let i = 0; i < 30; i++) {
      g.strokeStyle = `rgba(230,230,225,${(0.1 + rnd() * 0.2).toFixed(3)})`;
      g.lineWidth = 0.7;
      const x = rnd() * 256;
      const y = rnd() * 448;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rnd() - 0.5) * 50, y + (rnd() - 0.5) * 20);
      g.stroke();
    }
    // the maker's strip, engraved
    g.fillStyle = 'rgba(25,25,25,0.85)';
    g.font = 'bold 15px "Arial Narrow", Arial, sans-serif';
    g.textAlign = 'center';
    g.fillText('N.B.S.A.  SECURE ENTRY', 128, 425);
    g.font = '11px "Arial Narrow", Arial, sans-serif';
    g.fillText('MOD. 4-K   No. 0611', 128, 440);
  });
}

/** A rubber key top: printed glyph, worn shiny and half rubbed off on the keys that get used. */
function keyTexture(glyph: string, worn: boolean): THREE.CanvasTexture {
  return canvasTexture(128, 104, (g) => {
    g.fillStyle = '#2a2b2c';
    g.fillRect(0, 0, 128, 104);
    for (let i = 0; i < 500; i++) {
      g.fillStyle = `rgba(255,255,255,${(rnd() * 0.04).toFixed(3)})`;
      g.fillRect(rnd() * 128, rnd() * 104, 1.5, 1.5);
    }
    if (worn) {
      const w = g.createRadialGradient(64, 54, 4, 64, 54, 46);
      w.addColorStop(0, 'rgba(150,145,135,0.45)');
      w.addColorStop(1, 'rgba(150,145,135,0)');
      g.fillStyle = w;
      g.fillRect(0, 0, 128, 104);
    }
    g.fillStyle = worn ? 'rgba(225,220,205,0.72)' : 'rgba(232,228,214,0.95)';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const label = glyph === 'E' ? 'ENT' : glyph === 'C' ? 'CLR' : glyph;
    g.font = label.length > 1 ? 'bold 34px "Arial Narrow", Arial, sans-serif' : 'bold 62px "Arial Narrow", Arial, sans-serif';
    g.fillText(label, 64, 56);
    if (worn) {
      // rubbed through in the middle, where the fingertip lands
      for (let i = 0; i < 26; i++) {
        g.fillStyle = `rgba(55,54,52,${(0.2 + rnd() * 0.35).toFixed(3)})`;
        g.beginPath();
        g.arc(50 + rnd() * 28, 40 + rnd() * 30, 1 + rnd() * 3, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
}

/** Draw characters as red seven-segment digits (unlit segments faintly visible). */
function drawSegments(g: CanvasRenderingContext2D, text: string, w: number, h: number, colour: string): void {
  g.fillStyle = '#070303';
  g.fillRect(0, 0, w, h);
  const n = 6;
  const cw = w / n;
  const sw = cw * 0.14;
  const segs = (x: number, on: string, lit: string): void => {
    const L = cw * 0.56;
    const top = h * 0.16;
    const mid = h * 0.5;
    const bot = h * 0.84;
    const slant = cw * 0.06;
    const hseg = (cx: number, cy: number): void => {
      g.beginPath();
      g.moveTo(cx - L / 2, cy);
      g.lineTo(cx - L / 2 + sw / 2, cy - sw / 2);
      g.lineTo(cx + L / 2 - sw / 2, cy - sw / 2);
      g.lineTo(cx + L / 2, cy);
      g.lineTo(cx + L / 2 - sw / 2, cy + sw / 2);
      g.lineTo(cx - L / 2 + sw / 2, cy + sw / 2);
      g.closePath();
      g.fill();
    };
    const vseg = (cx: number, y0: number, y1: number): void => {
      g.beginPath();
      g.moveTo(cx, y0);
      g.lineTo(cx + sw / 2, y0 + sw / 2);
      g.lineTo(cx + sw / 2 - slant * 0.3, y1 - sw / 2);
      g.lineTo(cx, y1);
      g.lineTo(cx - sw / 2, y1 - sw / 2);
      g.lineTo(cx - sw / 2 + slant * 0.3, y0 + sw / 2);
      g.closePath();
      g.fill();
    };
    const cx = x + cw / 2;
    const parts: Record<string, () => void> = {
      a: () => hseg(cx + slant, top),
      g: () => hseg(cx, mid),
      d: () => hseg(cx - slant, bot),
      f: () => vseg(cx - L / 2 + slant * 0.5, top, mid),
      b: () => vseg(cx + L / 2 + slant * 0.5, top, mid),
      e: () => vseg(cx - L / 2 - slant * 0.5, mid, bot),
      c: () => vseg(cx + L / 2 - slant * 0.5, mid, bot),
    };
    for (const s of 'abcdefg') {
      g.fillStyle = on.includes(s) ? lit : 'rgba(80,12,8,0.35)';
      parts[s]!();
    }
  };
  const chars = text.padStart(n, ' ').slice(-n);
  for (let i = 0; i < n; i++) segs(i * cw, SEG[chars[i]!] ?? '', colour);
}

/**
 * A wall keypad you lean in to and press: a steel plate, twelve rubber keys, a red seven-segment
 * display and a status lamp. The keys in the code are the worn ones, as on any real keypad.
 */
export class Keypad3D implements Disposable {
  readonly group = new THREE.Group();
  readonly position = new THREE.Vector3();
  private readonly face = new THREE.Group();
  private readonly keys: Array<{ mesh: THREE.Mesh; glyph: string; t: number; hover: boolean }> = [];
  private readonly displayCanvas: HTMLCanvasElement;
  private readonly displayTex: THREE.CanvasTexture;
  private readonly lamp: THREE.Mesh;
  private readonly owned: Array<{ dispose(): void }> = [];
  private entered = '';
  private status: 'idle' | 'err' | 'ok' = 'idle';
  private statusT = 0;
  private result: ((ok: boolean) => void) | null = null;

  constructor(
    scene: THREE.Scene,
    at: number[],
    yawDeg: number,
    private readonly code: string,
    private readonly sound: (kind: 'key' | 'ok' | 'bad') => void,
  ) {
    this.position.set(at[0] ?? 0, at[1] ?? 0, at[2] ?? 0);
    this.group.position.copy(this.position);
    // built facing +z, turned to face -z and then by the level's yaw (as the old keypad was)
    this.group.rotation.y = Math.PI + (yawDeg * Math.PI) / 180;
    this.group.add(this.face);
    scene.add(this.group);

    const steel = steelTexture();
    const plateMat = new THREE.MeshStandardMaterial({ map: steel, metalness: 0.55, roughness: 0.42, color: '#c9cbc8' });
    const plate = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.19, 0.014, 3, 0.004), plateMat);
    plate.position.z = -0.007;
    plate.castShadow = true;
    plate.receiveShadow = true;
    this.face.add(plate);
    // conduit up the wall from the top of the box
    const conduitMat = new THREE.MeshStandardMaterial({ color: '#5d625f', metalness: 0.4, roughness: 0.6 });
    const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.7, 10), conduitMat);
    conduit.position.set(0.03, 0.095 + 0.35, -0.012);
    this.face.add(conduit);
    const gland = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.012, 10), conduitMat);
    gland.position.set(0.03, 0.1, -0.012);
    this.face.add(gland);
    // four screws, slots at odd angles
    const screwMat = new THREE.MeshStandardMaterial({ color: '#6f6a5f', metalness: 0.8, roughness: 0.35 });
    const slotMat = new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.8 });
    for (const [sx, sy] of [[-0.045, 0.083], [0.045, 0.083], [-0.045, -0.083], [0.045, -0.083]] as const) {
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.0016, 14), screwMat);
      head.rotation.x = Math.PI / 2;
      head.position.set(sx, sy, 0.0008);
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.0062, 0.0008, 0.0004), slotMat);
      slot.position.set(sx, sy, 0.0017);
      slot.rotation.z = rnd() * Math.PI;
      this.face.add(head, slot);
    }
    // display window: recessed bezel, red segments behind dark glass
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.03, 0.004), new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.5 }));
    bezel.position.set(0, 0.06, 0.001);
    this.face.add(bezel);
    this.displayCanvas = document.createElement('canvas');
    this.displayCanvas.width = 384;
    this.displayCanvas.height = 104;
    this.displayTex = new THREE.CanvasTexture(this.displayCanvas);
    this.displayTex.colorSpace = THREE.SRGBColorSpace;
    const display = new THREE.Mesh(
      new THREE.PlaneGeometry(0.074, 0.02),
      new THREE.MeshStandardMaterial({ map: this.displayTex, emissiveMap: this.displayTex, emissive: '#ffffff', emissiveIntensity: 1.6, roughness: 0.15, metalness: 0 }),
    );
    display.position.set(0, 0.06, 0.0032);
    this.face.add(display);
    // status lamp
    this.lamp = new THREE.Mesh(new THREE.SphereGeometry(0.003, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff3020 }));
    this.lamp.position.set(0.038, 0.083 - 0.008, 0.002);
    this.face.add(this.lamp);
    // the keys
    const worn = new Set(code.split(''));
    const keyGeo = new RoundedBoxGeometry(0.024, 0.019, 0.008, 2, 0.0025);
    this.owned.push(keyGeo, steel, plateMat, conduitMat, screwMat, slotMat, this.displayTex);
    const rubber = new THREE.MeshStandardMaterial({ color: '#2a2b2c', roughness: 0.75 });
    LAYOUT.forEach((glyph, i) => {
      const r = Math.floor(i / 3);
      const c = i % 3;
      const top = keyTexture(glyph, worn.has(glyph));
      const topMat = new THREE.MeshStandardMaterial({ map: top, roughness: worn.has(glyph) ? 0.45 : 0.72 });
      const mesh = new THREE.Mesh(keyGeo, [rubber, rubber, rubber, rubber, topMat, rubber]);
      mesh.position.set((c - 1) * 0.03, 0.024 - r * 0.026, 0.004);
      mesh.castShadow = true;
      this.face.add(mesh);
      this.keys.push({ mesh, glyph, t: 0, hover: false });
      this.owned.push(top, topMat);
    });
    this.owned.push(rubber);
    this.render();
  }

  setLed(colour: number): void {
    (this.lamp.material as THREE.MeshBasicMaterial).color.setHex(colour);
  }

  private render(): void {
    const g = this.displayCanvas.getContext('2d');
    if (!g) return;
    const text = this.status === 'err' ? (Math.floor(this.statusT * 6) % 2 ? 'Err' : '   ') : this.status === 'ok' ? 'OPEn' : this.entered.length ? this.entered : '-'.repeat(this.code.length);
    drawSegments(g, text, this.displayCanvas.width, this.displayCanvas.height, this.status === 'ok' ? '#ff6a3a' : '#ff2414');
    this.displayTex.needsUpdate = true;
  }

  private press(glyph: string): void {
    if (this.status !== 'idle') return;
    const k = this.keys.find((x) => x.glyph === glyph);
    if (k) k.t = 0.14;
    this.sound('key');
    if (glyph === 'C') this.entered = '';
    else if (glyph === 'E') this.check();
    else {
      this.entered += glyph;
      if (this.entered.length >= this.code.length) this.check();
    }
    this.render();
  }

  private check(): void {
    const ok = this.entered === this.code;
    this.status = ok ? 'ok' : 'err';
    this.statusT = 0;
    this.sound(ok ? 'ok' : 'bad');
    if (ok) this.setLed(0x30ff60);
    this.result?.(ok);
  }

  /** The close-up: lean in square to the plate. `onResult` hears every attempt. */
  shot(onResult: (ok: boolean) => void, onExit?: () => void): CloseUpShot {
    this.result = onResult;
    if (this.status !== 'ok') {
      this.status = 'idle';
      this.entered = '';
    }
    this.render();
    this.group.updateMatrixWorld(true);
    const eye = this.face.localToWorld(new THREE.Vector3(0, 0.01, 0.3));
    const look = this.face.localToWorld(new THREE.Vector3(0, 0.0, 0));
    const hots: Hot[] = this.keys.map((k) => ({
      obj: k.mesh,
      down: () => this.press(k.glyph),
      hover: (on) => (k.hover = on),
    }));
    return {
      eye,
      look,
      fov: 36,
      hots,
      key: (code, down) => {
        if (!down) return;
        const d = code.startsWith('Digit') ? code.slice(5) : code.startsWith('Numpad') && code.length === 7 ? code.slice(6) : null;
        if (d && /\d/.test(d)) this.press(d);
        else if (code === 'Backspace' || code === 'Delete') this.press('C');
        else if (code === 'Enter' || code === 'NumpadEnter') this.press('E');
      },
      update: (dt) => this.update(dt),
      onExit: () => {
        this.result = null;
        onExit?.();
      },
    };
  }

  update(dt: number): void {
    for (const k of this.keys) {
      k.t = Math.max(0, k.t - dt);
      k.mesh.position.z = 0.004 - (k.t > 0 ? 0.0028 : 0) + (k.hover ? 0.0006 : 0);
    }
    if (this.status !== 'idle') {
      this.statusT += dt;
      if (this.status === 'err' && this.statusT > 1.1) {
        this.status = 'idle';
        this.entered = '';
      }
      this.render();
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
  }
}
