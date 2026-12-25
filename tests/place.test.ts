import { describe, expect, it } from 'vitest';
import { BUILD, MAP, ST, STRUCT_STATS, TILE, UT } from '../src/config';
import { settle } from '../src/input/place';
import { World } from '../src/sim/world';

/** Where a building goes with the mouse at some place. */

function explored(): World {
  const w = new World({ humanPlayer: false });
  w.fog.explored[0].fill(1);
  return w;
}

const BUNKER = STRUCT_STATS[ST.Bunker].size / 2;
const CACHE = STRUCT_STATS[ST.Depot].size / 2;
const tile = (x: number, y: number) => [Math.floor(x / TILE), Math.floor(y / TILE)];

describe('placing a building', () => {
  it('fits a bunker into a free tile wherever the mouse is on it', () => {
    const w = explored();
    for (let x = 2.02 * TILE; x < 3 * TILE; x += 1.3) {
      for (let y = 3.02 * TILE; y < 4 * TILE; y += 1.3) {
        const p = settle(w, 0, ST.Bunker, x, y);
        expect(p.err).toBe('');
        expect(Math.max(Math.abs(p.x - x), Math.abs(p.y - y))).toBeLessThanOrEqual(BUNKER + 0.5); // the mouse stays on it
        expect([p.x, p.y]).toEqual(World.snap(ST.Bunker, p.x, p.y));
        expect(w.placementError(0, ST.Bunker, p.x, p.y)).toBe('');
      }
    }
  });

  it('takes the tile under the mouse, not its neighbor', () => {
    const w = explored();
    for (const [x, y] of [[2.04, 3.5], [2.96, 3.5], [2.5, 3.04], [2.5, 3.96], [2.04, 3.04]]) {
      const p = settle(w, 0, ST.Bunker, x * TILE, y * TILE);
      expect(tile(p.x, p.y)).toEqual([2, 3]);
    }
  });

  it('keeps a building on the map when the mouse is at the edge or past it', () => {
    const w = explored();
    for (const type of [ST.Bunker, ST.Depot, ST.Sensor, ST.Turret, ST.GunSite] as const) {
      for (const [x, y] of [[62, 0.1], [62, -9], [0.1, 62], [199.9, 110], [230, 110], [87, 199.9]]) {
        const p = settle(w, 0, type, x, y);
        expect([type, x, y, p.err]).toEqual([type, x, y, '']);
        const off = STRUCT_STATS[type].size / 2 + BUILD.edgeGap;
        expect(Math.min(p.x, p.y, MAP.size - p.x, MAP.size - p.y)).toBeGreaterThanOrEqual(off);
      }
    }
  });

  it('stays right under the mouse where the building fits', () => {
    const w = explored();
    for (const [x, y] of [[60.3, 90.6], [65.9, 84.2]]) {
      expect(settle(w, 0, ST.Bunker, x, y)).toEqual({ x: World.snap(ST.Bunker, x, y)[0], y: World.snap(ST.Bunker, x, y)[1], err: '' });
    }
  });

  it('says what is in the way when nothing near is free', () => {
    const w = explored();
    const home = w.structures.find((s) => s.owner === 0 && s.type === ST.Bunker)!;
    const p = settle(w, 0, ST.Depot, home.x, home.y);
    expect(p.err).toMatch(/another building/);
    expect([p.x, p.y]).toEqual(World.snap(ST.Depot, home.x, home.y));
  });

  it('puts the next building right beside the last one', () => {
    const w = explored();
    const first = w.addStructure(0, ST.Depot, ...World.snap(ST.Depot, 62, 90), true);
    const p = settle(w, 0, ST.Depot, first.x + 5.5, first.y);
    expect(p.err).toBe('');
    expect(p.y).toBe(first.y);
    expect(p.x - first.x).toBeGreaterThanOrEqual(2 * CACHE + BUILD.structGap);
    expect(p.x - first.x).toBeLessThan(2 * CACHE + BUILD.structGap + 1);
  });

  it('is a place that the match accepts', () => {
    const w = explored();
    w.players[0].minerals = 1000;
    const b = w.units.find((u) => u.alive && u.owner === 0 && u.type === UT.Builder)!;
    const [x, y] = [2.02 * TILE, 3.98 * TILE];
    const before = w.buildError(0, b.id, ST.Bunker, x, y);
    expect(before).toMatch(/inside one tile/);
    const p = settle(w, 0, ST.Bunker, x, y, b);
    expect(w.buildError(0, b.id, ST.Bunker, p.x, p.y)).toBe('');
  });
});
