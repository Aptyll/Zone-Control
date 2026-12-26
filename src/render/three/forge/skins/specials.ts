import type { SkinUnit } from '../../../../collection/catalog';
import { FINISH_ROWS, rowOf } from './finishes';

/**
 * Special skins and the unit each is for. A finish repaints a unit, a special skin is armor of its own: a model built
 * by the script of its name in art/forge/units or art/forge/siege-tank, which stands, moves and shoots exactly like its
 * unit. Rules: docs/visuals/skins.md.
 */
export const SPECIALS = { knight: 'trooper', hussar: 'raider', bastion: 'brute', lancer: 'sniper', bombard: 'howitzer' } as const satisfies Record<string, SkinUnit>;
export type SpecialName = keyof typeof SPECIALS;

export const SPECIAL_NAMES = Object.keys(SPECIALS) as SpecialName[];

/** The number the drawing code knows a skin by. 0 is the standard look, also for a name it does not know; then come the finishes, then the special skins. */
export function skinNumber(unit: SkinUnit, name: string | null | undefined): number {
  const at = SPECIAL_NAMES.indexOf(name as SpecialName);
  if (at < 0) return rowOf(name);
  return SPECIALS[SPECIAL_NAMES[at]] === unit ? FINISH_ROWS.length + 1 + at : 0;
}

/** The special skin with this number, or undefined for the standard look and the finishes. */
export const specialOf = (skin: number): SpecialName | undefined => SPECIAL_NAMES[skin - FINISH_ROWS.length - 1];
