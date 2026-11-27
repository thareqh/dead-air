import { t, TUNING, type Disposable, type StringKey } from '../engine/core';

const el = (cls: string, parent: HTMLElement, tag = 'div'): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  parent.append(e);
  return e;
};

/** Human-readable name for an item id such as "fuse15" or "tape:T04". */
export function itemLabel(item: string): string {
  const whole = `item.${item}` as StringKey;
  if (t(whole) !== whole) return t(whole); // a named item ('key:lift' → "Service lift key")
  const [kind, detail] = item.split(':');
  const key = `item.${kind}` as StringKey;
  const name = t(key);
  return detail ? `${name === key ? kind : name} ${detail}` : name === key ? item : name;
}

/**
 * In-game HUD: interaction prompt, inventory, flashlight charge, noise
 * indicator, recorder meter, breath bar, toasts, and the locker-slit overlay.
 * Everything is DOM so it stays crisp at any render scale.
 */
export class Hud implements Disposable {
  private readonly root: HTMLElement;
  private readonly prompt: HTMLElement;
  private readonly dot: HTMLElement;
  private readonly inv: HTMLElement;
  private readonly light: HTMLElement;
  private readonly lightFill: HTMLElement;
  private readonly lightLabel: HTMLElement;
  private readonly noise: HTMLElement;
  private readonly rec: HTMLElement;
  private readonly recNeedle: HTMLElement;
  private readonly recFill: HTMLElement;
  private readonly breath: HTMLElement;
  private readonly breathFill: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly slits: HTMLElement;
  private readonly fade: HTMLElement;
  private toastTimer = 0;
  private invKey = '';

  constructor(parent: HTMLElement) {
    this.root = el('hud', parent);
    this.slits = el('hud-slits', this.root);
    this.dot = el('hud-dot', this.root);
    this.prompt = el('hud-prompt', this.root);
    this.inv = el('hud-inv', this.root);
    this.light = el('hud-light', this.root);
    this.lightFill = el('hud-light-fill', this.light);
    this.lightLabel = el('hud-light-label', this.root);
    this.noise = el('hud-noise', this.root);
    this.rec = el('hud-rec', this.root);
    el('hud-rec-title', this.rec).textContent = t('hud.signal');
    const arc = el('hud-rec-arc', this.rec);
    this.recNeedle = el('hud-rec-needle', arc);
    this.recFill = el('hud-rec-fill', el('hud-rec-bar', this.rec));
    this.breath = el('hud-breath', this.root);
    this.breathFill = el('hud-breath-fill', this.breath);
    this.toastEl = el('hud-toast', this.root);
    this.fade = el('hud-fade', this.root);
    this.setInventory([]);
    this.setPrompt(null);
    this.setRecorder(0, 0, 0);
    this.setBreath(false, 1, false);
  }

  setVisible(visible: boolean): void {
    this.root.hidden = !visible;
  }

  setPrompt(text: string | null): void {
    if (this.prompt.textContent !== (text ?? '')) this.prompt.textContent = text ?? '';
    this.prompt.hidden = !text;
    this.dot.classList.toggle('active', !!text);
  }

  setInventory(items: readonly string[]): void {
    const key = items.join('|');
    if (key === this.invKey && this.inv.childElementCount) return;
    this.invKey = key;
    this.inv.replaceChildren();
    for (let i = 0; i < TUNING.player.inventory.slots; i++) {
      const slot = el('hud-slot', this.inv);
      const item = items[i];
      if (item) {
        slot.classList.add('full');
        slot.textContent = itemLabel(item);
      }
    }
    this.inv.classList.toggle('empty', items.length === 0);
  }

  /** @param fraction charge left 0..1  @param wind crank progress 0..1 (0 when not winding) */
  setLight(fraction: number, wind: number, on: boolean): void {
    this.lightFill.style.transform = `scaleX(${Math.max(0, Math.min(1, wind > 0 ? wind : fraction)).toFixed(3)})`;
    this.light.classList.toggle('low', wind === 0 && fraction < TUNING.flashlight.dimLastSeconds / TUNING.flashlight.chargeSeconds);
    this.light.classList.toggle('winding', wind > 0);
    this.light.classList.toggle('off', !on && wind === 0);
    const label = wind > 0 ? t('hud.winding') : fraction <= 0 ? t('hud.flashlightDead') : '';
    if (this.lightLabel.textContent !== label) this.lightLabel.textContent = label;
  }

  /** Visual noise indicator (also an accessibility aid): how far your last sound carried. */
  setNoise(radius: number): void {
    const f = Math.min(1, radius / TUNING.noise.radius.doorSlam);
    this.noise.style.transform = `translateX(-50%) scaleX(${f.toFixed(3)})`;
    this.noise.style.opacity = f > 0.01 ? String(0.25 + f * 0.6) : '0';
    this.noise.classList.toggle('loud', radius >= TUNING.noise.radius.doorNormal);
  }

  /**
   * @param raised 0..1 how far the microphone is up
   * @param bearing radians: 0 ahead, positive to the right, beyond +-PI/2 is behind
   * @param intensity 0..1
   */
  setRecorder(raised: number, bearing: number, intensity: number): void {
    this.rec.style.opacity = raised.toFixed(2);
    this.rec.hidden = raised < 0.02;
    const clamped = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, bearing));
    this.recNeedle.style.transform = `rotate(${((clamped * 180) / Math.PI).toFixed(1)}deg)`;
    this.recNeedle.classList.toggle('behind', Math.abs(bearing) > Math.PI / 2);
    this.recFill.style.transform = `scaleX(${intensity.toFixed(3)})`;
  }

  setBreath(visible: boolean, fraction: number, holding: boolean): void {
    this.breath.hidden = !visible;
    this.breathFill.style.transform = `scaleX(${Math.max(0, fraction).toFixed(3)})`;
    this.breath.classList.toggle('holding', holding);
  }

  /** 0 = normal view, 1 = looking out through locker vents */
  setHidden(amount: number): void {
    this.slits.style.opacity = amount.toFixed(2);
  }

  /** 0 = clear, 1 = black (death, checkpoint reload) */
  setFade(amount: number): void {
    this.fade.style.opacity = amount.toFixed(2);
  }

  toast(text: string, seconds = 2.6): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    this.toastTimer = seconds;
  }

  update(frameDt: number): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= frameDt;
      if (this.toastTimer <= 0) this.toastEl.classList.remove('show');
    }
  }

  dispose(): void {
    this.root.remove();
  }
}
