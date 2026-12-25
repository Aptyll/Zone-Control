import type { UnitType } from '../config';
import type { Game } from '../game';
import { TEAM_HUD as TEAM } from '../render/palette';
import { finishOf } from '../render/three/forge/skins/finishes';
import { UNIT_OF } from '../render/three/forge/skins/wardrobe';
import { uiScale } from '../settings/uiScale';
import { picture, unitPicture } from '../ui/portraits';
import { SKIN_UNITS, type Item, type SkinUnit } from './catalog';

/** The color the player's units are shown in: that of the first player, as in a match against the computer. */
export const myColor = (): string => TEAM[0];

/** Pixels of a picture per HUD pixel. */
const sharpness = (): number => Math.min(3, (window.devicePixelRatio || 1) * uiScale());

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

/** Pictures for the console, apart from those above, so neither takes a picture away from the other. */
const drafted = new Map<string, HTMLCanvasElement>();

/**
 * A soldier of this player for the console, `size` HUD pixels high: its portrait, or how it looks in the skin that its
 * owner chose. That one is twice as wide, because it brings its own backdrop and has to fill a wide frame, too.
 */
export function soldierPicture(game: Game, type: UnitType, owner: number, size: number): HTMLCanvasElement {
  const color = TEAM[owner];
  const unit = SKIN_UNITS.find((u) => UNIT_OF[u] === type);
  const finish = unit && game.skins[owner]?.[unit];
  const { studio } = game.view;
  if (!finish || !studio?.isReady) return picture(unitPicture(type), color, size);
  const px = Math.round(size * sharpness());
  const key = [unit, finish, color, px].join();
  let c = drafted.get(key);
  if (!c) {
    drafted.set(key, (c = studio.picture(unit, finish, color, px * 2, px, true)));
    c.style.cssText = `width:${size * 2}px;height:${size}px`;
  }
  return c;
}

/** One to three small diamonds: how rare an item is. */
export function tierMark(tier: Item['tier']): string {
  const n = { common: 1, rare: 2, legendary: 3 }[tier];
  return `<span class="tier" role="img" aria-label="${TIER_NAMES[tier]}">${'<i></i>'.repeat(n)}</span>`;
}

export const TIER_NAMES: Record<Item['tier'], string> = { common: 'Common', rare: 'Rare', legendary: 'Legendary' };
