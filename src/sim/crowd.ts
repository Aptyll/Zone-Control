import { CROWD } from '../config';
import { hypot } from './exact';
import type { Point } from './ways';

/** How somebody who stands in the way takes it when a unit wants to get past. */
export const Stance = {
  Yields: 0, // steps aside when pushed
  Waits: 1, // wants to go the same way and cannot either
  Firm: 2, // does not budge
} as const;
type StanceType = (typeof Stance)[keyof typeof Stance];

/** Everybody who stands close to one unit that walks, and how it gets past them. Positions are as seen from that unit. */
export class Crowd {
  private n = 0;
  private readonly x = new Float64Array(CROWD.most);
  private readonly y = new Float64Array(CROWD.most);
  private readonly touch = new Float64Array(CROWD.most);
  private readonly stance = new Uint8Array(CROWD.most);

  clear(): void {
    this.n = 0;
  }

  /** `touch` is how far apart the two are when they touch. */
  add(x: number, y: number, touch: number, stance: StanceType): void {
    if (this.n === CROWD.most) return;
    this.x[this.n] = x;
    this.y[this.n] = y;
    this.touch[this.n] = touch;
    this.stance[this.n++] = stance;
  }

  /**
   * The direction in which the unit walks on, as close as possible to the one it wants, or undefined if it has to wait.
   * It makes a small turn to get around anybody, walks straight into those who then step aside, and makes a large turn
   * around those who do not.
   */
  way(walker: { side: number }, dx: number, dy: number, ahead: number): Point | undefined {
    if (this.inWay(dx, dy, ahead, Stance.Yields) < 0) {
      walker.side = 0;
      return { x: dx, y: dy };
    }
    const past = this.around(walker, dx, dy, ahead, Stance.Yields, CROWD.smallTurn);
    if (past) return past;
    if (this.inWay(dx, dy, ahead, Stance.Waits) < 0) return { x: dx, y: dy };
    return this.around(walker, dx, dy, ahead, Stance.Waits, CROWD.largeTurn) ?? this.around(walker, dx, dy, ahead, Stance.Firm, CROWD.largeTurn);
  }

  /** Somebody at least this firm whom the unit would run into in this direction, or -1. */
  private inWay(dx: number, dy: number, ahead: number, stance: StanceType): number {
    const { x, y, touch } = this;
    for (let i = 0; i < this.n; i++) {
      if (this.stance[i] < stance) continue;
      const along = x[i] * dx + y[i] * dy;
      if (along <= 0) continue;
      const beside = x[i] * dy - y[i] * dx;
      const reach = touch[i] * CROWD.room;
      const half = reach * reach - beside * beside;
      if (half > 0 && along - Math.sqrt(half) < ahead) return i;
    }
    return -1;
  }

  /** Past everybody who is at least this firm, on the side it already goes around on unless the other one is much shorter. */
  private around(walker: { side: number }, dx: number, dy: number, ahead: number, stance: StanceType, limit: number): Point | undefined {
    const left = this.turn(-1, dx, dy, ahead, stance, limit);
    const right = this.turn(1, dx, dy, ahead, stance, limit);
    if (!left && !right) return undefined;
    const forward = (p: Point | undefined, side: number) => (p ? p.x * dx + p.y * dy - (walker.side === -side ? CROWD.sameSide : 0) : -Infinity);
    walker.side = forward(right, 1) >= forward(left, -1) ? 1 : -1;
    return walker.side > 0 ? right : left;
  }

  /** Turns to one side until nobody is in the way anymore, but not past `limit` (a cosine). */
  private turn(side: number, dx: number, dy: number, ahead: number, stance: StanceType, limit: number): Point | undefined {
    let x = dx;
    let y = dy;
    for (;;) {
      const i = this.inWay(x, y, ahead, stance);
      if (i < 0) return { x, y };
      // the direction that just touches this one, or leads a little away from it if the two touch already
      const d = hypot(this.x[i], this.y[i]) || 1e-6;
      const sin = Math.min(1, this.touch[i] / d);
      const cos = sin < 1 ? Math.sqrt(1 - sin * sin) : CROWD.letGo;
      x = (this.x[i] * cos - side * this.y[i] * sin) / d;
      y = (this.y[i] * cos + side * this.x[i] * sin) / d;
      if ((dx * y - dy * x) * side < 0 || x * dx + y * dy < limit) return undefined;
    }
  }
}
