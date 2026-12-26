import type { BackgroundName } from '../render/three/backgrounds/style';

/**
 * Every skin, background and profile picture in the game. Plain data that needs no browser.
 *
 * Ids are saved in players' browsers and sent to other players: never rename or reuse one.
 */

/** Soldiers and vehicles that can wear a skin, by the name of their art files. */
export const SKIN_UNITS = ['trooper', 'raider', 'brute', 'sniper', 'howitzer', 'builder'] as const;
export type SkinUnit = (typeof SKIN_UNITS)[number];

/** What the units of one player wear: the name of a finish or of a special skin per unit type. The standard look when left out. */
export type Skins = Partial<Record<SkinUnit, string>>;

/** Where a chosen item goes: the look of one unit type, what stands around the arena behind the main menu, or the profile picture. */
export type Slot = `skin.${SkinUnit}` | 'background' | 'picture';
export const SLOTS: readonly Slot[] = [...SKIN_UNITS.map((u) => `skin.${u}` as const), 'background', 'picture'];

/** The unit a slot belongs to, or null for the background and the picture. */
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
  /** For backgrounds: its name in render/three/backgrounds/style.ts. */
  scene?: BackgroundName;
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
  ['tiger', 'Warpaint', 'rare'],
  ['racer', 'Racer', 'rare'],
  ['contour', 'Contour', 'rare'],
  ['blueprint', 'Blueprint', 'rare'],
  ['carbon', 'Carbon', 'rare'],
  ['hive', 'Hive', 'rare'],
  ['feather', 'Slipstream', 'rare'],
  ['wave', 'Tidal', 'rare'],
  ['scales', 'Scale Mail', 'rare'],
  ['frost', 'Frost', 'rare'],
  ['circuit', 'Circuit', 'rare'],
  ['marble', 'Porcelain', 'rare'],
];

/** Skins with armor of their own, each for one unit. */
const SPECIALS: ReadonlyArray<readonly [skin: string, name: string, unit: SkinUnit]> = [
  ['knight', 'Knight', 'trooper'],
  ['hussar', 'Knight', 'raider'],
  ['bastion', 'Knight', 'brute'],
  ['lancer', 'Knight', 'sniper'],
  ['bombard', 'Knight', 'howitzer'],
];

/** A unit's name as players see it. */
export const unitName = (unit: SkinUnit): string => unit[0].toUpperCase() + unit.slice(1);

const picture = (id: string, name: string, tier: Tier = 'common', from: Item['from'] = 'crate'): Item => ({ id: `pic.${id}`, name, slot: 'picture', tier, from });
const honor = (milestone: string, id: string, name: string): Item => ({ ...picture(id, name, 'common', 'milestone'), milestone });

const background = (scene: BackgroundName, name: string, tier: Tier = 'common', from: Item['from'] = 'crate'): Item => ({ id: `bg.${scene}`, name, slot: 'background', tier, from, scene });

const skin = (unit: SkinUnit, finish: string, set: string, tier: Tier): Item => ({ id: `${unit}.${finish}`, name: `${set} ${unitName(unit)}`, slot: `skin.${unit}`, tier, from: 'crate', finish, set });

export const ITEMS: readonly Item[] = [
  ...SPECIALS.map(([name, set, unit]) => skin(unit, name, set, 'legendary')),
  ...SKIN_UNITS.flatMap((unit) => SETS.map(([finish, set, tier]) => skin(unit, finish, set, tier))),
  background('rig', 'Lighting Rig', 'common', 'start'),
  background('tiles', 'Rising Tiles'),
  background('storm', 'Storm'),
  background('dunes', 'Desert Dusk'),
  background('forest', 'Old Forest'),
  background('orbit', 'High Orbit', 'rare'),
  background('aurora', 'Northern Lights', 'rare'),
  background('sea', 'Deep Sea', 'rare'),
  ...SKIN_UNITS.map((unit) => picture(unit, unitName(unit), 'common', 'start')),
  picture('bunker', 'Bunker'),
  picture('turret', 'Sentry Turret'),
  picture('radar', 'Sensor Tower'),
  picture('shield', 'Shield Tower'),
  picture('crystal', 'Crystal'),
  picture('ivory-helmet', 'Ivory Helmet'),
  picture('white-knight', 'White Knight'),
  picture('black-knight', 'Black Knight'),
  picture('bulwark', 'Bulwark'),
  picture('watchtower', 'Watchtower', 'rare'),
  picture('blue-knight', 'Blue Knight', 'rare'),
  picture('covering-fire', 'Covering Fire', 'rare'),
  picture('liftoff', 'Liftoff', 'rare'),
  picture('shield-wall', 'Shield Wall', 'rare'),
  picture('red-eye', 'Red Eye', 'rare'),
  picture('artillery', 'Heavy Artillery', 'rare'),
  picture('sparks', 'Sparks Fly', 'rare'),
  honor('nuke', 'nuke', 'Nuke'),
  honor('win', 'rifles', 'Crossed Rifles'),
  honor('win-ffa', 'north-star', 'North Star'),
  honor('comeback', 'mended', 'Mended Shield'),
  honor('win-hard', 'valor', 'Star of Valor'),
  honor('wreck', 'sledgehammer', 'Sledgehammer'),
  honor('fast', 'lightning', 'Lightning'),
  honor('matches', 'laurels', 'Laurels'),
  honor('all-kills-2', 'storm', 'Storm'),
  honor('streak', 'wings', 'Wings'),
  honor('ladder', 'crown', 'Crown'),
];

/** Pictures that left the game, and what whoever had one has instead. Their ids are still in saved data, so they stay taken. */
const GONE = new Map<unknown, string>([
  ['pic.fox', 'pic.ivory-helmet'],
  ['pic.boar', 'pic.bulwark'],
  ['pic.ram', 'pic.white-knight'],
  ['pic.raven', 'pic.black-knight'],
  ['pic.wolf', 'pic.covering-fire'],
  ['pic.bear', 'pic.shield-wall'],
  ['pic.lynx', 'pic.red-eye'],
  ['pic.tiger', 'pic.liftoff'],
  ['pic.stag', 'pic.artillery'],
  // these came from milestones, which now give another picture
  ['pic.eagle', 'pic.rifles'],
  ['pic.owl', 'pic.laurels'],
  ['pic.rhino', 'pic.sledgehammer'],
  ['pic.cobra', 'pic.lightning'],
  ['pic.phoenix', 'pic.mended'],
  ['pic.dragon', 'pic.valor'],
  ['pic.shark', 'pic.storm'],
  ['pic.lion', 'pic.crown'],
]);

/** The id to use for one that was saved, or sent, by any version of the game. */
export const idNow = <T>(id: T): T | string => GONE.get(id) ?? id;

export const isLegendary = (i: Item): boolean => i.tier === 'legendary';

/** The picture and the background of somebody who never chose one. */
export const FIRST_PICTURE = 'pic.trooper';
export const FIRST_BACKGROUND = 'bg.rig';

const byId = new Map(ITEMS.map((i) => [i.id, i]));

/** Where the picture of a background or a profile picture lies in public/forge. */
export const artOf = (id: string): string => `${id.replace('bg.', 'backgrounds/').replace('pic.', 'pictures/')}.webp`;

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

export const pictureIn = (look: Look = []): string => look.map(idNow).find((id) => fits('picture', id)) ?? FIRST_PICTURE;

export const skinsIn = (look: Look = []): Skins =>
  Object.fromEntries(SKIN_UNITS.map((u) => [u, findItem(look.find((id) => fits(`skin.${u}`, id)))?.finish]));
