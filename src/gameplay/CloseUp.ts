import * as THREE from 'three';

/** Something in a close-up that can be pressed, held or dragged. */
export interface Hot {
  obj: THREE.Object3D;
  down?(): void;
  /** while held: pointer movement since the last call, in screen heights */
  drag?(dx: number, dy: number): void;
  up?(): void;
  hover?(on: boolean): void;
  enabled?(): boolean;
}

/** A framed close-up of one thing: where the eye goes, what it looks at, and what can be touched. */
export interface CloseUpShot {
  eye: THREE.Vector3;
  look: THREE.Vector3;
  fov?: number;
  hots: Hot[];
  /** a drag that starts on nothing goes to this hot instead (the console dial: drag anywhere) */
  dragAnywhere?: Hot;
  /** keyboard while in the close-up (digits on a keypad, arrows on a dial) */
  key?(code: string, down: boolean): void;
  update?(dt: number): void;
  onExit?(): void;
  /** how strongly the torch, held up to it, lights the thing (default 1) */
  light?: number;
}

const ease = (k: number): number => k * k * (3 - 2 * k);

/**
 * The camera leans in to a thing (a keypad, the reel reader, a console) and the player works it with
 * its own buttons and dials: no panels over the picture. Tap on nothing, or Esc, to step back.
 */
export class CloseUp {
  shot: CloseUpShot | null = null;
  private k = 0;
  private leaving = false;
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly fromPos = new THREE.Vector3();
  private readonly fromQuat = new THREE.Quaternion();
  private readonly toQuat = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4();
  private held: Hot | null = null;
  private hovered: Hot | null = null;
  private pressAt: { x: number; y: number; t: number } | null = null;
  private last = { x: 0, y: 0 };
  private moved = 0;
  private readonly keysDown = new Set<string>();
  /** called when the close-up starts and when it has fully stepped back */
  onChange: (active: boolean) => void = () => undefined;
  /** the torch held up close to the thing: soft, from just beside the eye */
  private readonly lamp = new THREE.PointLight('#fff0d8', 0, 2.4, 2);
  private readonly side = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly canvas: HTMLCanvasElement,
    scene: THREE.Scene,
  ) {
    scene.add(this.lamp);
    canvas.addEventListener('pointerdown', (e) => this.pointerDown(e));
    window.addEventListener('pointermove', (e) => this.pointerMove(e));
    window.addEventListener('pointerup', (e) => this.pointerUp(e));
    window.addEventListener('pointercancel', () => this.release());
    window.addEventListener('keydown', (e) => {
      if (!this.shot || this.leaving || e.repeat) return;
      this.keysDown.add(e.code);
      this.shot.key?.(e.code, true);
    });
    window.addEventListener('keyup', (e) => {
      if (!this.keysDown.delete(e.code) || !this.shot) return;
      this.shot.key?.(e.code, false);
    });
  }

  get active(): boolean {
    return this.shot !== null;
  }

  /** fully framed (not still leaning in or stepping back) */
  get settled(): boolean {
    return this.shot !== null && !this.leaving && this.k > 0.98;
  }

  /** distance from the eye to what it looks at, for the depth of field */
  get focus(): number {
    return this.shot ? this.shot.eye.distanceTo(this.shot.look) : 1;
  }

  enter(shot: CloseUpShot): void {
    if (this.shot) this.shot.onExit?.();
    this.shot = shot;
    this.leaving = false;
    this.k = 0;
    if (document.pointerLockElement) document.exitPointerLock();
    this.onChange(true);
  }

  exit(): void {
    if (!this.shot || this.leaving) return;
    this.leaving = true;
    this.release();
    this.setHover(null);
    this.canvas.style.cursor = '';
    document.body.classList.remove('hot');
  }

  /** Drop the close-up at once (death, reload, quitting). */
  cancel(): void {
    if (!this.shot) return;
    const s = this.shot;
    this.shot = null;
    this.k = 0;
    this.lamp.intensity = 0;
    this.leaving = false;
    this.release();
    this.setHover(null);
    this.canvas.style.cursor = '';
    s.onExit?.();
    this.onChange(false);
  }

  /** Call after the player has placed the camera: blends it toward the close-up. */
  apply(dt: number): void {
    const s = this.shot;
    if (!s) return;
    this.k = Math.max(0, Math.min(1, this.k + (this.leaving ? -dt / 0.45 : dt / 0.6)));
    if (this.leaving && this.k <= 0) {
      this.lamp.intensity = 0;
      this.shot = null;
      this.leaving = false;
      s.onExit?.();
      this.onChange(false);
      return;
    }
    if (!this.leaving) s.update?.(dt);
    const e = ease(this.k);
    this.fromPos.copy(this.camera.position);
    this.fromQuat.copy(this.camera.quaternion);
    this.m.lookAt(s.eye, s.look, THREE.Object3D.DEFAULT_UP);
    this.toQuat.setFromRotationMatrix(this.m);
    this.camera.position.lerpVectors(this.fromPos, s.eye, e);
    this.camera.quaternion.slerpQuaternions(this.fromQuat, this.toQuat, e);
    const fov = THREE.MathUtils.lerp(this.camera.fov, s.fov ?? 40, e);
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
    // the torch comes up beside the face as she leans in
    this.side.set(0.09, 0.06, 0.05).applyQuaternion(this.camera.quaternion);
    this.lamp.position.copy(this.camera.position).add(this.side);
    this.lamp.intensity = e * 1.4 * (s.light ?? 1);
  }

  private pick(e: PointerEvent): Hot | null {
    const s = this.shot;
    if (!s) return null;
    const r = this.canvas.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    const live = s.hots.filter((h) => h.enabled?.() ?? true);
    const hits = this.ray.intersectObjects(
      live.map((h) => h.obj),
      true,
    );
    const first = hits[0];
    if (!first) return null;
    return live.find((h) => {
      let o: THREE.Object3D | null = first.object;
      while (o) {
        if (o === h.obj) return true;
        o = o.parent;
      }
      return false;
    }) ?? null;
  }

  private setHover(h: Hot | null): void {
    if (h === this.hovered) return;
    this.hovered?.hover?.(false);
    this.hovered = h;
    h?.hover?.(true);
    this.canvas.style.cursor = h ? 'pointer' : this.shot?.dragAnywhere ? 'ew-resize' : '';
    document.body.classList.toggle('hot', !!h); // the menu cursor opens into a ring (src/ui/Cursor.ts)
  }

  private pointerDown(e: PointerEvent): void {
    if (!this.settled) return;
    const h = this.pick(e);
    this.pressAt = { x: e.clientX, y: e.clientY, t: performance.now() };
    this.last = { x: e.clientX, y: e.clientY };
    this.moved = 0;
    this.held = h ?? this.shot?.dragAnywhere ?? null;
    if (h) h.down?.();
  }

  private pointerMove(e: PointerEvent): void {
    if (!this.shot || this.leaving) return;
    if (this.pressAt) {
      const dx = (e.clientX - this.last.x) / Math.max(1, this.canvas.clientHeight);
      const dy = (e.clientY - this.last.y) / Math.max(1, this.canvas.clientHeight);
      this.last = { x: e.clientX, y: e.clientY };
      this.moved += Math.abs(dx) + Math.abs(dy);
      this.held?.drag?.(dx, dy);
      return;
    }
    if (e.pointerType === 'mouse' && this.settled) this.setHover(this.pick(e));
  }

  private pointerUp(e: PointerEvent): void {
    if (!this.pressAt) return;
    const wasHot = this.held && this.held !== this.shot?.dragAnywhere ? this.held : null;
    const dragged = this.moved > 0.02;
    this.held?.up?.();
    this.held = null;
    this.pressAt = null;
    // a tap on nothing steps back
    if (!wasHot && !dragged && this.shot && !this.pick(e)) this.exit();
  }

  private release(): void {
    this.held?.up?.();
    this.held = null;
    this.pressAt = null;
    for (const code of this.keysDown) this.shot?.key?.(code, false);
    this.keysDown.clear();
  }
}
