import { CROWD, FRONT, LIMITS, SIM_HZ, UNIT_STATS } from '../config';
import { Crowd } from './crowd';
import { Unit } from './entities';
import { atan2, cos, hypot, sin } from './exact';
import type { Body as Disc } from './formation';
import type { Body } from './targeting';
import type { Board, Point } from './ways';
import type { World } from './world';

const MAX_UNIT_RADIUS = Math.max(...UNIT_STATS.map((s) => s.radius));
const TURN = 2 * Math.PI;
/** The first type of soldier that is as large as this one, for each type. */
const SIZE = UNIT_STATS.map((s) => UNIT_STATS.findIndex((o) => o.radius === s.radius));

/** Whom a soldier touches next, where it is then, and how far that is. */
interface Meeting extends Point {
  who: Disc;
  far: number;
}

/** Somebody who leaves no room next to somebody else: in which direction, and how far to both sides of it. Radians. */
interface Neighbor {
  who: Disc;
  dir: number;
  half: number;
}

/** A place, and how far away it is along the row. */
interface Room extends Point {
  far: number;
}

/** Free places next to each other, beginning beside somebody who stands firm. */
interface Gap {
  from: Disc;
  places: Room[];
}

/**
 * Where a soldier goes whose friends already shoot and stand in its way. They stand firm, like in StarCraft II, so it walks
 * around them to the closest place from which it can shoot as well, and a front grows into an arc around the enemy. If that
 * is too far, it waits behind them for a gap. See "The front row" in docs/design/movement.md.
 */
export class FrontRow {
  private readonly near = new Int32Array(LIMITS.maxUnits);
  private readonly crowd = new Crowd();
  /** Everybody who is on the way to a place at the front. */
  private readonly onWay: Unit[] = [];
  /** Who stands next to whom, for each type of soldier that wants to get past them. Many ask that in the same tick. */
  private readonly neighbors = new Map<number, Neighbor[]>();
  private asked = -1; // tick

  constructor(private readonly w: World) {}

  /** Whether a soldier looks for a place: it is close to its target, or on its way around its friends already. */
  joins(u: Unit, t: Body, range: number): boolean {
    if (this.w.tick > u.nextRoom + SIM_HZ) u.flank = 0; // that was another fight
    const { x, y } = inReach(t, u, range + u.radius + t.radius);
    return u.flank !== 0 || hypot(x - u.x, y - u.y) < FRONT.from;
  }

  /** Somebody who stood firm falls or walks on. Whoever waits close by looks at once whether there is room now. */
  opens(u: Unit): void {
    const { w, near } = this;
    const n = w.standing.query(u.x, u.y, FRONT.wakes, near);
    for (let k = 0; k < n; k++) {
      const v = w.units[near[k]];
      if (v.waits && v.alive && w.allied(u.owner, v.owner)) v.nextRoom = Math.min(v.nextRoom, w.tick + 1);
    }
  }

  /** Decides how `u` gets at `t`: straight on, or around its friends to a place next to them, or up behind them. */
  look(u: Unit, t: Body, range: number, ground: Board): void {
    const { tick } = this.w;
    if (this.asked !== tick) this.begin(tick);
    const joins = this.joins(u, t, range);
    u.nextRoom = tick + FRONT.lookEvery;
    u.lookedAt = tick;
    u.waits = u.hasWay = false;
    const straight = inReach(t, u, range + u.radius + t.radius);
    u.placeX = straight.x;
    u.placeY = straight.y;
    if (!u.onWay) {
      u.onWay = true;
      this.onWay.push(u);
    }
    if (!joins || !this.inWay(u, u, straight)) return;
    const first = this.edge(u, straight);

    // the side it is on comes first: it turns to the other one, or stops, only if that is a lot better
    const len = hypot(straight.x - u.x, straight.y - u.y);
    const most = t.hp >= FRONT.tough ? FRONT.farthest : FRONT.detour * len + FRONT.detourMore;
    const stay = u.flank ? FRONT.turnBack : 0;
    const side = u.flank || 1;
    const here = this.room(u, first, t, -side, range, ground, most + stay);
    const there = this.room(u, first, t, side, range, ground, Math.min(most, here ? here.far - stay : Infinity));
    const room = there ?? here;
    let way: Point;
    if (room) {
      u.flank = there ? -side : side;
      u.placeX = room.x;
      u.placeY = room.y;
      const around = this.around(u, room, u.flank);
      // shut in by those who shoot: it squeezes out between them
      if (!around) u.squeezeUntil = tick + FRONT.lookEvery + 1;
      way = around ?? first;
    } else {
      u.flank = 0;
      u.waits = true;
      u.nextRoom = tick + FRONT.waitEvery + Math.floor(len); // the farther back it stands, the less it matters
      way = this.behind(u, straight, len);
    }
    u.hasWay = true;
    u.wayX = way.x;
    u.wayY = way.y;
  }

  private begin(tick: number): void {
    this.asked = tick;
    this.neighbors.clear();
    let n = 0;
    for (const u of this.onWay) {
      u.onWay = u.alive && !u.inRange && !u.waits && u.nextRoom >= tick - 1;
      if (u.onWay) this.onWay[n++] = u;
    }
    this.onWay.length = n;
  }

  /**
   * The closest place on one side from which `u` can shoot and that nobody else gets to first. It follows the outline of
   * those who stand firm, as if it rolled along them, so it can walk to every place that it finds. Undefined if there is
   * none closer than `most`. `spin` is the way it turns around them, 1 or -1, which is the other way around than `Unit.flank`.
   */
  private room(u: Unit, first: Meeting, t: Body, spin: number, range: number, ground: Board, most: number): Room | undefined {
    let { who: at, x, y } = first;
    let before: Disc | undefined;
    let enemy = t;
    let gap: Gap | undefined;
    const seen = new Set<Disc>();
    for (let far = 0; far < most; ) {
      seen.add(at);
      if (at instanceof Unit) {
        const room = gap && gap.places[this.othersIn(gap, u, at)]; // the gap ends here
        if (room) return room.far < most ? room : undefined;
        gap = undefined;
        if (at.inRange) enemy = this.w.targetOf(at) ?? enemy;
      }
      const wide = at.radius + u.radius;
      const start = atan2(y - at.y, x - at.x);
      const reach = range + u.radius + enemy.radius - FRONT.inside;
      // it turns around this one until it touches the next one...
      let meets = this.next(u, at, before, spin, start);
      // ...or until nobody it touches stands between it and the enemy
      let turn = opensAfter(at, wide, enemy, reach, spin, start);
      const last = meets ? meets.far / wide : TURN;
      while (before && turn <= last && blocks(before, u.radius, on(at, wide, start + spin * turn), enemy)) turn += FRONT.turn;
      if (walled(ground, at, wide, start, spin * Math.min(turn, last))) return undefined;
      if (turn <= last) {
        const out = on(at, wide, start + spin * turn);
        const place = closest(enemy, out).far > reach ? inReach(enemy, out, reach) : out;
        const hit = this.inWay(u, out, place);
        if (hit && !seen.has(hit.who)) meets = { ...hit, far: wide * turn + hit.far };
        else if (!hit && ground.openLine(out.x, out.y, place.x, place.y)) {
          const way = wide * turn + hypot(place.x - out.x, place.y - out.y);
          gap ??= { from: at, places: [] };
          gap.places.push({ x: place.x, y: place.y, far: far + way });
          const n = this.othersIn(gap, u);
          if (n === 0 || gap.places.length > FRONT.gap) {
            // this must be the end of the row
            const [{ x: px, y: py, far: pf }] = gap.places;
            const { from } = gap;
            const k = (2 * u.radius * n) / hypot(px - from.x, py - from.y);
            const room = gap.places[n] ?? { ...inReach(enemy, { x: px + (px - from.x) * k, y: py + (py - from.y) * k }, reach), far: pf + 2 * u.radius * n };
            return room.far < most ? room : undefined;
          }
          const who = { x: place.x, y: place.y, radius: u.radius };
          const back = neighbor(who, at, u.radius);
          const dir = back ? back.dir + spin * back.half : atan2(out.y - who.y, out.x - who.x);
          meets = { who, ...on(who, 2 * u.radius, dir), far: way };
        }
      }
      if (!meets) return undefined;
      far += Math.max(meets.far, at.radius / 10); // so that this ends in any case
      before = at;
      ({ who: at, x, y } = meets);
    }
    return undefined;
  }

  /** How many friends are closer to a gap than `u` and on their way to a place in it. It ends in front of `end`. */
  private othersIn({ from, places: [first] }: Gap, u: Unit, end?: Unit): number {
    const dx = first.x - from.x;
    const dy = first.y - from.y;
    const far = hypot(first.x - u.x, first.y - u.y);
    const long = end ? (end.x - from.x) * dx + (end.y - from.y) * dy : Infinity;
    let n = 0;
    for (const v of this.onWay) {
      const along = (v.placeX - from.x) * dx + (v.placeY - from.y) * dy;
      if (along <= 0 || along >= long || v === u || v.waits || v.inRange || !v.alive) continue;
      if (hypot(first.x - v.x, first.y - v.y) < far && this.w.allied(u.owner, v.owner)) n++;
    }
    // whoever waits right behind the gap looks first
    const { w, near } = this;
    const all = w.hash.query(first.x, first.y, Math.min(far, FRONT.wakes), near);
    for (let k = 0; k < all; k++) {
      const v = w.units[near[k]];
      if (v === u || !v.waits || v.inRange || !v.alive || v.lookedAt >= w.tick - FRONT.lookEvery || !w.allied(u.owner, v.owner)) continue;
      v.nextRoom = Math.min(v.nextRoom, w.tick + 1);
      n++;
    }
    return n;
  }

  /** Where the straight way of `u` to a place meets the row. If it stands in the middle of that, it goes back to the edge first. */
  private edge(u: Unit, place: Point): Meeting {
    const { w, near } = this;
    const len = hypot(place.x - u.x, place.y - u.y);
    const x = (place.x - u.x) / len;
    const y = (place.y - u.y) / len;
    // from where to where somebody is in the way
    const spans: Array<{ who: Unit; from: number; to: number }> = [];
    const n = this.firmAround(u, u.x + (x * len) / 2, u.y + (y * len) / 2, len / 2 + u.radius + MAX_UNIT_RADIUS);
    for (let k = 0; k < n; k++) {
      const who = w.units[near[k]];
      const along = (who.x - u.x) * x + (who.y - u.y) * y;
      const beside = (who.x - u.x) * y - (who.y - u.y) * x;
      const wide = who.radius + u.radius;
      if (Math.abs(beside) >= wide) continue;
      const half = Math.sqrt(wide * wide - beside * beside);
      if (along + half > 0) spans.push({ who, from: along - half, to: along + half });
    }
    let first = spans[0];
    for (const v of spans) if (v.from < first.from) first = v;
    return { who: first.who, x: u.x + x * first.from, y: u.y + y * first.from, far: 0 };
  }

  /** Whom `u` touches next when it turns around somebody. */
  private next(u: Unit, at: Disc, before: Disc | undefined, spin: number, start: number): Meeting | undefined {
    let turn = TURN;
    let who: Disc | undefined;
    for (const v of this.neighborsOf(at, u)) {
      const ahead = wrap(spin * (v.dir - start));
      const until = ahead < 0 || v.who === before ? ahead + TURN - v.half : Math.max(0, ahead - v.half);
      if (until >= turn) continue;
      turn = until;
      who = v.who;
    }
    if (!who) return undefined;
    const wide = at.radius + u.radius;
    return { who, ...on(at, wide, start + spin * turn), far: wide * turn };
  }

  private neighborsOf(at: Disc, u: Unit): Neighbor[] {
    const key = at instanceof Unit ? at.id * UNIT_STATS.length + SIZE[u.type] : -1;
    const known = this.neighbors.get(key);
    if (known) return known;
    const list: Neighbor[] = [];
    const n = this.firmAround(u, at.x, at.y, at.radius + 2 * u.radius + MAX_UNIT_RADIUS);
    for (let k = 0; k < n; k++) {
      const who = this.w.units[this.near[k]];
      const v = who === at ? undefined : neighbor(at, who, u.radius);
      if (v) list.push(v);
    }
    if (key >= 0) this.neighbors.set(key, list);
    return list;
  }

  /** The first friend who stands firm that `u` touches on the straight way between two points. */
  private inWay(u: Unit, from: Point, to: Point): Meeting | undefined {
    const { crowd } = this;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = hypot(dx, dy) || 1e-6;
    this.addFirm(u, from, from.x + dx / 2, from.y + dy / 2, len / 2);
    const first = crowd.first(dx / len, dy / len, len);
    if (first < 0) return undefined;
    const far = crowd.until(dx / len, dy / len, len);
    return { who: this.w.units[this.near[first]], x: from.x + (dx / len) * far, y: from.y + (dy / len) * far, far };
  }

  /** Straight to a place, or past everybody who stands firm in between, all on the same side. Undefined if there is no way. */
  private around(u: Unit, place: Point, side: number): Point | undefined {
    const dx = place.x - u.x;
    const dy = place.y - u.y;
    const len = hypot(dx, dy);
    if (len === 0) return place;
    const ahead = Math.min(len, FRONT.from);
    this.addFirm(u, u, u.x, u.y, ahead);
    const way = this.crowd.past(side, dx / len, dy / len, ahead);
    return way && { x: u.x + way.x * ahead, y: u.y + way.y * ahead };
  }

  /** Straight on toward a place until it stands right behind somebody. */
  private behind(u: Unit, place: Point, len: number): Point {
    const { w, near, crowd } = this;
    const ahead = Math.min(len, FRONT.ahead);
    const n = w.standing.query(u.x, u.y, ahead + u.radius + MAX_UNIT_RADIUS, near);
    crowd.clear();
    for (let k = 0; k < n; k++) {
      const v = w.units[near[k]];
      if (v !== u && v.alive && !v.vx && !v.vy) crowd.add(v.x - u.x, v.y - u.y, (u.radius + v.radius) * FRONT.spacing, true);
    }
    const x = (place.x - u.x) / len;
    const y = (place.y - u.y) / len;
    const far = Math.max(0, crowd.until(x, y, ahead));
    return { x: u.x + x * far, y: u.y + y * far };
  }

  /** Fills the crowd, as seen from a point, with the friends of `u` who stand firm around (x, y), in the same order as `near`. */
  private addFirm(u: Unit, from: Point, x: number, y: number, r: number): void {
    const { w, near, crowd } = this;
    const n = this.firmAround(u, x, y, r + u.radius + MAX_UNIT_RADIUS);
    crowd.clear();
    for (let k = 0; k < n; k++) {
      const v = w.units[near[k]];
      crowd.add(v.x - from.x, v.y - from.y, u.radius + v.radius, true);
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

/** The same angle, between half a turn to one side and half a turn to the other. */
const wrap = (a: number) => a - TURN * Math.round(a / TURN);

const on = (at: Point, far: number, dir: number): Point => ({ x: at.x + far * cos(dir), y: at.y + far * sin(dir) });

function acos(c: number): number {
  return atan2(Math.sqrt(Math.max(0, 1 - c * c)), c);
}

/** How somebody stands next to somebody else, or undefined if a soldier with this radius fits in between. */
function neighbor(at: Disc, who: Disc, radius: number): Neighbor | undefined {
  const a = at.radius + radius;
  const b = who.radius + radius;
  const dx = who.x - at.x;
  const dy = who.y - at.y;
  const d = hypot(dx, dy) || 1e-6;
  const c = (d * d + a * a - b * b) / (2 * d * a);
  return c < 1 ? { who, dir: atan2(dy, dx), half: acos(c) } : undefined;
}

/** Whether a wall is in the way when a soldier turns this far around somebody. */
function walled(ground: Board, at: Point, wide: number, start: number, turn: number): boolean {
  if (ground.openBox(at.x - wide, at.y - wide, at.x + wide, at.y + wide)) return false;
  const steps = Math.ceil(Math.abs(turn) / FRONT.turn);
  for (let k = 1; k <= steps; k++) {
    const { x, y } = on(at, wide, start + (turn * k) / steps);
    if (!ground.free(x, y)) return true;
  }
  return false;
}

/** How far a soldier turns around somebody until it is in reach of the enemy, or can at least walk straight to where it is. */
function opensAfter(at: Point, wide: number, enemy: Body, reach: number, spin: number, start: number): number {
  const { x, y, far } = closest(enemy, at);
  const half = acos(Math.min(wide / far, (far * far + wide * wide - reach * reach) / (2 * far * wide)));
  const ahead = wrap(spin * (atan2(y - at.y, x - at.x) - start));
  return ahead > -half ? Math.max(0, ahead - half) : ahead + TURN - half;
}

/** Whether somebody stands between a point and the enemy, for a soldier with this radius. */
function blocks(who: Disc, radius: number, from: Point, enemy: Body): boolean {
  const { x, y, far } = closest(enemy, from);
  const ahead = (who.x - from.x) * (x - from.x) + (who.y - from.y) * (y - from.y);
  const beside = (who.x - from.x) * (y - from.y) - (who.y - from.y) * (x - from.x);
  return ahead > 0 && Math.abs(beside) < (who.radius + radius) * CROWD.room * far;
}

/** The point of a target that is closest to somewhere, and how far away it is. */
function closest(t: Body, { x, y }: Point): Point & { far: number } {
  const cx = Math.max(t.x - t.half, Math.min(t.x + t.half, x));
  const cy = Math.max(t.y - t.half, Math.min(t.y + t.half, y));
  return { x: cx, y: cy, far: hypot(x - cx, y - cy) || 1e-6 };
}

/** The point `reach` away from a target, on the straight line to somewhere. */
export function inReach(t: Body, from: Point, reach: number): Point {
  const { x, y, far } = closest(t, from);
  return { x: x + ((from.x - x) / far) * reach, y: y + ((from.y - y) / far) * reach };
}
