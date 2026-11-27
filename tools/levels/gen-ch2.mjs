// Generates src/data/levels/ch2.json: Chapter 2, "The Archive" (basement B1).
// Run: node tools/levels/gen-ch2.mjs   then bake: blender -b -P tools/blender/bake_room.py -- ch2
//
// Plan (metres, +x east, +z north on the map below; the south wing below the cold store is drawn in its own section):
//
//                               +---------+
//                               | BOOTH   |  (reel reader)
//   z=7  +------+  +------------+----D----+---+
//        |OFFICE|  |  shelving rows  ==== ====  |
//        |      |  |  ====  ====   ==== ====    |
//   z=1  +--D---+  |                            D  VAULT (keypad, soundproof)
//   z=0  S HALL    A        main aisle          |
//   z=-1 +---------+  ====  ====   ==== ====    |
//                  |  ====  ====   ==== ====    |
//   z=-7           +----D-------------------A---+
//                     COLD                LIFT LOBBY (lift door: needs the key)
//                     STORE
//        x=-2      6.2                         22.2
import { writeFileSync } from 'node:fs';
import { kit } from './kit.mjs';

const K = kit({ ceiling: 3.2 });
const { box, cyl, place, mount, room, door, doorZ, doorFrame, prims, models, lights, doors, DOOR_W, DOOR_H } = K;
const H = K.H;

// deterministic randomness, so the level is the same every time it is generated
let seed = 20291;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ---------------------------------------------------------------- rooms
const S = { x0: 6.2, x1: 22.2, z0: -7, z1: 7 }; // the stacks
room('hall', -2, 6.2, -1, 1, [
  { side: 'N', at: 3, w: DOOR_W, h: DOOR_H },
  { side: 'S', at: 2.6, w: DOOR_W, h: DOOR_H },
  { side: 'E', at: 0, w: 2.4, h: 2.5 },
]);
room('office', 1, 5, 1.2, 4.4, [{ side: 'S', at: 3, w: DOOR_W, h: DOOR_H }]);
room('stacks', S.x0, S.x1, S.z0, S.z1, [
  { side: 'W', at: 0, w: 2.4, h: 2.5 },
  { side: 'N', at: 19, w: DOOR_W, h: DOOR_H },
  { side: 'S', at: 10, w: DOOR_W, h: DOOR_H },
  { side: 'S', at: 19.5, w: 1.6, h: 2.3 },
  { side: 'E', at: -1, w: DOOR_W, h: DOOR_H },
]);
room('booth', 17, 21, 7.2, 10.4, [{ side: 'S', at: 19, w: DOOR_W, h: DOOR_H }]);
room('cold store', 8, 12, -10.4, -7.2, [{ side: 'N', at: 10, w: DOOR_W, h: DOOR_H }]);
room('vault', 22.4, 26.4, -3.2, 1.2, [{ side: 'W', at: -1, w: DOOR_W, h: DOOR_H }]);
room('lift lobby', 18, 21, -10.4, -7.2, [{ side: 'N', at: 19.5, w: 1.6, h: 2.3 }, { side: 'E', at: -8.8, w: DOOR_W, h: DOOR_H }, { side: 'S', at: 18.6, w: DOOR_W, h: DOOR_H }]);

door('door_archivist', 3, 1.1, 1);
door('door_booth', 19, 7.1, 1);
door('door_cold', 10, -7.1, -1);
doorZ('door_vault', 22.3, -1, 1, { locked: true });
doorZ('door_lift', 21.1, -8.8, 1, { locked: true, key: 'key:lift', exit: true, lockedText: 'hud.liftLocked' });
doorFrame(6.2, 0, 'z', 2.4, 2.5);
doorFrame(19.5, -7.1, 'x', 1.6, 2.3);
// the stairwell door you came down through, at the west end: it swung shut and locked behind you
box('stair door (shut)', [-1.98, 1.03, 0], [0.04, DOOR_H, DOOR_W], 'metal', { faces: ['px'] });
box('stair door push bar', [-1.94, 1.0, 0.05], [0.05, 0.05, 0.7], 'black');
for (const s of [-1, 1]) box('stair door frame', [-1.965, DOOR_H / 2, s * (DOOR_W / 2 + 0.035)], [0.07, DOOR_H, 0.07], 'trim');
box('stair door frame top', [-1.965, DOOR_H + 0.035, 0], [0.07, 0.07, DOOR_W + 0.14], 'trim');
// the lift: steel doors in the lobby's east wall, a call panel, the shaft behind them
box('lift door seam', [21.07, 1.03, -8.8], [0.006, DOOR_H - 0.04, 0.012], 'black', { faces: ['nx'] });
box('lift call panel', [20.97, 1.25, -9.75], [0.03, 0.26, 0.12], 'metal', { faces: ['nx'] });
box('lift call button', [20.95, 1.25, -9.75], [0.012, 0.03, 0.03], 'none', { emissive: '#ffb44a', emissiveIntensity: 2 });

// ---------------------------------------------------------------- the stacks: rows of tape shelving
const TAPE = ['cardboard', 'cardboard', 'cardboard', 'green', 'cream'];
/** A double-sided shelving row along x at z, with `gaps` (x ranges) left open. */
function shelfRow(x0, x1, z, gaps = [], o = {}) {
  const segs = [];
  let a = x0;
  for (const [g0, g1] of gaps) {
    if (g0 > a) segs.push([a, g0]);
    a = g1;
  }
  if (a < x1) segs.push([a, x1]);
  for (const [s0, s1] of segs) {
    const len = s1 - s0;
    const bays = Math.max(1, Math.round(len / 1.2));
    const bw = len / bays;
    for (let k = 0; k <= bays; k++) box('shelf upright', [s0 + k * bw, 1.2, z], [0.05, 2.4, 0.7], 'metal', { faces: ['px', 'nx', 'pz', 'nz'] });
    for (const y of [0.08, 0.56, 1.04, 1.52, 2.0, 2.38]) box('shelf board', [(s0 + s1) / 2, y, z], [len, 0.03, 0.7], 'metal', { faces: ['py', 'ny', 'pz', 'nz'] });
    for (let k = 0; k < bays; k++) {
      for (const y of [0.08, 0.56, 1.04, 1.52, 2.0]) {
        for (const side of [-1, 1]) {
          if (o.empty?.(k, y, side) || rnd() > 0.8) continue; // gaps you can see through into the next aisle
          const w = bw - 0.14 - rnd() * 0.35;
          const h = 0.24 + rnd() * 0.08;
          const cx = s0 + (k + 0.5) * bw + (rnd() - 0.5) * (bw - 0.14 - w);
          box('tape boxes', [cx, y + 0.015 + h / 2, z + side * 0.17], [w, h, 0.3], TAPE[Math.floor(rnd() * TAPE.length)] && 'tapes', {
            faces: [side > 0 ? 'pz' : 'nz', 'py', 'px', 'nx'],
          });
        }
      }
    }
    box('shelving (collision only)', [(s0 + s1) / 2, 1.2, z], [len, 2.4, 0.72], 'none', { faces: [], collide: true });
  }
}
// two blocks of rows either side of the main aisle; a cross-aisle at x 13..15.5
const W = [7.6, 13.0];
const E = [15.5, 20.8];
shelfRow(...W, 5.0);
shelfRow(...W, 3.0, [[10.0, 10.9]]);
shelfRow(...W, -3.0);
shelfRow(...W, -5.0);
shelfRow(...E, 5.0, [], { empty: (k, y, side) => k === 3 && y > 1.4 && side < 0 }); // the reel's shelf is reached from the booth aisle
shelfRow(...E, 3.0);
shelfRow(...E, -3.0, [[18.0, 18.9]]);
shelfRow(...E, -5.0);
// the toppled unit: pulled over across the south-west aisle, its tapes spilled (Gideon was here)
box('toppled shelving', [10.4, 0.36, -4.0], [0.72, 0.72, 1.4], 'metal', { collide: true, yaw: 8 });
for (let k = 0; k < 14; k++) {
  box('spilled tape box', [9.6 + rnd() * 1.2, 0.06, -4.5 + rnd() * 1.0], [0.28, 0.12, 0.28], TAPE[Math.floor(rnd() * TAPE.length)], { yaw: rnd() * 180 });
}
cyl("Gideon's torch", [9.4, 0.035, -3.55], 0.03, 0.22, 'black', { axis: 'x' });
place('clipboard', [8.7, 0, -4.4], 70);
// the notice that set the rule long before the thing did
box('notice board', [6.24, 1.6, -4.6], [0.03, 0.8, 1.1], 'wood', { faces: ['px'] });

// ceiling: tube fittings over the aisles (almost all of them dead now)
for (const x of [9.2, 14.25, 18.2]) for (const z of [-6.0, -1.9, 1.9, 6.0]) mount('mounted_fluorescent_lights', [x, H - 0.002, z], 0);
mount('mounted_fluorescent_lights', [2.0, H - 0.002, 0], 90);
mount('mounted_fluorescent_lights', [3.0, H - 0.002, 2.8], 0);
mount('mounted_fluorescent_lights', [19, H - 0.002, 8.8], 0);
mount('mounted_fluorescent_lights', [24.4, H - 0.002, -1.0], 0);
// ducts and pipes overhead in the stacks
cyl('stacks duct', [14.2, 2.95, -6.6], 0.16, 16, 'metal', { axis: 'x' });
cyl('stacks pipe', [14.2, 3.0, 6.7], 0.05, 16, 'rust', { axis: 'x' });

// ---------------------------------------------------------------- the archivist's office
const oDesk = place('metal_office_desk', [3.0, 0, 3.75], 180, { proxy: 'solid' });
place('SchoolChair_01', [3.0, 0, 2.9], 14, { proxy: 'collide' });
place('painted_wooden_cabinet', [1.35, 0, 2.6], 90, { proxy: 'solid' });
place('desk_lamp_arm_01', [2.2, oDesk.top - 0.005, 3.95], 30, { shadow: true, emissive: 2 });
place('office_notepads', [3.6, oDesk.top - 0.004, 3.8], 180, { scale: 0.6 });
place('worn_metal_rack', [4.6, 0, 3.0], -90, { proxy: 'collide' });
place('drawer_cabinet', [1.3, 0, 3.8], 90, { proxy: 'solid' });
place('stationery_supplies', [2.0, oDesk.top + 0.075, 3.55], 175);
for (let k = 0; k < 4; k++) box('reel box', [4.6, 0.95 + k * 0.04, 3.0 + (rnd() - 0.5) * 0.3], [0.3, 0.035, 0.3], TAPE[k % TAPE.length], { yaw: rnd() * 30 });

// ---------------------------------------------------------------- the listening booth: the reel reader and its speakers
const bDesk = place('metal_office_desk', [19, 0, 9.85], 180, { proxy: 'solid' });
const RY = bDesk.top;
box('reader cabinet', [19, RY + 0.32, 10.05], [1.6, 0.64, 0.36], 'black', { collide: true });
for (let k = 0; k < 3; k++) {
  const x = 18.45 + k * 0.55;
  for (const s of [-1, 1]) cyl('reel', [x + s * 0.13, RY + 0.42, 9.86], 0.1, 0.02, 'metal', { axis: 'z', lm: 2 });
  box('vu meter', [x, RY + 0.12, 9.865], [0.12, 0.05, 0.01], 'none', { emissive: '#ffb347', emissiveIntensity: 1.2 });
}
box('reader standby', [19.75, RY + 0.58, 9.865], [0.025, 0.025, 0.01], 'none', { emissive: '#ff3a20', emissiveIntensity: 4 });
for (const s of [-1, 1]) box('speaker cabinet', [19 + s * 1.35, 0.55, 10.05], [0.5, 1.1, 0.42], 'wood', { collide: true });
for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) box('acoustic panel', [17.4 + c * 0.6, 1.0 + r * 0.6, 10.37], [0.5, 0.5, 0.05], 'black', { faces: ['nz'] });
place('SchoolChair_01', [19, 0, 9.0], 0, { proxy: 'collide' });
lights.push({ type: 'point', n: 'reader meters', p: [19, RY + 0.2, 9.6], color: '#ffae4a', intensity: 0.05, radius: 0.05 });
place('retro_multimeter', [19.75, RY, 9.55], 200);

// ---------------------------------------------------------------- the cold store: where one reel was hidden
for (const x of [8.6, 11.4]) place('worn_metal_rack', [x, 0, -9.85], 0, { proxy: 'collide' });
box('cold store table', [10, 0.45, -9.7], [1.0, 0.9, 0.55], 'metal', { collide: true });
place('cardboard_box_01', [8.6, 0, -8.9], 10, { proxy: 'collide' });
place('cardboard_box_01', [8.62, 0.335, -8.92], -6);
place('cardboard_box_01', [11.5, 0, -8.6], 32, { proxy: 'collide' });
for (let k = 0; k < 6; k++) box('frosted box', [8.4 + rnd() * 3.2, 0.95 + Math.floor(rnd() * 3) * 0.45, -9.9], [0.32, 0.26, 0.3], 'cream', { yaw: rnd() * 20 });
lights.push({ type: 'point', n: 'cold store indicator', p: [11.85, 2.4, -7.4], color: '#7fb4ff', intensity: 0.08, radius: 0.03 });
box('cold store indicator', [11.9, 2.4, -7.33], [0.08, 0.05, 0.02], 'none', { emissive: '#7fb4ff', emissiveIntensity: 3 });

// ---------------------------------------------------------------- the vault: soundproof, where Toby hid
for (const z of [-2.9, 0.9]) for (const x of [23.4, 25.4]) place('worn_metal_rack', [x, 0, z], 0, { proxy: 'collide' });
const vDesk = place('metal_office_desk', [25.7, 0, -1.0], 90, { proxy: 'solid' });
box("Toby's bedroll", [23.6, 0.05, -1.0], [0.7, 0.1, 1.9], 'green', { collide: false });
for (let k = 0; k < 5; k++) cyl('empty tin', [24.2 + rnd() * 0.6, 0.06, -1.9 + rnd() * 0.5], 0.04, 0.11, 'metal') && prims.pop();
// what Toby lived on in here: tins, and a box to sit on
place('russian_food_cans_01', [24.3, 0, -1.75], 20);
place('russian_food_cans_01', [24.55, 0, -1.55], -35);
place('russian_food_cans_01', [24.1, 0, -1.45], 80);
place('cardboard_box_01', [24.6, 0, 0.55], 15, { proxy: 'collide' });
box('vault wall padding', [26.37, 1.4, -1.0], [0.05, 2.2, 3.6], 'black', { faces: ['nx'] });

// ---------------------------------------------------------------- the hall at the foot of the stairs
place('korean_fire_extinguisher_01', [5.5, 0, -0.82], 0);
place('utility_box_01', [5.0, 0, 0.76], 180, { proxy: 'solid' });
place('cardboard_box_01', [13.6, 0, 6.35], 20, { proxy: 'collide' });
place('cardboard_box_01', [13.62, 0.335, 6.33], -12);
place('cardboard_box_01', [21.6, 0, 6.4], -25, { proxy: 'collide' });
place('cardboard_box_01', [13.7, 0, -6.45], 8, { proxy: 'collide' });
mount('fire_alarm', [0.5, 1.5, -0.997], 0);
box('stair landing grate', [-1.3, 0.005, 0], [1.2, 0.01, 1.8], 'black', { faces: ['py'] });

// ---------------------------------------------------------------- hiding places: steel map cabinets
const cabinets = [];
function cabinet(id, x, z, facing) {
  // facing: the way the door looks: '+x', '-x', '+z', '-z'
  const along = facing === '+x' || facing === '-x';
  const s = facing === '+x' || facing === '+z' ? 1 : -1;
  box(`cabinet ${id}`, [x, 0.95, z], along ? [0.58, 1.9, 0.9] : [0.9, 1.9, 0.58], 'metal', { collide: true });
  const fx = along ? x + s * 0.294 : x;
  const fz = along ? z : z + s * 0.294;
  box('cabinet door gap', [fx, 0.95, fz], along ? [0.008, 1.84, 0.012] : [0.012, 1.84, 0.008], 'black', { faces: [along ? (s > 0 ? 'px' : 'nx') : s > 0 ? 'pz' : 'nz'] });
  const yawDeg = facing === '+z' ? 180 : facing === '-z' ? 0 : facing === '+x' ? -90 : 90;
  const out = (d) => (along ? [x + s * d, z] : [x, z + s * d]);
  const [ax, az] = out(0.34);
  const [ex, ez] = out(0.06);
  const [xx, xz] = out(0.85);
  cabinets.push({ id, kind: 'locker', at: [ax, 1.25, az], eye: [ex, 1.52, ez], yawDeg, exit: [xx, 0.05, xz] });
}
cabinet('cab_west', 6.5, -2.6, '+x');
cabinet('cab_north', 11.6, 6.71, '-z');
cabinet('cab_east', 21.91, 4.0, '-x');
cabinet('cab_south', 16.5, -6.71, '+z');
// (the west cabinet's way out is round the end of the shelving, not into it)
cabinets.find((c) => c.id === 'cab_west').exit = [7.15, 0.05, -1.8];

// ---------------------------------------------------------------- light: dead tubes, red emergency lamps, one lamp left on
for (const [x, z] of [[-1.5, -0.96], [6.8, 6.96], [21.6, -6.96], [19.4, -10.36]]) {
  const lamp = [x, 2.62, z];
  box('emergency lamp body', lamp, [0.22, 0.1, 0.07], 'black');
  box('emergency lamp lens', [x, 2.62, z + (z < 0 ? 0.045 : -0.045)], [0.16, 0.05, 0.012], 'none', { emissive: '#ff2a12', emissiveIntensity: 3 });
  lights.push({ type: 'point', n: 'emergency lamp', p: [x, 2.55, z + (z < 0 ? 0.25 : -0.25)], color: '#ff2a12', intensity: 0.45, radius: 0.04 });
}
// the archivist's desk lamp, still burning
lights.push({ type: 'point', n: "archivist's lamp", p: [2.32, oDesk.top + 0.46, 3.85], color: '#ffc88a', intensity: 0.5, radius: 0.04 });
// one tube still working over the cross-aisle, cold and stuttering
lights.push({ type: 'sky', n: 'last working tube', c: [14.25, H - 0.06, -1.9], u: [0.45, 0, 0], v: [0, 0, 0.14], nrm: [0, -1, 0], color: '#cfdcff', radiance: 5.5 });
// a green exit sign over the lift
box('exit sign', [20.97, 2.45, -8.8], [0.03, 0.18, 0.4], 'none', { emissive: '#3dff7a', emissiveIntensity: 2.5 });
lights.push({ type: 'point', n: 'exit sign', p: [20.7, 2.45, -8.8], color: '#3dff7a', intensity: 0.06, radius: 0.05 });

// ---------------------------------------------------------------- the south wing: a second way round
// A service passage from the hall runs south to the back corridor, which comes back up into the lift
// lobby: a loop to lose it in. Off the corridor: the dubbing room, the plant room, the washroom and
// the storage cage.
const CONC = { floor: 'concrete', wallLo: 'concWall', wallHi: 'concWall' };
room('service passage', 1.9, 3.3, -10.4, -1.2, [
  { side: 'N', at: 2.6, w: DOOR_W, h: DOOR_H },
  { side: 'S', at: 2.6, w: 1.4, h: 2.4 },
]);
room('back corridor', 1.9, 24.6, -12.4, -10.6, [
  { side: 'N', at: 2.6, w: 1.4, h: 2.4 },
  { side: 'N', at: 18.6, w: DOOR_W, h: DOOR_H },
  { side: 'S', at: 4.75, w: DOOR_W, h: DOOR_H },
  { side: 'S', at: 11.8, w: DOOR_W, h: DOOR_H },
  { side: 'S', at: 17.8, w: DOOR_W, h: DOOR_H },
  { side: 'S', at: 22.3, w: 1.6, h: 2.3 },
]);
room('dubbing room', 1.9, 7.6, -17.4, -12.6, [{ side: 'N', at: 4.75, w: DOOR_W, h: DOOR_H }]);
room('plant room', 8.0, 15.6, -17.4, -12.6, [{ side: 'N', at: 11.8, w: DOOR_W, h: DOOR_H }], CONC);
room('washroom', 16.0, 19.6, -17.4, -12.6, [{ side: 'N', at: 17.8, w: DOOR_W, h: DOOR_H }], { floor: 'tiles', wallLo: 'tiles' });
room('storage cage', 20.0, 24.6, -17.4, -12.6, [{ side: 'N', at: 22.3, w: 1.6, h: 2.3 }], CONC);
door('door_service', 2.6, -1.1, -1);
door('door_lobby_back', 18.6, -10.5, -1);
door('door_dub', 4.75, -12.5, -1);
door('door_plant', 11.8, -12.5, -1, { m: 'metal' });
door('door_wash', 17.8, -12.5, -1);
doorFrame(22.3, -12.5, 'x', 1.6, 2.3);
doorFrame(2.6, -10.5, 'x', 1.4, 2.4);

/** A red emergency lamp on a wall; `face` is the way it looks: '+z' | '-z' | '+x' | '-x'. */
function redLamp(x, z, face, intensity = 0.45) {
  const fx = face === '+x' ? 1 : face === '-x' ? -1 : 0;
  const fz = face === '+z' ? 1 : face === '-z' ? -1 : 0;
  box('emergency lamp body', [x, 2.62, z], fx ? [0.07, 0.1, 0.22] : [0.22, 0.1, 0.07], 'black');
  box('emergency lamp lens', [x + fx * 0.045, 2.62, z + fz * 0.045], fx ? [0.012, 0.05, 0.16] : [0.16, 0.05, 0.012], 'none', { emissive: '#ff2a12', emissiveIntensity: 3 });
  lights.push({ type: 'point', n: 'emergency lamp', p: [x + fx * 0.25, 2.55, z + fz * 0.25], color: '#ff2a12', intensity, radius: 0.04 });
}

// the passage: bare, a run of conduit, a mop bucket
cyl('passage conduit', [3.15, 2.85, -5.8], 0.03, 9.0, 'metal', { axis: 'z' });
cyl('passage conduit', [3.1, 2.75, -5.8], 0.02, 9.0, 'rust', { axis: 'z' });
cyl('mop bucket', [2.1, 0.17, -8.6], 0.16, 0.34, 'green');
redLamp(1.96, -6.0, '+x', 0.3);
mount('mounted_fluorescent_lights', [2.6, H - 0.002, -3.4], 90);
mount('mounted_fluorescent_lights', [2.6, H - 0.002, -8.2], 90);

// the back corridor: pipes, a trolley left across it, boxes going nowhere
cyl('back corridor pipe', [13.2, 2.9, -10.75], 0.07, 22.6, 'rust', { axis: 'x' });
cyl('back corridor duct', [13.2, 2.85, -12.1], 0.16, 22.6, 'metal', { axis: 'x' });
box('reel trolley', [9.0, 0.55, -11.0], [1.2, 0.04, 0.6], 'metal', { collide: true });
box('reel trolley shelf', [9.0, 0.2, -11.0], [1.2, 0.03, 0.6], 'metal');
for (const [dx, dz] of [[-0.55, -0.25], [0.55, -0.25], [-0.55, 0.25], [0.55, 0.25]]) box('trolley leg', [9.0 + dx, 0.37, -11.0 + dz], [0.03, 0.74, 0.03], 'metal');
for (let k = 0; k < 5; k++) box('reel box', [8.7 + rnd() * 0.6, 0.6 + k * 0.04, -11.0 + (rnd() - 0.5) * 0.3], [0.3, 0.035, 0.3], 'tapes', { yaw: rnd() * 40 });
place('cardboard_box_01', [14.6, 0, -12.05], 12, { proxy: 'collide' });
place('cardboard_box_01', [14.62, 0.335, -12.07], -20);
place('cardboard_box_01', [15.1, 0, -12.1], 40, { proxy: 'collide' });
place('korean_fire_extinguisher_01', [20.4, 0, -10.8], 180);
box('corridor notice board', [6.0, 1.6, -10.64], [1.0, 0.7, 0.03], 'wood', { faces: ['nz'] });
redLamp(10.0, -10.66, '-z');
redLamp(24.0, -12.34, '+z');
for (const x of [5.0, 11.0, 17.0, 23.0]) mount('mounted_fluorescent_lights', [x, H - 0.002, -11.5], 90);

// the dubbing room: copying decks on two benches along the side walls, a wall of blank stock
for (const [x, face] of [[2.35, 1], [7.15, -1]]) {
  box('dubbing bench', [x, 0.78, -15.0], [0.7, 0.05, 1.8], 'wood', { collide: true });
  for (const sx of [-0.3, 0.3]) for (const sz of [-0.82, 0.82]) box('bench leg', [x + sx, 0.38, -15.0 + sz], [0.05, 0.76, 0.05], 'metal');
  const dx = x + face * 0.05;
  box('copy deck', [dx, 0.95, -15.35], [0.36, 0.3, 0.6], 'black', { collide: true });
  for (const s of [-1, 1]) cyl('deck reel', [dx + face * 0.19, 1.02, -15.35 + s * 0.15], 0.11, 0.02, 'metal', { axis: 'x', lm: 2 });
  box('copy deck', [dx, 0.92, -14.6], [0.32, 0.24, 0.5], 'black', { collide: true });
  box('deck meter', [dx + face * 0.165, 0.95, -14.6], [0.01, 0.04, 0.12], 'none', { emissive: '#ffb347', emissiveIntensity: 0.6 });
}
place('SchoolChair_01', [3.1, 0, -15.0], -90, { proxy: 'collide' });
place('metal_stool_01', [6.4, 0, -14.7], 0, { proxy: 'collide' });
shelfRow(2.9, 6.6, -16.95);
redLamp(4.75, -17.34, '+z', 0.3);
mount('mounted_fluorescent_lights', [4.75, H - 0.002, -15.0], 0);

// the plant room: the boiler, its pipes, a generator they never got running
cyl('boiler', [13.6, 1.1, -15.6], 0.75, 2.2, 'rust', { collide: true });
cyl('boiler flue', [13.6, 2.65, -15.6], 0.18, 0.9, 'metal');
box('boiler burner', [13.6, 0.35, -14.8], [0.6, 0.5, 0.25], 'black', { collide: true });
box('pilot light', [13.6, 0.42, -14.67], [0.05, 0.03, 0.01], 'none', { emissive: '#ff8a2a', emissiveIntensity: 3 });
lights.push({ type: 'point', n: 'pilot light', p: [13.6, 0.45, -14.5], color: '#ff8a2a', intensity: 0.12, radius: 0.03 });
for (const z of [-13.0, -16.9]) cyl('plant pipe', [11.6, 2.4, z], 0.09, 7.4, 'rust', { axis: 'x' });
cyl('plant riser', [9.6, 1.4, -17.15], 0.08, 2.8, 'rust');
cyl('plant riser', [10.2, 1.4, -17.15], 0.06, 2.8, 'metal');
for (const x of [9.6, 10.2]) cyl('gauge', [x, 1.5, -17.0], 0.06, 0.03, 'cream', { axis: 'z' });
place('portable_generator', [9.4, 0, -13.6], 80, { proxy: 'collide' });
place('metal_tool_chest', [8.45, 0, -15.6], 90, { proxy: 'collide' });
place('utility_box_01', [15.3, 0, -13.4], -90, { proxy: 'solid' });
redLamp(15.54, -16.0, '-x', 0.35);

// the washroom: three stalls, a row of basins, a mirror that has seen too much
for (const x of [17.2, 18.4]) box('stall partition', [x, 1.0, -16.5], [0.04, 1.8, 1.7], 'cream', { collide: true });
for (const x of [16.6, 17.8, 19.0]) box('stall pan', [x, 0.2, -17.05], [0.4, 0.4, 0.55], 'cream', { collide: true });
for (const x of [16.2, 17.4, 18.6]) box('stall front', [x, 1.0, -15.63], [0.4, 1.8, 0.04], 'cream', { collide: true });
for (const z of [-13.4, -14.4]) {
  box('basin', [16.25, 0.82, z], [0.45, 0.16, 0.5], 'cream', { collide: true });
  box('mirror', [16.03, 1.55, z], [0.02, 0.6, 0.45], 'black', { faces: ['px'] });
}
redLamp(19.54, -13.0, '-x', 0.3);

// the storage cage: wire mesh bays, shelving, the building's old furniture
box('cage mesh', [21.2, 1.2, -14.4], [2.2, 2.4, 0.03], 'metal', { faces: ['pz', 'nz'] });
box('cage mesh (collision)', [21.2, 1.2, -14.4], [2.2, 2.4, 0.06], 'none', { faces: [], collide: true });
place('steel_frame_shelves_03', [22.3, 0, -16.9], 0, { proxy: 'collide' });
place('drawer_cabinet', [24.2, 0, -13.6], -90, { proxy: 'solid' });
place('painted_wooden_cabinet', [20.4, 0, -13.2], 90, { proxy: 'solid' });
for (let k = 0; k < 4; k++) place('cardboard_box_01', [20.5 + rnd() * 3.4, 0, -15.6 + rnd() * 0.6], rnd() * 90, { proxy: 'collide' });
redLamp(24.54, -15.0, '-x', 0.3);

cabinet('cab_dub', 2.6, -12.89, '-z');
cabinet('cab_corridor', 16.6, -12.11, '+z');
cabinet('cab_wash', 19.3, -14.2, '-x');
cabinet('cab_cage', 24.3, -16.4, '-x');
cabinets.find((c) => c.id === 'cab_cage').exit = [23.5, 0.05, -15.85]; // (clear of the shelving)
box('radio shelf', [11.2, 1.08, -17.25], [0.7, 0.03, 0.3], 'wood', { collide: true });
place('vintage_radio_transceiver', [11.2, 1.095, -17.25], 180);
box('radio shelf', [7.45, 1.08, -13.4], [0.3, 0.03, 0.7], 'wood', { collide: true });
place('vintage_radio_transceiver', [7.42, 1.095, -13.4], -90);

// ---------------------------------------------------------------- the level
const level = {
  id: 'ch2',
  name: 'Chapter 2: The Archive',
  blender: true,
  modelTriangles: 3600,
  poweredLights: false,
  spawn: { x: -1.0, y: 0.05, z: 0, yawDeg: -90 },
  reverb: 'hall',
  surface: 'lino',
  atlas: { texelsPerMeter: 14, padding: 1, inset: 0.012 },
  materials: {
    wallHi: { tex: 'painted_plaster_wall', scale: 2.2, tint: '#b8c0b4' },
    wallLo: { tex: 'painted_plaster_wall', scale: 2.2, tint: '#4f5e55' },
    ceiling: { tex: 'painted_plaster_wall', scale: 3.0, tint: '#b9b9b0' },
    floor: { tex: 'old_linoleum_flooring_01', scale: 2.0, tint: '#6f7f86' },
    wood: { tex: 'wood_table_worn', scale: 1.4, tint: '#cdbfb2' },
    metal: { tex: 'green_metal_rust', scale: 1.0, tint: '#c4ccc6' },
    // the tape boxes on the shelves: spines and handwritten labels, drawn to the shelf spacing
    tapes: { tex: 'tape_spines', scale: 1.92, tint: '#ffffff' },
    rust: { tex: 'rusty_metal_02', scale: 0.9, tint: '#b0a69e' },
    concrete: { tex: 'concrete_floor_worn_001', scale: 3.0, tint: '#c9cac6' },
    concWall: { tex: 'concrete_wall_006', scale: 2.0, tint: '#b2ada4' },
    tiles: { tex: 'dirty_tiles', scale: 2.26, tint: '#ffffff' },
    trim: { color: '#3a463e', roughness: 0.55 },
    black: { color: '#0e0e10', roughness: 0.62 },
    brass: { color: '#8a6f3a', roughness: 0.4 },
    cardboard: { color: '#7a6248', roughness: 0.92 },
    paper: { color: '#b4ad9a', roughness: 0.95 },
    cream: { color: '#a69d84', roughness: 0.7 },
    green: { color: '#22392b', roughness: 0.8 },
  },
  lights,
  // the red lamps also light the creature in real time, so it is a silhouette against them
  dynLights: [
    { type: 'point', p: [6.8, 2.4, 6.6], color: '#ff2a12', intensity: 4, distance: 7 },
    { type: 'point', p: [21.6, 2.4, -6.6], color: '#ff2a12', intensity: 4, distance: 7 },
  ],
  bake: { emax: 16, directSamples: 4, skySamples: 16, gatherSamples: 40, bounces: 2, bounceBoost: 1.5, ambient: { color: '#7f96bd', irradiance: 0.1, aoDistance: 1.2 } },
  fx: {
    fog: { color: '#040509', density: 0.07 },
    exposure: 1.25,
    probe: [14.2, 1.6, 0],
    dynamicAmbient: [0.03, 0.038, 0.06],
    skyCards: [],
    dust: null,
  },
  prims,
  models,
  zones: [
    { id: 'hall', min: [-2.2, -1.2], max: [6.2, 1.2], via: null },
    { id: 'office', min: [1, 1.0], max: [5, 4.4], via: 'door_archivist' },
    { id: 'stacks', min: [S.x0, S.z0], max: [S.x1, S.z1], via: null },
    { id: 'booth', min: [17, 7.0], max: [21, 10.4], via: 'door_booth' },
    { id: 'cold', min: [8, -10.4], max: [12, -7.0], via: 'door_cold' },
    { id: 'vault', min: [22.2, -3.2], max: [26.4, 1.2], via: 'door_vault' },
    { id: 'lobby', min: [18, -10.5], max: [21, -7.0], via: null },
    // the south wing: round from the hall to the lift lobby
    { id: 'passage', min: [1.9, -10.5], max: [3.3, -1.1], via: 'door_service' },
    { id: 'backcorr', min: [1.9, -12.5], max: [24.6, -10.5], via: null, noHub: true, links: [{ to: 'passage', door: null }, { to: 'lobby', door: 'door_lobby_back' }] },
    { id: 'dubbing', min: [1.9, -17.4], max: [7.6, -12.5], via: null, noHub: true, links: [{ to: 'backcorr', door: 'door_dub' }] },
    { id: 'plant', min: [8.0, -17.4], max: [15.6, -12.5], via: null, noHub: true, links: [{ to: 'backcorr', door: 'door_plant' }] },
    { id: 'washroom', min: [16.0, -17.4], max: [19.6, -12.5], via: null, noHub: true, links: [{ to: 'backcorr', door: 'door_wash' }] },
    { id: 'cage', min: [20.0, -17.4], max: [24.6, -12.5], via: null, noHub: true, links: [{ to: 'backcorr', door: null }] },
  ],
  entities: {
    doors,
    hidingSpots: cabinets,
    pickups: [
      // the three red-leader reels: Lasko's (shelved by the booth), Okonjo's (cold store), the Chief's (dropped in the stacks)
      { id: 'reel_T07', item: 'reel:T07', p: [20.2, 1.535 + 0.012, 4.83], shape: 'tape' },
      { id: 'reel_T08', item: 'reel:T08', p: [10.1, 0.9 + 0.012, -9.7], shape: 'tape' },
      { id: 'reel_T09', item: 'reel:T09', p: [8.95, 0.012, -3.75], shape: 'tape' },
      { id: 'tape_T06', item: 'tape:T06', p: [2.7, oDesk.top + 0.012, 3.6], shape: 'tape' },
      { id: 'key_lift', item: 'key:lift', p: [25.6, vDesk.top + 0.01, -0.45], shape: 'key' },
    ],
    readables: [
      { id: 'N08', kind: 'note', at: [3.35, oDesk.top + 0.004, 3.55], size: [0.21, 0.3], yawDeg: 172 },
      { id: 'N10', kind: 'note', at: [25.75, vDesk.top + 0.004, -1.15], size: [0.21, 0.3], yawDeg: 96 },
      { id: 'N11', kind: 'note', at: [25.55, vDesk.top + 0.004, -1.65], size: [0.21, 0.3], yawDeg: 80 },
    ],
    keypads: [{ id: 'keypad_vault', at: [22.185, 1.3, -1.75], code: '091187', unlocks: 'door_vault', yawDeg: 90 }],
    // the reel reader in the booth: bring the three reels here
    reader: { id: 'reader', at: [19, RY + 0.3, 9.8], radius: 0.6, decks: [0, 1, 2].map((k) => [18.45 + k * 0.55 - 0.13, RY + 0.42, 9.845]) },
    points: {
      titleCamera: [7.2, 0, -1.9],
      booth: [19, 1.4, 8.6],
      vaultDoor: [22.0, 1.4, -1],
      entranceStairs: [-1.2, 1.6, 0],
      entranceLift: [19.5, 1.6, -9.2],
      nextAisle: [14.25, 1.6, 6.2],
    },
    checkpoints: [
      { id: 'cp2_start', min: [-2, 0, -1], max: [1.5, 3, 1], spawn: { x: -1.0, y: 0.05, z: 0, yawDeg: -90 } },
      { id: 'cp2_booth', min: [17, 0, 7.2], max: [21, 3, 10.4], spawn: { x: 19, y: 0.05, z: 8.4, yawDeg: 0 } },
      { id: 'cp2_vault', min: [22.4, 0, -3.2], max: [26.4, 3, 1.2], spawn: { x: 23.4, y: 0.05, z: 0.2, yawDeg: -90 } },
      { id: 'cp2_back', min: [1.9, 0, -12.4], max: [7.0, 3, -10.6], spawn: { x: 4.0, y: 0.05, z: -11.5, yawDeg: -90 } },
    ],
    listener: {
      spawn: [-1.2, 0],
      entrances: [[-1.2, 0], [19.5, -9.2], [24.0, -11.5]],
      patrol: [
        [7.0, 0], [14.25, 4.0], [20.0, 4.0], [14.25, 0], [20.0, -4.0], [14.25, -6.2], [7.0, -6.2], [10.0, -1.9], [17.5, 1.9], [21.5, 0], [9.5, 6.2], [19.5, -8.4],
        // round the south wing and back
        [18.6, -11.5], [22.8, -13.6], [11.8, -15.2], [12.0, -11.5], [4.75, -15.0], [4.0, -11.5], [2.6, -6.0], [17.8, -14.0],
      ],
      nav: { minX: -2.4, maxX: 26.8, minZ: -17.8, maxZ: 10.8 },
    },
    // noises made in here never reach it: the vault is soundproofed
    quietZones: [{ min: [22.4, -3.2], max: [26.4, 1.2], door: 'door_vault' }],
    // radios: switch one on to send it the wrong way
    radios: [
      { id: 'radio_plant', at: [11.2, 1.3, -17.2] },
      { id: 'radio_dub', at: [7.38, 1.3, -13.4] },
    ],
    dressing: [
      { tex: 'sign_archive', at: [1.2, 2.2, -0.994], yawDeg: 0, size: [0.6, 0.15] },
      { tex: 'sign_archivist', at: [2.2, 1.55, 0.994], yawDeg: 180, size: [0.36, 0.09] },
      { tex: 'sign_booth', at: [18.2, 1.55, 6.994], yawDeg: 180, size: [0.36, 0.09] },
      { tex: 'sign_cold', at: [10.8, 1.55, -6.994], yawDeg: 0, size: [0.36, 0.09] },
      { tex: 'sign_vault', at: [22.194, 2.3, -1], yawDeg: -90, size: [0.6, 0.15] },
      { tex: 'sign_lift', at: [19.5, 2.45, -7.0], yawDeg: 0, size: [0.6, 0.15] },
      { tex: 'sign_silence', at: [6.27, 1.6, -4.6], yawDeg: 90, size: [0.6, 0.15] },
      { tex: 'wall_dontplay', at: [17.6, 1.7, 6.995], yawDeg: 180, size: [0.9, 0.45], decal: true },
      { tex: 'wall_safe', at: [22.405, 1.6, 0.4], yawDeg: 90, size: [0.9, 0.45], decal: true },
    ],
    apparitions: [
      { p: [14.25, 0, 6.2], yawDeg: 180 },
      { p: [21.4, 0, -4.0], yawDeg: -90 },
      { p: [7.0, 0, 6.2], yawDeg: 90 },
      { p: [14.0, 0, -11.5], yawDeg: -90 },
      { p: [2.6, 0, -7.5], yawDeg: 0 },
    ],
    soundSpots: {
      far: [[14, 1.4, 14], [14, 1.4, -14], [30, 1.4, 0], [-6, 1.4, 0]],
      above: [[3, 4.4, 0], [14, 4.4, 0]],
      knock: [[22.3, 1.3, 0.5], [21.1, 1.3, -8.0], [-2.0, 1.3, 0], [11.8, 1.3, -12.5], [17.8, 1.3, -12.5]],
      radio: [19, 1.0, 9.8],
    },
  },
};

writeFileSync(new URL('../../src/data/levels/ch2.json', import.meta.url), JSON.stringify(level, null, 1));
console.log(`ch2.json: ${prims.length} primitives, ${models.length} models, ${doors.length} doors, ${lights.length} baked lights`);
