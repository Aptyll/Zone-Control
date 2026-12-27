/**
 * The letters of the big words at the start and at the end of a match, drawn for this game: strokes of one thickness, and
 * every corner that other letters round is cut at 45 degrees, like the slabs of the console and the roofs of the bunkers.
 * Capitals and digits, because titles are nothing else. cut.ts makes steel of them.
 *
 * A letter is HIGH high. A stroke is given by the line along its middle, so one that runs at RIDGE touches the edge. What
 * goes on past the top or the bottom is cut off level there.
 */
export const HIGH = 100;
const THICK = 21;
/** Half a stroke. Its sides slope at 45 degrees, so this is also how high the ridge along its middle is. */
export const RIDGE = THICK / 2;

/** How much of a corner is cut, along the middle of the stroke. */
const CUT = 14;
/** The strokes at the left, at the top and at the bottom of a letter. The bar in its middle is a little too high, or it would look as if it had slipped. */
const [L, T, B, BAR] = [RIDGE, RIDGE, HIGH - RIDGE, 49];

export type Point = readonly [x: number, y: number];
type Line = readonly Point[];

interface Letter {
  readonly wide: number;
  readonly strokes: readonly Line[];
}

/** `strokes` gets the middle of the stroke at the right. */
const letter = (wide: number, strokes: (r: number) => Line[]): Letter => ({ wide, strokes: strokes(wide - RIDGE) });
/** A closed line with its four corners cut. */
const ring = (l: number, t: number, r: number, b: number, cut = CUT): Line => (
  [[l + cut, t], [r - cut, t], [r, t + cut], [r, b - cut], [r - cut, b], [l + cut, b], [l, b - cut], [l, t + cut], [l + cut, t]]
);

const LETTERS: Readonly<Record<string, Letter>> = {
  A: letter(88, (r) => [[[L, HIGH], [L, T + 27], [L + 27, T], [r - 27, T], [r, T + 27], [r, HIGH]], [[L, 67], [r, 67]]]),
  B: letter(84, (r) => [
    [[L, T], [r - 5 - CUT, T], [r - 5, T + CUT], [r - 5, BAR - CUT], [r - 5 - CUT, BAR], [L, BAR], [L, T]],
    [[L, BAR], [r - CUT, BAR], [r, BAR + CUT], [r, B - CUT], [r - CUT, B], [L, B], [L, BAR]],
  ]),
  C: letter(82, () => [[[82, T], [L + CUT, T], [L, T + CUT], [L, B - CUT], [L + CUT, B], [82, B]]]),
  D: letter(86, (r) => [[[L, T], [r - 22, T], [r, T + 22], [r, B - 22], [r - 22, B], [L, B], [L, T]]]),
  E: letter(74, () => [[[74, T], [L, T], [L, B], [74, B]], [[L, BAR], [67, BAR]]]),
  F: letter(73, () => [[[73, T], [L, T], [L, HIGH]], [[L, 53], [64, 53]]]),
  G: letter(87, (r) => [[[84, T], [L + CUT, T], [L, T + CUT], [L, B - CUT], [L + CUT, B], [r - CUT, B], [r, B - CUT], [r, 54], [43, 54]]]),
  H: letter(87, (r) => [[[L, 0], [L, HIGH]], [[r, 0], [r, HIGH]], [[L, BAR], [r, BAR]]]),
  I: letter(THICK, () => [[[L, 0], [L, HIGH]]]),
  J: letter(76, (r) => [[[r, 0], [r, B - CUT], [r - CUT, B], [L + CUT, B], [L, B - CUT], [L, 64]]]),
  K: letter(87, () => [[[L, 0], [L, HIGH]], [[88, -14], [L + 9, BAR], [88, HIGH + 14]]]),
  L: letter(70, () => [[[L, 0], [L, B], [70, B]]]),
  M: letter(106, (r) => [[[L, HIGH], [L, -8], [53, 64], [r, -8], [r, HIGH]]]),
  N: letter(90, (r) => [[[L, HIGH], [L, -9], [r, HIGH + 9], [r, 0]]]),
  O: letter(88, (r) => [ring(L, T, r, B)]),
  P: letter(82, (r) => [[[L, HIGH], [L, T], [r - CUT, T], [r, T + CUT], [r, 62 - CUT], [r - CUT, 62], [L, 62]]]),
  Q: letter(90, (r) => [ring(L, T, r, B), [[53, 62], [87, HIGH + 13]]]),
  R: letter(85, (r) => [[[L, HIGH], [L, T], [r - CUT, T], [r, T + CUT], [r, 60 - CUT], [r - CUT, 60], [L, 60]], [[40, 60], [82, HIGH + 12]]]),
  S: letter(82, (r) => [[[79, T], [L + CUT, T], [L, T + CUT], [L, BAR - CUT], [L + CUT, BAR], [r - CUT, BAR], [r, BAR + CUT], [r, B - CUT], [r - CUT, B], [1, B]]]),
  T: letter(80, () => [[[0, T], [80, T]], [[40, T], [40, HIGH]]]),
  U: letter(87, (r) => [[[L, 0], [L, B - CUT], [L + CUT, B], [r - CUT, B], [r, B - CUT], [r, 0]]]),
  V: letter(94, () => [[[5, -14], [47, 88], [89, -14]]]),
  W: letter(126, () => [[[7, -14], [36.5, 91], [63, 18], [89.5, 91], [119, -14]]]),
  X: letter(92, () => [[[4, -10], [88, HIGH + 10]], [[88, -10], [4, HIGH + 10]]]),
  Y: letter(90, () => [[[5, -10], [45, 55], [85, -10]], [[45, 55], [45, HIGH]]]),
  Z: letter(80, () => [[[0, T], [61, T], [19, B], [80, B]]]),
  0: letter(80, (r) => [ring(L, T, r, B)]),
  1: letter(46, (r) => [[[5, 23], [r - 11, T], [r, T], [r, HIGH]]]),
  2: letter(80, (r) => [[[2, T], [r - CUT, T], [r, T + CUT], [r, BAR - CUT], [r - CUT, BAR], [L + CUT, BAR], [L, BAR + CUT], [L, B], [80, B]]]),
  3: letter(80, (r) => [
    [[2, T], [r - 3 - CUT, T], [r - 3, T + CUT], [r - 3, BAR - CUT], [r - 3 - CUT, BAR], [18, BAR]],
    [[18, BAR], [r - CUT, BAR], [r, BAR + CUT], [r, B - CUT], [r - CUT, B], [1, B]],
  ]),
  4: letter(86, (r) => [[[L, 0], [L, 64], [86, 64]], [[r - 9, 24], [r - 9, HIGH]]]),
  5: letter(80, (r) => [[[78, T], [L, T], [L, 45], [r - CUT, 45], [r, 45 + CUT], [r, B - CUT], [r - CUT, B], [1, B]]]),
  6: letter(82, (r) => [[[74, T], [L + CUT, T], [L, T + CUT], [L, B - CUT], [L + CUT, B], [r - CUT, B], [r, B - CUT], [r, 46 + CUT], [r - CUT, 46], [L, 46]]]),
  7: letter(76, (r) => [[[0, T], [r, T], [r, 32], [27, HIGH + 12]]]),
  8: letter(82, (r) => [ring(L + 3, T, r - 3, BAR, 11), ring(L, BAR, r, B, 12)]),
  9: letter(82, (r) => [[[8, B], [r - CUT, B], [r, B - CUT], [r, T + CUT], [r - CUT, T], [L + CUT, T], [L, T + CUT], [L, 54 - CUT], [L + CUT, 54], [r, 54]]]),
};
const SPACE = 34;

/** Two letters whose shapes leave a hole between them stand closer together. */
const CLOSER: Readonly<Record<string, number>> = {
  AT: 10, TA: 10, AV: 12, VA: 12, AY: 12, YA: 10, LT: 12, LY: 12, FA: 7, PA: 8, YE: 5, VE: 3, EV: 3, EY: 3, RY: 4, RT: 4, TO: 3, OT: 3, YO: 5, OY: 5, KE: 2, YB: 4, 'Y ': 8, ' Y': 8,
};

/** Where each letter begins and how wide all of them are, with `gap` between two. Nothing if there is one that is not drawn here. */
export function lineOf(words: string, gap: number): { at: number[]; wide: number } | null {
  const at: number[] = [];
  let x = 0;
  for (const [i, c] of [...words].entries()) {
    const wide = c === ' ' ? SPACE : LETTERS[c]?.wide;
    if (!wide) return null;
    if (i) x += gap - (CLOSER[words[i - 1] + c] ?? 0);
    at.push(x);
    x += wide;
  }
  return { at, wide: x };
}

/** A straight piece of a stroke. */
export interface Piece {
  readonly from: Point;
  readonly along: Point;
  /** The lines that end it, with the direction into it. At a `free` end the steel slopes down, at the others it goes on in another piece. */
  readonly ends: ReadonlyArray<{ readonly at: Point; readonly into: Point; readonly free: boolean }>;
}

const direction = ([x, y]: Point, [a, b]: Point): Point => {
  const long = Math.hypot(a - x, b - y);
  return [(a - x) / long, (b - y) / long];
};

/** All pieces of a letter. Two that follow each other meet in the line that halves the angle between them. */
export function piecesOf(c: string): Piece[] {
  const { strokes } = LETTERS[c];
  const all = strokes.map((line) => line.slice(1).map((to, i) => ({ a: line[i], b: to, along: direction(line[i], to) })));
  const same = (p: Point, q: Point) => p[0] === q[0] && p[1] === q[1];
  /** This end lies in the middle of another stroke, or at one of its corners like the foot of a Y. */
  const meets = (p: Point) => strokes.some((line) => line.slice(1, -1).some((q) => same(p, q))) || all.flat().some(({ a, b, along: [dx, dy] }) => {
    if (same(p, a) || same(p, b)) return false;
    const [x, y] = [p[0] - a[0], p[1] - a[1]];
    const at = x * dx + y * dy;
    return Math.abs(x * dy - y * dx) < 0.5 && at > 0 && at < Math.hypot(b[0] - a[0], b[1] - a[1]);
  });
  const free = (p: Point) => !meets(p) && strokes.filter((line) => same(p, line[0]) || same(p, line.at(-1)!)).length < 2;
  return all.flatMap((parts, k) => {
    const closed = same(strokes[k][0], strokes[k].at(-1)!);
    return parts.map(({ a, b, along }, i) => {
      const [before, after] = [closed || i > 0 ? parts.at(i - 1) : null, closed || i < parts.length - 1 ? parts[(i + 1) % parts.length] : null];
      const between = (other: Point, sign: number): Point => direction([0, 0], [sign * (along[0] + other[0]), sign * (along[1] + other[1])]);
      return {
        from: a, along,
        ends: [
          before ? { at: a, into: between(before.along, 1), free: false } : { at: a, into: along, free: free(a) },
          after ? { at: b, into: between(after.along, -1), free: false } : { at: b, into: [-along[0], -along[1]] as Point, free: free(b) },
        ],
      };
    });
  });
}

/** What steelAt found. There is only one, because it is asked for every pixel. */
const spot = { high: 0, x: 0, y: 0 };

/**
 * How high the steel is at a spot of a letter, which is also how far it is to its edge, and in which direction the side
 * there looks. Where strokes cross, the higher one counts, so their ridges run into each other. Below 0 it is outside.
 */
export function steelAt(pieces: readonly Piece[], x: number, y: number): Readonly<typeof spot> {
  spot.high = -Infinity;
  for (const { from, along, ends } of pieces) {
    const across = (y - from[1]) * along[0] - (x - from[0]) * along[1];
    let high = RIDGE - Math.abs(across);
    if (high <= spot.high) continue;
    const side = across < 0 ? -1 : 1;
    let [nx, ny] = [-along[1] * side, along[0] * side];
    let inside = true;
    for (const { at, into, free } of ends) {
      const far = (x - at[0]) * into[0] + (y - at[1]) * into[1];
      if (free) {
        if (far < high) [high, nx, ny] = [far, -into[0], -into[1]];
      } else if (far < 0) {
        inside = false;
        break;
      }
    }
    if (!inside) continue;
    if (y < high) [high, nx, ny] = [y, 0, -1];
    if (HIGH - y < high) [high, nx, ny] = [HIGH - y, 0, 1];
    if (high > spot.high) [spot.high, spot.x, spot.y] = [high, nx, ny];
  }
  return spot;
}
