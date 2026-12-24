import { Vector3, type Matrix4 } from 'three';
import { describe, expect, it } from 'vitest';
import type { FxKit } from '../src/render/three/combat/kit';
import type { FlashLight } from '../src/render/three/flashLight';
import { BunkerLife } from '../src/render/three/arena/bunkerLife';
import type { ArenaMap } from '../src/render/three/arena';
import { ARENA } from '../src/render/three/arena/style';
import type { Structure } from '../src/sim/entities';

const COL = [1, 1, 1];

/** Records what gets drawn instead of drawing it. */
function stage() {
  const seen = { pieces: [] as string[], heights: [] as number[], scars: [] as number[], effects: 0 };
  const effect = () => { seen.effects++; };
  const map = {
    addPiece: (name: string, m: Matrix4) => {
      seen.pieces.push(name);
      seen.heights.push(new Vector3().setFromMatrixPosition(m).y);
    },
    addSite: () => {},
    addScars: (n: number) => { seen.scars.push(n); },
  } as unknown as ArenaMap;
  const kit = {
    ready: true, soil: { dust: [0, 0, 0] }, puffs: { spawn: effect }, dust: { add: effect }, scrap: { add: effect },
    spark: effect, flash: effect, fireball: effect, scorch: effect,
  } as unknown as FxKit;
  const life = new BunkerLife(map, kit, { add: effect } as unknown as FlashLight);
  const s = { id: 1, x: 50, y: 50, half: 3.75, ring: 0, built: true, progress: 1, hp: 100, maxHp: 100 } as unknown as Structure;
  const frame = (live = true) => {
    seen.pieces.length = seen.heights.length = seen.scars.length = seen.effects = 0;
    life.begin();
    return life.step(s, live, COL, 1, 1 / 30);
  };
  return { life, s, seen, frame };
}

describe('a bunker going up, burning and coming down', () => {
  it('adds pieces as progress grows and hands over to the finished model', () => {
    const { s, seen, frame } = stage();
    s.built = false;
    let before = 0;
    for (const p of [0, 0.2, 0.5, 0.8, 1]) {
      s.progress = p;
      s.hp = 100 * (0.1 + 0.9 * p);
      for (let i = 0; i < 60; i++) expect(frame()).toBe(-1);
      expect(seen.pieces.length).toBeGreaterThan(before);
      before = seen.pieces.length;
    }
    s.built = true;
    for (let i = 0; i < 60; i++) frame();
    expect(frame()).toBeGreaterThan(0.9);
    expect(seen.pieces).toHaveLength(0);
  });

  it('is quiet at full health and shows more damage as health drops', () => {
    const { s, seen, frame } = stage();
    frame();
    expect([seen.effects, seen.scars.length]).toEqual([0, 0]);
    s.hp = 40;
    frame();
    expect(seen.scars).toEqual([0]);
    s.hp = 10;
    frame();
    expect(seen.scars).toEqual([1]);
    expect(seen.effects).toBeGreaterThan(0);
  });

  it('does not smoke for a building the player only remembers', () => {
    const { s, seen, frame } = stage();
    s.hp = 10;
    for (let i = 0; i < 30; i++) {
      frame(false);
      expect(seen.effects).toBe(0);
    }
  });

  it('leaves a low wreck that is gone after its time', () => {
    const { life, s, seen, frame } = stage();
    frame();
    life.destroyed(s, COL, 1);
    const pass = (dt: number) => {
      seen.pieces.length = seen.heights.length = 0;
      life.wreckage(dt, () => true, () => false);
    };
    for (let i = 0; i < 90; i++) pass(1 / 30);
    expect(seen.pieces.length).toBeGreaterThan(15);
    // units walk there, so nothing may stand taller than their knees
    expect(Math.max(...seen.heights)).toBeLessThan(0.7);
    for (let i = 0; i < ARENA.collapse.seconds * 10; i++) pass(0.1);
    pass(0.1);
    expect(seen.pieces).toHaveLength(0);
  });

  it('makes room at once when something new is built on the wreck', () => {
    const { life, s, seen, frame } = stage();
    frame();
    life.destroyed(s, COL, 1);
    for (let t = 0; t < ARENA.collapse.sink + 0.3; t += 0.1) life.wreckage(0.1, () => true, () => true);
    seen.pieces.length = 0;
    life.wreckage(0.1, () => true, () => true);
    expect(seen.pieces).toHaveLength(0);
  });
});
