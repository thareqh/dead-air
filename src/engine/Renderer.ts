import * as THREE from 'three';
import type { Disposable } from './core';

export type ShadowMode = 'none' | 'hard' | 'soft';

/** Owns the WebGL context, output colour pipeline, sizing and render scale. */
export class Renderer implements Disposable {
  readonly gl: THREE.WebGLRenderer;
  private renderScale = 1;
  private maxPixelRatio = 2;
  private onResize = (): void => this.resize();
  private onLost = (e: Event): void => {
    // Without preventDefault the browser never fires "restored".
    e.preventDefault();
    this.contextLost = true;
  };
  private onRestored = (): void => {
    this.contextLost = false;
    this.resize();
  };
  contextLost = false;
  /** Called after the drawing buffer changes size (post-processing resizes its targets here). */
  onResized: (() => void) | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({
      canvas,
      antialias: false, // AA is done in the post pass (M2)
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1;
    this.gl.setClearColor(0x000000, 1);
    window.addEventListener('resize', this.onResize);
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
    this.resize();
  }

  get scale(): number {
    return this.renderScale;
  }

  get aspect(): number {
    return window.innerWidth / Math.max(1, window.innerHeight);
  }

  setRenderScale(scale: number, maxPixelRatio = this.maxPixelRatio): void {
    if (scale === this.renderScale && maxPixelRatio === this.maxPixelRatio) return;
    this.renderScale = scale;
    this.maxPixelRatio = maxPixelRatio;
    this.resize();
  }

  setShadows(mode: ShadowMode): void {
    this.gl.shadowMap.enabled = mode !== 'none';
    // PCFShadowMap is the filtered mode in current three.js (PCFSoft was removed).
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.shadowMap.needsUpdate = true;
  }

  resize(): void {
    const ratio = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio) * this.renderScale;
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(window.innerWidth, window.innerHeight, false);
    this.onResized?.();
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    if (this.contextLost) return;
    this.gl.render(scene, camera);
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.gl.dispose();
  }
}
