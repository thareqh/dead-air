// Generates src/data/levels/ch4.json: Chapter 4, "The Transmitter Hall" (under the mast).
// Run: node tools/levels/gen-ch4.mjs   then bake: blender -b -P tools/blender/bake_room.py -- ch4
//
// Plan (metres, +x east, +z north): a tall hall of transmitter cabinets; three tuning consoles on the
// walls (LOW, MID, HIGH); the main console inside a cage at the east end, held by three interlocks.
//
//   z=9  +--------------------------------------------D(mast)--+
//        | Renn's desk      [MID console]                      |
//        |   ==========   ==========  (cabinet rows)   +-------+
//   z=0  A        ==========                          D CAGE: main console, master reel
//        |   ==========   ==========                   +-------+
//        | [LOW console]          [HIGH console]               |
//   z=-9 +---------------------------------------------------+
//        x=0.2                                                x=24
import { writeFileSync } from 'node:fs';
import { kit } from './kit.mjs';

const K = kit({ ceiling: 6 });
const { box, cyl, place, mount, room, doorZ, door, doorFrame, prims, models, lights, doors, DOOR_W, DOOR_H, H } = K;

let seed = 4141;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ---------------------------------------------------------------- rooms
room('bulkhead vestibule', -3, 0, -1, 1, [{ side: 'E', at: 0, w: 1.4, h: 2.4 }], { floor: 'concrete' });
room('transmitter hall', 0.2, 24, -9, 9, [
  { side: 'W', at: 0, w: 1.4, h: 2.4 },
  { side: 'N', at: 22.5, w: DOOR_W, h: DOOR_H },
  { side: 'S', at: 9.0, w: DOOR_W, h: DOOR_H },
  { side: 'S', at: 16.6, w: DOOR_W, h: DOOR_H },
], { floor: 'concrete' });
doorFrame(0.1, 0, 'z', 1.4, 2.4);
door('door_mast', 22.5, 9.1, 1, { locked: true, m: 'metal' });
// the bulkhead she came through, swung to behind her
box('bulkhead (shut)', [-2.97, 1.05, 0], [0.04, 2.1, 1.0], 'rust', { faces: ['px'] });
cyl('bulkhead wheel', [-2.92, 1.15, 0], 0.18, 0.04, 'rust', { axis: 'x' });
// a service door in the south-west corner, chained shut (it comes in by it)
box('service door (chained)', [1.3, 1.03, -8.97], [0.92, DOOR_H, 0.04], 'metal', { faces: ['pz'] });
box('chain', [1.3, 1.05, -8.93], [0.6, 0.04, 0.03], 'black');

// ---------------------------------------------------------------- transmitter cabinets: three rows, double-sided, meters glowing
const METER = ['#ffb347', '#ffb347', '#7dff9a', '#ff5a3a'];
function cabinetRow(x0, x1, z, gaps = []) {
  const segs = [];
  let a = x0;
  for (const [g0, g1] of gaps) {
    if (g0 > a) segs.push([a, g0]);
    a = g1;
  }
  if (a < x1) segs.push([a, x1]);
  for (const [s0, s1] of segs) {
    const n = Math.round(s1 - s0);
    const w = (s1 - s0) / n;
    for (let k = 0; k < n; k++) {
      const cx = s0 + (k + 0.5) * w;
      box('transmitter cabinet', [cx, 1.2, z], [w - 0.03, 2.4, 0.8], 'panel', { faces: ['px', 'nx', 'pz', 'nz', 'py'] });
      for (const side of [-1, 1]) {
        const fz = z + side * 0.405;
        const f = side > 0 ? 'pz' : 'nz';
        box('cabinet grille', [cx, 0.55, fz], [w * 0.7, 0.5, 0.01], 'black', { faces: [f] });
        if (rnd() < 0.75) {
          const col = METER[Math.floor(rnd() * METER.length)];
          box('meter', [cx - w * 0.2, 1.75, fz + side * 0.002], [0.16, 0.08, 0.01], 'none', { emissive: col, emissiveIntensity: 1.4, faces: [f] });
          box('meter', [cx + w * 0.15, 1.75, fz + side * 0.002], [0.1, 0.05, 0.01], 'none', { emissive: col, emissiveIntensity: 1.0, faces: [f] });
        }
        for (const dx of [-0.25, 0, 0.25]) cyl('dial', [cx + dx * w, 1.35, fz + side * 0.015], 0.03, 0.03, 'black', { axis: 'z' });
      }
    }
    box('cabinet row (collision only)', [(s0 + s1) / 2, 1.2, z], [s1 - s0, 2.4, 0.82], 'none', { faces: [], collide: true });
  }
}
cabinetRow(3.5, 17.5, -4.6, [[9.4, 10.6]]);
cabinetRow(6, 15, 0);
cabinetRow(3.5, 17.5, 4.6, [[13.3, 14.5]]);
// feeder cables from the mast, down the east end behind the cage
for (const z of [3.2, 3.6, -3.4]) cyl('mast feeder', [23.75, H / 2, z], 0.1, H, 'black');
cyl('mast feeder (across)', [12, 5.6, 3.4], 0.12, 23.4, 'black', { axis: 'x' });

// ---------------------------------------------------------------- the catwalk round the walls (out of reach now: the ladder is gone)
for (const z of [-8.45, 8.45]) {
  box('catwalk', [12, 3.4, z], [23, 0.06, 1.1], 'grate', { faces: ['py', 'ny', z < 0 ? 'pz' : 'nz'] });
  box('catwalk rail', [12, 4.45, z + (z < 0 ? 0.52 : -0.52)], [23, 0.05, 0.05], 'metal');
  box('catwalk rail (mid)', [12, 3.95, z + (z < 0 ? 0.52 : -0.52)], [23, 0.04, 0.04], 'metal');
  for (let x = 1; x <= 23; x += 1.5) box('catwalk post', [x, 3.95, z + (z < 0 ? 0.52 : -0.52)], [0.05, 1.05, 0.05], 'metal');
}
for (let k = 0; k < 4; k++) box('ladder rung (broken off)', [0.32, 2.4 + k * 0.32, -7.6], [0.04, 0.03, 0.42], 'rust');

// ---------------------------------------------------------------- the three consoles
const consoles = [];
const dressingSigns = [];
function consoleAt(id, band, x, zWall) {
  const face = zWall < 0 ? 1 : -1; // the way it looks into the hall
  const dz = zWall + face * 0.5;
  const d = place('metal_office_desk', [x, 0, dz], face > 0 ? 0 : 180, { proxy: 'solid' });
  const sz = dz - face * 0.18;
  box(`${band} scope`, [x, d.top + 0.21, sz], [0.55, 0.42, 0.4], 'black', { collide: true });
  box(`${band} scope screen`, [x - 0.06, d.top + 0.24, sz + face * 0.205], [0.32, 0.24, 0.01], 'none', { emissive: '#3dff7a', emissiveIntensity: 0.9, faces: [face > 0 ? 'pz' : 'nz'] });
  cyl(`${band} dial`, [x + 0.18, d.top + 0.16, sz + face * 0.21], 0.045, 0.03, 'brass', { axis: 'z' });
  box('patch bay', [x - 0.7, d.top + 0.35, zWall + face * 0.06], [0.5, 0.7, 0.1], 'black');
  consoles.push({
    id,
    band,
    at: [x, d.top + 0.2, dz + face * 0.05],
    yawDeg: face > 0 ? 0 : 180,
    // the scope's screen (drawn live in the game) and its tuning dial, both facing into the hall
    screen: [x - 0.06, d.top + 0.24, sz + face * 0.2122],
    dial: [x + 0.18, d.top + 0.16, sz + face * 0.2],
    face,
  });
  dressingSigns.push({ tex: `sign_${band.toLowerCase()}`, at: [x, 2.0, zWall + face * 0.006], yawDeg: face > 0 ? 0 : 180, size: [0.5, 0.125] });
  lights.push({ type: 'point', n: `${band} scope glow`, p: [x - 0.06, d.top + 0.3, sz + face * 0.35], color: '#3dff7a', intensity: 0.04, radius: 0.05 });
  return d;
}
const low = consoleAt('console_low', 'LOW', 5, -9);
consoleAt('console_mid', 'MID', 12, 9);
consoleAt('console_high', 'HIGH', 19, -9);

// ---------------------------------------------------------------- Renn's corner: where he sat and asked it questions
const rDesk = place('metal_office_desk', [2.4, 0, 8.3], 180, { proxy: 'solid' });
place('SchoolChair_01', [2.4, 0, 7.5], 190, { proxy: 'collide' });
place('desk_lamp_arm_01', [1.7, rDesk.top - 0.005, 8.55], 200, { shadow: true, emissive: 2 });
cyl('microphone stand', [2.6, rDesk.top + 0.12, 8.45], 0.012, 0.24, 'metal');
cyl('microphone', [2.6, rDesk.top + 0.27, 8.42], 0.028, 0.08, 'black', { axis: 'z' });
place('portable_cassette_player', [3.1, rDesk.top - 0.002, 8.4], 170);
lights.push({ type: 'point', n: "Renn's lamp", p: [1.8, rDesk.top + 0.45, 8.45], color: '#ffc27a', intensity: 0.4, radius: 0.04 });
box('photograph (Ellen)', [2.1, rDesk.top + 0.07, 8.62], [0.1, 0.14, 0.01], 'paper', { yaw: 10 });

// ---------------------------------------------------------------- the cage and the main console
const CX0 = 20.4;
const CZ = 2.6;
const BAR_H = 2.9;
const bar = (x, z) => cyl('cage bar', [x, BAR_H / 2, z], 0.014, BAR_H, 'metal');
for (let x = CX0; x <= 23.95; x += 0.16) {
  bar(x, CZ);
  bar(x, -CZ);
}
for (let z = -CZ; z <= CZ; z += 0.16) if (Math.abs(z) > DOOR_W / 2 + 0.1) bar(CX0, z);
for (const z of [-CZ, CZ]) box('cage rail', [(CX0 + 24) / 2, BAR_H, z], [24 - CX0, 0.06, 0.06], 'metal');
box('cage rail', [CX0, BAR_H, 0], [0.06, 0.06, 2 * CZ], 'metal');
box('cage roof grid', [(CX0 + 24) / 2, BAR_H + 0.02, 0], [24 - CX0, 0.02, 2 * CZ], 'black', { faces: ['ny'] });
for (const z of [-CZ, CZ]) box('cage (collision only)', [(CX0 + 24) / 2, 1.5, z], [24 - CX0, 3, 0.06], 'none', { faces: [], collide: true });
for (const s of [-1, 1]) box('cage (collision only)', [CX0, 1.5, s * (CZ + DOOR_W / 2 + 0.05) / 2], [0.06, 3, CZ - DOOR_W / 2 - 0.05], 'none', { faces: [], collide: true });
doorZ('door_cage', CX0, 0, 1, { locked: true, flag: 'cageOpen', lockedText: 'hud.cageLocked', m: 'metal' });
for (let k = 0; k < 3; k++) box('interlock', [CX0 - 0.06, 1.0 + k * 0.35, DOOR_W / 2 + 0.18], [0.06, 0.12, 0.1], 'none', { emissive: '#ff3a20', emissiveIntensity: 2.5 });
const mDesk = place('metal_office_desk', [23.3, 0, 0], 90, { proxy: 'solid' });
box('feed deck', [23.25, mDesk.top + 0.08, 0.55], [0.4, 0.16, 0.5], 'black', { collide: true });
box('TRANSMIT', [23.04, mDesk.top + 0.12, 0.55], [0.01, 0.06, 0.14], 'none', { emissive: '#ff2a12', emissiveIntensity: 2.2, faces: ['nx'] });
box('master reel machine', [23.55, 1.0, -1.7], [0.6, 2.0, 0.9], 'black', { collide: true });
box('master reel panel', [23.245, 1.45, -1.7], [0.01, 0.9, 0.8], 'metal', { faces: ['nx'] });
lights.push({ type: 'point', n: 'work light over the cage', p: [22.2, 4.2, 0], color: '#ffb066', intensity: 1.1, radius: 0.06 });
box('work light', [22.2, 4.35, 0], [0.3, 0.12, 0.2], 'none', { emissive: '#ffb066', emissiveIntensity: 2 });
cyl('work light cable', [22.2, 5.2, 0], 0.01, 1.6, 'black');

// ---------------------------------------------------------------- light: skylight hatches (moon), red lamps
for (const x of [7.5, 15.5]) {
  box('roof hatch', [x, H - 0.01, 0], [1.4, 0.02, 1.4], 'none', { emissive: '#5d7fb8', emissiveIntensity: 0.6, faces: ['ny'] });
  lights.push({ type: 'sky', n: 'roof hatch (night sky)', c: [x, H - 0.05, 0], u: [0.7, 0, 0], v: [0, 0, 0.7], nrm: [0, -1, 0], color: '#6f8fc4', radiance: 7.5 });
}
for (const [x, z, nz] of [[0.6, 8.96, -1], [0.6, -8.96, 1], [23.6, 8.96, -1], [12, -8.96, 1]]) {
  box('emergency lamp body', [x, 2.6, z], [0.22, 0.1, 0.07], 'black');
  box('emergency lamp lens', [x, 2.6, z + nz * 0.045], [0.16, 0.05, 0.012], 'none', { emissive: '#ff2a12', emissiveIntensity: 3 });
  lights.push({ type: 'point', n: 'emergency lamp', p: [x, 2.52, z + nz * 0.25], color: '#ff2a12', intensity: 0.5, radius: 0.04 });
}

// ---------------------------------------------------------------- hiding places, radios
const cabinets = [];
function cabinet(id, x, z, facing) {
  const along = facing === '+x' || facing === '-x';
  const s = facing === '+x' || facing === '+z' ? 1 : -1;
  box(`cabinet ${id}`, [x, 0.95, z], along ? [0.58, 1.9, 0.9] : [0.9, 1.9, 0.58], 'metal', { collide: true });
  const yawDeg = facing === '+z' ? 180 : facing === '-z' ? 0 : facing === '+x' ? -90 : 90;
  const out = (d) => (along ? [x + s * d, z] : [x, z + s * d]);
  const [ax, az] = out(0.34);
  const [ex, ez] = out(0.06);
  const [xx, xz] = out(0.85);
  cabinets.push({ id, kind: 'locker', at: [ax, 1.25, az], eye: [ex, 1.52, ez], yawDeg, exit: [xx, 0.05, xz] });
}
cabinet('cab_sw', 2.6, -8.71, '+z');
cabinet('cab_n1', 8.4, 8.71, '-z');
cabinet('cab_n2', 16.6, 8.71, '-z');
cabinet('cab_s', 14.6, -8.71, '+z');
box('radio shelf', [0.38, 1.1, -5.5], [0.3, 0.03, 0.7], 'wood', { collide: true });
place('vintage_radio_transceiver', [0.38, 1.115, -5.5], -90);
box('radio shelf', [23.62, 1.1, 6.5], [0.3, 0.03, 0.7], 'wood', { collide: true });
place('vintage_radio_transceiver', [23.62, 1.115, 6.5], 90);
place('korean_fire_extinguisher_01', [0.5, 0, 3.0], -90);
place('old_military_crate', [10.0, 0, -7.6], 10, { proxy: 'collide' });
place('power_box_01', [6.5, 1.5, 8.96], 180);
place('portable_generator', [1.0, 0, -2.5], 90, { proxy: 'solid' });
place('steel_frame_shelves_03', [4.9, 0, 8.62], 180, { proxy: 'solid' });
place('metal_tool_chest', [21.3, 0, -8.62], 180, { proxy: 'solid' });
place('utility_box_01', [0.45, 0, 5.5], 90, { proxy: 'solid' });
place('utility_box_01', [0.45, 0, -6.6], 90, { proxy: 'solid' });
place('cardboard_box_01', [11.2, 0, -8.5], 18, { proxy: 'collide' });
place('cardboard_box_01', [11.22, 0.335, -8.52], -10);
place('retro_multimeter', [12.7, rDesk.top, 8.45], 170);
place('television_02', [5.65, low.top, -8.7], 0);

// ---------------------------------------------------------------- the level
// ---------------------------------------------------------------- the south gallery: the plant under the hall
// Two doors in the hall's south wall open on a low service gallery (a loop round the LOW console's end
// of the hall), and off it the battery room, the generator room and the workshop. Low rooms: their
// own kit, with a 3 m ceiling.
const K2 = kit({ ceiling: 3 });
const LOWROOM = { floor: 'concrete', ceiling: 'ceiling', wallLo: 'wallLo', wallHi: 'wallHi' };
K2.room('south gallery', 0.2, 17.8, -11.4, -9.2, [
  { side: 'N', at: 9.0, w: DOOR_W, h: DOOR_H },
  { side: 'N', at: 16.6, w: DOOR_W, h: DOOR_H },
  { side: 'S', at: 3.0, w: DOOR_W, h: DOOR_H },
  { side: 'S', at: 10.4, w: DOOR_W, h: DOOR_H },
  { side: 'S', at: 15.2, w: 1.6, h: 2.3 },
], LOWROOM);
K2.room('battery room', 0.2, 5.8, -16.4, -11.6, [{ side: 'N', at: 3.0, w: DOOR_W, h: DOOR_H }], LOWROOM);
K2.room('generator room', 6.2, 12.4, -16.4, -11.6, [{ side: 'N', at: 10.4, w: DOOR_W, h: DOOR_H }], LOWROOM);
K2.room('workshop', 12.8, 17.8, -16.4, -11.6, [{ side: 'N', at: 15.2, w: 1.6, h: 2.3 }], LOWROOM);
door('door_gallery_w', 9.0, -9.1, -1, { m: 'metal' });
door('door_gallery_e', 16.6, -9.1, -1, { m: 'metal' });
door('door_battery', 3.0, -11.5, -1, { m: 'metal' });
door('door_generator', 10.4, -11.5, -1, { m: 'metal' });
doorFrame(15.2, -11.5, 'x', 1.6, 2.3);

/** A red emergency lamp on a wall; `face` is the way it looks: '+z' | '-z' | '+x' | '-x'. */
function redLamp(x, z, face, intensity = 0.45) {
  const fx = face === '+x' ? 1 : face === '-x' ? -1 : 0;
  const fz = face === '+z' ? 1 : face === '-z' ? -1 : 0;
  box('emergency lamp body', [x, 2.5, z], fx ? [0.07, 0.1, 0.22] : [0.22, 0.1, 0.07], 'black');
  box('emergency lamp lens', [x + fx * 0.045, 2.5, z + fz * 0.045], fx ? [0.012, 0.05, 0.16] : [0.16, 0.05, 0.012], 'none', { emissive: '#ff2a12', emissiveIntensity: 3 });
  lights.push({ type: 'point', n: 'emergency lamp', p: [x + fx * 0.25, 2.42, z + fz * 0.25], color: '#ff2a12', intensity, radius: 0.04 });
}

// the gallery: cable trays from the hall, a run of conduit, drums waiting to go nowhere
cyl('cable tray', [9.0, 2.7, -9.45], 0.09, 17.4, 'black', { axis: 'x' });
cyl('cable tray', [9.0, 2.55, -9.5], 0.06, 17.4, 'black', { axis: 'x' });
cyl('gallery conduit', [9.0, 2.75, -11.2], 0.04, 17.4, 'rust', { axis: 'x' });
for (const x of [5.6, 6.2]) cyl('oil drum', [x, 0.45, -11.0], 0.29, 0.9, 'rust', { collide: true });
cyl('oil drum (fallen)', [12.8, 0.29, -9.75], 0.29, 0.9, 'rust', { axis: 'x', collide: true });
place('cardboard_box_01', [0.6, 0, -9.55], 30, { proxy: 'collide' });
place('korean_fire_extinguisher_01', [17.5, 0, -10.3], -90);
redLamp(4.5, -9.26, '-z');
redLamp(14.0, -11.34, '+z');
for (const x of [3.0, 9.0, 15.0]) K2.mount('mounted_fluorescent_lights', [x, 3 - 0.002, -10.3], 90);

// the battery room: racks of lead cells for when the mains went, an eyewash, a warning stencil
for (const z of [-13.2, -14.8]) {
  box('battery rack', [2.6, 0.5, z], [3.6, 0.04, 0.6], 'metal', { collide: true });
  box('battery rack shelf', [2.6, 1.1, z], [3.6, 0.04, 0.6], 'metal');
  for (const x of [0.9, 4.3]) box('rack upright', [x, 0.7, z], [0.05, 1.4, 0.6], 'metal');
  for (let k = 0; k < 9; k++) for (const y of [0.52, 1.12]) box('battery cell', [1.0 + k * 0.4, y + 0.17, z], [0.3, 0.34, 0.44], k % 3 === 1 ? 'cream' : 'black');
}
box('rack (collision)', [2.6, 0.7, -14.0], [3.6, 1.4, 2.2], 'none', { faces: [], collide: true });
box('eyewash station', [5.6, 1.1, -15.6], [0.2, 0.5, 0.4], 'green', { faces: ['nx'] });
redLamp(0.26, -15.2, '+x', 0.3);
K2.mount('mounted_fluorescent_lights', [3.0, 3 - 0.002, -14.0], 0);

// the generator room: the diesel set that was meant to keep the mast on air
box('diesel engine', [9.3, 0.7, -14.6], [3.2, 1.4, 1.2], 'metal', { collide: true });
box('engine bed', [9.3, 0.08, -14.6], [3.6, 0.16, 1.5], 'black', { collide: true });
cyl('exhaust', [7.9, 1.9, -14.6], 0.12, 1.2, 'rust');
cyl('exhaust (to the ceiling)', [7.9, 2.6, -14.6], 0.12, 0.8, 'rust');
box('control cabinet', [12.1, 1.0, -13.0], [0.5, 2.0, 0.9], 'metal', { collide: true });
box('control lamp', [11.84, 1.6, -13.0], [0.01, 0.04, 0.04], 'none', { emissive: '#ff5a3a', emissiveIntensity: 2 });
place('portable_generator', [6.8, 0, -12.3], 90, { proxy: 'collide' });
for (const z of [-15.9, -15.3]) cyl('fuel drum', [12.0, 0.45, z], 0.29, 0.9, 'rust', { collide: true });
redLamp(6.26, -13.4, '+x', 0.35);
K2.mount('mounted_fluorescent_lights', [9.3, 3 - 0.002, -13.0], 90);

// the workshop: a bench with a vice, the shelves, the tools they left
box('workbench', [15.3, 0.45, -16.0], [2.8, 0.9, 0.7], 'wood', { collide: true });
box('vice', [14.4, 0.98, -15.9], [0.2, 0.16, 0.16], 'metal');
place('metal_tool_chest', [17.4, 0, -14.6], -90, { proxy: 'solid' });
place('steel_frame_shelves_03', [13.2, 0, -14.3], 90, { proxy: 'collide' });
place('retro_multimeter', [16.2, 0.9, -16.0], 20);
box('radio shelf', [17.65, 1.08, -12.6], [0.3, 0.03, 0.7], 'wood', { collide: true });
place('vintage_radio_transceiver', [17.62, 1.095, -12.6], -90);
redLamp(17.74, -15.6, '-x', 0.3);
K2.mount('mounted_fluorescent_lights', [15.3, 3 - 0.002, -14.0], 0);

// hiding places down here
cabinet('cab_gallery', 7.6, -11.11, '+z');
cabinet('cab_battery', 5.51, -12.4, '-x');
cabinet('cab_workshop', 13.1, -12.4, '+x');

// the low rooms' walls, floors and lights join the rest
prims.push(...K2.prims);
models.push(...K2.models);
lights.push(...K2.lights);

const level = {
  id: 'ch4',
  name: 'Chapter 4: The Transmitter Hall',
  blender: true,
  modelTriangles: 3600,
  poweredLights: false,
  spawn: { x: -2.2, y: 0.05, z: 0, yawDeg: -90 },
  reverb: 'hall',
  surface: 'concrete',
  atlas: { texelsPerMeter: 12, padding: 1, inset: 0.012 },
  materials: {
    wallHi: { tex: 'concrete_wall_006', scale: 2.0, tint: '#a8a49c' },
    wallLo: { tex: 'concrete_wall_006', scale: 2.0, tint: '#7d7a74' },
    ceiling: { tex: 'painted_plaster_wall', scale: 3.0, tint: '#6d706c' },
    floor: { tex: 'hangar_concrete_floor', scale: 2.0, tint: '#ffffff' },
    concrete: { tex: 'hangar_concrete_floor', scale: 2.0, tint: '#ffffff' },
    grate: { tex: 'metal_grate_rusty', scale: 0.5, tint: '#b8aaa0' },
    wood: { tex: 'wood_table_worn', scale: 1.4, tint: '#cdbfb2' },
    metal: { tex: 'green_metal_rust', scale: 1.0, tint: '#b4bcb6' },
    // transmitter cabinet fronts: rack modules, louvres, engraved plates, drawn to rack-unit spacing
    panel: { tex: 'transmitter_panel', scale: 1.2, tint: '#ffffff' },
    rust: { tex: 'rusty_metal_02', scale: 0.9, tint: '#b0a69e' },
    trim: { color: '#2e3532', roughness: 0.55 },
    black: { color: '#0e0e10', roughness: 0.62 },
    brass: { color: '#8a6f3a', roughness: 0.4 },
    cardboard: { color: '#7a6248', roughness: 0.92 },
    paper: { color: '#b4ad9a', roughness: 0.95 },
    cream: { color: '#a69d84', roughness: 0.7 },
    green: { color: '#22392b', roughness: 0.8 },
  },
  lights,
  dynLights: [
    { type: 'point', p: [22.2, 4.0, 0], color: '#ffb066', intensity: 5, distance: 9 },
    { type: 'point', p: [0.8, 2.4, -8.5], color: '#ff2a12', intensity: 4, distance: 7 },
  ],
  bake: { emax: 16, directSamples: 4, skySamples: 16, gatherSamples: 40, bounces: 2, bounceBoost: 1.5, ambient: { color: '#7f96bd', irradiance: 0.17, aoDistance: 1.6 } },
  fx: { fog: { color: '#05070b', density: 0.045 }, exposure: 1.45, probe: [12, 1.6, -2.3], dynamicAmbient: [0.03, 0.04, 0.06], skyCards: [], dust: null },
  prims,
  models,
  zones: [
    { id: 'hall', min: [0.2, -9], max: [24, 9], via: null },
    { id: 'vestibule', min: [-3, -1], max: [0.2, 1], via: null },
    // the south gallery and its rooms
    { id: 'gallery', min: [0.2, -11.5], max: [17.8, -9.0], via: null, noHub: true, links: [{ to: 'hall', door: 'door_gallery_w' }, { to: 'hall', door: 'door_gallery_e' }] },
    { id: 'battery', min: [0.2, -16.4], max: [5.8, -11.5], via: null, noHub: true, links: [{ to: 'gallery', door: 'door_battery' }] },
    { id: 'generator', min: [6.2, -16.4], max: [12.4, -11.5], via: null, noHub: true, links: [{ to: 'gallery', door: 'door_generator' }] },
    { id: 'workshop', min: [12.8, -16.4], max: [17.8, -11.5], via: null, noHub: true, links: [{ to: 'gallery', door: null }] },
  ],
  entities: {
    doors,
    hidingSpots: cabinets,
    pickups: [
      { id: 'tape_T14', item: 'tape:T14', p: [2.9, rDesk.top + 0.012, 8.1], shape: 'tape' },
      { id: 'tape_T15', item: 'tape:T15', p: [11.55, rDesk.top + 0.012, 8.3], shape: 'tape' },
    ],
    readables: [
      { id: 'N18', kind: 'note', at: [2.0, rDesk.top + 0.004, 8.15], size: [0.21, 0.26], yawDeg: 185 },
      { id: 'N19', kind: 'note', at: [4.5, low.top + 0.004, -8.35], size: [0.21, 0.3], yawDeg: 8 },
      { id: 'N20', kind: 'note', at: [23.15, mDesk.top + 0.004, -0.25], size: [0.14, 0.14], yawDeg: 95 },
    ],
    radios: [
      { id: 'radio_workshop', at: [17.55, 1.3, -12.6] },
      { id: 'radio_w', at: [0.38, 1.3, -5.5] },
      { id: 'radio_e', at: [23.62, 1.3, 6.5] },
    ],
    consoles,
    mainConsole: { deck: [23.1, mDesk.top + 0.12, 0.55], reel: [23.2, 1.45, -1.7], yawDeg: -90 },
    points: {
      titleCamera: [3.0, 0, -2.3],
      mast: [22.5, 1.6, 8.2],
      cageDoor: [19.4, 1.6, 0],
      renn: [2.4, 1.4, 7.6],
      deck: [23.1, 1.0, 0.55],
      reel: [23.2, 1.45, -1.7],
      low: [5, 1.0, -8.3],
      mid: [12, 1.0, 8.3],
      high: [19, 1.0, -8.3],
    },
    triggers: [
      { id: 'hall', min: [0.3, -1.2], max: [2.2, 1.2] },
      { id: 'cage', min: [20.7, -2.5], max: [23.8, 2.5] },
    ],
    checkpoints: [
      { id: 'cp4_start', min: [-3, 0, -1], max: [0.2, 3, 1], spawn: { x: -2.2, y: 0.05, z: 0, yawDeg: -90 } },
      { id: 'cp4_cage', min: [20.7, 0, -2.5], max: [23.8, 3, 2.5], spawn: { x: 21.2, y: 0.05, z: 0, yawDeg: -90 } },
      { id: 'cp4_gallery', min: [8.0, 0, -11.4], max: [12.0, 3, -9.2], spawn: { x: 10.0, y: 0.05, z: -10.3, yawDeg: 90 } },
    ],
    listener: {
      spawn: [22.5, 8.2],
      entrances: [[22.5, 8.2], [1.3, -8.3], [1.4, -10.6]],
      patrol: [
        [10, -2.3], [4, -6.8], [12, 6.8], [19, -6.8], [18.6, 0], [2.6, 0], [16, 2.3], [5, 6.8], [17, -2.3], [10, 2.3], [20.5, 6.5],
        // down through the gallery and back up
        [9.0, -10.3], [3.0, -10.3], [3.0, -12.1], [10.4, -12.6], [15.2, -14.0], [16.6, -10.3],
      ],
      nav: { minX: -3.4, maxX: 24.4, minZ: -16.8, maxZ: 9.4 },
    },
    apparitions: [
      { p: [16.0, 0, 6.8], yawDeg: 180 },
      { p: [3.2, 3.43, -8.4], yawDeg: 0 },
      { p: [19.6, 0, 3.4], yawDeg: -90 },
    ],
    soundSpots: {
      far: [[12, 1.4, 16], [12, 1.4, -16], [30, 1.4, 0], [-8, 1.4, 0]],
      above: [[8, 6.8, 0], [16, 6.8, 0]],
      knock: [[22.5, 1.3, 9.0], [1.3, 1.3, -9.0], [-3.0, 1.3, 0]],
      radio: [0.38, 1.2, -5.5],
    },
    dressing: [
      { tex: 'sign_hall', at: [0.206, 3.0, 2.2], yawDeg: 90, size: [0.9, 0.225] },
      { tex: 'sign_main', at: [CX0 - 0.03, 3.25, 0], yawDeg: -90, size: [0.8, 0.2] },
      { tex: 'sign_mast', at: [21.6, 1.6, 8.994], yawDeg: 180, size: [0.5, 0.125] },
      { tex: 'wall_ask', at: [2.4, 1.75, 8.994], yawDeg: 180, size: [1.2, 0.56], decal: true },
      { tex: 'wall_onetrue', at: [23.994, 1.8, 1.5], yawDeg: -90, size: [0.9, 0.42], decal: true },
      ...dressingSigns,
    ],
  },
};

writeFileSync(new URL('../../src/data/levels/ch4.json', import.meta.url), JSON.stringify(level, null, 1));
console.log(`ch4.json: ${prims.length} primitives, ${models.length} models, ${doors.length} doors, ${lights.length} baked lights`);
