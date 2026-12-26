import { strokeOrder, type OrderKind } from '../render/feedback';

/*
 * The mouse pointer of the game, in a match as in the menus: an arrow of folded steel, lit from the same side as the board.
 * It stays the same over a button, which lights up under it. Guide: docs/visuals/hud.md, "The mouse pointer".
 */

const LOOK = {
  /** Near the edges of the window, browsers put their own arrow in the place of anything larger. In CSS pixels, like the rest. */
  box: 32,
  seam: '#050608',
  /** How wide the black edge is. */
  edge: 1.5,
  /** The colors at the tip and at the end of a wing: of a half that looks into the light, and of one that looks away from it. */
  lit: [[255, 255, 255], [221, 228, 234]],
  dim: [[154, 165, 176], [130, 141, 153]],
  shadow: { color: 'rgba(0, 0, 0, 0.5)', x: 1.5, y: 1, blur: 2.5 },
  order: { radius: 10, line: 2.2 },
};
type Point = readonly [x: number, y: number];
/** Where the light comes from. The shadows of soldiers and slabs fall the other way. */
const SUN: Point = [-0.87, -0.49];

/** Where the camera goes while the mouse is at an edge of the window: to the right and down, each -1, 0 or 1. */
export type Way = `${-1 | 0 | 1} ${-1 | 0 | 1}`;
/** `arrow` is the usual one, and `pull` holds the ground. */
export type Sign = 'arrow' | 'pull' | OrderKind | Way;

/** Clockwise from the tip: one wing, whose end is cut, the notch at the back, and the other wing. */
type Arrow = readonly [tip: Point, outer: Point, inner: Point, notch: Point, inner: Point, outer: Point];
const USUAL: Arrow = [[4, 4], [22.5, 16.7], [22.5, 19], [13.6, 18.5], [9.3, 27.5], [7, 27.5]];
/** To the right and to the upper left. The other ways are these two, turned. */
const STRAIGHT: Arrow = [[28, 16], [10, 24.5], [8, 24.5], [12.2, 16], [8, 7.5], [10, 7.5]];
const SLANTING: Arrow = [[4, 4], [24.5, 11.5], [24.5, 13.6], [14.4, 14.4], [13.6, 24.5], [11.5, 24.5]];
/** One of four around the place that is held. */
const SMALL: Arrow = [[29.5, 16], [24.3, 20.8], [23.1, 20.8], [23.1, 16], [23.1, 11.2], [24.3, 11.2]];

/** An arrow in the box, turned clockwise. */
const turned = (arrow: Arrow, quarters: number): Arrow =>
  arrow.map(([x, y]) => [[x, y], [LOOK.box - y, x], [LOOK.box - x, LOOK.box - y], [y, LOOK.box - x]][quarters]) as unknown as Arrow;

/** The arrows that a sign is made of. That of an order has none. */
export function arrowsOf(sign: Sign): Arrow[] {
  if (sign === 'go' || sign === 'attack') return [];
  if (sign === 'arrow') return [USUAL];
  if (sign === 'pull') return [0, 1, 2, 3].map((quarters) => turned(SMALL, quarters));
  const [x, y] = sign.split(' ').map(Number);
  const slanting = x !== 0 && y !== 0;
  const angle = Math.atan2(y, x) + (slanting ? 0.75 : 2) * Math.PI;
  return [turned(slanting ? SLANTING : STRAIGHT, Math.round(angle / (Math.PI / 2)) % 4)];
}

/** The place in the box that touches things. */
export function spotOf(sign: Sign): Point {
  if (sign === 'arrow') return [3, 3]; // in the black edge at the tip, like the arrow of the computer
  const all = arrowsOf(sign);
  return all.length === 1 ? all[0][0] : [LOOK.box / 2, LOOK.box / 2];
}

/** How bright each half of an arrow is, from 0 to 1. They meet in a ridge between the tip and the notch, so they look to different sides. */
export function lightOn([tip, right, , , , left]: Arrow): [number, number] {
  return [[tip, right], [left, tip]].map(([from, to]) => {
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    return Math.min(1, Math.max(0, 0.5 + (0.62 * (dy * SUN[0] - dx * SUN[1])) / Math.hypot(dx, dy)));
  }) as [number, number];
}

function trace(ctx: CanvasRenderingContext2D, points: readonly Point[]): void {
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y);
  ctx.closePath();
}

/** `dots` is how many pixels of the canvas one CSS pixel has. */
function drawArrow(ctx: CanvasRenderingContext2D, arrow: Arrow, dots: number): void {
  const { seam, edge, lit, dim, shadow } = LOOK;
  ctx.save();
  // a canvas does not scale its shadows
  Object.assign(ctx, { shadowColor: shadow.color, shadowOffsetX: shadow.x * dots, shadowOffsetY: shadow.y * dots, shadowBlur: shadow.blur * dots });
  ctx.fillStyle = ctx.strokeStyle = seam;
  ctx.lineWidth = 2 * edge;
  trace(ctx, arrow);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  const [tip, outerA, innerA, notch, innerB, outerB] = arrow;
  const light = lightOn(arrow);
  for (const [i, [outer, inner]] of [[outerA, innerA], [outerB, innerB]].entries()) {
    const color = ctx.createLinearGradient(...tip, ...outer);
    for (const end of [0, 1]) color.addColorStop(end, `rgb(${dim[end].map((v, c) => Math.round(v + (lit[end][c] - v) * light[i])).join()})`);
    ctx.fillStyle = color;
    trace(ctx, [tip, outer, inner, notch]);
    ctx.fill();
  }
}

function picture(sign: Sign, dots: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.round(LOOK.box * dots);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dots, dots);
  const middle = LOOK.box / 2;
  const { order, seam } = LOOK;
  if (sign === 'go' || sign === 'attack') strokeOrder(ctx, sign, middle, middle, order.radius, order.radius, order.line, seam);
  for (const arrow of arrowsOf(sign)) drawArrow(ctx, arrow, dots);
  return `url(${canvas.toDataURL()})`;
}

const made = new Map<string, string>();

/** A sign as a value for `cursor` in CSS, as sharp as the screen. */
export function pointer(sign: Sign): string {
  const dots = window.devicePixelRatio || 1;
  const key = `${sign} ${dots}`;
  let css = made.get(key);
  if (!css) {
    const rest = `${spotOf(sign).join(' ')}, ${sign === 'pull' ? 'grabbing' : arrowsOf(sign).length ? 'default' : 'crosshair'}`;
    css = `image-set(${picture(sign, dots)} ${dots}x) ${rest}`;
    if (!CSS.supports('cursor', css)) css = `${picture(sign, 1)} ${rest}`;
    made.set(key, css);
  }
  return css;
}

let shown: Sign = 'arrow';
let dots = 0;

/** Shows a sign wherever nothing else has one of its own. */
export function showPointer(sign: Sign): void {
  if (shown === sign && dots === window.devicePixelRatio) return;
  shown = sign;
  const { style } = document.documentElement;
  style.setProperty('--pointer', pointer(sign));
  if (dots !== window.devicePixelRatio) style.setProperty('--pull', pointer('pull'));
  dots = window.devicePixelRatio;
}

/** From now on the game has its own pointer. It is drawn again when the window moves to a screen with other pixels. */
export function startPointer(): void {
  showPointer(shown);
  window.addEventListener('resize', () => showPointer(shown));
}
