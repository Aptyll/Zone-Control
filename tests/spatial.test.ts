import { describe, expect, it } from 'vitest';
import { SpatialHash } from '../src/sim/spatial';

describe('finding units nearby', () => {
  it('finds who touches whom with small cells just like in large ones', () => {
    const coarse = new SpatialHash(200, 6, 500);
    const fine = new SpatialHash(200, 2.5, 500);
    const at: Array<[number, number]> = [];
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 500; i++) {
      // a crowd, a few on cell borders, and some at the edges of the board
      const x = i % 10 === 0 ? Math.round(next() * 200) : i % 11 === 0 ? 200 : 90 + next() * 30;
      const y = i % 10 === 0 ? 0 : 90 + next() * 30;
      at.push([x, y]);
      coarse.insert(i, x, y);
      fine.insert(i, x, y);
    }
    const a = new Int32Array(500);
    const b = new Int32Array(500);
    let found = 0;
    at.forEach(([x, y], i) => {
      for (const r of [1.8, 3]) {
        const want = [...a.subarray(0, coarse.query(x, y, r, a))].filter((id) => id > i).sort((p, q) => p - q);
        const got = [...b.subarray(0, fine.queryAbove(i, x, y, r, b))].sort((p, q) => p - q);
        expect(got).toEqual(want);
        found += got.length;
      }
    });
    expect(found).toBeGreaterThan(1000);
  });

  it('finds enemies in the same order as a search among everybody, so ties go the same way', () => {
    const hash = new SpatialHash(200, 6, 400);
    const team = (id: number) => (id % 7 === 0 ? 3 : id % 2);
    for (let i = 0; i < 400; i++) hash.insert(i, 60 + team(i) * 12 + ((i * 37) % 23), 80 + ((i * 53) % 41), team(i));
    const a = new Int32Array(400);
    const b = new Int32Array(400);
    for (const t of [0, 1, 2, 3]) {
      const all = [...a.subarray(0, hash.query(78, 100, 17, a))];
      expect(all.length).toBeGreaterThan(100);
      expect([...b.subarray(0, hash.queryOthers(t, 78, 100, 17, b))]).toEqual(all.filter((id) => team(id) !== t));
    }
    hash.clear();
    expect(hash.queryOthers(0, 78, 100, 17, b)).toBe(0);
  });
});
