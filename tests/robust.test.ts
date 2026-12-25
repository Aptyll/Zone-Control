import { describe, expect, it } from 'vitest';
import { SIM_HZ, ST, STRUCT_STATS, UT } from '../src/config';
import { Order } from '../src/sim/entities';
import { bayAt } from '../src/sim/map';
import { World } from '../src/sim/world';

/** A world where nothing is produced, so a test controls every unit. */
function quietWorld(mode: 'ffa' | 'teams' = 'ffa'): World {
  const w = new World({ humanPlayer: false, mode });
  for (const s of w.structures) s.makesUnits = false;
  for (const u of w.units) if (u.alive) w.killUnit(u, -1);
  w.builderRespawns.length = 0;
  return w;
}

function run(w: World, seconds: number): void {
  for (let i = 0; i < seconds * SIM_HZ; i++) w.step();
}

describe('things found by random play', () => {
  it('a shot at a dead soldier never hits the next one to spawn', () => {
    const w = quietWorld();
    const shooter = w.spawnUnit(0, UT.Brute, 60, 100)!; // the only soldier whose shots take time to arrive
    const victim = w.spawnUnit(1, UT.Trooper, 71, 100)!;
    for (let i = 0; i < 5 * SIM_HZ && !w.projectiles.some((p) => p.alive); i++) w.step();
    expect(w.projectiles.some((p) => p.alive)).toBe(true);
    const id = victim.id;
    w.killUnit(victim, -1);
    const next = w.spawnUnit(0, UT.Trooper, 62, 100)!; // one of the shooter's own
    expect(next.id).not.toBe(id);
    run(w, 1);
    expect(next.hp).toBe(w.maxHp(0, UT.Trooper));
    expect(shooter.alive).toBe(true);
  });

  it('gives ids back after a while', () => {
    const w = quietWorld();
    const ids = new Set<number>();
    for (let i = 0; i < 50; i++) {
      const u = w.spawnUnit(0, UT.Trooper, 60, 100)!;
      ids.add(u.id);
      w.killUnit(u, -1);
      run(w, 4);
    }
    expect(ids.size).toBeLessThan(5);
  });

  it('soldiers ordered into a corner bay stop at its edge', () => {
    const w = quietWorld();
    const u = w.spawnUnit(0, UT.Trooper, 5, 150)!;
    w.issue({ t: 'move', player: 0, units: [u.id], x: 5, y: 195, attack: false });
    run(w, 15);
    expect(u.order).toBe(Order.Idle);
    expect(bayAt(u.x, u.y)).toBe(-1);
    expect(u.y).toBeGreaterThan(168);
  });

  it('soldiers ordered onto a building stop beside it instead of pushing forever', () => {
    const w = quietWorld();
    const home = w.structures.find((s) => s.owner === 0)!;
    const u = w.spawnUnit(0, UT.Trooper, home.x, home.y - 20)!;
    w.issue({ t: 'move', player: 0, units: [u.id], x: home.x, y: home.y, attack: true });
    run(w, 15);
    expect(u.order).toBe(Order.Idle);
    expect(w.distToStruct(home, u.x, u.y)).toBeLessThan(5);
  });

  it('a soldier in the slot between two buildings finds the way out', () => {
    // measured in a match: the unit walked against the depot's wall for as long as its goal was level with it
    const w = quietWorld();
    const depot = STRUCT_STATS[ST.Depot].size / 2;
    w.addStructure(0, ST.Bunker, 62.5, 87.5, true).makesUnits = false;
    w.addStructure(0, ST.Depot, 62.5 + 3.75 + 2.75 + depot, 88, true);
    const u = w.spawnUnit(0, UT.Trooper, 67.6, 88)!;
    w.issue({ t: 'move', player: 0, units: [u.id], x: 90, y: 88, attack: true });
    run(w, 12);
    expect(u.x).toBeGreaterThan(82);
  });

  it('a builder that cannot get to its site gives up and gets the minerals back', () => {
    const w = quietWorld();
    w.players[0].minerals = 1000;
    const b = w.spawnUnit(0, UT.Builder, 37.5, 145)!;
    w.players[0].expert = true; // the site is on the tile kept for a Howitzer
    run(w, 0.5);
    expect(w.issueBuild(0, b.id, ST.Bunker, 37.5, 162.5)).toBe(true);
    for (let i = 0; i < 12 * SIM_HZ; i++) {
      w.step();
      b.x = 37.5; // something holds it in place
      b.y = 145;
    }
    expect(b.order).toBe(Order.Idle);
    expect(w.players[0].minerals).toBeGreaterThanOrEqual(1000);
  });

  it('a building never buries a crystal', () => {
    const w = quietWorld();
    const c = w.addCrystal(0, 62, 88);
    const s = w.addStructure(0, ST.Bunker, 62.5, 87.5, false);
    expect(Math.max(Math.abs(c.x - s.x), Math.abs(c.y - s.y))).toBeGreaterThan(s.half);
    const u = w.spawnUnit(1, UT.Trooper, c.x, c.y)!;
    run(w, 0.5);
    expect(w.crystals).toHaveLength(0);
    expect(u.alive).toBe(true);
  });

  it('minerals a builder was about to spend go to the partner when its owner is knocked out', () => {
    const w = quietWorld('teams');
    w.players[0].minerals = 1000;
    const before = w.players[1].minerals;
    const b = w.spawnUnit(0, UT.Builder, 62.5, 170)!;
    run(w, 0.5);
    const had = w.players[0].minerals;
    expect(w.issueBuild(0, b.id, ST.Bunker, 62.5, 187.5)).toBe(true);
    expect(w.players[0].minerals).toBe(had - 1000);
    w.destroyStruct(w.structures.find((s) => s.owner === 0)!, -1);
    w.step();
    expect(w.players[0].alive).toBe(false);
    expect(w.players[1].minerals).toBe(before + had);
  });

  it('an unfinished bunker that falls is not a lost bunker, so nobody loses more than they built', () => {
    const w = quietWorld();
    const { stats } = w.players[0];
    w.destroyStruct(w.addStructure(0, ST.Bunker, 62.5, 87.5, false), 1);
    expect(stats.bunkersLost).toBe(0);
    w.destroyStruct(w.structures.find((s) => s.alive && s.owner === 0)!, 1);
    expect(stats.bunkersLost).toBe(1);
  });
});
