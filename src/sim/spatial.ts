/**
 * Uniform spatial hash grid storing integer ids in linked lists inside typed arrays.
 * Rebuilt every tick in O(n); queries only touch the cells overlapping the search box.
 */
export class SpatialHash {
  readonly cell: number;
  readonly w: number;
  readonly h: number;
  private head: Int32Array;
  private next: Int32Array;
  private xs: Float32Array;
  private ys: Float32Array;
  /** Team of each id, and which teams stand in each cell, one bit per team. */
  private teams: Uint8Array;
  private inCell: Uint8Array;

  constructor(worldSize: number, cell: number, capacity: number) {
    this.cell = cell;
    this.w = Math.ceil(worldSize / cell);
    this.h = this.w;
    this.head = new Int32Array(this.w * this.h).fill(-1);
    this.next = new Int32Array(capacity).fill(-1);
    this.xs = new Float32Array(capacity);
    this.ys = new Float32Array(capacity);
    this.teams = new Uint8Array(capacity);
    this.inCell = new Uint8Array(this.w * this.h);
  }

  clear(): void {
    this.head.fill(-1);
    this.inCell.fill(0);
  }

  /** `team` (0 to 7) only matters for `queryOthers`. */
  insert(id: number, x: number, y: number, team = 0): void {
    let cx = (x / this.cell) | 0;
    let cy = (y / this.cell) | 0;
    if (cx < 0) cx = 0;
    else if (cx >= this.w) cx = this.w - 1;
    if (cy < 0) cy = 0;
    else if (cy >= this.h) cy = this.h - 1;
    const c = cy * this.w + cx;
    this.xs[id] = x;
    this.ys[id] = y;
    this.next[id] = this.head[c];
    this.head[c] = id;
    this.teams[id] = team;
    this.inCell[c] |= 1 << team;
  }

  /**
   * Writes ids whose stored point lies within radius r of (x, y) into out.
   * Returns the count. out must be large enough (capacity sized).
   */
  query(x: number, y: number, r: number, out: Int32Array): number {
    const { cell: cs, w, h, head, next, xs, ys } = this;
    let x0 = ((x - r) / cs) | 0;
    let y0 = ((y - r) / cs) | 0;
    let x1 = ((x + r) / cs) | 0;
    let y1 = ((y + r) / cs) | 0;
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 >= w) x1 = w - 1;
    if (y1 >= h) y1 = h - 1;
    const r2 = r * r;
    let n = 0;
    const max = out.length;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        let id = head[cy * w + cx];
        while (id !== -1) {
          const dx = xs[id] - x;
          const dy = ys[id] - y;
          if (dx * dx + dy * dy <= r2 && n < max) out[n++] = id;
          id = next[id];
        }
      }
    }
    return n;
  }

  /** Like `query` and in the same order, but without anybody of `team`. Cells where only that team stands cost nothing. */
  queryOthers(team: number, x: number, y: number, r: number, out: Int32Array): number {
    const { cell: cs, w, h, head, next, xs, ys, teams, inCell } = this;
    const x0 = Math.max(0, ((x - r) / cs) | 0);
    const y0 = Math.max(0, ((y - r) / cs) | 0);
    const x1 = Math.min(w - 1, ((x + r) / cs) | 0);
    const y1 = Math.min(h - 1, ((y + r) / cs) | 0);
    const r2 = r * r;
    const others = ~(1 << team);
    let n = 0;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const c = cy * w + cx;
        if (!(inCell[c] & others)) continue;
        for (let id = head[c]; id !== -1; id = next[id]) {
          if (teams[id] === team) continue;
          const dx = xs[id] - x;
          const dy = ys[id] - y;
          if (dx * dx + dy * dy <= r2 && n < out.length) out[n++] = id;
        }
      }
    }
    return n;
  }

  /**
   * Like `query`, but only ids above `after`. Needs ids to be inserted in rising order: every cell then lists its highest
   * id first, so the search of a cell ends at the first one that is too low.
   */
  queryAbove(after: number, x: number, y: number, r: number, out: Int32Array): number {
    const { cell: cs, w, h, head, next, xs, ys } = this;
    const x0 = Math.max(0, ((x - r) / cs) | 0);
    const y0 = Math.max(0, ((y - r) / cs) | 0);
    const x1 = Math.min(w - 1, ((x + r) / cs) | 0);
    const y1 = Math.min(h - 1, ((y + r) / cs) | 0);
    const r2 = r * r;
    let n = 0;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (let id = head[cy * w + cx]; id > after; id = next[id]) {
          const dx = xs[id] - x;
          const dy = ys[id] - y;
          if (dx * dx + dy * dy <= r2 && n < out.length) out[n++] = id;
        }
      }
    }
    return n;
  }
}
