import { COLLECTION as C } from '../config';
import type { Item } from './catalog';

function draw(pool: readonly Item[], random: () => number): Item {
  let at = random() * pool.reduce((sum, i) => sum + C.chance[i.tier], 0);
  return pool.find((i) => (at -= C.chance[i.tier]) < 0) ?? pool[pool.length - 1];
}

/**
 * The items of the next crate, out of all that the player can still get. There is no bad luck in it: never something
 * they have, a skin and a picture to choose between while there are both, and what they do not take can come back
 * later. The very first crate is all skins, because those are seen in the next match.
 */
export function rollCrate(pool: readonly Item[], first: boolean, random: () => number = Math.random): Item[] {
  const crate: Item[] = [];
  const isSkin = (i: Item) => i.slot !== 'picture';
  while (crate.length < C.choices && crate.length < pool.length) {
    // each wish narrows the choice, unless nothing would be left
    const wishes: Array<(i: Item) => boolean> = [
      (i) => (first || crate.length === 0 ? isSkin(i) : crate.length === 1 ? !isSkin(i) : true),
      (i) => crate.every((c) => c.slot !== i.slot),
    ];
    let from = pool.filter((i) => !crate.includes(i));
    for (const wish of wishes) if (from.some(wish)) from = from.filter(wish);
    crate.push(draw(from, random));
  }
  return crate;
}
