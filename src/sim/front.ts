import { CROWD, FRONT, LIMITS, SIM_HZ, UNIT_STATS } from '../config';
import { Crowd } from './crowd';
import type { Unit } from './entities';
import { hypot } from './exact';
import type { Body } from './targeting';
import type { Board, Point } from './ways';
import type { World } from './world';

const MAX_UNIT_RADIUS = Math.max(...UNIT_STATS.map((s) => s.radius));

/** A point at some distance from a target, and the direction from the target to it. */
interface Place extends Point {
  outX: number;
  outY: number;
}

/** A free place, and how far along the row it is. */
interface Room extends Point {
  far: number;
}

/**
 * Where a soldier goes whose friends already shoot and stand in its way. They stand firm, like in StarCraft II, so it walks
 * around them to the closest free place next to one of them, and a front grows into an arc around the enemy. If that is too
 * far, it waits behind them for a gap. See "The front row" in docs/design/movement.md.
 */
export class FrontRow {
  private readonly near = new Int32Array(LIMITS.maxUnits);
  private readonly crowd = new Crowd();
  /** Who stands next to somebody in the row, on either side. Many soldiers ask that in the same tick. */
  private readonly nextOnes = new Map<number, Unit | null>();
  private asked = 0; // tick

  constructor(private readonly w: World) {}

  /** Decides how `u` gets at `t`: straight on, or around its friends to a place next to them, or up behind them. */
  look(u: Unit, t: Body, range: number, ground: Board): void {
    const { tick } = this.w;
    if (this.asked !== tick) {
      this.asked = tick;
      this.nextOnes.clear();
    }
    if (tick > u.nextRoom + SIM_HZ) u.flank = 0; // that was another fight
    u.nextRoom = tick + FRONT.lookEvery;
    u.waits = u.hasWay = false;
    const place = inReach(t, u.x, u.y, range + u.radius + t.radius);
    u.placeX = place.x;
    u.placeY = place.y;
    const len = hypot(place.x - u.x, place.y - u.y);
    if (len > FRONT.from) return;
    const first = this.inWay(u, -place.outX, -place.outY, len);
    if (!first) return;

    // it turns to the other side, or stops, only if that is a lot better
    const { turnBack } = FRONT;
    const most = (t.hp >= FRONT.tough ? FRONT.farthest : FRONT.detour * len + FRONT.detourMore) + (u.flank ? turnBack : 0);
    const left = this.room(u, first, t, -1, range, ground, most);
    const right = this.room(u, first, t, 1, range, ground, most);
    const farL = left ? left.far + (u.flank > 0 ? turnBack : 0) : Infinity;
    const farR = right ? right.far + (u.flank < 0 ? turnBack : 0) : Infinity;
    let way: Point;
    if (Math.min(farL, farR) < most) {
      u.flank = farR <= farL ? 1 : -1;
      const room = u.flank > 0 ? right! : left!;
      u.placeX = room.x;
      u.placeY = room.y;
      way = this.around(u, room, u.flank);
    } else {
      u.flank = 0;
      u.waits = true;
      u.nextRoom += Math.floor(len); // the farther back it stands, the less it matters
      way = this.behind(u, -place.outX, -place.outY, len);
    }
    u.hasWay = true;
    u.wayX = way.x;
    u.wayY = way.y;
  }

  /** The closest free place along the row on one side, unless others get there first. Undefined if there is none closer than `most`. */
  private room(u: Unit, first: Unit, t: Body, side: number, range: number, ground: Board, most: number): Room | undefined {
    const { w } = this;
    const wide = 2 * u.radius;
    let at = first;
    let enemy = t;
    for (let far = 0; far < most; ) {
      if (at.inRange) enemy = w.targetOf(at) ?? enemy;
      const { outX, outY } = inReach(enemy, at.x, at.y, 0);
      // along the row
      const tx = side * outY;
      const ty = -side * outX;
      let next = this.nextTo(at, side, tx, ty);
      const gap = next ? hypot(next.x - at.x, next.y - at.y) - at.radius - next.radius : Infinity;
      if (gap >= wide * CROWD.room) {
        // shoulder to shoulder with this one, and as far from the enemy as it can shoot
        const reach = range + u.radius + enemy.radius - FRONT.inside;
        const beside = at.radius + u.radius;
        const place = inReach(enemy, at.x + tx * beside, at.y + ty * beside, reach);
        const there = this.standsAt(u, place, at, tx, ty);
        if (there) next = there;
        else if (ground.free(place.x, place.y)) {
          const taken = wide * this.others(u, place, at, tx, ty, at.radius + gap);
          if (taken + wide * CROWD.room <= gap) {
            const own = inReach(enemy, at.x + tx * (beside + taken), at.y + ty * (beside + taken), reach);
            const { x, y } = ground.free(own.x, own.y) ? own : place;
            return { x, y, far: far + taken };
          }
        }
      }
      if (!next) return undefined;
      far += Math.max(at.radius, (next.x - at.x) * tx + (next.y - at.y) * ty);
      at = next;
    }
    return undefined;
  }

  /** The friend who stands next to this one in the row, in the direction (tx, ty). */
  private nextTo(at: Unit, side: number, tx: number, ty: number): Unit | null {
    const key = side * (at.id + 1);
    const known = this.nextOnes.get(key);
    if (known !== undefined) return known;
    const { w, near } = this;
    const n = this.firmAround(at, at.x, at.y, FRONT.apart);
    let next: Unit | null = null;
    let closest = Infinity;
    for (let k = 0; k < n; k++) {
      const v = w.units[near[k]];
      const dx = v.x - at.x;
      const dy = v.y - at.y;
      const d = hypot(dx, dy);
      if (d >= closest || dx * tx + dy * ty < d * FRONT.beside) continue;
      closest = d;
      next = v;
    }
    this.nextOnes.set(key, next);
    return next;
  }

  /** Who already stands on a place, or so close behind it that nobody gets in: the one farthest along the row. */
  private standsAt(u: Unit, place: Place, at: Unit, tx: number, ty: number): Unit | undefined {
    const { w, near } = this;
    const { outX, outY } = place;
    const deep = FRONT.behind;
    const n = this.firmAround(u, place.x + (outX * deep) / 2, place.y + (outY * deep) / 2, deep / 2 + u.radius + MAX_UNIT_RADIUS);
    let there: Unit | undefined;
    let farthest = -Infinity;
    for (let k = 0; k < n; k++) {
      const v = w.units[near[k]];
      const along = (v.x - at.x) * tx + (v.y - at.y) * ty;
      if (v === at || along <= farthest) continue;
      const dx = v.x - place.x;
      const dy = v.y - place.y;
      const out = Math.max(0, Math.min(deep, dx * outX + dy * outY));
      if (hypot(dx - outX * out, dy - outY * out) >= (u.radius + v.radius) * CROWD.room) continue;
      farthest = along;
      there = v;
    }
    return there;
  }

  /** How many friends are closer to a gap in the row than `u` and on their way there. It begins at `at` and is `long`. */
  private others(u: Unit, place: Point, at: Unit, tx: number, ty: number, long: number): number {
    const { w, near } = this;
    const n = w.hash.query(place.x, place.y, hypot(place.x - u.x, place.y - u.y), near);
    let count = 0;
    for (let k = 0; k < n; k++) {
      const v = w.units[near[k]];
      const looks = v.nextRoom >= w.tick && !v.inRange && !v.waits;
      if (v === u || !v.alive || !looks || !w.allied(u.owner, v.owner)) continue;
      const along = (v.placeX - at.x) * tx + (v.placeY - at.y) * ty;
      if (along > 0 && along < long) count++;
    }
    return count;
  }

  /** The first friend who stands firm that `u` would run into in this direction. */
  private inWay(u: Unit, x: number, y: number, len: number): Unit | undefined {
    const { w, near, crowd } = this;
    this.addFirm(u, u.x + (x * len) / 2, u.y + (y * len) / 2, len / 2);
    const first = crowd.first(x, y, len);
    return first < 0 ? undefined : w.units[near[first]];
  }

  /** Straight to a place, or past everybody who stands firm in between, all on the same side. */
  private around(u: Unit, place: Point, side: number): Point {
    const len = hypot(place.x - u.x, place.y - u.y);
    if (len < 1e-6) return place;
    this.addFirm(u, u.x, u.y, len);
    const way = this.crowd.past(side, (place.x - u.x) / len, (place.y - u.y) / len, len);
    return way ? { x: u.x + way.x * len, y: u.y + way.y * len } : { x: u.x, y: u.y };
  }

  /** Straight on until it stands right behind somebody. */
  private behind(u: Unit, x: number, y: number, way: number): Point {
    const { w, near, crowd } = this;
    const len = Math.min(way, FRONT.apart);
    const n = w.standing.query(u.x, u.y, len + u.radius + MAX_UNIT_RADIUS, near);
    crowd.clear();
    for (let k = 0; k < n; k++) {
      const v = w.units[near[k]];
      if (v !== u && v.alive && !v.vx && !v.vy) crowd.add(v.x - u.x, v.y - u.y, (u.radius + v.radius) * FRONT.spacing, true);
    }
    const far = Math.max(0, crowd.until(x, y, len));
    return { x: u.x + x * far, y: u.y + y * far };
  }

  /** Fills the crowd with the friends of `u` who stand firm around a point, in the same order as `near`. */
  private addFirm(u: Unit, x: number, y: number, r: number): void {
    const { w, near, crowd } = this;
    const n = this.firmAround(u, x, y, r + u.radius + MAX_UNIT_RADIUS);
    crowd.clear();
    for (let k = 0; k < n; k++) {
      const v = w.units[near[k]];
      crowd.add(v.x - u.x, v.y - u.y, u.radius + v.radius, true);
    }
  }

  /** Writes the ids of the friends of `u` who stand firm around a point to `near`. */
  private firmAround(u: Unit, x: number, y: number, r: number): number {
    const { w, near } = this;
    const all = w.standing.query(x, y, r, near);
    let n = 0;
    for (let k = 0; k < all; k++) {
      const v = w.units[near[k]];
      if (v !== u && v.alive && w.firm(v) && w.allied(u.owner, v.owner)) near[n++] = v.id;
    }
    return n;
  }
}

/** The point `reach` away from a target, on the line from there to (x, y). */
export function inReach(t: Body, x: number, y: number, reach: number): Place {
  const cx = Math.max(t.x - t.half, Math.min(t.x + t.half, x));
  const cy = Math.max(t.y - t.half, Math.min(t.y + t.half, y));
  const d = hypot(x - cx, y - cy) || 1;
  const outX = (x - cx) / d;
  const outY = (y - cy) / d;
  return { x: cx + outX * reach, y: cy + outY * reach, outX, outY };
}
