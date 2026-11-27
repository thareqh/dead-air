/**
 * Cinematic sequencer: plays timelines of steps defined in JSON
 * (src/data/sequences.json). The camera never leaves the player's body;
 * sequences take partial control (input, a forced look, letterbox, slow
 * motion) and give it back.
 *
 * Pure logic: the game supplies a host that actually moves the camera,
 * plays sounds and so on. Sequences become skippable once seen; skipping
 * still runs every step marked `essential` (state changes the story depends
 * on, such as the lights dying or the creature appearing) and always ends
 * with control restored.
 */

export type InputMode = 'full' | 'lookOnly' | 'none';

export type Step =
  | { t: number; do: 'input'; mode: InputMode; essential?: boolean }
  | { t: number; do: 'letterbox'; on: boolean; essential?: boolean }
  | { t: number; do: 'look'; target: string; dur: number; essential?: boolean }
  | { t: number; do: 'subtitle'; speaker: string; text: string; dur: number; essential?: boolean }
  | { t: number; do: 'voice'; id: string; at?: string; essential?: boolean }
  | { t: number; do: 'sound'; id: string; at?: string; gain?: number; essential?: boolean }
  | { t: number; do: 'fade'; to: number; dur: number; essential?: boolean }
  | { t: number; do: 'timescale'; to: number; dur: number; essential?: boolean }
  | { t: number; do: 'shake'; amount: number; dur: number; essential?: boolean }
  | { t: number; do: 'event'; name: string; arg?: string | number; essential?: boolean };

export interface SequenceDef {
  id: string;
  /** may be skipped once it has been seen */
  skippable?: boolean;
  /** may be skipped even the first time (the long opening film) */
  skipAnytime?: boolean;
  steps: Step[];
}

export interface SequenceHost {
  setInput(mode: InputMode): void;
  setLetterbox(on: boolean): void;
  /** turn the view toward a named point over `dur` seconds */
  lookAt(target: string, dur: number): void;
  subtitle(speaker: string, text: string, dur: number): void;
  voice(id: string, at?: string): void;
  sound(id: string, at?: string, gain?: number): void;
  fade(to: number, dur: number): void;
  timescale(to: number, dur: number): void;
  shake(amount: number, dur: number): void;
  event(name: string, arg?: string | number): void;
}

export class Sequencer {
  /** ids of sequences the player has watched to the end or skipped */
  readonly seen = new Set<string>();
  private current: SequenceDef | null = null;
  private steps: Step[] = [];
  private next = 0;
  private time = 0;
  private onDone: (() => void) | null = null;

  constructor(
    private readonly defs: Record<string, SequenceDef>,
    private readonly host: SequenceHost,
  ) {}

  get playing(): string | null {
    return this.current?.id ?? null;
  }

  get canSkip(): boolean {
    const c = this.current;
    return !!c && !!c.skippable && (!!c.skipAnytime || this.seen.has(c.id));
  }

  /** Start a sequence. Returns false if it does not exist or another one is playing. */
  play(id: string, onDone?: () => void): boolean {
    const def = this.defs[id];
    if (!def || this.current) return false;
    this.current = def;
    this.steps = [...def.steps].sort((a, b) => a.t - b.t);
    this.next = 0;
    this.time = 0;
    this.onDone = onDone ?? null;
    this.update(0); // steps at t = 0 happen immediately
    return true;
  }

  update(dt: number): void {
    if (!this.current) return;
    this.time += dt;
    while (this.next < this.steps.length && this.steps[this.next]!.t <= this.time + 1e-9) {
      this.run(this.steps[this.next]!);
      this.next++;
    }
    if (this.next >= this.steps.length) this.finish();
  }

  /** Jump to the end: essential steps still run, cosmetic ones are dropped. */
  skip(): boolean {
    if (!this.canSkip) return false;
    for (; this.next < this.steps.length; this.next++) {
      const s = this.steps[this.next]!;
      if (s.essential) this.run(s);
    }
    this.finish();
    return true;
  }

  /** Abandon whatever is playing without running anything else (death, reload). */
  cancel(): void {
    if (!this.current) return;
    this.current = null;
    this.onDone = null;
    this.restore();
  }

  private finish(): void {
    const def = this.current;
    if (!def) return;
    this.seen.add(def.id);
    this.current = null;
    this.restore();
    const cb = this.onDone;
    this.onDone = null;
    cb?.();
  }

  /** Whatever a sequence did to the controls and the frame, it gives back. */
  private restore(): void {
    this.host.setInput('full');
    this.host.setLetterbox(false);
    this.host.timescale(1, 0.4);
  }

  private run(s: Step): void {
    const h = this.host;
    switch (s.do) {
      case 'input':
        h.setInput(s.mode);
        break;
      case 'letterbox':
        h.setLetterbox(s.on);
        break;
      case 'look':
        h.lookAt(s.target, s.dur);
        break;
      case 'subtitle':
        h.subtitle(s.speaker, s.text, s.dur);
        break;
      case 'voice':
        h.voice(s.id, s.at);
        break;
      case 'sound':
        h.sound(s.id, s.at, s.gain);
        break;
      case 'fade':
        h.fade(s.to, s.dur);
        break;
      case 'timescale':
        h.timescale(s.to, s.dur);
        break;
      case 'shake':
        h.shake(s.amount, s.dur);
        break;
      case 'event':
        h.event(s.name, s.arg);
        break;
    }
  }
}
