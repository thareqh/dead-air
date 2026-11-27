import type * as THREE from 'three';
import { t, TUNING, type Disposable } from '../engine/core';

interface MemoryInfo {
  usedJSHeapSize: number;
}

export interface PerfExtras {
  quality: string;
  renderScale: number;
  player: string;
}

/** Dev overlay: fps, frame time, draw calls, triangles, memory. Refreshes 4x per second. */
export class PerfHud implements Disposable {
  readonly el: HTMLPreElement;
  private frames = 0;
  private elapsed = 0;
  private worst = 0;
  /** Last computed values, also read by automated checks. */
  stats = { fps: 0, frameMs: 0, worstMs: 0, calls: 0, triangles: 0 };

  constructor(
    parent: HTMLElement,
    private readonly gl: THREE.WebGLRenderer,
  ) {
    this.el = document.createElement('pre');
    this.el.className = 'perf-hud';
    this.el.hidden = true;
    parent.append(this.el);
  }

  get visible(): boolean {
    return !this.el.hidden;
  }

  toggle(): void {
    this.el.hidden = !this.el.hidden;
  }

  /** Call after rendering each frame. */
  update(frameDt: number, extras: PerfExtras): void {
    this.frames++;
    this.elapsed += frameDt;
    this.worst = Math.max(this.worst, frameDt * 1000);
    if (this.elapsed < 0.25) return;

    const info = this.gl.info;
    this.stats = {
      fps: this.frames / this.elapsed,
      frameMs: (this.elapsed / this.frames) * 1000,
      worstMs: this.worst,
      calls: info.render.calls,
      triangles: info.render.triangles,
    };
    this.frames = 0;
    this.elapsed = 0;
    this.worst = 0;
    if (this.el.hidden) return;

    const B = TUNING.budgets;
    const mem = (performance as Performance & { memory?: MemoryInfo }).memory;
    const flag = (over: boolean): string => (over ? '  !' : '');
    const s = this.stats;
    this.el.textContent = [
      `${t('perf.fps')}          ${s.fps.toFixed(0)}`,
      `${t('perf.frame')}        ${s.frameMs.toFixed(1)} ms`,
      `${t('perf.worst')}        ${s.worstMs.toFixed(1)} ms${flag(s.worstMs > B.worstFrameMs)}`,
      `${t('perf.calls')}   ${s.calls} / ${B.drawCalls}${flag(s.calls > B.drawCalls)}`,
      `${t('perf.tris')}    ${s.triangles} / ${B.triangles}${flag(s.triangles > B.triangles)}`,
      `${t('perf.gpu')}    ${info.memory.geometries} / ${info.memory.textures}`,
      `${t('perf.heap')}      ${mem ? (mem.usedJSHeapSize / 1048576).toFixed(0) + ' MB' : 'n/a'}`,
      `${t('perf.quality')}      ${extras.quality}`,
      `${t('perf.scale')} ${extras.renderScale.toFixed(2)}`,
      `${t('perf.player')}       ${extras.player}`,
    ].join('\n');
  }

  dispose(): void {
    this.el.remove();
  }
}
