import type { UnitType } from '../config';
import type { Game } from '../game';
import { TEAM_HUD as TEAM } from '../render/palette';
import { finishOf } from '../render/three/forge/skins/finishes';
import { skinNumber } from '../render/three/forge/skins/specials';
import { UNIT_OF } from '../render/three/forge/skins/wardrobe';
import { sharpness } from '../settings/uiScale';
import { hits, readable } from '../ui/decals';
import type { Living } from '../ui/living';
import { type Decal, hasArmor, picture, scarsFile, turnFile, unitPicture, WIDE } from '../ui/portraits';
import type { Item, SkinUnit } from './catalog';

/** The color the player's units are shown in: that of the first player, as in a match against the computer. */
export const myColor = (): string => TEAM[0];

/** Pictures taken so far, so that building a page again does not take them again. Each one can be in one place at a time. */
const taken = new Map<string, HTMLCanvasElement>();

/**
 * A picture of one unit, `width` by `height` CSS pixels, in a finish or in the standard look. `face` shows only its
 * head and shoulders. Without 3D it is the unit's portrait, with the colors of the finish in a corner.
 */
export function skinPicture(game: Game, unit: SkinUnit, finish: string | undefined, width: number, height: number, face = false): HTMLElement {
  const el = document.createElement('span');
  el.className = 'skin-pic';
  el.style.cssText = `width:${width}px;height:${height}px`;
  const { studio } = game.view;
  if (studio) {
    const sharp = sharpness();
    const size = [Math.round(width * sharp), Math.round(height * sharp)] as const;
    const key = [unit, finish, myColor(), ...size, face].join();
    if (!taken.has(key)) taken.set(key, studio.picture(unit, finish, myColor(), ...size, face));
    el.append(taken.get(key)!);
    return el;
  }
  el.append(picture(unitPicture(UNIT_OF[unit]), myColor(), Math.min(width, height)));
  const f = finishOf(finish);
  if (f && !face) {
    const swatch = document.createElement('i');
    swatch.style.background = `linear-gradient(135deg, ${f.plate.color} 50%, ${f.trim.color} 50%)`;
    el.append(swatch);
  }
  return el;
}

/** The skin of this player's units of a kind, or '' for the standard look. */
export function wornBy(game: Game, owner: number, type: UnitType): string {
  const unit = unitPicture(type) as SkinUnit;
  const skin = game.skins[owner]?.[unit];
  return skin && skinNumber(unit, skin) ? skin : ''; // online, others may have one from a newer version
}

/** What this player's soldiers have painted on their armor by now: a stroke for each enemy building that the player destroyed. */
export const hitsOf = (game: Game, owner: number, type: UnitType): Decal | null =>
  hits(type, game.world.players[owner].stats.structuresDestroyed, hasArmor(wornBy(game, owner, type)));

/** A soldier of this player for the console with both shoulders, `size` HUD pixels high, in the skin that its owner chose. `mirrored`: the page shows it the other way round. */
export const soldierPicture = (game: Game, type: UnitType, owner: number, size: number, mirrored = false): HTMLCanvasElement => {
  const skin = wornBy(game, owner, type);
  return picture(unitPicture(type), TEAM[owner], size, { skin, wide: WIDE, decal: mirrored ? readable(type, hasArmor(skin)) : hitsOf(game, owner, type) });
};

/** The same as the first thing in `place`, and it moves as soon as it can. `who` they are for `living`, which also shows how hurt they are. */
export function livingSoldier(game: Game, living: Living, who: number, type: UnitType, owner: number, size: number, place: HTMLElement, mirrored = false): void {
  const still = soldierPicture(game, type, owner, size, mirrored);
  place.prepend(still);
  const of = [unitPicture(type), wornBy(game, owner, type)] as const;
  living.add(who, still, turnFile(...of), scarsFile(...of));
}

/** One to three small diamonds: how rare an item is. */
export function tierMark(tier: Item['tier']): string {
  const n = { common: 1, rare: 2, legendary: 3 }[tier];
  return `<span class="tier" role="img" aria-label="${TIER_NAMES[tier]}">${'<i></i>'.repeat(n)}</span>`;
}

export const TIER_NAMES: Record<Item['tier'], string> = { common: 'Common', rare: 'Rare', legendary: 'Legendary' };
