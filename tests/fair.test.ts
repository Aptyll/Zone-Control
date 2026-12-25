import { describe, expect, it } from 'vitest';
import { MAP, SIM_HZ, UT, type UnitType } from '../src/config';
import type { Unit } from '../src/sim/entities';
import { Rng } from '../src/sim/rng';
import type { World } from '../src/sim/world';
import { arena } from '../tools/duel';

const S = MAP.size;
/** Turns a point around the middle of the board by so many quarters. */
const turn = (quarters: number, x: number, y: number): [number, number] => {
  for (let i = 0; i < quarters; i++) [x, y] = [S - y, x];
  return [x, y];
};

/** Two mixed armies that walk at each other, or one that stands around, the whole battle turned by so many quarters. */
function battle(quarters: number, seed: number, n: number, idle: boolean): { w: World; army: Unit[] } {
  const w = arena(seed);
  const rng = new Rng(seed);
  const army: Unit[] = [];
  for (const owner of [0, 1]) {
    const dir = owner ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const x = S / 2 - dir * (20 + Math.floor(i / 9) * 3) + rng.next() - 0.5;
      const y = 45 + ((i % 9) - 4) * 3 + rng.next() - 0.5;
      army.push(w.spawnUnit(owner, Math.floor(rng.next() * 4) as UnitType, ...turn(quarters, x, y))!);
    }
  }
  for (const owner of idle ? [1] : [0, 1]) {
    const [x, y] = turn(quarters, S / 2 + (owner ? -30 : 30), 45);
    w.issue({ t: 'move', player: owner, units: army.filter((u) => u.owner === owner).map((u) => u.id), x, y, attack: true });
  }
  return { w, army };
}

describe('every side of the board', () => {
  it.each([[1, false], [2, false], [3, true]])('plays the same battle the same way, whichever corner an army comes from (seed %i, one side idle: %s)', (seed, idle) => {
    const [first, ...turned] = [0, 1, 2, 3].map((q) => battle(q, seed, 36, idle));
    for (let t = 0; t < 15 * SIM_HZ; t++) for (const { w } of [first, ...turned]) w.step();
    expect(first.army.filter((u) => u.alive).length).toBeLessThan(50); // it was a real fight
    turned.forEach(({ army }, k) => {
      expect(army.map((u) => u.alive)).toEqual(first.army.map((u) => u.alive));
      army.forEach((u, i) => {
        if (!u.alive) return;
        const [x, y] = turn(k + 1, first.army[i].x, first.army[i].y);
        expect(Math.hypot(u.x - x, u.y - y)).toBeLessThan(0.01);
      });
    });
  });

  it('sends a group to the same places, whichever way it goes', () => {
    const [first, ...turned] = [0, 1, 2, 3].map((q) => {
      const w = arena(1);
      const rng = new Rng(7);
      const group = Array.from({ length: 40 }, () => w.spawnUnit(0, UT.Trooper, ...turn(q, 60 + rng.next() * 20, 30 + rng.next() * 20))!);
      const [x, y] = turn(q, 120, 45);
      w.issue({ t: 'move', player: 0, units: group.map((u) => u.id), x, y, attack: false });
      w.step();
      return group;
    });
    turned.forEach((group, k) => group.forEach((u, i) => {
      const [x, y] = turn(k + 1, first[i].spotX, first[i].spotY);
      expect(Math.hypot(u.spotX - x, u.spotY - y)).toBeLessThan(0.01);
    }));
  });
});
