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
  /** Its lines run over the whole unit from the back to the front, as on a racing car, whichever way a surface faces. */
  straight?: true;
}

/**
 * A pattern is laid on a unit from above, from the front and from the side, whichever a surface faces most. Many plates lie
 * at exactly 45 degrees, where every pixel would choose for itself and the pattern would be torn. So above comes before the
 * front, and the front before the side, if they are equal or almost: up to this many times.
 */
export const LEAN = 1.1;
/** How much wider `straight` lines are on a Howitzer than on a soldier, because all of it is. */
export const LANES = 2.2;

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

/**
 * The smaller units are on screen, the closer every skin gets to the standard look, so none is ever harder to see.
 * Zoom is in screen pixels per world unit; at `to` this share of the standard look is back.
 */
export const CALM = { from: 26, to: 9, amount: 0.55 };

/**
 * At play zoom pale metal and pale lines make a crowd restless, so finishes calm down together with the standard look
 * (`calm` in units/style.ts), but in their own colors: bronze stays bronze.
 * `dim`: how much light a surface loses, the paler the more. `cover`: how far dark metal that faces up turns to the team
 * color, so that a black soldier does not sink into the floor; metal as light as `dark` keeps its color. `lines`: how
 * much of the lines inlaid into the paint is left.
 * `howitzer`: `dimmed` is how much of the dimming of its hull and gun a finish takes, because a light hull dimmed like the
 * standard one is as bright as the floor, and `turret` how far the metal of the turret turns to the team color.
 */
export const QUIET = { dim: 1, cover: 0.22, dark: 0.15, lines: 0.75, howitzer: { dimmed: 0.5, turret: 0.6 } };

const s = (color: string, rough: number, metal: number): Surface => ({ color, rough, metal });

const DARK_CLOTH = s('#33353a', 0.85, 0);

export const FINISHES = {
  // plain metals and ceramics
  ivory: { plate: s('#c0c1c2', 0.42, 0), trim: s('#30343a', 0.5, 0.2), cloth: s('#4a4d52', 0.8, 0), coat: { rough: 0.42, metal: 0 } },
  onyx: { plate: s('#3b3e45', 0.2, 0.3), trim: s('#c9cdd2', 0.35, 0.2), cloth: s('#8f959d', 0.75, 0), coat: { rough: 0.28, metal: 0.1 } },
  bronze: { plate: s('#8d7a62', 0.38, 0.75), trim: s('#2f2a26', 0.6, 0.2), cloth: s('#2e2a26', 0.85, 0), coat: { rough: 0.5, metal: 0 } },
  silver: { plate: s('#c3cad2', 0.2, 1), trim: s('#2b2f36', 0.4, 0.4), cloth: DARK_CLOTH, coat: { rough: 0.25, metal: 0.4 } },
  // patterns painted on
  tiger: { plate: s('#7d776e', 0.45, 0.4), trim: s('#22252a', 0.6, 0), cloth: DARK_CLOTH, coat: { rough: 0.6, metal: 0 }, onPaint: { pattern: 'tiger', size: 0.8, shade: 0.95 } },
  splinter: { plate: s('#80827a', 0.6, 0.15), trim: s('#5f625a', 0.7, 0), cloth: s('#3a3c38', 0.85, 0), coat: { rough: 0.75, metal: 0 }, onPaint: { pattern: 'splinter', size: 0.85, shade: 0.95 } },
  digital: { plate: s('#93989c', 0.6, 0.15), trim: s('#3f444a', 0.6, 0), cloth: s('#55595f', 0.85, 0), coat: { rough: 0.75, metal: 0 }, onPaint: { pattern: 'digital', size: 0.8, shade: 1 } },
  chevron: { plate: s('#757c86', 0.42, 0.5), trim: s('#dcdfe2', 0.45, 0), cloth: DARK_CLOTH, coat: { rough: 0.45, metal: 0 }, onPaint: { pattern: 'chevron', size: 1.05, shade: 0.8, line: 0.75 } },
  board: { plate: s('#a0a3a6', 0.45, 0.1), trim: s('#2b2f36', 0.5, 0), cloth: DARK_CLOTH, coat: { rough: 0.45, metal: 0 }, onPaint: { pattern: 'board', size: 0.95, shade: 1 } },
  racer: { plate: s('#7b838d', 0.38, 0.5), trim: s('#d5d0c4', 0.4, 0), cloth: DARK_CLOTH, coat: { rough: 0.3, metal: 0.1 }, onPaint: { pattern: 'racer', size: 1.5, line: 1, straight: true } },
  contour: { plate: s('#757c85', 0.45, 0.5), trim: s('#c4c9ce', 0.4, 0.3), cloth: DARK_CLOTH, coat: { rough: 0.6, metal: 0 }, onPaint: { pattern: 'contour', size: 1, shade: 0.9, line: 0.65 } },
  blueprint: { plate: s('#8b939c', 0.42, 0.3), trim: s('#e2e5e8', 0.5, 0), cloth: s('#3f444c', 0.85, 0), coat: { rough: 0.65, metal: 0 }, onPaint: { pattern: 'blueprint', size: 0.9, line: 0.85 } },
  // carved, woven and inlaid
  carbon: { plate: s('#414449', 0.3, 0.2), trim: s('#b9bfc6', 0.35, 0.3), cloth: s('#747a82', 0.8, 0), coat: { rough: 0.28, metal: 0.1 }, onPlate: { pattern: 'carbon', size: 0.3, shade: 1, cut: 0.7 } },
  hive: { plate: s('#7b838d', 0.42, 0.5), trim: s('#c9c3b2', 0.5, 0), cloth: DARK_CLOTH, coat: { rough: 0.5, metal: 0.1 }, onPaint: { pattern: 'hive', size: 0.75, shade: 0.8, line: 0.35, cut: 1 }, inlay: s('#1d2025', 0.6, 0.2) },
  feather: { plate: s('#808284', 0.4, 0.6), trim: s('#d8cdb4', 0.5, 0.1), cloth: DARK_CLOTH, coat: { rough: 0.5, metal: 0.1 }, onPaint: { pattern: 'feather', size: 0.5, shade: 0.8, line: 0.35, cut: 0.8 } },
  scales: { plate: s('#8c8272', 0.38, 0.8), trim: s('#b3a27c', 0.35, 0.9), cloth: s('#2c2a28', 0.85, 0), coat: { rough: 0.42, metal: 0.25 }, onPaint: { pattern: 'scales', size: 0.7, shade: 0.7, line: 0.25, cut: 1.6 }, inlay: s('#1b1d20', 0.6, 0.3), onPlate: { pattern: 'scales', size: 0.7, shade: 0.4, cut: 1.2 } },
  wave: { plate: s('#7b838d', 0.35, 0.6), trim: s('#ccd2d8', 0.3, 0.6), cloth: DARK_CLOTH, coat: { rough: 0.38, metal: 0.15 }, onPaint: { pattern: 'wave', size: 0.95, shade: 0.4, line: 0.34, cut: 1 } },
  frost: { plate: s('#aab6c2', 0.28, 0.5), trim: s('#dfe5ea', 0.3, 0.2), cloth: s('#3b424b', 0.8, 0), coat: { rough: 0.3, metal: 0.15 }, onPaint: { pattern: 'frost', size: 0.9, shade: 0.8, line: 0.55, cut: 0.8 } },
  circuit: { plate: s('#737a85', 0.35, 0.7), trim: s('#b89a5c', 0.3, 1), cloth: DARK_CLOTH, coat: { rough: 0.45, metal: 0.1 }, onPaint: { pattern: 'circuit', size: 0.8, line: 0.9, cut: 1 } },
  marble: { plate: s('#c1c3c5', 0.25, 0), trim: s('#a98a50', 0.3, 1), cloth: s('#3a3835', 0.8, 0), coat: { rough: 0.3, metal: 0.05 }, onPlate: { pattern: 'marble', size: 0.75, shade: 1, line: 1, cut: 0.8 } },
} satisfies Record<string, Finish>;

export type FinishName = keyof typeof FINISHES;

/** A finish by its name. Undefined for the standard look, and for names from a newer version of the game. */
export const finishOf = (name: string | null | undefined): Finish | undefined => FINISHES[name as FinishName];

/** The order is only used while the game runs, so it can change freely. Row 0 is the standard look. */
export const FINISH_ROWS = Object.keys(FINISHES) as FinishName[];
export const rowOf = (name: string | null | undefined): number => FINISH_ROWS.indexOf(name as FinishName) + 1;
