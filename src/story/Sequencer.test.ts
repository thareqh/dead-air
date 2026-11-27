import { describe, expect, it } from 'vitest';
import sequences from '../data/sequences.json';
import { Sequencer, type SequenceDef, type SequenceHost } from './Sequencer';

function recorder(): SequenceHost & { log: string[] } {
  const log: string[] = [];
  return {
    log,
    setInput: (m) => log.push(`input:${m}`),
    setLetterbox: (on) => log.push(`letterbox:${on}`),
    lookAt: (t) => log.push(`look:${t}`),
    subtitle: (s, text) => log.push(`sub:${s}:${text}`),
    voice: (id) => log.push(`voice:${id}`),
    sound: (id) => log.push(`sound:${id}`),
    fade: (to) => log.push(`fade:${to}`),
    timescale: (to) => log.push(`timescale:${to}`),
    shake: (a) => log.push(`shake:${a}`),
    event: (n, a) => log.push(`event:${n}${a !== undefined ? `:${a}` : ''}`),
  };
}

const DEFS: Record<string, SequenceDef> = {
  demo: {
    id: 'demo',
    skippable: true,
    steps: [
      { t: 2, do: 'subtitle', speaker: 'MARA', text: 'later', dur: 2 },
      { t: 0, do: 'input', mode: 'lookOnly' },
      { t: 0, do: 'letterbox', on: true },
      { t: 1, do: 'event', name: 'lightsDie', essential: true },
      { t: 1.5, do: 'sound', id: 'sting' },
      { t: 3, do: 'event', name: 'appear', arg: 'west', essential: true },
    ],
  },
  locked: { id: 'locked', steps: [{ t: 1, do: 'event', name: 'x' }] },
};

const run = (s: Sequencer, seconds: number, dt = 1 / 60): void => {
  for (let i = 0; i < Math.round(seconds / dt); i++) s.update(dt);
};

describe('Sequencer', () => {
  it('runs steps in time order regardless of how they are listed', () => {
    const h = recorder();
    const s = new Sequencer(DEFS, h);
    s.play('demo');
    expect(h.log).toEqual(['input:lookOnly', 'letterbox:true']);
    run(s, 1.2);
    expect(h.log.slice(2)).toEqual(['event:lightsDie']);
    run(s, 2);
    expect(h.log).toContain('sub:MARA:later');
    expect(h.log).toContain('event:appear:west');
    expect(s.playing).toBeNull();
  });

  it('gives control back and marks the sequence seen when it ends', () => {
    const h = recorder();
    let done = false;
    const s = new Sequencer(DEFS, h);
    s.play('demo', () => (done = true));
    run(s, 4);
    expect(done).toBe(true);
    expect(s.seen.has('demo')).toBe(true);
    expect(h.log.slice(-3)).toEqual(['input:full', 'letterbox:false', 'timescale:1']);
  });

  it('cannot be skipped the first time', () => {
    const s = new Sequencer(DEFS, recorder());
    s.play('demo');
    expect(s.canSkip).toBe(false);
    expect(s.skip()).toBe(false);
    expect(s.playing).toBe('demo');
  });

  it('once seen, skipping drops cosmetic steps but still runs the essential ones', () => {
    const h = recorder();
    const s = new Sequencer(DEFS, h);
    s.seen.add('demo');
    s.play('demo');
    run(s, 0.5);
    expect(s.skip()).toBe(true);
    expect(h.log).toContain('event:lightsDie');
    expect(h.log).toContain('event:appear:west');
    expect(h.log).not.toContain('sound:sting');
    expect(h.log).not.toContain('sub:MARA:later');
    expect(h.log.slice(-3)).toEqual(['input:full', 'letterbox:false', 'timescale:1']);
    expect(s.playing).toBeNull();
  });

  it('a sequence without skippable can never be skipped', () => {
    const s = new Sequencer(DEFS, recorder());
    s.seen.add('locked');
    s.play('locked');
    expect(s.skip()).toBe(false);
  });

  it('does not start a second sequence over a playing one, or an unknown one', () => {
    const s = new Sequencer(DEFS, recorder());
    expect(s.play('nope')).toBe(false);
    expect(s.play('demo')).toBe(true);
    expect(s.play('locked')).toBe(false);
  });

  it('cancel restores control without running anything else or counting as seen', () => {
    const h = recorder();
    let done = false;
    const s = new Sequencer(DEFS, h);
    s.play('demo', () => (done = true));
    s.cancel();
    run(s, 5);
    expect(h.log).not.toContain('event:lightsDie');
    expect(done).toBe(false);
    expect(s.seen.has('demo')).toBe(false);
    expect(h.log.slice(-3)).toEqual(['input:full', 'letterbox:false', 'timescale:1']);
  });

  it('a film marked skipAnytime can be skipped the first time; others only once seen', () => {
    const h = recorder();
    const defs: Record<string, SequenceDef> = {
      film: { id: 'film', skippable: true, skipAnytime: true, steps: [{ t: 5, do: 'event', name: 'end' }] },
      scene: { id: 'scene', skippable: true, steps: [{ t: 5, do: 'event', name: 'end' }] },
    };
    const s = new Sequencer(defs, h);
    let done = false;
    s.play('film', () => (done = true));
    expect(s.canSkip).toBe(true);
    expect(s.skip()).toBe(true);
    expect(done).toBe(true);
    s.play('scene');
    expect(s.canSkip).toBe(false);
  });

  it('the opening film tells the story in about 90 seconds and ends in the dark', () => {
    const defs = sequences as unknown as Record<string, SequenceDef>;
    const film = defs.opening!;
    expect(film.skipAnytime).toBe(true);
    const end = Math.max(...film.steps.map((st) => st.t));
    expect(end).toBeGreaterThan(75);
    expect(end).toBeLessThan(125);
    const last = [...film.steps].filter((st) => st.do === 'fade').sort((a, b) => b.t - a.t)[0];
    expect(last && last.do === 'fade' ? last.to : 0).toBe(1);
  });

  it('every sequence in the game data is well formed', () => {
    const defs = sequences as unknown as Record<string, SequenceDef>;
    const kinds = new Set(['input', 'letterbox', 'look', 'subtitle', 'voice', 'sound', 'fade', 'timescale', 'shake', 'event']);
    for (const [key, def] of Object.entries(defs)) {
      expect(def.id, key).toBe(key);
      expect(def.steps.length, key).toBeGreaterThan(0);
      for (const st of def.steps) {
        expect(kinds.has(st.do), `${key}: ${st.do}`).toBe(true);
        expect(st.t, key).toBeGreaterThanOrEqual(0);
      }
      // anything that takes the controls away must also run on skip, or a skip could strand the player
      const takes = def.steps.filter((st) => st.do === 'input' && st.mode !== 'full');
      expect(takes.every((st) => st.t === 0 || st.essential), key).toBe(true);
    }
  });
});
