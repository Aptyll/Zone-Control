import { BUILD, MODES, type Mode } from '../config';
import { healthBars, teamColors } from '../settings/list';
import type { Structure } from '../sim/entities';

/**
 * The Canvas 2D fallback's version of the Light Lines floor. The three.js one is painted in
 * three/arena/style.ts, and the minimap has lighter shades of its own (minimap.ts): dim neutral greys,
 * one small step lighter with every ring inward, so the team colors and crystals are always the
 * brightest things on the board.
 */
export const GROUND = {
  void: '#030405',
  /** Tile fill per ring, outer to center. */
  ring: ['#23272b', '#2b2f36', '#333a41', '#404750'],
  /** Tile symbol and inlay color per ring, outer to center. */
  ringLine: ['#3b4249', '#464d57', '#515a65', '#616b78'],
  /** Floor of the corner upgrade bays: a cold dark plate, tinted by its owner's color where drawn. */
  bay: '#15181c',
  grid: 'rgba(200, 212, 230, 0.05)',
  /** Gap between tiles. */
  seam: '#08090b',
  rockFill: '#161d2b',
  rockEdge: '#2a3850',
  rockTop: '#202a3d',
};

/** The fog picture, used by the minimap and both renderers. Levels are 0 (clear) to 255; the three.js board maps them to its own darkness in `ARENA.fog`. */
export const FOG_VIEW = {
  rgb: [3, 6, 14] as const,
  explored: 115,
  unexplored: 205,
  /** How long sight takes to open and to close, in seconds (time to get about two thirds of the way). */
  openSeconds: 0.16,
  closeSeconds: 0.45,
  /** Where an enemy was just lost from sight, the fog closes this fast (within one frame), so it goes dark instead of leaving a lit, empty floor. */
  lostSeconds: 0.015,
  /** How far around that spot, in fog cells. */
  lostCells: 2.8,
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
 * Health bar fills, shared by both renderers. Green to yellow to red as usual, but muted, because a
 * full bar must not be louder than the army under it. The HUD uses the same three.
 */
export const HEALTH = { high: '#83b872', mid: '#d9b04a', low: '#e0604c', back: '#0b0d10' };
/** Trouble on the minimap: an attack on the player's side, a nuke. No player has this red. */
export const DANGER = '#f0604c';
export const healthColor = (f: number): string => (f > 0.6 ? HEALTH.high : f > 0.3 ? HEALTH.mid : HEALTH.low);

/** Whether a unit at this share of its health gets a bar, by the player's setting. */
export const barShown = (f: number): boolean => (healthBars.value === 'damaged' ? f < 1 : healthBars.value === 'always');

type Health = Pick<Structure, 'hp' | 'maxHp' | 'built' | 'progress'>;
/** What a building has of the health it would have if nobody had shot at it. A site is weak by design and grows stronger with the work. */
export const soundness = (s: Health): number =>
  s.hp / (s.maxHp * (s.built ? 1 : BUILD.constructionStartHpFrac + (1 - BUILD.constructionStartHpFrac) * s.progress));

/** Below this a building site was hit. The work adds health in small steps, so it is never exactly one. */
const SOUND = 0.99;

/**
 * Whether a building gets a health bar: when it is hurt, whatever the setting says, because losing one decides matches,
 * and when it is selected or pointed at. A full bar on everything else says nothing. A building site has the pale bar of
 * the work below it, which says the same as long as nobody shoots at it. Two bars at once, and nobody knew which was which.
 */
export const buildingBarShown = (s: Health, marked: boolean): boolean =>
  s.built ? s.hp < s.maxHp || marked || healthBars.value === 'always' : soundness(s) < SOUND;

/** Paint looks calmer on the board than its color says, because of the light there. The HUD uses it the way it looks there. */
export function calm(hex: string, gray = 0.35, light = 0.9): string {
  const [r, g, b] = hexRgb(hex);
  const same = 0.299 * r + 0.587 * g + 0.114 * b;
  return `#${[r, g, b].map((v) => Math.min(255, Math.round((v + (same - v) * gray) * light)).toString(16).padStart(2, '0')).join('')}`;
}

/** And for words and thin lines in the HUD: they need more of the color than a surface, or You and your partner look the same. */
export const ink = (hex: string): string => shade(calm(hex, 0.2, 0.95), 1.15);

/** Colors by player for the current match. `setPalette` refills them in place when the mode changes. */
export const TEAM: string[] = [];
/** The same for everything in the HUD, `calm`. */
export const TEAM_HUD: string[] = [];
/** And for words there, `ink`. */
export const TEAM_INK: string[] = [];
export const TEAM_DARK: string[] = [];
export const TEAM_LIGHT: string[] = [];

/** Colors and names of the players, by the player's color setting. */
export function playerLook(mode: Mode): { colors: string[]; names: string[] } {
  const m = MODES[mode];
  return teamColors.value === 'safe' ? { colors: m.safeColors, names: m.safeNames } : m;
}

/** Seat 0 is called "You" in the config, which is wrong for everybody else in an online match. */
export const FIRST_SEAT = 'Azure';

let corners: readonly number[] = [0, 1, 2, 3];

/** `inCorner` holds the team that starts in each corner. */
export function setPalette(mode: Mode, inCorner: readonly number[] = [0, 1, 2, 3]): void {
  corners = inCorner;
  const { colors } = playerLook(mode);
  const fill = (list: string[], f: (c: string) => string) => list.splice(0, list.length, ...colors.map(f));
  fill(TEAM, (c) => c);
  fill(TEAM_HUD, (c) => calm(c));
  fill(TEAM_INK, ink);
  fill(TEAM_DARK, (c) => shade(c, 0.35));
  fill(TEAM_LIGHT, (c) => shade(c, 1.45));
}
setPalette('ffa');

/** Color of the bay in a corner (0 to 3): the first player of the team that starts there. */
export const cornerColor = (corner: number): string => TEAM[(corners[corner] * TEAM.length) / 4];
