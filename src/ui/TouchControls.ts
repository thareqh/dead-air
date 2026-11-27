import layoutJson from '../data/touchLayout.json';
import { t, TUNING, type Disposable, type StringKey } from '../engine/core';
import type { Action, Input } from '../engine/Input';
import type { Settings } from '../engine/Settings';

const T = TUNING.input.touch;

interface ButtonDef {
  action: string;
  label: string;
  right: number;
  bottom: number;
  size: number;
  mode: string;
}

/**
 * On-screen controls: floating joystick on the left, drag-to-look on the
 * right, action buttons bottom right. Built on pointer events, so a mouse can
 * drive it too when testing on desktop with ?touch=1.
 */
export class TouchControls implements Disposable {
  readonly root: HTMLDivElement;
  private readonly stickBase: HTMLDivElement;
  private readonly stickKnob: HTMLDivElement;
  private stickId: number | null = null;
  private stickOrigin = { x: 0, y: 0 };
  private lookId: number | null = null;
  private lookLast = { x: 0, y: 0 };
  private readonly abort = new AbortController();

  constructor(
    parent: HTMLElement,
    private readonly input: Input,
    settings: Settings,
  ) {
    const signal = this.abort.signal;
    this.root = document.createElement('div');
    this.root.className = 'touch';
    this.root.style.setProperty('--touch-opacity', String(settings.data.touchOpacity));

    const moveZone = document.createElement('div');
    moveZone.className = 'touch-zone touch-move';
    moveZone.style.width = `${layoutJson.lookZoneStart * 100}%`;
    const lookZone = document.createElement('div');
    lookZone.className = 'touch-zone touch-look';
    lookZone.style.left = `${layoutJson.lookZoneStart * 100}%`;

    this.stickBase = document.createElement('div');
    this.stickBase.className = 'stick-base';
    this.stickBase.style.width = this.stickBase.style.height = `${T.joystickRadius * 2}px`;
    this.stickKnob = document.createElement('div');
    this.stickKnob.className = 'stick-knob';
    this.stickBase.append(this.stickKnob);
    this.stickBase.hidden = true;

    this.root.append(moveZone, lookZone, this.stickBase);

    // --- joystick ---
    moveZone.addEventListener(
      'pointerdown',
      (e) => {
        if (this.stickId !== null) return;
        this.stickId = e.pointerId;
        moveZone.setPointerCapture(e.pointerId);
        this.stickOrigin = { x: e.clientX, y: e.clientY };
        this.stickBase.hidden = false;
        this.stickBase.style.left = `${e.clientX - T.joystickRadius}px`;
        this.stickBase.style.top = `${e.clientY - T.joystickRadius}px`;
        this.updateStick(e.clientX, e.clientY);
      },
      { signal },
    );
    moveZone.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId === this.stickId) this.updateStick(e.clientX, e.clientY);
      },
      { signal },
    );
    const endStick = (e: PointerEvent): void => {
      if (e.pointerId !== this.stickId) return;
      this.stickId = null;
      this.stickBase.hidden = true;
      this.input.setMove('touch', 0, 0);
      this.input.setAction('touch', 'sprint', false);
    };
    moveZone.addEventListener('pointerup', endStick, { signal });
    moveZone.addEventListener('pointercancel', endStick, { signal });

    // --- look ---
    lookZone.addEventListener(
      'pointerdown',
      (e) => {
        if (this.lookId !== null) return;
        this.lookId = e.pointerId;
        lookZone.setPointerCapture(e.pointerId);
        this.lookLast = { x: e.clientX, y: e.clientY };
      },
      { signal },
    );
    lookZone.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== this.lookId) return;
        const dx = e.clientX - this.lookLast.x;
        const dy = e.clientY - this.lookLast.y;
        this.lookLast = { x: e.clientX, y: e.clientY };
        this.input.addLook(dx * TUNING.input.touchRadPerPx, dy * TUNING.input.touchRadPerPx);
      },
      { signal },
    );
    const endLook = (e: PointerEvent): void => {
      if (e.pointerId === this.lookId) this.lookId = null;
    };
    lookZone.addEventListener('pointerup', endLook, { signal });
    lookZone.addEventListener('pointercancel', endLook, { signal });

    // --- buttons ---
    for (const def of layoutJson.buttons as ButtonDef[]) this.addButton(def, signal);

    // Stop long-press menus and text selection on the overlay.
    this.root.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    parent.append(this.root);
  }

  /** Add an extra button (used for the debug perf toggle). */
  addButton(def: ButtonDef & { top?: number }, signal: AbortSignal = this.abort.signal): HTMLButtonElement {
    const size = Math.max(def.size, T.minButtonPx);
    const action = def.action as Action;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'touch-btn';
    b.dataset.action = def.action;
    b.textContent = t(def.label as StringKey);
    b.style.width = b.style.height = `${size}px`;
    b.style.right = `calc(${def.right}px + env(safe-area-inset-right, 0px))`;
    if (def.top !== undefined) b.style.top = `calc(${def.top}px + env(safe-area-inset-top, 0px))`;
    else b.style.bottom = `calc(${def.bottom}px + env(safe-area-inset-bottom, 0px))`;

    const release = (): void => {
      b.classList.remove('down');
      this.input.setAction('touch', action, false);
    };
    b.addEventListener(
      'pointerdown',
      (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        b.classList.add('down');
        this.input.setAction('touch', action, true);
      },
      { signal },
    );
    b.addEventListener('pointerup', release, { signal });
    b.addEventListener('pointercancel', release, { signal });
    this.root.append(b);
    return b;
  }

  setVisible(visible: boolean): void {
    this.root.hidden = !visible;
  }

  dispose(): void {
    this.abort.abort();
    this.input.setMove('touch', 0, 0);
    this.root.remove();
  }

  private updateStick(px: number, py: number): void {
    let dx = (px - this.stickOrigin.x) / T.joystickRadius;
    let dy = (py - this.stickOrigin.y) / T.joystickRadius;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    this.stickKnob.style.transform = `translate(${dx * T.joystickRadius}px, ${dy * T.joystickRadius}px)`;
    // Screen up (negative y) is forward.
    this.input.setMove('touch', dx, -dy);
    // Pushing to the rim sprints.
    this.input.setAction('touch', 'sprint', Math.min(len, 1) >= T.sprintEdge && -dy > 0.3);
    this.stickBase.classList.toggle('sprint', this.input.isHeld('sprint'));
  }
}
