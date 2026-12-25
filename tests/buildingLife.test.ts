import { Vector3, type Matrix4 } from 'three';
import { describe, expect, it } from 'vitest';
import type { FxKit } from '../src/render/three/combat/kit';
import { BuildingLife } from '../src/render/three/arena/buildingLife';
import type { ArenaMap } from '../src/render/three/arena';
import { PLANS } from '../src/render/three/arena/buildings';
import { ARENA } from '../src/render/three/arena/style';
import { ST, STRUCT_STATS, type StructType } from '../src/config';
import type { Structure } from '../src/sim/entities';

const COL = [1, 1, 1];

/** Records what gets drawn instead of drawing it. */
function stage(type: number = ST.Bunker) {
  const seen = { pieces: [] as number[], heights: [] as number[], scars: 0, effects: 0 };
  const effect = () => { seen.effects++; };
  const map = {
    openPieces: () => {},
    addPiece: (_type: number, index: number, m: Matrix4) => {
      seen.pieces.push(index);
      seen.heights.push(new Vector3().setFromMatrixPosition(m).y);
    },
    addSite: () => {},
    addScar: () => { seen.scars++; },
  } as unknown as ArenaMap;
  const kit = {
    ready: true, soil: { dust: [0, 0, 0] }, puffs: { spawn: effect }, dust: { add: effect }, scrap: { add: effect },
    spark: effect, flash: effect, fireball: effect, scorch: effect,
  } as unknown as FxKit;
  const life = new BuildingLife(map, kit, () => {});
  const s = { id: 1, type, x: 50, y: 50, half: STRUCT_STATS[type as StructType].size / 2, look: (STRUCT_STATS[type as StructType].look ?? STRUCT_STATS[type as StructType].size) / 2, ring: 0, built: true, progress: 1, hp: 100, maxHp: 100 } as unknown as Structure;
  const frame = (live = true) => {
    seen.pieces.length = seen.heights.length = seen.scars = seen.effects = 0;
    life.begin();
    return life.step(s, live, COL, 1, 1 / 30);
  };
  return { life, s, seen, frame };
}

describe.each([['bunker', ST.Bunker], ['depot', ST.Depot], ['sensor tower', ST.Sensor], ['shield tower', ST.Shield]])('a %s going up, burning and coming down', (_name, type) => {
  it('adds pieces as progress grows and hands over to the finished model', () => {
    const { s, seen, frame } = stage(type);
    s.built = false;
    let before = 0;
    for (const p of [0, 0.2, 0.5, 0.8, 1]) {
      s.progress = p;
      s.hp = 100 * (0.1 + 0.9 * p);
      for (let i = 0; i < 60; i++) expect(frame()).toBe(-1);
      expect(seen.pieces.length).toBeGreaterThanOrEqual(before);
      before = seen.pieces.length;
    }
    expect(seen.pieces).toHaveLength(PLANS[type].order.length);
    s.built = true;
    for (let i = 0; i < 60; i++) frame();
    expect(frame()).toBeGreaterThan(0.9);
    expect(seen.pieces).toHaveLength(0);
  });

  it('is quiet at full health and shows more damage as health drops', () => {
    const { s, seen, frame } = stage(type);
    frame();
    expect([seen.effects, seen.scars]).toEqual([0, 0]);
    s.hp = 40;
    frame();
    const some = seen.scars;
    expect(some).toBe(PLANS[type].scars[0].length);
    s.hp = 10;
    frame();
    expect(seen.scars).toBeGreaterThan(some);
    expect(seen.effects).toBeGreaterThan(0);
  });

  it('does not smoke for a building the player only remembers', () => {
    const { s, seen, frame } = stage(type);
    s.hp = 10;
    for (let i = 0; i < 30; i++) {
      frame(false);
      expect(seen.effects).toBe(0);
    }
  });

  it('leaves a low wreck that is gone after its time', () => {
    const { life, s, seen, frame } = stage(type);
    frame();
    life.destroyed(s, COL, 1);
    const pass = (dt: number) => {
      seen.pieces.length = seen.heights.length = 0;
      life.wreckage(dt, () => true, () => false);
    };
    for (let i = 0; i < 90; i++) pass(1 / 30);
    expect(seen.pieces.length).toBe(PLANS[type].order.length);
    // units walk there, so nothing may stand taller than their knees
    expect(Math.max(...seen.heights)).toBeLessThan(0.7);
    for (let i = 0; i < ARENA.collapse.seconds * 10; i++) pass(0.1);
    pass(0.1);
    expect(seen.pieces).toHaveLength(0);
  });

  it('makes room at once when something new is built on the wreck', () => {
    const { life, s, seen, frame } = stage(type);
    frame();
    life.destroyed(s, COL, 1);
    for (let t = 0; t < ARENA.collapse.sink + 0.3; t += 0.1) life.wreckage(0.1, () => true, () => true);
    seen.pieces.length = 0;
    life.wreckage(0.1, () => true, () => true);
    expect(seen.pieces).toHaveLength(0);
  });
});

describe('a sentry turret', () => {
  it('falls in from above, lands with dust and then stays on the floor', () => {
    const { life, s, seen, frame } = stage(ST.Turret);
    life.dropped(s);
    const heights: number[] = [];
    let dust = 0;
    for (let i = 0; i < 30; i++) {
      expect(frame()).toBeGreaterThan(0);
      heights.push(life.height(s, true, 1 / 30));
      dust += seen.effects;
    }
    expect(heights[0]).toBeGreaterThan(5);
    expect(heights.at(-1)).toBe(0);
    expect(dust).toBeGreaterThan(0);
  });
});
