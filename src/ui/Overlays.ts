import { t, type Disposable } from '../engine/core';

const el = (cls: string, parent: HTMLElement, tag = 'div', text = ''): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  parent.append(e);
  return e;
};

export interface SubtitleLine {
  speaker: string;
  text: string;
  seconds: number;
  /** blank time before this line appears */
  delay?: number;
}

/**
 * Screens that sit over the game: the note reader, tape
 * subtitles, the current objective, and the chapter card. While a modal one
 * (a note's transcript) is open the game should stop taking movement input;
 * `modalOpen` says so.
 */
export class Overlays implements Disposable {
  private readonly root: HTMLElement;
  private readonly objective: HTMLElement;
  private readonly subs: HTMLElement;
  private readonly subSpeaker: HTMLElement;
  private readonly subText: HTMLElement;
  private readonly reader: HTMLElement;
  private readonly readerTitle: HTMLElement;
  private readonly readerBody: HTMLElement;
  private readonly card: HTMLElement;
  private readonly gate: HTMLElement;
  private readonly gateTitle: HTMLElement;
  private readonly gateSub: HTMLElement;
  private onGate: (() => void) | null = null;
  private readonly cardTitle: HTMLElement;
  private readonly cardSub: HTMLElement;
  private queue: SubtitleLine[] = [];
  private lineLeft = 0;
  private onClose: (() => void) | null = null;
  private onTapeEnd: (() => void) | null = null;
  private tapeLine: SubtitleLine | null = null;
  private say: { speaker: string; text: string } | null = null;
  private sayLeft = 0;
  private readonly bars: HTMLElement;
  private titleTimer = 0;
  private readonly title: HTMLElement;
  private readonly fadeLayer: HTMLElement;
  private readonly captionEl: HTMLElement;
  private captionTimer = 0;
  private readonly skip: HTMLElement;
  private readonly inspectBar: HTMLElement;
  private readonly transcriptBtn: HTMLButtonElement;
  private inspectHandlers: { transcript: () => void; close: () => void } | null = null;

  constructor(parent: HTMLElement) {
    this.root = el('ov', parent);
    this.fadeLayer = el('ov-fade', this.root); // under everything else here, so captions show over black
    this.bars = el('ov-bars', this.root);
    el('ov-bar top', this.bars);
    el('ov-bar bottom', this.bars);
    this.title = el('ov-title', this.root, 'div', 'DEAD AIR');
    this.captionEl = el('ov-caption', this.root);
    this.skip = el('ov-skip', this.root, 'div', t('hud.holdToSkip'));
    this.skip.hidden = true;
    this.inspectBar = el('ov-inspect', this.root);
    this.transcriptBtn = el('ov-inspect-btn', this.inspectBar, 'button', t('ui.transcript')) as HTMLButtonElement;
    const putDown = el('ov-inspect-btn', this.inspectBar, 'button', t('ui.putDown')) as HTMLButtonElement;
    this.transcriptBtn.addEventListener('click', () => this.inspectHandlers?.transcript());
    putDown.addEventListener('click', () => this.inspectHandlers?.close());
    this.inspectBar.hidden = true;
    this.objective = el('ov-objective', this.root);
    this.subs = el('ov-subs', this.root);
    this.subSpeaker = el('ov-subs-speaker', this.subs, 'span');
    this.subText = el('ov-subs-text', this.subs, 'span');
    this.subs.hidden = true;

    this.reader = el('ov-modal ov-reader', this.root);
    const page = el('ov-page', this.reader);
    this.readerTitle = el('ov-page-title', page);
    this.readerBody = el('ov-page-body', page);
    const close = el('ov-btn', page, 'button', t('ui.close')) as HTMLButtonElement;
    close.addEventListener('click', () => this.closeModal());
    this.reader.hidden = true;

    // between chapters: the next chapter's title, and a tap to begin (which also lets the audio start)
    this.gate = el('ov-gate', this.root);
    this.gateTitle = el('ov-card-title', this.gate);
    this.gateSub = el('ov-card-sub', this.gate);
    const go = el('ov-btn ov-gate-btn', this.gate, 'button', t('ui.begin')) as HTMLButtonElement;
    go.addEventListener('click', () => {
      this.gate.hidden = true;
      const cb = this.onGate;
      this.onGate = null;
      cb?.();
    });
    this.gate.hidden = true;

    this.card = el('ov-card', this.root);
    this.cardTitle = el('ov-card-title', this.card);
    this.cardSub = el('ov-card-sub', this.card);
    this.card.hidden = true;
  }

  get modalOpen(): boolean {
    return !this.reader.hidden || !this.gate.hidden;
  }

  /** the objective line as it stands (the pause screen repeats it) */
  get objectiveText(): string {
    return this.objective.textContent ?? '';
  }

  get tapePlaying(): boolean {
    return this.queue.length > 0 || this.lineLeft > 0;
  }

  /** Buttons while a note is held up: show its text (accessibility) and put it down. */
  setInspect(handlers: { transcript: (() => void) | null; close: () => void } | null): void {
    this.inspectHandlers = handlers ? { transcript: handlers.transcript ?? (() => undefined), close: handlers.close } : null;
    this.inspectBar.hidden = !handlers;
    this.transcriptBtn.hidden = !handlers?.transcript;
  }

  /** Corner hint while a cinematic that has been seen before can be skipped. */
  setSkipHint(on: boolean): void {
    if (this.skip.hidden === on) this.skip.hidden = !on;
  }

  /** Cinematic bars top and bottom. */
  setLetterbox(on: boolean): void {
    this.bars.classList.toggle('on', on);
  }

  /**
   * Words over the picture (or over black) in a film's opening: centred, quiet, fading in and
   * out. A line starting with "^" is set small and spaced, for places and dates.
   */
  caption(lines: string[], seconds: number): void {
    this.captionEl.replaceChildren(
      ...lines.map((l) => el(l.startsWith('^') ? 'ov-caption-line small' : 'ov-caption-line', this.captionEl, 'div', l.replace(/^\^/, ''))),
    );
    this.captionTimer = seconds;
    requestAnimationFrame(() => this.captionEl.classList.add('show'));
  }

  /** Black over the picture, for cinematics (the HUD's own fade is hidden with the HUD). */
  setFade(amount: number): void {
    const v = amount.toFixed(3);
    if (this.fadeLayer.style.opacity !== v) this.fadeLayer.style.opacity = v;
  }

  /** The game's title, faded in over the picture for a few seconds. */
  flashTitle(seconds = 3.2): void {
    this.titleTimer = seconds;
    this.title.classList.add('show');
  }

  /** Someone speaking in the world (not on tape). Shown over any tape line. Empty speaker = plain text. */
  speak(speaker: string, text: string, seconds: number): void {
    this.say = { speaker, text };
    this.sayLeft = seconds;
    this.render();
  }

  /** Subtitle text size (accessibility). */
  setSubtitleScale(scale: number): void {
    this.subs.style.fontSize = `${Math.round(15 * scale)}px`;
  }

  setObjective(text: string): void {
    if (this.objective.textContent !== text) this.objective.textContent = text;
    this.objective.hidden = !text;
  }

  showNote(title: string, body: string, onClose?: () => void): void {
    this.readerTitle.textContent = title;
    this.readerBody.textContent = body;
    this.reader.hidden = false;
    this.onClose = onClose ?? null;
  }

  /** The between-chapters title over black; `onGo` runs when the player taps Begin. */
  showGate(title: string, sub: string, onGo: () => void): void {
    this.gateTitle.textContent = title;
    this.gateSub.textContent = sub;
    this.onGate = onGo;
    this.gate.hidden = false;
  }

  closeModal(): void {
    if (!this.modalOpen || !this.gate.hidden) return;
    this.reader.hidden = true;
    const cb = this.onClose;
    this.onClose = null;
    cb?.();
  }

  /** Play a tape as timed subtitles. Calling it again replaces the tape. */
  playTape(lines: SubtitleLine[], onEnd?: () => void): void {
    this.queue = lines.map((l) => ({ ...l }));
    this.lineLeft = 0;
    this.onTapeEnd = onEnd ?? null;
  }

  stopTape(): void {
    this.queue = [];
    this.lineLeft = 0;
    this.tapeLine = null;
    this.onTapeEnd = null;
    this.render();
  }

  showCard(title: string, sub: string): void {
    this.cardTitle.textContent = title;
    this.cardSub.textContent = sub;
    this.card.hidden = false;
    requestAnimationFrame(() => this.card.classList.add('show'));
  }

  hideCard(): void {
    this.card.classList.remove('show');
    this.card.hidden = true;
  }

  update(frameDt: number): void {
    if (this.captionTimer > 0) {
      this.captionTimer -= frameDt;
      if (this.captionTimer <= 0) this.captionEl.classList.remove('show');
    }
    if (this.titleTimer > 0) {
      this.titleTimer -= frameDt;
      if (this.titleTimer <= 0) this.title.classList.remove('show');
    }
    if (this.sayLeft > 0) {
      this.sayLeft -= frameDt;
      if (this.sayLeft <= 0) this.say = null;
    }
    if (this.lineLeft > 0) {
      this.lineLeft -= frameDt;
      if (this.lineLeft <= 0) {
        this.tapeLine = null;
        if (this.queue.length === 0) {
          const cb = this.onTapeEnd;
          this.onTapeEnd = null;
          cb?.();
        }
      }
    } else if (this.queue.length) {
      const next = this.queue[0]!;
      if ((next.delay ?? 0) > 0) next.delay = (next.delay ?? 0) - frameDt;
      else {
        this.queue.shift();
        this.tapeLine = next;
        this.lineLeft = next.seconds;
      }
    }
    this.render();
  }

  private render(): void {
    const say = this.say;
    const tape = this.tapeLine;
    const speaker = say ? (say.speaker ? `${say.speaker}: ` : '') : tape?.speaker ? `${tape.speaker} (tape): ` : '';
    const text = say ? say.text : tape ? tape.text : '';
    if (this.subSpeaker.textContent !== speaker) this.subSpeaker.textContent = speaker;
    if (this.subText.textContent !== text) this.subText.textContent = text;
    this.subs.hidden = !text;
  }

  dispose(): void {
    this.root.remove();
  }


}
