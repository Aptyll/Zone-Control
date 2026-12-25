import type { Game } from '../game';
import { TEAM } from '../render/palette';
import { finishOf } from '../render/three/forge/skins/finishes';
import { UNIT_OF } from '../render/three/forge/skins/wardrobe';
import { uiScale } from '../settings/uiScale';
import { portrait } from '../ui/portraits';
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
    const sharp = Math.min(3, (window.devicePixelRatio || 1) * uiScale());
    const size = [Math.round(width * sharp), Math.round(height * sharp)] as const;
    const key = [unit, finish, myColor(), ...size, face].join();
    if (!taken.has(key)) taken.set(key, studio.picture(unit, finish, myColor(), ...size, face));
    el.append(taken.get(key)!);
    return el;
  }
  el.append(portrait(UNIT_OF[unit], myColor(), Math.min(width, height)));
  const f = finishOf(finish);
  if (f && !face) {
    const swatch = document.createElement('i');
    swatch.style.background = `linear-gradient(135deg, ${f.plate.color} 50%, ${f.trim.color} 50%)`;
    el.append(swatch);
  }
  return el;
}

/** One to three small diamonds: how rare an item is. */
export function tierMark(tier: Item['tier']): string {
  const n = { common: 1, rare: 2, legendary: 3 }[tier];
  return `<span class="tier" role="img" aria-label="${TIER_NAMES[tier]}">${'<i></i>'.repeat(n)}</span>`;
}

export const TIER_NAMES: Record<Item['tier'], string> = { common: 'Common', rare: 'Rare', legendary: 'Legendary' };
