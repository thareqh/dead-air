import { t, type Disposable, type StringKey } from '../engine/core';
import type { QualityName } from '../engine/Quality';
import type { Settings, SettingsData } from '../engine/Settings';

export interface MenuActions {
  continueGame(): void;
  /** start a chapter from the beginning (the first chapter if none is given) */
  newGame(chapter?: string): void;
  resume(): void;
  restartCheckpoint(): void;
  quitToTitle(): void;
  /** a setting changed; apply it live */
  applySettings(changed: keyof SettingsData): void;
}

export interface ChapterInfo {
  id: string;
  title: string;
  available: boolean;
  note: string;
}

type Screen = 'none' | 'headphones' | 'title' | 'pause' | 'settings' | 'chapters' | 'credits' | 'journal';

const h = (tag: string, cls: string, parent: HTMLElement, text = ''): HTMLElement => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  parent.append(e);
  return e;
};

/**
 * The start screen and the pause screen are plain words on the dark, centred, like the end of a
 * print. Settings, chapters and credits are quiet reading pages over the frozen, out-of-focus game.
 * Links light and take a thin warm underline; nothing has a box. Every target is at least 44 px tall.
 */
export class Menus implements Disposable {
  private readonly root: HTMLElement;
  private screen: Screen = 'none';
  private back: Screen = 'title';
  hasSave = false;
  /** what Continue will resume ("Chapter 2 — The Archive") */
  saveInfo = '';
  /** shown at the top of the pause screen */
  pauseInfo: { chapter: string; objective: string } = { chapter: '', objective: '' };
  /** "What I know": the story so far, in plain words, one paragraph per thing learned */
  journal: string[] = [];
  chapters: ChapterInfo[] = [];
  private confirmTimer = 0;

  constructor(
    parent: HTMLElement,
    private readonly settings: Settings,
    private readonly actions: MenuActions,
  ) {
    this.root = h('div', 'menu', parent);
    this.root.hidden = true;
  }

  get open(): boolean {
    return this.screen !== 'none';
  }

  get current(): Screen {
    return this.screen;
  }

  show(screen: Screen): void {
    if (screen !== 'settings' && screen !== 'chapters' && screen !== 'credits' && screen !== 'journal') this.back = screen === 'none' ? 'title' : screen;
    this.screen = screen;
    this.root.hidden = screen === 'none';
    this.root.className = `menu menu-${screen}`;
    this.root.replaceChildren();
    window.clearTimeout(this.confirmTimer);
    if (screen === 'none') return;
    switch (screen) {
      case 'headphones':
        return this.headphones();
      case 'title':
        return this.title();
      case 'pause':
        return this.pause();
      case 'settings':
        return this.settingsScreen();
      case 'chapters':
        return this.chaptersScreen();
      case 'credits':
        return this.credits();
      case 'journal':
        return this.journalScreen();
    }
  }

  dispose(): void {
    this.root.remove();
  }

  // ---------------------------------------------------------------- centred screens

  private headphones(): void {
    const box = h('div', 'm-in', this.root);
    h('p', 'm-kicker', box, t('menu.headphonesKicker'));
    h('p', 'm-lead', box, t('menu.headphones'));
    h('p', 'm-note', box, t('menu.headphonesSub'));
    const items = h('nav', 'm-items', box);
    this.link(items, t('menu.tapToContinue'), () => {
      this.settings.data.seenHeadphones = true;
      this.settings.save();
      this.show('title');
    });
  }

  private title(): void {
    const box = h('div', 'm-in', this.root);
    h('h1', 'm-title', box, t('app.title'));
    const def = h('p', 'm-def', box);
    h('i', '', def, t('menu.defWord'));
    def.append(document.createTextNode(t('menu.defText')));
    const items = h('nav', 'm-items', box);
    const note = h('p', 'm-note', box);
    const setNote = (text: string, warn = false): void => {
      note.textContent = text;
      note.classList.toggle('warn', warn);
    };
    const resting = this.hasSave && this.saveInfo ? `${t('menu.saved')} ${this.saveInfo}.` : t('menu.headphonesShort');
    setNote(resting);
    if (this.hasSave) this.link(items, t('menu.continue'), () => this.actions.continueGame());
    const fresh = this.link(items, t('menu.newGame'), () => {
      if (!this.hasSave || fresh.classList.contains('confirm')) {
        this.actions.newGame('ch1');
        return;
      }
      // a saved game would be lost: say so once, and take the second tap as the answer
      fresh.classList.add('confirm');
      setNote(t('menu.newGameConfirm'), true);
      window.clearTimeout(this.confirmTimer);
      this.confirmTimer = window.setTimeout(() => {
        fresh.classList.remove('confirm');
        setNote(resting);
      }, 4500);
    });
    this.link(items, t('menu.chapters'), () => this.show('chapters'));
    this.link(items, t('menu.settings'), () => this.show('settings'));
    this.link(items, t('menu.credits'), () => this.show('credits'));
    h('p', 'm-foot', box, t('menu.footer'));
  }

  private pause(): void {
    const box = h('div', 'm-in', this.root);
    h('p', 'm-kicker', box, t('menu.paused'));
    if (this.pauseInfo.chapter) h('h2', 'm-chapter', box, this.pauseInfo.chapter.replace(/\s*[—-]\s*/, '  ·  '));
    if (this.pauseInfo.objective) h('p', 'm-goal', box, this.pauseInfo.objective);
    const items = h('nav', 'm-items', box);
    const note = h('p', 'm-note', box, '');
    const explain = (el: HTMLElement, text: string): void => {
      el.addEventListener('pointerenter', () => (note.textContent = text));
      el.addEventListener('focus', () => (note.textContent = text));
      el.addEventListener('pointerleave', () => (note.textContent = ''));
    };
    this.link(items, t('menu.resume'), () => this.actions.resume());
    explain(this.link(items, t('menu.journal'), () => this.show('journal')), t('menu.journalSub'));
    explain(this.link(items, t('menu.restart'), () => this.actions.restartCheckpoint()), t('menu.restartSub'));
    this.link(items, t('menu.settings'), () => this.show('settings'));
    explain(this.link(items, t('menu.quit'), () => this.actions.quitToTitle()), t('menu.quitSub'));
  }

  // ---------------------------------------------------------------- reading pages

  /** A reading page: a top bar with the way back, a heading and a line under it. */
  private page(title: StringKey, lead: StringKey): HTMLElement {
    const scroll = h('div', 's-page', this.root);
    const inner = h('div', 's-in', scroll);
    const top = h('div', 's-top', inner);
    h('span', '', top, t(title));
    const back = h('button', 's-back', top, t('menu.back')) as HTMLButtonElement;
    back.type = 'button';
    back.addEventListener('click', () => this.show(this.back));
    const head = h('div', 's-head', inner);
    h('h2', '', head, t(title));
    h('p', 's-lead', head, t(lead));
    return inner;
  }

  private chaptersScreen(): void {
    const inner = this.page('menu.chapters', 'menu.chaptersLead');
    const list = h('ul', 's-chapters', inner);
    this.chapters.forEach((c, i) => {
      const li = h('li', c.available ? '' : 'locked', list);
      h('p', 's-num', li, t('menu.chapterN').replace('{n}', String(i + 1)));
      h('h4', '', li, c.title.replace(/^Chapter \d+\s*[—-]\s*/, ''));
      h('p', 's-by', li, c.note);
      if (c.available) {
        const go = h('button', 's-go', li, `${t('menu.playChapter')}  →`) as HTMLButtonElement;
        go.type = 'button';
        go.addEventListener('click', () => this.actions.newGame(c.id));
      }
    });
  }

  private journalScreen(): void {
    const inner = this.page('menu.journal', 'menu.journalLead');
    const body = h('div', 's-credits', inner);
    for (const para of this.journal) h('p', '', body, para);
  }

  private credits(): void {
    const inner = this.page('menu.credits', 'menu.creditsLead');
    const body = h('div', 's-credits', inner);
    for (const para of t('menu.creditsBody').split('\n\n')) h('p', '', body, para);
  }

  private settingsScreen(): void {
    const inner = this.page('menu.settings', 'menu.settingsLead');
    const s = this.settings.data;
    const section = (key: StringKey): HTMLElement => {
      h('h3', 's-section', inner, t(key));
      return h('div', 's-rows', inner);
    };

    let rows = section('set.game');
    this.choice(rows, 'set.difficulty', [['story', 'set.story'], ['standard', 'set.standard'], ['nightmare', 'set.nightmare']], () => s.difficulty, (v) => (s.difficulty = v as SettingsData['difficulty']), 'difficulty');

    rows = section('set.graphics');
    this.choice(rows, 'set.quality', [['auto', 'set.auto'], ['low', 'set.low'], ['medium', 'set.medium'], ['high', 'set.high']], () => s.quality, (v) => (s.quality = v as QualityName | 'auto'), 'quality');
    this.toggle(rows, 'set.dynamicRes', () => s.dynamicResolution, (v) => (s.dynamicResolution = v), 'dynamicResolution');

    rows = section('set.audio');
    this.slider(rows, 'set.volMaster', 0, 1, () => s.volMaster, (v) => (s.volMaster = v), 'volMaster', 'pct');
    this.slider(rows, 'set.volMusic', 0, 1, () => s.volMusic, (v) => (s.volMusic = v), 'volMusic', 'pct');
    this.slider(rows, 'set.volSfx', 0, 1, () => s.volSfx, (v) => (s.volSfx = v), 'volSfx', 'pct');
    this.slider(rows, 'set.volVoice', 0, 1, () => s.volVoice, (v) => (s.volVoice = v), 'volVoice', 'pct');

    rows = section('set.controls');
    this.slider(rows, 'set.sensitivity', 0.3, 2.5, () => s.sensX, (v) => ((s.sensX = v), (s.sensY = v)), 'sensX', 'x');
    this.toggle(rows, 'set.invertY', () => s.invertY, (v) => (s.invertY = v), 'invertY');
    this.slider(rows, 'set.touchOpacity', 0.15, 1, () => s.touchOpacity, (v) => (s.touchOpacity = v), 'touchOpacity', 'pct');
    this.toggle(rows, 'set.haptics', () => s.haptics, (v) => (s.haptics = v), 'haptics');

    rows = section('set.access');
    this.slider(rows, 'set.subtitleSize', 0.8, 1.6, () => s.subtitleScale, (v) => (s.subtitleScale = v), 'subtitleScale', 'x');
    this.toggle(rows, 'set.headBob', () => s.headBob, (v) => (s.headBob = v), 'headBob');
    this.toggle(rows, 'set.reduceShake', () => s.reduceShake, (v) => (s.reduceShake = v), 'reduceShake');
    this.toggle(rows, 'set.reduceFlashing', () => s.reduceFlashing, (v) => (s.reduceFlashing = v), 'reduceFlashing');
    h('p', 's-small', inner, t('menu.settingsSmall'));
  }

  // ---------------------------------------------------------------- pieces

  private link(parent: HTMLElement, label: string, onClick: () => void): HTMLButtonElement {
    const b = h('button', 'm-link', parent, label) as HTMLButtonElement;
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  private row(parent: HTMLElement, label: StringKey): HTMLElement {
    const r = h('div', 's-row', parent);
    h('span', 's-label', r, t(label));
    return h('div', 's-control', r);
  }

  private commit(key: keyof SettingsData): void {
    this.settings.save();
    this.actions.applySettings(key);
  }

  /** Words to choose between, like tabs: the chosen one lit, with a warm underline. */
  private choice(parent: HTMLElement, label: StringKey, options: Array<[string, StringKey]>, get: () => string, set: (v: string) => void, key: keyof SettingsData): void {
    const c = this.row(parent, label);
    const words = h('div', 's-opts', c);
    const render = (): void => {
      for (const b of Array.from(words.children)) b.classList.toggle('on', (b as HTMLElement).dataset.v === get());
    };
    for (const [v, l] of options) {
      const b = h('button', 's-opt', words, t(l)) as HTMLButtonElement;
      b.type = 'button';
      b.dataset.v = v;
      b.addEventListener('click', () => {
        set(v);
        render();
        this.commit(key);
      });
    }
    render();
  }

  private toggle(parent: HTMLElement, label: StringKey, get: () => boolean, set: (v: boolean) => void, key: keyof SettingsData): void {
    this.choice(parent, label, [['on', 'set.on'], ['off', 'set.off']], () => (get() ? 'on' : 'off'), (v) => set(v === 'on'), key);
  }

  /** A hairline that fills warm up to the value, with the value in figures. */
  private slider(parent: HTMLElement, label: StringKey, min: number, max: number, get: () => number, set: (v: number) => void, key: keyof SettingsData, unit: 'pct' | 'x'): void {
    const c = this.row(parent, label);
    const input = h('input', 's-slider', c) as HTMLInputElement;
    const read = h('span', 's-value', c);
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String((max - min) / 40);
    input.value = String(get());
    const show = (): void => {
      const v = Number(input.value);
      read.textContent = unit === 'pct' ? `${Math.round(v * 100)}` : `${v.toFixed(1)}×`;
      input.style.setProperty('--fill', `${(((v - min) / (max - min)) * 100).toFixed(1)}%`);
    };
    input.addEventListener('input', () => {
      set(Number(input.value));
      show();
      this.commit(key);
    });
    show();
  }
}
