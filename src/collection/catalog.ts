/**
 * Every skin and profile picture in the game. Plain data that needs no browser.
 *
 * Ids are saved in players' browsers and sent to other players: never rename or reuse one.
 */

/** Soldiers and vehicles that can wear a skin, by the name of their art files. */
export const SKIN_UNITS = ['trooper', 'raider', 'brute', 'sniper', 'howitzer', 'builder'] as const;
export type SkinUnit = (typeof SKIN_UNITS)[number];

/** What the units of one player wear: the name of a finish or of a special skin per unit type. The standard look when left out. */
export type Skins = Partial<Record<SkinUnit, string>>;

/** Where a chosen item goes: the profile picture, or the look of one unit type. */
export type Slot = 'picture' | `skin.${SkinUnit}`;
export const SLOTS: readonly Slot[] = ['picture', ...SKIN_UNITS.map((u) => `skin.${u}` as const)];

/** The unit a slot belongs to, or null for the picture. */
export const unitOf = (slot: Slot): SkinUnit | null => SKIN_UNITS.find((u) => slot === `skin.${u}`) ?? null;

export const TIERS = ['common', 'rare', 'legendary'] as const;
export type Tier = (typeof TIERS)[number];

export interface Item {
  id: string;
  name: string;
  slot: Slot;
  /** How rare it is in crates. */
  tier: Tier;
  /** `start`: everybody has it. `crate`: it can be in a crate. `milestone`: only that milestone gives it. */
  from: 'start' | 'crate' | 'milestone';
  /** The id of the milestone (src/profile/milestones.ts). */
  milestone?: string;
  /** For skins: the name of the finish (render/three/forge/skins/finishes.ts) or of the special skin (specials.ts next to it). */
  finish?: string;
  /** For skins: what players call it where the unit is clear. */
  set?: string;
}

/**
 * The finishes to collect, how players know them, and how rare they are. Each one is a set: there is one skin of it
 * for every unit, so a whole army can match.
 */
const SETS: ReadonlyArray<readonly [finish: string, name: string, tier: Tier]> = [
  ['ivory', 'Ivory', 'common'],
  ['onyx', 'Onyx', 'common'],
  ['bronze', 'Bronze', 'common'],
  ['silver', 'Silver', 'common'],
  ['splinter', 'Splinter', 'common'],
  ['digital', 'Digital', 'common'],
  ['chevron', 'Chevron', 'common'],
  ['board', 'Checkered', 'common'],
  ['tiger', 'Tiger', 'rare'],
  ['racer', 'Racer', 'rare'],
  ['contour', 'Contour', 'rare'],
  ['blueprint', 'Blueprint', 'rare'],
  ['carbon', 'Carbon', 'rare'],
  ['hive', 'Hive', 'rare'],
  ['feather', 'Hawk', 'rare'],
  ['wave', 'Tidal', 'rare'],
  ['scales', 'Dragonscale', 'rare'],
  ['frost', 'Frost', 'rare'],
  ['circuit', 'Circuit', 'rare'],
  ['marble', 'Porcelain', 'rare'],
];

/** Skins with armor of their own, each for one unit. */
const SPECIALS: ReadonlyArray<readonly [skin: string, name: string, unit: SkinUnit]> = [
  ['knight', 'Knight', 'trooper'],
];

/** A unit's name as players see it. */
export const unitName = (unit: SkinUnit): string => unit[0].toUpperCase() + unit.slice(1);

const picture = (id: string, name: string, tier: Tier = 'common', from: Item['from'] = 'crate'): Item => ({ id: `pic.${id}`, name, slot: 'picture', tier, from });
const honor = (milestone: string, id: string, name: string): Item => ({ ...picture(id, name, 'common', 'milestone'), milestone });

const skin = (unit: SkinUnit, finish: string, set: string, tier: Tier): Item => ({ id: `${unit}.${finish}`, name: `${set} ${unitName(unit)}`, slot: `skin.${unit}`, tier, from: 'crate', finish, set });

export const ITEMS: readonly Item[] = [
  ...SPECIALS.map(([name, set, unit]) => skin(unit, name, set, 'legendary')),
  ...SKIN_UNITS.flatMap((unit) => SETS.map(([finish, set, tier]) => skin(unit, finish, set, tier))),
  ...SKIN_UNITS.map((unit) => picture(unit, unitName(unit), 'common', 'start')),
  picture('fox', 'Fox'),
  picture('boar', 'Boar'),
  picture('ram', 'Ram'),
  picture('raven', 'Raven'),
  picture('bunker', 'Bunker'),
  picture('turret', 'Sentry Turret'),
  picture('radar', 'Sensor Tower'),
  picture('shield', 'Shield Tower'),
  picture('crystal', 'Crystal'),
  picture('wolf', 'Wolf', 'rare'),
  picture('bear', 'Bear', 'rare'),
  picture('lynx', 'Lynx', 'rare'),
  picture('tiger', 'Tiger', 'rare'),
  picture('stag', 'Stag', 'rare'),
  picture('watchtower', 'Watchtower', 'rare'),
  honor('nuke', 'nuke', 'Nuke'),
  honor('win', 'eagle', 'Eagle'),
  honor('matches', 'owl', 'Owl'),
  honor('wreck', 'rhino', 'Rhino'),
  honor('fast', 'cobra', 'Cobra'),
  honor('comeback', 'phoenix', 'Phoenix'),
  honor('win-hard', 'dragon', 'Dragon'),
  honor('all-kills-2', 'shark', 'Shark'),
  honor('ladder', 'lion', 'Lion'),
];

export const isLegendary = (i: Item): boolean => i.tier === 'legendary';

/** The picture of somebody who never chose one. */
export const FIRST_PICTURE = 'pic.trooper';

const byId = new Map(ITEMS.map((i) => [i.id, i]));

export const findItem = (id: unknown): Item | undefined => (typeof id === 'string' ? byId.get(id) : undefined);

/** What reaching a milestone gives, if anything. */
export const honorOf = (milestone: string): Item | undefined => ITEMS.find((i) => i.milestone === milestone);

/** Whether this item exists and belongs in this slot. */
export const fits = (slot: Slot, id: unknown): id is string => findItem(id)?.slot === slot;

/**
 * What a player shows to others: the ids of a picture and of skins. It comes from another browser, so it can hold ids
 * that only a newer version of the game knows. Those count as nothing.
 */
export type Look = readonly string[];

export const pictureIn = (look: Look = []): string => look.find((id) => fits('picture', id)) ?? FIRST_PICTURE;

export const skinsIn = (look: Look = []): Skins =>
  Object.fromEntries(SKIN_UNITS.map((u) => [u, findItem(look.find((id) => fits(`skin.${u}`, id)))?.finish]));
