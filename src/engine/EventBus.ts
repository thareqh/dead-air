import type { QualityName } from './Quality';

/** Typed event map. Systems talk through this, never by calling each other's UI or audio. */
export interface GameEvents {
  'game:pause': { paused: boolean };
  'quality:changed': { name: QualityName };
  'quality:benchmark': { running: boolean };
  'input:device': { device: 'kbm' | 'touch' | 'pad' };
  'player:landed': { speed: number };
  'player:exhausted': { exhausted: boolean };
  /** A psychological event fired by the dread director (for logging and tests). */
  'dread:event': { kind: string };
  /** A footfall. `gait` decides loudness; position is the feet. */
  'player:step': { gait: 'crouch' | 'walk' | 'sprint'; x: number; y: number; z: number };
}

type Handler<T> = (payload: T) => void;

export class EventBus<E extends object = GameEvents> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();

  /** Subscribe. Returns an unsubscribe function. */
  on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as Handler<never>);
    return () => set.delete(handler as Handler<never>);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const h of [...set]) (h as Handler<E[K]>)(payload);
  }

  clear(): void {
    this.handlers.clear();
  }
}
