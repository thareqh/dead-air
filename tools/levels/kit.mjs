// The level kit: rooms, doors, windows and furniture placement, shared by the level generators.
// (Extracted from gen-ch1.mjs, which keeps its own copy so Chapter 1 regenerates exactly as baked.)
// Usage: import { kit } from './kit.mjs'; const K = kit(); K.room(...); ... K.prims, K.models, K.lights, K.doors

export function kit(opts = {}) {
  const prims = [];
  const models = [];
  const lights = [];
  const doors = [];
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const box = (n, p, s, m, o = {}) => prims.push({ t: 'box', n, p: p.map(r3), s: s.map(r3), m, ...o });
  const cyl = (n, p, r, h, m, o = {}) => prims.push({ t: 'cyl', n, p: p.map(r3), r, h, m, ...o });

  const H = opts.ceiling ?? 3; // ceiling height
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
    // authored ten times too large: place it with scale 0.1
    steel_frame_shelves_01: { min: [-5.487, -0.011, -2.511], max: [5.487, 21.394, 2.511] },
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
   * `o` may name the room's own surfaces: floor, ceiling, wallLo, wallHi (material keys).
   */
  function room(name, x0, x1, z0, z1, open = [], o = {}) {
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    box(`${name} floor`, [cx, -0.1, cz], [x1 - x0 + 2 * T, 0.2, z1 - z0 + 2 * T], o.floor ?? 'floor', { faces: ['py'], collide: true });
    box(`${name} ceiling`, [cx, H + 0.1, cz], [x1 - x0 + 2 * T, 0.2, z1 - z0 + 2 * T], o.ceiling ?? 'ceiling', { faces: ['ny'], collide: true });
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
        piece(a, b, 0, DADO, o.wallLo ?? 'wallLo', jambs);
        piece(a, b, DADO, H, o.wallHi ?? 'wallHi', jambs);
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
        if (sill > 0) piece(g0, g1, 0, Math.min(sill, DADO), o.wallLo ?? 'wallLo', ['py']);
        if (sill > DADO) piece(g0, g1, DADO, sill, o.wallHi ?? 'wallHi', ['py']);
        piece(g0, g1, g.h, H, o.wallHi ?? 'wallHi', ['ny']);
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


  /** A hinged door in a wall along z at (x, z). `into`: +1 opens toward +x, -1 toward -x. */
  function doorZ(id, x, z, into, o = {}) {
    doorFrame(x, z, 'z');
    doors.push({ id, hinge: [r3(x), 0, r3(z + DOOR_W / 2 - 0.005)], width: DOOR_W - 0.01, height: DOOR_H, thickness: 0.05, openYawDeg: into > 0 ? 95 : -95, m: 'metal', baseYawDeg: 90, ...o });
  }

  return { prims, models, lights, doors, r3, box, cyl, place, mount, room, doorFrame, door, doorZ, windowX, MODEL, H, DADO, T, DOOR_W, DOOR_H };
}
