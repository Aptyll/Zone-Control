import { MAP, MAX_PLAYERS, SENSOR, STRUCT_STATS, ST, UNIT_STATS, WATCHTOWER } from '../config';
import type { Structure, Unit } from './entities';

/**
 * Per-player fog of war on a coarse grid. "visible" is rebuilt every few ticks from
 * unit and building sight; "explored" only ever grows.
 */
export class Fog {
  readonly w: number;
  readonly cell: number;
  readonly visible: Uint8Array[] = [];
  readonly explored: Uint8Array[] = [];
  /** Structures each player has seen at least once (for remembered ghosts). */
  readonly known: Array<Set<number>> = [];
  /** Players currently holding the watchtower. */
  towerHolders: boolean[] = [false, false, false, false];
  /** Completed sensor towers per player. */
  sensors: Structure[][] = [[], [], [], []];
  version = 0;

  constructor() {
    this.cell = MAP.fogCell;
    this.w = Math.ceil(MAP.size / this.cell);
    for (let p = 0; p < MAX_PLAYERS; p++) {
      this.visible.push(new Uint8Array(this.w * this.w));
      this.explored.push(new Uint8Array(this.w * this.w));
      this.known.push(new Set());
    }
  }

  /**
   * Marks every cell whose center lies within `radius` of (x, y). Testing exact positions against
   * cell centers keeps vision mirror-symmetric, so no corner of the map sees farther than another.
   */
  private stamp(p: number, x: number, y: number, radius: number): void {
    const vis = this.visible[p];
    const exp = this.explored[p];
    const w = this.w;
    const cs = this.cell;
    // half a cell of slack so a target exactly at sight range is seen even if its cell center is not
    const rc = radius / cs + 0.5;
    const r2 = rc * rc;
    const fx = x / cs - 0.5; // position in cell-center coordinates
    const fy = y / cs - 0.5;
    const x0 = Math.max(0, Math.ceil(fx - rc));
    const x1 = Math.min(w - 1, Math.floor(fx + rc));
    const y0 = Math.max(0, Math.ceil(fy - rc));
    const y1 = Math.min(w - 1, Math.floor(fy + rc));
    for (let cy = y0; cy <= y1; cy++) {
      const dy2 = (cy - fy) ** 2;
      if (dy2 > r2) continue;
      const row = cy * w;
      for (let cx = x0; cx <= x1; cx++) {
        if ((cx - fx) ** 2 + dy2 > r2) continue;
        vis[row + cx] = 1;
        exp[row + cx] = 1;
      }
    }
  }

  update(units: Unit[], unitHigh: number, structures: Structure[], alive: boolean[]): void {
    this.version++;
    for (let p = 0; p < MAX_PLAYERS; p++) this.visible[p].fill(0);
    const c = MAP.size / 2;
    const tr2 = WATCHTOWER.captureRadius * WATCHTOWER.captureRadius;
    this.towerHolders = [false, false, false, false];
    for (let i = 0; i < unitHigh; i++) {
      const u = units[i];
      if (!u.alive) continue;
      this.stamp(u.owner, u.x, u.y, UNIT_STATS[u.type].sight);
      if ((u.x - c) ** 2 + (u.y - c) ** 2 <= tr2) this.towerHolders[u.owner] = true;
    }
    this.sensors = [[], [], [], []];
    for (const s of structures) {
      if (!s.alive) continue;
      this.stamp(s.owner, s.x, s.y, STRUCT_STATS[s.type].sight + s.half);
      if (s.built && s.type === ST.Sensor) this.sensors[s.owner].push(s);
    }
    for (let p = 0; p < MAX_PLAYERS; p++) {
      if (this.towerHolders[p]) this.stamp(p, c, c, WATCHTOWER.visionRadius);
    }
    // remember structures that are currently in sight
    for (const s of structures) {
      if (!s.alive) continue;
      for (let p = 0; p < MAX_PLAYERS; p++) {
        if (!alive[p] || p === s.owner) continue;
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
    const ok = (gx: number, gy: number) => gx >= 0 && gy >= 0 && gx < w && gy < w && grid[gy * w + gx] === 1;
    if (ok(cx, cy)) return true;
    const ex = fx === cx && cx > 0;
    const ey = fy === cy && cy > 0;
    return (ex && ok(cx - 1, cy)) || (ey && ok(cx, cy - 1)) || (ex && ey && ok(cx - 1, cy - 1));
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
    for (const s of this.sensors[p]) if ((s.x - x) ** 2 + (s.y - y) ** 2 <= r2) return true;
    return false;
  }
}
