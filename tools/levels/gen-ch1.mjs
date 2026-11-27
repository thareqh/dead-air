// Generates src/data/levels/ch1.json: Chapter 1, "Reception and Offices".
// Run: node tools/levels/gen-ch1.mjs   then bake: blender -b -P tools/blender/bake_room.py -- ch1
//
// Plan (metres, +x east, +z south... the game's -z is "north" on the map below):
//
//   z=5.2 +--------+-----------+-------------+---------+
//         | MAINT. | SWITCH-   | OPEN OFFICE | CHIEF'S |
//         | OFFICE | BOARD     |   (window)  | OFFICE  |
//   z=1.2 +---D----+-----D-----+------D------+---K-----+        D door, K keypad door
//   z=1   |  S        C O R R I D O R                      X |  S start, X stairwell (maglock)
//   z=-1  +----A----------------------+---D---+----A----+     A open archway
//         |      RECEPTION            |UTILITY| LOCKER  |
//         |      (window)             |fusebox| ALCOVE  |
//   z=-6.2+---------------------------+-------+---------+
//        x=-11                 -3     2       5.2      9.2  11
import { writeFileSync } from 'node:fs';

const prims = [];
const models = [];
const lights = [];
const doors = [];
const r3 = (v) => Math.round(v * 1000) / 1000;
const box = (n, p, s, m, o = {}) => prims.push({ t: 'box', n, p: p.map(r3), s: s.map(r3), m, ...o });
const cyl = (n, p, r, h, m, o = {}) => prims.push({ t: 'cyl', n, p: p.map(r3), r, h, m, ...o });

const H = 3; // ceiling height
const DADO = 1.0;
const T = 0.1; // each room's wall skin; two rooms back to back make a 0.2 m wall
const DOOR_W = 0.92;
const DOOR_H = 2.06;

// ---------------------------------------------------------------- models (bounds measured from the glTF files)
const MODEL = {
  SchoolChair_01: { min: [-0.28, 0, -0.34], max: [0.28, 1.0, 0.34] },
  clipboard: { min: [-0.11, 0, -0.18], max: [0.11, 0.04, 0.16] },
  desk_lamp_arm_01: { min: [-0.12, -0.09, -0.3], max: [0.08, 0.8, 0.32] },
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
  // Poly Haven (CC0), added for Chapters 2-4: bounds measured in Blender from the 1K glTF files
  cardboard_box_01: { min: [-0.193, -0.007, -0.225], max: [0.195, 0.335, 0.291] },
  drawer_cabinet: { min: [-0.571, 0, -0.248], max: [0.571, 1.881, 0.24] },
  metal_tool_chest: { min: [-0.369, 0.001, -0.197], max: [0.316, 0.653, 0.21] },
  old_bed_frame: { min: [-0.448, 0, -0.998], max: [0.457, 1.201, 1.003] },
  old_gas_mask: { min: [-0.105, -1.005, -0.122], max: [0.105, 0.121, 0.186] },
  portable_generator: { min: [-0.415, 0, -0.282], max: [0.404, 0.577, 0.282] },
  retro_multimeter: { min: [-0.135, 0, -0.031], max: [0.081, 0.279, 0.172] },
  russian_food_cans_01: { min: [-0.073, 0, -0.023], max: [0.069, 0.085, 0.023] },
  stationery_supplies: { min: [-0.163, -0.074, -0.042], max: [0.139, 0.091, 0.042] },
  steel_frame_shelves_03: { min: [-1.044, 0, -0.358], max: [1.307, 2.312, 0.363] },
  television_02: { min: [-0.202, 0, -0.228], max: [0.198, 0.411, 0.122] },
  utility_box_01: { min: [-0.26, 0, -0.21], max: [0.26, 1.12, 0.222] },
  vintage_electric_kettle: { min: [-0.165, 0, -0.124], max: [0.156, 0.305, 0.124] },
};

function xform(v, yawDeg, rxDeg, scale) {
  const a = (rxDeg * Math.PI) / 180;
  const y1 = v[1] * Math.cos(a) - v[2] * Math.sin(a);
  const z1 = v[1] * Math.sin(a) + v[2] * Math.cos(a);
  const b = (yawDeg * Math.PI) / 180;
  return [(v[0] * Math.cos(b) + z1 * Math.sin(b)) * scale, y1 * scale, (-v[0] * Math.sin(b) + z1 * Math.cos(b)) * scale];
}

/** Place a model with the centre of its footprint at `at` (x, underside y, z). proxy: 'solid' | 'collide'. */
function place(id, at, yaw = 0, o = {}) {
  const m = MODEL[id];
  const rx = o.rx ?? 0;
  const scale = o.scale ?? 1;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const x of [m.min[0], m.max[0]]) for (const y of [m.min[1], m.max[1]]) for (const z of [m.min[2], m.max[2]]) {
    const w = xform([x, y, z], 0, rx, scale);
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[k]); hi[k] = Math.max(hi[k], w[k]); }
  }
  const centre = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
  const a = (yaw * Math.PI) / 180;
  const off = [centre[0] * Math.cos(a) + centre[2] * Math.sin(a), centre[1], -centre[0] * Math.sin(a) + centre[2] * Math.cos(a)];
  const origin = [at[0] - off[0], at[1] - off[1], at[2] - off[2]];
  models.push({ id, p: origin.map(r3), yaw, rx, scale, emissive: o.emissive ?? 0, shadow: !!o.proxy || !!o.shadow });
  const size = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  if (o.proxy) box(`${id} (proxy)`, [at[0], at[1] + size[1] / 2, at[2]], size, o.proxy === 'solid' ? 'proxy' : 'none', { faces: [], collide: true, yaw });
  return { top: at[1] + size[1] };
}
const mount = (id, origin, yaw = 0) => models.push({ id, p: origin.map(r3), yaw, rx: 0, scale: 1, emissive: 0, shadow: false });

// ---------------------------------------------------------------- room kit
/**
 * A rectangular room. `open` lists gaps in its walls:
 *   { side: 'N'|'S'|'E'|'W', at: centre along the wall, w: width, h: top of the gap, sill: bottom of the gap (windows) }
 * Sides: N = +z, S = -z, E = +x, W = -x.
 */
function room(name, x0, x1, z0, z1, open = [], o = {}) {
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  box(`${name} floor`, [cx, -0.1, cz], [x1 - x0 + 2 * T, 0.2, z1 - z0 + 2 * T], o.floor ?? 'floor', { faces: ['py'], collide: true });
  box(`${name} ceiling`, [cx, H + 0.1, cz], [x1 - x0 + 2 * T, 0.2, z1 - z0 + 2 * T], 'ceiling', { faces: ['ny'], collide: true });
  const sides = {
    N: { along: 'x', a0: x0, a1: x1, fixed: z1 + T / 2, inner: 'nz', lo: 'nx', hi: 'px' },
    S: { along: 'x', a0: x0, a1: x1, fixed: z0 - T / 2, inner: 'pz', lo: 'nx', hi: 'px' },
    E: { along: 'z', a0: z0, a1: z1, fixed: x1 + T / 2, inner: 'nx', lo: 'nz', hi: 'pz' },
    W: { along: 'z', a0: z0, a1: z1, fixed: x0 - T / 2, inner: 'px', lo: 'nz', hi: 'pz' },
  };
  for (const [side, w] of Object.entries(sides)) {
    const gaps = open.filter((g) => g.side === side).sort((a, b) => a.at - b.at);
    const piece = (a, b, y0, y1, mat, extraFaces = []) => {
      if (b - a < 0.01 || y1 - y0 < 0.01) return;
      const mid = (a + b) / 2;
      const p = w.along === 'x' ? [mid, (y0 + y1) / 2, w.fixed] : [w.fixed, (y0 + y1) / 2, mid];
      const s = w.along === 'x' ? [b - a, y1 - y0, T] : [T, y1 - y0, b - a];
      box(`${name} wall ${side}`, p, s, mat, { faces: [w.inner, ...extraFaces], collide: true });
    };
    const column = (a, b, jambLo, jambHi) => {
      // full-height stretch of wall, split into dado and upper paint
      const jambs = [...(jambLo ? [w.lo] : []), ...(jambHi ? [w.hi] : [])];
      piece(a, b, 0, DADO, 'wallLo', jambs);
      piece(a, b, DADO, H, 'wallHi', jambs);
      // skirting and dado rail on this stretch
      const mid = (a + b) / 2;
      const inset = (w.inner === 'nz' || w.inner === 'nx' ? -1 : 1) * (T / 2 + 0.011);
      for (const [y, hh, tt] of [[0.06, 0.12, 0.02], [DADO + 0.02, 0.045, 0.024]]) {
        const p = w.along === 'x' ? [mid, y, w.fixed + inset] : [w.fixed + inset, y, mid];
        const s = w.along === 'x' ? [b - a, hh, tt] : [tt, hh, b - a];
        box(`${name} trim ${side}`, p, s, 'trim', { faces: [w.inner, 'py', 'ny'] });
      }
    };
    let cursor = w.a0 - T;
    const end = w.a1 + T;
    for (const g of gaps) {
      const g0 = g.at - g.w / 2;
      const g1 = g.at + g.w / 2;
      column(cursor, g0, cursor > w.a0 - T, true);
      const sill = g.sill ?? 0;
      if (sill > 0) piece(g0, g1, 0, Math.min(sill, DADO), 'wallLo', ['py']);
      if (sill > DADO) piece(g0, g1, DADO, sill, 'wallHi', ['py']);
      piece(g0, g1, g.h, H, 'wallHi', ['ny']);
      cursor = g1;
    }
    column(cursor, end, gaps.length > 0, false);
  }
}

/** Door frame trim around a gap in a wall that runs along `axis` at (x, z). */
function doorFrame(x, z, axis, w = DOOR_W, h = DOOR_H) {
  const d = 0.24; // spans both wall skins
  for (const s of [-1, 1]) {
    const p = axis === 'x' ? [x + s * (w / 2 + 0.035), h / 2, z] : [x, h / 2, z + s * (w / 2 + 0.035)];
    box('door frame', p, axis === 'x' ? [0.07, h, d] : [d, h, 0.07], 'trim');
  }
  box('door frame top', [x, h + 0.035, z], axis === 'x' ? [w + 0.14, 0.07, d] : [d, 0.07, w + 0.14], 'trim');
}

/** A hinged door in a wall along x at (x, z). `into`: +1 opens toward +z, -1 toward -z. */
function door(id, x, z, into, o = {}) {
  doorFrame(x, z, 'x');
  doors.push({ id, hinge: [r3(x - DOOR_W / 2 + 0.005), 0, z], width: DOOR_W - 0.01, height: DOOR_H, thickness: 0.04, openYawDeg: into > 0 ? -95 : 95, m: 'wood', ...o });
}

/** Window in a wall along x at (x, z): frame, bars, a collision pane and a sky light. `out`: +1 if outside is +z. */
function windowX(x, z, out, w = 1.6) {
  const y = 1.6;
  const hgt = 1.2;
  box('window sill', [x, 1.0, z - out * 0.09], [w + 0.16, 0.04, 0.16], 'trim', { lm: 2 });
  box('mullion v', [x, y, z], [0.045, hgt, 0.05], 'trim', { lm: 2 });
  box('mullion h', [x, y + 0.02, z], [w, 0.045, 0.05], 'trim', { lm: 2 });
  for (const s of [-1, 1]) box('window frame', [x + s * (w / 2 - 0.025), y, z], [0.05, hgt, 0.09], 'trim', { lm: 2 });
  box('window frame t', [x, y + hgt / 2 - 0.025, z], [w, 0.05, 0.09], 'trim', { lm: 2 });
  box('window frame b', [x, y - hgt / 2 + 0.025, z], [w, 0.05, 0.09], 'trim', { lm: 2 });
  box('window blocker (collision only)', [x, y, z], [w, hgt, 0.1], 'none', { faces: [], collide: true });
  lights.push({ type: 'sky', n: 'night sky', c: [x, y, z + out * 0.14], u: [w / 2, 0, 0], v: [0, hgt / 2, 0], nrm: [0, 0, -out], color: '#5d7fb8', radiance: 2.6 });
  return { c: [x, y, z + out * 0.75], size: [w + 2.4, 3], top: '#16223c', bottom: '#4a5f86', intensity: 1.0 };
}

// ---------------------------------------------------------------- the floor plan
const X = { maint: [-11, -7], sw: [-6.8, -1.8], office: [-1.6, 4.4], chief: [4.6, 8.6], rec: [-11, -3], util: [2, 5], alcove: [5.2, 9.2] };
const NZ = [1.2, 5.2]; // north rooms
const D = { maint: -9, sw: -4.3, office: 1.4, chief: 6.6, rec: -7, util: 3.5, alcove: 7.2 };

room('corridor', -11, 11, -1, 1, [
  { side: 'N', at: D.maint, w: DOOR_W, h: DOOR_H }, { side: 'N', at: D.sw, w: DOOR_W, h: DOOR_H },
  { side: 'N', at: D.office, w: DOOR_W, h: DOOR_H }, { side: 'N', at: D.chief, w: DOOR_W, h: DOOR_H },
  { side: 'S', at: D.rec, w: 1.6, h: 2.3 }, { side: 'S', at: D.util, w: DOOR_W, h: DOOR_H }, { side: 'S', at: D.alcove, w: 1.6, h: 2.3 },
  { side: 'S', at: 1.1, w: DOOR_W, h: DOOR_H },
  { side: 'E', at: 0, w: DOOR_W, h: DOOR_H },
]);
room('maintenance', ...X.maint, ...NZ, [{ side: 'S', at: D.maint, w: DOOR_W, h: DOOR_H }]);
room('switchboard', ...X.sw, ...NZ, [{ side: 'S', at: D.sw, w: DOOR_W, h: DOOR_H }]);
room('open office', ...X.office, ...NZ, [{ side: 'S', at: D.office, w: DOOR_W, h: DOOR_H }, { side: 'N', at: 1.4, w: 1.6, h: 2.2, sill: 1.0 }]);
room('chief', ...X.chief, ...NZ, [{ side: 'S', at: D.chief, w: DOOR_W, h: DOOR_H }]);
room('reception', ...X.rec, -6.2, -1.2, [{ side: 'N', at: D.rec, w: 1.6, h: 2.3 }, { side: 'S', at: -7, w: 1.6, h: 2.2, sill: 1.0 }, { side: 'E', at: -2.6, w: DOOR_W, h: DOOR_H }]);
room('utility', ...X.util, -4.2, -1.2, [{ side: 'N', at: D.util, w: DOOR_W, h: DOOR_H }, { side: 'W', at: -3.4, w: DOOR_W, h: DOOR_H }]);
room('alcove', ...X.alcove, -4.2, -1.2, [{ side: 'N', at: D.alcove, w: 1.6, h: 2.3 }]);

// doors (north rooms open inward, away from the corridor)
door('door_maint', D.maint, 1.1, 1);
door('door_switchboard', D.sw, 1.1, 1);
door('door_office', D.office, 1.1, 1);
door('door_chief', D.chief, 1.1, 1, { locked: true });
door('door_utility', D.util, -1.1, -1);
doorFrame(D.rec, -1.1, 'x', 1.6, 2.3);
doorFrame(D.alcove, -1.1, 'x', 1.6, 2.3);
// the stairwell door at the east end: steel, held by a maglock until the power is on
doorFrame(11.1, 0, 'z');
doors.push({ id: 'door_stairs', hinge: [11.1, 0, DOOR_W / 2 - 0.005], width: DOOR_W - 0.01, height: DOOR_H, thickness: 0.05, openYawDeg: 95, m: 'metal', locked: true, baseYawDeg: 90 });
// the way you came in, at the west end: shut behind you
box('service door (shut)', [-11.04, 1.03, 0], [0.04, DOOR_H, DOOR_W], 'metal', { faces: ['px'] });
box('service door frame', [-11.03, DOOR_H + 0.04, 0], [0.06, 0.08, DOOR_W + 0.16], 'trim', { faces: ['px', 'ny'] });

windowX(1.4, NZ[1] + T, 1);
windowX(-7, -6.2 - T, -1);

// ---------------------------------------------------------------- corridor dressing
cyl('corridor pipe', [0, 2.86, 0.8], 0.05, 22, 'rust', { axis: 'x' });
cyl('corridor conduit', [0, 2.9, -0.82], 0.022, 22, 'black', { axis: 'x' });
for (const x of [-8, -2.5, 3, 8.5]) mount('mounted_fluorescent_lights', [x, H - 0.002, 0], 90);
for (const x of [-10.2, 10.3]) {
  box('emergency lamp body', [x, 2.45, -0.93], [0.22, 0.1, 0.07], 'black');
  box('emergency lamp lens', [x, 2.45, -0.885], [0.16, 0.05, 0.012], 'none', { emissive: '#ff2a12', emissiveIntensity: 3 });
  lights.push({ type: 'point', n: 'emergency lamp', p: [x, 2.4, -0.7], color: '#ff2a12', intensity: 0.45, radius: 0.04 });
}
place('korean_fire_extinguisher_01', [-5.6, 0, 0.82], 180);
mount('fire_alarm', [-3.2, 1.5, 0.997], 180);
mount('wall_clock', [8.9, 2.3, -0.997], 0);
box('notice board', [-0.2, 1.55, -0.985], [1.3, 0.9, 0.03], 'wood', { faces: ['pz', 'px', 'nx', 'py', 'ny'] });
box('notice paper', [-0.5, 1.6, -0.966], [0.21, 0.3, 0.004], 'paper', { faces: ['pz'], yaw: 0 });
box('notice paper', [0.15, 1.5, -0.966], [0.3, 0.21, 0.004], 'paper', { faces: ['pz'] });
box('bench', [5.6, 0.22, 0.78], [1.4, 0.44, 0.36], 'wood', { collide: true });

// ---------------------------------------------------------------- maintenance office (fuse 1, the note about the fuses)
const mDesk = place('metal_office_desk', [-9.2, 0, 4.3], 180, { proxy: 'solid' });
place('SchoolChair_01', [-9.2, 0, 3.45], 10, { proxy: 'collide' });
place('worn_metal_rack', [-10.65, 0, 3.2], 90, { proxy: 'collide' });
place('old_military_crate', [-7.75, 0, 2.6], 90, { proxy: 'solid' });
// Gideon's tool chest, and boxes of spares under the power box
place('metal_tool_chest', [-10.75, 0, 4.6], 90, { proxy: 'solid' });
place('cardboard_box_01', [-7.42, 0, 4.82], 12, { proxy: 'collide' });
place('cardboard_box_01', [-7.4, 0.335, 4.84], -9);
mount('power_box_01', [-7.05, 1.45, 4.2], -90);
place('clipboard', [-9.7, mDesk.top - 0.005, 4.2], 20);
box('toolbox', [-10.6, 1.02, 3.2], [0.42, 0.2, 0.2], 'metal', { yaw: 90 });
box('carton', [-10.5, 0.17, 1.75], [0.45, 0.34, 0.36], 'cardboard', { yaw: 14, collide: true });
mount('mounted_fluorescent_lights', [-9, H - 0.002, 3.2], 0);

// ---------------------------------------------------------------- switchboard room (fuse 2, tape T04)
const SWZ = 3.2;
box('switchboard base', [-6.45, 0.45, SWZ], [0.7, 0.9, 2.2], 'metal', { collide: true, faces: ['px', 'py', 'pz', 'nz'] });
box('switchboard key shelf', [-6.22, 0.93, SWZ], [0.34, 0.05, 2.2], 'wood', { lm: 1.5 });
box('switchboard panel', [-6.65, 1.5, SWZ], [0.3, 1.14, 2.2], 'metal', { collide: true, faces: ['px', 'py', 'pz', 'nz'] });
for (let k = 0; k < 3; k++) box(`jack field ${k}`, [-6.492, 1.18 + k * 0.27, SWZ], [0.016, 0.15, 2.0], 'black', { faces: ['px'] });
for (let k = 0; k < 3; k++) for (let j = 0; j < 9; j++) cyl('jack', [-6.48, 1.18 + k * 0.27, SWZ - 0.88 + j * 0.22], 0.012, 0.012, 'brass', { axis: 'x' });
box('standby indicator', [-6.485, 1.96, SWZ], [0.02, 0.035, 0.035], 'none', { emissive: '#ff4326', emissiveIntensity: 4 });
lights.push({ type: 'point', n: 'standby indicator', p: [-6.4, 1.96, SWZ], color: '#ff3a20', intensity: 0.06, radius: 0.01 });
place('metal_stool_01', [-5.6, 0, SWZ + 0.2], 20, { proxy: 'collide' });
const sDesk = place('metal_office_desk', [-3.3, 0, 4.4], 180, { proxy: 'solid' });
place('vintage_radio_transceiver', [-3.0, sDesk.top - 0.005, 4.5], 172);
place('desk_lamp_arm_01', [-4.0, sDesk.top - 0.005, 4.55], 20, { shadow: true });
place('SchoolChair_01', [-3.3, 0, 3.55], -12, { proxy: 'collide' });
place('painted_wooden_cabinet', [-2.15, 0, 2.4], -90, { proxy: 'solid' });
mount('mounted_fluorescent_lights', [-4.3, H - 0.002, 3.2], 0);

// ---------------------------------------------------------------- open office (tape T05, notes)
const oDesks = [];
for (const [x, z, yaw] of [[-0.2, 4.2, 180], [2.9, 4.2, 180], [3.3, 2.3, 0]]) {
  oDesks.push({ x, z, top: place('metal_office_desk', [x, 0, z], yaw, { proxy: 'solid' }).top });
  place('SchoolChair_01', [x + (yaw ? 0.1 : -0.1), 0, z + (yaw ? -0.85 : 0.85)], yaw ? 8 : 172, { proxy: 'collide' });
}
place('worn_metal_rack', [-1.25, 0, 2.4], 90, { proxy: 'collide' });
place('office_notepads', [2.9, oDesks[1].top - 0.004, 4.25], 180, { scale: 0.7 });
place('portable_cassette_player', [-0.5, oDesks[0].top - 0.005, 4.0], 28, { rx: -90 });
for (let k = 0; k < 9; k++) box('radiator fin', [0.75 + k * 0.13, 0.46, 5.08], [0.05, 0.6, 0.11], 'metal');
box('radiator (collision only)', [1.4, 0.4, 5.08], [1.4, 0.8, 0.14], 'none', { faces: [], collide: true });
mount('mounted_fluorescent_lights', [1.4, H - 0.002, 3.2], 0);

// ---------------------------------------------------------------- chief's office (fuse 3, behind the keypad)
const cDesk = place('metal_office_desk', [6.6, 0, 4.3], 180, { proxy: 'solid' });
place('SchoolChair_01', [6.6, 0, 3.45], -6, { proxy: 'collide' });
place('painted_wooden_cabinet', [8.25, 0, 3.0], -90, { proxy: 'solid' });
place('drawer_cabinet', [4.9, 0, 4.3], 90, { proxy: 'solid' });
place('desk_lamp_arm_01', [5.9, cDesk.top - 0.005, 4.5], 30, { shadow: true });
box('shelf board', [4.85, 1.6, 3.4], [0.28, 0.03, 1.6], 'wood', { lm: 1.5 });
['cardboard', 'green', 'cardboard', 'cream', 'cardboard', 'cardboard'].forEach((m, k) => box(`tape box ${k}`, [4.85, 1.752, 2.8 + k * 0.073], [0.26, 0.27, 0.062], m, { lm: 1.5 }));
mount('mounted_fluorescent_lights', [6.6, H - 0.002, 3.2], 0);

// ---------------------------------------------------------------- reception (tape T02, visitor log, the brass plaque)
box('reception counter', [-7, 0.55, -3.9], [3.2, 1.1, 0.6], 'wood', { collide: true });
box('reception counter top', [-7, 1.115, -3.9], [3.36, 0.035, 0.72], 'wood', { lm: 1.5 });
place('SchoolChair_01', [-7.3, 0, -4.8], 180, { proxy: 'collide' });
place('painted_wooden_cabinet', [-10.6, 0, -4.6], 90, { proxy: 'solid' });
box('waiting bench', [-4.2, 0.22, -2.0], [1.6, 0.44, 0.4], 'wood', { collide: true });
box('brass plaque', [-10.985, 1.6, -2.6], [0.016, 0.3, 0.46], 'brass', { faces: ['px'] });
place('worn_metal_rack', [-3.4, 0, -5.4], -90, { proxy: 'collide' });
mount('mounted_fluorescent_lights', [-7, H - 0.002, -3.4], 0);

// ---------------------------------------------------------------- utility closet (the fuse box)
mount('power_box_01', [3.5, 1.45, -4.145], 0);
cyl('utility pipe', [2.2, 1.5, -4.05], 0.045, 3, 'rust');
cyl('utility pipe', [2.4, 1.5, -4.05], 0.03, 3, 'rust');
box('utility shelf', [4.7, 1.1, -2.8], [0.5, 0.04, 1.8], 'wood', { collide: false });
box('utility shelf legs', [4.7, 0.55, -2.8], [0.46, 1.1, 1.7], 'none', { faces: [], collide: true });
box('carton', [4.7, 1.29, -3.2], [0.4, 0.34, 0.36], 'cardboard', { yaw: 8 });
box('carton', [4.7, 1.24, -2.4], [0.36, 0.24, 0.3], 'cardboard', { yaw: -17 });

// ---------------------------------------------------------------- locker alcove (three places to hide)
const lockers = [];
for (let k = 0; k < 3; k++) {
  const x = 6.0 + k * 1.2;
  const z = -3.9;
  box(`locker ${k}`, [x, 0.95, z], [0.9, 1.9, 0.58], 'metal', { collide: true });
  box('locker door gap', [x, 0.95, z + 0.294], [0.012, 1.84, 0.008], 'black', { faces: ['pz'] });
  for (let v = 0; v < 5; v++) box('locker vent', [x, 1.6 + v * 0.035, z + 0.294], [0.5, 0.012, 0.008], 'black', { faces: ['pz'] });
  cyl('locker handle', [x + 0.3, 1.0, z + 0.3], 0.012, 0.05, 'brass', { axis: 'z', lm: 2 });
  lockers.push({ id: `locker_${k}`, kind: 'locker', at: [x, 1.25, z + 0.34], eye: [x, 1.52, z + 0.06], yawDeg: 180, exit: [x, 0.05, z + 0.85] });
}
box('alcove bench', [9.02, 0.22, -2.1], [0.36, 0.44, 1.2], 'wood', { collide: true });

// ---------------------------------------------------------------- the staff room: a way round
// Between reception and the utility closet, with a door to each and one to the corridor: you can go
// in at one door and out at another, which is how you lose it.
room('staff room', -2.8, 1.8, -6.2, -1.2, [
  { side: 'N', at: 1.1, w: DOOR_W, h: DOOR_H },
  { side: 'W', at: -2.6, w: DOOR_W, h: DOOR_H },
  { side: 'E', at: -3.4, w: DOOR_W, h: DOOR_H },
]);
/** A hinged door in a wall along z at (x, z). `into`: +1 opens toward +x, -1 toward -x. */
function doorZ(id, x, z, into, o = {}) {
  doorFrame(x, z, 'z');
  doors.push({ id, hinge: [r3(x), 0, r3(z + DOOR_W / 2 - 0.005)], width: DOOR_W - 0.01, height: DOOR_H, thickness: 0.04, openYawDeg: into > 0 ? 95 : -95, m: 'wood', baseYawDeg: 90, ...o });
}
door('door_staff', 1.1, -1.1, -1);
doorZ('door_staff_rec', -2.9, -2.6, 1);
doorZ('door_staff_util', 1.9, -3.4, -1);

// the table they ate at, a kitchen counter, the fridge humming on the battery circuit
box('staff table', [-0.6, 0.74, -3.9], [1.4, 0.05, 0.8], 'wood', { collide: true });
for (const [dx, dz] of [[-0.62, -0.34], [0.62, -0.34], [-0.62, 0.34], [0.62, 0.34]]) box('table leg', [-0.6 + dx, 0.36, -3.9 + dz], [0.05, 0.72, 0.05], 'metal');
place('SchoolChair_01', [-1.0, 0, -3.2], 175, { proxy: 'collide' });
place('SchoolChair_01', [-0.95, 0, -4.7], 10, { proxy: 'collide' });
place('SchoolChair_01', [0.45, 0, -3.5], -100, { proxy: 'collide' });
place('clipboard', [-0.4, 0.765, -3.85], 40);
box('kitchen counter', [-1.4, 0.45, -5.88], [2.4, 0.9, 0.6], 'wood', { collide: true });
box('counter top', [-1.4, 0.915, -5.88], [2.44, 0.03, 0.64], 'cream');
place('vintage_electric_kettle', [-2.0, 0.93, -5.9], 20);
place('vintage_radio_transceiver', [-0.9, 0.93, -5.95], 0);
box('sink', [-1.5, 0.9, -5.85], [0.5, 0.04, 0.4], 'metal');
box('fridge', [1.4, 0.85, -5.85], [0.6, 1.7, 0.6], 'cream', { collide: true });
box('fridge seam', [1.4, 1.2, -5.546], [0.58, 0.008, 0.006], 'black');
box('fridge lamp', [1.62, 1.55, -5.548], [0.02, 0.02, 0.004], 'none', { emissive: '#7dff9a', emissiveIntensity: 2 });
box('tv cabinet', [1.55, 0.35, -4.7], [0.45, 0.7, 0.9], 'wood', { collide: true });
place('television_02', [1.55, 0.7, -4.7], -90);
box('staff sofa', [-2.45, 0.22, -4.6], [0.6, 0.44, 1.6], 'green', { collide: true });
box('staff sofa back', [-2.68, 0.6, -4.6], [0.15, 0.6, 1.6], 'green', { collide: true });
box('rota', [-0.3, 1.6, -1.25], [0.6, 0.42, 0.01], 'paper', { faces: ['nz'] });
box('emergency lamp body', [-1.5, 2.45, -1.27], [0.22, 0.1, 0.07], 'black');
box('emergency lamp lens', [-1.5, 2.45, -1.315], [0.16, 0.05, 0.012], 'none', { emissive: '#ff2a12', emissiveIntensity: 3 });
lights.push({ type: 'point', n: 'emergency lamp', p: [-1.5, 2.4, -1.5], color: '#ff2a12', intensity: 0.3, radius: 0.04 });
mount('mounted_fluorescent_lights', [-0.5, H - 0.002, -3.7], 0);
// the tall cupboard by the fridge: room inside for one
box('staff cupboard', [0.35, 0.95, -5.91], [0.9, 1.9, 0.58], 'metal', { collide: true });
box('cupboard door gap', [0.35, 0.95, -5.616], [0.012, 1.84, 0.008], 'black', { faces: ['pz'] });
lockers.push({ id: 'cupboard_staff', kind: 'locker', at: [0.35, 1.25, -5.57], eye: [0.35, 1.52, -5.85], yawDeg: 180, exit: [0.35, 0.05, -5.06] });

// one dim floodlight through the office window is the only strong light until the power is on
lights.unshift({ type: 'sun', n: 'yard floodlight through the office window', dir: [0.3, -0.55, -0.78], color: '#9fbcff', irradiance: 2.4, spreadDeg: 1.2 });

const room1 = {
  id: 'ch1',
  name: 'Chapter 1: Reception and Offices',
  blender: true,
  modelTriangles: 3600, // 41 furniture models in this level: each is simplified harder than in the single-room test
  spawn: { x: -10.2, y: 0.05, z: 0, yawDeg: -90 },
  reverb: 'corridor',
  surface: 'lino',
  atlas: { texelsPerMeter: 16, padding: 1, inset: 0.012 },
  materials: {
    wallHi: { tex: 'painted_plaster_wall', scale: 2.2, tint: '#c3cdbd' },
    wallLo: { tex: 'painted_plaster_wall', scale: 2.2, tint: '#5d7263' },
    ceiling: { tex: 'painted_plaster_wall', scale: 3.0, tint: '#cfcfc6' },
    floor: { tex: 'old_linoleum_flooring_01', scale: 2.0, tint: '#7d8f96' },
    wood: { tex: 'wood_table_worn', scale: 1.4, tint: '#cdbfb2' },
    metal: { tex: 'green_metal_rust', scale: 1.0, tint: '#c9d2cb' },
    rust: { tex: 'rusty_metal_02', scale: 0.9, tint: '#b0a69e' },
    trim: { color: '#3a463e', roughness: 0.55 },
    black: { color: '#0e0e10', roughness: 0.62 },
    brass: { color: '#8a6f3a', roughness: 0.4 },
    cardboard: { color: '#7a6248', roughness: 0.92 },
    paper: { color: '#b4ad9a', roughness: 0.95 },
    cream: { color: '#a69d84', roughness: 0.7 },
    green: { color: '#22392b', roughness: 0.8 },
  },
  lights,
  // the two red emergency lamps also exist as real-time lights, so the creature is a silhouette against them
  dynLights: [
    { type: 'point', p: [-10.0, 2.3, -0.55], color: '#ff2a12', intensity: 4, distance: 6.5 },
    { type: 'point', p: [10.1, 2.3, -0.55], color: '#ff2a12', intensity: 4, distance: 6.5 },
  ],
  bake: { emax: 16, directSamples: 4, skySamples: 16, gatherSamples: 40, bounces: 2, bounceBoost: 1.5, ambient: { color: '#7f96bd', irradiance: 0.14, aoDistance: 1.4 } },
  fx: {
    fog: { color: '#04060a', density: 0.06 },
    exposure: 1.2,
    probe: [0, 1.6, 0],
    dynamicAmbient: [0.035, 0.045, 0.07],
    // what the windows look out on (src/world/Exterior.ts); the old painted cards are gone
    skyCards: [],
    exterior: {
      windows: [
        { c: [1.4, 1.6, NZ[1] + T], out: 1, size: [1.6, 1.2] },
        { c: [-7, 1.6, -6.2 - T], out: -1, size: [1.6, 1.2] },
      ],
      // the yard floodlight sits where the baked "floodlight through the office window" comes from
      lamp: { at: [-3, 8.5, 17], aim: [0.5, -0.35, 8.5] },
      mast: [6, 0, 42],
      road: { x: -7, gateZ: -34 },
    },
    dust: null,
  },
  prims,
  models,
  // Rooms for visibility: furniture in a room is only drawn when the player could see into it.
  // `via` is the door between the room and the corridor (null = open archway).
  zones: [
    { id: 'corridor', min: [-11.2, -1.2], max: [11.2, 1.2], via: null },
    { id: 'maintenance', min: [X.maint[0], NZ[0] - 0.2], max: [X.maint[1], NZ[1]], via: 'door_maint' },
    { id: 'switchboard', min: [X.sw[0], NZ[0] - 0.2], max: [X.sw[1], NZ[1]], via: 'door_switchboard' },
    { id: 'office', min: [X.office[0], NZ[0] - 0.2], max: [X.office[1], NZ[1]], via: 'door_office' },
    { id: 'chief', min: [X.chief[0], NZ[0] - 0.2], max: [X.chief[1], NZ[1]], via: 'door_chief' },
    { id: 'reception', min: [X.rec[0], -6.2], max: [X.rec[1], -1.0], via: null },
    { id: 'utility', min: [X.util[0], -4.2], max: [X.util[1], -1.0], via: 'door_utility' },
    { id: 'alcove', min: [X.alcove[0], -4.2], max: [X.alcove[1], -1.0], via: null },
    { id: 'staff', min: [-2.8, -6.2], max: [1.8, -1.0], via: 'door_staff', links: [{ to: 'reception', door: 'door_staff_rec' }, { to: 'utility', door: 'door_staff_util' }] },
  ],
  entities: {
    doors,
    hidingSpots: lockers,
    pickups: [
      { id: 'fuse_5a', item: 'fuse5', p: [-8.7, mDesk.top + 0.014, 4.15], shape: 'fuse' },
      { id: 'fuse_15a', item: 'fuse15', p: [-6.2, 0.972, SWZ + 0.6], shape: 'fuse' },
      { id: 'fuse_30a', item: 'fuse30', p: [6.9, cDesk.top + 0.014, 4.2], shape: 'fuse' },
      { id: 'tape_T02', item: 'tape:T02', p: [-6.2, 1.148, -3.85], shape: 'tape' },
      { id: 'tape_T04', item: 'tape:T04', p: [-3.7, sDesk.top + 0.012, 4.2], shape: 'tape' },
      { id: 'tape_T05', item: 'tape:T05', p: [0.3, oDesks[0].top + 0.012, 4.3], shape: 'tape' },
      { id: 'tape_T03', item: 'tape:T03', p: [6.2, cDesk.top + 0.012, 4.15], shape: 'tape' },
    ],
    readables: [
      { id: 'N03', kind: 'note', at: [-7.75, 1.137, -3.9], size: [0.3, 0.21], yawDeg: 8 },
      { id: 'N05', kind: 'note', at: [-9.9, mDesk.top + 0.004, 4.45], size: [0.15, 0.21], yawDeg: 160 },
      { id: 'N07', kind: 'note', at: [3.2, oDesks[2].top + 0.004, 2.15], size: [0.1, 0.1], yawDeg: 200 },
      { id: 'plaque', kind: 'plaque', at: [-10.97, 1.6, -2.6], size: [0.46, 0.3], wall: true },
    ],
    // signs, the evacuation plan and writing on the walls: textures from tools/textures/make_paper.ps1,
    // hung at run time (not baked). A plane faces +z turned by yawDeg; `decal` ones are see-through.
    dressing: [
      // name plates beside each door, at eye height
      { tex: 'sign_maint', at: [D.maint - 0.8, 1.55, 0.994], yawDeg: 180, size: [0.36, 0.09] },
      { tex: 'sign_switch', at: [D.sw - 0.8, 1.55, 0.994], yawDeg: 180, size: [0.36, 0.09] },
      { tex: 'sign_office', at: [D.office - 0.8, 1.55, 0.994], yawDeg: 180, size: [0.36, 0.09] },
      { tex: 'sign_chief', at: [D.chief - 0.8, 1.55, 0.994], yawDeg: 180, size: [0.36, 0.09] },
      { tex: 'sign_utility', at: [D.util - 0.8, 1.55, -0.994], yawDeg: 0, size: [0.36, 0.09] },
      { tex: 'sign_reception', at: [D.rec, 2.38, -0.994], yawDeg: 0, size: [0.6, 0.15] },
      { tex: 'sign_lockers', at: [D.alcove, 2.38, -0.994], yawDeg: 0, size: [0.6, 0.15] },
      { tex: 'sign_stairs', at: [10.99, 2.32, 0], yawDeg: -90, size: [0.6, 0.15] },
      // where you are, by the door you came in through
      { tex: 'floorplan', at: [-9.6, 1.5, -0.993], yawDeg: 0, size: [0.42, 0.3] },
      // Toby's warnings, in marker
      { tex: 'wall_ithears', at: [9.55, 1.45, 0.995], yawDeg: 180, size: [1.1, 0.5], decal: true },
      { tex: 'wall_dontanswer', at: [9.19, 1.6, -2.65], yawDeg: -90, size: [0.85, 0.6], decal: true },
      { tex: 'wall_tally', at: [-10.99, 1.35, 2.05], yawDeg: 90, size: [0.55, 0.38], decal: true },
      { tex: 'wall_saynothing', at: [-5.0, 1.65, -6.19], yawDeg: 0, size: [0.9, 0.36], decal: true },
    ],
    // named places that cinematics look at and play sounds from
    points: { titleCamera: [1.9, 0, 1.75], serviceDoor: [-11, 1.3, 0], corridorWest: [-10.3, 1.6, 0], corridorEast: [10.3, 1.6, 0], chiefDoorway: [6.6, 1.6, 0.6], radio: [-3.0, 1.0, 4.5] },
    // after the power comes on, stepping out into this stretch of corridor is when it is first seen
    sightingZone: { min: [1.4, -0.95], max: [5.6, 0.95] },
    keypads: [{ id: 'keypad_chief', at: [D.chief + 0.72, 1.3, 0.985], code: '1403', unlocks: 'door_chief' }],
    // the radio on the staff room counter: switch it on to send it the wrong way
    radios: [{ id: 'radio_staff', at: [-0.9, 1.15, -5.9] }],
    fuseBox: { id: 'fusebox', at: [3.5, 1.45, -3.95], needs: ['fuse5', 'fuse15', 'fuse30'], unlocks: 'door_stairs' },
    exit: { id: 'stairwell', min: [11.3, 0, -1], max: [13, 3, 1] },
    checkpoints: [
      { id: 'cp_start', min: [-11, 0, -1], max: [-9.5, 3, 1], spawn: { x: -10.2, y: 0.05, z: 0, yawDeg: -90 } },
      { id: 'cp_reception', min: [-11, 0, -6.2], max: [-3, 3, -1.3], spawn: { x: -7, y: 0.05, z: -2.0, yawDeg: 180 } },
      { id: 'cp_office', min: [-1.6, 0, 1.3], max: [4.4, 3, 5.2], spawn: { x: 1.4, y: 0.05, z: 1.9, yawDeg: 180 } },
      { id: 'cp_utility', min: [2, 0, -4.2], max: [5, 3, -1.3], spawn: { x: 3.5, y: 0.05, z: -1.9, yawDeg: 180 } },
    ],
    listener: {
      spawn: [-10.3, 0],
      patrol: [[-6, 0], [-4.3, 2.4], [-1, 0], [1.4, 2.6], [4, 0], [7.2, -2.2], [10, 0], [3.5, 0], [-7, -2.4], [-0.6, -2.6], [0.9, -5.0], [3.4, -2.6]],
      nav: { minX: -11.6, maxX: 11.6, minZ: -6.6, maxZ: 5.6 },
      wakeOn: 'power',
    },
    apparitions: [
      { p: [10.4, 0, 0], yawDeg: 90 },
      { p: [-10.4, 0, 0.2], yawDeg: -90 },
      { p: [1.4, 0.35, 5.9], yawDeg: 180 },
      { p: [-10.3, 0, -5.6], yawDeg: -45 },
    ],
    soundSpots: {
      far: [[14, 1.4, 0], [-14, 1.4, 0], [0, 1.4, 9], [6, 1.4, -8]],
      above: [[-6, 4.2, 0], [6, 4.2, 0.5]],
      knock: [[11.2, 1.3, 0], [-11.1, 1.3, 0], [7.2, 1.2, -4.2]],
      radio: [-3.0, 1.0, 4.5],
    },
  },
};

writeFileSync(new URL('../../src/data/levels/ch1.json', import.meta.url), JSON.stringify(room1, null, 1));
console.log(`ch1.json: ${prims.length} primitives, ${models.length} models, ${doors.length} doors, ${lights.length} baked lights`);
