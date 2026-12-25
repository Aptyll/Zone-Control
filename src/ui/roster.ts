import { COMBAT_TYPES, UNIT_STATS, UT, type UnitType } from '../config';
import { HEALTH } from '../render/palette';
import { drawUnitIcon } from './icons';

/**
 * What a unit does extra damage to, and which soldiers do extra damage to it. Read from the stats, so it is always true.
 * Its own kind is in neither list: between two Raiders nobody has an advantage.
 */
export function matchups(type: UnitType): { good: UnitType[]; buildings: boolean; weak: UnitType[] } {
  const others = COMBAT_TYPES.filter((t) => t !== UT.Howitzer && t !== type);
  const bonus = (from: UnitType, to: UnitType) => {
    const { bonusLight, bonusArmored } = UNIT_STATS[from];
    return { light: bonusLight, armored: bonusArmored, none: 0 }[UNIT_STATS[to].cls] > 0;
  };
  return {
    good: others.filter((t) => bonus(type, t)),
    // Raiders switch to charges against buildings, and a deployed Howitzer is made for them
    buildings: type === UT.Raider || type === UT.Howitzer || UNIT_STATS[type].bonusArmored > 0,
    weak: others.filter((t) => bonus(t, type)),
  };
}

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
const CELL = { high: 8, gap: 2 } as const;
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
/** A full cell has more color than a mark, so the line is a shade quieter. */
const LINE = { healthy: '#a3adb8', hurt: '#cfa24b', falling: '#cd5e51' } as const;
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
 * Draws a large squad as one line across the whole box, a cell for each soldier, the healthiest first. It reads like the
 * bars on the battlefield: how much of it is yellow or red is how many of them need rest.
 */
export function drawLine(canvas: HTMLCanvasElement, healths: number[], scale: number): void {
  const w = Math.round(canvas.clientWidth * scale);
  const h = Math.round(canvas.clientHeight * scale);
  if (!w || !h) return;
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  const high = Math.round(CELL.high * scale);
  const top = Math.round((h - high) / 2);
  // all of them equally wide, and what does not divide evenly goes into the gaps
  const wide = Math.max(1, Math.floor(w / healths.length) - Math.round(CELL.gap * scale));
  healths.forEach((health, i) => {
    g.fillStyle = LINE[state(health)];
    g.fillRect(Math.round((i * w) / healths.length), top, wide, high);
  });
}
