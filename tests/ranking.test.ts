import { describe, expect, it } from 'vitest';
import { Ranking, type Rank } from '../src/ui/ranking';

/** A list of scores, best first. A negative one is out. */
const ranks = (...scores: number[]): Rank[] =>
  scores.map((s, id) => ({ id, score: Math.abs(s), alive: s >= 0 })).sort((a, b) => Number(b.alive) - Number(a.alive) || b.score - a.score);

describe('places in the list of scores', () => {
  it('starts in the right order', () => {
    expect(new Ranking().update(0, ranks(10, 40, 20))).toEqual([1, 2, 0]);
  });

  it('does not move while two are nearly level, whoever is ahead', () => {
    const r = new Ranking();
    r.update(0, ranks(1000, 990));
    for (let t = 1; t < 60; t++) expect(r.update(t, t % 8 < 5 ? ranks(1000, 1020) : ranks(1030, 1020)), String(t)).toEqual([0, 1]);
  });

  it('changes places after a moment with a clear lead, and after a while with any lead', () => {
    const r = new Ranking();
    r.update(0, ranks(1000, 990));
    expect(r.update(1, ranks(1000, 1100))).toEqual([0, 1]);
    expect(r.update(4, ranks(1000, 1100))).toEqual([1, 0]);
    expect(r.update(5, ranks(1101, 1100))).toEqual([1, 0]);
    expect(r.update(16, ranks(1101, 1100))).toEqual([1, 0]);
    expect(r.update(17, ranks(1101, 1100))).toEqual([0, 1]);
  });

  it('brings one from the last to the first place in one go, and whoever is out to the end', () => {
    const r = new Ranking();
    r.update(0, ranks(400, 300, 200, 100));
    r.update(1, ranks(400, 300, 200, 900));
    expect(r.update(4, ranks(400, 300, 200, 900))).toEqual([3, 0, 1, 2]);
    r.update(5, ranks(400, 300, 200, -900));
    expect(r.update(8, ranks(400, 300, 200, -900))).toEqual([0, 1, 2, 3]);
  });

  it('is right at once when a replay goes back', () => {
    const r = new Ranking();
    r.update(100, ranks(1000, 500));
    expect(r.update(20, ranks(10, 50))).toEqual([1, 0]);
  });
});
