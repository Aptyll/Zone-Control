import { describe, expect, it } from 'vitest';
import { ST } from '../src/config';
import { standings } from '../src/menu/standings';
import { World } from '../src/sim/world';

function fall(w: World, ...players: number[]): void {
  for (const s of w.structures) if (s.alive && s.type === ST.Bunker && players.includes(s.owner)) w.destroyStruct(s, 0);
  w.step();
  for (let i = 0; i < 20; i++) w.step();
}

describe('the standings on the end screen', () => {
  it('lists the teams in the order they finished, with the player first in their own', () => {
    const w = new World({ humanPlayer: true, mode: 'teams' });
    fall(w, 2, 3);
    fall(w, 1);
    expect(standings(w, 1).map((t) => t.place)).toEqual([null, null, null, 4]);
    expect(standings(w, 1).find((t) => t.players.includes(1))).toEqual({ place: null, players: [1, 0] }); // the partner fights on
    fall(w, 4, 5);
    fall(w, 6, 7);
    expect(w.winner).toBe(0);
    expect(standings(w, 0)).toEqual([{ place: 1, players: [0, 1] }, { place: 2, players: [6, 7] }, { place: 3, players: [4, 5] }, { place: 4, players: [2, 3] }]);
  });

  it('gives teams that fall together the same place', () => {
    const w = new World({ humanPlayer: true, mode: 'ffa' });
    fall(w, 1, 2);
    expect(standings(w, 0).map((t) => t.place)).toEqual([null, null, 3, 3]);
  });
});
