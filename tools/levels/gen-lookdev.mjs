// Generates src/data/levels/lookdev.json: the Chapter 1 switchboard room used
// for M2 look development. Run: node tools/levels/gen-lookdev.mjs
// Units are metres on a 0.5 m architectural grid. Interior is 7 x 5 x 3.
//
// Architecture (walls, trims, door, window, pipes) is procedural and
// lightmapped. Furniture and props are CC0 glTF models lit by light probes.
import { writeFileSync } from 'node:fs';

const prims = [];
const models = [];
const r3 = (v) => Math.round(v * 1000) / 1000;
const box = (n, p, s, m, o = {}) => prims.push({ t: 'box', n, p: p.map(r3), s: s.map(r3), m, ...o });
const cyl = (n, p, r, h, m, o = {}) => prims.push({ t: 'cyl', n, p: p.map(r3), r, h, m, ...o });

// Bounding boxes of the downloaded models in their own space (from the glTF
// accessors and node transforms), plus the centre of any light-emitting part.
const MODEL = {
  SchoolChair_01: { min: [-0.28, 0, -0.34], max: [0.28, 1.0, 0.34] },
  clipboard: { min: [-0.11, 0, -0.18], max: [0.11, 0.04, 0.16] },
  desk_lamp_arm_01: { min: [-0.12, -0.09, -0.3], max: [0.08, 0.8, 0.32], emissive: [-0.005, 0.696, -0.177] },
  fire_alarm: { min: [-0.05, -0.08, 0], max: [0.05, 0.07, 0.03] },
  korean_fire_extinguisher_01: { min: [-0.14, 0, -0.12], max: [0.14, 0.66, 0.24] },
  metal_office_desk: { min: [-1.0, 0, -0.47], max: [1.0, 0.79, 0.48] },
  metal_stool_01: { min: [-0.18, 0, -0.18], max: [0.18, 0.88, 0.18] },
  mounted_fluorescent_lights: { min: [-0.46, -0.04, -0.33], max: [0.46, 0, 0.32] },
  office_notepads: { min: [-0.56, 0, -0.33], max: [0.55, 0.02, 0.33] },
  old_military_crate: { min: [-0.91, 0, -0.67], max: [0.9, 0.3, 0.31] },
  painted_wooden_cabinet: { min: [-0.59, 0, -0.28], max: [0.6, 1.18, 0.33] },
  portable_cassette_player: { min: [-0.06, -0.06, -0.02], max: [0.11, 0.07, 0.02] },
  power_box_01: { min: [-0.29, -0.25, -0.05], max: [0.18, 0.25, 0.35] },
  vintage_radio_transceiver: { min: [-0.36, 0, -0.14], max: [0.26, 0.43, 0.28] },
  wall_clock: { min: [-0.16, -0.16, 0], max: [0.16, 0.16, 0.05] },
  worn_metal_rack: { min: [-0.46, 0, -0.3], max: [0.46, 1.9, 0.3] },
};

/** world = Ry(yaw) * Rx(rx) * (local * scale) */
function xform(v, yawDeg, rxDeg, scale) {
  const a = (rxDeg * Math.PI) / 180;
  const y1 = v[1] * Math.cos(a) - v[2] * Math.sin(a);
  const z1 = v[1] * Math.sin(a) + v[2] * Math.cos(a);
  const b = (yawDeg * Math.PI) / 180;
  return [(v[0] * Math.cos(b) + z1 * Math.sin(b)) * scale, y1 * scale, (-v[0] * Math.sin(b) + z1 * Math.cos(b)) * scale];
}

/**
 * Place a model so the centre of its footprint sits at `at` (x, y of its
 * underside, z). `proxy`: 'solid' adds a box that blocks the player and baked
 * light, 'collide' blocks the player only.
 */
function place(id, at, yaw = 0, o = {}) {
  const m = MODEL[id];
  const rx = o.rx ?? 0;
  const scale = o.scale ?? 1;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const x of [m.min[0], m.max[0]]) for (const y of [m.min[1], m.max[1]]) for (const z of [m.min[2], m.max[2]]) {
    const w = xform([x, y, z], 0, rx, scale); // footprint measured before yaw, so the proxy box can share the yaw
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[k]); hi[k] = Math.max(hi[k], w[k]); }
  }
  const centre = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
  const a = (yaw * Math.PI) / 180;
  const off = [centre[0] * Math.cos(a) + centre[2] * Math.sin(a), centre[1], -centre[0] * Math.sin(a) + centre[2] * Math.cos(a)];
  const origin = [at[0] - off[0], at[1] - off[1], at[2] - off[2]];
  // only large furniture casts flashlight shadows; small props would double the triangle count for little gain
  models.push({ id, p: origin.map(r3), yaw, rx, scale, emissive: o.emissive ?? 0, shadow: !!o.proxy || !!o.shadow });
  const size = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  if (o.proxy) box(`${id} (proxy)`, [at[0], at[1] + size[1] / 2, at[2]], size, o.proxy === 'solid' ? 'proxy' : 'none', { faces: [], collide: true, yaw });
  const world = (local) => {
    const w = xform(local, yaw, rx, scale);
    return [origin[0] + w[0], origin[1] + w[1], origin[2] + w[2]];
  };
  return { origin, top: at[1] + size[1], emissive: m.emissive ? world(m.emissive) : null };
}

/** Place a model by its own origin (wall and ceiling fittings are authored that way). */
function mount(id, origin, yaw = 0, o = {}) {
  models.push({ id, p: origin.map(r3), yaw, rx: 0, scale: 1, emissive: o.emissive ?? 0 });
}

// ---------------------------------------------------------------- shell
// Two-tone institutional paint: dark dado up to sill height, pale above.
const DADO = 1.0;
box('floor', [0, -0.1, 0], [7.4, 0.2, 5.4], 'floor', { faces: ['py'], collide: true });
box('ceiling', [0, 3.1, 0], [7.4, 0.2, 5.4], 'ceiling', { faces: ['ny'], collide: true });
const wall = (n, p, s, faces) => {
  // split a full-height wall piece into dado and upper wall
  box(`${n} lower`, [p[0], DADO / 2, p[2]], [s[0], DADO, s[2]], 'wallLo', { faces, collide: true });
  box(`${n} upper`, [p[0], DADO + (3 - DADO) / 2, p[2]], [s[0], 3 - DADO, s[2]], 'wallHi', { faces, collide: true });
};
// South wall with a 0.92 x 2.06 door opening centred on DX
const DX = -2.3;
wall('wall S left of door', [(-3.7 + DX - 0.46) / 2, 0, 2.6], [DX - 0.46 + 3.7, 0, 0.2], ['nz', 'px', 'pz']);
wall('wall S right of door', [(DX + 0.46 + 3.7) / 2, 0, 2.6], [3.7 - DX - 0.46, 0, 0.2], ['nz', 'nx', 'pz']);
box('wall S above door', [DX, 2.53, 2.6], [0.92, 0.94, 0.2], 'wallHi', { faces: ['nz', 'ny', 'pz'], collide: true });
// Corridor stub beyond the door: 2 m wide, 4 m long, unlit except an emergency lamp at the far end
box('corridor floor', [DX, -0.1, 4.7], [2, 0.2, 4], 'floor', { faces: ['py'], collide: true });
box('corridor ceiling', [DX, 3.1, 4.7], [2, 0.2, 4], 'ceiling', { faces: ['ny'], collide: true });
wall('corridor W', [DX - 1.1, 0, 4.7], [0.2, 0, 4], ['px']);
wall('corridor E', [DX + 1.1, 0, 4.7], [0.2, 0, 4], ['nx']);
wall('corridor end', [DX, 0, 6.8], [2.4, 0, 0.2], ['nz']);
cyl('corridor pipe', [DX - 0.9, 2.8, 4.7], 0.04, 4, 'rust', { axis: 'z' });
box('emergency lamp body', [DX, 2.42, 6.66], [0.22, 0.1, 0.07], 'black');
box('emergency lamp lens', [DX, 2.42, 6.62], [0.16, 0.05, 0.012], 'none', { emissive: '#ff2a12', emissiveIntensity: 3 });
wall('wall E', [3.6, 0, 0], [0.2, 0, 5], ['nx']);
wall('wall W', [-3.6, 0, 0], [0.2, 0, 5], ['px']);
// North wall with a 1.6 x 1.2 window opening at x 0.7..2.3, y 1.0..2.2
wall('wall N left', [-1.5, 0, -2.6], [4.4, 0, 0.2], ['pz', 'px']);
wall('wall N right', [3.0, 0, -2.6], [1.4, 0, 0.2], ['pz', 'nx']);
box('wall N below window', [1.5, 0.5, -2.6], [1.6, 1.0, 0.2], 'wallLo', { faces: ['pz', 'py'], collide: true });
box('wall N above window', [1.5, 2.6, -2.6], [1.6, 0.8, 0.2], 'wallHi', { faces: ['pz', 'ny'], collide: true });
box('window blocker (collision only)', [1.5, 1.6, -2.65], [1.6, 1.2, 0.1], 'none', { faces: [], collide: true });
// Dado rail and skirting
const band = (n, y, h, t, m, cutForDoor = false) => {
  if (cutForDoor) {
    const l0 = -3.5, l1 = -2.845, r0 = -1.755, r1 = 3.5; // either side of the door frame
    box(`${n} S left`, [(l0 + l1) / 2, y, 2.5 - t / 2], [l1 - l0, h, t], m, { faces: ['nz', 'py', 'ny'] });
    box(`${n} S right`, [(r0 + r1) / 2, y, 2.5 - t / 2], [r1 - r0, h, t], m, { faces: ['nz', 'py', 'ny'] });
  } else box(`${n} S`, [0, y, 2.5 - t / 2], [7, h, t], m, { faces: ['nz', 'py', 'ny'] });
  box(`${n} N left`, [-1.4, y, -2.5 + t / 2], [4.2, h, t], m, { faces: ['pz', 'py', 'ny'] });
  box(`${n} N right`, [2.9, y, -2.5 + t / 2], [1.2, h, t], m, { faces: ['pz', 'py', 'ny'] });
  box(`${n} E`, [3.5 - t / 2, y, 0], [t, h, 5], m, { faces: ['nx', 'py', 'ny'] });
  box(`${n} W`, [-3.5 + t / 2, y, 0], [t, h, 5], m, { faces: ['px', 'py', 'ny'] });
};
band('skirting', 0.06, 0.12, 0.02, 'trim', true);
band('dado rail', DADO + 0.02, 0.045, 0.025, 'trim', true);
band('picture rail', 2.55, 0.035, 0.02, 'trim');
box('skirting N under window', [1.5, 0.06, -2.49], [1.6, 0.12, 0.02], 'trim', { faces: ['pz', 'py'] });
// Window: sill, frame, glazing bars
box('window sill', [1.5, 1.0, -2.45], [1.76, 0.04, 0.16], 'trim', { lm: 2 });
box('mullion v', [1.5, 1.6, -2.6], [0.045, 1.2, 0.05], 'trim', { lm: 2 });
box('mullion h', [1.5, 1.62, -2.6], [1.6, 0.045, 0.05], 'trim', { lm: 2 });
box('frame l', [0.725, 1.6, -2.6], [0.05, 1.2, 0.09], 'trim', { lm: 2 });
box('frame r', [2.275, 1.6, -2.6], [0.05, 1.2, 0.09], 'trim', { lm: 2 });
box('frame t', [1.5, 2.175, -2.6], [1.6, 0.05, 0.09], 'trim', { lm: 2 });
box('frame b', [1.5, 1.04, -2.6], [1.6, 0.05, 0.09], 'trim', { lm: 2 });
// Door frame. The leaf itself is a moving object (see `entities` below), so it is not baked.
box('door frame l', [DX - 0.5, 1.06, 2.46], [0.09, 2.12, 0.08], 'trim', { faces: ['nz', 'px', 'nx'] });
box('door frame r', [DX + 0.5, 1.06, 2.46], [0.09, 2.12, 0.08], 'trim', { faces: ['nz', 'px', 'nx'] });
box('door frame t', [DX, 2.16, 2.46], [1.09, 0.09, 0.08], 'trim', { faces: ['nz', 'ny', 'py'] });
// Ceiling services
cyl('ceiling pipe', [0, 2.86, 1.75], 0.05, 7, 'rust', { axis: 'x' });
cyl('ceiling pipe thin', [0, 2.84, 1.58], 0.028, 7, 'rust', { axis: 'x' });
for (const x of [-2.6, -0.4, 1.8]) box('pipe bracket', [x, 2.93, 1.68], [0.03, 0.14, 0.26], 'black');
cyl('corner riser', [3.4, 1.5, -2.4], 0.045, 3, 'rust');
cyl('conduit to power box', [-0.6, 2.35, 2.485], 0.012, 1.3, 'black');
// Radiator under the window
for (let k = 0; k < 11; k++) box('radiator fin', [0.85 + k * 0.13, 0.46, -2.38], [0.05, 0.6, 0.11], 'metal');
cyl('radiator pipe', [1.5, 0.11, -2.4], 0.02, 1.9, 'rust', { axis: 'x' });
box('radiator (collision only)', [1.5, 0.4, -2.38], [1.5, 0.8, 0.14], 'none', { faces: [], collide: true });

// ---------------------------------------------------------------- switchboard (west wall)
const SZ = 0.55;
box('switchboard base', [-3.15, 0.45, SZ], [0.7, 0.9, 2.2], 'metal', { collide: true, faces: ['px', 'py', 'pz', 'nz'] });
box('switchboard key shelf', [-2.92, 0.93, SZ], [0.34, 0.05, 2.2], 'wood', { lm: 1.5 });
box('switchboard panel', [-3.35, 1.5, SZ], [0.3, 1.14, 2.2], 'metal', { collide: true, faces: ['px', 'py', 'pz', 'nz'] });
for (let k = 0; k < 3; k++) box(`jack field ${k}`, [-3.192, 1.18 + k * 0.27, SZ], [0.016, 0.15, 2.0], 'black', { faces: ['px'] });
for (let k = 0; k < 3; k++) for (let j = 0; j < 9; j++) cyl('jack', [-3.18, 1.18 + k * 0.27, SZ - 0.88 + j * 0.22], 0.012, 0.012, 'brass', { axis: 'x' });
box('standby indicator', [-3.185, 1.96, SZ], [0.02, 0.035, 0.035], 'none', { emissive: '#ff4326', emissiveIntensity: 4 });
place('metal_stool_01', [-2.3, 0, SZ + 0.15], 20, { proxy: 'collide' });

// ---------------------------------------------------------------- desk and what is on it
const DESK = [0.3, 0, -0.2];
const desk = place('metal_office_desk', DESK, 4, { proxy: 'solid' });
const onDesk = (dx, dz) => {
  const a = (4 * Math.PI) / 180;
  return [DESK[0] + dx * Math.cos(a) + dz * Math.sin(a), desk.top - 0.005, DESK[2] - dx * Math.sin(a) + dz * Math.cos(a)];
};
place('desk_lamp_arm_01', onDesk(-0.72, -0.2), 205, { emissive: 0, shadow: true });
place('vintage_radio_transceiver', onDesk(0.2, -0.12), -8);
place('portable_cassette_player', onDesk(-0.3, 0.18), 28, { rx: -90 });
place('clipboard', onDesk(0.72, 0.16), -17);
place('SchoolChair_01', [0.5, 0, 0.72], 196, { proxy: 'collide' });

// ---------------------------------------------------------------- walls and corners
const cab = place('painted_wooden_cabinet', [3.17, 0, -1.25], -90, { proxy: 'solid' });
place('office_notepads', [3.17, cab.top - 0.004, -1.25], -90, { scale: 0.85 });
place('worn_metal_rack', [-1.55, 0, -2.18], 0, { proxy: 'collide' });
place('old_military_crate', [-2.95, 0, -1.5], 90, { proxy: 'solid' });
place('korean_fire_extinguisher_01', [-1.45, 0, 2.3], 170);
mount('wall_clock', [3.495, 2.25, 0.6], -90);
mount('fire_alarm', [-1.55, 1.5, 2.497], 180);
mount('power_box_01', [-0.6, 1.45, 2.445], 180);
// one fitting only: each is 18k triangles, and two pushed the worst view over the 300k budget
mount('mounted_fluorescent_lights', [0.1, 2.998, 0.5], 0);
// locker (a hiding spot later) in the south-east corner
box('locker', [3.2, 0.95, 1.85], [0.58, 1.9, 0.9], 'metal', { collide: true });
box('locker door gap', [2.906, 0.95, 1.85], [0.008, 1.84, 0.012], 'black', { faces: ['nx'] });
for (let k = 0; k < 5; k++) {
  box('locker vent', [2.906, 1.6 + k * 0.035, 1.62], [0.008, 0.012, 0.22], 'black', { faces: ['nx'] });
  box('locker vent', [2.906, 1.6 + k * 0.035, 2.08], [0.008, 0.012, 0.22], 'black', { faces: ['nx'] });
}
cyl('locker handle', [2.9, 1.0, 1.9], 0.012, 0.05, 'brass', { axis: 'x', lm: 2 });
// south wall shelf with tape boxes
box('shelf board', [1.3, 1.5, 2.36], [1.7, 0.03, 0.28], 'wood', { lm: 1.5 });
box('shelf bracket l', [0.6, 1.4, 2.4], [0.03, 0.18, 0.2], 'black');
box('shelf bracket r', [2.0, 1.4, 2.4], [0.03, 0.18, 0.2], 'black');
['cardboard', 'cardboard', 'green', 'cardboard', 'cream', 'cardboard', 'cardboard', 'green', 'cardboard'].forEach((m, k) =>
  box(`tape box ${k}`, [0.62 + k * 0.073, 1.652, 2.36], [0.062, 0.27, 0.26], m, { lm: 1.5, yaw: k === 8 ? 9 : 0 }),
);
box('tape box flat', [1.62, 1.546, 2.35], [0.27, 0.062, 0.26], 'cardboard', { yaw: 14, lm: 1.5 });
cyl('loose reel', [1.95, 1.532, 2.36], 0.125, 0.035, 'black', { lm: 2 });
box('carton', [2.3, 0.17, -1.95], [0.45, 0.34, 0.36], 'cardboard', { yaw: 24, collide: true });
box('carton small', [2.33, 0.45, -1.97], [0.3, 0.22, 0.26], 'cardboard', { yaw: -11 });

const room = {
  id: 'lookdev',
  blender: true, // geometry and lightmaps come from tools/blender/bake_room.py
  name: 'Switchboard Room (look development)',
  spawn: { x: -1.9, y: 0.05, z: 1.7, yawDeg: -62 },
  reverb: 'office',
  surface: 'lino',
  atlas: { texelsPerMeter: 24, padding: 1, inset: 0.012 },
  materials: {
    wallHi: { tex: 'painted_plaster_wall', scale: 2.2, tint: '#c3cdbd' },
    wallLo: { tex: 'painted_plaster_wall', scale: 2.2, tint: '#5d7263' },
    ceiling: { tex: 'painted_plaster_wall', scale: 3.0, tint: '#cfcfc6' },
    floor: { tex: 'old_linoleum_flooring_01', scale: 2.0, tint: '#7d8f96' },
    wood: { tex: 'wood_table_worn', scale: 1.4, tint: '#cdbfb2' },
    metal: { tex: 'painted_plaster_wall', scale: 1.6, tint: '#6d7d76' },
    rust: { tex: 'rusty_metal_02', scale: 0.9, tint: '#b0a69e' },
    trim: { color: '#3a463e', roughness: 0.55 },
    black: { color: '#0e0e10', roughness: 0.62 },
    brass: { color: '#8a6f3a', roughness: 0.4 },
    cardboard: { color: '#7a6248', roughness: 0.92 },
    cream: { color: '#a69d84', roughness: 0.7 },
    green: { color: '#22392b', roughness: 0.8 },
  },
  // Baked lights. Units match three.js: point = candela, sun = irradiance, sky = radiance.
  lights: [
    { type: 'sun', n: 'yard floodlight through the window', dir: [-0.35, -0.55, 0.75], color: '#9fbcff', irradiance: 2.6, spreadDeg: 1.2 },
    { type: 'sky', n: 'night sky + snow glow', c: [1.5, 1.6, -2.72], u: [0.8, 0, 0], v: [0, 0.6, 0], nrm: [0, 0, 1], color: '#5d7fb8', radiance: 2.4 },
    { type: 'point', n: 'red standby indicator', p: [-3.1, 1.96, SZ], color: '#ff3a20', intensity: 0.06, radius: 0.01 },
    { type: 'point', n: 'corridor emergency lamp', p: [DX, 2.4, 6.5], color: '#ff2a12', intensity: 0.5, radius: 0.04 },
  ],
  bake: { emax: 16, directSamples: 4, skySamples: 16, gatherSamples: 40, bounces: 2, bounceBoost: 1.5, ambient: { color: '#7f96bd', irradiance: 0.14, aoDistance: 1.4 } },
  probes: { min: [-3.25, 0.25, -2.25], spacing: 0.5, dims: [14, 6, 10], samples: 48 },
  fx: {
    fog: { color: '#04060a', density: 0.065 },
    exposure: 1.2,
    probe: [0, 1.6, 1.1],
    dynamicAmbient: [0.035, 0.045, 0.07],
    skyCard: { c: [1.5, 1.6, -3.4], size: [5, 4], top: '#16223c', bottom: '#4a5f86', intensity: 1.0 },
    shaft: { c: [1.5, 1.6, -2.55], u: [0.78, 0, 0], v: [0, 0.58, 0], dir: [-0.35, -0.55, 0.75], length: 4.6, color: '#9db8f0', intensity: 0 },
    dust: { count: 70, size: 0.008 },
  },
  prims,
  models,
  entities: {
    doors: [{ id: 'door_south', hinge: [DX - 0.455, 0, 2.6], width: 0.91, height: 2.06, thickness: 0.04, openYawDeg: -95, m: 'wood' }],
    hidingSpots: [{ id: 'locker_se', kind: 'locker', at: [2.86, 1.25, 1.85], eye: [3.14, 1.52, 1.85], yawDeg: 90, exit: [2.45, 0.05, 1.85] }],
    pickups: [
      { id: 'fuse_15a', item: 'fuse15', p: [-2.9, 0.985, SZ + 0.5], shape: 'fuse' },
      { id: 'tape_T04', item: 'tape:T04', p: [onDesk(0.5, -0.28)[0], desk.top + 0.012, onDesk(0.5, -0.28)[2]].map(r3), shape: 'tape' },
    ],
    checkpoints: [
      { id: 'cp_room', min: [-3.5, 0, -2.5], max: [3.5, 3, 2.4], spawn: { x: -1.9, y: 0.05, z: 1.7, yawDeg: -62 } },
      { id: 'cp_corridor', min: [DX - 1, 0, 3.4], max: [DX + 1, 3, 6.7], spawn: { x: DX, y: 0.05, z: 3.6, yawDeg: 180 } },
    ],
    // dev only: where the stand-in threat sits until the Listener exists (M4)
    debugThreat: [DX, 1.5, 6.2],
    // The Listener: where it enters and leaves unseen, and the route it walks when it has nothing to chase
    listener: {
      spawn: [DX, 6.2],
      patrol: [[DX, 5.6], [DX, 3.5], [-1.6, 1.3], [1.7, 1.4], [1.9, -1.0], [-1.7, -0.9], [DX, 1.9]],
      nav: { minX: -4, maxX: 4, minZ: -3, maxZ: 7.2 },
    },
    apparitions: [
      { p: [DX, 0, 6.35], yawDeg: 180 }, // end of the corridor, under the red lamp
      { p: [1.5, 0.35, -3.15], yawDeg: 0 }, // outside the window, looking in
      { p: [-3.05, 0, -2.1], yawDeg: 45 }, // in the dark corner by the crate
    ],
    soundSpots: {
      far: [[DX, 1.4, 9], [8, 1.4, 4], [-8, 1.4, -3], [3, 1.4, -9]],
      above: [[-2.5, 4.2, -1.5], [2.5, 4.2, 1.2]],
      knock: [[DX, 1.3, 6.9], [3.45, 1.2, 1.85], [3.6, 1.5, -0.6]],
      radio: [0.5, 0.95, -0.3],
    },
  },
};

writeFileSync(new URL('../../src/data/levels/lookdev.json', import.meta.url), JSON.stringify(room, null, 1));
console.log(`lookdev.json: ${prims.length} primitives, ${models.length} models, ok`);
