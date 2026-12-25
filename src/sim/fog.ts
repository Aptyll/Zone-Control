import { MAP, SENSOR, SIGHT_BLOCK, STRUCT_STATS, ST, UNIT_STATS, WATCHTOWER } from '../config';
import type { Structure, Unit } from './entities';
import { sq } from './exact';

/**
 * Per-player fog of war on a coarse grid. "visible" is rebuilt every few ticks from
 * unit and building sight; "explored" only ever grows. Partners see the same things: their entries in
 * `visible`, `explored`, `known` and `sensors` are the same object.
 */
export class Fog {
  readonly w: number;
  readonly cell: number;
  readonly visible: Uint8Array[] = [];
  readonly explored: Uint8Array[] = [];
  /** Structures each player has seen at least once (for remembered ghosts). */
  readonly known: Array<Set<number>> = [];
  /** Players currently holding the watchtower. */
  towerHolders: boolean[];
  /** Completed sensor towers per player, partners' included. */
  readonly sensors: Structure[][] = [];
  /** Spots a script (the tutorial) keeps in view for a player. */
  readonly reveals: Array<{ player: number; x: number; y: number; radius: number }> = [];
  version = 0;
  /** What `stamp` has collected during this update, one bit per cell. Partners share an entry, as above. */
  private readonly bits: Int32Array[] = [];
  private readonly words: number;

  /** `teams` holds the team of each player. */
  constructor(private readonly teams: readonly number[]) {
    this.cell = MAP.fogCell;
    this.w = Math.ceil(MAP.size / this.cell);
    this.words = Math.ceil(this.w / 32);
    this.towerHolders = teams.map(() => false);
    teams.forEach((team, p) => {
      const partner = teams.indexOf(team);
      const first = partner === p;
      this.visible.push(first ? new Uint8Array(this.w * this.w) : this.visible[partner]);
      this.explored.push(first ? new Uint8Array(this.w * this.w) : this.explored[partner]);
      this.known.push(first ? new Set() : this.known[partner]);
      this.sensors.push(first ? [] : this.sensors[partner]);
      this.bits.push(first ? new Int32Array(this.w * this.words) : this.bits[partner]);
    });
  }

  /**
   * Marks every cell whose center lies within `radius` of (x, y). Testing exact positions against
   * cell centers keeps vision mirror-symmetric, so no corner of the map sees farther than another.
   */
  private stamp(p: number, x: number, y: number, radius: number, overVents = false): void {
    const w = this.w;
    const cs = this.cell;
    // half a cell of slack so a target exactly at sight range is seen even if its cell center is not
    const rc = radius / cs + 0.5;
    const r2 = rc * rc;
    const fx = x / cs - 0.5; // position in cell-center coordinates
    const fy = y / cs - 0.5;
    const y0 = Math.max(0, Math.ceil(fy - rc));
    const y1 = Math.min(w - 1, Math.floor(fy + rc));
    const vents = !overVents && ventsMatter(x, y, radius);
    const inside = vents && inCenter(x, y);
    for (let cy = y0; cy <= y1; cy++) {
      const dy2 = sq(cy - fy);
      if (dy2 > r2) continue;
      const half = Math.sqrt(r2 - dy2);
      let a = Math.ceil(fx - half);
      let b = Math.floor(fx + half);
      // the square root may be off by a hair, so the ends are decided by the exact distance
      if (sq(a - 1 - fx) + dy2 <= r2) a--;
      else if (sq(a - fx) + dy2 > r2) a++;
      if (sq(b + 1 - fx) + dy2 <= r2) b++;
      else if (sq(b - fx) + dy2 > r2) b--;
      if (a < 0) a = 0;
      if (b >= w) b = w - 1;
      if (a > b) continue;
      if (!vents) {
        this.mark(p, cy, a, b);
        continue;
      }
      const ty = (cy + 0.5) * cs;
      if (inside) {
        // from the center zone nothing outside it is seen, and everything inside it is
        if (!inCenter(C, ty)) continue;
        while (a <= b && !inCenter((a + 0.5) * cs, C)) a++;
        while (b >= a && !inCenter((b + 0.5) * cs, C)) b--;
        this.mark(p, cy, a, b);
        continue;
      }
      // From outside, the steam hides one unbroken stretch of the row: the center zone and what lies behind it.
      // `m` is the cell of the row that is hidden if any of them is.
      const h = SIGHT_BLOCK.half;
      const oy = y - C;
      let at = C;
      if (Math.abs(ty - C) >= h) at = Math.abs(oy) < h ? (x < C ? Infinity : -Infinity) : x + ((C - x) * (y - ty)) / oy;
      const m = Math.max(a, Math.min(b, Math.round(at / cs - 0.5)));
      if (!ventsBetween(x, y, (m + 0.5) * cs, ty)) {
        this.mark(p, cy, a, b);
        continue;
      }
      let lo = a - 1; // the last cell seen before the hidden stretch
      for (let hi = m; hi - lo > 1;) {
        const mid = (lo + hi) >> 1;
        if (ventsBetween(x, y, (mid + 0.5) * cs, ty)) hi = mid;
        else lo = mid;
      }
      let up = b + 1; // the first one seen after it
      for (let k = m; up - k > 1;) {
        const mid = (up + k) >> 1;
        if (ventsBetween(x, y, (mid + 0.5) * cs, ty)) k = mid;
        else up = mid;
      }
      this.mark(p, cy, a, lo);
      this.mark(p, cy, up, b);
    }
  }

  /** Remembers a run of cells in one row as seen. `flush` writes them out. */
  private mark(p: number, cy: number, a: number, b: number): void {
    if (a > b) return;
    const bits = this.bits[p];
    const row = cy * this.words;
    const wa = a >> 5;
    const wb = b >> 5;
    const first = -1 << (a & 31);
    const last = -1 >>> (31 - (b & 31));
    if (wa === wb) bits[row + wa] |= first & last;
    else {
      bits[row + wa] |= first;
      for (let k = wa + 1; k < wb; k++) bits[row + k] = -1;
      bits[row + wb] |= last;
    }
  }

  /** Writes the runs collected by `stamp` into the grids. */
  private flush(p: number): void {
    const bits = this.bits[p];
    const vis = this.visible[p];
    const exp = this.explored[p];
    const w = this.w;
    const words = this.words;
    for (let cy = 0; cy < w; cy++) {
      for (let k = 0; k < words; k++) {
        const v = bits[cy * words + k];
        if (!v) continue;
        const at = cy * w + k * 32;
        const n = Math.min(32, w - k * 32);
        for (let i = 0; i < n; i++) {
          if (v & (1 << i)) {
            vis[at + i] = 1;
            exp[at + i] = 1;
          }
        }
      }
    }
    bits.fill(0);
  }

  update(units: Unit[], unitHigh: number, structures: Structure[], alive: boolean[]): void {
    this.version++;
    const n = this.teams.length;
    for (let p = 0; p < n; p++) this.visible[p].fill(0);
    const c = MAP.size / 2;
    const tr2 = WATCHTOWER.captureRadius * WATCHTOWER.captureRadius;
    this.towerHolders.fill(false);
    for (let i = 0; i < unitHigh; i++) {
      const u = units[i];
      if (!u.alive) continue;
      this.stamp(u.owner, u.x, u.y, UNIT_STATS[u.type].sight);
      if (sq(u.x - c) + sq(u.y - c) <= tr2) this.towerHolders[u.owner] = true;
    }
    for (const r of this.reveals) this.stamp(r.player, r.x, r.y, r.radius);
    for (const list of this.sensors) list.length = 0;
    for (const s of structures) {
      if (!s.alive) continue;
      this.stamp(s.owner, s.x, s.y, STRUCT_STATS[s.type].sight + s.half);
      if (s.built && s.type === ST.Sensor) this.sensors[s.owner].push(s);
    }
    for (let p = 0; p < n; p++) {
      if (this.towerHolders[p]) this.stamp(p, c, c, WATCHTOWER.visionRadius, true);
    }
    for (let p = 0; p < n; p++) if (this.bits.indexOf(this.bits[p]) === p) this.flush(p);
    // remember structures that are currently in sight
    for (const s of structures) {
      if (!s.alive) continue;
      for (let p = 0; p < n; p++) {
        if (!alive[p] || this.teams[p] === this.teams[s.owner]) continue;
        if (this.footprintVisible(p, s)) this.known[p].add(s.id);
      }
    }
  }

  /**
   * A point exactly on a cell boundary counts as inside both neighboring cells. Map features sit on
   * whole coordinates, so without this a feature is seen one cell sooner from one side of the map.
   */
  private test(grid: Uint8Array, x: number, y: number): boolean {
    const fx = x / this.cell;
    const fy = y / this.cell;
    const cx = fx | 0;
    const cy = fy | 0;
    const w = this.w;
    if (cx >= 0 && cy >= 0 && cx < w && cy < w && grid[cy * w + cx] === 1) return true;
    // this runs thousands of times per tick, and hardly anything stands on a boundary
    if (fx !== cx && fy !== cy) return false;
    const ex = fx === cx && cx > 0;
    const ey = fy === cy && cy > 0;
    return (ex && this.seen(grid, cx - 1, cy)) || (ey && this.seen(grid, cx, cy - 1)) || (ex && ey && this.seen(grid, cx - 1, cy - 1));
  }

  private seen(grid: Uint8Array, cx: number, cy: number): boolean {
    const w = this.w;
    return cx >= 0 && cy >= 0 && cx < w && cy < w && grid[cy * w + cx] === 1;
  }

  isVisible(p: number, x: number, y: number): boolean {
    return this.test(this.visible[p], x, y);
  }

  isExplored(p: number, x: number, y: number): boolean {
    return this.test(this.explored[p], x, y);
  }

  footprintVisible(p: number, s: Structure): boolean {
    const h = s.half;
    return this.isVisible(p, s.x, s.y) || this.isVisible(p, s.x - h, s.y - h) || this.isVisible(p, s.x + h - 0.01, s.y - h) ||
      this.isVisible(p, s.x - h, s.y + h - 0.01) || this.isVisible(p, s.x + h - 0.01, s.y + h - 0.01);
  }

  /** True if one of p's sensor towers detects this position. */
  sensed(p: number, x: number, y: number): boolean {
    const r2 = SENSOR.radius * SENSOR.radius;
    for (const s of this.sensors[p]) if (sq(s.x - x) + sq(s.y - y) <= r2) return true;
    return false;
  }
}

const C = MAP.size / 2;

/** Whether the steam vents around the center zone can hide anything from a viewer here. */
function ventsMatter(x: number, y: number, radius: number): boolean {
  const d = Math.max(Math.abs(x - C), Math.abs(y - C)) - SIGHT_BLOCK.half;
  // standing in the steam: sees both sides
  return Math.abs(d) > SIGHT_BLOCK.width / 2 && Math.abs(d) <= radius;
}

function inCenter(x: number, y: number): boolean {
  return Math.max(Math.abs(x - C), Math.abs(y - C)) < SIGHT_BLOCK.half;
}

/** True if the line from a viewer to a point crosses the square of vents. */
function ventsBetween(x: number, y: number, tx: number, ty: number): boolean {
  const h = SIGHT_BLOCK.half;
  const inside = inCenter(x, y);
  const targetInside = inCenter(tx, ty);
  if (inside || targetInside) return inside !== targetInside;
  // both outside: the line is blocked if it passes through the square. Written out per axis, because this runs
  // for thousands of cells per update and must not create objects.
  let t0 = 0;
  let t1 = 1;
  const ox = x - C;
  const dx = tx - x;
  if (dx === 0) {
    if (Math.abs(ox) >= h) return false;
  } else {
    const a = (-h - ox) / dx;
    const b = (h - ox) / dx;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  const oy = y - C;
  const dy = ty - y;
  if (dy === 0) {
    if (Math.abs(oy) >= h) return false;
  } else {
    const a = (-h - oy) / dy;
    const b = (h - oy) / dy;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  return t0 < t1;
}
