import { GROUP, MAP } from '../config';
import { hypot } from './exact';

const SQRT2 = Math.SQRT2;
const NX = [1, -1, 0, 0, 1, 1, -1, -1];
const NY = [0, 0, 1, -1, 1, -1, 1, -1];
const LOOKAHEAD = 5;

/** A flow field toward one destination cell, shared by every unit ordered there. */
export class FlowField {
  readonly goal: number;
  readonly version: number;
  readonly cost: Float32Array;
  readonly dirX: Float32Array;
  readonly dirY: Float32Array;
  lastUsed = 0;

  constructor(goal: number, version: number, n: number) {
    this.goal = goal;
    this.version = version;
    this.cost = new Float32Array(n);
    this.dirX = new Float32Array(n);
    this.dirY = new Float32Array(n);
  }
}

/** Min-heap over (priority, id) using typed arrays. */
class Heap {
  private pri: Float32Array;
  private ids: Int32Array;
  size = 0;
  constructor(cap: number) {
    this.pri = new Float32Array(cap);
    this.ids = new Int32Array(cap);
  }
  push(p: number, id: number): void {
    if (this.size >= this.ids.length) {
      const np = new Float32Array(this.ids.length * 2);
      np.set(this.pri);
      const ni = new Int32Array(this.ids.length * 2);
      ni.set(this.ids);
      this.pri = np;
      this.ids = ni;
    }
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.pri[parent] <= p) break;
      this.pri[i] = this.pri[parent];
      this.ids[i] = this.ids[parent];
      i = parent;
    }
    this.pri[i] = p;
    this.ids[i] = id;
  }
  popId(): number {
    const top = this.ids[0];
    const lastP = this.pri[--this.size];
    const lastI = this.ids[this.size];
    let i = 0;
    const n = this.size;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && this.pri[c + 1] < this.pri[c]) c++;
      if (this.pri[c] >= lastP) break;
      this.pri[i] = this.pri[c];
      this.ids[i] = this.ids[c];
      i = c;
    }
    this.pri[i] = lastP;
    this.ids[i] = lastI;
    return top;
  }
  topPri(): number {
    return this.pri[0];
  }
}

export class FlowFieldCache {
  readonly w: number;
  readonly n: number;
  readonly cell: number;
  private cache = new Map<number, FlowField>();
  private heap: Heap;
  private parent: Int32Array;
  private done: Uint8Array;
  private escape: Float32Array;
  private maxEntries = 48;
  private blocked: Uint8Array;
  private version = -1;
  computeCount = 0;

  constructor() {
    this.cell = MAP.flowCell;
    this.w = Math.ceil(MAP.size / this.cell);
    this.n = this.w * this.w;
    this.heap = new Heap(this.n * 2);
    this.parent = new Int32Array(this.n);
    this.done = new Uint8Array(this.n);
    this.escape = new Float32Array(this.n);
    this.sums = new Int32Array((this.w + 1) * (this.w + 1));
    this.blocked = new Uint8Array(this.n);
  }

  /** Tells the cache which cells are blocked. A new version makes every older field stale. */
  setGround(blocked: Uint8Array, version: number): void {
    this.blocked = blocked;
    this.version = version;
    this.sumBlocked(blocked);
  }

  cellOf(x: number, y: number): number {
    let cx = (x / this.cell) | 0;
    let cy = (y / this.cell) | 0;
    if (cx < 0) cx = 0;
    else if (cx >= this.w) cx = this.w - 1;
    if (cy < 0) cy = 0;
    else if (cy >= this.w) cy = this.w - 1;
    return cy * this.w + cx;
  }

  /** Returns a cached field for the destination or computes one. */
  get(x: number, y: number, tick: number): FlowField {
    const { blocked, version } = this;
    let goal = this.cellOf(x, y);
    if (blocked[goal]) goal = this.nearestOpen(goal, blocked);
    const hit = this.cache.get(goal);
    if (hit && hit.version === version) {
      hit.lastUsed = tick;
      return hit;
    }
    const f = this.compute(goal, blocked, version);
    f.lastUsed = tick;
    this.cache.set(goal, f);
    if (this.cache.size > this.maxEntries) this.evict();
    return f;
  }

  private evict(): void {
    let oldestKey = -1;
    let oldest = Infinity;
    for (const [k, f] of this.cache) {
      if (f.lastUsed < oldest) {
        oldest = f.lastUsed;
        oldestKey = k;
      }
    }
    if (oldestKey >= 0) this.cache.delete(oldestKey);
  }

  nearestOpen(start: number, blocked: Uint8Array): number {
    const w = this.w;
    const sx = start % w;
    const sy = (start / w) | 0;
    for (let r = 1; r < w; r++) {
      let best = -1;
      let bestD = Infinity;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = sx + dx;
          const y = sy + dy;
          if (x < 0 || y < 0 || x >= w || y >= w) continue;
          const c = y * w + x;
          if (!blocked[c]) {
            const d = dx * dx + dy * dy;
            if (d < bestD) {
              bestD = d;
              best = c;
            }
          }
        }
      }
      if (best >= 0) return best;
    }
    return start;
  }

  private chain = new Int32Array(LOOKAHEAD);
  /** Number of blocked cells above and left of each cell corner, to ask about a whole rectangle at once. */
  private sums: Int32Array;

  private sumBlocked(blocked: Uint8Array): void {
    const w = this.w;
    const s = this.sums;
    for (let y = 0; y < w; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        if (blocked[y * w + x]) row++;
        s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + row;
      }
    }
  }

  /** True if no cell is blocked in the rectangle spanned by two cells. */
  private openBetween(x0: number, y0: number, x1: number, y1: number): boolean {
    const s = this.sums;
    const w = this.w + 1;
    const l = Math.min(x0, x1);
    const r = Math.max(x0, x1) + 1;
    const t = Math.min(y0, y1) * w;
    const b = (Math.max(y0, y1) + 1) * w;
    return s[b + r] - s[t + r] - s[b + l] + s[t + l] === 0;
  }

  /** True if no blocked cell lies in this rectangle, in world units, and it is on the map. */
  openBox(x0: number, y0: number, x1: number, y1: number): boolean {
    const c = this.cell;
    return x0 >= 0 && y0 >= 0 && x1 < MAP.size && y1 < MAP.size && this.openBetween((x0 / c) | 0, (y0 / c) | 0, (x1 / c) | 0, (y1 / c) | 0);
  }

  /** True if a soldier can walk straight from one point to another, in world units, and keep this far from blocked cells and the map edge. */
  openLine(x0: number, y0: number, x1: number, y1: number, gap: number = GROUP.wallGap): boolean {
    if (this.openBox(Math.min(x0, x1) - gap, Math.min(y0, y1) - gap, Math.max(x0, x1) + gap, Math.max(y0, y1) + gap)) return true;
    // look at the piece of the line in each row of cells, or in each column if that is fewer
    return Math.abs(x1 - x0) >= Math.abs(y1 - y0) ? this.openRows(x0, y0, x1, y1, gap, false) : this.openRows(y0, x0, y1, x1, gap, true);
  }

  private openRows(x0: number, y0: number, x1: number, y1: number, gap: number, columns: boolean): boolean {
    const c = this.cell;
    const low = Math.min(y0, y1) - gap;
    const high = Math.max(y0, y1) + gap;
    if (low < 0 || high >= MAP.size || Math.min(x0, x1) - gap < 0 || Math.max(x0, x1) + gap >= MAP.size) return false;
    const slope = y1 === y0 ? 0 : (x1 - x0) / (y1 - y0);
    for (let row = (low / c) | 0; row * c <= high; row++) {
      // where the line enters this row, a gap early, and where it leaves it, a gap late
      const from = clamp(row * c - gap, Math.min(y0, y1), Math.max(y0, y1));
      const to = clamp((row + 1) * c + gap, Math.min(y0, y1), Math.max(y0, y1));
      const a = slope ? x0 + (from - y0) * slope : x0;
      const b = slope ? x0 + (to - y0) * slope : x1;
      const l = ((Math.min(a, b) - gap) / c) | 0;
      const r = ((Math.max(a, b) + gap) / c) | 0;
      if (!(columns ? this.openBetween(row, l, row, r) : this.openBetween(l, row, r, row))) return false;
    }
    return true;
  }

  /** True if the segment between two cell centers stays clear of blocked cells, with a little clearance. */
  private clearLine(x0: number, y0: number, x1: number, y1: number, blocked: Uint8Array): boolean {
    // on open ground, which is most of the board, there is nothing to walk along the line for
    if (this.openBetween(x0, y0, x1, y1)) return true;
    const w = this.w;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 4);
    const m = 0.38; // clearance in cells
    for (let i = 1; i < steps; i++) {
      const px = x0 + 0.5 + (dx * i) / steps;
      const py = y0 + 0.5 + (dy * i) / steps;
      for (let o = 0; o < 5; o++) {
        const qx = (px + (o === 1 ? m : o === 2 ? -m : 0)) | 0;
        const qy = (py + (o === 3 ? m : o === 4 ? -m : 0)) | 0;
        if (qx < 0 || qy < 0 || qx >= w || qy >= w || blocked[qy * w + qx]) return false;
      }
    }
    return true;
  }

  private compute(goal: number, blocked: Uint8Array, version: number): FlowField {
    this.computeCount++;
    const w = this.w;
    const n = this.n;
    const f = new FlowField(goal, version, n);
    const cost = f.cost;
    cost.fill(Infinity);
    const parent = this.parent;
    parent.fill(-1);
    const done = this.done;
    done.fill(0);
    const heap = this.heap;
    heap.size = 0;
    cost[goal] = 0;
    parent[goal] = goal;
    heap.push(0, goal);
    while (heap.size > 0) {
      const p = heap.topPri();
      const c = heap.popId();
      if (done[c]) continue;
      if (p > cost[c]) continue;
      done[c] = 1;
      const cx = c % w;
      const cy = (c / w) | 0;
      for (let k = 0; k < 8; k++) {
        const nx = cx + NX[k];
        const ny = cy + NY[k];
        if (nx < 0 || ny < 0 || nx >= w || ny >= w) continue;
        const nc = ny * w + nx;
        if (blocked[nc] || done[nc]) continue;
        let step = 1;
        if (k >= 4) {
          // no corner cutting through blocked cells
          if (blocked[cy * w + nx] || blocked[ny * w + cx]) continue;
          step = SQRT2;
        }
        const nd = cost[c] + step;
        if (nd < cost[nc]) {
          cost[nc] = nd;
          parent[nc] = c;
          heap.push(nd, nc);
        }
      }
    }
    // Direction: point toward the cell LOOKAHEAD steps down the parent chain for smoother paths.
    const dirX = f.dirX;
    const dirY = f.dirY;
    const escape = this.escape.fill(Infinity);
    const direct = this.done.fill(0); // free again after the search above
    heap.size = 0;
    for (let c = 0; c < n; c++) {
      if (c === goal) continue;
      const cx = c % w;
      const cy = (c / w) | 0;
      if (blocked[c] || parent[c] < 0) {
        // Escape blocked cells toward the cheapest open neighbour.
        let best = -1;
        let bestCost = Infinity;
        for (let k = 0; k < 8; k++) {
          const nx = cx + NX[k];
          const ny = cy + NY[k];
          if (nx < 0 || ny < 0 || nx >= w || ny >= w) continue;
          const nc = ny * w + nx;
          if (!blocked[nc] && cost[nc] < bestCost) {
            bestCost = cost[nc];
            best = nc;
          }
        }
        if (best >= 0) {
          const dx = (best % w) - cx;
          const dy = ((best / w) | 0) - cy;
          const l = hypot(dx, dy);
          dirX[c] = dx / l;
          dirY[c] = dy / l;
          escape[c] = bestCost + l;
          direct[c] = 1;
          heap.push(escape[c], c);
        }
        continue;
      }
      // collect ancestors, then take the farthest one with a clear straight line
      let t = c;
      let k = 0;
      const chain = this.chain;
      for (let s = 0; s < LOOKAHEAD; s++) {
        const p = parent[t];
        if (p === t || p < 0) break;
        t = p;
        chain[k++] = t;
      }
      t = k > 0 ? chain[0] : c;
      for (let j = k - 1; j > 0; j--) {
        if (this.clearLine(cx, cy, chain[j] % w, (chain[j] / w) | 0, blocked)) {
          t = chain[j];
          break;
        }
      }
      const dx = (t % w) - cx;
      const dy = ((t / w) | 0) - cy;
      const l = hypot(dx, dy);
      if (l > 0) {
        dirX[c] = dx / l;
        dirY[c] = dy / l;
      }
    }
    // Blocked cells without an open neighbour, such as the middle of a narrow slot between two buildings: lead
    // along the slot to a blocked cell that has a way out. Going through a building (1) is a last resort.
    while (heap.size > 0) {
      const pri = heap.topPri();
      const c = heap.popId();
      if (pri > escape[c]) continue;
      const cx = c % w;
      const cy = (c / w) | 0;
      for (let k = 0; k < 8; k++) {
        const nx = cx + NX[k];
        const ny = cy + NY[k];
        if (nx < 0 || ny < 0 || nx >= w || ny >= w) continue;
        const nc = ny * w + nx;
        if (!blocked[nc]) continue;
        const l = k >= 4 ? SQRT2 : 1;
        const cost2 = Math.fround(escape[c] + l * (blocked[nc] === 1 || blocked[c] === 1 ? 10 : 1));
        // cells next to open ground keep the direction they already have
        if (cost2 >= escape[nc] || direct[nc]) continue;
        escape[nc] = cost2;
        dirX[nc] = -NX[k] / l;
        dirY[nc] = -NY[k] / l;
        heap.push(cost2, nc);
      }
    }
    return f;
  }

  clear(): void {
    this.cache.clear();
  }
}

function clamp(v: number, low: number, high: number): number {
  return v < low ? low : v > high ? high : v;
}
