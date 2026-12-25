import { GROUP, MAP } from '../config';
import { cos, hypot, sin } from './exact';

export interface Point {
  x: number;
  y: number;
}

export interface Body extends Point {
  radius: number;
}

export interface Ground {
  /** True if a soldier can walk straight from the first point to the second. */
  openLine(x0: number, y0: number, x1: number, y1: number): boolean;
}

/**
 * Its point is the middle of the group once it is there. Everybody's place can be reached from there in a straight line,
 * except the place of the member who stands on the goal itself.
 */
export interface Gathering extends Point {
  /** One place per member, in the order of the members. */
  spots: Array<[number, number]>;
  onGoal: number;
}

/**
 * Where each member of a group stands when the group arrives at a goal. `open` is the goal too, or the closest point to
 * it with room to walk.
 *
 * Whoever is in front stays in front and whoever is on the left stays on the left. A group that already stands close
 * together moves over as it is; a scattered one closes up into a ball, like a StarCraft II army does. One member stands
 * on the goal itself, so a group that is sent onto a crystal picks it up.
 */
export function gather(group: readonly Body[], goal: Point, open: Point, ground: Ground): Gathering {
  const n = group.length;
  let { x, y } = open;
  if (n === 1) return { x, y, spots: [[goal.x, goal.y]], onGoal: 0 };
  let cx = 0;
  let cy = 0;
  for (const b of group) {
    cx += b.x / n;
    cy += b.y / n;
  }
  const ox = group.map((b) => b.x - cx);
  const oy = group.map((b) => b.y - cy);

  // Nobody ends up farther out than the ground that everyone closer to the middle needs.
  const byDistance = group.map((_, i) => i).sort((a, b) => hypot(ox[a], oy[a]) - hypot(ox[b], oy[b]) || a - b);
  let inside = 0;
  for (const i of byDistance) {
    const area = group[i].radius * group[i].radius;
    const far = Math.sqrt((inside + area / 2) / GROUP.density);
    const d = hypot(ox[i], oy[i]);
    if (d > far) {
      ox[i] *= far / d;
      oy[i] *= far / d;
    }
    inside += area;
  }

  // Next to a wall the ball moves over until most of it is on open ground: away from the wall, or if that is no way
  // out, as in a narrow strip, back to where the group comes from.
  for (let k = 0; k < GROUP.shiftSteps; k++) {
    let open = 0;
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < n; i++) {
      if (!ground.openLine(x, y, x + ox[i], y + oy[i])) continue;
      open++;
      sx += ox[i];
      sy += oy[i];
    }
    if (open >= n * GROUP.openShare) break;
    sx /= open || 1;
    sy /= open || 1;
    if (hypot(sx, sy) < GROUP.minShift) {
      const d = hypot(cx - x, cy - y) || 1;
      const step = Math.min(GROUP.backShift, d);
      sx = ((cx - x) / d) * step;
      sy = ((cy - y) / d) * step;
    }
    if (!ground.openLine(x, y, x + sx, y + sy)) break;
    x += sx;
    y += sy;
  }

  const px = ox.map((o) => x + o);
  const py = oy.map((o) => y + o);
  const toGoal = (i: number) => hypot(px[i] - goal.x, py[i] - goal.y);
  let onGoal = 0;
  for (let i = 1; i < n; i++) if (toGoal(i) < toGoal(onGoal)) onGoal = i;
  px[onGoal] = goal.x;
  py[onGoal] = goal.y;
  const keepReachable = (i: number) => {
    if (i === onGoal) return;
    const r = group[i].radius;
    px[i] = Math.max(r, Math.min(MAP.size - r, px[i]));
    py[i] = Math.max(r, Math.min(MAP.size - r, py[i]));
    for (let k = 0; k < GROUP.pullSteps && !ground.openLine(x, y, px[i], py[i]); k++) {
      px[i] += (x - px[i]) / (GROUP.pullSteps - k);
      py[i] += (y - py[i]) / (GROUP.pullSteps - k);
    }
  };

  // Push places apart until nobody has to share one.
  const reach = 2 * Math.max(...group.map((b) => b.radius)) * GROUP.gap;
  const row = group.map((_, i) => i);
  for (let step = 0; step < GROUP.settleSteps; step++) {
    for (let i = 0; i < n; i++) keepReachable(i);
    row.sort((a, b) => px[a] - px[b] || a - b);
    let crowded = false;
    for (let k = 0; k < n; k++) {
      const a = row[k];
      for (let l = k + 1; l < n && px[row[l]] - px[a] < reach; l++) {
        const b = row[l];
        const want = (group[a].radius + group[b].radius) * GROUP.gap;
        let dx = px[b] - px[a];
        let dy = py[b] - py[a];
        let d = hypot(dx, dy);
        if (d >= want) continue;
        const push = want - d;
        const share = a === onGoal ? 0 : b === onGoal ? 1 : 0.5; // the one on the goal stays there
        if (d < 1e-3) {
          // the very same place: part in a direction that differs from pair to pair
          dx = cos(a * 2.4 + b);
          dy = sin(a * 2.4 + b);
          d = 1;
        }
        px[a] -= (dx / d) * push * share;
        py[a] -= (dy / d) * push * share;
        px[b] += (dx / d) * push * (1 - share);
        py[b] += (dy / d) * push * (1 - share);
        crowded = true;
      }
    }
    if (!crowded) break;
  }
  for (let i = 0; i < n; i++) keepReachable(i);

  // Between walls that is not enough. Whoever still shares a place gets the closest free one.
  const spots: Array<[number, number]> = px.map((v, i) => [v, py[i]]);
  const taken: Body[] = [];
  for (const i of [onGoal, ...byDistance]) {
    const { radius } = group[i];
    if (i === onGoal && taken.length) continue;
    if (!isFree(px[i], py[i], radius, taken)) spots[i] = freePlace({ x: px[i], y: py[i], radius }, taken, group[i], { x, y }, ground) ?? spots[i];
    taken.push({ x: spots[i][0], y: spots[i][1], radius });
  }
  return { x, y, spots, onGoal };
}

function isFree(x: number, y: number, radius: number, taken: readonly Body[]): boolean {
  for (const b of taken) {
    const min = (b.radius + radius) * GROUP.fits;
    const dx = b.x - x;
    const dy = b.y - y;
    if (dx * dx + dy * dy < min * min) return false;
  }
  return true;
}

/**
 * The closest place to `near` that nobody has taken yet, on the side that `from` comes from. It can be reached from the
 * middle of the group in a straight line.
 */
export function freePlace(near: Body, taken: readonly Body[], from: Point, middle: Point, ground: Ground): [number, number] | undefined {
  const gap = 2 * near.radius * GROUP.gap;
  for (let ring = 1; ring <= GROUP.rings; ring++) {
    let place: [number, number] | undefined;
    let best = Infinity;
    for (const [ox, oy] of honeycombRing(ring)) {
      const x = near.x + ox * gap;
      const y = near.y + oy * gap;
      const d = hypot(x - from.x, y - from.y);
      if (d >= best || !isFree(x, y, near.radius, taken) || !ground.openLine(middle.x, middle.y, x, y)) continue;
      best = d;
      place = [x, y];
    }
    if (place) return place;
  }
  return undefined;
}

const TALL = Math.sqrt(3) / 2;
const SIDES = [[1, 0], [0.5, TALL], [-0.5, TALL], [-1, 0], [-0.5, -TALL], [0.5, -TALL]];

/** The places in one ring of a honeycomb whose cells are 1 apart, as offsets from its middle. */
function honeycombRing(ring: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let side = 0; side < 6; side++) {
    const [cx, cy] = SIDES[side];
    const [tx, ty] = SIDES[(side + 2) % 6];
    for (let k = 0; k < ring; k++) out.push([cx * ring + tx * k, cy * ring + ty * k]);
  }
  return out;
}
