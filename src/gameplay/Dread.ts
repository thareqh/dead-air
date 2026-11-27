import * as THREE from 'three';
import type { AudioManager } from '../audio/AudioManager';
import type { Surface } from '../audio/synth';
import { clamp, TUNING, type Disposable } from '../engine/core';
import type { EventBus } from '../engine/EventBus';
import type { Physics } from '../engine/Physics';
import type { RoomEntities } from '../world/BakedRoom';
import type { PlayerController } from './PlayerController';

const DR = TUNING.dread;
const DEG = Math.PI / 180;

export interface DreadContext {
  flashlightOn: boolean;
  hidden: boolean;
  /** 0..1 from the fear system */
  fear: number;
  surface: Surface;
  /** the Listener is in the building: no staged events, the real thing is enough */
  quiet?: boolean;
}

type Kind =
  | 'distantSlam' | 'stepsAbove' | 'whisper' | 'breath' | 'knock' | 'static' | 'flicker' | 'follow' | 'figure' | 'scrape'
  | 'musicBox' | 'phone' | 'name' | 'turnAround' | 'laugh' | 'voices';

/** Events too strange to repeat soon: seconds before each may happen again. */
const RARE: Partial<Record<Kind, number>> = { musicBox: 240, phone: 300, name: 200, turnAround: 260, laugh: 320, voices: 150 };
/** Whispered words, close to the ear. */
const WHISPERS = ['whisper_mara', 'whisper_behind', 'whisper_hears', 'whisper_breathe', 'whisper_here'];

/**
 * Psychological pressure when nothing is actually hunting you.
 *
 * Nothing here can hurt the player and nothing is a loud jump scare. It works
 * on the things people frighten themselves with: sounds from rooms they cannot
 * see, footsteps that match their own a beat late, a shape that is there in
 * the corner of the eye and gone when looked at, a light that hesitates.
 * Events are spaced out by long silences, and get more likely the longer the
 * player stands in the dark.
 */
export class DreadDirector implements Disposable {
  /** 0..1 tension; drives the drone */
  level: number = DR.baseLevel;
  /** multiply the flashlight's brightness by this (flicker events) */
  flashlightFactor = 1;
  /** accessibility: flicker gently instead of strobing */
  reduceFlashing = false;
  /** added to fear for a moment after a shock */
  shock = 0;
  /** dev: force the next event */
  forceNext: Kind | null = null;

  private timer: number = DR.firstDelay;
  private last: Kind | null = null;
  private flickerLeft = 0;
  private followLeft = 0;
  private figureCooldown = 25;
  private readonly rareUntil = new Map<Kind, number>();
  private ambientTimer = 6;
  private seenFor = 0;
  private readonly queue: Array<{ at: number; run: () => void }> = [];
  private time = 0;
  private readonly figure: THREE.Group;
  private figureSpot = -1;
  private figurePose: ((kind: 'back' | 'watch') => void) | null = null;
  private readonly owned: Array<{ dispose(): void }> = [];
  private readonly fwd = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly unsub: () => void;
  private surface: Surface = 'concrete';

  constructor(
    private readonly audio: AudioManager,
    private readonly player: PlayerController,
    private readonly camera: THREE.Camera,
    private readonly physics: Physics,
    private readonly scene: THREE.Scene,
    private ents: RoomEntities,
    private readonly bus: EventBus,
  ) {
    this.figure = this.buildFigure();
    this.figure.visible = false;
    scene.add(this.figure);
    // "Something is walking when you walk": each of your steps gets an answer from behind.
    this.unsub = bus.on('player:step', (e) => {
      if (this.followLeft <= 0) return;
      const back = DR.followDistance;
      const x = e.x + Math.sin(this.player.yaw) * back;
      const z = e.z + Math.cos(this.player.yaw) * back;
      this.after(DR.followDelay, () => this.audio.footstep(this.surface, x, e.y, z, 0.55));
    });
  }
  /** The floor the player is on: its sounds' places and where a figure may be glimpsed. */
  setEnts(ents: RoomEntities): void {
    this.ents = ents;
  }


  update(dt: number, ctx: DreadContext): void {
    this.time += dt;
    this.surface = ctx.surface;
    while (this.queue.length && this.queue[0]!.at <= this.time) this.queue.shift()!.run();

    // tension creeps up in the dark and eases under the torch
    const rate = ctx.flashlightOn ? -DR.lightFall : DR.darkRise;
    this.level = clamp(this.level + rate * dt, DR.baseLevel, 1);
    this.shock = Math.max(0, this.shock - dt * 0.6);
    this.audio.setDrone(Math.max(this.level * 0.7, ctx.fear, this.shock));

    // flashlight hesitation
    if (this.flickerLeft > 0) {
      this.flickerLeft -= dt;
      const n = Math.sin(this.time * 61) * Math.sin(this.time * 23.3);
      this.flashlightFactor = this.reduceFlashing ? 0.55 + 0.45 * Math.cos(this.time * 3) : n > 0.25 ? 1 : n > -0.2 ? 0.35 : 0.04;
      if (this.flickerLeft <= 0) this.flashlightFactor = 1;
    }
    this.ambience(dt);
    this.followLeft = Math.max(0, this.followLeft - dt);
    this.figureCooldown = Math.max(0, this.figureCooldown - dt);
    this.updateFigure(dt);

    if (ctx.quiet) {
      this.timer = Math.max(this.timer, 8);
      this.followLeft = 0;
      if (this.figure.visible) this.figure.visible = false;
    }
    this.timer -= dt * (0.6 + this.level * 0.9);
    if (this.timer <= 0 || this.forceNext) {
      const kind = this.forceNext ?? this.pick(ctx);
      this.forceNext = null;
      this.timer = DR.minGap + Math.random() * (DR.maxGap - DR.minGap);
      if (kind) this.fire(kind, ctx);
    }
  }

  /**
   * Use the creature itself for the shape in the corner of the eye (a still copy from
   * ListenerBody.makeFigure) instead of the stand-in silhouette.
   */
  setFigureModel(model: THREE.Group): void {
    for (const c of [...this.figure.children]) this.figure.remove(c);
    model.traverse((o) => {
      o.frustumCulled = false;
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
    });
    this.figure.add(model);
    this.figurePose = (model.userData.pose as ((kind: 'back' | 'watch') => void) | undefined) ?? null;
  }

  dispose(): void {
    this.unsub();
    this.scene.remove(this.figure);
    for (const o of this.owned) o.dispose();
  }

  // ------------------------------------------------------------------ events

  private pick(ctx: DreadContext): Kind | null {
    const options: Array<[Kind, number]> = [
      ['distantSlam', 1.0],
      ['stepsAbove', 1.2],
      ['scrape', 0.7],
      ['knock', 0.8],
      ['static', 0.7],
      ['whisper', ctx.flashlightOn ? 0.4 : 1.3],
      ['breath', ctx.hidden ? 1.6 : ctx.flashlightOn ? 0.3 : 0.9],
      ['flicker', ctx.flashlightOn ? 1.0 : 0],
      ['follow', ctx.hidden ? 0 : 1.1],
      ['figure', this.figureCooldown === 0 && !ctx.hidden ? 1.4 : 0],
      // a music box winding down in an empty room; a telephone ringing for no one
      ['musicBox', 0.6],
      ['phone', ctx.hidden ? 0 : 0.5],
      // her brother's voice, saying her name, from somewhere behind her
      ['name', ctx.flashlightOn ? 0.3 : 0.7],
      // "Turn around." And when you do, it is standing there.
      ['turnAround', this.figureCooldown === 0 && !ctx.hidden ? 0.6 : 0],
      // her own voice, laughing, somewhere she has not been yet
      ['laugh', 0.4],
      // everyone it took, murmuring through the wall
      ['voices', 0.7],
    ];
    const pool = options.filter(([k, w]) => w > 0 && k !== this.last && (this.rareUntil.get(k) ?? 0) <= this.time);
    const total = pool.reduce((a, [, w]) => a + w, 0);
    let r = Math.random() * total;
    for (const [k, w] of pool) {
      r -= w;
      if (r <= 0) return k;
    }
    return null;
  }

  private fire(kind: Kind, ctx: DreadContext): void {
    const spots = this.ents.soundSpots;
    const pickOf = (list: number[][] | undefined): number[] => (list && list.length ? list[Math.floor(Math.random() * list.length)]! : [0, 1.5, 8]);
    const p = this.player.position;
    switch (kind) {
      case 'distantSlam': {
        const s = pickOf(spots?.far);
        this.audio.playDistant('doorSlam', s[0]!, s[1]!, s[2]!, 1.6, 500);
        break;
      }
      case 'stepsAbove': {
        // slow heavy steps crossing the ceiling from one side to the other, then stopping overhead
        const a = spots?.above?.[0] ?? [-2, 4, 0];
        const b = spots?.above?.[1] ?? [2, 4, 0];
        const count = 5 + Math.floor(Math.random() * 3);
        for (let i = 0; i < count; i++) {
          const f = i / (count - 1);
          const tx = f < 0.75 ? a[0]! + (b[0]! - a[0]!) * (f / 0.75) : p.x;
          const tz = f < 0.75 ? a[2]! + (b[2]! - a[2]!) * (f / 0.75) : p.z;
          this.after(i * (0.85 + Math.random() * 0.25), () => this.audio.playDistant('stepHeavy', tx, a[1]!, tz, 1.5, 650));
        }
        break;
      }
      case 'scrape': {
        const s = pickOf(spots?.above);
        this.audio.playDistant('scrape', s[0]!, s[1]!, s[2]!, 1.3, 600);
        break;
      }
      case 'knock': {
        const s = pickOf(spots?.knock);
        this.audio.playDistant('knock', s[0]!, s[1]!, s[2]!, 1.4, 1800);
        break;
      }
      case 'static': {
        const s = spots?.radio ?? [0, 1, 0];
        const at = { x: s[0]!, y: s[1]!, z: s[2]! };
        this.audio.playEffect('static', at.x, at.y, at.z, 0.7);
        // sometimes there is a voice in it
        const r = Math.random();
        if (r < 0.45) this.after(0.6, () => this.audio.playSample(r < 0.22 ? 'evp_1' : 'evp_2', at, 0.8, { fallback: 'whisper' }));
        else if (r < 0.7) this.after(0.9, () => this.audio.playEffect('whisper', at.x, at.y, at.z, 0.35));
        break;
      }
      case 'whisper':
      case 'breath': {
        // right behind the player's shoulder
        const side = Math.random() < 0.5 ? -0.5 : 0.5;
        const x = p.x + Math.sin(this.player.yaw) * 0.7 + Math.cos(this.player.yaw) * side;
        const z = p.z + Math.cos(this.player.yaw) * 0.7 - Math.sin(this.player.yaw) * side;
        if (kind === 'whisper') {
          const word = WHISPERS[Math.floor(Math.random() * WHISPERS.length)]!;
          this.audio.playSample(word, { x, y: p.y + 1.55, z }, 0.55, { refDistance: 0.6, fallback: 'whisper' });
        } else this.audio.playEffect('exhale', x, p.y + 1.55, z, 0.7);
        break;
      }
      case 'turnAround': {
        // whispered at the back of the neck; the figure is placed where they are not looking,
        // which is exactly where they will look next
        const x = p.x + Math.sin(this.player.yaw) * 0.5;
        const z = p.z + Math.cos(this.player.yaw) * 0.5;
        this.audio.playSample('whisper_turn', { x, y: p.y + 1.6, z }, 0.6, { refDistance: 0.6, fallback: 'whisper' });
        this.figureCooldown = 0;
        this.after(0.4, () => this.placeFigure());
        break;
      }
      case 'laugh': {
        const s = pickOf(spots?.far);
        this.audio.playSample('laugh', { x: s[0]!, y: s[1]!, z: s[2]! }, 0.9, { lowpassHz: 2600, refDistance: 3 });
        break;
      }
      case 'voices': {
        const s = pickOf(spots?.knock);
        this.audio.playSample('babble', { x: s[0]!, y: s[1]!, z: s[2]! }, 0.7, { lowpassHz: 1100, refDistance: 2 });
        break;
      }
      case 'flicker':
        this.flickerLeft = 0.7 + Math.random() * 0.9;
        break;
      case 'follow':
        this.followLeft = DR.followSeconds;
        break;
      case 'figure':
        this.placeFigure();
        break;
      case 'musicBox': {
        const s = pickOf(spots?.far);
        this.audio.playDistant('musicBox', s[0]!, s[1]!, s[2]!, 1.1, 2600);
        break;
      }
      case 'phone': {
        const s = pickOf(spots?.far);
        this.audio.playDistant('phone', s[0]!, s[1]!, s[2]!, 1.0, 2200);
        break;
      }
      case 'name': {
        // five metres behind, a little to one side: just where nobody can be
        const side = Math.random() < 0.5 ? -1.2 : 1.2;
        const x = p.x + Math.sin(this.player.yaw) * 5 + Math.cos(this.player.yaw) * side;
        const z = p.z + Math.cos(this.player.yaw) * 5 - Math.sin(this.player.yaw) * side;
        this.audio.playVoice('lure_mara', { x, y: p.y + 1.5, z }, 0.75);
        this.level = Math.max(this.level, 0.8);
        break;
      }
    }
    const rare = RARE[kind];
    if (rare) this.rareUntil.set(kind, this.time + rare);
    this.last = kind;
    this.bus.emit('dread:event', { kind });
    void ctx;
  }

  /**
   * The building settling: a creak, a drip, a cooling pipe ticking, somewhere a few metres off in
   * the dark. Not events, just enough that silence is never quite empty.
   */
  private ambience(dt: number): void {
    this.ambientTimer -= dt;
    if (this.ambientTimer > 0) return;
    this.ambientTimer = 4 + Math.random() * 9;
    const p = this.player.position;
    const a = Math.random() * Math.PI * 2;
    const d = 3 + Math.random() * 7;
    const r = Math.random();
    const name = r < 0.4 ? 'creak' : r < 0.7 ? 'drip' : 'tick';
    const y = name === 'drip' ? 0.2 : 1 + Math.random() * 1.6;
    this.audio.playDistant(name, p.x + Math.cos(a) * d, y, p.z + Math.sin(a) * d, name === 'creak' ? 0.5 : 0.35, name === 'creak' ? 1800 : 6000);
  }

  // ------------------------------------------------------------------ the figure

  private placeFigure(): void {
    const list = this.ents.apparitions ?? [];
    this.camera.getWorldDirection(this.fwd);
    const candidates: number[] = [];
    list.forEach((s, i) => {
      this.to.set(s.p[0]! - this.camera.position.x, 0, s.p[2]! - this.camera.position.z);
      const dist = this.to.length();
      if (dist < DR.figureMinDistance) return;
      this.to.multiplyScalar(1 / dist);
      // only ever appears where the player is NOT looking
      if (this.to.x * this.fwd.x + this.to.z * this.fwd.z < 0.25) candidates.push(i);
    });
    if (!candidates.length) return;
    const i = candidates[Math.floor(Math.random() * candidates.length)]!;
    const s = list[i]!;
    this.figure.position.set(s.p[0]!, s.p[1]!, s.p[2]!);
    this.figure.rotation.y = s.yawDeg * DEG;
    if (this.figurePose) {
      // with its back to you, head hung; or facing you, head rolled over onto its shoulder
      const back = Math.random() < 0.5;
      if (back) this.figure.rotation.y += Math.PI;
      this.figurePose(back ? 'back' : 'watch');
    }
    this.figure.visible = true;
    this.figureSpot = i;
    this.seenFor = 0;
    this.figureCooldown = DR.figureCooldown;
  }

  private updateFigure(dt: number): void {
    if (!this.figure.visible) return;
    this.camera.getWorldDirection(this.fwd);
    this.to.set(this.figure.position.x, this.figure.position.y + 1.6, this.figure.position.z).sub(this.camera.position);
    const dist = this.to.length();
    this.to.multiplyScalar(1 / dist);
    const looking = this.to.dot(this.fwd) > 0.86;
    const hit = looking ? this.physics.castRay(this.camera.position, this.to, dist) : null;
    const clear = looking && (hit === null || hit > dist - 0.6);
    if (clear) this.seenFor += dt;
    // gone the moment it is properly seen, or if the player walks up to it
    if (this.seenFor >= DR.figureSeenSeconds || dist < 2.2) {
      this.figure.visible = false;
      this.figureSpot = -1;
      // the world goes dead silent except for a ringing in the ears, then the swell hits
      this.audio.dropout(1.3);
      this.audio.playInHead('tinnitus', 0.06);
      this.after(1.0, () => this.audio.playFlat('sting', 0.85));
      this.flickerLeft = 0.9;
      this.shock = 1;
      this.level = 1;
      this.timer = Math.max(this.timer, 12); // then leave them alone with it
    }
  }

  /** A tall, thin, wrong-jointed silhouette. Almost black, so it reads only against light. */
  private buildFigure(): THREE.Group {
    const g = new THREE.Group();
    g.name = 'figure';
    const mat = new THREE.MeshBasicMaterial({ color: 0x030304, fog: true });
    this.owned.push(mat);
    const part = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, rz = 0): void => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, 0, rz);
      g.add(m);
      this.owned.push(geo);
    };
    part(new THREE.CapsuleGeometry(0.15, 0.75, 4, 10), 0, 1.5, 0, 0.12); // torso, stooped
    part(new THREE.CapsuleGeometry(0.07, 0.95, 4, 8), -0.11, 0.55, 0); // legs
    part(new THREE.CapsuleGeometry(0.07, 0.95, 4, 8), 0.11, 0.55, 0);
    part(new THREE.CapsuleGeometry(0.045, 1.15, 4, 8), -0.26, 1.3, 0.05, 0.08, 0.06); // arms reach the knees
    part(new THREE.CapsuleGeometry(0.045, 1.15, 4, 8), 0.26, 1.3, 0.05, 0.08, -0.06);
    part(new THREE.CapsuleGeometry(0.06, 0.16, 4, 8), 0, 2.08, 0.1, 0.7); // bowed neck
    part(new THREE.SphereGeometry(0.115, 12, 10), 0.03, 2.16, 0.24, 0, 0.25); // head, hung forward and tilted
    return g;
  }

  private after(seconds: number, run: () => void): void {
    this.queue.push({ at: this.time + seconds, run });
    this.queue.sort((a, b) => a.at - b.at);
  }
}
