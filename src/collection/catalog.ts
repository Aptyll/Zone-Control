/**
 * Every skin and profile picture in the game. Plain data without a browser, because the match server reads it too.
 *
 * Ids are saved in players' browsers and sent to other players: never rename or reuse one.
 */

/** Soldiers and vehicles that can wear a skin, by the name of their art files. */
export const SKIN_UNITS = ['trooper', 'raider', 'brute', 'sniper', 'howitzer', 'builder'] as const;
export type SkinUnit = (typeof SKIN_UNITS)[number];

/** What the units of one player wear: the name of a finish per unit type. The standard look when left out. */
export type Skins = Partial<Record<SkinUnit, string>>;

/** Where a chosen item goes: the profile picture, or the look of one unit type. */
export type Slot = 'picture' | `skin.${SkinUnit}`;
export const SLOTS: readonly Slot[] = ['picture', ...SKIN_UNITS.map((u) => `skin.${u}` as const)];

export const TIERS = ['common', 'rare', 'legendary'] as const;
export type Tier = (typeof TIERS)[number];

export interface Item {
  id: string;
  name: string;
  slot: Slot;
  tier: Tier;
  /** `start`: everybody has it. `crate`: it can be in a crate. */
  from: 'start' | 'crate';
  /** For skins: the name of the finish, as in render/three/forge/skins/finishes.ts. */
  finish?: string;
}

const picture = (id: string, name: string, tier: Tier = 'common', from: Item['from'] = 'crate'): Item => ({ id: `pic.${id}`, name, slot: 'picture', tier, from });

export const ITEMS: readonly Item[] = [
  picture('trooper', 'Trooper', 'common', 'start'),
  picture('raider', 'Raider', 'common', 'start'),
  picture('brute', 'Brute', 'common', 'start'),
  picture('sniper', 'Sniper', 'common', 'start'),
  picture('howitzer', 'Howitzer', 'common', 'start'),
  picture('builder', 'Builder', 'common', 'start'),
];

/** The picture of somebody who never chose one. */
export const FIRST_PICTURE = 'pic.trooper';

const byId = new Map(ITEMS.map((i) => [i.id, i]));

export const findItem = (id: unknown): Item | undefined => (typeof id === 'string' ? byId.get(id) : undefined);

/** Whether this item exists and belongs in this slot. */
export const fits = (slot: Slot, id: unknown): id is string => findItem(id)?.slot === slot;
