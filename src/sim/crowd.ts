import { CROWD } from '../config';
import { hypot } from './exact';
import type { Point } from './ways';

/** Everybody who stands close to one unit that walks, and how it gets past them. Positions are as seen from that unit. */
export class Crowd {
  private n = 0;
  private readonly x: Float64Array;
  private readonly y: Float64Array;
  private readonly touch: Float64Array;
  private readonly firm: Uint8Array;

  constructor(private readonly most: number = CROWD.most) {
    this.x = new Float64Array(most);
    this.y = new Float64Array(most);
    this.touch = new Float64Array(most);
    this.firm = new Uint8Array(most);
  }

  clear(): void {
    this.n = 0;
  }

  /** `touch` is how far apart the two are when they touch. Whoever is firm does not step aside. */
  add(x: number, y: number, touch: number, firm: boolean): void {
    if (this.n === this.most) return;
    this.x[this.n] = x;
    this.y[this.n] = y;
    this.touch[this.n] = touch;
    this.firm[this.n++] = firm ? 1 : 0;
  }

  /**
   * The direction in which the unit walks on, as close as possible to the one it wants. It makes a small turn to get
   * around anybody, walks straight into those who step aside then, and makes a large turn around those who do not.
   */
  way(walker: { side: number }, dx: number, dy: number, ahead: number): Point {
    const straight = { x: dx, y: dy };
    if (this.inWay(dx, dy, ahead, false) < 0) {
      walker.side = 0;
      return straight;
    }
    const past = this.around(walker, straight, ahead, false, CROWD.smallTurn);
    if (past || this.inWay(dx, dy, ahead, true) < 0) return past ?? straight;
    return this.around(walker, straight, ahead, true, CROWD.largeTurn) ?? straight;
  }

  /** The direction closest to this one in which nobody is in the way, or undefined if there is none up to `limit` (a cosine). */
  gap(walker: { side: number }, dx: number, dy: number, ahead: number, limit: number): Point | undefined {
    const straight = { x: dx, y: dy };
    if (this.inWay(dx, dy, ahead, true) >= 0) return this.around(walker, straight, ahead, true, limit);
    walker.side = 0;
    return straight;
  }

  /** The first one whom the unit would run into in this direction, or -1. */
  private inWay(dx: number, dy: number, ahead: number, onlyFirm: boolean): number {
    const { x, y, touch, firm } = this;
    let first = -1;
    let way = ahead;
    for (let i = 0; i < this.n; i++) {
      if (onlyFirm && !firm[i]) continue;
      const along = x[i] * dx + y[i] * dy;
      if (along <= 0) continue;
      const beside = x[i] * dy - y[i] * dx;
      const reach = touch[i] * CROWD.room;
      const half = reach * reach - beside * beside;
      if (half <= 0) continue;
      const until = along - Math.sqrt(half);
      if (until >= way) continue;
      way = until;
      first = i;
    }
    return first;
  }

  /** Past everybody: on the side it already goes around on, so it does not dither, or else on the shorter one. */
  private around(walker: { side: number }, to: Point, ahead: number, onlyFirm: boolean, limit: number): Point | undefined {
    const left = this.turn(-1, to, ahead, onlyFirm, limit);
    const right = this.turn(1, to, ahead, onlyFirm, limit);
    if (left && right) {
      if (!walker.side) walker.side = (right.x - left.x) * to.x + (right.y - left.y) * to.y >= 0 ? 1 : -1;
    } else if (left || right) walker.side = right ? 1 : -1;
    return walker.side > 0 ? right : left;
  }

  /** Turns to one side until nobody is in the way anymore, but not past `limit` (a cosine). */
  private turn(side: number, to: Point, ahead: number, onlyFirm: boolean, limit: number): Point | undefined {
    let { x, y } = to;
    for (;;) {
      const i = this.inWay(x, y, ahead, onlyFirm);
      if (i < 0) return { x, y };
      // the direction that just touches this one, or leads a little away from it if the two touch already
      const d = hypot(this.x[i], this.y[i]) || 1e-6;
      const sin = Math.min(1, this.touch[i] / d);
      const cos = sin < 1 ? Math.sqrt(1 - sin * sin) : CROWD.letGo;
      x = (this.x[i] * cos - side * this.y[i] * sin) / d;
      y = (this.y[i] * cos + side * this.x[i] * sin) / d;
      if ((to.x * y - to.y * x) * side < 0 || x * to.x + y * to.y < limit) return undefined;
    }
  }
}
