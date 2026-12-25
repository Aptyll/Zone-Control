import { GROUP, UNIT_STATS } from '../config';
import { cos, hypot, sin } from './exact';
import type { Point, Ways } from './ways';

export interface Body extends Point {
  radius: number;
}

export interface Gathering {
  /** The middle of the group once it is there. Everybody's place is in a straight line from it, except the one on the goal. */
  middle: Point;
  /** One place per member, in the order of the members. */
  places: Point[];
  /** The member who stands on the goal itself, so a group that is sent onto a crystal picks it up. */
  onGoal: number;
}

/**
 * Where each member of a group stands when the group arrives at a goal. `open` is the goal too, or the closest point to
 * it with room to walk.
 *
 * The group closes up into a ball around the goal, like a StarCraft II army does: whoever is in front stays in front and
 * whoever is on the left stays on the left, so an army that already stands in a ball moves over as it is.
 */
export function gather(group: readonly Body[], goal: Point, open: Point, ground: Ways): Gathering {
  if (group.length === 1) return { middle: open, places: [goal], onGoal: 0 };
  const from = { x: 0, y: 0 };
  for (const b of group) {
    from.x += b.x / group.length;
    from.y += b.y / group.length;
  }
  // Everybody ends up exactly as far out as the ground that everyone closer to the middle needs.
  const places = group.map((b) => ({ x: b.x - from.x, y: b.y - from.y, radius: b.radius }));
  const outward = [...places].sort((a, b) => hypot(a.x, a.y) - hypot(b.x, b.y));
  let inside = 0;
  for (const p of outward) {
    const area = p.radius * p.radius;
    const scale = Math.sqrt((inside + area / 2) / GROUP.density) / (hypot(p.x, p.y) || 1);
    p.x *= scale;
    p.y *= scale;
    inside += area;
  }

  const middle = roomyMiddle(places, Math.sqrt(inside / GROUP.density), from, open, ground);
  for (const p of places) {
    p.x += middle.x;
    p.y += middle.y;
  }
  let onGoal = 0;
  for (let i = 1; i < places.length; i++) if (apart(places[i], goal) < apart(places[onGoal], goal)) onGoal = i;
  const first = places[onGoal];
  first.x = goal.x;
  first.y = goal.y;

  const reachable = (p: Body) => p === first || ground.openPlace(middle, p);
  const way = apart(from, open);
  const ahead = way > 0 ? { x: (open.x - from.x) / way, y: (open.y - from.y) / way } : { x: 1, y: 0 };
  settle(places.filter(reachable), first, reachable, ahead);
  // Whoever would stand in a wall or still has to share gets the closest free place.
  const taken = new Places();
  taken.add(first);
  const without: Body[] = [];
  for (const p of outward) {
    if (p === first) continue;
    if (reachable(p) && taken.hasRoom(p)) taken.add(p);
    else without.push(p);
  }
  for (const p of without) {
    const place = freePlace(p, taken, group[places.indexOf(p)], middle, ground);
    if (place) {
      p.x = place.x;
      p.y = place.y;
    }
    taken.add(p);
  }
  return { middle, places, onGoal };
}

const apart = (a: Point, b: Point) => hypot(a.x - b.x, a.y - b.y);

/**
 * Next to a wall the ball moves over until most of it is on open ground: away from the wall, or if that is no way out,
 * as in a narrow strip, back to where the group comes from.
 */
function roomyMiddle(offsets: readonly Body[], radius: number, from: Point, open: Point, ground: Ways): Point {
  const m = { x: open.x, y: open.y };
  const size = Math.max(...offsets.map((o) => o.radius));
  const r = radius + GROUP.passBy;
  for (let k = 0; k < GROUP.shiftSteps && !ground.openBox(m.x - r, m.y - r, m.x + r, m.y + r); k++) {
    const fit = offsets.filter((o) => ground.openPlace(m, { x: m.x + o.x, y: m.y + o.y, radius: o.radius }));
    if (fit.length >= offsets.length * GROUP.openShare) break;
    const step = { x: 0, y: 0 };
    for (const o of fit) {
      step.x += o.x / fit.length;
      step.y += o.y / fit.length;
    }
    if (hypot(step.x, step.y) < GROUP.minShift) {
      const share = Math.min(1, GROUP.backShift / (apart(from, m) || 1));
      step.x = (from.x - m.x) * share;
      step.y = (from.y - m.y) * share;
    }
    if (!ground.openPlace(m, { x: m.x + step.x, y: m.y + step.y, radius: size })) break;
    m.x += step.x;
    m.y += step.y;
  }
  return m;
}

/**
 * Pushes places apart until nobody has to share one. Nobody is pushed out of reach, and `fixed` stays where it is. It goes
 * through them along the way the group walks (`ahead`), so that a group opens up the same wherever on the board it goes.
 */
function settle(places: Body[], fixed: Body, reachable: (p: Body) => boolean, ahead: Point): void {
  const along = (p: Point) => p.x * ahead.x + p.y * ahead.y;
  const reach = 2 * GROUP.gap * Math.max(...places.map((p) => p.radius));
  let crowded = true;
  for (let step = 0; step < GROUP.settleSteps && crowded; step++) {
    crowded = false;
    places.sort((a, b) => along(a) - along(b));
    const before = places.map((p) => [p.x, p.y]);
    for (let i = 0; i < places.length; i++) {
      const a = places[i];
      for (let k = i + 1; k < places.length; k++) {
        const b = places[k];
        if (along(b) - along(a) >= reach) break;
        const touching = a.radius + b.radius;
        const want = touching * GROUP.gap;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        if (dy >= want || dy <= -want) continue;
        let d = Math.sqrt(dx * dx + dy * dy);
        if (d >= want) continue;
        if (d < touching * GROUP.fits) crowded = true;
        const push = (want - d) * GROUP.settlePush;
        if (d < 1e-3) {
          // the very same place: part in a direction that differs from pair to pair
          dx = cos(i * 2.4 + k);
          dy = sin(i * 2.4 + k);
          d = 1;
        }
        const share = a === fixed ? 0 : b === fixed ? 1 : 0.5;
        a.x -= (dx / d) * push * share;
        a.y -= (dy / d) * push * share;
        b.x += (dx / d) * push * (1 - share);
        b.y += (dy / d) * push * (1 - share);
      }
    }
    places.forEach((p, i) => {
      if (!reachable(p)) [p.x, p.y] = before[i];
    });
  }
}

/** Places that are taken, sorted into square cells, so that a question about one spot only looks at its neighbors. */
export class Places {
  private readonly cells = new Map<number, Body[]>();

  add(b: Body): void {
    const c = this.cell(b);
    const list = this.cells.get(c);
    if (list) list.push(b);
    else this.cells.set(c, [b]);
  }

  /** Whether somebody can stand here without pushing the others. */
  hasRoom(b: Body): boolean {
    const c = this.cell(b);
    for (let row = -PLACES_ROW; row <= PLACES_ROW; row += PLACES_ROW) {
      for (let col = -1; col <= 1; col++) {
        for (const o of this.cells.get(c + row + col) ?? []) {
          const min = (o.radius + b.radius) * GROUP.fits;
          if ((o.x - b.x) * (o.x - b.x) + (o.y - b.y) * (o.y - b.y) < min * min) return false;
        }
      }
    }
    return true;
  }

  private cell(p: Point): number {
    return Math.floor(p.y / PLACES_CELL) * PLACES_ROW + Math.floor(p.x / PLACES_CELL);
  }
}

/** Cells as wide as the two biggest soldiers need between them. */
const PLACES_CELL = 2 * Math.max(...UNIT_STATS.map((s) => s.radius));
const PLACES_ROW = 1000;

/**
 * The closest place to `near` that nobody has taken yet, on the side that `from` comes from. It is in a straight line
 * from the middle of the group.
 */
export function freePlace(near: Body, taken: Places, from: Point, middle: Point, ground: Ways): Point | undefined {
  const gap = 2 * near.radius * GROUP.gap;
  for (let ring = 1; ring <= GROUP.rings; ring++) {
    let place: Body | undefined;
    let best = Infinity;
    for (const [ox, oy] of honeycombRing(ring)) {
      const p = { x: near.x + ox * gap, y: near.y + oy * gap, radius: near.radius };
      const d = apart(p, from);
      if (d >= best || !taken.hasRoom(p) || !ground.openPlace(middle, p)) continue;
      best = d;
      place = p;
    }
    if (place) return place;
  }
  return undefined;
}

/**
 * Where somebody goes whose place is taken: to a free one that is closer to the middle of the group, but rather on the side
 * it comes from than behind everybody else. Undefined if there is none that is worth the walk.
 */
export function placeInGroup(who: Body, middle: Point, taken: Places, ground: Ways): Point | undefined {
  const gap = 2 * who.radius * GROUP.gap;
  let place: Body | undefined;
  let best = apart(who, middle) * GROUP.tight;
  for (let ring = 0; ring * gap * TALL * GROUP.tight < best; ring++) {
    for (const [ox, oy] of honeycombRing(ring)) {
      const p = { x: middle.x + ox * gap, y: middle.y + oy * gap, radius: who.radius };
      const cost = apart(p, who) + apart(p, middle) * GROUP.tight;
      if (cost >= best || !taken.hasRoom(p) || !ground.openPlace(middle, p)) continue;
      best = cost;
      place = p;
    }
  }
  return place;
}

const TALL = Math.sqrt(3) / 2;
const SIDES = [[1, 0], [0.5, TALL], [-0.5, TALL], [-1, 0], [-0.5, -TALL], [0.5, -TALL]];

/** The places in one ring of a honeycomb whose cells are 1 apart, as offsets from its middle. */
function honeycombRing(ring: number): Array<[number, number]> {
  const out: Array<[number, number]> = ring ? [] : [[0, 0]];
  for (let side = 0; side < 6; side++) {
    const [cx, cy] = SIDES[side];
    const [tx, ty] = SIDES[(side + 2) % 6];
    for (let k = 0; k < ring; k++) out.push([cx * ring + tx * k, cy * ring + ty * k]);
  }
  return out;
}
