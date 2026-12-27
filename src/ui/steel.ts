import type { Block } from '../team/signals';
import './steel.css';

/**
 * The console is one piece of steel with everything set into it: the minimap, the clock, the tabs with the selection, and
 * at the other side the orders. This draws the steel around whatever is there right now. Its outline stays parallel to the
 * parts: where one ends higher than the next it slopes down at 45 degrees, and where they end its corners are cut, and
 * those of the parts there with them. At the edges of the screen there is none, because the console goes on there. Guide:
 * docs/visuals/hud.md.
 */

/** Sizes in HUD pixels. How wide the rim is and how much of a corner is cut is in style.css (--rim and --cut). */
const LOOK = {
  /**
   * How the light runs out over each piece of it: from this far above the lower edge of the screen to below it, and over so
   * many times the width of the piece. So all pieces are equally light, and it stays where it is when parts come and go on them.
   * It catches the upper left corner and is mostly gone at the other end. Without that the steel was a line around the parts.
   */
  light: { from: -300, to: 40, wide: 2, shades: [[0, '#69737e'], [0.22, '#4a525b'], [0.6, '#30363d'], [1, '#22272c']] },
  /** Fine lines, as if it was brushed from left to right, and the upright bars between two parts from top to bottom. */
  grain: { width: 512, height: 256, strength: 0.045 },
  /** The same on the keys, which are larger pieces of it (`--grain` in style.css). */
  keys: 0.07,
  /** How bright an edge is that faces the light, and how dark one that faces away. From the outside in, one pixel each: a bar at the right or at the lower side lies in the shade. */
  edges: [{ light: 0.32, dark: 0.7 }, { light: 0.1, dark: 0.58 }, { light: 0, dark: 0.5 }, { light: 0, dark: 0.42 }, { light: 0, dark: 0.34 }],
  /** The edge around a part that is set into it. It faces the other way. */
  lip: { light: 0.12, dark: 0.55 },
  /** Along a slope the steel is a bar, too. What is left of one that is at least this large is a dark plate, sunk into it: its colors from top to bottom. */
  plate: { least: 40, face: ['#101316', '#1d2227'] },
  /** A slope that ends no further than this from the cut corner above it goes all the way, so the two are one straight line. */
  straight: 16,
  seam: '#050608',
  shadow: { x: 9, y: 5, blur: 9, color: 'rgba(0, 0, 0, 0.6)' },
  /** The canvas ends this far beside the steel, where nothing is left of its shadow. */
  margin: 24,
} as const;

/** Where the light comes from: the upper left, and more from above, like on the slabs and on the board. */
const SUN = [-0.5, -0.86] as const;

/** How much more of a corner is cut, for each pixel that a line lies further out, if the two are to stay parallel. */
const DIAGONAL = 2 - Math.SQRT2;
/** The black edge of a slab is cut a little more than its face, by this factor (`.slab` in style.css). */
const CUT = 1.24;

type Edge = { readonly light: number; readonly dark: number };
export type Point = readonly [x: number, y: number];
export type Box = readonly [left: number, top: number, right: number, bottom: number];

/** A corner of an outline that runs clockwise. */
interface Corner {
  at: Point;
  /** The directions of the edges before and after it, and how long they are. */
  from: Point;
  to: Point;
  before: number;
  after: number;
  /** It sticks out. The others are where two parts meet. */
  out: boolean;
  /** How much of it is cut off, or how large the slope in it is. */
  cut: number;
}

/** What encloses these boxes together. Boxes that only touch with a corner have an outline each. */
export function outlines(boxes: readonly Box[]): Corner[][] {
  const lines = (i: 0 | 1) => [...new Set(boxes.flatMap((b) => [b[i], b[i + 2]]))].sort((a, b) => a - b);
  const [xs, ys] = [lines(0), lines(1)];
  const full = (i: number, j: number) => boxes.some((b) => b[0] <= xs[i] && b[2] > xs[i] && b[1] <= ys[j] && b[3] > ys[j]);
  // every edge between inside and outside, by the point where it begins
  const next = new Map<string, Array<[number, number]>>();
  const edge = (i: number, j: number, to: [number, number]) => {
    const from = String([i, j]);
    next.set(from, [...(next.get(from) ?? []), to]);
  };
  xs.forEach((_x, i) => ys.forEach((_y, j) => {
    if (!full(i, j)) return;
    if (!full(i, j - 1)) edge(i, j, [i + 1, j]);
    if (!full(i + 1, j)) edge(i + 1, j, [i + 1, j + 1]);
    if (!full(i, j + 1)) edge(i + 1, j + 1, [i, j + 1]);
    if (!full(i - 1, j)) edge(i, j + 1, [i, j]);
  }));
  const all: Corner[][] = [];
  for (const [start, first] of next) {
    while (first.length) {
      const found: Point[] = [];
      let at = start;
      let [di, dj] = [0, 0];
      do {
        const [i, j] = at.split(',').map(Number);
        const ways = next.get(at)!;
        // two boxes touch here: around the one it came along
        const turn = ways.findIndex(([x, y]) => di * (y - j) - dj * (x - i) > 0);
        const [[ni, nj]] = ways.splice(ways.length > 1 ? Math.max(0, turn) : 0, 1);
        if (ni - i !== di || nj - j !== dj) found.push([xs[i], ys[j]]);
        [di, dj] = [ni - i, nj - j];
        at = String([ni, nj]);
      } while (at !== start);
      all.push(corners(found));
    }
  }
  return all;
}

function corners(points: Point[]): Corner[] {
  // the first point may lie in the middle of an edge
  const real = points.filter(([x, y], i) => {
    const [a, b] = [points.at(i - 1)!, points[(i + 1) % points.length]];
    return !(a[0] === x && x === b[0]) && !(a[1] === y && y === b[1]);
  });
  return real.map((at, i) => {
    const [a, b] = [real.at(i - 1)!, real[(i + 1) % real.length]];
    const before = Math.abs(at[0] - a[0]) + Math.abs(at[1] - a[1]);
    const after = Math.abs(b[0] - at[0]) + Math.abs(b[1] - at[1]);
    const from: Point = [(at[0] - a[0]) / before, (at[1] - a[1]) / before];
    const to: Point = [(b[0] - at[0]) / after, (b[1] - at[1]) / after];
    return { at, from, to, before, after, out: from[0] * to[1] - from[1] * to[0] > 0, cut: 0 };
  });
}

/**
 * Slopes of up to `slope` between two parts, so that a step that is no higher is nothing but slope, and `cut` off every
 * corner that sticks out. Where less than `straight` is left between a slope and such a corner, the slope takes it.
 */
export function shape(all: readonly Corner[], cut: (c: Corner) => number, slope: number, straight = 0): Corner[] {
  const beside = (i: number) => [all.at(i - 1)!, all[(i + 1) % all.length]];
  const slopes = all.map((c, i) => {
    if (c.out) return 0;
    const [a, b] = beside(i);
    const most = Math.min(a.out ? c.before : c.before / 2, b.out ? c.after : c.after / 2); // two in one gap share it
    const left = [a.out && cut(a) ? c.before - cut(a) - slope : 0, b.out && cut(b) ? c.after - cut(b) - slope : 0];
    return Math.min(slope + Math.max(0, ...left.filter((l) => l < straight)), most);
  });
  return all.map((c, i) => {
    if (!c.out) return { ...c, cut: slopes[i] };
    const [a, b] = beside(i);
    const room = Math.min(a.out ? Infinity : c.before - slopes.at(i - 1)!, b.out ? Infinity : c.after - slopes[(i + 1) % all.length]);
    return { ...c, cut: room > 0 ? Math.min(cut(c), room) : 0 };
  });
}

/** The points of an outline with its corners cut. */
export function points(all: Corner[]): Point[] {
  const found = all.flatMap(({ at: [x, y], from, to, cut }): Point[] => (cut ? [[x - from[0] * cut, y - from[1] * cut], [x + to[0] * cut, y + to[1] * cut]] : [[x, y]]));
  // where a slope takes a whole edge, it ends where the next one begins
  return found.filter(([x, y], i) => Math.hypot(x - found.at(i - 1)![0], y - found.at(i - 1)![1]) > 0.01);
}

/** The edges of a closed line, moved inwards. */
export function inset(line: readonly Point[], by: number): Point[] {
  const sides = line.map(([x, y], i) => {
    const [a, b] = line[(i + 1) % line.length];
    const long = Math.hypot(a - x, b - y);
    const [dx, dy] = [(a - x) / long, (b - y) / long];
    return { x: x - dy * by, y: y + dx * by, dx, dy };
  });
  return sides.map((b, i) => {
    const a = sides.at(i - 1)!;
    const across = a.dx * b.dy - a.dy * b.dx;
    if (Math.abs(across) < 1e-6) return [b.x, b.y];
    const t = ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / across;
    return [a.x + a.dx * t, a.y + a.dy * t];
  });
}

/** Names a corner that sticks out like `data-cut` does (style.css). */
const NAMES: Record<string, string> = { '1,0': 'tl', '0,1': 'tr', '-1,0': 'br', '0,-1': 'bl' };
const nameOf = (c: Corner): string => NAMES[String(c.to.map(Math.round))];

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

let brushed: HTMLCanvasElement | null = null;
/** A piece of brushed steel, white and black on nothing. It can be put side by side. */
function grain(): HTMLCanvasElement {
  if (brushed) return brushed;
  const { width, height } = LOOK.grain;
  brushed = Object.assign(document.createElement('canvas'), { width, height });
  const g = brushed.getContext('2d')!;
  const image = g.createImageData(width, height);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < height; y++) {
    // scratches that begin and end somewhere in this line: long ones, and shorter ones among them. Without an end they were the lines of an old screen
    const scratches = [[5, 1.5], [17, 0.9]].map(([many, strong]) => ({ many, strong, at: Array.from({ length: many }, () => random() - 0.5) }));
    for (let x = 0; x < width; x++) {
      const v = Math.max(-1, Math.min(1, scratches.reduce((sum, { many, strong, at }) => {
        const k = (x / width) * many;
        const part = k % 1;
        return sum + strong * mix(at[Math.floor(k)], at[(Math.floor(k) + 1) % many], part * part * (3 - 2 * part));
      }, 0.3 * (random() - 0.5))));
      image.data.set([v > 0 ? 255 : 0, v > 0 ? 255 : 0, v > 0 ? 255 : 0, 255 * Math.abs(v)], 4 * (y * width + x));
    }
  }
  g.putImageData(image, 0, 0);
  return brushed;
}

/** Gives this steel to the keys, too. It takes a moment, and until then they are smooth. */
let given = false;
function giveKeys(): void {
  if (given) return;
  given = true;
  const tile = Object.assign(document.createElement('canvas'), { width: LOOK.grain.width, height: LOOK.grain.height });
  const g = tile.getContext('2d')!;
  g.globalAlpha = LOOK.keys;
  g.drawImage(grain(), 0, 0);
  tile.toBlob((picture) => picture && document.documentElement.style.setProperty('--grain', `url("${URL.createObjectURL(picture)}")`));
}

function trace(g: CanvasRenderingContext2D, lines: ReadonlyArray<readonly Point[]>): void {
  g.beginPath();
  for (const line of lines) {
    line.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
  }
}

/** A thin line along the inside of an outline, from `a` to `b` pixels away from it, each side as light as it faces the sun. */
function edges(g: CanvasRenderingContext2D, line: readonly Point[], a: number, b: number, { light, dark }: Edge, facing = 1): void {
  const [outer, inner] = [inset(line, a), inset(line, b)];
  line.forEach(([x, y], i) => {
    const k = (i + 1) % line.length;
    const [dx, dy] = [line[k][0] - x, line[k][1] - y];
    const sun = (facing * (dy * SUN[0] - dx * SUN[1])) / Math.hypot(dx, dy);
    trace(g, [[outer[i], outer[k], inner[k], inner[i]]]);
    g.fillStyle = sun > 0 ? `rgba(255, 255, 255, ${(light * sun).toFixed(3)})` : `rgba(0, 0, 0, ${(-dark * sun).toFixed(3)})`;
    g.fill();
  });
}

/** What is left of a slope between the bar along it and the two parts: a triangle, clockwise. */
function plateIn({ at: [x, y], from, to, cut }: Corner, rim: number): Point[] {
  const long = cut - rim * Math.SQRT2;
  return [[x - from[0] * long, y - from[1] * long], [x + to[0] * long, y + to[1] * long], [x, y]];
}

/**
 * For so many frames it looks at its parts after a change. A part that begins to move is still where it was until the browser
 * has started its animation, which takes a few frames on a busy or a fast screen. With three looks the steel sometimes stood
 * there empty for a moment.
 */
const LOOKS = 12;

export class Steel {
  private readonly canvas = document.createElement('canvas');
  /** Takes the clicks on the steel, or they would go to the ground behind it. */
  private readonly solid = document.createElement('i');
  /** Where its parts were when it was drawn. */
  private was: string | null = null;
  /** Which corners of each part are cut, as in `data-cut` (style.css). */
  private cuts: string[] = [];
  /** Where its parts stand, in window pixels, so that pins on the battlefield can stay clear of them. */
  taken: Block[] = [];
  /** For how many frames it still looks at its parts, because they may have changed. */
  private looks: number = LOOKS;

  /** `side` is the corner of `root` that it starts from, `parts` finds what is set into it, and slopes are up to `slope` large. */
  constructor(private readonly root: HTMLElement, private readonly side: 'left' | 'right' | 'middle', private readonly parts: string, private readonly slope: number) {
    this.canvas.className = 'steelwork';
    this.solid.className = 'steelwork solid';
    for (const e of [this.canvas, this.solid]) e.dataset.side = side;
    root.prepend(this.canvas, this.solid);
    for (const type of ['pointerdown', 'mousedown'] as const) this.solid.addEventListener(type, (e) => this.pass(e));
    giveKeys();
  }

  /** After the size of the HUD changed. */
  reset(): void {
    this.was = null;
    this.look();
  }

  /** Parts may have come or gone. It looks at them at the end of this frame, and follows one that is on its way until it is there. */
  look(): void {
    this.looks = LOOKS;
  }

  /** The last thing in every frame. */
  frame(): void {
    if (!this.looks) return;
    this.looks--;
    // in pixels of the screen, as seen from its corner, so everything falls on whole ones. The canvas moves with the parts when they come in
    const corner = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const at = (v: number) => Math.round(v * dpr);
    const edge = corner[this.side === 'right' ? 'right' : 'left'];
    const parts: HTMLElement[] = [];
    const boxes: Box[] = [];
    for (const e of this.root.querySelectorAll<HTMLElement>(this.parts)) {
      const r = e.getBoundingClientRect();
      // what comes out from behind the part below it (`#low`) ends there
      const bottom = Math.min(r.bottom, e.closest('#hud > *')!.getBoundingClientRect().bottom);
      if (!r.width || getComputedStyle(e).visibility === 'hidden') continue;
      if (bottom - r.top < 1) { // still below the edge, so it is on its way. The buttons at the end of a match come up from there
        this.look();
        continue;
      }
      parts.push(e);
      boxes.push([at(r.left - edge), at(r.top - corner.bottom), at(r.right - edge), at(bottom - corner.bottom)]);
    }
    const now = boxes.join(' ');
    if (now !== this.was) {
      this.was = now;
      this.look();
      this.taken = boxes.map(([left, top, right, bottom]) => ({ left: edge + left / dpr, right: edge + right / dpr, top: corner.bottom + top / dpr, bottom: corner.bottom + bottom / dpr }));
      if (boxes.length) this.draw(boxes, dpr);
      else for (const { style } of [this.canvas, this.solid]) style.width = style.height = '0';
    }
    // a new part can stand where another one did
    parts.forEach((e, i) => {
      if (e.dataset.cut !== this.cuts[i]) e.dataset.cut = this.cuts[i];
    });
  }

  private draw(boxes: readonly Box[], dpr: number): void {
    const style = getComputedStyle(this.root);
    const size = (name: string) => parseFloat(style.getPropertyValue(name));
    const dots = size('--ui') * dpr;
    const rim = Math.round(size('--rim') * dots);
    const cut = CUT * size('--cut') * dots - DIAGONAL * size('--half') * dots;
    const around = this.root.getBoundingClientRect();
    const [wide, high] = [Math.round(around.width * dpr), Math.round(around.height * dpr)];
    const inward = this.side === 'right' ? -1 : 1;
    const onScreen = ([x, y]: Point) => y < 0 && y > -high && inward * x > 0 && inward * x < wide;

    const outer = outlines(boxes.map(([l, t, r, b]): Box => [l - rim, t - rim, r + rim, b + rim]))
      .map((o) => shape(o, (c) => (onScreen(c.at) ? cut + DIAGONAL * rim : 0), this.slope * dots, LOOK.straight * dots));
    // the corner of a part is cut where the one around it is
    const cuts = new Set(outer.flat().filter((c) => c.out && c.cut).map((c) => `${nameOf(c)} ${c.at}`));
    const isCut = (name: string, x: number, y: number) => cuts.has(`${name} ${[x, y]}`);
    this.cuts = boxes.map(([l, t, r, b]) => (
      [isCut('tl', l - rim, t - rim) && 'tl', isCut('tr', r + rim, t - rim) && 'tr', isCut('br', r + rim, b + rim) && 'br', isCut('bl', l - rim, b + rim) && 'bl'].filter(Boolean).join(' ')
    ));
    const cutLike = (c: Corner) => (isCut(nameOf(c), c.at[0] + rim * (c.from[0] - c.to[0]), c.at[1] + rim * (c.from[1] - c.to[1])) ? cut : 0);
    const holes = outlines(boxes).map((o) => points(shape(o, cutLike, 0)));

    const margin = Math.ceil(LOOK.margin * dots);
    const reach = Math.min(wide, Math.max(...boxes.flatMap(([l, , r]) => [inward * l, inward * r])) + margin);
    const height = margin - Math.min(...boxes.map((b) => b[1]));
    const { canvas, solid } = this;
    [canvas.width, canvas.height] = [reach, height];
    for (const { style } of [canvas, solid]) [style.width, style.height] = [`${reach / dots}px`, `${height / dots}px`];
    const left = this.side === 'right' ? -reach : 0;
    const lines = outer.map(points);
    // one line around all of them, that goes back to its start between two
    const ring = lines.flatMap((l) => [...l, l[0], lines[0][0]]).map(([x, y]) => `${((x - left) / dots).toFixed(2)}px ${((y + height) / dots).toFixed(2)}px`);
    solid.style.clipPath = `polygon(${ring.join(', ')})`;

    const g = canvas.getContext('2d')!;
    g.translate(-left, height);
    const px = (n: number) => Math.max(1, Math.round(n * dots));
    const one = px(1);
    // its shadow, and a black line around it
    const { x, y, blur, color } = LOOK.shadow;
    g.save();
    Object.assign(g, { shadowColor: color, shadowOffsetX: x * dots, shadowOffsetY: y * dots, shadowBlur: blur * dots, fillStyle: LOOK.seam, strokeStyle: LOOK.seam, lineWidth: 2 * one });
    trace(g, lines);
    g.fill();
    g.restore();
    trace(g, lines);
    Object.assign(g, { strokeStyle: LOOK.seam, lineWidth: 2 * one });
    g.stroke();

    // the steel
    g.save();
    trace(g, lines);
    g.clip();
    const pieces = lines.map((line) => {
      const across = line.map(([at]) => at);
      const [first, last] = [Math.min(...across), Math.max(...across)];
      const { from, to, wide, shades } = LOOK.light;
      const shine = g.createLinearGradient(first, from * dots, first + wide * (last - first), to * dots);
      for (const [k, c] of shades) shine.addColorStop(k, c);
      return { first, last, shine };
    });
    const brush = g.createPattern(grain(), 'repeat')!;
    const paint = () => {
      for (const { first, last, shine } of pieces) {
        g.fillStyle = shine;
        g.fillRect(first, -height, last - first, height);
      }
      g.globalAlpha = LOOK.grain.strength;
      g.fillStyle = brush;
      g.fillRect(left, -height, reach, height);
      g.globalAlpha = 1;
    };
    paint();
    // across a narrow bar those lines are only noise
    g.beginPath();
    for (const [l, t, r, b] of boxes) for (const x of [l - rim, r]) g.rect(x, t, rim, b - t);
    g.clip();
    brush.setTransform(new DOMMatrix().rotate(90));
    paint();
    g.restore();

    for (const line of lines) LOOK.edges.forEach((e, i) => edges(g, line, i * one, (i + 1) * one, e));
    for (const c of outer.flat()) {
      if (c.out || c.cut < LOOK.plate.least * dots) continue;
      const plate = plateIn(c, rim);
      const down = plate.map((p) => p[1]);
      const face = g.createLinearGradient(0, Math.min(...down), 0, Math.max(...down));
      LOOK.plate.face.forEach((color, i) => face.addColorStop(i, color));
      trace(g, [plate]);
      Object.assign(g, { fillStyle: face, strokeStyle: LOOK.seam, lineWidth: one });
      g.fill();
      g.stroke();
      edges(g, plate, -1.5 * one, -0.5 * one, LOOK.lip, -1);
    }
    // the parts have a black edge of their own, one pixel wide
    for (const line of holes) edges(g, line, -2 * one, -one, LOOK.lip, -1);
  }

  /** A click on the rim right beside a part is meant for it. */
  private pass(e: MouseEvent): void {
    const reach = parseFloat(getComputedStyle(this.root).getPropertyValue('--rim')) * parseFloat(getComputedStyle(this.root).getPropertyValue('--ui'));
    for (const part of this.root.querySelectorAll<HTMLElement>(this.parts)) {
      const r = part.getBoundingClientRect();
      if (e.clientX < r.left - reach || e.clientX > r.right + reach || e.clientY < r.top - reach || e.clientY > r.bottom + reach) continue;
      part.dispatchEvent(e instanceof PointerEvent ? new PointerEvent(e.type, e) : new MouseEvent(e.type, e));
      return;
    }
  }
}
