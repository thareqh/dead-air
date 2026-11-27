import { describe, expect, it } from 'vitest';
import { Stamina } from './Stamina';

const cfg = { sprintSeconds: 6, recoverSeconds: 4, resumeAt: 0.25 };
const DT = 1 / 60;

function run(s: Stamina, seconds: number, want: boolean): number {
  let sprinted = 0;
  for (let i = 0; i < Math.round(seconds / DT); i++) if (s.update(DT, want)) sprinted += DT;
  return sprinted;
}

describe('Stamina', () => {
  it('allows about 6 seconds of sprint from full', () => {
    const s = new Stamina(cfg);
    const sprinted = run(s, 6.5, true);
    expect(sprinted).toBeGreaterThan(5.9);
    expect(sprinted).toBeLessThan(6.1);
    expect(s.exhausted).toBe(true);
  });

  it('recovers fully in about 4 seconds', () => {
    const s = new Stamina(cfg);
    run(s, 6.1, true);
    run(s, 3.8, false);
    expect(s.value).toBeLessThan(1);
    run(s, 0.3, false);
    expect(s.value).toBe(1);
  });

  it('blocks sprinting while exhausted until the resume threshold', () => {
    const s = new Stamina(cfg);
    run(s, 6.1, true);
    expect(s.update(DT, true)).toBe(false);
    run(s, 0.5, false);
    expect(s.exhausted).toBe(true);
    run(s, 0.6, false);
    expect(s.exhausted).toBe(false);
    expect(s.update(DT, true)).toBe(true);
  });
});
