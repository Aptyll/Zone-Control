/**
 * What the skins look like: every number of every finish. A finish changes the bare metal, the trim, the cloth and the
 * surface of the paint, and may lay a pattern over them. It never changes the hue of the paint, which is the player's
 * color, nor the shape of the unit. Rules and checks: docs/visuals/skins.md.
 */

/** Rows of public/forge/skins/patterns.webp, made by art/collection/patterns.py. Add new ones at the end. */
export const PATTERNS = [
  'hive', 'splinter', 'tiger', 'scales', 'circuit', 'carbon', 'racer', 'feather', 'frost', 'marble', 'contour', 'board', 'blueprint', 'chevron', 'wave', 'digital',
] as const;
export type PatternName = (typeof PATTERNS)[number];

/** A surface: its color, how rough it is (0 mirror, 1 chalk) and how metallic. */
export interface Surface {
  color: string;
  rough: number;
  metal: number;
}

export interface Print {
  pattern: PatternName;
  /** World units one tile of the pattern covers. A soldier is about 1.7 tall. */
  size: number;
  /** How strongly its light and dark parts show, 0 to 1. */
  shade?: number;
  /** How much of the inlaid line shows, 0 to 1, and how deep it is cut. */
  line?: number;
  cut?: number;
}

export interface Finish {
  /** Bare armor plates and guns. */
  plate: Surface;
  /** The pale stripes of the standard look. */
  trim: Surface;
  /** Joints and the suit under the armor. */
  cloth: Surface;
  /** Surface of the painted plates. Their color is always the player's. */
  coat: { rough: number; metal: number };
  /** Color of the lines a pattern lays in. The trim's when left out. */
  inlay?: Surface;
  onPaint?: Print;
  onPlate?: Print;
}

const s = (color: string, rough: number, metal: number): Surface => ({ color, rough, metal });

const DARK_CLOTH = s('#33353a', 0.85, 0);

export const FINISHES = {
  ivory: { plate: s('#cfcabd', 0.42, 0), trim: s('#30343a', 0.5, 0.2), cloth: s('#4a4d52', 0.8, 0), coat: { rough: 0.42, metal: 0 } },
  onyx: { plate: s('#22252b', 0.24, 0.6), trim: s('#a9b0ba', 0.25, 1), cloth: s('#1c1d20', 0.8, 0), coat: { rough: 0.3, metal: 0.15 } },
  brass: { plate: s('#9a8256', 0.36, 0.9), trim: s('#3a3128', 0.6, 0.2), cloth: s('#2e2a26', 0.85, 0), coat: { rough: 0.5, metal: 0 } },
  silver: { plate: s('#c3cad2', 0.2, 1), trim: s('#2b2f36', 0.4, 0.4), cloth: DARK_CLOTH, coat: { rough: 0.25, metal: 0.45 } },
  tiger: { plate: s('#3a3f47', 0.45, 0.5), trim: s('#22252a', 0.6, 0), cloth: DARK_CLOTH, coat: { rough: 0.6, metal: 0 }, onPaint: { pattern: 'tiger', size: 0.8, shade: 0.9 } },
  splinter: { plate: s('#59616b', 0.5, 0.4), trim: s('#8b9199', 0.6, 0), cloth: DARK_CLOTH, coat: { rough: 0.7, metal: 0 }, onPaint: { pattern: 'splinter', size: 0.9, shade: 0.75 } },
  hive: { plate: s('#59616b', 0.42, 0.5), trim: s('#c9c3b2', 0.5, 0), cloth: DARK_CLOTH, coat: { rough: 0.5, metal: 0.1 }, onPaint: { pattern: 'hive', size: 0.75, shade: 0.8, line: 0.35, cut: 1 }, inlay: s('#1d2025', 0.6, 0.2) },
  circuit: { plate: s('#3a4049', 0.35, 0.7), trim: s('#c2a566', 0.3, 1), cloth: DARK_CLOTH, coat: { rough: 0.45, metal: 0.1 }, onPaint: { pattern: 'circuit', size: 0.8, line: 0.9, cut: 1 } },
  scales: { plate: s('#6f675a', 0.38, 0.8), trim: s('#b3a27c', 0.35, 0.9), cloth: s('#2c2a28', 0.85, 0), coat: { rough: 0.42, metal: 0.25 }, onPaint: { pattern: 'scales', size: 0.7, shade: 0.7, line: 0.25, cut: 1.6 }, inlay: s('#1b1d20', 0.6, 0.3), onPlate: { pattern: 'scales', size: 0.7, shade: 0.4, cut: 1.2 } },
  carbon: { plate: s('#24272c', 0.3, 0.3), trim: s('#8f979f', 0.3, 0.8), cloth: s('#1c1d20', 0.8, 0), coat: { rough: 0.28, metal: 0.1 }, onPlate: { pattern: 'carbon', size: 0.3, shade: 0.9, cut: 0.7 } },
  racer: { plate: s('#59616b', 0.38, 0.5), trim: s('#d5d0c4', 0.4, 0), cloth: DARK_CLOTH, coat: { rough: 0.3, metal: 0.1 }, onPaint: { pattern: 'racer', size: 2, line: 1 } },
  feather: { plate: s('#6d6f74', 0.4, 0.6), trim: s('#cdbf9a', 0.4, 0.6), cloth: DARK_CLOTH, coat: { rough: 0.5, metal: 0.1 }, onPaint: { pattern: 'feather', size: 0.75, shade: 0.9, line: 0.4, cut: 1.2 }, inlay: s('#24262a', 0.6, 0) },
  frost: { plate: s('#aab6c2', 0.28, 0.5), trim: s('#dfe5ea', 0.3, 0.2), cloth: s('#3b424b', 0.8, 0), coat: { rough: 0.3, metal: 0.15 }, onPaint: { pattern: 'frost', size: 0.9, shade: 0.8, line: 0.55, cut: 0.8 } },
  marble: { plate: s('#d2cfc8', 0.3, 0), trim: s('#b99a5c', 0.3, 1), cloth: s('#3a3835', 0.8, 0), coat: { rough: 0.35, metal: 0.1 }, onPlate: { pattern: 'marble', size: 1.1, shade: 1, line: 0.9 } },
  contour: { plate: s('#4c525a', 0.45, 0.5), trim: s('#b7bcc2', 0.4, 0.5), cloth: DARK_CLOTH, coat: { rough: 0.6, metal: 0 }, onPaint: { pattern: 'contour', size: 1.1, shade: 0.8, line: 0.5 } },
  board: { plate: s('#4c525a', 0.4, 0.5), trim: s('#c9c3b2', 0.5, 0), cloth: DARK_CLOTH, coat: { rough: 0.5, metal: 0 }, onPaint: { pattern: 'board', size: 0.8, shade: 0.8, line: 0.4 } },
  blueprint: { plate: s('#59616b', 0.42, 0.5), trim: s('#d8dce0', 0.5, 0), cloth: DARK_CLOTH, coat: { rough: 0.65, metal: 0 }, onPaint: { pattern: 'blueprint', size: 1, shade: 0.4, line: 0.7 } },
  chevron: { plate: s('#3a3f47', 0.42, 0.5), trim: s('#c9c3b2', 0.5, 0), cloth: DARK_CLOTH, coat: { rough: 0.5, metal: 0 }, onPaint: { pattern: 'chevron', size: 1, shade: 0.8 } },
  wave: { plate: s('#5a6672', 0.35, 0.6), trim: s('#ccd2d8', 0.3, 0.6), cloth: DARK_CLOTH, coat: { rough: 0.38, metal: 0.15 }, onPaint: { pattern: 'wave', size: 0.7, shade: 0.5, line: 0.35, cut: 1.2 } },
  digital: { plate: s('#59616b', 0.5, 0.4), trim: s('#8b9199', 0.6, 0), cloth: DARK_CLOTH, coat: { rough: 0.7, metal: 0 }, onPaint: { pattern: 'digital', size: 1, shade: 0.75 } },
} satisfies Record<string, Finish>;

export type FinishName = keyof typeof FINISHES;

/** The order is only used while the game runs, so it can change freely. Row 0 is the standard look. */
export const FINISH_ROWS = Object.keys(FINISHES) as FinishName[];
export const rowOf = (name: string | null | undefined): number => FINISH_ROWS.indexOf(name as FinishName) + 1;
