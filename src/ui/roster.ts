import type { UnitType } from '../config';
import { HEALTH } from '../render/palette';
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

/** A mark says what it stands for from this size on, in HUD pixels. Many smaller ones are only a wall of dots. */
const READABLE = 16;
/** The cells of a line, in HUD pixels: how high they are, and the gap between two. */
const CELL = { high: 16, gap: 2 } as const;
/** Whether a squad is too large for one row of marks. */
export const needsLine = (n: number, width: number): boolean => n * READABLE > width;

/** One mark in one color, `px` device pixels wide. */
export function markCanvas(type: UnitType, px: number, color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = Math.max(1, Math.round(px));
  const g = c.getContext('2d')!;
  g.fillStyle = g.strokeStyle = color;
  drawUnitIcon(g, type, c.width);
  return c;
}

/** The two colors of a mark: what is left of a soldier's health, and what is gone. The gone part of somebody who is about to fall is dark red, so the whole mark shows. */
const COLORS = { healthy: ['#c6cfda', '#454d57'], hurt: [HEALTH.mid, '#57503a'], falling: [HEALTH.low, '#7d302a'] } as const;
/** The same for a cell. There is more of it than of a mark, so it is quieter: a small plate of steel, with light on its upper edge and shade on the lower one. */
const LINE = { healthy: ['#87929e', '#3a424b'], hurt: ['#cfa24b', '#57503a'], falling: ['#cd5e51', '#6b2d28'] } as const;
/** A healthy building counts for nothing by its plates, so they are quieter again. */
const WALL = { ...LINE, healthy: ['#66707b', '#2f363d'] } as const;
const [LIGHT, SHADE] = ['rgba(255, 255, 255, 0.35)', 'rgba(0, 0, 0, 0.3)'];
const state = (health: number) => (health > 0.6 ? 'healthy' : health > 0.3 ? 'hurt' : 'falling');

const sprites = new Map<string, HTMLCanvasElement>();
function sprite(type: UnitType, px: number, color: string): HTMLCanvasElement {
  const key = `${type} ${px} ${color}`;
  let c = sprites.get(key);
  if (!c) {
    if (sprites.size > 200) sprites.clear(); // the window was resized many times
    sprites.set(key, (c = markCanvas(type, px, color)));
  }
  return c;
}

/**
 * Draws a squad as one mark per soldier. A mark empties from the top as its soldier gets hurt and turns yellow, then red,
 * so a glance tells how many there are and how many need rest. `healths` are shares from 0 to 1, the healthiest first.
 * With `middle` the marks stand in the middle of the box, where the line of a larger squad is.
 */
export function drawRoster(canvas: HTMLCanvasElement, type: UnitType, healths: number[], size: number, scale: number, middle = false): void {
  const w = Math.round(canvas.clientWidth * scale);
  const h = Math.round(canvas.clientHeight * scale);
  if (!w || !h) return;
  // resizing also clears it
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  const cell = Math.floor(size * scale);
  const px = Math.max(1, Math.round(cell * 0.94));
  const columns = Math.max(1, Math.floor(w / cell));
  const above = middle ? Math.max(0, Math.round((h - Math.ceil(healths.length / columns) * cell) / 2)) : 0;
  healths.forEach((health, i) => {
    const x = (i % columns) * cell;
    const y = above + Math.floor(i / columns) * cell;
    const top = Math.round(px * (1 - Math.max(0.12, Math.min(1, health))));
    const [left, gone] = COLORS[state(health)];
    if (top) g.drawImage(sprite(type, px, gone), x, y);
    g.drawImage(sprite(type, px, left), 0, top, px, px - top, x, y + top, px, px - top);
  });
}

/**
 * Draws a large squad as one line across the whole box, a cell for each soldier, the healthiest first. A cell is as full as
 * its soldier has health, so the line falls off like a slope, and how much of it is yellow or red is how many need rest.
 */
export function drawLine(canvas: HTMLCanvasElement, healths: number[], scale: number): void {
  drawPlates(canvas, healths.map((health) => ({ colors: LINE[state(health)], full: health })), scale);
}

/** The health of one building in the same plates, a tenth of it in each. It runs out from the right, like the bar above it on the battlefield. */
export function drawTenths(canvas: HTMLCanvasElement, health: number, scale: number): void {
  const colors = WALL[state(health)];
  drawPlates(canvas, Array.from({ length: 10 }, (_, i) => ({ colors, full: Math.max(0, Math.min(1, health * 10 - i)) })), scale, true);
}

function drawPlates(canvas: HTMLCanvasElement, plates: ReadonlyArray<{ colors: readonly [left: string, gone: string]; full: number }>, scale: number, across = false): void {
  const w = Math.round(canvas.clientWidth * scale);
  const h = Math.round(canvas.clientHeight * scale);
  if (!w || !h) return;
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  const high = Math.round(CELL.high * scale);
  const top = Math.round((h - high) / 2);
  // all gaps are the same, and what does not divide evenly goes into the cells: there one pixel more is hard to see
  const gap = Math.round(CELL.gap * scale);
  const at = (i: number) => Math.round((i * (w + gap)) / plates.length);
  const one = Math.max(1, Math.round(scale));
  plates.forEach(({ colors: [color, gone], full }, i) => {
    const wide = Math.max(1, at(i + 1) - gap - at(i));
    // whoever still stands has a little left to see
    const left = full && Math.max(2 * one, Math.round((across ? wide : high) * Math.min(1, full)));
    const [w1, h1] = across ? [left, high] : [wide, left];
    const y0 = top + high - h1;
    for (const [style, y, wd, tall] of [[gone, top, wide, high], [color, y0, w1, h1], [LIGHT, y0, w1, left && one], [SHADE, top + high - one, wide, one]] as const) {
      g.fillStyle = style;
      g.fillRect(at(i), y, wd, tall);
    }
  });
}
