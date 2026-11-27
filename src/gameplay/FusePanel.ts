import * as THREE from 'three';
import type { CloseUpShot, Hot } from './CloseUp';
import { makeFuse } from './Inspector';

/** Which circuit each clip feeds, and the fuse it wants (the note in the maintenance office: 5 lights, 15 locks, 30 heat). */
const CLIPS = [
  { circuit: 'LIGHTS', fuse: 'fuse5' },
  { circuit: 'LOCKS', fuse: 'fuse15' },
  { circuit: 'HEAT', fuse: 'fuse30' },
];

function labelTexture(text: string): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 64;
  const g = cv.getContext('2d');
  if (g) {
    g.fillStyle = '#d9d1b8';
    g.fillRect(0, 0, 256, 64);
    for (let i = 0; i < 300; i++) {
      g.fillStyle = `rgba(90,80,60,${(Math.random() * 0.08).toFixed(3)})`;
      g.fillRect(Math.random() * 256, Math.random() * 64, 2, 2);
    }
    g.fillStyle = '#1b1b1b';
    g.font = 'bold 34px "Arial Narrow", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 128, 34);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The open fuse panel in the utility closet: three porcelain fuse carriers, each with a typed
 * label for its circuit. Lean in, pick up a fuse you carry, and push it into a carrier.
 */
export class FusePanel {
  readonly group = new THREE.Group();
  private readonly seated: THREE.Object3D[] = [];
  private readonly carried = new Map<string, THREE.Object3D>();
  private readonly carriers: THREE.Mesh[] = [];
  private picked: string | null = null;
  private laidOut = false;

  constructor(
    scene: THREE.Scene,
    at: number[],
    fuseLabels: Record<string, THREE.Texture | null>,
    metal: THREE.Material,
    private readonly api: {
      has(item: string): boolean;
      isSeated(item: string): boolean;
      seat(item: string): void;
      wrong(): void;
      sound(kind: 'pick' | 'seat'): void;
    },
  ) {
    this.group.position.set(at[0] ?? 0, at[1] ?? 0, (at[2] ?? 0) + 0.16);
    scene.add(this.group);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.42, 0.012), new THREE.MeshStandardMaterial({ color: '#2b2f2c', roughness: 0.7, metalness: 0.3 }));
    back.position.z = -0.006;
    this.group.add(back);
    const porcelain = new THREE.MeshStandardMaterial({ color: '#e7e2d6', roughness: 0.35 });
    const brass = new THREE.MeshStandardMaterial({ color: '#a8874a', metalness: 0.85, roughness: 0.3 });
    const wire = new THREE.MeshStandardMaterial({ color: '#5a1a14', roughness: 0.6 });
    CLIPS.forEach((c, i) => {
      const x = (i - 1) * 0.12;
      // the carrier: a porcelain block with brass clips top and bottom
      const carrier = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.13, 0.03), porcelain);
      carrier.position.set(x, 0.02, 0.015);
      carrier.castShadow = true;
      this.group.add(carrier);
      this.carriers.push(carrier);
      for (const s of [-1, 1]) {
        const clip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.016), brass);
        clip.position.set(x, 0.02 + s * 0.04, 0.036);
        this.group.add(clip);
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.12, 6), wire);
        cable.position.set(x, 0.02 + s * 0.13, 0.008);
        this.group.add(cable);
      }
      const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.022), new THREE.MeshStandardMaterial({ map: labelTexture(c.circuit), roughness: 0.9 }));
      lab.position.set(x, -0.075, 0.001);
      this.group.add(lab);
      // a seated fuse, shown when this carrier has one
      const tex = fuseLabels[c.fuse] ?? null;
      const fuse = tex ? makeFuse(tex, metal) : new THREE.Group();
      fuse.rotation.z = Math.PI / 2;
      fuse.position.set(x, 0.02, 0.04);
      fuse.visible = false;
      this.group.add(fuse);
      this.seated.push(fuse);
    });
    // a ledge under the carriers, where the fuses you carry are laid out
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.012, 0.07), new THREE.MeshStandardMaterial({ color: '#3a3f3b', roughness: 0.6, metalness: 0.4 }));
    ledge.position.set(0, -0.17, 0.035);
    this.group.add(ledge);
    CLIPS.forEach((c, i) => {
      const tex = fuseLabels[c.fuse] ?? null;
      const f = tex ? makeFuse(tex, metal) : new THREE.Group();
      f.position.set((i - 1) * 0.11 + (i === 1 ? 0.02 : 0), -0.152, 0.04);
      f.rotation.y = (i - 1) * 0.3;
      f.visible = false;
      this.group.add(f);
      this.carried.set(c.fuse, f);
    });
    this.sync();
  }

  /** Show what is seated and, while leaning in, what is carried. */
  sync(): void {
    CLIPS.forEach((c, i) => (this.seated[i]!.visible = this.api.isSeated(c.fuse)));
    for (const [item, f] of this.carried) {
      f.visible = this.laidOut && this.api.has(item) && !this.api.isSeated(item);
      f.position.y = item === this.picked ? -0.135 : -0.152;
    }
  }

  shot(onExit: () => void): CloseUpShot {
    this.laidOut = true;
    this.picked = null;
    this.sync();
    this.group.updateMatrixWorld(true);
    const eye = this.group.localToWorld(new THREE.Vector3(0, 0.0, 0.64));
    const look = this.group.localToWorld(new THREE.Vector3(0, -0.05, 0));
    const hots: Hot[] = [];
    for (const [item, f] of this.carried) {
      hots.push({
        obj: f,
        enabled: () => f.visible,
        down: () => {
          this.picked = this.picked === item ? null : item;
          this.api.sound('pick');
          this.sync();
        },
      });
    }
    CLIPS.forEach((c, i) =>
      hots.push({
        obj: this.carriers[i]!,
        enabled: () => !this.api.isSeated(c.fuse),
        down: () => {
          if (!this.picked) return;
          if (this.picked !== c.fuse) {
            this.picked = null;
            this.api.wrong();
            this.sync();
            return;
          }
          this.api.seat(this.picked);
          this.api.sound('seat');
          this.picked = null;
          this.sync();
        },
      }),
    );
    return {
      eye,
      look,
      fov: 40,
      hots,
      onExit: () => {
        this.laidOut = false;
        this.picked = null;
        this.sync();
        onExit();
      },
    };
  }
}
