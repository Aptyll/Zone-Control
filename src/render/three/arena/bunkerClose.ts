import { BoxGeometry, BufferGeometry, CircleGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Path, PlaneGeometry, Vector2 } from 'three';
import { STEP, plates, slab } from './eight';
import { KIND, join, outline, part, plan, plate, profile, white } from './pieces';
import { ARENA } from './style';

/**
 * The bunker for a look from low down and close by (see closeup.ts): the same size and outline as in a match, put together
 * from bolted plates, with a passage behind the door. Everything is on the side that faces +z.
 */
const B = ARENA.building;

/** A sloping face, from its lower to its upper edge, as (distance from the middle, height). */
type Slope = [from: [number, number], to: [number, number]];
const SKIRT: Slope = [[3.25, 0.1], [3.18, 0.55]];
const WALL: Slope = [[3.18, 0.55], [2.74, 1.14]];
const BROW: Slope = [[2.34, 1.5], [1.9, 1.86]];
const RIB = { foot: [[3.66, 0.12], [3.5, 0.62]] as Slope, shin: [[3.5, 0.62], [2.95, 1.42]] as Slope };
/** The round edges of a rib and of the gatehouse stand out this far from their outline. */
const ROUND = 0.05;
const ROOF: Slope = [[1.86, 2.03], [1.43, 2.27]];

const long = ([from, to]: Slope) => Math.hypot(to[0] - from[0], to[1] - from[1]);
/** Lays something that was made flat, as (sideways, up, out), on a slope. */
const lay = (g: BufferGeometry, [from, to]: Slope, out = 0) =>
  g.translate(0, 0, out).rotateX(-Math.atan2(from[0] - to[0], to[1] - from[1])).translate(0, from[1], from[0]);

/** Half the room between two ribs, `up` the slope. */
const room = (slope: Slope, up: number) => (slope[0][0] + ((slope[1][0] - slope[0][0]) * up) / long(slope)) * Math.tan(STEP / 2) - 0.336;

const EDGE = 0.018;
/** A plate with round edges from an outline of (sideways, up the slope) points, with a hole in it if wanted. */
function armorPlate(slope: Slope, shape: number[][], thick = 0.04, out = 0, hole?: number[][]): BufferGeometry {
  const s = outline(shape);
  if (hole) s.holes.push(new Path(hole.map(([x, y]) => new Vector2(x, y))));
  return lay(front(new ExtrudeGeometry(s, { depth: thick - EDGE, bevelSize: EDGE, bevelThickness: EDGE, bevelOffset: -EDGE, bevelSegments: 2 })), slope, out);
}

/** Leaves out what faces away, into the wall. */
function front(g: BufferGeometry): BufferGeometry {
  const n = g.getAttribute('normal'), keep: number[] = [];
  for (let i = 0; i < n.count; i += 3) if (n.getZ(i) > -0.01) keep.push(i, i + 1, i + 2);
  const out = new BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) out.setAttribute(name, new Float32BufferAttribute(keep.flatMap((i) => Array.from({ length: a.itemSize }, (_, k) => a.getComponent(i, k))), a.itemSize));
  return out;
}

/** Bolt heads on a slope, at (sideways, up the slope). */
function bolts(slope: Slope, at: number[][], out = 0.04, r = 0.034): BufferGeometry {
  const high = r * 0.7;
  return join(at.flatMap(([x, up]) => [
    new CylinderGeometry(r * 0.78, r, high, 6, 1, true).rotateX(Math.PI / 2).translate(x, up, high / 2),
    new CircleGeometry(r * 0.78, 6, Math.PI / 6).translate(x, up, high),
  ]).map((g) => lay(g, slope, out)));
}
const both = (at: number[][]) => at.flatMap(([x, y]) => [[x, y], [-x, y]]);
const box = (x: number, y: number, z: number, at: [number, number, number]) => new BoxGeometry(x, y, z).translate(...at);
/** A thin round bar between two (distance, height) points. */
const bar = (r: number, a: [number, number], b: [number, number], x: number) =>
  new CylinderGeometry(r, r, Math.hypot(b[0] - a[0], b[1] - a[1]), 10).rotateX(Math.atan2(b[0] - a[0], b[1] - a[1])).translate(x, (a[1] + b[1]) / 2, (a[0] + b[0]) / 2);

/** The wall between two ribs: plates on a dark frame, a vent, the sill of the slit and the plate that hangs over it. */
export function armorClose(): BufferGeometry[] {
  const gap = 0.035;
  const parts: BufferGeometry[] = [];
  const plain = (g: BufferGeometry, color: string) => parts.push(part(g, KIND.Plain, color));
  const edge = (slope: Slope, up: number) => room(slope, up) - gap;
  for (const s of [-1, 1]) {
    plain(armorPlate(SKIRT, [[0.018, 0.02], [edge(SKIRT, 0.02), 0.02], [edge(SKIRT, 0.42), 0.42], [0.018, 0.42]].map(([x, y]) => [s * x, y])), B.shell);
    plain(armorPlate(WALL, [[0.44, 0.035], [edge(WALL, 0.035), 0.035], [edge(WALL, 0.7), 0.7], [0.44, 0.7]].map(([x, y]) => [s * x, y])), B.shell);
  }
  plain(bolts(SKIRT, both([[0.1, 0.1], [0.1, 0.34], [0.84, 0.1], [0.84, 0.34]])), B.pale);
  plain(bolts(WALL, both([[0.52, 0.12], [0.52, 0.62], [0.82, 0.12], [0.69, 0.62]])), B.pale);
  // the vent in the middle, with slats that let air out and nothing in
  plain(armorPlate(WALL, [[-0.405, 0.035], [0.405, 0.035], [0.405, 0.7], [-0.405, 0.7]], 0.055, 0, [[-0.27, 0.17], [-0.27, 0.57], [0.27, 0.57], [0.27, 0.17]]), B.shell);
  plain(bolts(WALL, both([[0.335, 0.1], [0.335, 0.635]]), 0.055), B.pale);
  for (const up of [0.21, 0.29, 0.37, 0.45, 0.53]) plain(lay(new BoxGeometry(0.54, 0.016, 0.07).rotateX(0.7).translate(0, up, 0.02), WALL), B.rib);
  // the sill, a post that parts the slit in two, the brow
  plain(profile([[2.58, 1.06], [2.58, 1.17], [2.7, 1.18], [2.78, 1.13], [2.77, 1.09]], 1.7, 0.016), B.pale);
  plain(profile([[2.28, 1.06], [2.28, 1.52], [2.36, 1.52], [2.5, 1.06]], 0.1, 0.014), B.rib);
  plain(armorPlate(BROW, [[-edge(BROW, 0.0), -0.03], [edge(BROW, 0.0), -0.03], [edge(BROW, 0.53), 0.53], [-edge(BROW, 0.53), 0.53]], 0.05), B.shell);
  plain(bolts(BROW, both([[0.47, 0.07], [0.33, 0.45]]), 0.05), B.pale);
  // the frame comes last, because little of it shows between what is already drawn
  plain(slab([[3.25, 0.1], [3.18, 0.55], [2.74, 1.14], [2.64, 1.14]]), B.trim);
  plain(slab([[2.64, 1.14], [2.64, 1.0], [2.3, 1.0], [2.3, 1.5]]), B.deckDark);
  plain(slab([[2.3, 1.44], [2.34, 1.5], [1.9, 1.86]]), B.trim);
  return parts;
}

/** A rib with a bolted cover, a foot and the lock that holds the roof down. */
export function ribClose(): BufferGeometry {
  const plain = (g: BufferGeometry, color: string) => part(g, KIND.Plain, color);
  return join([
    plain(profile([[1.95, 0.5], [1.95, 2.0], [2.3, 1.96], [2.95, 1.42], [3.5, 0.62], [3.66, 0.12], [3.66, 0]], 0.62, ROUND, 3), B.rib),
    plain(profile([[2.1, 0.55], [2.1, 1.84], [2.24, 1.8], [2.82, 1.3], [3.3, 0.55], [3.42, 0.2], [2.5, 0.2]], 0.64, 0.018), B.shell),
    plain(armorPlate(RIB.shin, [[-0.19, 0.07], [0.19, 0.07], [0.19, 0.84], [0.13, 0.9], [-0.13, 0.9], [-0.19, 0.84]], 0.035, ROUND), B.shell),
    plain(bolts(RIB.shin, both([[0.13, 0.14], [0.13, 0.78]]), ROUND + 0.035), B.pale),
    plain(armorPlate(RIB.foot, [[-0.22, 0.03], [0.22, 0.03], [0.22, 0.36], [0.15, 0.43], [-0.15, 0.43], [-0.22, 0.36]], 0.035, ROUND), B.trim),
    plain(bolts(RIB.foot, both([[0.14, 0.13]]), ROUND + 0.035, 0.05), B.pale),
    // two rails with a rod between them
    ...[-0.105, 0.105].map((x) => plain(profile([[2.38, 1.8], [2.38, 2.03], [2.46, 2.06], [2.98, 1.62], [2.98, 1.3]], 0.05, 0.012).translate(x, 0, 0), B.trim)),
    plain(bar(0.045, [2.4, 2.0], [2.8, 1.67], 0), B.pale),
    plain(bar(0.07, [2.74, 1.72], [2.98, 1.52], 0), B.trim),
  ]);
}

/**
 * A burnt hole for a look from close by, about as large as the usual one (`scarGeometry`): steel torn open and bent
 * outward around the dark, embers on one side of it, and soot on the paint. It lies flat, with y away from the armor.
 */
export function scarClose(): BufferGeometry {
  const S = B.close.scar;
  /** Made up, but the same every time, 0 to 1. */
  const luck = (i: number, k: number) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
  const point = (turn: number, r: number, y: number) => [Math.cos(turn * 2 * Math.PI) * r * S.wide, y, Math.sin(turn * 2 * Math.PI) * r];
  const ring = (n: number, r: (i: number) => number) => Array.from({ length: n }, (_, i) => { const [x, , z] = point(i / n, r(i), 0); return [x, z]; });
  const steel: number[] = [], back: number[] = [];
  const shares = Array.from({ length: S.torn }, (_, i) => 0.35 + luck(i, 1)), all = shares.reduce((sum, v) => sum + v);
  let turn = 0;
  for (const [i, share] of shares.entries()) {
    // a strip of steel that bends up more and more and ends in a tip, somewhere over its foot
    const wide = share / all, [from, to, tip] = [turn, turn + wide * 0.94, turn + wide * (0.15 + 0.7 * luck(i, 3))];
    const [r, long, high] = [S.hole * (0.9 + 0.16 * luck(i, 4)), 0.1 + 0.34 * luck(i, 5), 0.05 + 0.2 * luck(i, 6)];
    const row = [[0, 0.02, 0], [0.5, 0.3, 0.35], [1, 1, 0.9]].map(([along, up, thin]) => [from, to].map((side) => point(side + (tip - side) * thin, r + long * along, 0.02 + high * up)));
    for (let k = 0; k < 2; k++) {
      const [[a, b], [c, d]] = [row[k], row[k + 1]];
      steel.push(...a, ...c, ...b, ...b, ...c, ...d);
      back.push(...a, ...b, ...c, ...b, ...d, ...c);
    }
    turn += wide;
  }
  const sheet = (at: number[], color: string) => {
    const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(at, 3));
    g.setAttribute('uv', new Float32BufferAttribute(new Float32Array((at.length / 3) * 2), 2)).computeVertexNormals();
    return part(g, KIND.Plain, color);
  };
  return join([
    sheet(steel, S.steel), sheet(back, S.back),
    // soot, embers, and the dark inside, which covers all of the embers but one side
    part(plan(ring(40, (i) => 0.64 + (i % 2 ? 0.08 : 0.3) * luck(i, 7) ** 1.5), 0.012, 0), KIND.Light, S.soot),
    part(plan(ring(11, (i) => S.hole * (0.92 + 0.14 * luck(i, 8))), 0.02, 0), KIND.Light, S.embers),
    part(plan(ring(11, (i) => S.hole * (0.86 + 0.14 * luck(i, 9))), 0.026, 0), KIND.Light, S.inside, [S.hole * 0.16, 0, -S.hole * 0.12]),
  ]);
}

/** Roof plates on the slope, one per side, bolted down at their corners. `side` keeps only one half of the roof, see `roof`. */
export function plateClose(side: number): BufferGeometry[] {
  const top = long(ROOF), thick = 0.075;
  const parts: BufferGeometry[] = [part(plates([[1.8, 1.9], [1.8, 2.0], [1.4, 2.2]], 0, side), KIND.Plain, B.trim)];
  for (let i = 0; i < 8; i++) {
    const middle = i % 4 === 0;
    if (side && !middle && Math.sin(i * STEP) * side < 0) continue;
    const keep = side && middle ? side * Math.cos(i * STEP) : 0;
    const wide = (up: number) => (ROOF[0][0] + ((ROOF[1][0] - ROOF[0][0]) * up) / top) * Math.tan(STEP / 2) - 0.045;
    const [from, to] = [keep > 0 ? 0 : -1, keep < 0 ? 0 : 1];
    const at = [[0.07, 0.11], [top - 0.07, 0.1]].flatMap(([up, in_]) => [-1, 1].filter((s) => s >= from && s <= to).map((s) => [s * (wide(up) - in_), up]));
    parts.push(
      part(armorPlate(ROOF, [[from * wide(0), 0], [to * wide(0), 0], [to * wide(top), top], [from * wide(top), top]], thick, -thick), KIND.Paint).rotateY(i * STEP),
      part(bolts(ROOF, at, 0, 0.03), KIND.Plain, B.pale).rotateY(i * STEP),
    );
  }
  return parts;
}

/**
 * What is behind the door, in distances from the middle: a small room from the door `from` to a wall with a narrower
 * opening `at`, and a dark passage behind that. The two ribs beside the gatehouse reach in here, so it has to be this narrow.
 */
const HALL = { half: 0.72, top: 1.4, floor: 0.02, from: 3.42, at: 2.56, lamp: [0, 1.3, 3.0], narrow: 0.43, low: 1.2, to: 0.5 };
/** Half the width that the plinth leaves open for it. */
export const PASSAGE = HALL.half + 0.1;

/**
 * Paints the light of the room's own lamp onto a shape. The hall's light does not reach in there, so these surfaces take
 * none of it.
 */
function lit(g: BufferGeometry, tone: number): BufferGeometry {
  const G = B.close.hall;
  const out = part(g, KIND.Light);
  const p = out.getAttribute('position'), n = out.getAttribute('normal'), c = out.getAttribute('aTint');
  for (let i = 0; i < p.count; i++) {
    // the lamp is as wide as the door, so what lies beside its middle is not darker
    const [x, y, z] = [-p.getX(i) * 0.6, HALL.lamp[1] - p.getY(i), HALL.lamp[2] - p.getZ(i)];
    const d = Math.hypot(x, y, z);
    const facing = Math.max(0, (x * n.getX(i) + y * n.getY(i) + z * n.getZ(i)) / d);
    // it does not shine far into the passage, and some of the light outside comes in at the door
    const reach = Math.max(0, 1 - Math.max(0, HALL.at - p.getZ(i)) / 0.8);
    const door = Math.max(0, 1 - (HALL.from - p.getZ(i)) / 0.9) * (0.35 + 0.65 * Math.max(0, n.getZ(i)));
    const k = tone * (G.dark + (reach * G.lamp * (0.15 + 0.85 * facing)) / (0.18 + d * d) + G.door * door);
    c.setXYZ(i, k * G.tint[0], k * G.tint[1], k * G.tint[2]);
  }
  return out;
}

/** The gatehouse with an open door and a passage into the bunker, so soldiers come out of somewhere. */
export function gatehouseClose(): BufferGeometry {
  const plain = (g: BufferGeometry, color: string) => part(g, KIND.Plain, color);
  const { half, top, floor, from, at, narrow, low, to } = HALL;
  const wall = (wide: number, high: number, across: number, up: number) => new PlaneGeometry(wide, high, across, up);
  /** Two walls, floor and ceiling of a room between two distances. */
  const room = (wide: number, high: number, near: number, far: number, cells: number) => {
    const deep = near - far, mid = (near + far) / 2, up = (high + floor) / 2;
    return [
      lit(wall(deep, high - floor, cells, 4).rotateY(Math.PI / 2).translate(-wide, up, mid), 1),
      lit(wall(deep, high - floor, cells, 4).rotateY(-Math.PI / 2).translate(wide, up, mid), 1),
      lit(wall(2 * wide, deep, 6, cells).rotateX(-Math.PI / 2).translate(0, floor, mid), 1.2),
      lit(wall(2 * wide, deep, 6, cells).rotateX(Math.PI / 2).translate(0, high, mid), 0.7),
    ];
  };
  const parts = [
    // two posts and the lintel
    ...[-1, 1].map((s) => plain(profile([[1.6, 0], [1.6, 1.84], [2.5, 1.84], [3.42, 1.56], [3.42, 0]], 0.29, ROUND, 3).translate(s * 0.855, 0, 0), B.rib)),
    plain(profile([[1.6, top], [1.6, 1.84], [2.5, 1.84], [3.42, 1.56], [3.42, top]], 1.46, ROUND, 3), B.rib),
    // the hatch over the room, with a grille
    plain(profile([[2.1, 1.8], [2.1, 1.92], [2.52, 1.92], [3.3, 1.68], [3.3, 1.55]], 0.95, 0.03, 3), B.trim),
    ...[0.12, 0.27, 0.42, 0.57, 0.72].map((up) => plain(lay(new BoxGeometry(0.74, 0.05, 0.03).translate(0, up, 0.03), [[3.3, 1.68], [2.52, 1.92]]), B.shell)),
    // a second frame inside the first, and the edge of the door that slid up behind the lintel
    ...[-1, 1].map((s) => plain(box(0.05, top - floor, 0.1, [s * (half - 0.005), (top + floor) / 2, 3.27]), B.trim)),
    plain(box(2 * half, 0.09, 0.07, [0, top - 0.03, 3.2]), B.pale),
    plain(plan(plate(half + 0.02, 3.18, 3.6, 0.03), 0.05, 0.015), B.pale),
    ...[-1, 1].map((s) => plain(bolts([[3.42, 0], [3.42, 1.5]], [[s * 0.87, 0.24], [s * 0.87, 0.62], [s * 0.87, 1.0], [s * 0.87, 1.38]], ROUND, 0.036), B.pale)),
    // the lamp over the door, in its housing
    plain(profile([[3.36, 1.42], [3.36, 1.53], [3.5, 1.53], [3.53, 1.5], [3.53, 1.42]], 1.5, 0.012), B.trim),
    part(box(1.36, 0.035, 0.03, [0, 1.447, 3.53]), KIND.Light, B.close.bulb),
    // the room and its lamp, its back wall in a frame around the opening, the passage
    ...room(half, top, from, at, 6),
    part(box(0.5, 0.02, 0.07, [0, top - 0.02, HALL.lamp[2]]), KIND.Light, B.close.bulb),
    ...[-1, 1].map((s) => lit(wall(half - narrow, top - floor, 2, 5).translate((s * (half + narrow)) / 2, (top + floor) / 2, at), 0.9)),
    lit(wall(2 * narrow, top - low, 4, 1).translate(0, (top + low) / 2, at), 0.9),
    ...[-1, 1].map((s) => lit(box(0.07, low - floor, 0.06, [s * (narrow + 0.02), (low + floor) / 2, at + 0.02]), 1.7)),
    lit(box(2 * narrow + 0.11, 0.07, 0.06, [0, low + 0.02, at + 0.02]), 1.7),
    ...room(narrow, low, at, to, 8),
    lit(wall(2 * narrow, low - floor, 2, 2).translate(0, (low + floor) / 2, to), 1),
  ];
  for (const s of [-1, 1]) {
    // a post and a kick plate along each wall of the room, a rib in the passage
    parts.push(lit(box(0.05, top - floor, 0.12, [s * (half - 0.02), (top + floor) / 2, 2.86]), 1.5));
    parts.push(lit(box(0.03, 0.2, from - at - 0.12, [s * (half - 0.012), floor + 0.1, (from + at) / 2]), 0.75));
    parts.push(lit(box(0.05, low - floor, 0.08, [s * (narrow - 0.02), (low + floor) / 2, 2.1]), 1.5));
    // the lights that fill up until the next unit is ready, in a frame
    const strip = new BoxGeometry(0.13, 0.05, 1.12);
    const uv = strip.getAttribute('uv'), p = strip.getAttribute('position');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 - p.getZ(i) / 1.12, 0);
    const lean = Math.atan2(0.28, 0.92);
    parts.push(part(strip.rotateX(lean), KIND.Meter, white, [s * 0.74, 1.805, 2.92]));
    parts.push(plain(plan(plate(0.105, -0.61, 0.61, 0.03), 0.07, 0.012).translate(0, -0.05, 0).rotateX(lean), B.trim).translate(s * 0.74, 1.79, 2.92));
  }
  return join(parts);
}
