import { COLLECTION } from '../config';
import { Saved } from '../profile/saved';
import { milestoneReached, onMilestonesChange } from '../profile/reached';
import type { MatchRecord } from '../profile/record';
import type { BackgroundName } from '../render/three/backgrounds/style';
import { FIRST_BACKGROUND, FIRST_PICTURE, ITEMS, SKIN_UNITS, SLOTS, findItem, fits, idNow, isLegendary, type Item, type Skins, type Slot } from './catalog';
import { FIRST_LEVEL, hasLegendary, rollCrate } from './crate';
import { levelAt, payFor, type Level, type Pay } from './points';

/** What the player owns, wears and has earned. */

interface Data {
  points: number;
  /** When each item was taken, in milliseconds since 1970. */
  owned: Record<string, number>;
  chosen: Partial<Record<Slot, string>>;
  /** Crates opened so far. There is one per level. */
  opened: number;
  /** What the next crate holds. It is kept, so closing the page and coming back does not change it. */
  crate: string[];
  /** Points paid by match id, so that nothing pays twice. */
  paid: Record<string, number>;
}

const PAID_KEPT = 50; // matches
const MOST = 1e7; // points; more is damaged data
const TUTORIAL = 'tutorial'; // its id in `paid`

const object = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const count = (v: unknown): number => (typeof v === 'number' && v > 0 ? Math.floor(Math.min(v, MOST)) : 0);
const numbers = (v: unknown) => Object.fromEntries(Object.entries(object(v)).filter((e): e is [string, number] => typeof e[1] === 'number'));

/** Items this version does not know stay in `owned`: they come from a newer one. */
function clean(data: unknown): Data {
  const d = object(data);
  const chosen = object(d.chosen);
  const wears = (s: Slot) => idNow(chosen[s]);
  return {
    points: count(d.points), opened: count(d.opened), paid: numbers(d.paid),
    owned: Object.fromEntries(Object.entries(numbers(d.owned)).map(([id, at]) => [idNow(id), at])),
    chosen: Object.fromEntries(SLOTS.filter((s) => fits(s, wears(s))).map((s) => [s, wears(s)])),
    crate: Array.isArray(d.crate) ? d.crate.map(idNow).filter((id) => findItem(id)) : [],
  };
}

const saved = new Saved<Data>('zc-collection', clean);

export function owns(id: string): boolean {
  const item = findItem(id);
  return item?.from === 'milestone' ? milestoneReached(item.milestone!) : item?.from === 'start' || id in saved.value.owned;
}

/** Calls `f` after every change to the collection, also from another tab. Returns a function that stops it. */
export function onCollectionChange(f: () => void): () => void {
  const stops = [saved.watch(f), onMilestonesChange(f)];
  return () => stops.forEach((stop) => stop());
}

/** The item in a slot, or null for the standard look. */
export function chosen(slot: Slot): string | null {
  const id = saved.value.chosen[slot];
  return id && owns(id) ? id : null;
}

export function choose(slot: Slot, id: string | null): void {
  if (id !== null && (!fits(slot, id) || !owns(id))) return;
  saved.update((d) => ({ ...d, chosen: { ...d.chosen, [slot]: id ?? undefined } }));
}

export const myPicture = (): string => chosen('picture') ?? FIRST_PICTURE;

/** To try things on: ?wear=<finish> for every unit, and ?background=<name>. */
const tried = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

/** What the player's units wear. */
export const mySkins = (): Skins => Object.fromEntries(SKIN_UNITS.map((u) => [u, tried.get('wear') ?? findItem(chosen(`skin.${u}`))?.finish]));

/** What stands around the arena behind the main menu. */
export const myBackground = (): BackgroundName => findItem([`bg.${tried.get('background')}`, chosen('background')].find((id) => fits('background', id)) ?? FIRST_BACKGROUND)!.scene!;

/** What other players get to see: see `Look`. Nobody else sees the background. */
export const myLook = (): string[] => SLOTS.filter((s) => s !== 'background').map(chosen).filter((id) => id !== null);

export const playerLevel = (): Level => levelAt(saved.value.points);

/** What the player can still get out of crates. */
const stillToGet = (): Item[] => ITEMS.filter((i) => i.from === 'crate' && !owns(i.id));

/** Crates waiting to be opened. None once the player owns everything. */
export const cratesWaiting = (): number => (stillToGet().length ? Math.max(0, playerLevel().level - 1 - saved.value.opened) : 0);

/** The level that brings the crate the player opens next. */
const nextCrateLevel = (): number => saved.value.opened + FIRST_LEVEL;

/** The next level whose crate has a legendary item in it, or null when the player owns them all. */
export function legendaryLevel(): number | null {
  if (!stillToGet().some(isLegendary)) return null;
  let level = nextCrateLevel();
  while (!hasLegendary(level)) level++;
  return level;
}

/** The items to choose from in the next crate, or none when no crate is waiting. */
export function nextCrate(): Item[] {
  if (!cratesWaiting()) return [];
  const kept = saved.value.crate.filter((id) => !owns(id));
  if (kept.length) return kept.map((id) => findItem(id)!);
  const crate = rollCrate(stillToGet(), nextCrateLevel());
  saved.update((d) => ({ ...d, crate: crate.map((i) => i.id) }));
  return crate;
}

/** Takes one item out of the waiting crate. The others go back for later. */
export function takeFromCrate(id: string): boolean {
  if (!nextCrate().some((i) => i.id === id)) return false;
  saved.update((d) => ({ ...d, owned: { ...d.owned, [id]: Date.now() }, opened: d.opened + 1, crate: [] }));
  return true;
}

/** What a match, or the tutorial, brought. */
export interface Reward {
  id: string;
  pay: Pay;
  before: Level;
  after: Level;
}

/** Adds what `id` pays, less what it paid before: somebody can leave an online match, come back and finish it. */
function pay(id: string, what: Pay): Reward {
  const before = playerLevel();
  const more = Math.max(0, what.time + what.win - (saved.value.paid[id] ?? 0));
  if (more) {
    saved.update((d) => {
      const { [id]: had = 0, ...others } = d.paid;
      const newest = Object.entries(others).filter(([k], i, all) => k === TUTORIAL || i > all.length - PAID_KEPT);
      return { ...d, points: d.points + more, paid: { ...Object.fromEntries(newest), [id]: had + more } };
    });
  }
  return { id, pay: what, before, after: playerLevel() };
}

export const payMatch = (m: Pick<MatchRecord, 'id' | 'kind' | 'result' | 'seconds'>): Reward => pay(m.id, payFor(m));

export const payTutorial = (): Reward => pay(TUTORIAL, { time: COLLECTION.tutorial, win: 0 });

/** Everything about the collection, to save it somewhere else. `takeCollection` takes it. */
export const collectionData = (): unknown => saved.value;

/** The picture and the level in such data. */
export function lookInto(data: unknown): { picture: string; level: number } {
  const d = clean(data);
  return { picture: d.chosen.picture ?? FIRST_PICTURE, level: levelAt(d.points).level };
}

/**
 * Puts the collections of two places together. The player gets the items of both, and wears what the data says.
 * `matches`: those of the other place that were not in this browser. They pay on top of what was earned here.
 */
export function takeCollection(data: unknown, matches: ReadonlyArray<Pick<MatchRecord, 'kind' | 'result' | 'seconds'>>): void {
  const there = clean(data);
  saved.update((here) => {
    const worth = matches.map(payFor).reduce((n, p) => n + p.time + p.win, 0);
    const twice = Object.keys(there.owned).filter((id) => id in here.owned).length;
    return {
      ...here,
      points: Math.max(there.points, here.points + worth),
      owned: { ...there.owned, ...here.owned },
      chosen: { ...here.chosen, ...there.chosen },
      opened: here.opened + there.opened - twice, // an item from both places leaves one crate to open again
      crate: here.crate.length ? here.crate : there.crate,
      paid: { ...there.paid, ...here.paid },
    };
  });
}

/** Whether nothing was ever earned in this browser. */
export const isNew = (): boolean => saved.value.points === 0;
