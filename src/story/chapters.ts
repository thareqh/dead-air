import * as THREE from 'three';
import type { ListenerBody } from '../ai/ListenerBody';
import type { ListenerBrain } from '../ai/ListenerBrain';
import type { AudioManager } from '../audio/AudioManager';
import type { CloseUp } from '../gameplay/CloseUp';
import type { StringKey } from '../engine/core';
import type { Door, HidingSpot, Pickup } from '../gameplay/Entities';
import type { Fixture, FixtureOptions } from '../gameplay/Fixtures';
import type { Inventory } from '../gameplay/logic';
import type { NoiseSystem } from '../gameplay/NoiseSystem';
import type { PlayerController } from '../gameplay/PlayerController';
import type { Hud } from '../ui/Hud';
import type { Overlays } from '../ui/Overlays';
import type { BakedRoom, RoomEntities } from '../world/BakedRoom';
import type { Sequencer } from './Sequencer';
import { makeKey, makeTapeBox } from '../gameplay/Inspector';
import type { Hot } from '../gameplay/CloseUp';

export interface Line { speaker: string; text: string; seconds: number }
export interface StoryData {
  tapes: Record<string, { title: string; lines: Line[] }>;
  notes: Record<string, { title: string; body: string }>;
  objectives: Record<string, string>;
  hints: Record<string, string>;
}

/** What a chapter's script may touch. main.ts builds it; the scripts never reach past it. */
export interface ChapterCtx {
  readonly flags: Record<string, boolean | number | string>;
  readonly ents: RoomEntities;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly player: PlayerController;
  readonly inventory: Inventory;
  readonly hud: Hud;
  readonly overlays: Overlays;
  readonly audio: AudioManager;
  readonly noise: NoiseSystem;
  readonly sequencer: Sequencer;
  readonly doors: Door[];
  readonly pickups: Pickup[];
  readonly spots: HidingSpot[];
  readonly baked: BakedRoom | null;
  readonly story: StoryData;
  /** where this floor's own origin sits in the building (positions written in the floor's coordinates add this) */
  readonly origin: THREE.Vector3;
  brain(): ListenerBrain | null;
  body(): ListenerBody | null;
  /** hiding in a locker */
  hidden(): boolean;
  /** dying, the chapter over, or a cinematic running */
  busy(): boolean;
  addFixture(o: FixtureOptions): Fixture;
  material(name: string): THREE.MeshStandardMaterial;
  inventoryChanged(): void;
  saveNow(): void;
  syncWorld(): void;
  endChapter(card?: { title: string; sub: string }, next?: string | null): void;
  /** go on down to the next floor (the lift, the bulkhead) */
  travelOn(): void;
  /** a real-time light from the pool made at boot (adding a light mid-game would recompile every material) */
  pointLight(color: THREE.ColorRepresentation, intensity: number, distance: number): THREE.PointLight;
  /** play a tape (its voice clip if there is one, else its script as subtitles) */
  playTape(id: string, onEnd?: () => void): void;
  /** a voiced line (clip id) with a subtitle; '' as speaker is a thought */
  say(clip: string | null, speaker: string, text: string, seconds: number, at?: THREE.Vector3): void;
  /** make it come to (x, z): from out of sight if it is away */
  hunt(x: number, z: number, awareness: number): void;
  /** keep the director's hands off the Listener while a scene steers it */
  setScripted(on: boolean): void;
  /** wading: footsteps splash and carry twice as far */
  setWading(on: boolean): void;
  setFade(to: number, seconds: number): void;
  /** lean in to a thing and work it with its own parts */
  readonly closeUp: CloseUp;
  /** a rendered paper texture (labels, notes) by name */
  paper(name: string): THREE.Texture | null;
  /** a real wall keypad, worked in a close-up */
  makeKeypad(o: { id: string; at: number[]; yawDeg: number; code: string; enabled: () => boolean; onOpen: () => void }): { setLed(c: number): void };
  t(key: StringKey): string;
}

export interface ChapterScript {
  /** the chapter that follows, or null for the last one */
  readonly next: string | null;
  readonly card: { title: StringKey; sub: StringKey };
  objective(): string;
  /** a nudge after a while without progress */
  hint(): string | null;
  /** changes whenever the player makes progress (resets the hint timer) */
  progressKey(): string;
  intro(): void;
  frame(dt: number): void;
  /** called before the default handling of a pickup; true means it was handled here */
  onTake?(item: string): boolean;
  onRead?(id: string): void;
  onKeypad?(id: string): void;
  /** a story event from a sequence this chapter owns */
  storyEvent?(name: string, arg?: string | number): void;
}

const v3 = (p: number[] | undefined, out = new THREE.Vector3()): THREE.Vector3 => out.set(p?.[0] ?? 0, p?.[1] ?? 0, p?.[2] ?? 0);
export const inBox = (x: number, z: number, min: number[], max: number[]): boolean => x >= (min[0] ?? 0) && x <= (max[0] ?? 0) && z >= (min[1] ?? 0) && z <= (max[1] ?? 0);

// ------------------------------------------------------------------ Chapter 2: the archive

/** The answer-day reels in the order they were cut (green logbook, N08). */
const REELS = ['reel:T07', 'reel:T08', 'reel:T09'];

export class Chapter2 implements ChapterScript {
  readonly next = 'ch3';
  readonly card = { title: 'card.ch2', sub: 'card.ch2sub' } as const;
  private readonly readerAt = new THREE.Vector3();
  /** a reel on each deck once one is threaded there; they turn while the reels play */
  private readonly deckReels: THREE.Group[] = [];
  /** the carried reels, laid out on the desk in front of the reader while leaning in to it */
  private readonly deskBoxes = new Map<string, THREE.Object3D>();
  private laidOut = false;
  private playing = false;
  /** the lift's key switch: the key goes in and turns */
  private keyTurn = -1;
  private liftKey: THREE.Object3D | null = null;
  private liftLamp: THREE.Mesh | null = null;
  private loudTimer = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly c: ChapterCtx) {
    const R = c.ents.reader;
    if (R) {
      v3(R.at, this.readerAt);
      c.addFixture({
        id: R.id,
        at: R.at,
        radius: R.radius,
        prompt: () => 'prompt.reader',
        enabled: () => c.flags.code !== true && !this.playing,
        onTap: () => this.useReader(),
      }).addMarker([1.6, 0.66, 0.4]);
      // reels for the decks: steel flanges, a brown pack of tape, a tail of red leader
      const steel = new THREE.MeshStandardMaterial({ color: '#9a9e9b', metalness: 0.75, roughness: 0.32 });
      const brown = new THREE.MeshStandardMaterial({ color: '#2b1d13', roughness: 0.55 });
      const red = new THREE.MeshStandardMaterial({ color: '#9a1d15', roughness: 0.5 });
      for (const d of R.decks ?? []) {
        const g = new THREE.Group();
        const flange = new THREE.CylinderGeometry(0.1, 0.1, 0.003, 40).rotateX(Math.PI / 2);
        for (const z of [-0.011, 0.011]) {
          const f = new THREE.Mesh(flange, steel);
          f.position.z = z;
          g.add(f);
        }
        const pack = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.019, 40).rotateX(Math.PI / 2), brown);
        g.add(pack);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.03, 16).rotateX(Math.PI / 2), steel);
        g.add(hub);
        for (const a of [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3]) {
          const cutout = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.05, 0.004), brown);
          cutout.position.set(Math.sin(a) * 0.045, Math.cos(a) * 0.045, -0.0125);
          cutout.rotation.z = -a;
          g.add(cutout);
        }
        const leader = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.0065, 0.019), red);
        leader.position.set(0.05, -0.07, 0);
        leader.rotation.z = -0.5;
        g.add(leader);
        g.position.set(d[0] ?? 0, d[1] ?? 0, (d[2] ?? 0) - 0.012);
        g.traverse((o) => (o.castShadow = true));
        g.visible = false;
        c.scene.add(g);
        this.deckReels.push(g);
      }
      // a clamp lamp on the reader's lid, still burning: the booth's one practical light
      const lampMetal = new THREE.MeshStandardMaterial({ color: '#2d3330', metalness: 0.5, roughness: 0.5 });
      const lamp = new THREE.Group();
      const deckTop = (R.decks?.[0]?.[1] ?? this.readerAt.y + 0.12) + 0.22;
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.34, 8), lampMetal);
      arm.position.set(0, 0.17, 0);
      arm.rotation.x = -0.5;
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.1, 18, 1, true), lampMetal);
      shade.position.set(0, 0.3, -0.16);
      shade.rotation.x = -2.2;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 8), new THREE.MeshBasicMaterial({ color: '#ffd9a0' }));
      bulb.position.set(0, 0.275, -0.17);
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.06), lampMetal);
      lamp.add(arm, shade, bulb, clamp);
      lamp.position.set(this.readerAt.x + 0.1, deckTop, this.readerAt.z + 0.12);
      lamp.rotation.y = 0.35;
      lamp.traverse((o) => (o.castShadow = o !== bulb));
      c.scene.add(lamp);
      const glow = c.pointLight('#ffcf94', 2.0, 3.0);
      glow.position.set(this.readerAt.x, deckTop + 0.22, this.readerAt.z - 0.3);
      // the lift call panel's key switch (the key itself appears when she puts it in)
      const lift = c.doors.find((d) => d.id === 'door_lift');
      const brass = new THREE.MeshStandardMaterial({ color: '#9a7a3e', metalness: 0.85, roughness: 0.3 });
      const O = c.origin;
      const liftParts = new THREE.Group();
      liftParts.position.copy(O);
      c.scene.add(liftParts);
      const lock = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 20).rotateZ(Math.PI / 2), brass);
      lock.position.set(20.952, 1.17, -9.75);
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.012, 0.0025), new THREE.MeshBasicMaterial({ color: '#111' }));
      slot.position.set(20.945, 1.17, -9.75);
      liftParts.add(lock, slot);
      const key = makeKey(c.paper('key_lift'), brass, c.material('paper'));
      // shaft pointing into the panel, blade upright, bow toward her
      key.rotation.set(Math.PI / 2, 0, 0);
      key.position.set(20.915, 1.17, -9.75);
      key.visible = false;
      liftParts.add(key);
      this.liftKey = key;
      const callLamp = new THREE.Mesh(new THREE.SphereGeometry(0.008, 12, 8), new THREE.MeshBasicMaterial({ color: '#4a2a08' }));
      callLamp.position.set(20.952, 1.33, -9.75);
      liftParts.add(callLamp);
      this.liftLamp = callLamp;
      if (lift) {
        lift.onUse = () => {
          // once the key has been turned, the lift just goes
          if (c.flags.liftUsed === true) {
            c.travelOn();
            return true;
          }
          c.closeUp.enter({
            eye: new THREE.Vector3(20.66, 1.23, -9.71).add(O),
            look: new THREE.Vector3(20.95, 1.19, -9.75).add(O),
            fov: 30,
            hots: [
              {
                obj: lock,
                enabled: () => this.keyTurn < 0,
                down: () => {
                  this.keyTurn = 0;
                  key.visible = true;
                  c.audio.playEffect('tick', O.x + 20.95, O.y + 1.17, O.z - 9.75, 0.8);
                },
              },
            ],
          });
          return true;
        };
      }
      // the carried reels as their boxes, labels up, ready to lay on the desk
      const deckY = R.decks?.[0]?.[1] ?? this.readerAt.y + 0.12;
      const deskY = deckY - 0.42;
      const card = c.material('cardboard');
      REELS.forEach((r, i) => {
        const tex = c.paper(`tape_${r.split(':')[1]}`);
        const box = tex ? makeTapeBox(tex, card) : new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.024, 0.19), card);
        box.position.set(this.readerAt.x - 0.36 + i * 0.36, deskY + 0.013, this.readerAt.z - 0.3 + (i % 2) * 0.03);
        box.rotation.y = (i - 1) * 0.12 + 0.05;
        box.visible = false;
        c.scene.add(box);
        this.deskBoxes.set(r, box);
      });
    }
  }

  private get threaded(): string[] {
    return String(this.c.flags.decks ?? '')
      .split(',')
      .filter(Boolean);
  }

  private set threaded(list: string[]) {
    this.c.flags.decks = list.join(',');
  }

  private found(): number {
    return REELS.filter((r) => this.c.inventory.has(r) || this.threaded.includes(r)).length;
  }

  /** Lean in to the reader: the reels you carry go on the desk; tap one to thread it on the next deck. */
  private useReader(): void {
    const c = this.c;
    const have = c.inventory.slots.filter((s) => REELS.includes(s));
    if (!have.length && !this.threaded.length) {
      c.hud.toast(c.t('hud.readerEmpty'));
      return;
    }
    const at = this.readerAt;
    const deckY = c.ents.reader?.decks?.[0]?.[1] ?? at.y + 0.12;
    const hots: Hot[] = [];
    for (const [r, box] of this.deskBoxes) {
      hots.push({
        obj: box,
        enabled: () => box.visible && !this.playing,
        down: () => {
          if (!c.inventory.remove(r)) return;
          this.threaded = [...this.threaded, r];
          c.audio.playEffect('switch', at.x, at.y, at.z, 0.6);
          c.audio.playEffect('scrape', at.x, at.y, at.z, 0.25);
          c.inventoryChanged();
          if (this.threaded.length === 3) {
            this.play();
            window.setTimeout(() => c.closeUp.exit(), 1800);
          }
        },
      });
    }
    this.deckReels.forEach((g, i) =>
      hots.push({
        obj: g,
        enabled: () => g.visible && !this.playing && c.flags.code !== true,
        down: () => {
          // take this reel off, and any threaded after it
          const list = this.threaded;
          for (const r of list.slice(i)) c.inventory.add(r);
          this.threaded = list.slice(0, i);
          c.audio.playEffect('switch', at.x, at.y, at.z, 0.45);
          c.inventoryChanged();
        },
      }),
    );
    this.laidOut = true;
    c.closeUp.enter({
      eye: new THREE.Vector3(at.x, deckY + 0.42, at.z - 1.3),
      look: new THREE.Vector3(at.x, deckY - 0.14, at.z - 0.12),
      fov: 50,
      hots,
      onExit: () => (this.laidOut = false),
    });
  }

  /** All three decks run at once, loud: in the right order they speak the vault code. */
  private play(): void {
    const c = this.c;
    const at = this.readerAt;
    const right = this.threaded.join() === REELS.join();
    c.hunt(at.x, at.z, 0.72); // the whole floor heard the speakers
    if (!right) {
      c.audio.playEffect('static', at.x, at.y, at.z, 1.6);
      c.audio.playEffect('sting', at.x, at.y, at.z, 0.6);
      c.noise.emit('doorSlam', at.x, at.y, at.z);
      c.hud.toast(c.t('hud.readerNoise'), 4.5);
      for (const r of this.threaded) c.inventory.add(r);
      this.threaded = [];
      c.inventoryChanged();
      c.saveNow();
      return;
    }
    this.playing = true;
    this.loudTimer = 0;
    c.audio.playEffect('static', at.x, at.y, at.z, 0.8);
    c.playTape('T07', () =>
      c.playTape('T08', () =>
        c.playTape('T09', () => {
          this.playing = false;
          c.flags.code = true;
          c.say('mara_code', '', '(Oh-nine. Eleven. Eighty-seven. The ninth of November: the day it answered.)', 5);
          window.setTimeout(() => c.say(null, '', c.t('story.reelsHer'), 6), 5300);
          c.saveNow();
        }),
      ),
    );
  }

  objective(): string {
    const c = this.c;
    const o = c.story.objectives;
    const n = this.found();
    if (c.flags.code !== true) {
      if (c.flags.readLog !== true && n === 0) return o.ch2Search ?? '';
      return n < 3 ? `${o.ch2Reels} (${n}/3)` : (o.ch2Reader ?? '');
    }
    if (c.doors.find((d) => d.id === 'door_vault')?.locked) return o.ch2Vault ?? '';
    if (!c.inventory.has('key:lift')) return o.ch2Key ?? '';
    return o.ch2Lift ?? '';
  }

  hint(): string | null {
    const c = this.c;
    const h = c.story.hints;
    if (c.flags.code !== true) return c.flags.readLog !== true ? (h.ch2Search ?? null) : this.found() < 3 ? (h.ch2Reels ?? null) : (h.ch2Reader ?? null);
    if (c.doors.find((d) => d.id === 'door_vault')?.locked) return h.ch2Vault ?? null;
    return h.ch2Lift ?? null;
  }

  progressKey(): string {
    const c = this.c;
    return `${String(c.flags.readLog)}|${this.found()}|${this.threaded.length}|${String(c.flags.code)}|${String(c.doors.find((d) => d.id === 'door_vault')?.locked)}|${String(c.inventory.has('key:lift'))}`;
  }

  intro(): void {
    const c = this.c;
    c.sequencer.play('ch2_intro', () => {
      c.flags.introDone = true;
      c.saveNow();
    });
  }

  onRead(id: string): void {
    if (id === 'N08') this.c.flags.readLog = true;
  }

  onTake(item: string): boolean {
    const c = this.c;
    if (item === 'key:lift') window.setTimeout(() => c.say(null, '', '(The service lift. Down to where they slept.)', 3.5), 1800);
    if (item.startsWith('reel:') && this.found() === 0 && c.flags.readLog !== true) window.setTimeout(() => c.say(null, '', '(Red leader. Ansel would have logged these.)', 3.5), 1800);
    return false;
  }

  frame(dt: number): void {
    const c = this.c;
    const pp = c.player.position;
    // the lift key turns; the call lamp comes on; the doors take her down
    if (this.keyTurn >= 0 && this.liftKey) {
      const before = this.keyTurn;
      this.keyTurn += dt;
      this.liftKey.position.x = 20.915 + Math.min(1, this.keyTurn / 0.35) * 0.014;
      if (this.keyTurn > 0.45) this.liftKey.rotation.x = Math.PI / 2 - Math.min(1, (this.keyTurn - 0.45) / 0.3) * (Math.PI / 2);
      if (before < 0.8 && this.keyTurn >= 0.8) {
        c.audio.playEffect('switch', c.origin.x + 20.95, c.origin.y + 1.2, c.origin.z - 9.75, 1.1);
        if (this.liftLamp) (this.liftLamp.material as THREE.MeshBasicMaterial).color.set('#ffb44a');
      }
      if (before < 1.8 && this.keyTurn >= 1.8) {
        c.closeUp.exit();
        c.flags.liftUsed = true;
        c.travelOn();
      }
    }
    // the decks show what is threaded; the boxes you carry lie on the desk while you lean in
    const on = this.threaded;
    this.deckReels.forEach((g, i) => {
      g.visible = i < on.length;
      if (this.playing) g.rotation.z -= dt * (2.4 + i * 0.3);
    });
    for (const [r, box] of this.deskBoxes) box.visible = this.laidOut && c.inventory.has(r);
    // while the reels play, the speakers fill the stacks
    if (this.playing) {
      this.loudTimer -= dt;
      if (this.loudTimer <= 0) {
        this.loudTimer = 1.4;
        c.noise.emit('radio', this.readerAt.x, this.readerAt.y, this.readerAt.z);
      }
    }
    if (c.busy()) return;
    // (the archive's own coordinates)
    const lx = pp.x - c.origin.x;
    const lz = pp.z - c.origin.z;
    // the vault: Toby slept here, where it cannot hear
    if (c.flags.vaultSeen !== true && inBox(lx, lz, [22.6, -3.2], [26.4, 1.2])) {
      c.flags.vaultSeen = true;
      c.say(null, '', "(A bedroll. Tins. Toby slept in here. It can't hear in here.)", 4.5);
    }
    // the next aisle: the first time she walks the east stacks, it walks the aisle beside her
    const body = c.body();
    const brain = c.brain();
    if (c.flags.nextAisle !== true && c.flags.introDone === true && body && brain && !body.active && !c.hidden() && lx > 15.8 && lx < 20.5 && lz > 3.45 && lz < 4.55) {
      c.flags.nextAisle = true;
      brain.reset();
      body.setActive(true, { x: c.origin.x + 21.5, z: c.origin.z + 6.0 }, Math.PI / 2);
      brain.wake();
      brain.mercy = true;
      brain.leave({ x: c.origin.x + 6.9, z: c.origin.z + 6.0 });
      c.sequencer.play('ch2_next_aisle');
    }
  }

  /** a reel reader position for the dev hooks */
  get readerPosition(): THREE.Vector3 {
    return this.tmp.copy(this.readerAt);
  }
}

/** The script for a chapter, or null where main.ts runs it itself (Chapter 1). */
export function makeChapterScript(id: string, c: ChapterCtx, extra: Record<string, (c: ChapterCtx) => ChapterScript> = {}): ChapterScript | null {
  if (id === 'ch2') return new Chapter2(c);
  const make = extra[id];
  return make ? make(c) : null;
}
