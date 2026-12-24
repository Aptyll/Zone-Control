import { PLAYER_COLORS } from '../config';

/**
 * Board colors, shared by both renderers and the minimap. This is the one place to change them.
 *
 * The tiles tell the map's value story without text: calm and dim at the edge, warmer and
 * brighter with every ring inward, and the center clearly the prize. They stay low in
 * saturation and darker than any unit, so the four team colors and the three crystal colors
 * are always the brightest, most saturated things on the board.
 */
export const GROUND = {
  void: '#04060b',
  /** Tile fill per ring, outer to center: cool slate, steel teal, warm plum, bronze. */
  ring: ['#151c28', '#1d2a32', '#392f39', '#54452f'],
  /** Ring border and label color per ring, outer to center, warming toward pale gold. */
  ringLine: ['#46597a', '#5d8c98', '#b08a9c', '#f2dcab'],
  /** Floor of the corner upgrade bays: a cold dark plate, tinted by its owner's color where drawn. */
  bay: '#0a0d13',
  grid: 'rgba(160, 200, 255, 0.045)',
  rockFill: '#161d2b',
  rockEdge: '#2a3850',
  rockTop: '#202a3d',
};

/** Parses '#rrggbb' to [r, g, b]. */
export function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

export function shade(hex: string, f: number): string {
  const [r, g, b] = hexRgb(hex);
  const m = (v: number) => Math.max(0, Math.min(255, Math.round(f >= 1 ? v + (255 - v) * (f - 1) : v * f)));
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}

/**
 * Health bar fills, shared by both renderers. Green to yellow to red as usual, but leaning lime, lemon
 * and orange-red so a bar is not mistaken for the mint, amber or crimson team paint under it.
 */
export const HEALTH = { high: '#a4e635', mid: '#ffe95c', low: '#ff5c26', back: '#0b0d10' };
export const healthColor = (f: number): string => (f > 0.6 ? HEALTH.high : f > 0.3 ? HEALTH.mid : HEALTH.low);

export const TEAM = PLAYER_COLORS;
export const TEAM_DARK = PLAYER_COLORS.map((c) => shade(c, 0.35));
export const TEAM_LIGHT = PLAYER_COLORS.map((c) => shade(c, 1.45));
export const TEAM_GLOW = PLAYER_COLORS.map((c) => rgba(c, 0.22));
