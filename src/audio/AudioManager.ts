import type * as THREE from 'three';
import { TUNING, type Disposable } from '../engine/core';
import { makeDrone, makeEffect, makeMusicLayer, type MusicLayer, makeFootsteps, makeImpulse, makeRoomTone, makeWind, type EffectName, type Surface } from './synth';

const A = TUNING.audio;
export type ReverbZone = keyof typeof A.reverb;
export type Bus = 'music' | 'sfx' | 'voice';

/** A looping sound that moves with something (the Listener's breath). */
export interface LoopHandle {
  setPosition(x: number, y: number, z: number): void;
  /** fade to `gain` with time constant `tc` seconds */
  setGain(gain: number, tc?: number): void;
  setRate(rate: number): void;
  stop(): void;
}

export interface PlayOptions {
  gain?: number;
  /** playback rate; 1 = original pitch */
  rate?: number;
  loop?: boolean;
  bus?: Bus;
  /** metres at which the sound starts to fall off */
  refDistance?: number;
  lowpassHz?: number;
}

/**
 * Web Audio wrapper: master/music/effects/voice buses, HRTF-panned 3D sources,
 * and one convolution reverb whose impulse changes with the room type.
 *
 * Browsers and Android WebView only allow audio after a user gesture, so the
 * context is created on the first touch or key press (see `unlock`).
 */
export class AudioManager implements Disposable {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private gate: GainNode | null = null;
  private muffle!: BiquadFilterNode;
  private carrier: { osc: OscillatorNode; gain: GainNode } | null = null;
  private beatPhase = 0;
  private drone: GainNode | null = null;
  private music: Record<MusicLayer, GainNode> | null = null;
  private musicLevels: Record<MusicLayer, number> = { unease: 0, pulse: 0, perc: 0, riser: 0 };
  private fx = new Map<string, AudioBuffer>();
  private voices = new Map<string, Promise<AudioBuffer | null>>();
  private duckUntil = 0;
  private musicVolume: number = A.music;
  private buses!: Record<Bus, GainNode>;
  private reverb!: ConvolverNode;
  private reverbSend!: GainNode;
  private zone: ReverbZone = 'office';
  private steps = new Map<Surface, AudioBuffer[]>();
  private lastStep = -1;
  private readonly loops: AudioBufferSourceNode[] = [];
  private readonly onReady: Array<() => void> = [];
  private readonly unlockHandler = (): void => this.unlock();

  constructor() {
    window.addEventListener('pointerdown', this.unlockHandler, { capture: true });
    window.addEventListener('keydown', this.unlockHandler, { capture: true });
  }

  get ready(): boolean {
    return this.ctx !== null;
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  /** Run `fn` now if audio is unlocked, otherwise as soon as it is. */
  whenReady(fn: () => void): void {
    if (this.ctx) fn();
    else this.onReady.push(fn);
  }

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = A.master;
    // Gentle limiter so stacked sounds cannot clip on phone speakers.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 20000;
    // the gate drops everything to dead silence for a moment (dropout); sounds "inside the
    // head" (tinnitus) go in after it, so they are all that is left
    this.gate = ctx.createGain();
    this.master.connect(this.gate).connect(this.muffle).connect(limiter).connect(ctx.destination);
    this.buses = { music: ctx.createGain(), sfx: ctx.createGain(), voice: ctx.createGain() };
    this.buses.music.gain.value = A.music;
    this.buses.sfx.gain.value = A.sfx;
    this.buses.voice.gain.value = A.voice;
    for (const b of Object.values(this.buses)) b.connect(this.master);
    this.reverb = ctx.createConvolver();
    this.reverbSend = ctx.createGain();
    this.reverbSend.connect(this.reverb).connect(this.master);
    this.applyZone();
    for (const [bus, v] of Object.entries(this.pendingVolumes)) this.setVolume(bus as Bus | 'master', v);
    void ctx.resume();
    for (const fn of this.onReady.splice(0)) fn();
  }

  /** Volumes chosen in settings; kept until the audio context exists. */
  private pendingVolumes: Partial<Record<Bus | 'master', number>> = {};

  setVolume(bus: Bus | 'master', value: number): void {
    if (bus === 'music') this.musicVolume = value;
    this.pendingVolumes[bus] = value;
    if (!this.ctx) return;
    const node = bus === 'master' ? this.master : this.buses[bus];
    node.gain.setTargetAtTime(value, this.ctx.currentTime, 0.05);
  }

  /** Switch the reverb character (small office, corridor, hall, tunnel). */
  setReverbZone(zone: ReverbZone): void {
    this.zone = zone;
    if (this.ctx) this.applyZone();
  }

  /** Fear closes in: 0 = clear, 1 = everything sounds as if heard through a wall. */
  setMuffle(amount: number): void {
    if (!this.ctx) return;
    const hz = 20000 * Math.pow(TUNING.fear.lowpassHz / 20000, Math.min(1, Math.max(0, amount)));
    this.muffle.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.15);
  }

  /** Call every frame. Plays a heartbeat whose rate and loudness follow fear. */
  updateHeartbeat(dt: number, bpm: number, level: number): void {
    const ctx = this.ctx;
    if (!ctx || level <= 0.03) {
      this.beatPhase = 0;
      return;
    }
    this.beatPhase += (dt * bpm) / 60;
    if (this.beatPhase < 1) return;
    this.beatPhase -= 1;
    const buf = this.effect('heartbeat');
    if (!buf) return;
    this.playBed(buf, { loop: false, gain: 0.25 + level * 0.75 });
  }

  /** Tension drone on the music bus. 0 = silence (silence is part of the score). */
  setDrone(level: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.drone) {
      if (level <= 0.001) return;
      const src = ctx.createBufferSource();
      src.buffer = makeDrone(ctx);
      src.loop = true;
      this.drone = ctx.createGain();
      this.drone.gain.value = 0;
      src.connect(this.drone).connect(this.buses.music);
      src.start();
      this.loops.push(src);
    }
    this.drone.gain.setTargetAtTime(Math.min(1, Math.max(0, level)) * 0.55, ctx.currentTime, 1.2);
  }

  /**
   * Adaptive music layers over the drone, faded to the given levels (0..1).
   * All layers start together on first use so they stay in time.
   */
  setMusic(levels: Record<MusicLayer, number>): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.music) {
      if (levels.unease + levels.pulse + levels.perc + levels.riser < 0.01) return;
      const at = ctx.currentTime + 0.05;
      const make = (layer: MusicLayer): GainNode => {
        const src = ctx.createBufferSource();
        src.buffer = makeMusicLayer(ctx, layer);
        src.loop = true;
        const g = ctx.createGain();
        g.gain.value = 0;
        src.connect(g).connect(this.buses.music);
        src.start(at);
        this.loops.push(src);
        return g;
      };
      this.music = { unease: make('unease'), pulse: make('pulse'), perc: make('perc'), riser: make('riser') };
    }
    const MAX: Record<MusicLayer, number> = { unease: 0.24, pulse: 0.42, perc: 0.5, riser: 0.16 };
    for (const k of ['unease', 'pulse', 'perc', 'riser'] as const) {
      const v = Math.min(1, Math.max(0, levels[k]));
      if (Math.abs(v - this.musicLevels[k]) < 0.04) continue;
      // fades in slowly, out a little faster when the danger has passed (except the chase, which lingers)
      const tc = v > this.musicLevels[k] ? 1.2 : k === 'perc' ? 1.8 : 0.9;
      this.musicLevels[k] = v;
      this.music[k].gain.setTargetAtTime(v * MAX[k], ctx.currentTime, tc);
    }
  }

  /**
   * Dead silence: the whole world cuts out for `seconds`, then seeps back. The most frightening
   * sound is the one that stops.
   */
  dropout(seconds: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.gate) return;
    const g = this.gate.gain;
    const now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.setTargetAtTime(0.0, now, 0.015);
    g.setTargetAtTime(1, now + seconds, 0.5);
  }

  /** A sound inside the head: not positioned, and not silenced by a dropout. */
  playInHead(name: EffectName, gain = 1): void {
    const buf = this.effect(name);
    if (buf) this.playBufferInHead(buf, gain);
  }

  private playBufferInHead(buf: AudioBuffer, gain: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.muffle) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = gain * this.master.gain.value;
    src.connect(g).connect(this.muffle);
    src.start();
  }

  /** Play a cached effect in the listener's head (not positioned): stings and breaths. */
  playFlat(name: EffectName, gain = 1): void {
    const buf = this.effect(name);
    if (buf) this.playBed(buf, { loop: false, gain });
  }

  /** Play a cached effect somewhere in the building, dulled as if through walls. */
  playDistant(name: EffectName, x: number, y: number, z: number, gain: number, lowpassHz: number): void {
    const buf = this.effect(name);
    if (buf) this.play3D(buf, x, y, z, { gain, lowpassHz, refDistance: 2.5, rate: 0.9 + Math.random() * 0.15 });
  }

  /** The Listener's carrier tone as heard through the recorder (0 = silent). */
  setCarrier(level: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.carrier) {
      if (level <= 0.001) return;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 233;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain).connect(this.buses.sfx);
      osc.start();
      this.carrier = { osc, gain };
    }
    this.carrier.gain.gain.setTargetAtTime(Math.min(1, level) * 0.16, ctx.currentTime, 0.08);
    this.carrier.osc.frequency.setTargetAtTime(233 + level * 40, ctx.currentTime, 0.2);
  }

  // ---------------------------------------------------------------- creature samples
  private samples = new Map<string, Promise<AudioBuffer | null>>();

  /** Fetch and decode a creature sample (public/assets/audio/creature/<name>.ogg); null if unavailable. */
  loadSample(name: string): Promise<AudioBuffer | null> {
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve(null);
    let p = this.samples.get(name);
    if (!p) {
      p = fetch(`${import.meta.env.BASE_URL}assets/audio/creature/${name}.ogg`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((data) => ctx.decodeAudioData(data))
        .catch(() => null);
      this.samples.set(name, p);
    }
    return p;
  }

  /**
   * Play a creature sample: in the world at `at`, or inside the head (`inHead`), or flat.
   * `fallback` is a synthesised effect to use if the sample cannot be loaded.
   */
  playSample(
    name: string,
    at: { x: number; y: number; z: number } | null,
    gain = 1,
    opts: { rate?: number; lowpassHz?: number; refDistance?: number; inHead?: boolean; fallback?: EffectName } = {},
  ): void {
    if (!this.ctx) return;
    void this.loadSample(name).then((buf) => {
      if (!this.ctx) return;
      if (!buf) {
        if (opts.fallback && at) this.playEffect(opts.fallback, at.x, at.y, at.z, gain);
        return;
      }
      if (opts.inHead) this.playBufferInHead(buf, gain);
      else if (at) this.play3D(buf, at.x, at.y, at.z, { gain, rate: opts.rate, lowpassHz: opts.lowpassHz, refDistance: opts.refDistance ?? 2 });
      else this.playBed(buf, { loop: false, gain });
    });
  }

  /** A looping sample that can follow something around; silent until `setGain`. */
  loopSample(name: string, refDistance = 1.5): LoopHandle {
    const state = { x: 0, y: 0, z: 0, gain: 0, rate: 1, stopped: false };
    let nodes: { src: AudioBufferSourceNode; gain: GainNode; pan: PannerNode } | null = null;
    void this.loadSample(name).then((buf) => {
      const ctx = this.ctx;
      if (!ctx || !buf || state.stopped) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = state.rate;
      const gain = ctx.createGain();
      gain.gain.value = state.gain;
      const pan = ctx.createPanner();
      pan.panningModel = 'HRTF';
      pan.distanceModel = 'inverse';
      pan.refDistance = refDistance;
      pan.rolloffFactor = 1.4;
      pan.positionX.value = state.x;
      pan.positionY.value = state.y;
      pan.positionZ.value = state.z;
      src.connect(gain).connect(pan);
      pan.connect(this.buses.sfx);
      pan.connect(this.reverbSend);
      src.start(0, Math.random() * buf.duration);
      nodes = { src, gain, pan };
    });
    return {
      setPosition: (x, y, z) => {
        state.x = x;
        state.y = y;
        state.z = z;
        if (nodes && this.ctx) {
          const t = this.ctx.currentTime;
          nodes.pan.positionX.setTargetAtTime(x, t, 0.03);
          nodes.pan.positionY.setTargetAtTime(y, t, 0.03);
          nodes.pan.positionZ.setTargetAtTime(z, t, 0.03);
        }
      },
      setGain: (g, tc = 0.3) => {
        if (Math.abs(g - state.gain) < 1e-3) return;
        state.gain = g;
        if (nodes && this.ctx) nodes.gain.gain.setTargetAtTime(g, this.ctx.currentTime, tc);
      },
      setRate: (r) => {
        if (Math.abs(r - state.rate) < 1e-3) return;
        state.rate = r;
        if (nodes && this.ctx) nodes.src.playbackRate.setTargetAtTime(r, this.ctx.currentTime, 0.5);
      },
      stop: () => {
        state.stopped = true;
        try {
          nodes?.src.stop();
        } catch {
          // already stopped
        }
        nodes = null;
      },
    };
  }

  /** Fetch and decode a voice clip (public/assets/audio/voice/<id>.ogg). Resolves null if unavailable. */
  loadVoice(id: string): Promise<AudioBuffer | null> {
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve(null);
    let p = this.voices.get(id);
    if (!p) {
      p = fetch(`${import.meta.env.BASE_URL}assets/audio/voice/${id}.ogg`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((data) => ctx.decodeAudioData(data))
        .catch(() => null);
      this.voices.set(id, p);
    }
    return p;
  }

  /**
   * Play a voice clip on the voice bus, positioned in the world if `at` is given.
   * Music ducks underneath it. Returns a stop function (no-op if audio is not ready).
   */
  playVoice(id: string, at?: { x: number; y: number; z: number }, gain = 1): () => void {
    const ctx = this.ctx;
    if (!ctx) return () => undefined;
    let src: AudioBufferSourceNode | null = null;
    let stopped = false;
    void this.loadVoice(id).then((buf) => {
      if (!buf || stopped || !this.ctx) return;
      src = at ? this.play3D(buf, at.x, at.y, at.z, { bus: 'voice', gain, refDistance: 2 }) : this.playBed(buf, { bus: 'voice', loop: false, gain });
      // duck the music while someone speaks
      const now = ctx.currentTime;
      this.duckUntil = Math.max(this.duckUntil, now + buf.duration);
      this.buses.music.gain.setTargetAtTime(this.musicVolume * 0.3, now, 0.15);
      window.setTimeout(() => {
        if (this.ctx && this.ctx.currentTime >= this.duckUntil - 0.05) this.buses.music.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.6);
      }, buf.duration * 1000 + 60);
    });
    return () => {
      stopped = true;
      try {
        src?.stop();
      } catch {
        // already finished
      }
    };
  }

  /** Placeholder one-shot effects (door, crank, pickup, heartbeat), synthesised once and cached. */
  effect(name: EffectName): AudioBuffer | null {
    if (!this.ctx) return null;
    let buf = this.fx.get(name);
    if (!buf) {
      buf = makeEffect(this.ctx, name);
      this.fx.set(name, buf);
    }
    return buf;
  }

  /** Play a cached effect at a world position. */
  playEffect(name: EffectName, x: number, y: number, z: number, gain = 1): void {
    const buf = this.effect(name);
    if (buf) this.play3D(buf, x, y, z, { gain, rate: 0.94 + Math.random() * 0.12 });
  }

  /** Suspend on app pause, resume on return. */
  setSuspended(suspended: boolean): void {
    if (!this.ctx) return;
    if (suspended) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  updateListener(camera: THREE.Camera, forward: THREE.Vector3, up: THREE.Vector3): void {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const p = camera.position;
    if (l.positionX) {
      const t = this.ctx.currentTime;
      l.positionX.setValueAtTime(p.x, t);
      l.positionY.setValueAtTime(p.y, t);
      l.positionZ.setValueAtTime(p.z, t);
      l.forwardX.setValueAtTime(forward.x, t);
      l.forwardY.setValueAtTime(forward.y, t);
      l.forwardZ.setValueAtTime(forward.z, t);
      l.upX.setValueAtTime(up.x, t);
      l.upY.setValueAtTime(up.y, t);
      l.upZ.setValueAtTime(up.z, t);
    } else {
      // older WebViews
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }
  }

  /** Play a buffer at a world position through an HRTF panner. */
  play3D(buffer: AudioBuffer, x: number, y: number, z: number, opts: PlayOptions = {}): AudioBufferSourceNode | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = opts.rate ?? 1;
    src.loop = opts.loop ?? false;
    const gain = ctx.createGain();
    gain.gain.value = opts.gain ?? 1;
    const pan = ctx.createPanner();
    pan.panningModel = 'HRTF';
    pan.distanceModel = 'inverse';
    pan.refDistance = opts.refDistance ?? 1;
    pan.rolloffFactor = 1.2;
    pan.positionX.value = x;
    pan.positionY.value = y;
    pan.positionZ.value = z;
    let head: AudioNode = src;
    if (opts.lowpassHz) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = opts.lowpassHz;
      head.connect(lp);
      head = lp;
    }
    head.connect(gain).connect(pan);
    pan.connect(this.buses[opts.bus ?? 'sfx']);
    pan.connect(this.reverbSend);
    src.start();
    if (src.loop) this.loops.push(src);
    return src;
  }

  /** Non-positional bed (room tone, music layers). */
  playBed(buffer: AudioBuffer, opts: PlayOptions = {}): AudioBufferSourceNode | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = opts.loop ?? true;
    const gain = ctx.createGain();
    gain.gain.value = opts.gain ?? 1;
    src.connect(gain).connect(this.buses[opts.bus ?? 'sfx']);
    src.start();
    if (src.loop) this.loops.push(src);
    return src;
  }

  /** A footstep under the listener, varied in sample and pitch so it never machine-guns. */
  footstep(surface: Surface, x: number, y: number, z: number, gain: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    let set = this.steps.get(surface);
    if (!set) {
      set = makeFootsteps(ctx, surface);
      this.steps.set(surface, set);
    }
    let pick = Math.floor(Math.random() * set.length);
    if (pick === this.lastStep) pick = (pick + 1) % set.length;
    this.lastStep = pick;
    this.play3D(set[pick]!, x, y, z, { gain, rate: 0.92 + Math.random() * 0.16 });
  }

  /** Start the placeholder ambience for a room: tone bed plus wind at a point (the window). */
  startAmbience(windAt: { x: number; y: number; z: number } | null): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.playBed(makeRoomTone(ctx), { gain: 0.5 });
    if (windAt) this.play3D(makeWind(ctx), windAt.x, windAt.y, windAt.z, { loop: true, gain: 0.9, refDistance: 1.5, lowpassHz: 700 });
  }

  stopLoops(): void {
    for (const s of this.loops.splice(0)) {
      try {
        s.stop();
      } catch {
        // already stopped
      }
    }
  }

  dispose(): void {
    window.removeEventListener('pointerdown', this.unlockHandler, { capture: true });
    window.removeEventListener('keydown', this.unlockHandler, { capture: true });
    this.stopLoops();
    void this.ctx?.close();
    this.ctx = null;
  }

  private applyZone(): void {
    if (!this.ctx) return;
    const z = A.reverb[this.zone];
    this.reverb.buffer = makeImpulse(this.ctx, z.seconds, z.damp);
    this.reverbSend.gain.setTargetAtTime(z.wet, this.ctx.currentTime, 0.1);
  }
}
