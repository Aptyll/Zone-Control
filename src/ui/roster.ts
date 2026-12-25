import { COMBAT_TYPES, UNIT_STATS, UT, type UnitType } from '../config';
import { HEALTH } from '../render/palette';
import { drawSymbol } from '../render/symbols';

/** What a unit does extra damage to, and which soldiers do extra damage to it. Read from the stats, so it is always true. */
export function matchups(type: UnitType): { good: UnitType[]; buildings: boolean; weak: UnitType[] } {
  const foot = COMBAT_TYPES.filter((t) => t !== UT.Howitzer);
  const bonus = (from: UnitType, to: UnitType) => {
    const { bonusLight, bonusArmored } = UNIT_STATS[from];
    return { light: bonusLight, armored: bonusArmored, none: 0 }[UNIT_STATS[to].cls] > 0;
  };
  return {
    good: foot.filter((t) => bonus(type, t)),
    // Raiders switch to charges against buildings, and a deployed Howitzer is made for them
    buildings: type === UT.Raider || type === UT.Howitzer || UNIT_STATS[type].bonusArmored > 0,
    weak: foot.filter((t) => bonus(t, type)),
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

/** A unit as one filled shape in an s by s box: its floor symbol, or a shape of its own for the two that have no tile. */
export function drawMark(g: CanvasRenderingContext2D, type: UnitType, s: number): void {
  if (type !== UT.Howitzer && type !== UT.Builder) return drawSymbol(g, type, s);
  g.save();
  g.scale(s / 100, s / 100);
  g.fill(new Path2D(type === UT.Howitzer
    // tracks, hull and a raised barrel, from the side
    ? 'M10 74a9 9 0 0 1 9-9h62a9 9 0 0 1 0 18H19a9 9 0 0 1-9-9zM18 60l8-20h34l16 20zM52 36L86 12l7 9-31 23z'
    // a hard hat
    : 'M10 66h80v10H10zM18 62c0-20 10-32 24-36v20h5V22h6v24h5V26c14 4 24 16 24 36z'));
  g.restore();
}

/** One mark in one color, `px` device pixels wide. */
export function markCanvas(type: UnitType, px: number, color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = Math.max(1, Math.round(px));
  const g = c.getContext('2d')!;
  g.fillStyle = g.strokeStyle = color;
  drawMark(g, type, c.width);
  return c;
}

const HEALTHY = '#c6cfda';
const EMPTY = '#454d57';
const markColor = (health: number) => (health > 0.6 ? HEALTHY : health > 0.3 ? HEALTH.mid : HEALTH.low);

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
 */
export function drawRoster(canvas: HTMLCanvasElement, type: UnitType, healths: number[], size: number, scale: number): void {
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
  healths.forEach((health, i) => {
    const x = (i % columns) * cell;
    const y = Math.floor(i / columns) * cell;
    const top = Math.round(px * (1 - Math.max(0.12, Math.min(1, health))));
    if (top) g.drawImage(sprite(type, px, EMPTY), x, y);
    g.drawImage(sprite(type, px, markColor(health)), 0, top, px, px - top, x, y + top, px, px - top);
  });
}
