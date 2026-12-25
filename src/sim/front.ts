import { CROWD, FRONT, LIMITS, SIM_HZ, UNIT_STATS } from '../config';
import { Crowd } from './crowd';
import { Unit } from './entities';
import { atan2, cos, hypot, sin, sq } from './exact';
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
  spot?: Spot;
}

/** Where everybody of one size comes to who walks around the row from one soldier to the next, and how it goes on there. */
interface Spot extends Point {
  /** The direction from the soldier who stands there to this point. */
  start: number;
  /** Where the two soldiers stood. If one of them walks on in the same tick, this is out of date. */
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  /** Null if there is nobody else. Unknown until somebody asks. */
  next?: Meeting | null;
}

/** Somebody who leaves no room next to somebody else: in which direction, and how far to both sides of it. Radians. */
interface Neighbor {
  who: Disc;
  dir: number;
  half: number;
  /** For either way around. */
  left?: Spot;
  right?: Spot;
}

/** A place, as large as the soldier who wants it, and how far away it is along the row. */
interface Room extends Disc {
  far: number;
}

/** Where a search came by: beside whom, from where, and which enemy it had in mind. */
interface Stop extends Point {
  at: Unit;
  before?: Disc;
  enemy: Body;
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
  /** Everybody who is on the way to a place at the front, for each team. */
  private readonly onWay: Unit[][];
  /** Who stands next to whom, for each type of soldier that wants to get past them. Many ask that in the same tick. */
  private readonly neighbors = new Map<number, Neighbor[]>();
  private asked = -1; // tick

  constructor(private readonly w: World, teams: number) {
    this.onWay = Array.from({ length: teams }, () => []);
  }

  /** Whether a soldier looks for a place: it is close to its target, or on its way around its friends already. */
  joins(u: Unit, t: Body, range: number): boolean {
    if (this.w.tick > u.nextRoom + SIM_HZ) u.flank = 0; // that was another fight
    const { x, y } = inReach(t, u, range + u.radius + t.radius);
    return u.flank !== 0 || hypot(x - u.x, y - u.y) < FRONT.from;
  }

  /** Somebody who stood firm falls or walks on. The closest one who waits or walks behind it looks at once whether it fits in. */
  opens(u: Unit): void {
    const { w, near } = this;
    const n = w.hash.query(u.x, u.y, FRONT.wakes, near);
    let next: Unit | undefined;
    let least = Infinity;
    for (let k = 0; k < n; k++) {
      const v = w.units[near[k]];
      if (!v.alive || !v.hasWay || v.inRange || v.frontAt < w.tick - 1 || !w.allied(u.owner, v.owner)) continue;
      const far = sq(v.x - u.x) + sq(v.y - u.y);
      if (far > least || (far === least && v.id > next!.id)) continue;
      least = far;
      next = v;
    }
    if (next) next.nextRoom = Math.min(next.nextRoom, w.tick + 1);
  }

  /** Whether a soldier stands behind the front now because there is no room. */
  waits(u: Unit): boolean {
    return u.waits && u.frontAt >= this.w.tick - 1;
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
      this.onWay[this.w.players[u.owner].team].push(u);
    }
    if (!joins || !this.inWay(u, u, straight, true)) return;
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
      u.nextRoom += Math.floor(room.far * FRONT.farLess);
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

  /** Between two looks: it stays on its way to the same place, past those who stand in between now. */
  steer(u: Unit): void {
    const way = this.around(u, { x: u.placeX, y: u.placeY }, u.flank);
    if (!way) u.nextRoom = this.w.tick;
    else {
      u.wayX = way.x;
      u.wayY = way.y;
    }
  }

  private begin(tick: number): void {
    this.asked = tick;
    this.neighbors.clear();
    for (const list of this.onWay) {
      let n = 0;
      for (const u of list) {
        u.onWay = u.alive && !u.inRange && !u.waits && u.frontAt >= tick - 1;
        if (u.onWay) list[n++] = u;
      }
      list.length = n;
    }
  }

  /**
   * The closest place on one side from which `u` can shoot and that nobody else gets to first. It follows the outline of
   * those who stand firm, as if it rolled along them, so it can walk to every place that it finds. Undefined if there is
   * none closer than `most`. `spin` is the way it turns around them, 1 or -1, which is the other way around than `Unit.flank`.
   */
  private room(u: Unit, first: Meeting, t: Body, spin: number, range: number, ground: Board, most: number): Room | undefined {
    let { who: at, x, y, spot } = first;
    let before: Disc | undefined;
    let enemy = t;
    let gap: Gap | undefined;
    const taken: Disc[] = []; // places that others get to first
    const seen: Disc[] = [];
    let lap: Stop[] = []; // where it came by since something last changed its way
    for (let far = 0; far < most; ) {
      seen.push(at);
      if (at instanceof Unit) {
        const room = gap && gap.places[this.othersIn(gap, u, at)]; // the gap ends here
        if (room) return room.far < most ? room : undefined;
        gap = undefined;
        if (at.inRange) enemy = this.w.targetOf(at) ?? enemy;
        // once around a closed ring: from here on everything would be the same again
        for (const s of lap) if (s.at === at && s.x === x && s.y === y && s.before === before && s.enemy === enemy) return undefined;
        lap.push({ at, x, y, before, enemy });
      }
      const wide = touch(at, u);
      if (spot && (spot.toX !== at.x || spot.toY !== at.y)) spot = undefined;
      const start = spot ? spot.start : atan2(y - at.y, x - at.x);
      const reach = range + u.radius + enemy.radius - FRONT.inside;
      const to = closest(enemy, at);
      const ahead = wrap(spin * (atan2(to.y - at.y, to.x - at.x) - start));

      // it turns around this one until it touches the next one...
      let meets = spot && !taken.length ? this.after(spot, u, at, spin) : this.next(u, at, taken, spin, start);
      const last = meets ? meets.far / wide : TURN;
      // ...or can shoot...
      const shoots = enters(ahead, acos((to.far * to.far + wide * wide - reach * reach) / (2 * to.far * wide)));
      // ...or can at least walk straight on to where it can, because nobody it touches is in the way
      const open = acos(wide / to.far);
      let turn = enters(ahead, open);
      const closes = turn > 0 ? turn + 2 * open : ahead + open;
      while (before && turn < Math.min(shoots, last, closes) && blocks(before, u, on(at, wide, start + spin * turn), enemy)) turn += FRONT.turn;
      if (turn > closes) turn = Infinity;
      turn = Math.min(shoots, turn);

      if (walled(ground, at, wide, start, spin * Math.min(turn, last))) return undefined;
      if (turn <= last) {
        const out = on(at, wide, start + spin * turn);
        const place = turn === shoots ? out : inReach(enemy, out, reach);
        const hit = turn === shoots ? undefined : this.inWay(u, out, place, false, at, taken);
        if (hit && !seen.includes(hit.who)) {
          meets = { ...hit, far: wide * turn + hit.far };
          lap = [];
        } else if (!hit && ground.openLine(out.x, out.y, place.x, place.y)) {
          // it was here already: it goes in circles between a few who stand close together
          if (taken.some((v) => sq(v.x - place.x) + sq(v.y - place.y) < sq(u.radius))) return undefined;
          const way = wide * turn + hypot(place.x - out.x, place.y - out.y);
          gap ??= { from: at, places: [] };
          const who = { x: place.x, y: place.y, radius: u.radius, far: far + way };
          gap.places.push(who);
          const n = this.othersIn(gap, u);
          if (n === 0 || gap.places.length > FRONT.gap) {
            const room = gap.places[n] ?? this.beyond(gap, n, enemy, reach);
            return room.far < most ? room : undefined;
          }
          // it goes on around that place
          const dir = this.beside(u, who, at, taken, spin);
          if (dir !== undefined) meets = { who, ...on(who, touch(who, u), dir), far: way };
          taken.push(who);
          lap = [];
        }
      }
      if (!meets) return undefined;
      far += Math.max(meets.far, at.radius / 10); // so that this ends in any case
      before = at;
      ({ who: at, x, y, spot } = meets);
    }
    return undefined;
  }

  /** How many friends are closer to a gap than `u` and on their way to a place in it. It ends in front of `end`. */
  private othersIn({ from, places: [first] }: Gap, u: Unit, end?: Unit): number {
    const dx = first.x - from.x;
    const dy = first.y - from.y;
    const far2 = sq(first.x - u.x) + sq(first.y - u.y);
    const far = Math.sqrt(far2);
    const long = end ? (end.x - from.x) * dx + (end.y - from.y) * dy : Infinity;
    let n = 0;
    for (const v of this.onWay[this.w.players[u.owner].team]) {
      // most are farther away. Whoever passes is compared by the root again, which can round two distances to the same
      const away = sq(first.x - v.x) + sq(first.y - v.y);
      if (away >= far2) continue;
      const along = (v.placeX - from.x) * dx + (v.placeY - from.y) * dy;
      if (along <= 0 || along >= long || v === u || v.waits || v.inRange || !v.alive) continue;
      if (Math.sqrt(away) < far) n++;
    }
    // whoever waits right behind the gap looks first
    const { w, near } = this;
    const all = w.hash.query(first.x, first.y, Math.min(far, FRONT.wakes), near);
    for (let k = 0; k < all; k++) {
      const v = w.units[near[k]];
      if (v === u || !v.alive || !this.waits(v) || v.inRange || v.lookedAt >= w.tick - FRONT.waitEvery || !w.allied(u.owner, v.owner)) continue;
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
      const wide = touch(who, u);
      if (Math.abs(beside) >= wide) continue;
      const half = Math.sqrt(wide * wide - beside * beside);
      if (along + half > 0) spans.push({ who, from: along - half, to: along + half });
    }
    let first = spans[0];
    for (const v of spans) if (v.from < first.from) first = v;
    return { who: first.who, x: u.x + x * first.from, y: u.y + y * first.from, far: 0 };
  }

  /** The last place that was looked at and `n` more next to it: this must be the end of the row. */
  private beyond({ from, places: [{ x, y, radius, far }] }: Gap, n: number, enemy: Body, reach: number): Room {
    const k = (2 * radius * n) / hypot(x - from.x, y - from.y);
    return { ...inReach(enemy, { x: x + (x - from.x) * k, y: y + (y - from.y) * k }, reach), radius, far: far + 2 * radius * n };
  }

  /** The same as `next` from a place where others of its size come by too. A long row is looked at by many in the same tick. */
  private after(spot: Spot, u: Unit, at: Disc, spin: number): Meeting | undefined {
    if (spot.next === undefined) spot.next = this.next(u, at, [], spin, spot.start) ?? null;
    return spot.next ?? undefined;
  }

  /** Whom `u` touches next when it turns around somebody. */
  private next(u: Unit, at: Disc, taken: Disc[], spin: number, start: number): Meeting | undefined {
    let turn = TURN;
    let first: Neighbor | undefined;
    const firm = this.firmNeighbors(at, u);
    // those who stand, then the places that are taken, without a list of both: this runs a thousand times per tick
    for (let i = 0; i < firm.length + taken.length; i++) {
      const who = i < firm.length ? undefined : taken[i - firm.length];
      const v = who ? (who === at ? undefined : neighbor(at, who, u)) : firm[i];
      if (!v) continue;
      const ahead = wrap(spin * (v.dir - start));
      const until = (ahead < 0 ? ahead + TURN : ahead) - v.half;
      if (until >= turn) continue;
      turn = until;
      first = v;
    }
    if (!first) return undefined;
    const wide = touch(at, u);
    const side = spin > 0 ? 'right' : 'left';
    let spot = first[side];
    if (!spot || spot.fromX !== at.x || spot.fromY !== at.y || spot.toX !== first.who.x || spot.toY !== first.who.y) {
      const { x, y } = on(at, wide, first.dir - spin * first.half);
      const { x: toX, y: toY } = first.who;
      spot = first[side] = { x, y, start: atan2(y - toY, x - toX), fromX: at.x, fromY: at.y, toX, toY };
    }
    return { who: first.who, x: spot.x, y: spot.y, far: wide * Math.max(0, turn), spot };
  }

  /** Where the outline goes on around a place next to `at`. Undefined if others stand all around it. */
  private beside(u: Unit, place: Disc, at: Disc, taken: Disc[], spin: number): number | undefined {
    const all = this.neighborsOf(place, u, taken);
    let last = all.find((v) => v.who === at);
    let turned = 0;
    while (last && turned < TURN) {
      const dir = last.dir + spin * last.half;
      let next: Neighbor | undefined;
      let turn = 1e-9;
      for (const v of all) {
        const past = wrap(spin * (v.dir - dir)) + v.half;
        if (past <= turn || past >= 2 * v.half) continue;
        turn = past;
        next = v;
      }
      if (!next) return dir;
      turned += turn;
      last = next;
    }
    return undefined;
  }

  private neighborsOf(at: Disc, u: Unit, taken: Disc[]): Neighbor[] {
    const firm = this.firmNeighbors(at, u);
    if (!taken.length) return firm;
    const all = [...firm];
    for (const who of taken) {
      const v = who === at ? undefined : neighbor(at, who, u);
      if (v) all.push(v);
    }
    return all;
  }

  private firmNeighbors(at: Disc, u: Unit): Neighbor[] {
    const key = at instanceof Unit ? at.id * UNIT_STATS.length + SIZE[u.type] : -1;
    const known = this.neighbors.get(key);
    if (known) return known;
    const list: Neighbor[] = [];
    const n = this.firmAround(u, at.x, at.y, at.radius + 2 * u.radius + MAX_UNIT_RADIUS);
    for (let k = 0; k < n; k++) {
      const who = this.w.units[this.near[k]];
      const v = who === at ? undefined : neighbor(at, who, u);
      if (v) list.push(v);
    }
    if (key >= 0) this.neighbors.set(key, list);
    return list;
  }

  /**
   * The first friend who stands firm that `u` touches on the straight way between two points, apart from `but`, or the
   * first place that is taken. If it `squeezes`, it does not mind to rub shoulders. See CROWD.room.
   */
  private inWay(u: Unit, from: Point, to: Point, squeezes: boolean, but?: Disc, taken: Disc[] = []): Meeting | undefined {
    const { crowd } = this;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = hypot(dx, dy);
    if (len === 0) return undefined;
    const room = squeezes ? 1 : 1 / CROWD.room;
    const n = this.addFirm(u, from, from.x + dx / 2, from.y + dy / 2, len / 2, room, but);
    for (const v of taken) crowd.add(v.x - from.x, v.y - from.y, v === but ? 0 : touch(v, u) * room, true);
    const first = crowd.first(dx / len, dy / len, len);
    if (first < 0) return undefined;
    const far = crowd.until(dx / len, dy / len, len);
    return { who: first < n ? this.w.units[this.near[first]] : taken[first - n], x: from.x + (dx / len) * far, y: from.y + (dy / len) * far, far };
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
  private addFirm(u: Unit, from: Point, x: number, y: number, r: number, room = 1, but?: Disc): number {
    const { w, near, crowd } = this;
    const n = this.firmAround(u, x, y, r + u.radius + MAX_UNIT_RADIUS, but);
    crowd.clear();
    for (let k = 0; k < n; k++) {
      const v = w.units[near[k]];
      crowd.add(v.x - from.x, v.y - from.y, touch(v, u) * room, true);
    }
    return n;
  }

  /** Writes the ids of the friends of `u` who stand firm around a point to `near`, apart from `but`. */
  private firmAround(u: Unit, x: number, y: number, r: number, but?: Disc): number {
    const { w, near } = this;
    const all = w.standing.query(x, y, r, near);
    let n = 0;
    for (let k = 0; k < all; k++) {
      const v = w.units[near[k]];
      if (v !== u && v !== but && v.alive && w.firm(v) && w.allied(u.owner, v.owner)) near[n++] = v.id;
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

/** How far apart the two are when they touch. */
const touch = (at: Disc, u: Disc) => at.radius + u.radius;

/** How somebody stands next to somebody else, or undefined if `u` fits in between. */
function neighbor(at: Disc, who: Disc, u: Disc): Neighbor | undefined {
  const a = touch(at, u);
  const b = touch(who, u);
  const dx = who.x - at.x;
  const dy = who.y - at.y;
  const d = hypot(dx, dy) || 1e-6;
  if (d > a + b + 1e-6) return undefined; // too far apart for the exact test
  const c = (d * d + a * a - b * b) / (2 * d * a);
  return c < 1 ? { who, dir: atan2(dy, dx), half: acos(c) } : undefined;
}

/** How far it turns until it comes to an angle that is `ahead` of it, give or take `half`. */
const enters = (ahead: number, half: number) => (half === 0 ? Infinity : ahead > -half ? Math.max(0, ahead - half) : ahead + TURN - half);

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

/** Whether somebody stands between a point and the enemy, for `u`. */
function blocks(who: Disc, u: Disc, from: Point, enemy: Body): boolean {
  const { x, y, far } = closest(enemy, from);
  const ahead = (who.x - from.x) * (x - from.x) + (who.y - from.y) * (y - from.y);
  const beside = (who.x - from.x) * (y - from.y) - (who.y - from.y) * (x - from.x);
  return ahead > 0 && Math.abs(beside) < touch(who, u) * far;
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
