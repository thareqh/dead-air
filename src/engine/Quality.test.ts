import { describe, expect, it } from 'vitest';
import { TUNING } from './core';
import { DynamicResolution, pickPreset, QualityManager } from './Quality';

const DR = TUNING.quality.dynamicResolution;

function feed(d: DynamicResolution, ms: number, seconds: number): void {
  const frames = Math.ceil((seconds * 1000) / ms);
  for (let i = 0; i < frames; i++) d.sample(ms);
}

describe('pickPreset', () => {
  it('maps average frame time to a preset', () => {
    expect(pickPreset(16.7)).toBe('high');
    expect(pickPreset(20)).toBe('medium');
    expect(pickPreset(33)).toBe('low');
    expect(pickPreset(Infinity)).toBe('low');
  });
});

describe('DynamicResolution', () => {
  it('holds scale when frames are on target', () => {
    const d = new DynamicResolution(0.85);
    feed(d, 16.7, 10);
    expect(d.scale).toBe(0.85);
  });

  it('drops when frames run long, but not below the minimum', () => {
    const d = new DynamicResolution(0.85);
    feed(d, 25, 2);
    expect(d.scale).toBeLessThan(0.85);
    feed(d, 40, 60);
    expect(d.scale).toBe(DR.minScale);
  });

  it('recovers after a hold period, never above the preset scale', () => {
    const d = new DynamicResolution(0.85);
    feed(d, 25, 0.75); // exactly one full window: one drop
    const dropped = d.scale;
    feed(d, 16.7, 2);
    expect(d.scale).toBe(dropped); // still inside the hold window
    feed(d, 16.7, 60);
    expect(d.scale).toBe(0.85);
  });
});

describe('QualityManager: first-launch benchmark', () => {
  const make = (): { q: QualityManager; scales: number[]; saved: { quality: string } } => {
    const scales: number[] = [];
    const renderer = { scale: 1, setRenderScale: (s: number) => scales.push(s), setShadows: () => undefined };
    const saved = { quality: 'auto', dynamicResolution: true };
    const settings = { data: saved, save: () => undefined };
    const bus = { emit: () => undefined };
    const q = new QualityManager(renderer as never, settings as never, bus as never);
    return { q, scales, saved };
  };

  it('a phone that runs at 1-2 frames a second ends up on low, within the benchmark time', () => {
    const { q, saved } = make();
    q.init();
    expect(q.current).toBe('high');
    // every frame takes 700 ms: each is far over the stall limit, but they are the phone's real speed
    for (let t = 0; t < TUNING.quality.benchmark.seconds + 1; t += 0.7) q.onFrame(700);
    expect(q.benchmarking).toBe(false);
    expect(q.current).toBe('low');
    expect(saved.quality).toBe('low');
  });

  it('a fast device with one long stall still ends up on high', () => {
    const { q } = make();
    q.init();
    q.onFrame(2000); // a shader compiling
    for (let t = 0; t < TUNING.quality.benchmark.seconds; t += 0.012) q.onFrame(12);
    expect(q.current).toBe('high');
  });
});
