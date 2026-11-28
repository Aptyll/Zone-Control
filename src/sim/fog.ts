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
  private discs = new Map<number, Int16Array>();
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

  /** Offsets (dx, dy pairs) of all cells within radius r (in cells), cached per radius. */
  private disc(rCells: number): Int16Array {
    const key = Math.round(rCells * 4);
    let d = this.discs.get(key);
    if (d) return d;
    const pts: number[] = [];
    const r = key / 4;
    const ri = Math.ceil(r);
    for (let dy = -ri; dy <= ri; dy++) {
      for (let dx = -ri; dx <= ri; dx++) {
        if (dx * dx + dy * dy <= r * r) pts.push(dx, dy);
      }
    }
    d = Int16Array.from(pts);
    this.discs.set(key, d);
    return d;
  }

  private stamp(p: number, x: number, y: number, radius: number): void {
    const vis = this.visible[p];
    const exp = this.explored[p];
    const w = this.w;
    const cx = (x / this.cell) | 0;
    const cy = (y / this.cell) | 0;
    const d = this.disc(radius / this.cell);
    for (let i = 0; i < d.length; i += 2) {
      const x2 = cx + d[i];
      const y2 = cy + d[i + 1];
      if (x2 < 0 || y2 < 0 || x2 >= w || y2 >= w) continue;
      const c = y2 * w + x2;
      vis[c] = 1;
      exp[c] = 1;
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

  isVisible(p: number, x: number, y: number): boolean {
    const cx = (x / this.cell) | 0;
    const cy = (y / this.cell) | 0;
    if (cx < 0 || cy < 0 || cx >= this.w || cy >= this.w) return false;
    return this.visible[p][cy * this.w + cx] === 1;
  }

  isExplored(p: number, x: number, y: number): boolean {
    const cx = (x / this.cell) | 0;
    const cy = (y / this.cell) | 0;
    if (cx < 0 || cy < 0 || cx >= this.w || cy >= this.w) return false;
    return this.explored[p][cy * this.w + cx] === 1;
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
