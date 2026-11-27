import { describe, expect, it } from 'vitest';
import { makeEffect, makeMusicLayer, type EffectName, type MusicLayer } from './synth';

/** Just enough of an AudioContext for the synthesiser: it only allocates buffers. */
function fakeContext(rate = 22050): BaseAudioContext {
  return {
    sampleRate: rate,
    createBuffer: (_channels: number, length: number, sampleRate: number) => {
      const data = new Float32Array(length);
      return { length, sampleRate, duration: length / sampleRate, numberOfChannels: 1, getChannelData: () => data } as unknown as AudioBuffer;
    },
  } as unknown as BaseAudioContext;
}

const ALL: EffectName[] = [
  'doorOpen', 'doorSlow', 'doorSlam', 'ratchet', 'pickup', 'heartbeat', 'lockerIn', 'switch',
  'whisper', 'exhale', 'knock', 'static', 'sting', 'stepHeavy', 'scrape',
  'tinnitus', 'musicBox', 'phone', 'swell', 'creak', 'drip', 'tick',
];

describe('synthesised effects', () => {
  it.each(ALL)('%s renders finite, audible, unclipped audio', (name) => {
    const buf = makeEffect(fakeContext(), name);
    const d = buf.getChannelData(0);
    expect(buf.length).toBeGreaterThan(100);
    let peak = 0;
    for (const v of d) {
      expect(Number.isFinite(v)).toBe(true);
      peak = Math.max(peak, Math.abs(v));
    }
    expect(peak).toBeGreaterThan(0.5);
    expect(peak).toBeLessThanOrEqual(0.9001);
  });

  it('the music box runs down: it is long enough for the whole slowing phrase', () => {
    expect(makeEffect(fakeContext(), 'musicBox').duration).toBeGreaterThan(6);
  });

  it('the telephone rings four times', () => {
    expect(makeEffect(fakeContext(), 'phone').duration).toBeCloseTo(12, 0);
  });

  it.each(['unease', 'pulse', 'perc', 'riser'] as MusicLayer[])('music layer %s is about 8 s and audible', (layer) => {
    const buf = makeMusicLayer(fakeContext(), layer);
    expect(buf.duration).toBeGreaterThan(7.5);
    expect(buf.duration).toBeLessThanOrEqual(8.0001);
    let peak = 0;
    for (const v of buf.getChannelData(0)) {
      expect(Number.isFinite(v)).toBe(true);
      peak = Math.max(peak, Math.abs(v));
    }
    expect(peak).toBeGreaterThan(0.3);
  });
});
