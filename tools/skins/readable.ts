/**
 * How well a skin can be read in a match, measured on small pictures of units.
 * Each picture is compared with the standard looks of every team and of every unit type from the same side.
 */
export interface Cell {
  unit: string;
  finish: string; // '' is the standard look
  team: number;
  yaw: number;
  side: number;
  px: Uint8Array; // rgb, side * side
  floor: Uint8Array; // the same place without the unit
}

export interface Row {
  unit: string;
  finish: string;
  /** How far the skin is from its own player's standard look, next to how far the nearest opponent is. Over 1: mistaken for that opponent. */
  team: number;
  mistakenFor: string;
  /** The same for the unit type. */
  type: number;
  looksLike: string;
  /** How much it stands out from the floor, next to the standard look. */
  contrast: number;
  /** How different it looks from the standard look, per spot of the unit. Low: nobody sees that it is a skin. */
  own: number;
}

export interface Report {
  zoom: number;
  colors: string;
  rows: Row[];
}

type Lab = [number, number, number];

const linear = Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));

/** OKLab, times 100: equal steps look about equally different. */
function lab(r: number, g: number, b: number): Lab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s), 100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s), 100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s)];
}

interface Seen {
  cell: Cell;
  /** Average color of the unit, in which colorful spots count more than grey ones: what the eye takes for the team. */
  paint: Lab;
  /** How much each spot of a coarse grid stands out from the floor, scaled to length 1: the outline and its brightest parts. */
  shape: Float32Array;
  contrast: number;
}

const GRID = 14;

function see(cell: Cell): Seen {
  const { px, floor, side } = cell;
  const shape = new Float32Array(GRID * GRID);
  const paint: Lab = [0, 0, 0];
  let weight = 0;
  let contrast = 0;
  const at = (a: Uint8Array, o: number): Lab => lab(linear[a[o]], linear[a[o + 1]], linear[a[o + 2]]);
  for (let i = 0; i < side * side; i++) {
    const o = i * 3;
    if (Math.abs(px[o] - floor[o]) + Math.abs(px[o + 1] - floor[o + 1]) + Math.abs(px[o + 2] - floor[o + 2]) < 6) continue;
    const c = at(px, o);
    const f = at(floor, o);
    const far = Math.hypot(c[0] - f[0], c[1] - f[1], c[2] - f[2]);
    shape[Math.floor((Math.floor(i / side) * GRID) / side) * GRID + Math.floor(((i % side) * GRID) / side)] += far;
    contrast += far;
    const w = c[1] ** 2 + c[2] ** 2;
    weight += w;
    for (let k = 0; k < 3; k++) paint[k] += c[k] * w;
  }
  const size = Math.hypot(...shape) || 1;
  return { cell, paint: paint.map((v) => v / weight) as Lab, shape: shape.map((v) => v / size), contrast };
}

const apart = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
};

/** Average difference in color between two pictures of a unit, over the spots where either of them covers the floor. */
function differs(a: Cell, b: Cell): number {
  let sum = 0;
  let n = 0;
  for (let o = 0; o < a.px.length; o += 3) {
    const covers = (c: Cell) => Math.abs(c.px[o] - c.floor[o]) + Math.abs(c.px[o + 1] - c.floor[o + 1]) + Math.abs(c.px[o + 2] - c.floor[o + 2]) >= 6;
    if (!covers(a) && !covers(b)) continue;
    sum += apart(lab(linear[a.px[o]], linear[a.px[o + 1]], linear[a.px[o + 2]]), lab(linear[b.px[o]], linear[b.px[o + 1]], linear[b.px[o + 2]]));
    n++;
  }
  return n ? sum / n : 0;
}

/** `mates`: how many players in a row share a team. Partners wear two shades of one color, so they are not told apart here. */
export function compare(cells: Cell[], teams: readonly string[], mates: number): Row[] {
  const seen = cells.map(see);
  const standard = seen.filter((s) => !s.cell.finish);
  const rows = new Map<string, Row>();
  for (const s of seen) {
    const { unit, finish, team, yaw } = s.cell;
    if (!finish) continue;
    const same = standard.filter((o) => o.cell.yaw === yaw);
    const own = same.find((o) => o.cell.unit === unit && o.cell.team === team)!;
    const nearest = (list: Seen[], d: (o: Seen) => number) => list.reduce((best, o) => (d(o) < d(best) ? o : best));
    // the hue tells teams apart; how light a few pixels are depends on what is next to them
    const byPaint = (o: Seen) => Math.hypot((o.paint[0] - s.paint[0]) * 0.5, o.paint[1] - s.paint[1], o.paint[2] - s.paint[2]);
    const byShape = (o: Seen) => apart(o.shape, s.shape);
    const otherTeam = nearest(same.filter((o) => o.cell.unit === unit && Math.floor(o.cell.team / mates) !== Math.floor(team / mates)), byPaint);
    const otherType = nearest(same.filter((o) => o.cell.unit !== unit && o.cell.team === team), byShape);
    const key = `${unit} ${finish}`;
    const row = rows.get(key) ?? { unit, finish, team: 0, mistakenFor: '', type: 0, looksLike: '', contrast: Infinity, own: 0 };
    const t = byPaint(own) / byPaint(otherTeam);
    if (t > row.team) Object.assign(row, { team: t, mistakenFor: `${teams[team]} like ${teams[otherTeam.cell.team]}` });
    const y = byShape(own) / byShape(otherType);
    if (y > row.type) Object.assign(row, { type: y, looksLike: otherType.cell.unit });
    row.contrast = Math.min(row.contrast, s.contrast / own.contrast);
    row.own += differs(s.cell, own.cell) / (teams.length * 2);
    rows.set(key, row);
  }
  return [...rows.values()];
}
