import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { damp } from '../engine/core';
import type { Fixture } from '../gameplay/Fixtures';
import { inBox, type ChapterCtx, type ChapterScript } from './chapters';

/** Marchetti's order (pump-room diagram, N16): outflow, sump, prime, then shut intake. */
const ORDER = ['OUTFLOW', 'SUMP', 'PRIME', 'INTAKE'];
const DRAIN_SECONDS = 40;

/** A small tiling noise texture: ripples on the flood water. */
function rippleTexture(): THREE.CanvasTexture {
  const n = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const g = cv.getContext('2d');
  if (g) {
    const img = g.createImageData(n, n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const v =
          128 +
          40 * Math.sin((x / n) * Math.PI * 6 + Math.sin((y / n) * Math.PI * 4) * 1.5) +
          30 * Math.sin((y / n) * Math.PI * 10 + Math.cos((x / n) * Math.PI * 2) * 2) +
          (Math.random() - 0.5) * 30;
        const i = (y * n + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, v));
        img.data[i + 3] = 255;
      }
    g.putImageData(img, 0, 0);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}

/** Chapter 3: the staff quarters, Toby's room, and the flooded sublevel under them. */
export class Chapter3 implements ChapterScript {
  readonly next = 'ch4';
  readonly card = { title: 'card.ch3', sub: 'card.ch3sub' } as const;
  private water: THREE.Mesh | null = null;
  private ripple: THREE.CanvasTexture | null = null;
  private wading = false;
  private readonly wheels: Array<{ id: string; pipe: string; group: THREE.Group; angle: number; at: THREE.Vector3; fixture: Fixture }> = [];
  private lockerDoor: THREE.Group | null = null;
  private lockerAngle = 0;
  private lockerPad: { setLed(c: number): void } | null = null;
  private doorCall = -1; // seconds since the voice behind Toby's door, or -1
  private wrongTimer = -1;
  private pumpTimer = 0;
  private readonly doorAt = new THREE.Vector3();
  private readonly pumpAt = new THREE.Vector3();
  private timers: number[] = [];

  constructor(private readonly c: ChapterCtx) {
    const E = c.ents;
    this.pumpAt.set(16.5, 1.2, 3.4).add(c.origin);
    const td = E.points?.tobyDoor;
    this.doorAt.set(td?.[0] ?? 5.8, td?.[1] ?? 1.5, td?.[2] ?? 15.2);

    // the flood: one dark sheet over the sublevel, lowered as the pumps drain it
    const W = E.water;
    if (W) {
      const parts = W.zones.map((z) => {
        const w = (z.max[0] ?? 0) - (z.min[0] ?? 0);
        const d = (z.max[1] ?? 0) - (z.min[1] ?? 0);
        return new THREE.PlaneGeometry(w, d)
          .rotateX(-Math.PI / 2)
          .translate(((z.min[0] ?? 0) + (z.max[0] ?? 0)) / 2, 0, ((z.min[1] ?? 0) + (z.max[1] ?? 0)) / 2);
      });
      const geo = mergeGeometries(parts, false) ?? new THREE.BufferGeometry();
      for (const p of parts) p.dispose();
      this.ripple = rippleTexture();
      const mat = new THREE.MeshStandardMaterial({
        color: '#0a1013',
        roughness: 0.06,
        metalness: 0.15,
        transparent: true,
        opacity: 0.88,
        bumpMap: this.ripple,
        bumpScale: 0.5,
        depthWrite: false,
      });
      this.water = new THREE.Mesh(geo, mat);
      this.water.renderOrder = 2;
      this.water.position.y = (W.floorY ?? 0) + this.level();
      c.scene.add(this.water);
    }

    // the drain valves: red wheels that turn, in the order the pipes (not the plates) give
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#7d1f17', roughness: 0.55, metalness: 0.3 });
    for (const v of E.valves ?? []) {
      const group = new THREE.Group();
      const parts = [new THREE.TorusGeometry(0.14, 0.016, 8, 28), new THREE.BoxGeometry(0.27, 0.022, 0.016), new THREE.BoxGeometry(0.022, 0.27, 0.016), new THREE.CylinderGeometry(0.03, 0.03, 0.05, 12).rotateX(Math.PI / 2)];
      const merged = mergeGeometries(parts, false) ?? new THREE.BufferGeometry();
      for (const p of parts) p.dispose();
      const mesh = new THREE.Mesh(merged, wheelMat);
      mesh.castShadow = true;
      group.add(mesh);
      group.position.set(v.at[0] ?? 0, v.at[1] ?? 0, v.at[2] ?? 0);
      group.rotation.y = (v.yawDeg * Math.PI) / 180;
      c.scene.add(group);
      const i = this.wheels.length;
      const fixture = c.addFixture({
        id: v.id,
        at: v.at,
        radius: 0.3,
        prompt: () => 'prompt.valve',
        enabled: () => c.flags.drained !== true && c.flags.draining !== true && this.wrongTimer < 0 && !this.turned().includes(v.id),
        onTap: () => this.turn(i),
      }).addMarker([0.32, 0.32, 0.08]);
      this.wheels.push({ id: v.id, pipe: v.pipe, group, angle: 0, at: group.position.clone(), fixture });
    }

    // Toby's locker: a keypad on the door; 2608 (the postcard: her birthday)
    const TL = E.tobyLocker;
    if (TL) {
      const door = new THREE.Group();
      door.position.set(TL.hinge[0] ?? 0, TL.hinge[1] ?? 0, TL.hinge[2] ?? 0);
      const leafMat = c.material('metal');
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(TL.width, TL.height, 0.02), leafMat);
      leaf.position.set(TL.width / 2, TL.height / 2, 0);
      leaf.castShadow = true;
      door.add(leaf);
      for (let k = 0; k < 3; k++) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.012, 0.004), c.material('black'));
        vent.position.set(TL.width / 2, TL.height - 0.22 - k * 0.05, -0.012);
        door.add(vent);
      }
      c.scene.add(door);
      this.lockerDoor = door;
      // the keypad is on the locker's side panel, facing the room's door
      this.lockerPad = c.makeKeypad({
        id: 'keypad_tobylocker',
        at: TL.keypad,
        yawDeg: -90,
        code: TL.code,
        enabled: () => c.flags.lockerOpen !== true,
        onOpen: () => this.openLocker(),
      });
    }

    // Toby's door: the first time she tries it, something answers in his voice
    const tobyDoor = c.doors.find((d) => d.id === 'door_toby');
    if (tobyDoor) {
      tobyDoor.onLocked = () => {
        c.flags.triedDoor = true;
        if (c.flags.brother === 'calling') this.brotherDoor();
        else c.hud.toast(c.t('hud.tobyDoor'));
      };
    }
  }

  private level(): number {
    const W = this.c.ents.water;
    if (!W) return 0;
    const drain = Math.min(1, Math.max(0, Number(this.c.flags.drain ?? 0)));
    return 0.02 + (W.level - 0.02) * (1 - drain * drain * (3 - 2 * drain));
  }

  private turned(): string[] {
    return String(this.c.flags.valves ?? '')
      .split(',')
      .filter(Boolean);
  }

  private turn(i: number): void {
    const c = this.c;
    const w = this.wheels[i];
    if (!w) return;
    const done = this.turned();
    const want = ORDER[done.length];
    c.audio.playEffect('ratchet', w.at.x, w.at.y, w.at.z, 1);
    c.noise.emit('doorNormal', w.at.x, w.at.y, w.at.z); // iron on iron: it carries
    c.flags.valves = [...done, w.id].join(',');
    if (w.pipe !== want) {
      // wrong: the pipes hammer, and every wheel spins back
      this.wrongTimer = 0.7;
      return;
    }
    if (done.length + 1 === ORDER.length) {
      c.flags.draining = true;
      c.flags.drain = 0;
      c.hud.toast(c.t('hud.draining'), 4.5);
      c.audio.playEffect('swell', this.pumpAt.x, this.pumpAt.y, this.pumpAt.z, 1.2);
      c.hunt(this.pumpAt.x, this.pumpAt.z, 0.8); // the pumps are loud, and it knows what they are
      c.saveNow();
    }
  }

  private openLocker(): void {
    const c = this.c;
    c.flags.lockerOpen = true;
    this.lockerPad?.setLed(0x30ff60);
    const TL = c.ents.tobyLocker;
    if (TL) c.audio.playEffect('creak', TL.at[0] ?? 0, TL.at[1] ?? 0, TL.at[2] ?? 0, 0.7);
    if (!c.inventory.has('key:toby')) c.inventory.add('key:toby');
    c.inventoryChanged();
    c.hud.toast(`${c.t('hud.took')} ${c.t('item.key:toby')}`, 3.5);
    const rules = c.story.notes.N14;
    this.later(1.1, () => {
      if (rules) c.overlays.showNote(rules.title, rules.body);
    });
    c.saveNow();
  }

  /** The voice behind the locked door; touching the handle brings it, from behind her. */
  private brotherDoor(): void {
    const c = this.c;
    c.flags.brother = 'done';
    this.doorCall = -1;
    const a = this.doorAt;
    c.audio.playEffect('doorSlam', a.x, a.y, a.z, 1.3);
    c.audio.playEffect('sting', a.x, a.y, a.z, 0.8);
    // it was never in there: it comes up the corridor from the mess, listening. The lesson is to hide,
    // so this first time it searches but will not open a locker.
    const body = c.body();
    const brain = c.brain();
    const mess = c.ents.points?.corridorSouth;
    if (body && brain && !body.active && mess) {
      c.setScripted(false);
      brain.reset();
      body.setActive(true, { x: mess[0] ?? 5.8, z: (mess[2] ?? 4.2) - 3 }, Math.PI);
      brain.wake();
    }
    if (brain) brain.mercy = true;
    c.hunt(a.x, a.z - 0.6, 0.8);
    c.sequencer.play('ch3_brother_door');
    c.saveNow();
  }

  private later(seconds: number, fn: () => void): void {
    this.timers.push(window.setTimeout(fn, seconds * 1000));
  }

  objective(): string {
    const c = this.c;
    const o = c.story.objectives;
    if (c.flags.heardT13 !== true) {
      if (c.inventory.has('key:toby')) return o.ch3Search ?? '';
      return c.flags.triedDoor === true || c.flags.brother ? (o.ch3Key ?? '') : (o.ch3Room ?? '');
    }
    if (c.flags.drained !== true) return c.flags.draining === true ? (o.ch3Draining ?? '') : (o.ch3Drain ?? '');
    return o.ch3Tunnel ?? '';
  }

  hint(): string | null {
    const c = this.c;
    const h = c.story.hints;
    if (c.flags.heardT13 !== true) return c.inventory.has('key:toby') ? (h.ch3Room ?? null) : c.flags.triedDoor === true ? (h.ch3Key ?? null) : (h.ch3Room ?? null);
    if (c.flags.drained !== true) return c.flags.draining === true ? null : (h.ch3Drain ?? null);
    return h.ch3Tunnel ?? null;
  }

  progressKey(): string {
    const f = this.c.flags;
    return `${String(f.triedDoor)}|${String(f.lockerOpen)}|${String(f.heardT13)}|${String(f.valves)}|${String(f.draining)}|${String(f.drained)}`;
  }

  intro(): void {
    const c = this.c;
    c.sequencer.play('ch3_intro', () => {
      c.flags.introDone = true;
      c.saveNow();
    });
  }

  onRead(id: string): void {
    const c = this.c;
    if (id === 'N13' && c.flags.readPostcard !== true) {
      c.flags.readPostcard = true;
      this.later(0.6, () => c.say(null, '', '(My birthday. The twenty-sixth of August. Two-six, oh-eight. He never changed it.)', 5));
    }
  }

  onTake(item: string): boolean {
    const c = this.c;
    if (item !== 'tape:T13') return false;
    // his real voice, at last; the tape is loud in the small room, and it hears
    c.playTape('T13', () => {
      c.flags.heardT13 = true;
      c.saveNow();
      this.later(1.5, () => c.hunt(this.doorAt.x, this.doorAt.z - 0.8, 0.82));
    });
    return true;
  }

  frame(dt: number): void {
    const c = this.c;
    const pp = c.player.position;

    // water: draining, ripples, and wading
    if (c.flags.draining === true && c.flags.drained !== true) {
      c.flags.drain = Math.min(1, Number(c.flags.drain ?? 0) + dt / DRAIN_SECONDS);
      this.pumpTimer -= dt;
      if (this.pumpTimer <= 0) {
        this.pumpTimer = 2.5;
        c.noise.emit('radio', this.pumpAt.x, this.pumpAt.y, this.pumpAt.z);
        c.audio.playEffect('drip', this.pumpAt.x, 0.3, this.pumpAt.z, 1);
      }
      if (Number(c.flags.drain) >= 1) {
        c.flags.drained = true;
        c.flags.draining = false;
        c.syncWorld();
        c.hud.toast(c.t('hud.drained'), 4);
        c.saveNow();
      }
    }
    if (this.water) {
      const lv = this.level();
      this.water.position.y = (c.ents.water?.floorY ?? 0) + lv;
      this.water.visible = lv > 0.03;
      if (this.ripple) this.ripple.offset.set(this.ripple.offset.x + dt * 0.01, this.ripple.offset.y + dt * 0.006);
      const inWater = lv > 0.08 && (c.ents.water?.zones ?? []).some((z) => inBox(pp.x, pp.z, z.min, z.max));
      if (inWater !== this.wading) {
        this.wading = inWater;
        c.setWading(inWater);
      }
    }

    // wheels: turned ones stay open; a wrong turn bangs and spins them all back
    const turned = this.turned();
    if (this.wrongTimer >= 0) {
      this.wrongTimer -= dt;
      if (this.wrongTimer < 0) {
        c.flags.valves = '';
        const wy = c.origin.y + 1.6;
        const wz = c.origin.z + 5.2;
        c.audio.playEffect('doorSlam', this.pumpAt.x, wy, wz, 1.1);
        c.audio.playEffect('scrape', this.pumpAt.x, wy, wz, 0.9);
        c.noise.emit('throwImpact', this.pumpAt.x, wy, wz);
        c.hud.toast(c.t('hud.valveWrong'), 4);
      }
    }
    for (const w of this.wheels) {
      const want = turned.includes(w.id) || c.flags.drained === true || c.flags.draining === true ? -Math.PI * 1.5 : 0;
      w.angle = damp(w.angle, want, 3, dt);
      w.group.children[0]!.rotation.z = w.angle;
    }

    // the locker door swings open
    if (this.lockerDoor) {
      this.lockerAngle = damp(this.lockerAngle, c.flags.lockerOpen === true ? 1 : 0, 4, dt);
      this.lockerDoor.rotation.y = this.lockerAngle * 1.75;
    }

    if (c.busy()) return;
    const trig = (id: string): boolean => {
      const t = (c.ents.triggers ?? []).find((x) => x.id === id);
      return !!t && inBox(pp.x, pp.z, t.min, t.max);
    };

    // the voice behind Toby's door: "it's stuck, open it"; left alone, it gives up
    if (!c.flags.brother && !c.inventory.has('key:toby') && trig('tobyDoor') && !c.hidden()) {
      c.flags.brother = 'calling';
      this.doorCall = 0;
      c.say('lure_toby_door', 'TOBY?', "Mara? Mara, it's stuck. Open it.", 3.4, this.doorAt);
      c.audio.playEffect('knock', this.doorAt.x, this.doorAt.y, this.doorAt.z, 0.6);
    }
    if (this.doorCall >= 0 && c.flags.brother === 'calling') {
      this.doorCall += dt;
      if (this.doorCall > 20) {
        this.doorCall = -1;
        c.flags.brother = 'done';
        c.say('lure_toby_again', 'TOBY?', '...ask me again.', 2.6, this.doorAt);
        this.later(3.2, () => c.say(null, '', "(It isn't him. It never was. Find his key.)", 3.6));
      }
    }

    if (c.flags.sawWater !== true && trig('sublevel')) {
      c.flags.sawWater = true;
      c.say(null, '', '(Flooded. Every step in this will carry.)', 3.6);
    }

    // the tunnel: the moment she is through the bulkhead, it comes up out of the water behind her
    if (c.flags.chase !== true && c.flags.drained === true && trig('tunnel')) {
      c.flags.chase = true;
      const body = c.body();
      const brain = c.brain();
      if (body && brain) {
        brain.reset();
        body.setActive(true, { x: c.origin.x + 18.4, z: c.origin.z }, -Math.PI / 2);
        brain.wake();
        brain.mercy = false;
        brain.lastHeard = { x: pp.x, z: pp.z };
        brain.sinceHeard = 0;
        brain.awareness = 1.05;
      }
      c.sequencer.play('ch3_tunnel_chase');
      c.saveNow();
    }
  }
}
