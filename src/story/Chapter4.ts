import * as THREE from 'three';
import { drawScope } from '../ui/scope';
import { makeTapeBox } from '../gameplay/Inspector';
import { inBox, type ChapterCtx, type ChapterScript } from './chapters';

/** One tuning console: its live scope screen and its brass dial. */
interface Console {
  id: string;
  band: string;
  at: number[];
  canvas: HTMLCanvasElement;
  tex: THREE.CanvasTexture;
  dial: THREE.Group;
  value: number;
  held: number;
  redraw: number;
}

/** Where each console's dial matches its trace (0-100). Fixed, so a replay is learnable. */
const TARGET: Record<string, number> = { LOW: 27, MID: 64, HIGH: 83 };

/** Chapter 4: the transmitter hall, the three consoles, the master reel, and the choice. */
export class Chapter4 implements ChapterScript {
  readonly next = null;
  readonly card = { title: 'card.endA', sub: 'card.credits' } as const;
  private readonly reels: THREE.Group[] = [];
  private readonly packs: THREE.Mesh[] = [];
  private reelSpeed = 0;
  private readonly deckAt = new THREE.Vector3();
  private readonly reelAt = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly consoles: Console[] = [];
  private time = 0;
  /** the console being tuned in a close-up, and which way the keys turn its dial */
  private tuning: Console | null = null;
  private keyTurn = 0;
  /** the green glow of whichever scope is nearest (one light, moved, not three) */
  private readonly scopeGlow: THREE.PointLight;
  private readonly screens: THREE.Vector3[] = [];
  /** the choice, made with the hands: Toby's tape into the feed deck and TRANSMIT, or the master reel pulled bare */
  private tobyTape: THREE.Object3D | null = null;
  private button: THREE.Mesh | null = null;
  private tapeIn = 0;
  private pressed = 0;
  private pulled = 0;
  private ribbon: THREE.Mesh | null = null;
  private scrapeAt = 0;

  constructor(private readonly c: ChapterCtx) {
    this.scopeGlow = c.pointLight('#7dffa0', 0, 1.6);
    const brass = new THREE.MeshStandardMaterial({ color: '#9a7a3e', metalness: 0.85, roughness: 0.32 });
    const black = new THREE.MeshStandardMaterial({ color: '#111111', roughness: 0.5 });
    for (const k of c.ents.consoles ?? []) {
      const face = k.face ?? 1;
      const yaw = face > 0 ? 0 : Math.PI;
      // the scope's screen: phosphor drawn live onto the glass
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 384;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.32, 0.24),
        new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 1.3, roughness: 0.12, metalness: 0 }),
      );
      const sp = k.screen ?? [k.at[0] ?? 0, (k.at[1] ?? 0) + 0.04, k.at[2] ?? 0];
      screen.position.set(sp[0] ?? 0, sp[1] ?? 0, sp[2] ?? 0);
      screen.rotation.y = yaw;
      c.scene.add(screen);
      this.screens.push(screen.position.clone().add(new THREE.Vector3(0, 0, face * 0.25)));
      // the tuning dial: a knurled brass knob with a pointer
      const dial = new THREE.Group();
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.032, 28).rotateX(Math.PI / 2), brass);
      knob.position.z = 0.016;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.006, 24).rotateX(Math.PI / 2), black);
      cap.position.z = 0.034;
      const pointer = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.026, 0.003), brass);
      pointer.position.set(0, 0.014, 0.0375);
      dial.add(knob, cap, pointer);
      const dp = k.dial ?? [k.at[0] ?? 0, k.at[1] ?? 0, k.at[2] ?? 0];
      dial.position.set(dp[0] ?? 0, dp[1] ?? 0, dp[2] ?? 0);
      dial.rotation.y = yaw;
      dial.traverse((o) => (o.castShadow = true));
      c.scene.add(dial);
      const target = TARGET[k.band] ?? 50;
      const con: Console = { id: k.id, band: k.band, at: k.at, canvas, tex, dial, value: target > 50 ? target - 40 : target + 40, held: 0, redraw: 0 };
      this.consoles.push(con);
      c.addFixture({
        id: k.id,
        at: k.at,
        radius: 0.42,
        prompt: () => 'prompt.console',
        enabled: () => c.flags[`tuned:${k.id}`] !== true,
        onTap: () => this.tune(con, screen.position, dial.position, face),
      }).addMarker([0.6, 0.45, 0.45]);
    }

    const M = c.ents.mainConsole;
    if (M) {
      this.deckAt.set(M.deck[0] ?? 0, M.deck[1] ?? 0, M.deck[2] ?? 0);
      this.reelAt.set(M.reel[0] ?? 0, M.reel[1] ?? 0, M.reel[2] ?? 0);
      // the master reel: two big spools on the machine's face, turning on their own
      const metal = new THREE.MeshStandardMaterial({ color: '#5d615e', metalness: 0.8, roughness: 0.38 });
      const brown = new THREE.MeshStandardMaterial({ color: '#2a1d14', roughness: 0.6 });
      for (const [dy, fill] of [[0.26, 0.16], [-0.24, 0.07]] as const) {
        const g = new THREE.Group();
        g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.01, 36).rotateZ(Math.PI / 2), metal));
        const pack = new THREE.Mesh(new THREE.CylinderGeometry(fill, fill, 0.022, 36).rotateZ(Math.PI / 2), brown);
        pack.position.x = -0.01;
        g.add(pack);
        this.packs.push(pack);
        for (const a of [0, Math.PI / 3, (2 * Math.PI) / 3]) {
          const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.34, 0.028), metal);
          spoke.rotation.x = a;
          spoke.position.x = -0.014;
          g.add(spoke);
        }
        g.position.set(this.reelAt.x - 0.02, this.reelAt.y + dy, this.reelAt.z);
        g.traverse((o) => (o.castShadow = true));
        c.scene.add(g);
        this.reels.push(g);
      }
      const ready = (): boolean => c.flags.heardT16 === true && !c.flags.ending;
      // Toby's tape, set down beside the feed deck; the deck's TRANSMIT button
      const tex = c.paper('tape_T13');
      const card = c.material('cardboard');
      const tape = tex ? makeTapeBox(tex, card) : new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.024, 0.19), card);
      tape.scale.setScalar(0.6);
      tape.position.set(this.deckAt.x + 0.02, this.deckAt.y - 0.1, this.deckAt.z + 0.42);
      tape.rotation.y = 0.4;
      tape.visible = false;
      c.scene.add(tape);
      this.tobyTape = tape;
      const button = new THREE.Mesh(
        new THREE.CylinderGeometry(0.026, 0.028, 0.02, 24).rotateZ(Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: '#8a1410', emissive: '#ff2a12', emissiveIntensity: 0.2, roughness: 0.4 }),
      );
      button.position.set(this.deckAt.x - 0.086, this.deckAt.y - 0.035, this.deckAt.z - 0.12);
      c.scene.add(button);
      this.button = button;
      // the deck's face: brushed plate, cassette slot, two needle meters, the engraved TRANSMIT legend
      const face = document.createElement('canvas');
      face.width = 1024;
      face.height = 328;
      const g = face.getContext('2d');
      if (g) {
        g.fillStyle = '#2b2e2c';
        g.fillRect(0, 0, 1024, 328);
        for (let i = 0; i < 900; i++) {
          g.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${(0.02 + Math.random() * 0.05).toFixed(3)})`;
          const y = Math.random() * 328;
          g.beginPath();
          g.moveTo(0, y);
          g.lineTo(1024, y + (Math.random() - 0.5) * 2);
          g.stroke();
        }
        g.strokeStyle = 'rgba(0,0,0,0.8)';
        g.lineWidth = 6;
        g.strokeRect(6, 6, 1012, 316);
        for (const [x, y] of [[28, 28], [996, 28], [28, 300], [996, 300]] as const) {
          g.fillStyle = '#8c8a80';
          g.beginPath();
          g.arc(x, y, 10, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = '#2a2a26';
          g.lineWidth = 3;
          g.beginPath();
          g.moveTo(x - 7, y - 2);
          g.lineTo(x + 7, y + 2);
          g.stroke();
        }
        g.fillStyle = '#d8d2c0';
        g.font = 'bold 30px "Arial Narrow", Arial, sans-serif';
        g.fillText('FEED DECK  2', 60, 70);
        g.font = '20px "Arial Narrow", Arial, sans-serif';
        g.fillText('N.B.S.A.  HALDEN RIDGE  MAIN BROADCAST', 60, 100);
        // the TRANSMIT legend, under where the button sits
        g.fillStyle = '#c0281c';
        g.font = 'bold 34px "Arial Narrow", Arial, sans-serif';
        g.textAlign = 'center';
        g.fillText('TRANSMIT', 266, 300);
        g.textAlign = 'left';
        // the cassette slot with its sprung flap
        g.fillStyle = '#0b0b0b';
        g.fillRect(560, 120, 380, 64);
        g.fillStyle = '#1f1f1f';
        g.fillRect(566, 126, 368, 18);
        g.fillStyle = '#d8d2c0';
        g.font = '18px "Arial Narrow", Arial, sans-serif';
        g.fillText('INSERT TAPE  ▶', 560, 212);
        // two needle meters
        for (const mx of [610, 800]) {
          g.fillStyle = '#d9cfa8';
          g.fillRect(mx - 70, 236, 140, 70);
          g.strokeStyle = '#2a2620';
          g.lineWidth = 2;
          for (let i = 0; i <= 10; i++) {
            const an = -Math.PI / 2 + (i / 10 - 0.5) * 1.5;
            g.beginPath();
            g.moveTo(mx + Math.cos(an) * 56, 304 + Math.sin(an) * 56);
            g.lineTo(mx + Math.cos(an) * 48, 304 + Math.sin(an) * 48);
            g.stroke();
          }
          g.strokeStyle = '#111';
          g.lineWidth = 3;
          g.beginPath();
          g.moveTo(mx, 304);
          g.lineTo(mx - 30, 258);
          g.stroke();
        }
      }
      const faceTex = new THREE.CanvasTexture(face);
      faceTex.colorSpace = THREE.SRGBColorSpace;
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.16), new THREE.MeshStandardMaterial({ map: faceTex, metalness: 0.5, roughness: 0.45 }));
      plate.position.set(this.deckAt.x - 0.074, this.deckAt.y - 0.04, this.deckAt.z);
      plate.rotation.y = -Math.PI / 2;
      c.scene.add(plate);
      // the tape she pulls off the master reel, hanging down
      const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.004, 1, 0.012), new THREE.MeshStandardMaterial({ color: '#2b1d13', roughness: 0.45, side: THREE.DoubleSide }));
      ribbon.position.set(this.reelAt.x - 0.06, this.reelAt.y, this.reelAt.z);
      ribbon.visible = false;
      c.scene.add(ribbon);
      this.ribbon = ribbon;
      c.addFixture({ id: 'transmit', at: M.deck, radius: 0.32, prompt: () => 'prompt.transmit', enabled: ready, onTap: () => this.deckShot() }).addMarker([0.42, 0.2, 0.52]);
      c.addFixture({ id: 'masterReel', at: M.reel, radius: 0.4, prompt: () => 'prompt.pullReel', enabled: ready, onTap: () => this.reelShot() }).addMarker([0.1, 0.95, 0.5]);
    }
  }

  /** Lean in to a console: the scope fills the view, and the dial turns under the hand. */
  private tune(con: Console, screen: THREE.Vector3, dial: THREE.Vector3, face: number): void {
    const c = this.c;
    con.held = 0;
    this.tuning = con;
    const look = new THREE.Vector3().addVectors(screen, dial).multiplyScalar(0.5);
    const turn = { obj: con.dial, drag: (dx: number) => (con.value = Math.max(0, Math.min(100, con.value + dx * 90))) };
    c.closeUp.enter({
      eye: new THREE.Vector3(look.x, look.y + 0.2, look.z + face * 0.82),
      look,
      fov: 38,
      hots: [turn],
      dragAnywhere: turn,
      key: (code, down) => {
        const d = code === 'ArrowRight' || code === 'KeyD' || code === 'KeyE' ? 1 : code === 'ArrowLeft' || code === 'KeyA' || code === 'KeyQ' ? -1 : 0;
        if (d) this.keyTurn = down ? d : this.keyTurn === d ? 0 : this.keyTurn;
      },
      update: (dt) => {
        con.value = Math.max(0, Math.min(100, con.value + this.keyTurn * dt * 14));
        const target = TARGET[con.band] ?? 50;
        const close = Math.abs(con.value - target) < 2.2;
        con.held = close ? con.held + dt : Math.max(0, con.held - dt * 2);
        if (con.held >= 3 && c.flags[`tuned:${con.id}`] !== true) {
          this.lock(con.id, con.at);
          window.setTimeout(() => c.closeUp.exit(), 900);
        }
      },
      onExit: () => {
        this.tuning = null;
        this.keyTurn = 0;
      },
    });
  }

  private tuned(): number {
    return (this.c.ents.consoles ?? []).filter((k) => this.c.flags[`tuned:${k.id}`] === true).length;
  }

  private lock(id: string, at: number[]): void {
    const c = this.c;
    const [x = 0, y = 0, z = 0] = at;
    c.flags[`tuned:${id}`] = true;
    c.audio.playEffect('switch', x, y, z, 1);
    c.audio.playEffect('swell', x, y, z, 0.9);
    c.noise.emit('radio', x, y, z);
    const n = this.tuned();
    if (n < 3) {
      // the hall hums louder with each one: it knows
      c.hud.toast(`${c.t('hud.consoleLocked')} ${n}/3`, 3);
      c.hunt(x, z, 0.78);
    } else {
      c.sequencer.play('ch4_all_tapes');
    }
    c.saveNow();
  }

  /** In the cage, the thing waits at the door, listening, while the reel speaks. */
  private standoff(): void {
    const c = this.c;
    const body = c.body();
    const brain = c.brain();
    c.setScripted(true);
    const at = c.ents.points?.cageDoor;
    if (body && brain) {
      brain.reset();
      body.setActive(true, { x: at?.[0] ?? c.origin.x + 19.4, z: at?.[2] ?? c.origin.z }, -Math.PI / 2);
    }
  }

  /** Lean in to the feed deck: take Toby's tape, slot it, and press TRANSMIT. */
  private deckShot(): void {
    const c = this.c;
    const tape = this.tobyTape;
    const button = this.button;
    if (!tape || !button) return this.endingA();
    tape.visible = this.tapeIn < 1;
    const d = this.deckAt;
    c.closeUp.enter({
      eye: new THREE.Vector3(d.x - 0.78, d.y + 0.38, d.z + 0.2),
      look: new THREE.Vector3(d.x + 0.0, d.y - 0.05, d.z + 0.2),
      fov: 46,
      hots: [
        {
          obj: tape,
          enabled: () => tape.visible && this.tapeIn === 0,
          down: () => {
            this.tapeIn = 0.001;
            c.audio.playEffect('switch', d.x, d.y, d.z, 0.7);
          },
        },
        {
          obj: button,
          enabled: () => this.tapeIn >= 1 && this.pressed === 0,
          down: () => {
            this.pressed = 0.001;
            c.audio.playEffect('switch', d.x, d.y, d.z, 1.2);
            window.setTimeout(() => {
              c.closeUp.exit();
              window.setTimeout(() => this.endingA(), 500);
            }, 900);
          },
        },
      ],
    });
  }

  /** Lean in to the master reel: drag the tape off it, downward, until the reel is bare. */
  private reelShot(): void {
    const c = this.c;
    const r = this.reelAt;
    const top = this.reels[0];
    if (!top) return this.endingB();
    const pull = {
      obj: top,
      drag: (_dx: number, dy: number): void => {
        if (c.flags.ending) return;
        if (dy > 0) this.pulled = Math.min(1, this.pulled + dy * 0.55);
        this.scrapeAt -= Math.abs(dy);
        if (this.scrapeAt <= 0) {
          this.scrapeAt = 0.08;
          c.audio.playEffect('scrape', r.x, r.y, r.z, 0.5);
        }
        if (this.pulled >= 1) {
          c.closeUp.exit();
          window.setTimeout(() => this.endingB(), 500);
        }
      },
    };
    c.closeUp.enter({
      eye: new THREE.Vector3(r.x - 0.85, r.y + 0.05, r.z + 0.05),
      look: new THREE.Vector3(r.x, r.y, r.z),
      fov: 44,
      hots: [pull],
      dragAnywhere: pull,
    });
  }

  private endingA(): void {
    const c = this.c;
    c.flags.ending = 'A';
    c.audio.playEffect('switch', this.deckAt.x, this.deckAt.y, this.deckAt.z, 1);
    c.sequencer.play('ch4_end_a', () => c.endChapter({ title: c.t('card.endA'), sub: c.t('card.credits') }, null));
  }

  private endingB(): void {
    const c = this.c;
    c.flags.ending = 'B';
    c.audio.playEffect('scrape', this.reelAt.x, this.reelAt.y, this.reelAt.z, 1.2);
    c.sequencer.play('ch4_end_b', () => c.endChapter({ title: c.t('card.endB'), sub: c.t('card.credits') }, null));
  }

  objective(): string {
    const c = this.c;
    const o = c.story.objectives;
    const n = this.tuned();
    if (n < 3) return `${o.ch4Tune} (${n}/3)`;
    if (c.flags.inCage !== true) return o.ch4Main ?? '';
    if (c.flags.heardT16 === true && !c.flags.ending) return o.ch4Choose ?? '';
    return '';
  }

  hint(): string | null {
    const h = this.c.story.hints;
    if (this.tuned() < 3) return h.ch4Tune ?? null;
    if (this.c.flags.inCage !== true) return h.ch4Main ?? null;
    return null;
  }

  progressKey(): string {
    const f = this.c.flags;
    return `${this.tuned()}|${String(f.inCage)}|${String(f.heardT16)}|${String(f.ending)}`;
  }

  intro(): void {
    const c = this.c;
    c.sequencer.play('ch4_intro', () => {
      c.flags.introDone = true;
      c.saveNow();
    });
  }

  storyEvent(name: string): void {
    const c = this.c;
    const body = c.body();
    const brain = c.brain();
    const pp = c.player.position;
    switch (name) {
      case 'ch4Pulse':
        // every machine at once: the lights sag with the signal (a dimming pulse, never a white flash)
        c.setFade(0.82, 0.12);
        window.setTimeout(() => c.setFade(0, 0.35), 200);
        break;
      case 'ch4Near': {
        // in one pulse of light it is an arm's length away
        if (!body || !brain) break;
        c.camera.getWorldDirection(this.fwd);
        this.fwd.y = 0;
        this.fwd.normalize();
        c.setScripted(true);
        brain.reset();
        body.setActive(true, { x: pp.x + this.fwd.x * 1.25, z: pp.z + this.fwd.z * 1.25 }, Math.atan2(this.fwd.x, this.fwd.z));
        break;
      }
      case 'ch4Gone':
        brain?.reset();
        body?.setActive(false);
        c.setScripted(false);
        break;
      case 'ch4Cage':
        c.flags.cageOpen = true;
        c.syncWorld();
        c.audio.playEffect('switch', c.origin.x + 20.4, c.origin.y + 1.2, c.origin.z + 0.6, 1.2);
        c.saveNow();
        break;
      case 'endAWalk': {
        // it goes past her, out to the mast, and stands under the antenna in the snow
        if (!body || !brain) break;
        const mast = c.ents.points?.mast;
        brain.awareness = 0;
        brain.wake();
        brain.mercy = true;
        brain.leave({ x: mast?.[0] ?? 22.5, z: mast?.[2] ?? 8.2 });
        break;
      }
      case 'endAGone':
      case 'endBGone':
        body?.setActive(false);
        brain?.reset();
        break;
      case 'endBStill':
        brain?.reset();
        break;
      case 'reelStop':
        this.reelSpeed = 0;
        for (const p of this.packs) p.visible = false;
        break;
    }
  }

  frame(dt: number): void {
    const c = this.c;
    const pp = c.player.position;
    // the hands at the console: the tape sliding into the deck, the button going down, the reel stripping bare
    if (this.tobyTape && this.tapeIn > 0 && this.tapeIn < 1) {
      this.tapeIn = Math.min(1, this.tapeIn + dt * 2.2);
      const k = this.tapeIn;
      this.tobyTape.position.set(this.deckAt.x + 0.02 - k * 0.03, this.deckAt.y - 0.1 + Math.sin(k * Math.PI) * 0.08 + k * 0.1, this.deckAt.z + 0.42 - k * 0.42);
      this.tobyTape.rotation.y = 0.4 * (1 - k);
      if (k >= 1) {
        this.tobyTape.visible = false;
        if (this.button) (this.button.material as THREE.MeshStandardMaterial).emissiveIntensity = 2.2;
      }
    }
    if (this.button && this.pressed > 0) {
      this.pressed = Math.min(1, this.pressed + dt * 6);
      this.button.position.x = this.deckAt.x - 0.086 + Math.sin(this.pressed * Math.PI) * 0.008;
    }
    if (this.pulled > 0 && this.packs[0] && this.ribbon) {
      const left = 1 - this.pulled;
      this.packs[0].scale.set(1, 0.3 + 0.7 * left, 0.3 + 0.7 * left);
      this.ribbon.visible = true;
      const len = 0.15 + this.pulled * 1.2;
      this.ribbon.scale.y = len;
      this.ribbon.position.y = this.reelAt.y + 0.26 - len / 2;
      this.ribbon.rotation.z = Math.sin(this.time * 2) * 0.05;
    }
    // scopes: the one being tuned redraws every frame, the others now and then
    this.time += dt;
    let near: THREE.Vector3 | null = null;
    let best = 3.5;
    for (const sp of this.screens) {
      const d = Math.hypot(sp.x - pp.x, sp.z - pp.z);
      if (d < best) {
        best = d;
        near = sp;
      }
    }
    if (near) this.scopeGlow.position.copy(near);
    this.scopeGlow.intensity += ((near ? (this.tuning ? 1.1 : 0.55) : 0) - this.scopeGlow.intensity) * Math.min(1, dt * 4);
    for (const con of this.consoles) {
      con.dial.rotation.z = -con.value * 0.05;
      con.redraw -= dt;
      if (con !== this.tuning && con.redraw > 0) continue;
      con.redraw = 0.12;
      const g = con.canvas.getContext('2d');
      if (!g) continue;
      drawScope(g, con.canvas.width, con.canvas.height, con.value, TARGET[con.band] ?? 50, this.time, con.held, c.flags[`tuned:${con.id}`] === true, con.band);
      con.tex.needsUpdate = true;
    }
    // the master reel turns by itself once the cage is open; pulled bare, it stops
    const want = c.flags.ending === 'B' ? 0 : c.flags.cageOpen === true ? (c.flags.ending === 'A' ? 9 : 2.2) : 0;
    this.reelSpeed += (want - this.reelSpeed) * Math.min(1, dt * 1.5);
    for (const r of this.reels) r.rotation.x += this.reelSpeed * dt;

    if (c.flags.inCage === true && !c.flags.ending && !c.busy()) {
      // after a reload, it is back at the door before she chooses
      if (!c.body()?.active) this.standoff();
    }
    if (c.busy()) return;
    const cage = (c.ents.triggers ?? []).find((t) => t.id === 'cage');
    if (c.flags.cageOpen === true && c.flags.inCage !== true && cage && inBox(pp.x, pp.z, cage.min, cage.max)) {
      c.flags.inCage = true;
      this.standoff();
      c.sequencer.play('ch4_master', () =>
        c.playTape('T16', () => {
          c.flags.heardT16 = true;
          c.say(null, '', c.t('story.reelIs'), 6);
          window.setTimeout(() => c.say(null, '', c.t('story.choice'), 7), 6300);
          c.saveNow();
        }),
      );
      c.saveNow();
    }
  }
}
