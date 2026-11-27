import { TUNING } from './core';
import type { EventBus } from './EventBus';
import type { Renderer, ShadowMode } from './Renderer';
import type { Settings } from './Settings';

export type QualityName = 'low' | 'medium' | 'high';

export interface QualityPreset {
  renderScale: number;
  maxPixelRatio: number;
  shadows: ShadowMode;
  shadowMapSize: number;
  bloom: boolean;
  ssao: boolean;
  textureMax: number;
}

const PRESETS = TUNING.quality.presets as Record<QualityName, QualityPreset>;
const DR = TUNING.quality.dynamicResolution;
const BM = TUNING.quality.benchmark;

/** Pure decision used by the benchmark; unit tested. */
export function pickPreset(avgFrameMs: number): QualityName {
  if (avgFrameMs < BM.highBelowMs) return 'high';
  if (avgFrameMs < BM.mediumBelowMs) return 'medium';
  return 'low';
}

/**
 * Pure dynamic-resolution controller; unit tested.
 * Drops quickly when frames run long, raises slowly when they have been steady.
 */
export class DynamicResolution {
  private window: number[] = [];
  private steadyFor = 0;
  private holdFor = 0;
  scale: number;

  constructor(private maxScale: number) {
    this.scale = maxScale;
  }

  setMax(maxScale: number): void {
    this.maxScale = maxScale;
    this.scale = maxScale;
    this.window.length = 0;
    this.steadyFor = 0;
    this.holdFor = 0;
  }

  /** Feed one frame time. Returns the (possibly changed) scale. */
  sample(frameMs: number): number {
    const dt = frameMs / 1000;
    this.window.push(frameMs);
    if (this.window.length > DR.windowFrames) this.window.shift();
    this.holdFor = Math.max(0, this.holdFor - dt);
    if (this.window.length < DR.windowFrames) return this.scale;

    const avg = this.window.reduce((a, b) => a + b, 0) / this.window.length;
    if (avg > DR.dropAboveMs && this.scale > DR.minScale) {
      this.scale = Math.max(DR.minScale, +(this.scale - DR.step).toFixed(2));
      this.window.length = 0;
      this.steadyFor = 0;
      this.holdFor = DR.holdAfterDropSeconds;
    } else if (avg < DR.raiseBelowMs && this.scale < this.maxScale && this.holdFor === 0) {
      this.steadyFor += dt;
      if (this.steadyFor >= DR.raiseAfterSeconds) {
        this.scale = Math.min(this.maxScale, +(this.scale + DR.step).toFixed(2));
        this.window.length = 0;
        this.steadyFor = 0;
      }
    } else {
      this.steadyFor = 0;
    }
    return this.scale;
  }
}

/** Applies presets, runs the first-launch benchmark, and drives dynamic resolution. */
export class QualityManager {
  current: QualityName = 'medium';
  private dyn = new DynamicResolution(PRESETS.medium.renderScale);
  private bench: { elapsed: number; sum: number; frames: number } | null = null;

  constructor(
    private readonly renderer: Renderer,
    private readonly settings: Settings,
    private readonly bus: EventBus,
  ) {}

  get preset(): QualityPreset {
    return PRESETS[this.current];
  }

  get benchmarking(): boolean {
    return this.bench !== null;
  }

  /** Call once at boot. Uses the saved choice, or benchmarks when set to auto. */
  init(forced?: QualityName): void {
    const saved = forced ?? this.settings.data.quality;
    if (saved === 'auto') {
      this.apply('high');
      this.bench = { elapsed: 0, sum: 0, frames: 0 };
      this.bus.emit('quality:benchmark', { running: true });
    } else {
      this.apply(saved);
    }
  }

  apply(name: QualityName): void {
    this.current = name;
    const p = PRESETS[name];
    this.dyn.setMax(p.renderScale);
    this.renderer.setRenderScale(p.renderScale, p.maxPixelRatio);
    this.renderer.setShadows(p.shadows);
    this.bus.emit('quality:changed', { name });
  }

  /** Call every displayed frame with the real frame time. */
  onFrame(frameMs: number): void {
    // A single long frame (a shader compiling, the app coming back from the background) says little
    // about GPU speed, so it counts as no more than ignoreAboveMs. It still counts: a phone that is
    // slow every frame must be seen as slow, or the game stays stuck on its highest setting.
    const ms = Math.min(frameMs, BM.ignoreAboveMs);
    if (this.bench) {
      const b = this.bench;
      b.elapsed += frameMs / 1000;
      if (b.elapsed > BM.warmupSeconds) {
        b.sum += ms;
        b.frames++;
      }
      if (b.elapsed >= BM.seconds) {
        const name = pickPreset(b.frames > 0 ? b.sum / b.frames : Infinity);
        this.bench = null;
        this.settings.data.quality = name;
        this.settings.save();
        this.apply(name);
        this.bus.emit('quality:benchmark', { running: false });
      }
      return;
    }
    if (!this.settings.data.dynamicResolution) return;
    const scale = this.dyn.sample(ms);
    if (scale !== this.renderer.scale) this.renderer.setRenderScale(scale);
  }
}
