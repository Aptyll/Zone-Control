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

  constructor(worldSize: number, cell: number, capacity: number) {
    this.cell = cell;
    this.w = Math.ceil(worldSize / cell);
    this.h = this.w;
    this.head = new Int32Array(this.w * this.h).fill(-1);
    this.next = new Int32Array(capacity).fill(-1);
    this.xs = new Float32Array(capacity);
    this.ys = new Float32Array(capacity);
  }

  clear(): void {
    this.head.fill(-1);
  }

  insert(id: number, x: number, y: number): void {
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
  }

  /**
   * Writes ids whose stored point lies within radius r of (x, y) into out.
   * Returns the count. out must be large enough (capacity sized).
   */
  query(x: number, y: number, r: number, out: Int32Array): number {
    const cs = this.cell;
    let x0 = ((x - r) / cs) | 0;
    let y0 = ((y - r) / cs) | 0;
    let x1 = ((x + r) / cs) | 0;
    let y1 = ((y + r) / cs) | 0;
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 >= this.w) x1 = this.w - 1;
    if (y1 >= this.h) y1 = this.h - 1;
    const r2 = r * r;
    let n = 0;
    const max = out.length;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        let id = this.head[cy * this.w + cx];
        while (id !== -1) {
          const dx = this.xs[id] - x;
          const dy = this.ys[id] - y;
          if (dx * dx + dy * dy <= r2 && n < max) out[n++] = id;
          id = this.next[id];
        }
      }
    }
    return n;
  }
}
