import * as THREE from 'three';
import type { ListenerBody } from '../ai/ListenerBody';
import type { ListenerBrain } from '../ai/ListenerBrain';
import type { Disposable } from '../engine/core';
import type { AudioManager, LoopHandle } from './AudioManager';

/** Breath loudness and speed for each thing it can be doing. 0 = it holds its breath. */
const BREATH: Record<string, [gain: number, rate: number]> = {
  DORMANT: [0, 1],
  PATROL: [0.55, 1],
  INVESTIGATE: [0.65, 1.12],
  SEARCH: [0.6, 1.04],
  CHASE: [1, 1.45],
  ATTACK: [1, 1.6],
  STAGGERED: [0.85, 0.8],
  // listening, and calling out in a stolen voice: no breath at all
  SUSPICIOUS: [0, 1],
  LURE: [0, 1],
};

/** The murmur of every voice it took, coming from its body while it wanders. */
const BABBLE: Record<string, number> = { PATROL: 0.3, SEARCH: 0.22, INVESTIGATE: 0.15 };

/** Every sample the creature uses, fetched as soon as audio starts so the first scream is not late. */
export const CREATURE_SAMPLES = [
  'breath', 'babble', 'inhale', 'shriek', 'groan_1', 'groan_2', 'groan_3',
  'click_1', 'click_2', 'click_3', 'click_4',
  'whisper_mara', 'whisper_behind', 'whisper_hears', 'whisper_breathe', 'whisper_turn', 'whisper_here',
  'laugh', 'evp_1', 'evp_2',
];

/**
 * The Listener's own sounds, driven by what its brain is doing.
 *
 * It breathes: a wet, rattling breath that follows its head. The moment it hears something the
 * breath stops dead, and the silence is the warning. It draws in a sharp, tasting breath when it
 * turns toward a sound and screams when it runs. While it wanders it groans words it has taken,
 * smeared and slowed, and close up there is a murmur of every voice it took.
 */
export class CreatureVoice implements Disposable {
  private breath: LoopHandle | null = null;
  private babble: LoopHandle | null = null;
  private lastState = 'DORMANT';
  private groanTimer = 8;
  private readonly head = new THREE.Vector3();

  constructor(private readonly audio: AudioManager) {}

  /** Call once audio has started (after the first user gesture). */
  start(): void {
    if (this.breath) return;
    for (const s of CREATURE_SAMPLES) void this.audio.loadSample(s);
    this.breath = this.audio.loopSample('breath', 1.3);
    this.babble = this.audio.loopSample('babble', 0.9);
  }

  update(dt: number, body: ListenerBody | null, brain: ListenerBrain | null, chaseStarted: boolean): void {
    if (!this.breath || !this.babble) return;
    const active = !!body?.active && !!brain;
    const state = active ? brain!.state : 'DORMANT';
    if (active) {
      body!.headPosition(this.head);
      this.breath.setPosition(this.head.x, this.head.y - 0.05, this.head.z);
      this.babble.setPosition(this.head.x, this.head.y - 0.4, this.head.z);
    }
    const [g, rate] = BREATH[state] ?? [0.5, 1];
    // it stops breathing the instant it hears you; it starts again slowly
    this.breath.setGain(active ? g : 0, g === 0 ? 0.04 : 0.6);
    this.breath.setRate(rate);
    this.babble.setGain(active ? BABBLE[state] ?? 0 : 0, 0.8);

    if (active && state !== this.lastState) {
      if (state === 'SUSPICIOUS' && (this.lastState === 'PATROL' || this.lastState === 'SEARCH' || this.lastState === 'INVESTIGATE')) {
        this.audio.playSample('inhale', this.head, 0.9);
      }
    }
    if (active && chaseStarted) this.audio.playSample('shriek', this.head, 1.4, { refDistance: 3 });
    if (active && (state === 'PATROL' || state === 'SEARCH')) {
      this.groanTimer -= dt;
      if (this.groanTimer <= 0) {
        this.groanTimer = 11 + Math.random() * 14;
        this.audio.playSample(`groan_${1 + Math.floor(Math.random() * 3)}`, this.head, 0.85, { refDistance: 2.5 });
      }
    }
    this.lastState = state;
  }

  dispose(): void {
    this.breath?.stop();
    this.babble?.stop();
    this.breath = null;
    this.babble = null;
  }
}
