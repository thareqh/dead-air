import { describe, expect, it } from 'vitest';
import { TUNING } from '../engine/core';
import { freshSave, migrate, SAVE_VERSION, SaveSystem, type StorageLike } from '../engine/SaveSystem';
import { Breath, FearSystem, FlashlightCharge, Inventory } from './logic';
import { NoiseSystem } from './NoiseSystem';

const DT = 1 / 60;

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  failWrites = false;
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    if (this.failWrites) throw new Error('quota');
    this.data.set(k, v);
  }
  removeItem(k: string): void {
    this.data.delete(k);
  }
}

describe('NoiseSystem', () => {
  it('uses the radii from the design: crouch 1.5, walk 5, sprint 12, slam 18, wind 8', () => {
    const n = new NoiseSystem();
    expect(n.emit('crouchStep', 0, 0, 0).radius).toBe(1.5);
    expect(n.emit('walkStep', 0, 0, 0).radius).toBe(5);
    expect(n.emit('sprintStep', 0, 0, 0).radius).toBe(12);
    expect(n.emit('doorSlow', 0, 0, 0).radius).toBe(2);
    expect(n.emit('doorNormal', 0, 0, 0).radius).toBe(7);
    expect(n.emit('doorSlam', 0, 0, 0).radius).toBe(18);
    expect(n.emit('wind', 0, 0, 0).radius).toBe(8);
    expect(n.emit('throwImpact', 0, 0, 0).radius).toBe(15);
  });

  it('doubles footsteps in water but not other sounds', () => {
    const n = new NoiseSystem();
    n.surfaceMultiplier = TUNING.noise.waterMultiplier;
    expect(n.emit('walkStep', 0, 0, 0).radius).toBe(10);
    expect(n.emit('doorNormal', 0, 0, 0).radius).toBe(7);
  });

  it('loudness falls linearly with path distance and is zero at the radius', () => {
    const n = new NoiseSystem();
    const e = n.emit('walkStep', 0, 0, 0);
    expect(NoiseSystem.loudness(e, 0)).toBe(1);
    expect(NoiseSystem.loudness(e, 2.5)).toBeCloseTo(0.5);
    expect(NoiseSystem.loudness(e, 5)).toBe(0);
    expect(NoiseSystem.loudness(e, 50)).toBe(0);
  });

  it('a wall that lengthens the path makes the same noise quieter', () => {
    const n = new NoiseSystem();
    const e = n.emit('walkStep', 0, 0, 0);
    const straight = NoiseSystem.loudness(e, 2);
    const aroundTheWall = NoiseSystem.loudness(e, 4.5);
    expect(aroundTheWall).toBeLessThan(straight);
  });

  it('forgets events after the memory window and reports recent ones', () => {
    const n = new NoiseSystem();
    n.emit('doorSlam', 0, 0, 0);
    expect(n.heardWithin(5)).toBe(true);
    for (let i = 0; i < 60 * 6; i++) n.update(DT);
    expect(n.events.length).toBe(0);
    expect(n.heardWithin(5)).toBe(false);
  });

  it('silent actions leave no trace', () => {
    const n = new NoiseSystem();
    n.emit('walkStep', 0, 0, 0, 0);
    expect(n.events.length).toBe(0);
  });
});

describe('Inventory', () => {
  it('holds at most six items', () => {
    const inv = new Inventory();
    for (let i = 0; i < 6; i++) expect(inv.add(`item${i}`)).toBe(true);
    expect(inv.add('one too many')).toBe(false);
    expect(inv.slots.length).toBe(6);
  });

  it('removes, counts by prefix, and round-trips through JSON', () => {
    const inv = new Inventory();
    inv.add('fuse5');
    inv.add('fuse15');
    inv.add('tape:T04');
    expect(inv.count('fuse')).toBe(2);
    expect(inv.remove('fuse5')).toBe(true);
    expect(inv.remove('fuse5')).toBe(false);
    const copy = new Inventory();
    copy.restore(inv.toJSON());
    expect(copy.slots).toEqual(['fuse15', 'tape:T04']);
  });
});

describe('FlashlightCharge', () => {
  it('lasts 90 seconds and dims over the last 20', () => {
    const f = new FlashlightCharge();
    for (let i = 0; i < 60 * 69; i++) f.update(DT, true, false);
    expect(f.brightness).toBe(1);
    for (let i = 0; i < 60 * 11; i++) f.update(DT, true, false);
    expect(f.brightness).toBeLessThan(0.6);
    expect(f.brightness).toBeGreaterThan(0.3);
    for (let i = 0; i < 60 * 11; i++) f.update(DT, true, false);
    expect(f.charge).toBe(0);
    expect(f.brightness).toBe(0);
  });

  it('does not drain while switched off', () => {
    const f = new FlashlightCharge();
    for (let i = 0; i < 60 * 30; i++) f.update(DT, false, false);
    expect(f.charge).toBe(TUNING.flashlight.chargeSeconds);
  });

  it('takes 3 seconds of winding to recharge fully, and letting go resets the crank', () => {
    const f = new FlashlightCharge();
    f.charge = 5;
    for (let i = 0; i < 60 * 2; i++) f.update(DT, true, true);
    expect(f.winding).toBe(true);
    f.update(DT, true, false);
    expect(f.windProgress).toBe(0);
    let done = false;
    let frames = 0;
    while (!done && frames < 600) {
      done = f.update(DT, true, true);
      frames++;
    }
    expect(frames / 60).toBeGreaterThan(2.9);
    expect(frames / 60).toBeLessThan(3.1);
    expect(f.charge).toBe(TUNING.flashlight.chargeSeconds);
  });

  it('cannot be wound when already full', () => {
    const f = new FlashlightCharge();
    f.update(DT, true, true);
    expect(f.winding).toBe(false);
  });
});

describe('FearSystem', () => {
  it('rises when the threat is close and in view, and falls slowly afterwards', () => {
    const fear = new FearSystem();
    for (let i = 0; i < 60 * 3; i++) fear.update(DT, 3, true);
    expect(fear.value).toBe(1);
    expect(fear.heartbeatBpm).toBe(TUNING.fear.bpmPanic);
    for (let i = 0; i < 60 * 2; i++) fear.update(DT, null, false);
    expect(fear.value).toBeGreaterThan(0.7);
    for (let i = 0; i < 60 * 10; i++) fear.update(DT, null, false);
    expect(fear.value).toBe(0);
  });

  it('is lower when the threat is near but out of sight', () => {
    const seen = new FearSystem();
    const hidden = new FearSystem();
    for (let i = 0; i < 600; i++) {
      seen.update(DT, 5, true);
      hidden.update(DT, 5, false);
    }
    expect(hidden.value).toBeLessThan(seen.value);
    expect(hidden.value).toBeGreaterThan(0);
  });

  it('is zero beyond the start distance', () => {
    const fear = new FearSystem();
    for (let i = 0; i < 600; i++) fear.update(DT, 20, true);
    expect(fear.value).toBe(0);
  });
});

describe('Breath', () => {
  it('can be held for 8 seconds, then forces a cooldown', () => {
    const b = new Breath();
    let held = 0;
    for (let i = 0; i < 60 * 12; i++) {
      b.update(DT, true);
      if (b.holding) held += DT;
    }
    expect(held).toBeGreaterThan(7.9);
    expect(held).toBeLessThan(8.1);
    expect(b.holding).toBe(false);
  });

  it('recovers when released', () => {
    const b = new Breath();
    for (let i = 0; i < 60 * 4; i++) b.update(DT, true);
    for (let i = 0; i < 60 * 8; i++) b.update(DT, false);
    expect(b.air).toBe(TUNING.player.holdBreath.max);
  });
});

describe('SaveSystem', () => {
  const sample = () => {
    const s = freshSave('ch1', 'cp_room');
    s.inventory = ['fuse15'];
    s.pickedUp = ['fuse_15a'];
    s.doors = { door_south: true };
    s.flags = { generator: true, fusesPlaced: 2, code: '1403' };
    s.collected.tapes = ['T04'];
    return s;
  };

  it('round-trips a save', () => {
    const store = new MemoryStorage();
    const sys = new SaveSystem(store, () => 1234);
    expect(sys.load().status).toBe('none');
    expect(sys.save(sample())).toBe(true);
    const res = sys.load();
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.from).toBe('main');
    expect(res.data).toEqual({ ...sample(), savedAt: 1234 });
  });

  it('falls back to the backup when the main save is corrupt', () => {
    const store = new MemoryStorage();
    const sys = new SaveSystem(store);
    const first = sample();
    sys.save(first);
    const second = sample();
    second.checkpoint = 'cp_corridor';
    sys.save(second);
    store.data.set(SaveSystem.KEY, '{"version":2,"chapter":"ch1","chec'); // truncated write
    const res = sys.load();
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.from).toBe('backup');
    expect(res.data.checkpoint).toBe('cp_room');
  });

  it('reports no save when both copies are unusable', () => {
    const store = new MemoryStorage();
    store.data.set(SaveSystem.KEY, 'not json');
    store.data.set(SaveSystem.BACKUP_KEY, '{"version":99}');
    expect(new SaveSystem(store).load().status).toBe('none');
  });

  it('does not overwrite a good backup with a corrupt main save', () => {
    const store = new MemoryStorage();
    const sys = new SaveSystem(store);
    sys.save(sample());
    sys.save(sample());
    store.data.set(SaveSystem.KEY, 'garbage');
    sys.save(sample());
    expect(() => migrate(JSON.parse(store.data.get(SaveSystem.BACKUP_KEY)!) as unknown)).not.toThrow();
  });

  it('migrates a version 1 save', () => {
    const store = new MemoryStorage();
    store.data.set(SaveSystem.KEY, JSON.stringify({ version: 1, chapter: 'prologue', checkpoint: 'shed', inventory: ['cutters'], tapes: ['T01'] }));
    const res = new SaveSystem(store).load();
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    expect(res.migrated).toBe(true);
    expect(res.data.version).toBe(SAVE_VERSION);
    expect(res.data.inventory).toEqual(['cutters']);
    expect(res.data.collected).toEqual({ tapes: ['T01'], notes: [] });
    expect(res.data.pickedUp).toEqual([]);
  });

  it('repairs malformed optional fields instead of rejecting the save', () => {
    const { data } = migrate({ version: 2, chapter: 'ch2', checkpoint: 'vault', inventory: 'oops', doors: { a: true, b: 'yes' }, flags: { ok: 1, bad: {} } });
    expect(data.inventory).toEqual([]);
    expect(data.doors).toEqual({ a: true });
    expect(data.flags).toEqual({ ok: 1 });
  });

  it('survives a device that refuses writes', () => {
    const store = new MemoryStorage();
    store.failWrites = true;
    expect(new SaveSystem(store).save(sample())).toBe(false);
  });
});
