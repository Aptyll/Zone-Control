import type { UnitType } from '../config';
import { teamColors } from '../settings/list';
import { drawUnitIcon } from './icons';

/** The largest square, up to `max`, that fits `n` times into a box. */
export function markSize(n: number, width: number, height: number, max: number): number {
  let best = 0;
  for (let rows = 1; rows <= n; rows++) {
    const size = Math.min(max, height / rows, width / Math.ceil(n / rows));
    if (size < best) break; // more rows only make them lower from here on
    best = size;
  }
  return best;
}

/** One soldier as the symbol of its floor, in one color, `px` device pixels wide. */
export function markCanvas(type: UnitType, px: number, color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = Math.max(1, Math.round(px));
  const g = c.getContext('2d')!;
  g.fillStyle = g.strokeStyle = color;
  drawUnitIcon(g, type, c.width);
  return c;
}

/**
 * Soldiers and the health of a building are small plates of steel, with light on their upper edge and shade on the lower one.
 * The two colors of a plate: what is left, and what is gone. The gone part of somebody who is about to fall is dark red, so
 * the whole plate shows. There can be many of them, so they are quieter than a health bar.
 */
const PLATES = { healthy: ['#6d8e6e', '#28322e'], hurt: ['#cfa24b', '#3a3527'], falling: ['#cd5e51', '#4c2421'] } as const;
/** With the color-blind friendly colors: green and red plates are nearly the same to many who choose them, and gray and red ones are not. The bars do the same (--fit in style.css). */
const PALE = ['#87929e', '#3a424b'] as const;
/** Something that is being built: how far it is (--work in style.css), and what is still to do. */
const WORK = ['#cfdce9', '#2a3139'] as const;
const [LIGHT, SHADE] = ['rgba(255, 255, 255, 0.35)', 'rgba(0, 0, 0, 0.3)'];
const colorsOf = (health: number): readonly [left: string, gone: string] =>
  health > 0.6 ? (teamColors.value === 'safe' ? PALE : PLATES.healthy) : health > 0.3 ? PLATES.hurt : PLATES.falling;

/** How plates stand, in HUD pixels: how many in a row, how high each is, and the gap below a row. */
export interface Rows { row: number; high: number; gap: number }
/** Between two plates. */
const GAP = 2;
/** One squad has one line. A plate is at most this wide with its gap, so a small squad has a short line. */
const LINE = { high: 16, widest: 14 } as const;
/** How high the health of one thing is. Lower than soldiers, or its sections look like ten of them. */
const BAR = 10;
/** Squads beside each other have rows of ten, so that a look counts them, and rows of twenty when one of them would need more rows than this. */
const TENS = { row: 10, high: 12, gap: 3, most: 5 } as const;

export const oneLine = (n: number, width: number): Rows => ({ row: Math.max(n, Math.floor((width + GAP) / LINE.widest)), high: LINE.high, gap: 0 });
/** `largest`: how many the largest of the squads has. The plates of all have the same size, so more of them always means more soldiers. */
export const inTens = (largest: number): Rows => ({ ...TENS, row: TENS.row * Math.max(1, Math.ceil(largest / (TENS.row * TENS.most))) });

/**
 * Draws a squad with a plate for each soldier, the healthiest first. `healths` are shares from 0 to 1. A plate is as full as its
 * soldier has health, so the squad falls off like a slope, and how much of it is yellow or red is how many need rest.
 */
export function drawSquad(canvas: HTMLCanvasElement, healths: number[], rows: Rows, scale: number): void {
  drawPlates(canvas, healths.map((health) => ({ colors: colorsOf(health), full: health })), rows, scale);
}

/** The health of one thing is the bar above it on the battlefield, in as many `sections`. `work`: it is how far something has come. */
export function drawLife(canvas: HTMLCanvasElement, health: number, sections: number, scale: number, work?: boolean): void {
  const colors = work ? WORK : colorsOf(health);
  drawPlates(canvas, Array.from({ length: sections }, (_, i) => ({ colors, full: Math.max(0, Math.min(1, health * sections - i)) })), { row: sections, high: BAR, gap: 0 }, scale, true);
}

function drawPlates(canvas: HTMLCanvasElement, plates: ReadonlyArray<{ colors: readonly [left: string, gone: string]; full: number }>, rows: Rows, scale: number, across = false): void {
  const w = Math.round(canvas.clientWidth * scale);
  const h = Math.round(canvas.clientHeight * scale);
  if (!w || !h) return;
  // resizing also clears it
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  const [high, below, gap, one] = [rows.high, rows.gap, GAP, 1].map((n) => Math.max(1, Math.round(n * scale)));
  // a single line stands in the middle of its place
  const first = rows.gap ? 0 : Math.round((h - high) / 2);
  // all gaps are the same, and what does not divide evenly goes into the plates: there one pixel more is hard to see
  const at = (i: number) => Math.round((i * (w + gap)) / rows.row);
  plates.forEach(({ colors: [color, gone], full }, i) => {
    const column = i % rows.row;
    const top = first + Math.floor(i / rows.row) * (high + below);
    const x = at(column);
    const wide = Math.max(1, at(column + 1) - gap - x);
    // whoever still stands has a little left to see
    const left = full && Math.max(2 * one, Math.round((across ? wide : high) * Math.min(1, full)));
    const [w1, h1] = across ? [left, high] : [wide, left];
    const y0 = top + high - h1;
    for (const [style, y, wd, tall] of [[gone, top, wide, high], [color, y0, w1, h1], [LIGHT, y0, w1, left && one], [SHADE, top + high - one, wide, one]] as const) {
      g.fillStyle = style;
      g.fillRect(x, y, wd, tall);
    }
  });
}
