import { COLLECTION as C } from '../config';
import { isLegendary, unitOf, type Item } from './catalog';

/** Everybody starts on level 1, so the first crate comes with this one. */
export const FIRST_LEVEL = 2;

/** Whether the crate that comes with a level has a legendary item in it, while there are any left to get. */
export const hasLegendary = (level: number): boolean => level % C.legendaryEvery === 0;

function draw(pool: readonly Item[], random: () => number): Item {
  let at = random() * pool.reduce((sum, i) => sum + C.chance[i.tier], 0);
  return pool.find((i) => (at -= C.chance[i.tier]) < 0) ?? pool[pool.length - 1];
}

/**
 * The items of the crate that comes with a level, out of all that the player can still get. There is no bad luck in it:
 * never something they have, a skin and a picture to choose between while there are both, and what they do not take can
 * come back later. The third item is another skin, or in some crates a background. The very first crate has a skin for
 * each of the units that come first in a match, and one of them is rare. Every few levels one of the items is legendary.
 */
export function rollCrate(pool: readonly Item[], level: number, random: () => number = Math.random): Item[] {
  const first = level === FIRST_LEVEL;
  const crate: Item[] = [];
  const rare = Math.floor(random() * C.choices);
  const scenic = random() < C.backgrounds;
  if (hasLegendary(level) && pool.some(isLegendary)) crate.push(draw(pool.filter(isLegendary), random));
  const extra = crate.length;
  while (crate.length < C.choices && crate.length < pool.length) {
    const n = crate.length - extra;
    // each wish narrows the choice, unless nothing would be left
    const wishes: Array<(i: Item) => boolean> = [
      (i) => crate.every((c) => c.slot !== i.slot),
      ...(first
        ? [(i: Item) => i.slot === `skin.${C.firstCrate[n]}`, (i: Item) => i.tier === (n === rare ? 'rare' : 'common')]
        : [(i: Item) => (n === 0 ? unitOf(i.slot) !== null : n === 1 ? i.slot === 'picture' : (i.slot === 'background') === scenic)]),
    ];
    let from = pool.filter((i) => !crate.includes(i));
    for (const wish of wishes) if (from.some(wish)) from = from.filter(wish);
    crate.push(draw(from, random));
  }
  return crate;
}
