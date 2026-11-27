import { clamp, TUNING, type Disposable } from './core';
import type { EventBus } from './EventBus';
import type { Settings } from './Settings';

export type Action =
  | 'interact'
  | 'crouch'
  | 'flashlight'
  | 'recorder'
  | 'peekLeft'
  | 'peekRight'
  | 'sprint'
  | 'holdBreath'
  | 'pause'
  | 'debug';

export type InputSource = 'kbm' | 'touch' | 'pad';

const KEY_ACTIONS: Record<string, Action> = {
  KeyE: 'interact',
  KeyC: 'crouch',
  ControlLeft: 'crouch',
  KeyF: 'flashlight',
  KeyR: 'recorder',
  KeyZ: 'peekLeft',
  KeyX: 'peekRight',
  ShiftLeft: 'sprint',
  ShiftRight: 'sprint',
  Space: 'holdBreath',
  Escape: 'pause',
  F3: 'debug',
};

// Standard gamepad mapping button indices.
const PAD_ACTIONS: Array<[number, Action]> = [
  [0, 'interact'],
  [1, 'crouch'],
  [3, 'flashlight'],
  [2, 'recorder'],
  [4, 'peekLeft'],
  [5, 'peekRight'],
  [7, 'sprint'],
  [10, 'sprint'],
  [6, 'holdBreath'],
  [9, 'pause'],
];

const IN = TUNING.input;

/**
 * One place that merges keyboard/mouse, touch and gamepad into game actions.
 * Gameplay reads actions and axes; it never looks at raw devices.
 */
export class Input implements Disposable {
  private held = new Map<Action, Set<InputSource>>();
  private pressed = new Set<Action>();
  private moves: Record<InputSource, { x: number; y: number }> = {
    kbm: { x: 0, y: 0 },
    touch: { x: 0, y: 0 },
    pad: { x: 0, y: 0 },
  };
  private keys = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private device: InputSource = 'kbm';
  /** When false (touch UI active) clicking the canvas does not grab the mouse. */
  pointerLockEnabled = true;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly settings: Settings,
    private readonly bus: EventBus,
  ) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('click', this.onCanvasClick);
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  get lastDevice(): InputSource {
    return this.device;
  }

  // ---- action API -------------------------------------------------------

  setAction(source: InputSource, action: Action, down: boolean): void {
    let set = this.held.get(action);
    if (!set) {
      set = new Set();
      this.held.set(action, set);
    }
    if (down) {
      if (set.size === 0) this.pressed.add(action);
      set.add(source);
      this.noteDevice(source);
    } else {
      set.delete(source);
    }
  }

  isHeld(action: Action): boolean {
    return (this.held.get(action)?.size ?? 0) > 0;
  }

  /** True once per press. Consuming makes it safe with 0 or 2 sim steps per frame. */
  consumePressed(action: Action): boolean {
    return this.pressed.delete(action);
  }

  // ---- axes -------------------------------------------------------------

  setMove(source: InputSource, x: number, y: number): void {
    this.moves[source].x = x;
    this.moves[source].y = y;
    if (x !== 0 || y !== 0) this.noteDevice(source);
  }

  /** Combined move vector, x = strafe right, y = forward, length <= 1. */
  getMove(out: { x: number; y: number }): void {
    let x = 0;
    let y = 0;
    for (const m of Object.values(this.moves)) {
      x += m.x;
      y += m.y;
    }
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    out.x = x;
    out.y = y;
  }

  /** Add look rotation in radians (already device-scaled, before user sensitivity). */
  addLook(dxRad: number, dyRad: number): void {
    const s = this.settings.data;
    this.lookX += dxRad * s.sensX;
    this.lookY += dyRad * s.sensY * (s.invertY ? -1 : 1);
  }

  consumeLook(out: { x: number; y: number }): void {
    out.x = this.lookX;
    out.y = this.lookY;
    this.lookX = 0;
    this.lookY = 0;
  }

  // ---- per-frame polling (gamepad) ---------------------------------------

  poll(frameDt: number): void {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    let pad: Gamepad | null = null;
    for (const p of pads) {
      if (p && p.connected && p.mapping === 'standard') {
        pad = p;
        break;
      }
    }
    if (!pad) {
      this.setMove('pad', 0, 0);
      return;
    }
    const dz = (v: number | undefined): number => {
      const a = Math.abs(v ?? 0);
      if (a < IN.gamepadDeadzone) return 0;
      return (Math.sign(v ?? 0) * (a - IN.gamepadDeadzone)) / (1 - IN.gamepadDeadzone);
    };
    this.setMove('pad', dz(pad.axes[0]), -dz(pad.axes[1]));
    const lx = dz(pad.axes[2]);
    const ly = dz(pad.axes[3]);
    if (lx !== 0 || ly !== 0) {
      this.addLook(lx * IN.gamepadRadPerSec * frameDt, ly * IN.gamepadRadPerSec * frameDt);
      this.noteDevice('pad');
    }
    for (const [index, action] of PAD_ACTIONS) {
      const down = pad.buttons[index]?.pressed ?? false;
      const wasDown = this.held.get(action)?.has('pad') ?? false;
      if (down !== wasDown) this.setAction('pad', action, down);
    }
  }

  releaseAll(): void {
    this.held.clear();
    this.pressed.clear();
    this.keys.clear();
    for (const m of Object.values(this.moves)) {
      m.x = 0;
      m.y = 0;
    }
    this.lookX = 0;
    this.lookY = 0;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('click', this.onCanvasClick);
  }

  // ---- internals ----------------------------------------------------------

  private noteDevice(source: InputSource): void {
    if (source === this.device) return;
    this.device = source;
    this.bus.emit('input:device', { device: source });
  }

  private refreshKeyboardMove(): void {
    const k = this.keys;
    const x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    this.setMove('kbm', x, y);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    this.keys.add(e.code);
    this.refreshKeyboardMove();
    const action = KEY_ACTIONS[e.code];
    if (action) {
      this.setAction('kbm', action, true);
      if (e.code !== 'Escape') e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    this.refreshKeyboardMove();
    const action = KEY_ACTIONS[e.code];
    if (action) this.setAction('kbm', action, false);
  };

  private onBlur = (): void => this.releaseAll();

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.pointerLocked) return;
    // Some browsers emit a huge first delta after locking; ignore outliers.
    const dx = clamp(e.movementX, -200, 200);
    const dy = clamp(e.movementY, -200, 200);
    this.addLook(dx * IN.mouseRadPerPx, dy * IN.mouseRadPerPx);
    this.noteDevice('kbm');
  };

  private onCanvasClick = (): void => {
    if (!this.pointerLockEnabled || this.pointerLocked) return;
    // Can reject if the user just pressed Escape; that is fine, they click again.
    void Promise.resolve(this.canvas.requestPointerLock()).catch(() => undefined);
  };
}
