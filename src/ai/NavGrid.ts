/**
 * Walkable grid for one level, built from the level's solid boxes.
 *
 * It answers two questions: "how does the Listener get from A to B" and "how
 * far is it from A to B on foot". The second is what makes walls muffle
 * sound: noise is attenuated by path distance, not straight-line distance.
 *
 * A uniform grid is used instead of a polygon navmesh because these levels
 * are small, axis-aligned interiors on a 0.5 m plan; it is exact enough,
 * trivially correct, and has no build step. Pure logic, unit tested.
 */

export interface NavBox {
  /** centre */
  p: number[];
  /** full size */
  s: number[];
  yaw?: number;
}

export interface NavBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface NavPoint {
  x: number;
  z: number;
}

const SQRT2 = Math.SQRT2;

export class NavGrid {
  readonly cols: number;
  readonly rows: number;
  /** 1 = blocked */
  readonly blocked: Uint8Array;
  private readonly g: Float32Array;
  private readonly from: Int32Array;
  private readonly closed: Uint8Array;
  private readonly heap: number[] = [];
  private readonly f: Float32Array;

  constructor(
    readonly bounds: NavBounds,
    readonly cell: number,
    boxes: NavBox[],
    /** how far the walker's body extends from its centre */
    agentRadius: number,
    /** boxes entirely above or below this band do not block (floors, ceilings, shelves overhead) */
    bandY: [number, number] = [0.15, 1.7],
  ) {
    this.cols = Math.ceil((bounds.maxX - bounds.minX) / cell);
    this.rows = Math.ceil((bounds.maxZ - bounds.minZ) / cell);
    const n = this.cols * this.rows;
    this.blocked = new Uint8Array(n);
    this.g = new Float32Array(n);
    this.f = new Float32Array(n);
    this.from = new Int32Array(n);
    this.closed = new Uint8Array(n);

    for (const b of boxes) {
      const hy = (b.s[1] ?? 0) / 2;
      const cy = b.p[1] ?? 0;
      if (cy + hy < bandY[0] || cy - hy > bandY[1]) continue;
      const hx = (b.s[0] ?? 0) / 2 + agentRadius;
      const hz = (b.s[2] ?? 0) / 2 + agentRadius;
      const a = ((b.yaw ?? 0) * Math.PI) / 180;
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      const reach = Math.hypot(hx, hz);
      const c0 = Math.max(0, Math.floor(((b.p[0] ?? 0) - reach - bounds.minX) / cell));
      const c1 = Math.min(this.cols - 1, Math.floor(((b.p[0] ?? 0) + reach - bounds.minX) / cell));
      const r0 = Math.max(0, Math.floor(((b.p[2] ?? 0) - reach - bounds.minZ) / cell));
      const r1 = Math.min(this.rows - 1, Math.floor(((b.p[2] ?? 0) + reach - bounds.minZ) / cell));
      for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) {
          const dx = bounds.minX + (c + 0.5) * cell - (b.p[0] ?? 0);
          const dz = bounds.minZ + (r + 0.5) * cell - (b.p[2] ?? 0);
          // into the box's own frame (inverse yaw)
          const lx = dx * cs - dz * sn;
          const lz = dx * sn + dz * cs;
          if (Math.abs(lx) <= hx && Math.abs(lz) <= hz) this.blocked[r * this.cols + c] = 1;
        }
    }
  }

  /** Block or unblock every cell whose centre lies in a rectangle (a locked door, a barricade). */
  setRegion(minX: number, maxX: number, minZ: number, maxZ: number, blocked: boolean): void {
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++) {
        const x = this.bounds.minX + (c + 0.5) * this.cell;
        const z = this.bounds.minZ + (r + 0.5) * this.cell;
        if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) this.blocked[r * this.cols + c] = blocked ? 1 : 0;
      }
  }

  index(x: number, z: number): number {
    const c = Math.floor((x - this.bounds.minX) / this.cell);
    const r = Math.floor((z - this.bounds.minZ) / this.cell);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return -1;
    return r * this.cols + c;
  }

  isWalkable(x: number, z: number): boolean {
    const i = this.index(x, z);
    return i >= 0 && this.blocked[i] === 0;
  }

  centre(i: number): NavPoint {
    return { x: this.bounds.minX + ((i % this.cols) + 0.5) * this.cell, z: this.bounds.minZ + (Math.floor(i / this.cols) + 0.5) * this.cell };
  }

  /** Nearest walkable cell to a point (the point itself may be inside furniture). */
  nearestWalkable(x: number, z: number, maxRings = 8): number {
    const c0 = Math.min(this.cols - 1, Math.max(0, Math.floor((x - this.bounds.minX) / this.cell)));
    const r0 = Math.min(this.rows - 1, Math.max(0, Math.floor((z - this.bounds.minZ) / this.cell)));
    let best = -1;
    let bestD = Infinity;
    for (let ring = 0; ring <= maxRings && best < 0; ring++) {
      for (let r = r0 - ring; r <= r0 + ring; r++)
        for (let c = c0 - ring; c <= c0 + ring; c++) {
          if (r < 0 || c < 0 || r >= this.rows || c >= this.cols) continue;
          if (Math.max(Math.abs(r - r0), Math.abs(c - c0)) !== ring) continue;
          const i = r * this.cols + c;
          if (this.blocked[i]) continue;
          const p = this.centre(i);
          const d = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
    }
    return best;
  }

  /** True if a straight walk between two points stays on walkable cells. */
  lineClear(ax: number, az: number, bx: number, bz: number): boolean {
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(dist / (this.cell * 0.5)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (!this.isWalkable(ax + (bx - ax) * t, az + (bz - az) * t)) return false;
    }
    return true;
  }

  /**
   * A* over the grid (8 directions, no cutting corners), then straightened.
   * Returns waypoints from just after the start to the goal, or null if unreachable.
   */
  findPath(ax: number, az: number, bx: number, bz: number): NavPoint[] | null {
    const start = this.nearestWalkable(ax, az);
    const goal = this.nearestWalkable(bx, bz);
    if (start < 0 || goal < 0) return null;
    if (start === goal) return this.isWalkable(bx, bz) ? [{ x: bx, z: bz }] : [];
    const { cols, rows, g, f, from, closed, heap } = this;
    g.fill(Infinity);
    closed.fill(0);
    from.fill(-1);
    heap.length = 0;
    const gc = goal % cols;
    const gr = Math.floor(goal / cols);
    const h = (i: number): number => {
      const dc = Math.abs((i % cols) - gc);
      const dr = Math.abs(Math.floor(i / cols) - gr);
      return (Math.max(dc, dr) + (SQRT2 - 1) * Math.min(dc, dr)) * this.cell;
    };
    g[start] = 0;
    f[start] = h(start);
    this.push(start);
    let found = false;
    while (heap.length) {
      const cur = this.pop();
      if (cur === goal) {
        found = true;
        break;
      }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const cc = cur % cols;
      const cr = Math.floor(cur / cols);
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nc = cc + dc;
          const nr = cr + dr;
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
          const ni = nr * cols + nc;
          if (this.blocked[ni] || closed[ni]) continue;
          // a diagonal step needs both side cells free
          if (dr && dc && (this.blocked[cr * cols + nc] || this.blocked[nr * cols + cc])) continue;
          const cost = g[cur]! + (dr && dc ? SQRT2 : 1) * this.cell;
          if (cost < g[ni]!) {
            g[ni] = cost;
            f[ni] = cost + h(ni);
            from[ni] = cur;
            this.push(ni);
          }
        }
    }
    if (!found) return null;
    const cells: NavPoint[] = [];
    for (let i = goal; i !== -1 && i !== start; i = from[i]!) cells.push(this.centre(i));
    cells.reverse();
    if (this.isWalkable(bx, bz)) cells[cells.length - 1] = { x: bx, z: bz };
    // straighten: drop waypoints that can be walked past in a straight line
    const out: NavPoint[] = [];
    let px = ax;
    let pz = az;
    let i = 0;
    while (i < cells.length) {
      let j = cells.length - 1;
      while (j > i && !this.lineClear(px, pz, cells[j]!.x, cells[j]!.z)) j--;
      out.push(cells[j]!);
      px = cells[j]!.x;
      pz = cells[j]!.z;
      i = j + 1;
    }
    return out;
  }

  /** Walking distance in metres, or Infinity when there is no route. */
  pathDistance(ax: number, az: number, bx: number, bz: number): number {
    if (this.lineClear(ax, az, bx, bz)) return Math.hypot(bx - ax, bz - az);
    const path = this.findPath(ax, az, bx, bz);
    if (!path) return Infinity;
    let d = 0;
    let px = ax;
    let pz = az;
    for (const p of path) {
      d += Math.hypot(p.x - px, p.z - pz);
      px = p.x;
      pz = p.z;
    }
    return d;
  }

  // -- binary heap keyed by f
  private push(i: number): void {
    const heap = this.heap;
    heap.push(i);
    let k = heap.length - 1;
    while (k > 0) {
      const parent = (k - 1) >> 1;
      if (this.f[heap[parent]!]! <= this.f[heap[k]!]!) break;
      [heap[parent], heap[k]] = [heap[k]!, heap[parent]!];
      k = parent;
    }
  }

  private pop(): number {
    const heap = this.heap;
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = k * 2 + 1;
        const r = l + 1;
        let m = k;
        if (l < heap.length && this.f[heap[l]!]! < this.f[heap[m]!]!) m = l;
        if (r < heap.length && this.f[heap[r]!]! < this.f[heap[m]!]!) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k]!, heap[m]!];
        k = m;
      }
    }
    return top;
  }
}
