import { describe, expect, it } from 'vitest';
import ch1 from '../data/levels/ch1.json';
import ch2 from '../data/levels/ch2.json';
import ch3 from '../data/levels/ch3.json';
import ch4 from '../data/levels/ch4.json';
import sequences from '../data/sequences.json';
import story from '../data/story.json';
import strings from '../data/strings.en.json';

interface Level {
  id: string;
  entities: {
    pickups?: Array<{ item: string; shape: string }>;
    readables?: Array<{ id: string }>;
    dressing?: Array<{ tex: string; decal?: boolean }>;
    keypads?: Array<{ code: string; unlocks: string }>;
    doors?: Array<{ id: string; key?: string; flag?: string; exit?: boolean; lockedText?: string }>;
    valves?: Array<{ id: string; plate: number; pipe: string }>;
    consoles?: Array<{ band: string }>;
    listener?: { entrances?: number[][] };
  };
}
const LEVELS = [ch1, ch2, ch3, ch4] as unknown as Level[];
const tapes = story.tapes as Record<string, unknown>;
const notes = story.notes as Record<string, unknown>;
const seqs = sequences as Record<string, { steps: unknown[] }>;
const str = strings as Record<string, string>;
/** the rendered paper textures (listed, not loaded) */
const PAPER = new Set(Object.keys(import.meta.glob('../../public/assets/textures/paper/*')).map((k) => k.split('/').pop()));
const paper = (name: string, ext: string): boolean => PAPER.has(`${name}.${ext}`);

describe('chapter data', () => {
  it('every tape, reel and note placed in a level is in the script', () => {
    for (const lv of LEVELS) {
      for (const p of lv.entities.pickups ?? []) {
        if (p.item.startsWith('tape:') || p.item.startsWith('reel:')) expect(tapes[p.item.split(':')[1]!], `${lv.id} ${p.item}`).toBeDefined();
      }
      for (const r of lv.entities.readables ?? []) expect(notes[r.id], `${lv.id} ${r.id}`).toBeDefined();
    }
  });

  it('every sign, decal and label texture has been rendered', () => {
    for (const lv of LEVELS) for (const d of lv.entities.dressing ?? []) expect(paper(d.tex, d.decal ? 'png' : 'jpg'), `${lv.id} ${d.tex}`).toBe(true);
    for (const id of Object.keys(story.labels)) expect(paper(id, 'jpg'), id).toBe(true);
    for (const id of Object.keys(notes)) if ((notes[id] as { page?: unknown }).page) expect(paper(id, 'jpg'), id).toBe(true);
  });

  it('the scripted sequences exist', () => {
    for (const id of ['ch2_intro', 'ch2_next_aisle', 'ch3_intro', 'ch3_brother_door', 'ch3_tunnel_chase', 'ch4_intro', 'ch4_all_tapes', 'ch4_master', 'ch4_end_a', 'ch4_end_b']) {
      expect(seqs[id]?.steps.length, id).toBeGreaterThan(0);
    }
  });

  it('locked doors have a way to open and a message when they do not', () => {
    for (const lv of LEVELS) {
      const items = new Set((lv.entities.pickups ?? []).map((p) => p.item));
      for (const d of lv.entities.doors ?? []) {
        if (d.key && d.key !== 'key:toby') expect(items.has(d.key), `${lv.id} ${d.id} needs ${d.key}`).toBe(true); // Toby's key is in his locker (script)
        if (d.lockedText) expect(str[d.lockedText], d.lockedText).toBeDefined();
      }
    }
    expect((ch2 as unknown as Level).entities.keypads?.[0]?.code).toBe('091187');
  });

  it('every chapter after the first has a way out, an entrance for it, and a title between chapters', () => {
    for (const lv of [ch2, ch3] as unknown as Level[]) expect(lv.entities.doors?.some((d) => d.exit), lv.id).toBe(true);
    for (const lv of [ch2, ch3, ch4] as unknown as Level[]) {
      expect(lv.entities.listener?.entrances?.length ?? 0, lv.id).toBeGreaterThanOrEqual(2);
      expect(str[`gate.${lv.id}`], lv.id).toBeDefined();
    }
  });

  it('the drain valves, by their number plates, open in the order the story gives (3, 1, 4, 2)', () => {
    const order = ['OUTFLOW', 'SUMP', 'PRIME', 'INTAKE'];
    const valves = (ch3 as unknown as Level).entities.valves ?? [];
    const plates = order.map((pipe) => valves.find((v) => v.pipe === pipe)?.plate);
    expect(plates).toEqual([3, 1, 4, 2]);
    // and the wall order is not the answer
    expect(valves.map((v) => v.plate)).not.toEqual([3, 1, 4, 2]);
  });

  it('the hall has its three consoles', () => {
    expect(((ch4 as unknown as Level).entities.consoles ?? []).map((c) => c.band).sort()).toEqual(['HIGH', 'LOW', 'MID']);
  });
});
