// Generates src/data/levels/ch3.json: Chapter 3, "Staff Quarters" (and the flooded sublevel under them).
// Run: node tools/levels/gen-ch3.mjs   then bake: blender -b -P tools/blender/bake_room.py -- ch3
//
// Plan (metres, +x east, +z north):
//
//                 +--------+
//                 | TOBY'S |  (locked: key B-9 from his locker)
//   z=15          +---D----+
//                   |    |
//      +-------+    |CORR|    +--------+
//      | BUNKS D    |IDOR|    D LOCKERS|  (Toby's locker: code 2608)
//   z=4+-------+    |    |    +--------+
//            +------A----------+
//   LIFT ->  A      MESS       D SUBLEVEL CORRIDOR (flooded) ======== BULKHEAD | CABLE TUNNEL -> TRANSMITTER HALL
//            +--D--------------+            |PUMP ROOM|  (valves 3,1,4,2)
//              KITCHEN (service hatch: where it comes in)
//
import { writeFileSync } from 'node:fs';
import { kit } from './kit.mjs';

const K = kit({ ceiling: 2.8 });
const { box, cyl, place, mount, room, door, doorZ, doorFrame, prims, models, lights, doors, DOOR_W, DOOR_H, H } = K;

let seed = 31337;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ---------------------------------------------------------------- rooms
room('lift lobby', -2.4, 1, -1.2, 1.2, [{ side: 'E', at: 0, w: 1.6, h: 2.3 }]);
room('mess', 1.2, 9.2, -3.4, 3.4, [
  { side: 'W', at: 0, w: 1.6, h: 2.3 },
  { side: 'N', at: 5.8, w: 1.6, h: 2.3 },
  { side: 'S', at: 3, w: DOOR_W, h: DOOR_H },
  { side: 'E', at: 0, w: DOOR_W, h: DOOR_H },
]);
room('kitchen', 1.2, 6, -7, -3.6, [{ side: 'N', at: 3, w: DOOR_W, h: DOOR_H }]);
room('bunk corridor', 5, 6.6, 3.6, 14.8, [
  { side: 'S', at: 5.8, w: 1.6, h: 2.3 },
  { side: 'W', at: 6.5, w: DOOR_W, h: DOOR_H },
  { side: 'E', at: 6.5, w: DOOR_W, h: DOOR_H },
  { side: 'E', at: 12.0, w: DOOR_W, h: DOOR_H },
  { side: 'N', at: 5.8, w: DOOR_W, h: DOOR_H },
]);
room('bunk room', 0, 4.8, 4, 10, [{ side: 'E', at: 6.5, w: DOOR_W, h: DOOR_H }]);
room('locker room', 6.8, 11.4, 4, 10, [{ side: 'W', at: 6.5, w: DOOR_W, h: DOOR_H }, { side: 'E', at: 9.3, w: DOOR_W, h: DOOR_H }]);
room("toby's room", 4, 7.6, 15, 18.4, [{ side: 'S', at: 5.8, w: DOOR_W, h: DOOR_H }]);
room('sublevel corridor', 9.4, 20, -1, 1, [
  { side: 'W', at: 0, w: DOOR_W, h: DOOR_H },
  { side: 'N', at: 16.5, w: DOOR_W, h: DOOR_H },
  { side: 'E', at: 0, w: DOOR_W, h: DOOR_H },
], { floor: 'concrete', wallLo: 'concWall', wallHi: 'concWall' });
room('pump room', 14, 19, 1.2, 5.4, [{ side: 'S', at: 16.5, w: DOOR_W, h: DOOR_H }, { side: 'W', at: 3.6, w: DOOR_W, h: DOOR_H }], { floor: 'concrete', wallLo: 'concWall', wallHi: 'concWall' });
const TUN = { floor: 'concrete', wallLo: 'concWall', wallHi: 'concWall' };
room('cable tunnel 1', 20.2, 28.4, -0.9, 0.9, [{ side: 'W', at: 0, w: DOOR_W, h: DOOR_H }, { side: 'E', at: 0, w: DOOR_W, h: DOOR_H }], TUN);
room('cable tunnel 2', 28.6, 36.4, -0.9, 0.9, [{ side: 'W', at: 0, w: DOOR_W, h: DOOR_H }, { side: 'E', at: 0, w: DOOR_W, h: DOOR_H }], TUN);
room('cable tunnel 3', 36.6, 44, -0.9, 0.9, [{ side: 'W', at: 0, w: DOOR_W, h: DOOR_H }, { side: 'E', at: 0, w: DOOR_W, h: DOOR_H }], TUN);

doorFrame(1.1, 0, 'z', 1.6, 2.3);
doorFrame(5.8, 3.5, 'x', 1.6, 2.3);
door('door_kitchen', 3, -3.5, -1);
doorZ('door_bunks', 4.9, 6.5, -1);
doorZ('door_lockers', 6.7, 6.5, 1);
door('door_toby', 5.8, 14.9, 1, { locked: true, key: 'key:toby', lockedText: 'hud.tobyDoor' });
doorZ('door_sub', 9.3, 0, 1);
door('door_pump', 16.5, 1.1, 1);
doorZ('door_bulkhead', 20.1, 0, 1, { locked: true, flag: 'drained', lockedText: 'hud.bulkheadWater', m: 'metal' });
doorZ('door_t1', 28.5, 0, 1, { m: 'metal' });
doorZ('door_t2', 36.5, 0, 1, { m: 'metal' });
doorZ('door_hall', 44.05, 0, 1, { exit: true, m: 'metal' });

// the lift you came down in: shut behind you
box('lift doors', [-2.38, 1.1, 0], [0.04, 2.2, 1.3], 'metal', { faces: ['px'] });
box('lift door seam', [-2.355, 1.1, 0], [0.006, 2.16, 0.012], 'black', { faces: ['px'] });
box('lift call panel', [-2.37, 1.25, 0.9], [0.03, 0.26, 0.12], 'metal', { faces: ['px'] });

// ---------------------------------------------------------------- the mess: two long tables, benches, a noticeboard, the wall radio
for (const z of [-1.6, 1.6]) {
  box('mess table top', [5.4, 0.76, z], [4.2, 0.05, 0.9], 'wood', { collide: true });
  for (const x of [3.5, 7.3]) for (const s of [-1, 1]) box('table leg', [x, 0.37, z + s * 0.36], [0.06, 0.74, 0.06], 'metal');
  for (const s of [-1, 1]) {
    box('bench', [5.4, 0.44, z + s * 0.72], [4.0, 0.05, 0.32], 'wood', { collide: true });
    for (const x of [3.6, 7.2]) box('bench leg', [x, 0.21, z + s * 0.72], [0.05, 0.42, 0.26], 'metal');
  }
}
// two places laid at the end of one table, and nobody to eat
for (const x of [7.0, 7.4]) {
  cyl('plate', [x, 0.795, 1.35], 0.11, 0.015, 'cream');
  cyl('mug', [x + 0.16, 0.835, 1.15], 0.04, 0.09, 'cream');
}
box('noticeboard', [3.0, 1.55, 3.37], [1.2, 0.8, 0.03], 'cardboard', { faces: ['nz'] });
box('noticeboard frame', [3.0, 1.97, 3.36], [1.24, 0.04, 0.04], 'wood');
place('wall_clock', [7.8, 2.1, 3.39], 180);
box('television shelf', [3.9, 1.35, -3.24], [0.52, 0.03, 0.34], 'wood', { collide: true });
for (const s of [-1, 1]) box('shelf bracket', [3.9 + s * 0.2, 1.25, -3.3], [0.02, 0.18, 0.18], 'metal');
place('television_02', [3.9, 1.365, -3.22], 0);
box('radio shelf', [7.6, 1.08, -3.25], [0.7, 0.03, 0.3], 'wood', { collide: true });
place('vintage_radio_transceiver', [7.6, 1.095, -3.25], 0);
place('korean_fire_extinguisher_01', [8.9, 0, 2.9], 180);
for (const z of [-2.2, 2.2]) mount('mounted_fluorescent_lights', [5.2, H - 0.002, z], 0);
mount('mounted_fluorescent_lights', [-0.7, H - 0.002, 0], 90);

// ---------------------------------------------------------------- the kitchen: counters, tins, the service hatch it comes in by
box('counter', [2.55, 0.45, -6.65], [2.5, 0.9, 0.6], 'cream', { collide: true });
box('counter top', [2.55, 0.915, -6.65], [2.6, 0.03, 0.64], 'metal');
box('counter (west)', [1.55, 0.45, -5.2], [0.6, 0.9, 2.2], 'cream', { collide: true });
for (let k = 0; k < 9; k++) cyl('tin', [1.6 + rnd() * 2, 0.985, -6.8 + rnd() * 0.3], 0.04, 0.11, 'metal');
place('worn_metal_rack', [5.5, 0, -4.3], -90, { proxy: 'collide' });
place('vintage_electric_kettle', [2.0, 0.93, -6.62], 14);
for (const [x, z, yaw] of [[1.5, -5.7, 10], [1.62, -5.5, -40], [1.45, -5.2, 75]]) place('russian_food_cans_01', [x, 0.93, z], yaw);
place('cardboard_box_01', [1.55, 0.93, -4.45], 85);
place('cardboard_box_01', [5.6, 0, -5.5], -15, { proxy: 'collide' });
for (let k = 0; k < 10; k++) cyl('tin', [5.45 + (rnd() - 0.5) * 0.3, 0.6 + Math.floor(rnd() * 3) * 0.45, -4.3 + (rnd() - 0.5) * 0.7], 0.045, 0.12, 'metal');
box('service hatch', [4.9, 1.03, -6.98], [0.92, DOOR_H, 0.04], 'metal', { faces: ['pz'] });
box('service hatch bar', [4.9, 1.05, -6.94], [0.7, 0.05, 0.05], 'black');
mount('mounted_fluorescent_lights', [3.6, H - 0.002, -5.3], 0);

// ---------------------------------------------------------------- the bunk room: four bunks, Dvorak's tape on one
for (let k = 0; k < 4; k++) {
  const z = 4.7 + k * 1.35;
  box('bunk frame', [1.0, 0.9, z], [1.95, 0.05, 0.85], 'metal', { collide: true });
  box('bunk frame (top)', [1.0, 1.75, z], [1.95, 0.05, 0.85], 'metal');
  box('mattress', [1.0, 0.98, z], [1.85, 0.12, 0.78], 'green');
  box('mattress (top)', [1.0, 1.83, z], [1.85, 0.12, 0.78], 'green');
  for (const x of [0.06, 1.94]) for (const s of [-1, 1]) box('bunk post', [x, 1.0, z + s * 0.4], [0.04, 2.0, 0.04], 'metal');
  box('blanket', [0.7 + rnd() * 0.4, 1.07, z], [0.9, 0.05, 0.8], k % 2 ? 'cream' : 'cardboard', { yaw: (rnd() - 0.5) * 12 });
}
place('painted_wooden_cabinet', [4.3, 0, 9.6], 180, { proxy: 'solid' });
mount('mounted_fluorescent_lights', [2.4, H - 0.002, 7], 90);

// ---------------------------------------------------------------- the locker room: a row of lockers (two you can hide in), Toby's on the north wall
const cabinets = [];
function locker(id, x, z, facing) {
  // a full-height steel locker you can climb into; facing: the way its door looks
  const along = facing === '+x' || facing === '-x';
  const s = facing === '+x' || facing === '+z' ? 1 : -1;
  box(`locker ${id}`, [x, 0.95, z], along ? [0.5, 1.9, 0.6] : [0.6, 1.9, 0.5], 'metal', { collide: true });
  for (const k of [0, 1, 2]) {
    const vy = 1.6 + k * 0.05;
    box('locker vent', along ? [x + s * 0.252, vy, z] : [x, vy, z + s * 0.252], along ? [0.006, 0.012, 0.3] : [0.3, 0.012, 0.006], 'black');
  }
  const yawDeg = facing === '+z' ? 180 : facing === '-z' ? 0 : facing === '+x' ? -90 : 90;
  const out = (d) => (along ? [x + s * d, z] : [x, z + s * d]);
  const [ax, az] = out(0.3);
  const [ex, ez] = out(0.04);
  const [xx, xz] = out(0.8);
  cabinets.push({ id, kind: 'locker', at: [ax, 1.25, az], eye: [ex, 1.52, ez], yawDeg, exit: [xx, 0.05, xz] });
}
for (let k = 0; k < 7; k++) {
  const z = 4.5 + k * 0.62;
  if (k === 2) locker('locker_a', 11.12, z, '-x');
  else if (k === 5) locker('locker_b', 11.12, z, '-x');
  else {
    box('locker', [11.12, 0.95, z], [0.5, 1.9, 0.6], 'metal', { collide: true });
    box('locker seam', [10.868, 0.95, z + 0.3], [0.006, 1.86, 0.008], 'black');
  }
}
// Toby's locker, on its own by the north wall: a keypad on the front (the script swings its door open)
box("toby's locker (back)", [9.0, 0.95, 9.92], [0.5, 1.9, 0.04], 'metal', { collide: true });
for (const s of [-1, 1]) box("toby's locker (side)", [9.0 + s * 0.23, 0.95, 9.7], [0.04, 1.9, 0.48], 'metal', { collide: true });
box("toby's locker (top)", [9.0, 1.88, 9.7], [0.5, 0.04, 0.48], 'metal');
box("toby's locker (floor)", [9.0, 0.06, 9.7], [0.5, 0.12, 0.48], 'metal', { collide: true });
box("toby's locker (shelf)", [9.0, 1.3, 9.72], [0.42, 0.02, 0.42], 'metal');
box('bench', [9.0, 0.42, 7.2], [2.2, 0.05, 0.34], 'wood', { collide: true });
for (const x of [8.1, 9.9]) box('bench leg', [x, 0.2, 7.2], [0.05, 0.4, 0.28], 'metal');
// the showers, through a gap at the south end
for (const x of [7.4, 8.4, 9.4]) box('shower partition', [x, 1.0, 4.45], [0.04, 2.0, 0.9], 'tiles', { collide: true });
for (const x of [7.9, 8.9]) cyl('shower head', [x, 2.2, 4.12], 0.05, 0.05, 'metal', { axis: 'z' });
mount('mounted_fluorescent_lights', [9.1, H - 0.002, 7.2], 90);

// ---------------------------------------------------------------- Toby's room
place('old_bed_frame', [4.55, 0, 17.0], 0, { proxy: 'collide' });
box('bed frame', [4.55, 0.3, 17.0], [0.9, 0.06, 1.95], 'metal', { collide: false }) && prims.pop();
place('old_gas_mask', [7.42, 1.75, 15.6], -90);
const tDesk = place('metal_office_desk', [6.6, 0, 17.9], 180, { proxy: 'solid' });
place('desk_lamp_arm_01', [7.2, tDesk.top - 0.005, 18.05], -30, { shadow: true, emissive: 2 });
place('SchoolChair_01', [6.6, 0, 17.2], 10, { proxy: 'collide' });
place('portable_cassette_player', [6.15, tDesk.top - 0.002, 17.85], 160);
place('stationery_supplies', [7.05, tDesk.top + 0.075, 17.72], 185);
// paper over every wall: what he wrote instead of speaking
for (let k = 0; k < 26; k++) {
  const wall = k % 3;
  const y = 0.9 + rnd() * 1.3;
  if (wall === 0) box('note on wall', [4.4 + rnd() * 2.8, y, 18.385], [0.15 + rnd() * 0.08, 0.2 + rnd() * 0.06, 0.004], 'paper', { yaw: (rnd() - 0.5) * 14, faces: ['nz'] });
  else if (wall === 1) box('note on wall', [7.585, y, 15.4 + rnd() * 2.2], [0.004, 0.2 + rnd() * 0.06, 0.15 + rnd() * 0.08], 'paper', { faces: ['nx'] });
  else box('note on wall', [4.015, y + 0.3, 15.3 + rnd() * 0.5], [0.004, 0.2 + rnd() * 0.06, 0.15 + rnd() * 0.08], 'paper', { faces: ['px'] });
}
lights.push({ type: 'point', n: "Toby's lamp", p: [7.1, tDesk.top + 0.45, 17.95], color: '#ffc27a', intensity: 0.45, radius: 0.04 });

// ---------------------------------------------------------------- the sublevel: pipes, the pump room's valves, the bulkhead
for (const z of [-0.85, 0.85]) cyl('corridor pipe', [14.7, 2.45, z], 0.06, 10.6, 'rust', { axis: 'x' });
cyl('corridor pipe (low)', [16.6, 0.35, -0.88], 0.05, 6.8, 'rust', { axis: 'x' });
for (const x of [11.5, 15.0, 18.5]) mount('mounted_fluorescent_lights', [x, H - 0.002, 0], 90);
// bulkhead: riveted plate either side of the opening
for (const s of [-1, 1]) box('bulkhead plate', [19.985, 1.2, s * 0.68], [0.03, 2.4, 0.36], 'rust', { faces: ['nx'] });
box('bulkhead plate top', [19.985, 2.43, 0], [0.03, 0.34, 1.72], 'rust', { faces: ['nx'] });
// the pump room
for (const x of [15.2, 17.8]) {
  cyl('pump housing', [x, 0.5, 2.3], 0.42, 1.0, 'rust', { collide: true });
  cyl('pump motor', [x, 1.25, 2.3], 0.3, 0.5, 'metal');
}
box('workbench', [18.65, 0.45, 3.4], [0.6, 0.9, 1.0], 'wood', { collide: true });
place('metal_tool_chest', [14.5, 0, 1.62], 0, { proxy: 'solid' });
place('steel_frame_shelves_01', [18.75, 0, 4.7], -90, { proxy: 'solid', scale: 0.1 });
place('portable_generator', [18.0, 0, 0.6], 180, { proxy: 'solid' });
place('utility_box_01', [10.5, 0, 0.76], 180, { proxy: 'solid' });
const XS = [14.8, 15.9, 17.0, 18.1]; // valve wheels, west to east
const PLATES = [2, 3, 1, 4]; // what the (wrong) number plates say
const LABELS = ['OUTFLOW', 'SUMP', 'PRIME', 'INTAKE']; // stencilled at the top of the wall, west to east
const ROUTE = [3, 0, 1, 2]; // wheel i's pipe runs to label ROUTE[i]
const LEVELS = [1.55, 1.75, 1.95, 2.15];
const valves = [];
for (let i = 0; i < 4; i++) {
  const wx = XS[i] - 0.2;
  const lx = XS[ROUTE[i]] + 0.2;
  const zz = 5.36 - i * 0.045; // each pipe a little further off the wall, so they visibly pass in front of each other
  const top = LEVELS[i];
  cyl('valve stem', [XS[i], 1.2, 5.27], 0.03, 0.26, 'metal', { axis: 'z' });
  box('valve body', [XS[i], 1.2, 5.3], [0.14, 0.14, 0.1], 'rust');
  cyl('valve pipe up', [wx, (1.2 + top) / 2, zz], 0.035, top - 1.2, 'rust');
  box('valve pipe elbow', [wx, top, zz], [0.09, 0.09, 0.09], 'rust');
  cyl('valve pipe across', [(wx + lx) / 2, top, zz], 0.035, Math.abs(lx - wx), 'rust', { axis: 'x' });
  box('valve pipe elbow', [lx, top, zz], [0.09, 0.09, 0.09], 'rust');
  cyl('valve pipe to outlet', [lx, (top + H) / 2, zz], 0.035, H - top, 'rust');
  cyl('valve feed', [(wx + XS[i]) / 2, 1.2, zz], 0.035, XS[i] - wx, 'rust', { axis: 'x' });
  box('valve pipe elbow', [wx, 1.2, zz], [0.09, 0.09, 0.09], 'rust');
  valves.push({ id: `valve_${i}`, at: [XS[i], 1.2, 5.13], plate: PLATES[i], pipe: LABELS[ROUTE[i]], yawDeg: 0 });
}
lights.push({ type: 'point', n: 'pump room bulb', p: [16.5, 2.45, 3.4], color: '#ffb066', intensity: 0.5, radius: 0.04 });
box('pump room bulb', [16.5, 2.55, 3.4], [0.08, 0.1, 0.08], 'none', { emissive: '#ffb066', emissiveIntensity: 3 });

// ---------------------------------------------------------------- the cable tunnel: trays along both walls, dim lamps
for (const [x0, x1] of [[20.2, 28.4], [28.6, 36.4], [36.6, 44]]) {
  for (const z of [-0.78, 0.78]) {
    box('cable tray', [(x0 + x1) / 2, 2.1, z], [x1 - x0, 0.04, 0.22], 'metal');
    cyl('cable bundle', [(x0 + x1) / 2, 2.16, z], 0.06, x1 - x0, 'black', { axis: 'x' });
  }
}
for (const x of [24.3, 32.5, 40.3]) {
  box('tunnel lamp', [x, 2.6, 0.84], [0.16, 0.12, 0.1], 'none', { emissive: '#ffcf8a', emissiveIntensity: 1.6 });
  lights.push({ type: 'point', n: 'tunnel lamp', p: [x, 2.5, 0.65], color: '#ffcf8a', intensity: 0.2, radius: 0.04 });
}

// ---------------------------------------------------------------- red emergency lamps (on the battery circuit)
for (const [x, z, nz] of [[0.2, 1.16, -1], [8.6, -3.36, 1], [5.8, 14.76, -1], [12.0, 0.96, -1], [19.4, -0.96, 1]]) {
  box('emergency lamp body', [x, 2.45, z], [0.22, 0.1, 0.07], 'black');
  box('emergency lamp lens', [x, 2.45, z + nz * 0.045], [0.16, 0.05, 0.012], 'none', { emissive: '#ff2a12', emissiveIntensity: 3 });
  lights.push({ type: 'point', n: 'emergency lamp', p: [x, 2.38, z + nz * 0.25], color: '#ff2a12', intensity: 0.4, radius: 0.04 });
}
cabinet('cab_mess', 1.5, -2.7, '+x');
cabinet('cab_sub', 12.6, -0.71, '+z');
cabinet('cab_tunnel', 32.5, -0.61, '+z', 0.58);
function cabinet(id, x, z, facing, depth = 0.58) {
  const along = facing === '+x' || facing === '-x';
  const s = facing === '+x' || facing === '+z' ? 1 : -1;
  box(`cabinet ${id}`, [x, 0.95, z], along ? [depth, 1.9, 0.9] : [0.9, 1.9, depth], 'metal', { collide: true });
  const yawDeg = facing === '+z' ? 180 : facing === '-z' ? 0 : facing === '+x' ? -90 : 90;
  const out = (d) => (along ? [x + s * d, z] : [x, z + s * d]);
  const [ax, az] = out(depth / 2 + 0.05);
  const [ex, ez] = out(0.06);
  const [xx, xz] = out(depth / 2 + 0.55);
  cabinets.push({ id, kind: 'locker', at: [ax, 1.25, az], eye: [ex, 1.52, ez], yawDeg, exit: [xx, 0.05, xz] });
}

// ---------------------------------------------------------------- the east wing: the dry way round
// A service corridor behind the locker room runs from the pump room up to the infirmary. The duty
// office joins it to the bunk corridor, so there are two loops: bunks - duty office - service corridor
// - lockers, and service corridor - pump room - sublevel - mess.
room('service corridor', 11.6, 13.8, 1.2, 16.6, [
  { side: 'W', at: 9.3, w: DOOR_W, h: DOOR_H },
  { side: 'W', at: 12.0, w: DOOR_W, h: DOOR_H },
  { side: 'E', at: 3.6, w: DOOR_W, h: DOOR_H },
  { side: 'E', at: 8.0, w: DOOR_W, h: DOOR_H },
  { side: 'E', at: 13.6, w: DOOR_W, h: DOOR_H },
]);
room('duty office', 6.8, 11.4, 10.2, 14.6, [
  { side: 'W', at: 12.0, w: DOOR_W, h: DOOR_H },
  { side: 'E', at: 12.0, w: DOOR_W, h: DOOR_H },
]);
room('showers', 14, 19, 5.6, 10.2, [{ side: 'W', at: 8.0, w: DOOR_W, h: DOOR_H }], { floor: 'tiles', wallLo: 'tiles', wallHi: 'tiles' });
room('infirmary', 14, 19, 10.4, 16.6, [{ side: 'W', at: 13.6, w: DOOR_W, h: DOOR_H }]);
doorZ('door_lockers_e', 11.5, 9.3, 1);
doorZ('door_pump_w', 13.9, 3.6, 1, { m: 'metal' });
doorZ('door_duty_w', 6.7, 12.0, 1, { m: 'wood' });
doorZ('door_duty_e', 11.5, 12.0, 1, { m: 'wood' });
doorZ('door_showers', 13.9, 8.0, 1, { m: 'wood' });
doorZ('door_infirmary', 13.9, 13.6, 1, { m: 'wood' });
// the flood stops at the pump room's sill
box('pump room sill', [13.95, 0.05, 3.6], [0.3, 0.1, DOOR_W], 'concrete', { collide: true });

/** A red emergency lamp on a wall; `face` is the way it looks: '+z' | '-z' | '+x' | '-x'. */
function redLamp(x, z, face, intensity = 0.4) {
  const fx = face === '+x' ? 1 : face === '-x' ? -1 : 0;
  const fz = face === '+z' ? 1 : face === '-z' ? -1 : 0;
  box('emergency lamp body', [x, 2.45, z], fx ? [0.07, 0.1, 0.22] : [0.22, 0.1, 0.07], 'black');
  box('emergency lamp lens', [x + fx * 0.045, 2.45, z + fz * 0.045], fx ? [0.012, 0.05, 0.16] : [0.16, 0.05, 0.012], 'none', { emissive: '#ff2a12', emissiveIntensity: 3 });
  lights.push({ type: 'point', n: 'emergency lamp', p: [x + fx * 0.25, 2.38, z + fz * 0.25], color: '#ff2a12', intensity, radius: 0.04 });
}

// the service corridor: laundry carts, pipes, the staff rota still on the board
cyl('service pipe', [13.62, 2.55, 8.9], 0.06, 15.2, 'rust', { axis: 'z' });
cyl('service pipe', [13.5, 2.62, 8.9], 0.04, 15.2, 'metal', { axis: 'z' });
for (const [z, yaw] of [[5.6, 4], [10.45, -8]]) {
  box('laundry cart', [12.05, 0.45, z], [0.6, 0.7, 1.0], 'green', { collide: true, yaw });
  box('laundry', [12.05, 0.84, z], [0.5, 0.12, 0.9], 'cream', { yaw });
}
box('rota board', [11.64, 1.6, 6.8], [0.03, 0.8, 1.2], 'wood', { faces: ['px'] });
place('cardboard_box_01', [13.45, 0, 15.9], 15, { proxy: 'collide' });
place('cardboard_box_01', [13.43, 0.335, 15.88], -10);
place('korean_fire_extinguisher_01', [13.6, 0, 10.4], -90);
redLamp(11.66, 4.4, '+x');
redLamp(13.74, 15.2, '-x');
for (const z of [3.5, 8.5, 13.5]) mount('mounted_fluorescent_lights', [12.7, H - 0.002, z], 0);

// the duty office: the radio desk the night man listened at
const dDesk = place('metal_office_desk', [9.1, 0, 14.1], 180, { proxy: 'solid' });
place('SchoolChair_01', [9.1, 0, 13.3], 10, { proxy: 'collide' });
place('vintage_radio_transceiver', [8.6, dDesk.top - 0.005, 14.2], 180);
place('clipboard', [9.6, dDesk.top - 0.003, 13.95], 160);
place('drawer_cabinet', [11.1, 0, 10.75], -90, { proxy: 'solid' });
box('duty cot', [7.6, 0.25, 10.95], [1.9, 0.12, 0.75], 'green', { collide: true });
for (const [dx, dz] of [[-0.9, -0.33], [0.9, -0.33], [-0.9, 0.33], [0.9, 0.33]]) box('cot leg', [7.6 + dx, 0.1, 10.95 + dz], [0.04, 0.2, 0.04], 'metal');
mount('wall_clock', [9.1, 2.1, 14.548], 180);
redLamp(6.86, 13.8, '+x', 0.3);
mount('mounted_fluorescent_lights', [9.1, H - 0.002, 12.4], 90);

// the showers: a tiled row of heads, the drain gurgling
for (const x of [15.0, 16.2, 17.4, 18.6]) {
  cyl('shower head', [x, 2.1, 10.05], 0.06, 0.04, 'metal', { axis: 'z' });
  cyl('shower pipe', [x, 2.4, 10.14], 0.015, 0.6, 'metal');
  cyl('shower valve', [x, 1.2, 10.15], 0.04, 0.05, 'metal', { axis: 'z' });
}
for (const x of [15.6, 16.8, 18.0]) box('shower partition', [x, 1.0, 9.55], [0.04, 2.0, 1.3], 'tiles', { collide: true });
cyl('shower drain', [16.8, 0.005, 8.6], 0.08, 0.01, 'black');
box('shower bench', [16.5, 0.22, 6.0], [2.4, 0.06, 0.4], 'wood', { collide: true });
for (const x of [15.5, 17.5]) box('bench leg', [x, 0.1, 6.0], [0.05, 0.2, 0.35], 'metal');
redLamp(18.94, 7.0, '-x', 0.3);

// the infirmary: three beds, a curtain rail, the drug cabinet left open
for (const z of [11.6, 13.4, 15.2]) place('old_bed_frame', [17.9, 0, z], 90, { proxy: 'collide' });
cyl('curtain rail', [16.7, 2.3, 13.4], 0.012, 5.8, 'metal', { axis: 'z' });
for (const z of [12.5, 14.3]) box('curtain', [16.7, 1.35, z], [0.02, 1.9, 0.9], 'cream');
place('painted_wooden_cabinet', [14.35, 0, 15.9], 90, { proxy: 'solid' });
box('med trolley', [16.0, 0.45, 11.0], [0.5, 0.9, 0.7], 'metal', { collide: true });
place('stationery_supplies', [16.0, 0.975, 11.0], 30);
redLamp(18.94, 16.0, '-x', 0.3);
mount('mounted_fluorescent_lights', [16.5, H - 0.002, 12.0], 0);
mount('mounted_fluorescent_lights', [16.5, H - 0.002, 15.0], 0);

cabinet('cab_service', 13.5, 6.8, '-x', 0.5);
cabinet('cab_showers', 14.31, 6.4, '+x');
cabinet('cab_infirmary', 14.31, 11.2, '+x');

// ---------------------------------------------------------------- the level
const WATER = [
  { min: [9.4, -1], max: [20, 1] },
  { min: [14, 1.2], max: [19, 5.4] },
  { min: [20.2, -0.9], max: [44, 0.9] },
];
const level = {
  id: 'ch3',
  name: 'Chapter 3: Staff Quarters',
  blender: true,
  modelTriangles: 3600,
  poweredLights: false,
  spawn: { x: -1.5, y: 0.05, z: 0, yawDeg: -90 },
  reverb: 'corridor',
  surface: 'lino',
  atlas: { texelsPerMeter: 14, padding: 1, inset: 0.012 },
  materials: {
    wallHi: { tex: 'painted_plaster_wall', scale: 2.2, tint: '#c2bfae' },
    wallLo: { tex: 'painted_plaster_wall', scale: 2.2, tint: '#6b5f4c' },
    ceiling: { tex: 'painted_plaster_wall', scale: 3.0, tint: '#c4c2b6' },
    floor: { tex: 'old_linoleum_flooring_01', scale: 2.0, tint: '#86806f' },
    concrete: { tex: 'concrete_floor_worn_001', scale: 3.0, tint: '#d6d6d2' },
    // the sublevel is bare concrete; the showers are tiled
    concWall: { tex: 'concrete_wall_006', scale: 2.0, tint: '#bdb8b0' },
    tiles: { tex: 'dirty_tiles', scale: 2.26, tint: '#ffffff' },
    wood: { tex: 'wood_table_worn', scale: 1.4, tint: '#cdbfb2' },
    metal: { tex: 'green_metal_rust', scale: 1.0, tint: '#c9d1cb' },
    rust: { tex: 'rusty_metal_02', scale: 0.9, tint: '#b0a69e' },
    trim: { color: '#3d3a33', roughness: 0.55 },
    black: { color: '#0e0e10', roughness: 0.62 },
    brass: { color: '#8a6f3a', roughness: 0.4 },
    cardboard: { color: '#7a6248', roughness: 0.92 },
    paper: { color: '#b4ad9a', roughness: 0.95 },
    cream: { color: '#a69d84', roughness: 0.7 },
    green: { color: '#22392b', roughness: 0.8 },
  },
  lights,
  dynLights: [
    { type: 'point', p: [8.6, 2.3, -3.0], color: '#ff2a12', intensity: 4, distance: 6.5 },
    { type: 'point', p: [19.4, 2.3, -0.6], color: '#ff2a12', intensity: 4, distance: 6.5 },
  ],
  bake: { emax: 16, directSamples: 4, skySamples: 16, gatherSamples: 40, bounces: 2, bounceBoost: 1.5, ambient: { color: '#7f96bd', irradiance: 0.12, aoDistance: 1.2 } },
  fx: { fog: { color: '#05060a', density: 0.065 }, exposure: 1.25, probe: [5.2, 1.5, 0], dynamicAmbient: [0.035, 0.04, 0.06], skyCards: [], dust: null },
  prims,
  models,
  zones: [
    { id: 'mess', min: [1.2, -3.4], max: [9.2, 3.4], via: null },
    { id: 'lobby', min: [-2.4, -1.2], max: [1.2, 1.2], via: null },
    { id: 'kitchen', min: [1.2, -7], max: [6, -3.4], via: 'door_kitchen' },
    { id: 'corridor', min: [5, 3.4], max: [6.6, 14.8], via: null },
    { id: 'bunks', min: [0, 4], max: [4.9, 10], via: 'door_bunks' },
    { id: 'lockers', min: [6.7, 4], max: [11.4, 10], via: 'door_lockers' },
    { id: 'toby', min: [4, 14.9], max: [7.6, 18.4], via: 'door_toby' },
    { id: 'sub', min: [9.3, -1], max: [20, 1], via: 'door_sub' },
    { id: 'pump', min: [14, 1.1], max: [19, 5.4], via: 'door_pump' },
    { id: 'tunnel1', min: [20.1, -0.9], max: [28.4, 0.9], via: 'door_bulkhead' },
    { id: 'tunnel2', min: [28.5, -0.9], max: [36.4, 0.9], via: 'door_t1' },
    { id: 'tunnel3', min: [36.5, -0.9], max: [44.1, 0.9], via: 'door_t2' },
    // the east wing
    { id: 'service', min: [11.5, 1.1], max: [13.9, 16.6], via: null, noHub: true, links: [
      { to: 'lockers', door: 'door_lockers_e' }, { to: 'pump', door: 'door_pump_w' }, { to: 'duty', door: 'door_duty_e' },
      { to: 'showers', door: 'door_showers' }, { to: 'infirmary', door: 'door_infirmary' },
    ] },
    { id: 'duty', min: [6.7, 10.1], max: [11.5, 14.6], via: null, noHub: true, links: [{ to: 'corridor', door: 'door_duty_w' }] },
    { id: 'showers', min: [14, 5.5], max: [19, 10.3], via: null, noHub: true, links: [{ to: 'service', door: 'door_showers' }] },
    { id: 'infirmary', min: [14, 10.3], max: [19, 16.6], via: null, noHub: true, links: [{ to: 'service', door: 'door_infirmary' }] },
  ],
  entities: {
    doors,
    hidingSpots: cabinets,
    pickups: [
      { id: 'tape_T10', item: 'tape:T10', p: [3.3, 0.93 + 0.012, -6.55], shape: 'tape' },
      { id: 'tape_T11', item: 'tape:T11', p: [1.75, 1.04 + 0.012, 6.05], shape: 'tape' },
      { id: 'tape_T12', item: 'tape:T12', p: [18.65, 0.9 + 0.012, 3.5], shape: 'tape' },
      { id: 'tape_T13', item: 'tape:T13', p: [6.45, tDesk.top + 0.012, 17.75], shape: 'tape' },
    ],
    readables: [
      { id: 'N13', kind: 'note', at: [3.25, 1.6, 3.35], size: [0.22, 0.15], yawDeg: 90, wall: true },
      { id: 'N16', kind: 'note', at: [14.01, 1.5, 3.3], size: [0.68, 0.6], yawDeg: 0, wall: true },
      { id: 'N17', kind: 'note', at: [5.6, 0.004, 15.35], size: [0.15, 0.2], yawDeg: 20 },
    ],
    radios: [{ id: 'radio_mess', at: [7.6, 1.3, -3.2] }, { id: 'radio_duty', at: [8.6, 1.0, 14.2] }],
    valves,
    water: { zones: WATER, level: 0.42 },
    // Toby's locker: keypad on the front, door hinged on its left
    tobyLocker: { at: [9.0, 0.95, 9.46], hinge: [8.77, 0.12, 9.46], width: 0.46, height: 1.74, code: '2608', keypad: [9.265, 1.3, 9.66] },
    points: {
      titleCamera: [3.0, 0, 0.4],
      tobyDoor: [5.8, 1.5, 15.2],
      corridorSouth: [5.8, 1.6, 4.2],
      hatch: [4.9, 1.6, -6.6],
      water: [19.4, 1.0, 0],
      tunnelWest: [20.8, 1.6, 0],
      radio: [7.6, 1.1, -3.2],
    },
    triggers: [
      { id: 'tobyDoor', min: [5, 12.8], max: [6.6, 14.8] },
      { id: 'tunnel', min: [20.4, -0.9], max: [22.5, 0.9] },
      { id: 'sublevel', min: [9.5, -1], max: [11.5, 1] },
    ],
    checkpoints: [
      { id: 'cp3_start', min: [-2.4, 0, -1.2], max: [1, 3, 1.2], spawn: { x: -1.5, y: 0.05, z: 0, yawDeg: -90 } },
      { id: 'cp3_lockers', min: [6.8, 0, 4], max: [11.4, 3, 10], spawn: { x: 8.0, y: 0.05, z: 6.5, yawDeg: -90 } },
      { id: 'cp3_toby', min: [4, 0, 15], max: [7.6, 3, 18.4], spawn: { x: 5.8, y: 0.05, z: 15.6, yawDeg: 180 } },
      { id: 'cp3_pump', min: [14, 0, 1.2], max: [19, 3, 5.4], spawn: { x: 16.5, y: 0.05, z: 1.8, yawDeg: 180 } },
      { id: 'cp3_service', min: [11.6, 0, 7.0], max: [13.8, 3, 10.0], spawn: { x: 12.7, y: 0.05, z: 8.5, yawDeg: 0 } },
      { id: 'cp3_tunnel', min: [20.4, 0, -0.9], max: [22.5, 3, 0.9], spawn: { x: 21.0, y: 0.05, z: 0, yawDeg: -90 } },
    ],
    listener: {
      spawn: [4.9, -6.4],
      entrances: [[4.9, -6.4], [19.3, 0], [12.7, 16.1]],
      patrol: [
        [5.4, 0], [2.5, -2.7], [3.6, -5.2], [5.8, 6.5], [2.6, 7.4], [8.6, 6.0], [5.8, 13.0], [12.5, 0.3], [16.5, 3.4], [18.6, 0], [7.6, 0],
        // round the east wing
        [9.0, 12.4], [12.7, 12.0], [16.5, 13.6], [12.7, 15.6], [16.5, 8.0], [12.7, 8.0], [12.7, 3.6], [9.6, 8.6],
      ],
      nav: { minX: -2.8, maxX: 44.5, minZ: -7.4, maxZ: 18.8 },
    },
    apparitions: [
      { p: [5.8, 0, 13.6], yawDeg: 0 },
      { p: [18.8, 0, 0], yawDeg: -90 },
      { p: [3.2, 0, -5.4], yawDeg: 180 },
    ],
    soundSpots: {
      far: [[5, 1.4, 22], [30, 1.4, 0], [-6, 1.4, 0], [5, 1.4, -12]],
      above: [[5, 4.2, 0], [5.8, 4.2, 10]],
      knock: [[5.8, 1.3, 15.0], [4.9, 1.3, -6.9], [20.0, 1.3, 0]],
      radio: [7.6, 1.2, -3.2],
    },
    dressing: [
      { tex: 'sign_mess', at: [1.06, 2.45, 0], yawDeg: -90, size: [0.6, 0.15] },
      { tex: 'sign_kitchen', at: [3.8, 1.55, -3.394], yawDeg: 0, size: [0.36, 0.09] },
      { tex: 'sign_bunks', at: [5.006, 1.55, 7.4], yawDeg: 90, size: [0.36, 0.09] },
      { tex: 'sign_lockers2', at: [6.594, 1.55, 7.4], yawDeg: -90, size: [0.36, 0.09] },
      { tex: 'sign_toby', at: [6.6, 1.55, 14.794], yawDeg: 180, size: [0.36, 0.09] },
      { tex: 'sign_pump', at: [17.3, 1.55, 0.994], yawDeg: 180, size: [0.36, 0.09] },
      { tex: 'sign_trench', at: [19.994, 2.35, 0], yawDeg: -90, size: [0.6, 0.15] },
      { tex: 'wall_notme', at: [5.006, 1.7, 12.2], yawDeg: 90, size: [0.9, 0.3], decal: true },
      { tex: 'wall_count', at: [7.585, 1.6, 16.6], yawDeg: -90, size: [0.9, 0.4], decal: true },
      ...XS.map((x, i) => ({ tex: `plate_${PLATES[i]}`, at: [x + 0.2, 1.2, 5.394], yawDeg: 180, size: [0.2, 0.05] })),
      ...LABELS.map((l, i) => ({ tex: `sten_${l.toLowerCase()}`, at: [XS[i] - 0.12, 2.55, 5.394], yawDeg: 180, size: [0.5, 0.12], decal: true })),
    ],
  },
};

writeFileSync(new URL('../../src/data/levels/ch3.json', import.meta.url), JSON.stringify(level, null, 1));
console.log(`ch3.json: ${prims.length} primitives, ${models.length} models, ${doors.length} doors, ${lights.length} baked lights`);
