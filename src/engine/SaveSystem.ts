/**
 * Save data: versioned JSON with a migration path and a corruption fallback.
 *
 * Two keys are kept. Every save first copies the current good save to the
 * backup key, so a write that is interrupted or corrupted (app killed, storage
 * full) can never lose more than one checkpoint.
 *
 * Storage is injected: localStorage in the browser, a Capacitor Preferences
 * adapter on Android (M8), a plain object in unit tests.
 */

export const SAVE_VERSION = 2;

export interface SaveData {
  version: typeof SAVE_VERSION;
  chapter: string;
  checkpoint: string;
  inventory: string[];
  /** world items already taken, by entity id */
  pickedUp: string[];
  /** door id -> open */
  doors: Record<string, boolean>;
  /** puzzle and story state */
  flags: Record<string, boolean | number | string>;
  collected: { tapes: string[]; notes: string[] };
  /** cinematics already watched once (these become skippable) */
  seenSequences: string[];
  chaptersCompleted: string[];
  flashlightCharge: number;
  playSeconds: number;
  savedAt: number;
}

/** Shape written by save version 1 (M1-M2 prototypes). */
interface SaveV1 {
  version: 1;
  chapter: string;
  checkpoint: string;
  inventory?: string[];
  tapes?: string[];
  notes?: string[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type LoadResult =
  | { status: 'none' }
  | { status: 'ok'; data: SaveData; from: 'main' | 'backup'; migrated: boolean };

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function freshSave(chapter: string, checkpoint: string): SaveData {
  return {
    version: SAVE_VERSION,
    chapter,
    checkpoint,
    inventory: [],
    pickedUp: [],
    doors: {},
    flags: {},
    collected: { tapes: [], notes: [] },
    seenSequences: [],
    chaptersCompleted: [],
    flashlightCharge: -1,
    playSeconds: 0,
    savedAt: 0,
  };
}

/** Bring any older save up to the current version. Throws if the data is not a save at all. */
export function migrate(raw: unknown): { data: SaveData; migrated: boolean } {
  if (!isRecord(raw) || typeof raw.version !== 'number') throw new Error('not a save');
  let migrated = false;
  let cur: Record<string, unknown> = raw;
  if (cur.version === 1) {
    const v1 = cur as unknown as SaveV1;
    if (typeof v1.chapter !== 'string' || typeof v1.checkpoint !== 'string') throw new Error('bad v1 save');
    const next = freshSave(v1.chapter, v1.checkpoint);
    next.inventory = isStringArray(v1.inventory) ? v1.inventory : [];
    next.collected = { tapes: isStringArray(v1.tapes) ? v1.tapes : [], notes: isStringArray(v1.notes) ? v1.notes : [] };
    cur = next as unknown as Record<string, unknown>;
    migrated = true;
  }
  if (cur.version !== SAVE_VERSION) throw new Error(`unknown save version ${String(cur.version)}`);
  return { data: validate(cur), migrated };
}

function validate(v: Record<string, unknown>): SaveData {
  const base = freshSave('', '');
  if (typeof v.chapter !== 'string' || !v.chapter) throw new Error('save has no chapter');
  if (typeof v.checkpoint !== 'string' || !v.checkpoint) throw new Error('save has no checkpoint');
  const collected = isRecord(v.collected) ? v.collected : {};
  const doors: Record<string, boolean> = {};
  if (isRecord(v.doors)) for (const [k, val] of Object.entries(v.doors)) if (typeof val === 'boolean') doors[k] = val;
  const flags: Record<string, boolean | number | string> = {};
  if (isRecord(v.flags)) {
    for (const [k, val] of Object.entries(v.flags)) {
      if (typeof val === 'boolean' || typeof val === 'number' || typeof val === 'string') flags[k] = val;
    }
  }
  // Missing or malformed optional fields fall back to safe defaults instead of rejecting the whole save.
  return {
    version: SAVE_VERSION,
    chapter: v.chapter,
    checkpoint: v.checkpoint,
    inventory: isStringArray(v.inventory) ? v.inventory : base.inventory,
    pickedUp: isStringArray(v.pickedUp) ? v.pickedUp : base.pickedUp,
    doors,
    flags,
    collected: {
      tapes: isStringArray(collected.tapes) ? collected.tapes : [],
      notes: isStringArray(collected.notes) ? collected.notes : [],
    },
    seenSequences: isStringArray(v.seenSequences) ? v.seenSequences : base.seenSequences,
    chaptersCompleted: isStringArray(v.chaptersCompleted) ? v.chaptersCompleted : base.chaptersCompleted,
    flashlightCharge: typeof v.flashlightCharge === 'number' ? v.flashlightCharge : base.flashlightCharge,
    playSeconds: typeof v.playSeconds === 'number' && v.playSeconds >= 0 ? v.playSeconds : 0,
    savedAt: typeof v.savedAt === 'number' ? v.savedAt : 0,
  };
}

export class SaveSystem {
  static readonly KEY = 'deadair.save';
  static readonly BACKUP_KEY = 'deadair.save.bak';

  constructor(
    private readonly storage: StorageLike,
    private readonly now: () => number = () => Date.now(),
  ) {}

  load(): LoadResult {
    for (const [key, from] of [
      [SaveSystem.KEY, 'main'],
      [SaveSystem.BACKUP_KEY, 'backup'],
    ] as const) {
      let text: string | null = null;
      try {
        text = this.storage.getItem(key);
      } catch {
        text = null;
      }
      if (!text) continue;
      try {
        const { data, migrated } = migrate(JSON.parse(text) as unknown);
        return { status: 'ok', data, from, migrated };
      } catch {
        // corrupt or unreadable: fall through to the backup
      }
    }
    return { status: 'none' };
  }

  /** Returns false if the device refused the write (the game carries on unsaved). */
  save(data: SaveData): boolean {
    const stamped: SaveData = { ...data, version: SAVE_VERSION, savedAt: this.now() };
    try {
      const prev = this.storage.getItem(SaveSystem.KEY);
      if (prev) {
        // only keep a backup that is itself readable
        try {
          migrate(JSON.parse(prev) as unknown);
          this.storage.setItem(SaveSystem.BACKUP_KEY, prev);
        } catch {
          // previous main save was corrupt; leave the existing backup alone
        }
      }
      this.storage.setItem(SaveSystem.KEY, JSON.stringify(stamped));
      return true;
    } catch {
      return false;
    }
  }

  clear(): void {
    try {
      this.storage.removeItem(SaveSystem.KEY);
      this.storage.removeItem(SaveSystem.BACKUP_KEY);
    } catch {
      // nothing to do
    }
  }
}
