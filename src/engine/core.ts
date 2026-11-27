import tuningJson from '../data/tuning.json';
import stringsEn from '../data/strings.en.json';

/** Every system that owns GPU, audio, DOM or physics resources implements this. */
export interface Disposable {
  dispose(): void;
}

/** All gameplay numbers live in data/tuning.json. Code reads them only from here. */
export const TUNING = tuningJson;
export type Tuning = typeof tuningJson;

export type StringKey = keyof typeof stringsEn;
let strings: Record<string, string> = stringsEn;

/** Swap the string table (for future languages). */
export function setStrings(table: Record<string, string>): void {
  strings = table;
}

export function t(key: StringKey): string {
  return strings[key] ?? key;
}

/** Frame-rate independent exponential approach of `current` toward `target`. */
export function damp(current: number, target: number, rate: number, dt: number): number {
  return target + (current - target) * Math.exp(-rate * dt);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
