import { describe, expect, it } from 'vitest';
import { ST, UT } from '../src/config';
import { Order } from '../src/sim/entities';
import { World } from '../src/sim/world';

function aliveOf(w: World, owner: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < w.unitHigh; i++) if (w.units[i].alive && w.units[i].owner === owner) out.push(i);
  return out;
}

/** A world with no bunker production so tests control every unit. */
function quietWorld(): World {
  const w = new World({ humanPlayer: false });
  for (const s of w.structures) s.spawnTimer = 1e9;
  return w;
}

function spawnGroup(w: World, owner: number, type: number, x: number, y: number, n: number): number[] {
  const ids: number[] = [];
  for (let i = 0; i < n; i++) ids.push(w.spawnUnit(owner, type as 0, x + (i % 5) * 1.2, y + Math.floor(i / 5) * 1.2)!.id);
  return ids;
}

function run(w: World, seconds: number): void {
  for (let i = 0; i < seconds * 30; i++) w.step();
}

describe('movement', () => {
  it('a move order reaches its destination and goes idle', () => {
    const w = quietWorld();
    const ids = spawnGroup(w, 0, UT.Trooper, 40, 150, 10);
    w.issue({ t: 'move', player: 0, units: ids, x: 70, y: 120, attack: false });
    run(w, 25);
    for (const id of ids) {
      const u = w.units[id];
      expect(u.order).toBe(Order.Idle);
      expect(Math.hypot(u.x - 70, u.y - 120)).toBeLessThan(6);
    }
  });

  it('flow field paths around rocks instead of getting stuck', () => {
    const w = quietWorld();
    // pick a rock and send units from one side to the other
    const rock = w.map.rocks[0];
    const ids = spawnGroup(w, 0, UT.Trooper, rock.x - 8, rock.y, 5);
    w.issue({ t: 'move', player: 0, units: ids, x: rock.x + 8, y: rock.y, attack: false });
    run(w, 15);
    for (const id of ids) {
      const u = w.units[id];
      expect(Math.hypot(u.x - (rock.x + 8), u.y - rock.y)).toBeLessThan(4);
    }
  });

  it('units do not stack: separation keeps them apart', () => {
    const w = quietWorld();
    const ids = spawnGroup(w, 0, UT.Trooper, 100, 60, 30);
    w.issue({ t: 'move', player: 0, units: ids, x: 60, y: 60, attack: false });
    run(w, 20);
    let minD = Infinity;
    for (const a of ids) for (const b of ids) {
      if (a >= b) continue;
      const d = Math.hypot(w.units[a].x - w.units[b].x, w.units[a].y - w.units[b].y);
      minD = Math.min(minD, d);
    }
    expect(minD).toBeGreaterThan(0.6); // radius 0.55 each, overlap stays small
  });
});

describe('combat', () => {
  it('plain move ignores enemies; attack-move fights them', () => {
    const w = quietWorld();
    const mine = spawnGroup(w, 0, UT.Trooper, 50, 100, 5);
    spawnGroup(w, 1, UT.Trooper, 62, 100, 5);
    w.issue({ t: 'move', player: 0, units: mine, x: 80, y: 100, attack: false });
    let shotsByMe = 0;
    for (let i = 0; i < 60; i++) {
      w.step();
      for (const e of w.events) if (e.t === 'shot' && e.owner === 0) shotsByMe++;
      w.events.length = 0;
    }
    expect(shotsByMe).toBe(0);

    const w2 = quietWorld();
    const mine2 = spawnGroup(w2, 0, UT.Trooper, 50, 100, 5);
    spawnGroup(w2, 1, UT.Trooper, 62, 100, 5);
    w2.issue({ t: 'move', player: 0, units: mine2, x: 80, y: 100, attack: true });
    let shots2 = 0;
    for (let i = 0; i < 60; i++) {
      w2.step();
      for (const e of w2.events) if (e.t === 'shot' && e.owner === 0) shots2++;
      w2.events.length = 0;
    }
    expect(shots2).toBeGreaterThan(0);
  });

  it('attack-move stops to fight, then resumes to the destination', () => {
    const w = quietWorld();
    const mine = spawnGroup(w, 0, UT.Brute, 40, 100, 10);
    spawnGroup(w, 1, UT.Trooper, 60, 100, 4);
    w.issue({ t: 'move', player: 0, units: mine, x: 90, y: 100, attack: true });
    run(w, 40);
    expect(aliveOf(w, 1).length).toBe(0);
    const survivors = mine.filter((id) => w.units[id].alive);
    expect(survivors.length).toBeGreaterThan(5);
    for (const id of survivors) expect(Math.hypot(w.units[id].x - 90, w.units[id].y - 100)).toBeLessThan(6);
  });

  it('counter multiplier: Raiders deal 1.5x to Troopers', () => {
    const w = quietWorld();
    const t = w.spawnUnit(1, UT.Trooper, 100, 60)!;
    w.damageUnit(t, 8, 0, UT.Raider);
    expect(t.hp).toBeCloseTo(50 - 12);
    const b = w.spawnUnit(1, UT.Brute, 100, 70)!;
    w.damageUnit(b, 8, 0, UT.Raider);
    expect(b.hp).toBeCloseTo(125 - (8 - 1)); // no bonus, minus Brute base armor 1
  });

  it('units target units before structures', () => {
    const w = quietWorld();
    const enemyBunker = w.structures[1]; // player 1 corner
    const mine = spawnGroup(w, 0, UT.Trooper, enemyBunker.x + 7, enemyBunker.y + 7, 3);
    const defender = w.spawnUnit(1, UT.Trooper, enemyBunker.x + 4, enemyBunker.y + 10)!;
    w.issue({ t: 'move', player: 0, units: mine, x: enemyBunker.x + 7, y: enemyBunker.y + 7.5, attack: true });
    run(w, 0.5);
    for (const id of mine) {
      const u = w.units[id];
      if (u.target >= 0) {
        expect(u.targetIsStruct).toBe(false);
        expect(u.target).toBe(defender.id);
      }
    }
  });

  it('no friendly fire from splash', () => {
    const w = quietWorld();
    const ally = w.spawnUnit(0, UT.Trooper, 100, 100)!;
    const enemy = w.spawnUnit(1, UT.Trooper, 100.5, 100)!;
    enemy.cooldown = 1e9; // the enemy never shoots back, so any ally damage would be splash
    w.spawnUnit(0, UT.Howitzer, 90, 100);
    run(w, 4);
    expect(ally.hp).toBe(50);
    expect(enemy.hp).toBeLessThan(50);
  });
});

describe('bunkers', () => {
  it('spawn on their timer and pause at the supply cap', () => {
    const w = new World({ humanPlayer: false });
    run(w, 10.5);
    // 2s interval, first unit after 0.5s => 5 or 6 Troopers in 10.5s
    const n = aliveOf(w, 0).filter((id) => w.units[id].type === UT.Trooper).length;
    expect(n).toBeGreaterThanOrEqual(5);
    expect(n).toBeLessThanOrEqual(6);
    const p = w.players[0];
    p.supplyCap = p.supplyUsed; // force cap
    const before = aliveOf(w, 0).length;
    // recount would restore the cap, so freeze it by stepping manually without recount
    for (let i = 0; i < 90; i++) w.step();
    expect(aliveOf(w, 0).length).toBe(before);
  });

  it('kill pays bounty to the killer', () => {
    const w = quietWorld();
    const t = w.spawnUnit(1, UT.Trooper, 100, 60)!;
    w.damageUnit(t, 1000, 0, UT.Trooper);
    expect(t.alive).toBe(false);
    expect(w.players[0].minerals).toBe(2);
  });

  it('bunker footprint blocks the flow field', () => {
    const w = quietWorld();
    const s = w.structures.find((s) => s.owner === 0 && s.type === ST.Bunker)!;
    w.getField(100, 100);
    const c = w.flow.cellOf(s.x, s.y);
    expect(w.blocked[c]).toBe(1);
  });
});
