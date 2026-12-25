import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { standings } from '../src/ui/scoreboard';

describe('scoreboard', () => {
  const world = (scores: number[], out: number[] = []) => {
    const w = new World({ seed: 3, humanPlayer: false, mode: scores.length > 4 ? 'teams' : 'ffa' });
    scores.forEach((s, i) => (w.players[i].stats.score = s));
    for (const i of out) w.players[i].alive = false;
    return w;
  };

  it('lists every team and player, best score first', () => {
    const list = standings(world([10, 40, 500, 0, 30, 30, 5, 5]));
    expect(list.map((t) => [t.team, t.score])).toEqual([[1, 500], [2, 60], [0, 50], [3, 10]]);
    expect(list[2].players).toEqual([1, 0]);
  });

  it('counts only players still in the match and puts the others last', () => {
    const list = standings(world([10, 900, 50, 0, 800, 800, 5, 5], [1, 4, 5]));
    expect(list.map((t) => [t.team, t.score, t.alive])).toEqual([[1, 50, true], [0, 10, true], [3, 10, true], [2, 0, false]]);
    expect(list[1].players).toEqual([0, 1]);
  });

  it('ranks single players in free for all', () => {
    expect(standings(world([5, 20, 10, 0])).flatMap((t) => t.players)).toEqual([1, 2, 0, 3]);
  });
});
