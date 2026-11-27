import type { Spawn } from '../gameplay/PlayerController';
import type { RoomEntities } from './BakedRoom';

/**
 * Halden Ridge as one building. Each floor is still baked on its own (tools/levels/gen-chN.mjs), but
 * all of them are loaded together, each at its place in the building, and joined by the stairwell,
 * the service lift and the cable-tunnel bulkhead. You can go back up as freely as you came down.
 *
 *   ground floor   offices and reception        (ch1)  y  0
 *   B1             the archive                  (ch2)  y -4.6   below and east of the stairwell
 *   B2             staff quarters, sublevel     (ch3)  y -9.4   under the archive's service lift
 *   B2 (east)      the transmitter hall         (ch4)  y -9.4   through the bulkhead at the end of the tunnel
 */
export type FloorId = 'ch1' | 'ch2' | 'ch3' | 'ch4';
export const FLOORS: FloorId[] = ['ch1', 'ch2', 'ch3', 'ch4'];

/** where each floor's own origin sits in the building */
export const LAYOUT: Record<FloorId, [number, number, number]> = {
  ch1: [0, 0, 0],
  ch2: [17.2, -4.6, 0],
  ch3: [40.7, -9.4, -8.8],
  ch4: [87.75, -9.4, -8.8],
};

/** how each floor is reached, in that floor's own coordinates */
export const ARRIVAL: Record<string, { floor: FloorId; spawn: Spawn }> = {
  stairsDown: { floor: 'ch2', spawn: { x: -1.0, y: 0.05, z: 0, yawDeg: -90 } },
  stairsUp: { floor: 'ch1', spawn: { x: 10.2, y: 0.05, z: 0, yawDeg: 90 } },
  liftDown: { floor: 'ch3', spawn: { x: -1.5, y: 0.05, z: 0, yawDeg: -90 } },
  liftUp: { floor: 'ch2', spawn: { x: 20.1, y: 0.05, z: -8.8, yawDeg: 90 } },
  hallIn: { floor: 'ch4', spawn: { x: -2.2, y: 0.05, z: 0, yawDeg: -90 } },
  hallOut: { floor: 'ch3', spawn: { x: 43.1, y: 0.05, z: 0, yawDeg: 90 } },
};

/** the ways back up, as things to use (floor-local positions) */
export const RETURNS: Array<{ id: string; floor: FloorId; at: number[]; to: keyof typeof ARRIVAL; kind: 'stairs' | 'lift' | 'bulkhead' }> = [
  { id: 'stairs_up', floor: 'ch2', at: [-1.85, 1.1, 0], to: 'stairsUp', kind: 'stairs' },
  { id: 'lift_up', floor: 'ch3', at: [-2.25, 1.15, 0], to: 'liftUp', kind: 'lift' },
  { id: 'bulkhead_back', floor: 'ch4', at: [-2.85, 1.15, 0], to: 'hallOut', kind: 'bulkhead' },
];

export function worldSpawn(floor: FloorId, s: Spawn): Spawn {
  const [ox, oy, oz] = LAYOUT[floor];
  return { x: s.x + ox, y: s.y + oy, z: s.z + oz, yawDeg: s.yawDeg };
}

const add3 = (a: number[] | undefined, o: number[]): number[] => (a ? [(a[0] ?? 0) + (o[0] ?? 0), (a[1] ?? 0) + (o[1] ?? 0), (a[2] ?? 0) + (o[2] ?? 0)] : []);
/** [x, z] pairs */
const add2 = (a: number[] | undefined, o: number[]): number[] => (a ? [(a[0] ?? 0) + (o[0] ?? 0), (a[1] ?? 0) + (o[2] ?? 0)] : []);

/**
 * A floor's entities moved into building coordinates. Door flags are given the floor's prefix (the
 * floor's script keeps its own flags under that prefix, as 'ch3.drained').
 */
export function offsetEntities(src: RoomEntities, floor: FloorId): RoomEntities {
  const o = LAYOUT[floor];
  const e = JSON.parse(JSON.stringify(src)) as RoomEntities;
  for (const d of e.doors ?? []) {
    d.hinge = add3(d.hinge, o);
    if (d.flag) d.flag = `${floor}.${d.flag}`;
  }
  for (const h of e.hidingSpots ?? []) {
    h.at = add3(h.at, o);
    h.eye = add3(h.eye, o);
    h.exit = add3(h.exit, o);
  }
  for (const p of e.pickups ?? []) p.p = add3(p.p, o);
  for (const c of e.checkpoints ?? []) {
    c.min = add3(c.min, o);
    c.max = add3(c.max, o);
    c.spawn = { x: c.spawn.x + o[0], y: c.spawn.y + o[1], z: c.spawn.z + o[2], yawDeg: c.spawn.yawDeg };
  }
  for (const r of e.readables ?? []) r.at = add3(r.at, o);
  for (const d of e.dressing ?? []) d.at = add3(d.at, o);
  if (e.points) for (const k of Object.keys(e.points)) e.points[k] = add3(e.points[k], o);
  if (e.sightingZone) e.sightingZone = { min: add2(e.sightingZone.min, o), max: add2(e.sightingZone.max, o) };
  for (const k of e.keypads ?? []) k.at = add3(k.at, o);
  if (e.fuseBox) e.fuseBox.at = add3(e.fuseBox.at, o);
  const ex = (e as { exit?: { min: number[]; max: number[] } }).exit;
  if (ex) {
    ex.min = add3(ex.min, o);
    ex.max = add3(ex.max, o);
  }
  if (e.debugThreat) e.debugThreat = add3(e.debugThreat, o);
  const L = e.listener;
  if (L) {
    L.spawn = add2(L.spawn, o);
    L.patrol = L.patrol.map((p) => add2(p, o));
    if (L.entrances) L.entrances = L.entrances.map((p) => add2(p, o));
    L.nav = { minX: L.nav.minX + o[0], maxX: L.nav.maxX + o[0], minZ: L.nav.minZ + o[2], maxZ: L.nav.maxZ + o[2] };
  }
  for (const a of e.apparitions ?? []) a.p = add3(a.p, o);
  if (e.soundSpots) {
    const s = e.soundSpots;
    s.far = s.far.map((p) => add3(p, o));
    s.above = s.above.map((p) => add3(p, o));
    s.knock = s.knock.map((p) => add3(p, o));
    s.radio = add3(s.radio, o);
  }
  for (const q of e.quietZones ?? []) {
    q.min = add2(q.min, o);
    q.max = add2(q.max, o);
  }
  for (const r of e.radios ?? []) r.at = add3(r.at, o);
  if (e.reader) {
    e.reader.at = add3(e.reader.at, o);
    if (e.reader.decks) e.reader.decks = e.reader.decks.map((d) => add3(d, o));
  }
  for (const v of e.valves ?? []) v.at = add3(v.at, o);
  if (e.water) {
    e.water.zones = e.water.zones.map((z) => ({ min: add2(z.min, o), max: add2(z.max, o) }));
    e.water.floorY = o[1];
  }
  for (const c of e.consoles ?? []) {
    c.at = add3(c.at, o);
    if (c.screen) c.screen = add3(c.screen, o);
    if (c.dial) c.dial = add3(c.dial, o);
  }
  if (e.mainConsole) {
    e.mainConsole.deck = add3(e.mainConsole.deck, o);
    e.mainConsole.reel = add3(e.mainConsole.reel, o);
  }
  for (const t of e.triggers ?? []) {
    t.min = add2(t.min, o);
    t.max = add2(t.max, o);
  }
  if (e.tobyLocker) {
    e.tobyLocker.at = add3(e.tobyLocker.at, o);
    e.tobyLocker.hinge = add3(e.tobyLocker.hinge, o);
    e.tobyLocker.keypad = add3(e.tobyLocker.keypad, o);
  }
  return e;
}

/**
 * All floors' entities as one set, for the systems that work the same everywhere (doors, pickups,
 * notes, keypads, lockers, radios, checkpoints, dressing). Named points from later floors in the
 * list win, so pass the ground floor last.
 */
export function mergeEntities(list: RoomEntities[]): RoomEntities {
  const out: RoomEntities = { doors: [], hidingSpots: [], pickups: [], checkpoints: [], readables: [], dressing: [], keypads: [], radios: [], quietZones: [], points: {} };
  for (const e of list) {
    out.doors!.push(...(e.doors ?? []));
    out.hidingSpots!.push(...(e.hidingSpots ?? []));
    out.pickups!.push(...(e.pickups ?? []));
    out.checkpoints!.push(...(e.checkpoints ?? []));
    out.readables!.push(...(e.readables ?? []));
    out.dressing!.push(...(e.dressing ?? []));
    out.keypads!.push(...(e.keypads ?? []));
    out.radios!.push(...(e.radios ?? []));
    out.quietZones!.push(...(e.quietZones ?? []));
    Object.assign(out.points!, e.points ?? {});
    if (e.fuseBox) out.fuseBox = e.fuseBox;
    if (e.sightingZone) out.sightingZone = e.sightingZone;
    const ex = (e as { exit?: unknown }).exit;
    if (ex) (out as { exit?: unknown }).exit = ex;
    if (e.debugThreat) out.debugThreat = e.debugThreat;
  }
  return out;
}

/** The floor whose plan contains (x, z) and whose floor level is nearest the feet at y. */
export function floorAt(x: number, y: number, z: number, navs: Record<FloorId, { minX: number; maxX: number; minZ: number; maxZ: number } | undefined>): FloorId {
  let best: FloorId = 'ch1';
  let bestD = Infinity;
  for (const f of FLOORS) {
    const n = navs[f];
    if (!n || x < n.minX - 0.5 || x > n.maxX + 0.5 || z < n.minZ - 0.5 || z > n.maxZ + 0.5) continue;
    const d = Math.abs(y - LAYOUT[f][1]);
    if (d < bestD) {
      bestD = d;
      best = f;
    }
  }
  return best;
}
