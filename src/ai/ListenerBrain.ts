import { TUNING } from '../engine/core';
import type { NoiseEvent } from '../gameplay/NoiseSystem';
import type { NavPoint } from './NavGrid';

const L = TUNING.listener;

export type ListenerState = 'DORMANT' | 'PATROL' | 'SUSPICIOUS' | 'INVESTIGATE' | 'SEARCH' | 'CHASE' | 'ATTACK' | 'STAGGERED' | 'LURE';

export interface Difficulty {
  hearing: number;
  chaseSpeed: number;
  randomCheck: number;
  decay: number;
}

/** What the brain needs to know about the level. */
export interface BrainWorld {
  /** walking distance; this is how walls muffle sound */
  pathDistance(ax: number, az: number, bx: number, bz: number): number;
  patrol: NavPoint[];
  /** where it stands to open each hiding spot */
  hidingSpots: Array<{ id: string; x: number; z: number }>;
  random(): number;
}

export interface BrainInput {
  dt: number;
  selfX: number;
  selfZ: number;
  /** noise events emitted since the last update */
  heard: readonly NoiseEvent[];
  playerX: number;
  playerZ: number;
  /** id of the hiding spot the player is inside, or null */
  playerHiddenIn: string | null;
  /** the player made a sound within the last few seconds */
  playerNoisyRecently: boolean;
  /** the body has reached the current target */
  arrived: boolean;
}

export interface BrainOutput {
  /** it has caught the player: play the grab */
  attack: boolean;
  /** it opens this hiding spot this tick */
  openSpot: string | null;
  /** play a mimicked voice from its position */
  lure: boolean;
  chaseStarted: boolean;
  chaseEnded: boolean;
  /** it finished walking away and is gone */
  left: boolean;
}

const lerpRange = (r: number[], t: number): number => (r[0] ?? 0) + ((r[1] ?? 0) - (r[0] ?? 0)) * t;

/**
 * The Listener's mind. It is blind: everything it knows comes from noise
 * events (weakened by walking distance) and from touching the player.
 *
 *   DORMANT -> PATROL -> SUSPICIOUS -> INVESTIGATE -> SEARCH -> CHASE -> ATTACK
 *   plus STAGGERED (a door slammed into it) and LURE (it mimics a voice).
 *
 * Pure logic: no rendering, physics or audio. The body asks it where to go
 * and how fast; the game acts on the outputs.
 */
export class ListenerBrain {
  state: ListenerState = 'DORMANT';
  /** 0..1+ : fills with heard noise, drains over time */
  awareness = 0;
  /** where it wants to be; null = stand still */
  target: NavPoint | null = null;
  /** metres per second it wants to move at */
  speed = 0;
  /** what it turns its head toward while standing */
  attention: NavPoint | null = null;
  lastHeard: NavPoint | null = null;
  sinceHeard = Infinity;
  /** set while it is walking off to leave the player alone */
  leaving = false;
  patrolLoops = 0;
  /** scripted first hunt: it searches but never opens a hiding place */
  mercy = false;
  /**
   * It lost you, and instead of wandering off it stands where it is, utterly silent (no breath, no
   * clicks), listening harder than ever. When it gives up it breathes again, and walks away.
   */
  ambush = false;

  private timer = 0;
  private lingering = false;
  private patrolIndex = 0;
  private lureCooldown: number = L.lureMinInterval * 0.5;
  private searchQueue: Array<{ id: string; x: number; z: number }> = [];
  private checking = false;
  private exitPoint: NavPoint | null = null;
  private attacked = false;
  private dwell = 0;

  constructor(
    private readonly world: BrainWorld,
    public difficulty: Difficulty,
  ) {}

  /** Director: start hunting the building. */
  wake(): void {
    if (this.state !== 'DORMANT') return;
    this.leaving = false;
    this.patrolLoops = 0;
    this.patrolIndex = 0;
    this.enter('PATROL');
  }

  /** Director: walk to `exit` and disappear, giving the player a rest. */
  leave(exit: NavPoint): void {
    this.leaving = true;
    this.exitPoint = exit;
    this.awareness = 0;
    this.enter('PATROL');
  }

  /** Let it call out in a stolen voice at its next stop (the story wants the first lure soon). */
  lureSoon(): void {
    this.lureCooldown = 0;
  }

  /** A slammed door caught it. */
  stagger(): void {
    if (this.state === 'DORMANT' || this.state === 'ATTACK') return;
    this.enter('STAGGERED');
  }

  /** Back to nothing (checkpoint reload). */
  reset(): void {
    this.state = 'DORMANT';
    this.awareness = 0;
    this.target = null;
    this.speed = 0;
    this.lastHeard = null;
    this.sinceHeard = Infinity;
    this.leaving = false;
    this.attacked = false;
    this.searchQueue = [];
    this.mercy = false;
    this.ambush = false;
  }

  update(i: BrainInput): BrainOutput {
    const out: BrainOutput = { attack: false, openSpot: null, lure: false, chaseStarted: false, chaseEnded: false, left: false };
    const dt = i.dt;
    const before = this.state;

    // ---- hearing
    let heardNow = false;
    for (const e of i.heard) {
      const radius = e.radius * this.difficulty.hearing * (this.ambush ? L.ambush.hearing : 1);
      if (radius <= 0) continue;
      const d = this.world.pathDistance(e.x, e.z, i.selfX, i.selfZ);
      const loud = Math.max(0, 1 - d / radius);
      if (loud <= 0) continue;
      heardNow = true;
      this.awareness = Math.min(1.25, this.awareness + L.awareness.gainPerLoudness * loud);
      this.lastHeard = { x: e.x, z: e.z };
    }
    if (heardNow) this.sinceHeard = 0;
    else this.sinceHeard += dt;
    if (!heardNow && this.state !== 'DORMANT') {
      this.awareness = Math.max(0, this.awareness - L.awareness.decayPerSecond * this.difficulty.decay * dt);
    }

    // ---- touch: it walks into you
    const distPlayer = Math.hypot(i.playerX - i.selfX, i.playerZ - i.selfZ);
    if (this.state !== 'DORMANT' && i.playerHiddenIn === null && distPlayer < L.touchRadius) {
      this.awareness = Math.max(this.awareness, L.awareness.chase);
      this.lastHeard = { x: i.playerX, z: i.playerZ };
      this.sinceHeard = 0;
    }

    const A = L.awareness;
    switch (this.state) {
      case 'DORMANT':
        this.target = null;
        this.speed = 0;
        break;

      case 'PATROL': {
        if (!this.leaving) {
          if (this.awareness >= A.chase) { this.enter('CHASE'); break; }
          if (this.awareness >= A.investigate) { this.enter('INVESTIGATE'); break; }
          if (this.awareness >= A.suspicious) { this.enter('SUSPICIOUS'); break; }
        } else if (this.awareness >= A.investigate) {
          // a clear enough noise turns it back even while it is leaving
          this.leaving = false;
          this.enter(this.awareness >= A.chase ? 'CHASE' : 'INVESTIGATE');
          break;
        }
        if (this.leaving && this.exitPoint) {
          this.target = this.exitPoint;
          this.speed = L.speed.patrol * 1.25;
          if (i.arrived) {
            this.leaving = false;
            this.enter('DORMANT');
            out.left = true;
          }
          break;
        }
        this.lureCooldown -= dt;
        if (this.timer > 0) {
          // stopped, listening
          this.timer -= dt;
          this.speed = 0;
          this.target = null;
          break;
        }
        const wp = this.world.patrol[this.patrolIndex % Math.max(1, this.world.patrol.length)];
        if (!wp) break;
        this.target = wp;
        this.speed = L.speed.patrol;
        if (i.arrived) {
          this.patrolIndex++;
          if (this.patrolIndex % this.world.patrol.length === 0) this.patrolLoops++;
          this.timer = lerpRange(L.listenPause, this.world.random());
          if (this.lureCooldown <= 0 && this.world.random() < 0.5) this.enter('LURE');
        }
        break;
      }

      case 'SUSPICIOUS':
        this.speed = 0;
        this.target = null;
        this.attention = this.ambush ? null : this.lastHeard;
        this.timer -= dt;
        if (this.awareness >= A.chase) this.enter('CHASE');
        else if (this.awareness >= A.investigate) this.enter('INVESTIGATE');
        else if (this.timer <= 0) this.enter(this.awareness >= A.suspicious ? 'INVESTIGATE' : 'PATROL');
        break;

      case 'INVESTIGATE':
        if (this.awareness >= A.chase) { this.enter('CHASE'); break; }
        if (heardNow) this.lingering = false; // a new sound: go there instead
        if (this.lingering) {
          this.speed = 0;
          this.target = null;
          this.timer -= dt;
          if (this.timer <= 0) this.enter('SEARCH', i);
          break;
        }
        this.target = this.lastHeard;
        this.speed = L.speed.investigate;
        if (i.arrived || !this.target) {
          this.lingering = true;
          this.timer = lerpRange(L.investigateLinger, this.world.random());
        }
        break;

      case 'SEARCH': {
        if (this.awareness >= A.chase && this.sinceHeard < L.chaseLoseSeconds) { this.enter('CHASE'); break; }
        const spot = this.searchQueue[0];
        if (!spot) {
          // it found nothing: it lets the matter drop rather than circling back to the same sound...
          this.awareness = Math.min(this.awareness, A.suspicious * 0.5);
          // ...or it does not move at all, and waits in the silence for you to come out
          if (!this.mercy && this.world.random() < L.ambush.chance) {
            this.enter('SUSPICIOUS');
            this.ambush = true;
            this.timer = lerpRange(L.ambush.seconds, this.world.random());
          } else this.enter('PATROL');
          break;
        }
        if (!this.checking) {
          this.target = spot;
          this.speed = L.speed.search;
          if (i.arrived) {
            this.checking = true;
            this.timer = L.searchSpotSeconds;
          }
          break;
        }
        // standing at the spot, deciding
        this.speed = 0;
        this.target = null;
        this.attention = spot;
        this.timer -= dt;
        if (this.timer > 0) break;
        const playerInside = i.playerHiddenIn === spot.id;
        const opens = !this.mercy && ((playerInside && i.playerNoisyRecently) || this.world.random() < this.difficulty.randomCheck);
        if (opens) {
          out.openSpot = spot.id;
          if (playerInside) { this.enter('ATTACK'); break; }
        }
        this.searchQueue.shift();
        this.checking = false;
        break;
      }

      case 'CHASE':
        this.target = this.lastHeard;
        this.speed = L.speed.chase * this.difficulty.chaseSpeed;
        if (i.playerHiddenIn === null && distPlayer < L.attackRange) { this.enter('ATTACK'); break; }
        if (this.sinceHeard >= L.chaseLoseSeconds) {
          // lost it: drop below chase so the search cannot throw it straight back into a chase
          this.awareness = Math.min(this.awareness, A.investigate);
          this.enter('SEARCH', i);
        } else if (i.arrived) {
          // at the last sound with nothing to touch: the body stops by itself and it listens
          // ...and if the sound keeps coming from a hiding place right beside it, it opens it
          const spot = this.world.hidingSpots.find((s) => Math.hypot(s.x - i.selfX, s.z - i.selfZ) < 1.5);
          if (spot && this.sinceHeard < 1.5 && !this.mercy) {
            this.dwell += dt;
            this.attention = spot;
            if (this.dwell >= L.searchSpotSeconds) {
              this.dwell = 0;
              out.openSpot = spot.id;
              if (i.playerHiddenIn === spot.id) this.enter('ATTACK');
            }
          } else this.dwell = Math.max(0, this.dwell - dt);
        } else this.dwell = 0;
        break;

      case 'ATTACK':
        this.speed = 0;
        this.target = null;
        if (!this.attacked) {
          this.attacked = true;
          out.attack = true;
        }
        this.timer -= dt;
        if (this.timer <= 0) this.enter('DORMANT');
        break;

      case 'STAGGERED':
        this.speed = 0;
        this.target = null;
        this.timer -= dt;
        if (this.timer <= 0) this.enter(this.sinceHeard < L.chaseLoseSeconds ? 'CHASE' : 'SEARCH', i);
        break;

      case 'LURE':
        this.speed = 0;
        this.target = null;
        if (this.timer === L.lureSeconds) out.lure = true;
        this.timer -= dt;
        if (this.awareness >= A.investigate) this.enter('INVESTIGATE');
        else if (this.timer <= 0) this.enter('PATROL');
        break;
    }

    out.chaseStarted = before !== 'CHASE' && this.state === 'CHASE';
    out.chaseEnded = before === 'CHASE' && this.state !== 'CHASE' && this.state !== 'ATTACK';
    return out;
  }

  private enter(state: ListenerState, i?: BrainInput): void {
    this.state = state;
    this.ambush = false;
    this.lingering = false;
    this.checking = false;
    this.attention = null;
    switch (state) {
      case 'SUSPICIOUS':
        this.timer = L.suspiciousSeconds;
        break;
      case 'SEARCH': {
        const sx = i?.selfX ?? 0;
        const sz = i?.selfZ ?? 0;
        this.searchQueue = this.world.hidingSpots
          .map((s) => ({ s, d: this.world.pathDistance(sx, sz, s.x, s.z) }))
          .filter((e) => e.d <= L.searchRadius)
          .sort((a, b) => a.d - b.d)
          .map((e) => e.s);
        break;
      }
      case 'ATTACK':
        this.timer = L.attackSeconds;
        this.attacked = false;
        break;
      case 'STAGGERED':
        this.timer = L.staggerSeconds;
        break;
      case 'LURE':
        this.timer = L.lureSeconds;
        this.lureCooldown = L.lureMinInterval;
        break;
      case 'PATROL':
        this.timer = 0;
        break;
      case 'DORMANT':
        this.awareness = 0;
        this.target = null;
        this.speed = 0;
        break;
      default:
        break;
    }
  }
}

const D = TUNING.director;

export type DirectorCommand = 'none' | 'wake' | 'leave';

export interface DirectorInput {
  dt: number;
  state: ListenerState;
  leaving: boolean;
  patrolLoops: number;
  chaseEnded: boolean;
  /** the player is in a hiding spot and the Listener is standing close to it */
  campingHiddenPlayer: boolean;
}

/**
 * Pacing. Dread needs rest: after a chase the Listener is sent away for a
 * minute or more, it never waits outside your hiding place for long, and if
 * things have been quiet too long it comes back.
 */
export class Director {
  /** seconds until it may appear again */
  awayTimer: number = D.firstAppearance;
  private campTimer = 0;
  private relief = false;
  /** seconds the Listener has been active, and total, for the 60 percent rule */
  activeSeconds = 0;
  totalSeconds = 0;

  constructor(private readonly random: () => number = Math.random) {}

  update(i: DirectorInput): DirectorCommand {
    this.totalSeconds += i.dt;
    if (i.state !== 'DORMANT') this.activeSeconds += i.dt;

    if (i.state === 'DORMANT') {
      this.campTimer = 0;
      this.awayTimer -= i.dt;
      if (this.awayTimer <= 0) {
        this.relief = false;
        return 'wake';
      }
      return 'none';
    }
    if (i.leaving) return 'none';

    if (i.chaseEnded) this.relief = true;
    // once the search after a chase is over, go away for a long rest
    if (this.relief && i.state === 'PATROL') {
      this.relief = false;
      this.awayTimer = D.reliefAfterChase[0]! + (D.reliefAfterChase[1]! - D.reliefAfterChase[0]!) * this.random();
      return 'leave';
    }
    // never camp a hiding spot the player is in
    this.campTimer = i.campingHiddenPlayer ? this.campTimer + i.dt : 0;
    if (this.campTimer >= D.maxCampSeconds && i.state !== 'CHASE' && i.state !== 'ATTACK') {
      this.campTimer = 0;
      this.awayTimer = 35 + 25 * this.random();
      return 'leave';
    }
    // an uneventful patrol does not go on forever
    if (i.state === 'PATROL' && i.patrolLoops >= 2) {
      this.awayTimer = Math.min(D.safeTooLong, 50 + 70 * this.random());
      return 'leave';
    }
    return 'none';
  }

  reset(): void {
    this.awayTimer = 30;
    this.campTimer = 0;
    this.relief = false;
  }
}
