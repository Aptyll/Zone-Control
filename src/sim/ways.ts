import { GROUP, MAP, TILE } from '../config';
import { hypot } from './exact';
import { tileIndex } from './map';

export interface Point {
  x: number;
  y: number;
}

/** Something nobody can walk through: its middle, and half its width and height. */
export interface Block extends Point {
  halfX: number;
  halfY: number;
}

const TILES = MAP.tiles;

/**
 * The ground for units of one size. Everything built is grown by the unit's radius, so that a unit is a point that keeps
 * out of it. A shortest way between two points then only ever turns at the corners.
 */
export class Board {
  private readonly blocks: Block[];
  private readonly inTile: Block[][] = Array.from({ length: TILES * TILES }, () => []);
  private corners?: Corners;
  private readonly ways = new Map<string, Way>();

  constructor(blocks: readonly Block[], readonly radius: number) {
    const grow = radius - GROUP.squeeze;
    this.blocks = blocks.map((b) => ({ x: b.x, y: b.y, halfX: b.halfX + grow, halfY: b.halfY + grow }));
    for (const b of this.blocks) {
      for (let row = tileIndex(b.y - b.halfY); row <= tileIndex(b.y + b.halfY); row++) {
        for (let col = tileIndex(b.x - b.halfX); col <= tileIndex(b.x + b.halfX); col++) this.inTile[row * TILES + col].push(b);
      }
    }
  }

  /** The closest point to this one that is not beyond the edge of the map. */
  inside(x: number, y: number): [number, number] {
    const low = this.radius;
    const high = MAP.size - low;
    return [Math.max(low, Math.min(high, x)), Math.max(low, Math.min(high, y))];
  }

  /** Whether a unit can stand here. */
  free(x: number, y: number): boolean {
    const r = this.radius;
    return x >= r && y >= r && x <= MAP.size - r && y <= MAP.size - r && !this.blockAt(x, y);
  }

  private blockAt(x: number, y: number): Block | undefined {
    return this.inTile[tileIndex(y) * TILES + tileIndex(x)].find((b) => Math.abs(x - b.x) < b.halfX && Math.abs(y - b.y) < b.halfY);
  }

  /** Whether nothing is in the way anywhere in this rectangle. */
  openBox(x0: number, y0: number, x1: number, y1: number): boolean {
    if (x0 < 0 || y0 < 0 || x1 > MAP.size || y1 > MAP.size) return false;
    for (let row = tileIndex(y0); row <= tileIndex(y1); row++) {
      for (let col = tileIndex(x0); col <= tileIndex(x1); col++) {
        for (const b of this.inTile[row * TILES + col]) {
          if (b.x + b.halfX > x0 && b.x - b.halfX < x1 && b.y + b.halfY > y0 && b.y - b.halfY < y1) return false;
        }
      }
    }
    return true;
  }

  /** Whether a unit can walk straight from one point to another. */
  openLine(ax: number, ay: number, bx: number, by: number): boolean {
    const dx = (bx - ax) / 2;
    const dy = (by - ay) / 2;
    const top = Math.min(ay, by);
    const bottom = Math.max(ay, by);
    for (let row = tileIndex(top); row <= tileIndex(bottom); row++) {
      // the piece of the line that lies in this row of tiles
      const from = dy ? ax + (dx * (Math.max(top, row * TILE) - ay)) / dy : ax;
      const to = dy ? ax + (dx * (Math.min(bottom, (row + 1) * TILE) - ay)) / dy : bx;
      for (let col = tileIndex(Math.min(from, to)); col <= tileIndex(Math.max(from, to)); col++) {
        for (const b of this.inTile[row * TILES + col]) {
          const mx = ax + dx - b.x;
          const my = ay + dy - b.y;
          // apart along x, along y, or on either side of the line
          if (Math.abs(mx) >= b.halfX + Math.abs(dx) || Math.abs(my) >= b.halfY + Math.abs(dy)) continue;
          if (Math.abs(dx * my - dy * mx) >= b.halfX * Math.abs(dy) + b.halfY * Math.abs(dx)) continue;
          return false;
        }
      }
    }
    return true;
  }

  /**
   * The closest point where a unit can stand, straight left, right, up or down. A unit that is wedged in between two
   * buildings is led along the slot, not through a wall.
   */
  closest(x: number, y: number): Point {
    if (this.free(x, y)) return { x, y };
    let best: Point | undefined;
    let near = Infinity;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const p = this.leave(x, y, dx, dy);
      const d = p ? Math.abs(p.x - x) + Math.abs(p.y - y) : Infinity;
      if (d < near) {
        near = d;
        best = p;
      }
    }
    return best ?? this.getCorners().nearest(x, y);
  }

  private leave(x: number, y: number, dx: number, dy: number): Point | undefined {
    const wall = this.radius - GROUP.squeeze;
    let [px, py] = this.inside(x, y);
    for (let b = this.blockAt(px, py); b; b = this.blockAt(px, py)) {
      const besideX = Math.abs(px - b.x) >= b.halfX - wall;
      const besideY = Math.abs(py - b.y) >= b.halfY - wall;
      // outside the building itself, and the building is straight ahead
      if (dx ? besideX && !besideY && (b.x - px) * dx > 0 : besideY && !besideX && (b.y - py) * dy > 0) return undefined;
      if (dx) px = b.x + dx * (b.halfX + GROUP.squeeze + GROUP.rim);
      else py = b.y + dy * (b.halfY + GROUP.squeeze + GROUP.rim);
    }
    return this.free(px, py) ? { x: px, y: py } : undefined;
  }

  /** The way to a point from everywhere. Everybody who goes there shares it. */
  wayTo(x: number, y: number): Way {
    const key = `${x},${y}`;
    const known = this.ways.get(key);
    const way = known ?? new Way(this, this.getCorners(), x, y);
    // the ones that were not used for the longest time are at the front
    this.ways.delete(key);
    this.ways.set(key, way);
    if (this.ways.size > GROUP.keepWays) this.ways.delete(this.ways.keys().next().value!);
    return way;
  }

  private getCorners(): Corners {
    return (this.corners ??= new Corners(this, this.blocks));
  }
}

/** All corners that a way can turn at. */
export class Corners {
  readonly count: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  /** Which way is away from the building: -1 or 1. */
  readonly outX: Float64Array;
  readonly outY: Float64Array;
  /** Whether one can walk straight from one corner to another: 0 not looked at yet, 1 yes, 2 no. */
  private readonly open: Uint8Array;

  constructor(private readonly board: Board, blocks: readonly Block[]) {
    const out = GROUP.squeeze + GROUP.rim;
    const found: Array<[number, number, number, number]> = [];
    for (const b of blocks) {
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const [x, y] = board.inside(b.x + sx * (b.halfX + out), b.y + sy * (b.halfY + out));
          if (Math.abs(x - b.x) < b.halfX || Math.abs(y - b.y) < b.halfY || !board.free(x, y)) continue;
          found.push([x, y, sx, sy]);
        }
      }
    }
    this.count = found.length;
    this.x = Float64Array.from(found, (c) => c[0]);
    this.y = Float64Array.from(found, (c) => c[1]);
    this.outX = Float64Array.from(found, (c) => c[2]);
    this.outY = Float64Array.from(found, (c) => c[3]);
    this.open = new Uint8Array(this.count * this.count);
  }

  openLine(i: number, k: number): boolean {
    const at = i * this.count + k;
    if (!this.open[at]) {
      const open = this.board.openLine(this.x[i], this.y[i], this.x[k], this.y[k]) ? 1 : 2;
      this.open[at] = open;
      this.open[k * this.count + i] = open;
    }
    return this.open[at] === 1;
  }

  nearest(x: number, y: number): Point {
    let best = { x, y };
    let near = Infinity;
    for (let i = 0; i < this.count; i++) {
      const d = hypot(this.x[i] - x, this.y[i] - y);
      if (d >= near) continue;
      near = d;
      best = { x: this.x[i], y: this.y[i] };
    }
    return best;
  }
}

/** Somebody who touches a wall is closer to it than the corners that ways turn at. This is safely more than the difference. */
const NEAR_WALL = 2 * (GROUP.squeeze + GROUP.rim);

/**
 * Which wall next to a corner somebody cannot see, when the corner is (dx, dy) away from them, both counted as positive
 * away from the building: 1 for the wall that faces along x, 2 for the one that faces along y, 0 if they see both or none.
 */
function hiddenWall(dx: number, dy: number): 0 | 1 | 2 {
  if (dx > 0 && dy <= NEAR_WALL && dx >= dy) return 1;
  return dy > 0 && dx <= NEAR_WALL ? 2 : 0;
}

/**
 * The shortest ways from everywhere to one goal. It is a tree of corners that grows from the goal outward, and only as
 * far as somebody asks for: for most orders nothing is in the way and it does not grow at all.
 */
export class Way {
  /** The corners whose way is known, closest to the goal first. */
  private readonly turns: Turn[] = [];
  private readonly known: Uint8Array;
  /** The shortest way so far for the other corners. */
  private readonly far: Float64Array;
  private readonly waiting = new Heap();

  constructor(private readonly board: Board, private readonly corners: Corners, readonly x: number, readonly y: number) {
    const n = corners.count;
    this.known = new Uint8Array(n);
    this.far = new Float64Array(n).fill(Infinity);
    for (let i = 0; i < n; i++) if (this.hides(i, x, y)) this.waiting.push(hypot(corners.x[i] - x, corners.y[i] - y), i);
  }

  /** The corner to walk to first from a point that has no straight line to the goal, or undefined if there is no way. */
  from(px: number, py: number): Turn | undefined {
    const { turns } = this;
    let best: Turn | undefined;
    let shortest = Infinity;
    for (let k = 0; k < turns.length || this.grow(); k++) {
      const t = turns[k];
      if (t.far >= shortest) break;
      if (!t.covers(px, py)) continue;
      const total = t.far + hypot(t.x - px, t.y - py);
      if (total >= shortest || !this.board.openLine(px, py, t.x, t.y)) continue;
      shortest = total;
      best = t;
    }
    return best;
  }

  /** Whether the building at corner i hides ground from somebody at (x, y) right behind this corner. */
  private hides(i: number, x: number, y: number): boolean {
    const c = this.corners;
    return hiddenWall(c.outX[i] * (c.x[i] - x), c.outY[i] * (c.y[i] - y)) !== 0;
  }

  /** Finds the way for one more corner: the closest to the goal that is left. False if there is none. */
  private grow(): boolean {
    const { board, corners, far, known, waiting } = this;
    const { x, y, outX, outY, count } = corners;
    while (waiting.size) {
      const d = waiting.first();
      const { corner, next } = waiting.pop();
      if (known[corner] || (!next && !board.openLine(this.x, this.y, x[corner], y[corner]))) continue;
      const turn = new Turn(x[corner], y[corner], outX[corner], outY[corner], d, next ?? this);
      known[corner] = 1;
      this.turns.push(turn);
      for (let k = 0; k < count; k++) {
        if (known[k] || !turn.covers(x[k], y[k]) || !this.hides(k, turn.x, turn.y)) continue;
        const total = d + hypot(x[k] - turn.x, y[k] - turn.y);
        if (total >= far[k] || !corners.openLine(corner, k)) continue;
        far[k] = total;
        waiting.push(total, k, turn);
      }
      return true;
    }
    return false;
  }
}

/** A corner that the way to a goal turns at. */
export class Turn {
  private readonly dx: number;
  private readonly dy: number;
  private readonly wall: 0 | 1 | 2;

  constructor(
    readonly x: number, readonly y: number,
    /** Which way is away from the building: -1 or 1. */
    readonly outX: number, readonly outY: number,
    /** How far the goal is from here. */
    readonly far: number,
    /** Where the way goes on: the next corner or the goal. */
    after: Point,
  ) {
    this.dx = outX * (x - after.x);
    this.dy = outY * (y - after.y);
    this.wall = hiddenWall(this.dx, this.dy);
  }

  /** Whether a point is behind this corner for somebody who stands where the way goes on, so that the shortest way turns here. */
  covers(px: number, py: number): boolean {
    const ox = this.outX * (px - this.x);
    const oy = this.outY * (py - this.y);
    const side = this.dx * oy - this.dy * ox;
    return this.wall === 1 ? side <= 0 && ox > -NEAR_WALL : this.wall === 2 && side >= 0 && oy > -NEAR_WALL;
  }
}

/** Hands out corners, the smallest distance first. */
export class Heap {
  private readonly distance: number[] = [];
  private readonly corner: number[] = [];
  private readonly next: Array<Turn | undefined> = [];

  get size(): number {
    return this.distance.length;
  }

  first(): number {
    return this.distance[0];
  }

  push(distance: number, corner: number, next?: Turn): void {
    let i = this.size;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.distance[parent] <= distance) break;
      this.move(parent, i);
      i = parent;
    }
    this.put(i, distance, corner, next);
  }

  pop(): { corner: number; next?: Turn } {
    const top = { corner: this.corner[0], next: this.next[0] };
    const distance = this.distance.pop()!;
    const corner = this.corner.pop()!;
    const next = this.next.pop();
    const n = this.size;
    if (!n) return top;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= n) break;
      if (child + 1 < n && this.distance[child + 1] < this.distance[child]) child++;
      if (this.distance[child] >= distance) break;
      this.move(child, i);
      i = child;
    }
    this.put(i, distance, corner, next);
    return top;
  }

  private move(from: number, to: number): void {
    this.put(to, this.distance[from], this.corner[from], this.next[from]);
  }

  private put(i: number, distance: number, corner: number, next: Turn | undefined): void {
    this.distance[i] = distance;
    this.corner[i] = corner;
    this.next[i] = next;
  }
}

/** The ground for units of every size, as it is built up now. */
export class Ways {
  private blocks: readonly Block[] = [];
  private readonly boards = new Map<number, Board>();

  /** Tells what is built now. Ways that were found before no longer count. */
  setBlocks(blocks: readonly Block[]): void {
    this.blocks = blocks;
    this.boards.clear();
  }

  /** The ground for units with this radius. */
  board(radius: number): Board {
    let board = this.boards.get(radius);
    if (!board) this.boards.set(radius, (board = new Board(this.blocks, radius)));
    return board;
  }

  /** Whether a soldier can walk straight from `middle` to a place and stand there, a little away from walls. */
  openPlace(middle: Point, place: Point & { radius: number }): boolean {
    return this.board(place.radius + GROUP.wallGap).openLine(middle.x, middle.y, place.x, place.y);
  }

  /** Whether nothing is built anywhere in this rectangle. */
  openBox(x0: number, y0: number, x1: number, y1: number): boolean {
    return this.board(GROUP.squeeze).openBox(x0, y0, x1, y1);
  }
}
