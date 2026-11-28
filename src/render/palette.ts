import { PLAYER_COLORS } from '../config';

export const GROUND = {
  void: '#04060b',
  ring: ['#0a111d', '#0a1820', '#130f24', '#1c1420'],
  ringLine: ['#3a6ea8', '#2fd3c4', '#9a7bff', '#ffb347'],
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

export const TEAM = PLAYER_COLORS;
export const TEAM_DARK = PLAYER_COLORS.map((c) => shade(c, 0.35));
export const TEAM_LIGHT = PLAYER_COLORS.map((c) => shade(c, 1.45));
export const TEAM_GLOW = PLAYER_COLORS.map((c) => rgba(c, 0.22));
