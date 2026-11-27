import type { QualityName } from './Quality';

/** Player-facing options. The settings menu (M7) edits this; systems read it live. */
export interface SettingsData {
  version: 1;
  quality: QualityName | 'auto';
  dynamicResolution: boolean;
  sensX: number;
  sensY: number;
  invertY: boolean;
  headBob: boolean;
  reduceShake: boolean;
  touchOpacity: number;
  haptics: boolean;
  difficulty: 'story' | 'standard' | 'nightmare';
  reduceFlashing: boolean;
  subtitleScale: number;
  volMaster: number;
  volMusic: number;
  volSfx: number;
  volVoice: number;
  /** the headphones notice has been shown */
  seenHeadphones: boolean;
}

const KEY = 'deadair.settings';

const DEFAULTS: SettingsData = {
  version: 1,
  quality: 'auto',
  dynamicResolution: true,
  sensX: 1,
  sensY: 1,
  invertY: false,
  headBob: true,
  reduceShake: false,
  touchOpacity: 0.55,
  haptics: true,
  difficulty: 'standard',
  reduceFlashing: false,
  subtitleScale: 1,
  volMaster: 0.9,
  volMusic: 0.7,
  volSfx: 1,
  volVoice: 1,
  seenHeadphones: false,
};

export class Settings {
  data: SettingsData = { ...DEFAULTS };

  load(): void {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<SettingsData>;
      if (parsed.version === 1) this.data = { ...DEFAULTS, ...parsed };
    } catch {
      // Corrupt or unavailable storage: keep defaults.
      this.data = { ...DEFAULTS };
    }
  }

  save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // Storage can be blocked (private mode); settings then last for the session only.
    }
  }
}
