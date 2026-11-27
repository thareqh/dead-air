import { describe, expect, it } from 'vitest';
import { FixedStepper } from './GameLoop';

describe('FixedStepper', () => {
  it('runs one step per dt and reports the remainder as alpha', () => {
    const s = new FixedStepper(1 / 60, 5);
    let steps = 0;
    const alpha = s.advance(1.5 / 60, () => steps++);
    expect(steps).toBe(1);
    expect(alpha).toBeCloseTo(0.5, 5);
  });

  it('carries the remainder into the next frame', () => {
    const s = new FixedStepper(1 / 60, 5);
    let steps = 0;
    s.advance(0.6 / 60, () => steps++);
    expect(steps).toBe(0);
    s.advance(0.6 / 60, () => steps++);
    expect(steps).toBe(1);
  });

  it('never exceeds maxSteps after a long stall', () => {
    const s = new FixedStepper(1 / 60, 5);
    let steps = 0;
    const alpha = s.advance(3, () => steps++);
    expect(steps).toBe(5);
    expect(alpha).toBeLessThan(1);
  });

  it('always passes the same dt', () => {
    const s = new FixedStepper(1 / 60, 5);
    const seen = new Set<number>();
    s.advance(0.05, (dt) => seen.add(dt));
    expect([...seen]).toEqual([1 / 60]);
  });

  it('ignores negative frame times', () => {
    const s = new FixedStepper(1 / 60, 5);
    let steps = 0;
    s.advance(-1, () => steps++);
    expect(steps).toBe(0);
  });
});
