import { describe, expect, it } from 'vitest';
import { Ranking, type Rank } from '../src/ui/ranking';

/** A list of scores, best first. A negative one is out. */
const ranks = (...scores: number[]): Rank[] =>
  scores.map((s, id) => ({ id, score: Math.abs(s), alive: s >= 0 })).sort((a, b) => Number(b.alive) - Number(a.alive) || b.score - a.score);

describe('places in the list of scores', () => {
  it('starts in the right order', () => {
    expect(new Ranking().update(0, ranks(10, 40, 20))).toEqual([1, 2, 0]);
  });

  it('puts whoever passes somebody above them at once, by however little', () => {
    const r = new Ranking();
    r.update(0, ranks(1000, 990));
    expect(r.update(1, ranks(1000, 1001))).toEqual([1, 0]);
  });

  it('lets the same two rest before they change places again', () => {
    const r = new Ranking();
    r.update(0, ranks(1000, 990));
    r.update(1, ranks(1000, 1001));
    expect(r.update(3.9, ranks(1002, 1001))).toEqual([1, 0]);
    expect(r.update(4, ranks(1002, 1001))).toEqual([0, 1]);
  });

  it('moves nobody while two are level', () => {
    const r = new Ranking();
    r.update(0, ranks(1000, 990));
    expect(r.update(10, ranks(1000, 1000))).toEqual([0, 1]);
    r.update(20, ranks(1000, 1001));
    expect(r.update(30, ranks(1001, 1001))).toEqual([1, 0]);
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
