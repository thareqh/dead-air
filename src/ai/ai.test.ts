import { describe, expect, it } from 'vitest';
import { TUNING } from '../engine/core';
import { NoiseSystem, type NoiseEvent } from '../gameplay/NoiseSystem';
import { Director, ListenerBrain, type BrainInput, type BrainWorld } from './ListenerBrain';
import { NavGrid } from './NavGrid';

const L = TUNING.listener;
const DT = 1 / 60;
const STANDARD = TUNING.difficulty.standard;

/** A 10 x 6 room split by a wall at x = 0 with a 1 m doorway at the north end (z 2..3). */
function twoRooms(): NavGrid {
  return new NavGrid(
    { minX: -5, maxX: 5, minZ: -3, maxZ: 3 },
    0.25,
    [
      { p: [0, 1.5, -0.5], s: [0.2, 3, 5] }, // dividing wall, z -3..2
      { p: [0, -0.1, 0], s: [10, 0.2, 6] }, // floor (must not block)
      { p: [0, 3.1, 0], s: [10, 0.2, 6] }, // ceiling (must not block)
    ],
    0.3,
  );
}

describe('NavGrid', () => {
  it('floors and ceilings do not block, walls do', () => {
    const g = twoRooms();
    expect(g.isWalkable(-3, 0)).toBe(true);
    expect(g.isWalkable(0, 0)).toBe(false);
    expect(g.isWalkable(0.4, 0)).toBe(false); // within the body radius of the wall
    expect(g.isWalkable(0, 2.6)).toBe(true); // the doorway
  });

  it('finds a route through the doorway', () => {
    const g = twoRooms();
    const path = g.findPath(-3, -2, 3, -2);
    expect(path).not.toBeNull();
    expect(path!.some((p) => p.z > 2)).toBe(true);
    const last = path![path!.length - 1]!;
    expect(last.x).toBeCloseTo(3, 1);
    expect(last.z).toBeCloseTo(-2, 1);
  });

  it('path distance around a wall is much longer than the straight line', () => {
    const g = twoRooms();
    const straight = Math.hypot(6, 0);
    const walked = g.pathDistance(-3, -2, 3, -2);
    expect(walked).toBeGreaterThan(straight + 4);
    expect(g.pathDistance(-3, -2, -1, -2)).toBeCloseTo(2, 5); // clear line of walk
  });

  it('reports no route into a sealed area', () => {
    const g = new NavGrid({ minX: -2, maxX: 2, minZ: -2, maxZ: 2 }, 0.25, [{ p: [0, 1, 0], s: [0.2, 2, 4] }], 0.3);
    expect(g.findPath(-1, 0, 1, 0)).toBeNull();
    expect(g.pathDistance(-1, 0, 1, 0)).toBe(Infinity);
  });

  it('respects rotated boxes', () => {
    const g = new NavGrid({ minX: -2, maxX: 2, minZ: -2, maxZ: 2 }, 0.125, [{ p: [0, 1, 0], s: [2, 1, 0.2], yaw: 90 }], 0.1);
    expect(g.isWalkable(0, 0.8)).toBe(false); // the box now lies along z
    expect(g.isWalkable(0.8, 0)).toBe(true);
  });
});

// ------------------------------------------------------------------ brain helpers
function makeWorld(overrides: Partial<BrainWorld> = {}): BrainWorld {
  return {
    pathDistance: (ax, az, bx, bz) => Math.hypot(bx - ax, bz - az),
    patrol: [{ x: 0, z: 0 }, { x: 4, z: 0 }],
    hidingSpots: [{ id: 'locker', x: 2, z: 2 }],
    random: () => 0.5,
    ...overrides,
  };
}

const noise = (kind: Parameters<NoiseSystem['emit']>[0], x: number, z: number): NoiseEvent => new NoiseSystem().emit(kind, x, 0, z);

function input(p: Partial<BrainInput> = {}): BrainInput {
  return { dt: DT, selfX: 0, selfZ: 0, heard: [], playerX: 50, playerZ: 50, playerHiddenIn: null, playerNoisyRecently: false, arrived: false, ...p };
}

function run(brain: ListenerBrain, seconds: number, p: Partial<BrainInput> = {}): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) brain.update(input(p));
}

describe('ListenerBrain: hearing', () => {
  it('stays dormant until woken, then patrols', () => {
    const b = new ListenerBrain(makeWorld(), STANDARD);
    run(b, 1);
    expect(b.state).toBe('DORMANT');
    b.wake();
    b.update(input());
    expect(b.state).toBe('PATROL');
    expect(b.speed).toBe(L.speed.patrol);
  });

  it('a chase whose sound has gone stale ends once and does not flip back and forth', () => {
    // woken straight into chase-level awareness but with nothing heard recently (a scripted wake)
    const b = new ListenerBrain(makeWorld(), STANDARD);
    b.wake();
    b.awareness = 1.05;
    b.lastHeard = { x: 5, z: 0 };
    let changes = 0;
    let prev = b.state;
    for (let k = 0; k < 120; k++) {
      b.update(input({ arrived: false }));
      if (b.state !== prev) changes++;
      prev = b.state;
    }
    expect(changes).toBeLessThanOrEqual(3);
    expect(b.state).not.toBe('CHASE');
  });

  it('a fresh chase (just heard) runs at chase speed toward the sound', () => {
    const b = new ListenerBrain(makeWorld(), STANDARD);
    b.wake();
    b.awareness = 1.05;
    b.lastHeard = { x: 5, z: 0 };
    b.sinceHeard = 0;
    for (let k = 0; k < 30; k++) b.update(input({ arrived: false }));
    expect(b.state).toBe('CHASE');
    expect(b.speed).toBeGreaterThan(L.speed.investigate);
  });

  it('while leaving, a clear noise turns it back to investigate', () => {
    const b = new ListenerBrain(makeWorld(), STANDARD);
    b.wake();
    b.leave({ x: -10, z: 0 });
    b.awareness = (L.awareness.investigate + L.awareness.chase) / 2;
    b.update(input({ arrived: false }));
    expect(b.leaving).toBe(false);
    expect(b.state).toBe('INVESTIGATE');
  });

  it('a faint noise makes it suspicious, a clear one makes it investigate, a loud one makes it chase', () => {
    const faint = new ListenerBrain(makeWorld(), STANDARD);
    faint.wake();
    faint.update(input({ heard: [noise('walkStep', 1.4, 0)] })); // loudness 0.72 -> awareness 0.32
    faint.update(input());
    expect(faint.state).toBe('SUSPICIOUS');

    const clear = new ListenerBrain(makeWorld(), STANDARD);
    clear.wake();
    clear.update(input({ heard: [noise('doorNormal', 1, 0), noise('doorNormal', 1, 0)] })); // ~0.77
    clear.update(input());
    expect(clear.state).toBe('INVESTIGATE');
    expect(clear.target).toEqual({ x: 1, z: 0 });

    const loud = new ListenerBrain(makeWorld(), STANDARD);
    loud.wake();
    loud.update(input({ heard: [noise('doorSlam', 1, 0), noise('doorSlam', 1, 0), noise('doorSlam', 1, 0)] }));
    loud.update(input());
    expect(loud.state).toBe('CHASE');
  });

  it('cannot hear a noise beyond its radius', () => {
    const b = new ListenerBrain(makeWorld(), STANDARD);
    b.wake();
    b.update(input({ heard: [noise('walkStep', 6, 0)] })); // radius 5
    expect(b.awareness).toBe(0);
  });

  it('a wall between you and it muffles the same noise', () => {
    const grid = twoRooms();
    const open = new ListenerBrain(makeWorld(), STANDARD);
    const walled = new ListenerBrain(makeWorld({ pathDistance: (ax, az, bx, bz) => grid.pathDistance(ax, az, bx, bz) }), STANDARD);
    open.wake();
    walled.wake();
    // noise 2 m away in a straight line, but on the other side of the dividing wall
    const e = noise('doorNormal', 1, -2);
    open.update(input({ selfX: -1, selfZ: -2, heard: [e] }));
    walled.update(input({ selfX: -1, selfZ: -2, heard: [e] }));
    expect(walled.awareness).toBeLessThan(open.awareness);
    expect(walled.awareness).toBe(0); // the walk round through the doorway is longer than 7 m
  });

  it('awareness drains away in silence', () => {
    const b = new ListenerBrain(makeWorld(), STANDARD);
    b.wake();
    b.update(input({ heard: [noise('walkStep', 1.4, 0)] }));
    const peak = b.awareness;
    run(b, 3);
    expect(b.awareness).toBeLessThan(peak);
    run(b, 10);
    expect(b.awareness).toBe(0);
  });

  it('Story difficulty hears less than Nightmare', () => {
    const story = new ListenerBrain(makeWorld(), TUNING.difficulty.story);
    const night = new ListenerBrain(makeWorld(), TUNING.difficulty.nightmare);
    story.wake();
    night.wake();
    const e = noise('walkStep', 3, 0);
    story.update(input({ heard: [e] }));
    night.update(input({ heard: [e] }));
    expect(story.awareness).toBeLessThan(night.awareness);
  });

  it('is blind: a silent player standing in plain view is not noticed', () => {
    const b = new ListenerBrain(makeWorld(), STANDARD);
    b.wake();
    run(b, 5, { playerX: 2, playerZ: 0 });
    expect(b.state).toBe('PATROL');
  });

  it('but walking into the player starts a chase', () => {
    const b = new ListenerBrain(makeWorld(), STANDARD);
    b.wake();
    b.update(input({ playerX: 0.5, playerZ: 0 }));
    b.update(input({ playerX: 0.5, playerZ: 0 }));
    expect(['CHASE', 'ATTACK']).toContain(b.state);
  });
});

describe('ListenerBrain: chase and search', () => {
  const chasing = (world = makeWorld()): ListenerBrain => {
    const b = new ListenerBrain(world, STANDARD);
    b.wake();
    b.update(input({ heard: [noise('doorSlam', 1, 0), noise('doorSlam', 1, 0), noise('doorSlam', 1, 0)] }));
    b.update(input());
    return b;
  };

  it('chases at 5.2 m/s toward the last sound and follows new sounds', () => {
    const b = chasing();
    expect(b.speed).toBeCloseTo(5.2);
    b.update(input({ heard: [noise('sprintStep', 3, 1)] }));
    expect(b.target).toEqual({ x: 3, z: 1 });
  });

  it('gives up 8 seconds after the last sound and starts searching', () => {
    const b = chasing();
    run(b, 7.5);
    expect(b.state).toBe('CHASE');
    run(b, 1);
    expect(b.state).toBe('SEARCH');
  });

  it('attacks when it reaches a player who is not hidden', () => {
    const b = chasing();
    const out = [b.update(input({ playerX: 0.5, playerZ: 0 })), b.update(input({ playerX: 0.5, playerZ: 0 }))];
    expect(b.state).toBe('ATTACK');
    expect(out.some((o) => o.attack)).toBe(true);
  });

  it('does not attack a hidden player it merely stands next to', () => {
    const b = chasing();
    run(b, 2, { playerX: 0.4, playerZ: 0, playerHiddenIn: 'locker' });
    expect(b.state).toBe('CHASE');
  });

  it('opens the hiding spot if you made a noise inside it in the last few seconds', () => {
    const b = chasing();
    run(b, 8.2); // loses the trail -> SEARCH
    expect(b.state).toBe('SEARCH');
    b.update(input({ selfX: 2, selfZ: 2, arrived: true, playerHiddenIn: 'locker', playerNoisyRecently: true }));
    let opened: string | null = null;
    let attacked = false;
    for (let k = 0; k < 60 * 4; k++) {
      const o = b.update(input({ selfX: 2, selfZ: 2, arrived: true, playerHiddenIn: 'locker', playerNoisyRecently: true }));
      opened = opened ?? o.openSpot;
      attacked = attacked || o.attack;
    }
    expect(opened).toBe('locker');
    expect(attacked).toBe(true);
  });

  it('usually walks past a hiding spot if you stayed silent', () => {
    const b = chasing(makeWorld({ random: () => 0.5 })); // 0.5 > 15 percent
    run(b, 8.2);
    let opened: string | null = null;
    for (let k = 0; k < 60 * 5; k++) {
      const o = b.update(input({ selfX: 2, selfZ: 2, arrived: true, playerHiddenIn: 'locker', playerNoisyRecently: false }));
      opened = opened ?? o.openSpot;
    }
    expect(opened).toBeNull();
    expect(b.state).toBe('PATROL');
  });

  it('but 15 percent of the time it checks anyway', () => {
    const b = chasing(makeWorld({ random: () => 0.1 })); // 0.1 < 0.15
    run(b, 8.2);
    let attacked = false;
    for (let k = 0; k < 60 * 5; k++) attacked = b.update(input({ selfX: 2, selfZ: 2, arrived: true, playerHiddenIn: 'locker', playerNoisyRecently: false })).attack || attacked;
    expect(attacked).toBe(true);
  });

  it('a slammed door staggers it for 2.5 seconds, then it resumes the chase', () => {
    const b = chasing();
    b.stagger();
    expect(b.state).toBe('STAGGERED');
    run(b, 2.4);
    expect(b.state).toBe('STAGGERED');
    expect(b.speed).toBe(0);
    run(b, 0.3);
    expect(b.state).toBe('CHASE');
  });

  it('investigates a sound, lingers 6 to 10 seconds, then searches', () => {
    const b = new ListenerBrain(makeWorld(), STANDARD);
    b.wake();
    b.update(input({ heard: [noise('doorNormal', 1, 0), noise('doorNormal', 1, 0)] }));
    b.update(input());
    expect(b.state).toBe('INVESTIGATE');
    b.update(input({ selfX: 1, selfZ: 0, arrived: true }));
    run(b, 5.5, { selfX: 1, selfZ: 0, arrived: true });
    expect(b.state).toBe('INVESTIGATE');
    run(b, 5, { selfX: 1, selfZ: 0, arrived: true });
    expect(b.state).not.toBe('INVESTIGATE');
  });

  it('walks off and goes dormant when told to leave', () => {
    const b = chasing();
    b.leave({ x: 9, z: 9 });
    b.update(input());
    expect(b.target).toEqual({ x: 9, z: 9 });
    const o = b.update(input({ arrived: true }));
    expect(o.left).toBe(true);
    expect(b.state).toBe('DORMANT');
  });
});

describe('Director', () => {
  const base = { dt: DT, leaving: false, patrolLoops: 0, chaseEnded: false, campingHiddenPlayer: false };

  it('wakes the Listener after the first quiet period', () => {
    const d = new Director(() => 0.5);
    let cmd = 'none';
    let t = 0;
    while (cmd === 'none' && t < 100) {
      cmd = d.update({ ...base, state: 'DORMANT' });
      t += DT;
    }
    expect(cmd).toBe('wake');
    expect(t).toBeGreaterThan(TUNING.director.firstAppearance - 1);
  });

  it('sends it away for 60 to 90 seconds once a chase and its search are over', () => {
    const d = new Director(() => 0.5);
    d.awayTimer = 0;
    d.update({ ...base, state: 'CHASE' });
    expect(d.update({ ...base, state: 'SEARCH', chaseEnded: true })).toBe('none');
    expect(d.update({ ...base, state: 'PATROL' })).toBe('leave');
    expect(d.awayTimer).toBeGreaterThanOrEqual(60);
    expect(d.awayTimer).toBeLessThanOrEqual(90);
  });

  it('never camps a hiding spot the player is in for more than 20 seconds', () => {
    const d = new Director(() => 0.5);
    let cmd = 'none';
    let t = 0;
    while (cmd === 'none' && t < 40) {
      cmd = d.update({ ...base, state: 'SEARCH', campingHiddenPlayer: true });
      t += DT;
    }
    expect(cmd).toBe('leave');
    expect(t).toBeGreaterThan(19.5);
    expect(t).toBeLessThan(20.5);
  });

  it('ends an uneventful patrol and brings it back within the safe-too-long limit', () => {
    const d = new Director(() => 0.99);
    expect(d.update({ ...base, state: 'PATROL', patrolLoops: 2 })).toBe('leave');
    expect(d.awayTimer).toBeLessThanOrEqual(TUNING.director.safeTooLong);
  });

  it('tracks how much of the time the Listener is active', () => {
    const d = new Director();
    for (let i = 0; i < 600; i++) d.update({ ...base, state: i < 200 ? 'PATROL' : 'DORMANT', leaving: true });
    expect(d.activeSeconds / d.totalSeconds).toBeCloseTo(1 / 3, 1);
  });
});

describe('ListenerBrain: the silent ambush', () => {
  /** chased, then lost: it searches a room with no hiding places and finds nothing */
  const lost = (random: () => number): ListenerBrain => {
    const b = new ListenerBrain(makeWorld({ hidingSpots: [], random }), STANDARD);
    b.wake();
    b.update(input({ heard: [noise('doorSlam', 1, 0), noise('doorSlam', 1, 0), noise('doorSlam', 1, 0)] }));
    run(b, L.chaseLoseSeconds + 0.5);
    b.update(input());
    return b;
  };

  it('sometimes, instead of wandering off, it stands where it lost you, silent, for a long time', () => {
    const b = lost(() => 0.1);
    expect(b.state).toBe('SUSPICIOUS');
    expect(b.ambush).toBe(true);
    expect(b.attention).toBeNull();
    expect(b.speed).toBe(0);
    run(b, L.ambush.seconds[0]! - 1);
    expect(b.ambush).toBe(true);
    run(b, L.ambush.seconds[1]!);
    expect(b.ambush).toBe(false);
    expect(b.state).toBe('PATROL');
  });

  it('otherwise it goes back to its rounds', () => {
    const b = lost(() => 0.5);
    expect(b.ambush).toBe(false);
    expect(b.state).toBe('PATROL');
  });

  it('while it waits it hears further than usual', () => {
    const step = noise('walkStep', 0, 0);
    const beyond = step.radius * STANDARD.hearing * 1.2; // out of its normal hearing, inside the ambush's
    const waiting = lost(() => 0.1);
    const before = waiting.awareness;
    waiting.update(input({ heard: [noise('walkStep', beyond, 0)] }));
    expect(waiting.awareness).toBeGreaterThan(before);
    const patrolling = lost(() => 0.5);
    const was = patrolling.awareness;
    patrolling.update(input({ heard: [noise('walkStep', beyond, 0)] }));
    expect(patrolling.awareness).toBeLessThanOrEqual(was);
  });
});
