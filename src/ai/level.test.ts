import { describe, expect, it } from 'vitest';
import level from '../data/levels/lookdev.json';
import { TUNING } from '../engine/core';
import { NoiseSystem, type NoiseEvent } from '../gameplay/NoiseSystem';
import { ListenerBrain } from './ListenerBrain';
import { NavGrid, type NavPoint } from './NavGrid';

/**
 * The Listener simulated in the real level data, without rendering: the same
 * grid and brain the game uses, with a minimal walker standing in for the body.
 */
const L = TUNING.listener;
const DT = 1 / 60;
const ents = level.entities;
const LD = ents.listener;
const solids = level.prims.filter((p) => p.collide && p.t === 'box').map((p) => ({ p: p.p, s: p.s ?? [0, 0, 0], yaw: (p as { yaw?: number }).yaw }));
const grid = new NavGrid(LD.nav, TUNING.nav.cell, solids, TUNING.nav.agentRadius);
const patrol: NavPoint[] = LD.patrol.map((w) => ({ x: w[0]!, z: w[1]! }));
const spawn: NavPoint = { x: LD.spawn[0]!, z: LD.spawn[1]! };
const locker = ents.hidingSpots[0]!;

class Sim {
  x = spawn.x;
  z = spawn.z;
  time = 0;
  brain: ListenerBrain;
  noise = new NoiseSystem();
  pending: NoiseEvent[] = [];
  /** standing still in a clear corner, off the patrol route */
  player = { x: 3.0, z: 0.6, hiddenIn: null as string | null };
  attacked = false;
  opened: string[] = [];
  states = new Set<string>();
  private path: NavPoint[] = [];
  private goal: NavPoint | null = null;

  constructor(random = (): number => 0.5) {
    this.noise.onEmit = (e) => this.pending.push(e);
    this.brain = new ListenerBrain(
      { pathDistance: (ax, az, bx, bz) => grid.pathDistance(ax, az, bx, bz), patrol, hidingSpots: [{ id: locker.id, x: locker.exit[0]!, z: locker.exit[2]! }], random },
      TUNING.difficulty.standard,
    );
  }

  step(): void {
    this.time += DT;
    this.noise.update(DT);
    const b = this.brain;
    let arrived = false;
    const t = b.target;
    if (t && b.speed > 0) {
      if (Math.hypot(t.x - this.x, t.z - this.z) <= L.arriveDistance) arrived = true;
      else {
        if (!this.goal || Math.hypot(this.goal.x - t.x, this.goal.z - t.z) > 0.3) {
          this.goal = { ...t };
          this.path = grid.findPath(this.x, this.z, t.x, t.z) ?? [];
          if (!this.path.length) arrived = true;
        }
        const n = this.path[0];
        if (n) {
          const d = Math.hypot(n.x - this.x, n.z - this.z);
          const s = Math.min(d, b.speed * DT);
          if (d > 1e-5) {
            this.x += ((n.x - this.x) / d) * s;
            this.z += ((n.z - this.z) / d) * s;
          }
          if (d - s < 0.12) this.path.shift();
        } else arrived = true;
      }
    } else this.goal = null;
    const out = b.update({
      dt: DT, selfX: this.x, selfZ: this.z, heard: this.pending.splice(0),
      playerX: this.player.x, playerZ: this.player.z, playerHiddenIn: this.player.hiddenIn,
      playerNoisyRecently: this.noise.heardWithin(L.searchRecentNoiseSeconds, 0.5), arrived,
    });
    if (out.attack) this.attacked = true;
    if (out.openSpot) this.opened.push(out.openSpot);
    this.states.add(b.state);
  }

  run(seconds: number, each?: () => void): void {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      each?.();
      this.step();
    }
  }
}

describe('level: lookdev navigation', () => {
  it('every patrol point, the spawn and the locker approach are walkable', () => {
    for (const p of [...patrol, spawn, { x: locker.exit[0]!, z: locker.exit[2]! }]) expect(grid.isWalkable(p.x, p.z), `${p.x},${p.z}`).toBe(true);
  });

  it('the whole patrol route is connected, through the doorway', () => {
    let from = spawn;
    for (const p of patrol) {
      const d = grid.pathDistance(from.x, from.z, p.x, p.z);
      expect(d, `${from.x},${from.z} -> ${p.x},${p.z}`).toBeLessThan(20);
      from = p;
    }
  });

  it('furniture and walls are obstacles; the corridor is only reachable by the door', () => {
    expect(grid.isWalkable(0.3, -0.2)).toBe(false); // the desk
    expect(grid.isWalkable(-2.3, 2.6)).toBe(true); // the doorway
    expect(grid.isWalkable(0, 2.6)).toBe(false); // the south wall
    // room corner to corridor: must go round by the door, so it is longer than the straight line
    expect(grid.pathDistance(2.5, 1.5, -2.3, 5)).toBeGreaterThan(Math.hypot(4.8, 3.5) + 0.5);
  });
});

describe('level: the Listener hunting in the switchboard room', () => {
  it('walks its full patrol when the player keeps silent, and never attacks', () => {
    const sim = new Sim();
    sim.brain.wake();
    sim.run(120);
    expect(sim.brain.patrolLoops).toBeGreaterThanOrEqual(1);
    expect(sim.attacked).toBe(false);
    expect([...sim.states].every((s) => s === 'PATROL' || s === 'LURE')).toBe(true);
  });

  it('a crouching player two metres away is not heard; a walking one is', () => {
    const quiet = new Sim();
    quiet.brain.wake();
    quiet.x = 1.7;
    quiet.z = 1.4;
    quiet.noise.emit('crouchStep', 1.7, 0, -0.6);
    quiet.step();
    expect(quiet.brain.awareness).toBe(0);
    const loud = new Sim();
    loud.brain.wake();
    loud.x = 1.7;
    loud.z = 1.4;
    loud.noise.emit('walkStep', 1.7, 0, -0.6);
    loud.step();
    expect(loud.brain.awareness).toBeGreaterThan(0);
  });

  it('winding the flashlight in the room brings it from the corridor to you', () => {
    const sim = new Sim();
    sim.brain.wake();
    let wind = 0;
    // 3 seconds of winding next to the door, heard from the corridor
    sim.player.x = -1.6;
    sim.player.z = 1.6;
    sim.run(3, () => {
      wind -= DT;
      if (wind <= 0) {
        wind = 0.35;
        sim.noise.emit('wind', sim.player.x, 0, sim.player.z);
      }
    });
    expect(['INVESTIGATE', 'CHASE', 'ATTACK']).toContain(sim.brain.state);
    sim.run(6);
    expect(Math.hypot(sim.x - sim.player.x, sim.z - sim.player.z) < 1.2 || sim.attacked).toBe(true);
  });

  it('a sprinting player in the open is caught', () => {
    const sim = new Sim();
    sim.brain.wake();
    let step = 0;
    sim.run(15, () => {
      step -= DT;
      if (step <= 0) {
        step = 0.24;
        sim.noise.emit('sprintStep', sim.player.x, 0, sim.player.z);
      }
    });
    expect(sim.attacked).toBe(true);
  });

  it('making noise, then hiding and holding still, survives the search (with average luck)', () => {
    const sim = new Sim(() => 0.5);
    sim.brain.wake();
    sim.player.x = locker.exit[0]!;
    sim.player.z = locker.exit[2]!;
    sim.x = patrol[3]!.x; // it is already in the room, a few metres away
    sim.z = patrol[3]!.z;
    for (let k = 0; k < 3; k++) sim.noise.emit('doorSlam', sim.player.x, 0, sim.player.z);
    sim.step();
    expect(sim.brain.state).toBe('CHASE');
    sim.player.hiddenIn = locker.id; // into the locker, silent from here on
    sim.run(40);
    expect(sim.states.has('SEARCH')).toBe(true);
    expect(sim.attacked).toBe(false);
    expect(sim.brain.state).toBe('PATROL');
  });

  it('making noise inside the locker while it searches gets you found', () => {
    const sim = new Sim(() => 0.5);
    sim.brain.wake();
    sim.player.x = locker.exit[0]!;
    sim.player.z = locker.exit[2]!;
    sim.x = patrol[3]!.x; // it is already in the room, a few metres away
    sim.z = patrol[3]!.z;
    for (let k = 0; k < 3; k++) sim.noise.emit('doorSlam', sim.player.x, 0, sim.player.z);
    sim.step();
    sim.player.hiddenIn = locker.id;
    let gasp = 0;
    sim.run(40, () => {
      gasp -= DT;
      if (gasp <= 0) {
        gasp = 1.1;
        sim.noise.emit('exhausted', sim.player.x, 0, sim.player.z); // out of breath in the locker
      }
    });
    expect(sim.opened).toContain(locker.id);
    expect(sim.attacked).toBe(true);
  });
});

// ------------------------------------------------------------------ Chapter 1
import ch1 from '../data/levels/ch1.json';

describe('level: ch1 navigation', () => {
  const c = ch1.entities;
  const cl = c.listener;
  const csolids = ch1.prims.filter((p) => p.collide && p.t === 'box').map((p) => ({ p: p.p, s: p.s ?? [0, 0, 0], yaw: (p as { yaw?: number }).yaw }));
  const cgrid = new NavGrid(cl.nav, TUNING.nav.cell, csolids, TUNING.nav.agentRadius);
  const pts = cl.patrol.map((w) => ({ x: w[0]!, z: w[1]! }));
  const start = { x: cl.spawn[0]!, z: cl.spawn[1]! };

  it('the spawn, every patrol point and every locker approach are walkable', () => {
    for (const p of [start, ...pts, ...c.hidingSpots.map((h) => ({ x: h.exit[0]!, z: h.exit[2]! }))]) expect(cgrid.isWalkable(p.x, p.z), `${p.x},${p.z}`).toBe(true);
  });

  it('the patrol route is connected through the doorways', () => {
    let from = start;
    for (const p of pts) {
      expect(cgrid.pathDistance(from.x, from.z, p.x, p.z), `${from.x},${from.z} -> ${p.x},${p.z}`).toBeLessThan(40);
      from = p;
    }
  });

  it('every room can be reached from the corridor', () => {
    for (const [x, z] of [[-9, 2.2], [-4.3, 2.2], [1.4, 2.2], [6.6, 2.2], [-7, -2.2], [3.5, -2.2], [7.2, -2.4]]) {
      expect(cgrid.pathDistance(start.x, start.z, x!, z!), `${x},${z}`).toBeLessThan(60);
    }
  });

  it('a locked door is a wall to the Listener until it is unlocked', () => {
    const d = c.doors.find((x) => x.id === 'door_chief')!;
    const inside = { x: 6.6, z: 2.4 };
    expect(cgrid.pathDistance(start.x, start.z, inside.x, inside.z)).toBeLessThan(40);
    cgrid.setRegion(d.hinge[0]! - 0.05, d.hinge[0]! + d.width + 0.05, d.hinge[2]! - 0.4, d.hinge[2]! + 0.4, true);
    expect(cgrid.pathDistance(start.x, start.z, inside.x, inside.z)).toBe(Infinity);
    cgrid.setRegion(d.hinge[0]! - 0.05, d.hinge[0]! + d.width + 0.05, d.hinge[2]! - 0.4, d.hinge[2]! + 0.4, false);
    expect(cgrid.pathDistance(start.x, start.z, inside.x, inside.z)).toBeLessThan(40);
  });
});

// ------------------------------------------------------------------ the whole building: every floor, and its ways round
import ch2 from '../data/levels/ch2.json';
import ch3 from '../data/levels/ch3.json';
import ch4 from '../data/levels/ch4.json';

interface FloorData {
  prims: Array<{ t: string; p: number[]; s?: number[]; collide?: boolean }>;
  entities: { listener: { spawn: number[]; patrol: number[][]; entrances?: number[][]; nav: { minX: number; maxX: number; minZ: number; maxZ: number } }; hidingSpots: Array<{ exit: number[] }> };
}
const floorGrid = (lv: FloorData): NavGrid =>
  new NavGrid(
    lv.entities.listener.nav,
    TUNING.nav.cell,
    lv.prims.filter((p) => p.collide && p.t === 'box').map((p) => ({ p: p.p, s: p.s ?? [0, 0, 0], yaw: (p as { yaw?: number }).yaw })),
    TUNING.nav.agentRadius,
  );

/** [floor, a wall to put across one way, from, to]: with that way shut, there is still another way round */
const LOOPS: Array<[string, FloorData, [number, number, number, number], [number, number], [number, number]]> = [
  ['ch1 staff room (corridor door shut, in by reception)', ch1 as unknown as FloorData, [0.6, 1.6, -1.3, -0.9], [-6, 0], [-0.5, -3.0]],
  ['ch2 south wing (stacks archway shut, round by the back corridor)', ch2 as unknown as FloorData, [6.0, 6.4, -1.3, 1.3], [0, 0], [19.5, -9.0]],
  ['ch3 east wing (locker door shut, round by the duty office)', ch3 as unknown as FloorData, [6.55, 6.85, 5.9, 7.1], [5.4, 0], [9.0, 6.0]],
  ['ch4 south gallery (west door shut, in by the east door)', ch4 as unknown as FloorData, [8.4, 9.6, -9.4, -8.8], [10, -2.3], [9.0, -10.3]],
];

describe('level: the building', () => {
  for (const [name, lv] of [['ch2', ch2], ['ch3', ch3], ['ch4', ch4]] as Array<[string, unknown]>) {
    const f = lv as FloorData;
    const g = floorGrid(f);
    const L2 = f.entities.listener;
    const start = { x: L2.spawn[0]!, z: L2.spawn[1]! };
    it(`${name}: the spawn, entrances, patrol points and hiding-spot approaches are walkable, and the patrol is reachable`, () => {
      const pts = [start, ...(L2.entrances ?? []).map((e) => ({ x: e[0]!, z: e[1]! })), ...L2.patrol.map((w) => ({ x: w[0]!, z: w[1]! })), ...f.entities.hidingSpots.map((h) => ({ x: h.exit[0]!, z: h.exit[2]! }))];
      for (const p of pts) {
        expect(g.isWalkable(p.x, p.z), `${name} ${p.x},${p.z}`).toBe(true);
        expect(g.pathDistance(start.x, start.z, p.x, p.z), `${name} reach ${p.x},${p.z}`).toBeLessThan(160);
      }
    });
  }
  for (const [name, lv, [x0, x1, z0, z1], from, to] of LOOPS) {
    it(`a way round: ${name}`, () => {
      const g = floorGrid(lv);
      expect(g.pathDistance(from[0], from[1], to[0], to[1])).toBeLessThan(160);
      g.setRegion(x0, x1, z0, z1, true);
      expect(g.pathDistance(from[0], from[1], to[0], to[1])).toBeLessThan(200);
    });
  }
});
