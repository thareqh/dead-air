import {
  BlendFunction,
  BloomEffect,
  DepthOfFieldEffect,
  Effect,
  EffectAttribute,
  EffectComposer,
  EffectPass,
  LookupTexture,
  LUT3DEffect,
  NoiseEffect,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import * as THREE from 'three';
import { damp, TUNING, type Disposable } from './core';
import type { QualityPreset } from './Quality';
import type { Renderer } from './Renderer';

const POST = TUNING.post;

/** A colour grade applied to display-referred sRGB values (after tone mapping). */
export type Grade = (r: number, g: number, b: number, out: number[]) => void;

/** Chapter 1 grade: cold shadows, warm highlights, slightly drained, gentle filmic contrast. */
export const GRADE_CH1: Grade = (r, g, b, out) => {
  const l = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const sat = 0.78;
  r = l + (r - l) * sat;
  g = l + (g - l) * sat;
  b = l + (b - l) * sat;
  const sh = (1 - l) * (1 - l);
  const hi = l * l;
  // teal shadows against amber highlights
  r *= 1 + hi * 0.07 - sh * 0.08;
  g *= 1 + sh * 0.02;
  b *= 1 - hi * 0.1 + sh * 0.12;
  const contrast = 1.12;
  out[0] = (r - 0.5) * contrast + 0.5;
  out[1] = (g - 0.5) * contrast + 0.5;
  out[2] = (b - 0.5) * contrast + 0.5;
};

/**
 * Build a 3D LUT from a grade function. Input and output are both sRGB: the
 * LUT effect converts to sRGB before the lookup and back to linear after it.
 * Stored as half floats so dark tones do not band.
 */
function makeLut(grade: Grade, size = 24): LookupTexture {
  const data = new Uint16Array(size ** 3 * 4);
  const s = 1 / (size - 1);
  const out = [0, 0, 0];
  for (let r = 0; r < size; r++)
    for (let g = 0; g < size; g++)
      for (let b = 0; b < size; b++) {
        const i = (r + g * size + b * size * size) * 4;
        grade(r * s, g * s, b * s, out);
        for (let k = 0; k < 3; k++) {
          data[i + k] = THREE.DataUtils.toHalfFloat(Math.min(1, Math.max(0, out[k]!)));
        }
        data[i + 3] = THREE.DataUtils.toHalfFloat(1);
      }
  const lut = new LookupTexture(data, size);
  lut.type = THREE.HalfFloatType;
  lut.colorSpace = THREE.LinearSRGBColorSpace;
  lut.needsUpdate = true;
  return lut;
}

/**
 * Lens: everything that needs neighbouring pixels in one shader.
 *  - sharpening, to win back detail lost to render scaling and anti-aliasing
 *  - colour fringing that grows toward the frame edge, like a real lens
 *    (and is pushed harder by the fear system later)
 */
class LensEffect extends Effect {
  constructor() {
    super(
      'LensEffect',
      /* glsl */ `
      uniform float uSharpen;
      uniform float uFringe;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec2 c = uv - 0.5;
        vec2 shift = c * dot(c, c) * uFringe;
        vec3 col = vec3(
          texture2D(inputBuffer, uv + shift).r,
          inputColor.g,
          texture2D(inputBuffer, uv - shift).b
        );
        vec3 around = texture2D(inputBuffer, uv + vec2(texelSize.x, 0.0)).rgb
                    + texture2D(inputBuffer, uv - vec2(texelSize.x, 0.0)).rgb
                    + texture2D(inputBuffer, uv + vec2(0.0, texelSize.y)).rgb
                    + texture2D(inputBuffer, uv - vec2(0.0, texelSize.y)).rgb;
        // limit the boost so bright edges do not ring
        vec3 detail = clamp(inputColor.rgb - around * 0.25, -0.12, 0.12);
        outputColor = vec4(max(col + detail * uSharpen, 0.0), inputColor.a);
      }`,
      {
        attributes: EffectAttribute.CONVOLUTION,
        uniforms: new Map<string, THREE.Uniform>([
          ['uSharpen', new THREE.Uniform(POST.sharpen)],
          ['uFringe', new THREE.Uniform(POST.fringe)],
        ]),
      },
    );
  }

  set fringe(v: number) {
    this.uniforms.get('uFringe')!.value = v;
  }
}

/**
 * Post-processing. Medium and High run two merged passes:
 *   1. anti-aliasing, depth of field, bloom (scene-referred, HDR)
 *   2. lens (sharpen + fringing), ACES tone mapping, chapter LUT, vignette, grain
 * Two passes rather than one because the library allows only one
 * neighbour-sampling effect per pass, and both SMAA and the lens need one.
 * Low keeps only the second pass's grade (tone mapping, LUT, vignette, grain), without the lens.
 */
export class PostFX implements Disposable {
  private composer: EffectComposer | null = null;
  private effects: Effect[] = [];
  private lut: LookupTexture | null = null;
  private dof: DepthOfFieldEffect | null = null;
  private lens: LensEffect | null = null;
  private vignette: VignetteEffect | null = null;
  private focus = 3;

  constructor(
    private readonly renderer: Renderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
    private readonly grade: Grade,
  ) {
    renderer.onResized = () => this.composer?.setSize(window.innerWidth, window.innerHeight);
  }

  get active(): boolean {
    return this.composer !== null;
  }

  applyQuality(preset: QualityPreset): void {
    this.teardown();
    const gl = this.renderer.gl;
    gl.toneMapping = THREE.NoToneMapping;
    if (!preset.bloom) {
      // Low keeps the look (tone mapping, the chapter's grade, vignette, grain) in one cheap pass:
      // only the anti-aliasing, depth of field, bloom and lens fringing are left out
      this.composer = new EffectComposer(gl, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.lut = makeLut(this.grade);
      const lowGrain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
      lowGrain.blendMode.opacity.value = POST.grain;
      const lowFinish: Effect[] = [
        new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
        new LUT3DEffect(this.lut),
        (this.vignette = new VignetteEffect({ offset: POST.vignette.offset, darkness: POST.vignette.darkness })),
        lowGrain,
      ];
      this.composer.addPass(new EffectPass(this.camera, ...lowFinish));
      this.effects = lowFinish;
      this.composer.setSize(window.innerWidth, window.innerHeight);
      return;
    }
    this.composer = new EffectComposer(gl, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    const high = preset.ssao; // the High preset
    this.dof = new DepthOfFieldEffect(this.camera, {
      focusDistance: this.focus,
      focusRange: POST.dof.focusRange,
      bokehScale: high ? POST.dof.bokehHigh : POST.dof.bokehMedium,
      resolutionScale: high ? 0.5 : 0.35,
    });
    const bloom = new BloomEffect({
      intensity: POST.bloom.intensity,
      luminanceThreshold: POST.bloom.threshold,
      luminanceSmoothing: POST.bloom.smoothing,
      mipmapBlur: true,
      levels: 7,
      radius: 0.8,
    });
    const smaa = new SMAAEffect({ preset: high ? SMAAPreset.HIGH : SMAAPreset.MEDIUM });
    this.composer.addPass(new EffectPass(this.camera, smaa, this.dof, bloom));

    this.lut = makeLut(this.grade);
    this.lens = new LensEffect();
    const grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
    grain.blendMode.opacity.value = POST.grain;
    const finish: Effect[] = [
      this.lens,
      new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
      new LUT3DEffect(this.lut),
      (this.vignette = new VignetteEffect({ offset: POST.vignette.offset, darkness: POST.vignette.darkness })),
      grain,
    ];
    this.composer.addPass(new EffectPass(this.camera, ...finish));
    this.effects = [smaa, this.dof, bloom, ...finish];
    this.composer.setSize(window.innerWidth, window.innerHeight);
  }

  /**
   * Autofocus: `distance` is how far away the thing at the centre of the
   * screen is. The lens eases toward it like an eye refocusing.
   */
  setFocusTarget(distance: number, frameDt: number, minFocus: number = POST.dof.minFocus): void {
    const target = Math.min(POST.dof.maxFocus, Math.max(minFocus, distance));
    this.focus = damp(this.focus, target, POST.dof.focusRate, frameDt);
    if (this.dof) this.dof.cocMaterial.focusDistance = this.focus;
  }

  /** Extra colour fringing on top of the lens baseline (0..1), for fear and signal effects. */
  setStress(amount: number): void {
    if (this.lens) this.lens.fringe = POST.fringe + amount * POST.fringeStress;
    if (this.vignette) this.vignette.darkness = POST.vignette.darkness + amount * TUNING.fear.vignetteExtra;
  }

  render(frameDt: number): void {
    if (this.renderer.contextLost) return;
    if (this.composer) this.composer.render(frameDt);
    else this.renderer.gl.render(this.scene, this.camera);
  }

  dispose(): void {
    this.teardown();
    this.renderer.onResized = null;
  }

  private teardown(): void {
    for (const e of this.effects) e.dispose();
    this.effects = [];
    this.dof = null;
    this.lens = null;
    this.vignette = null;
    this.lut?.dispose();
    this.lut = null;
    this.composer?.dispose();
    this.composer = null;
  }
}
