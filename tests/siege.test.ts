import { describe, expect, it } from 'vitest';
import { SIEGE, ST, UNIT_STATS, UT } from '../src/config';
import type { Unit } from '../src/sim/entities';
import { angleDiff, World } from '../src/sim/world';

function siegeWorld(siege = true): World {
  const w = new World({ humanPlayer: false, siege });
  for (const s of w.structures) s.spawnTimer = 1e9;
  for (const u of w.units) if (u.alive) w.killUnit(u, -1);
  for (const p of w.players) p.noBuilderSince = -1e9;
  return w;
}

function run(w: World, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    w.step();
    each?.();
  }
}

const tank = (w: World, x = 100, y = 60, owner = 0): Unit => w.spawnUnit(owner, UT.Howitzer, x, y)!;
const deploy = (w: World, u: Unit, on = true) => w.issue({ t: 'deploy', player: u.owner, units: [u.id], on });

describe('Howitzer siege mode', () => {
  it('does nothing in a normal world', () => {
    const w = siegeWorld(false);
    const u = tank(w);
    deploy(w, u);
    run(w, 5);
    expect(u.siege).toBe(0);
    expect(u.radius).toBe(UNIT_STATS[UT.Howitzer].radius);
  });

  it('deploys and packs up over time, and stands still while deployed', () => {
    const w = siegeWorld();
    const u = tank(w);
    deploy(w, u);
    run(w, SIEGE.deployTime / 2);
    expect(u.siege).toBeGreaterThan(0.4);
    expect(u.siege).toBeLessThan(0.6);
    run(w, SIEGE.deployTime / 2 + 0.1);
    expect(w.isDeployed(u)).toBe(true);
    expect(Math.hypot(u.x - 100, u.y - 60)).toBeLessThan(0.01);
    deploy(w, u, false);
    run(w, SIEGE.packTime + 0.1);
    expect(u.siege).toBe(0);
  });

  it('can be interrupted at any point without a jump', () => {
    const w = siegeWorld();
    const u = tank(w);
    let last = 0;
    let biggest = 0;
    const watch = () => {
      biggest = Math.max(biggest, Math.abs(u.siege - last));
      last = u.siege;
    };
    for (const [on, t] of [[true, 0.9], [false, 0.3], [true, 1.7], [false, 0.8], [true, 3]] as Array<[boolean, number]>) {
      deploy(w, u, on);
      run(w, t, watch);
    }
    expect(w.isDeployed(u)).toBe(true);
    expect(biggest).toBeLessThan(1 / 30 / Math.min(SIEGE.deployTime, SIEGE.packTime) + 1e-6);
  });

  it('packs up by itself on a move order, then drives there', () => {
    const w = siegeWorld();
    const u = tank(w);
    deploy(w, u);
    run(w, SIEGE.deployTime + 0.2);
    w.issue({ t: 'move', player: 0, units: [u.id], x: 120, y: 60, attack: false });
    run(w, SIEGE.packTime - 0.2);
    expect(u.x).toBeCloseTo(100, 3);
    run(w, 14);
    expect(Math.hypot(u.x - 120, u.y - 60)).toBeLessThan(3);
  });

  it('outranges its mobile mode and cannot hit targets that are too close', () => {
    const w = siegeWorld();
    const u = tank(w);
    const far = w.spawnUnit(1, UT.Brute, 116, 60)!;
    far.hp = 1e6;
    w.issue({ t: 'stop', player: 0, units: [u.id] });
    const hold = () => { far.x = 116; far.y = 60; far.target = -1; };
    run(w, 3, hold);
    expect(u.lastShotTick).toBeLessThan(0);
    deploy(w, u);
    run(w, SIEGE.deployTime + 4, hold);
    expect(u.lastShotTick).toBeGreaterThan(0);

    const w2 = siegeWorld();
    const u2 = tank(w2);
    const close = w2.spawnUnit(1, UT.Brute, 104, 60)!;
    deploy(w2, u2);
    run(w2, SIEGE.deployTime + 4, () => { close.x = 104; close.y = 60; close.hp = u2.hp = 100; });
    expect(u2.lastShotTick).toBeLessThan(0);
  });

  it('turns the gun to the target before it fires, and the shell lands after an arc', () => {
    const w = siegeWorld();
    const u = tank(w);
    deploy(w, u);
    run(w, SIEGE.deployTime + 0.2);
    const facing = u.facing;
    const d = w.addStructure(1, ST.Depot, 100, 46, true);
    let hits = 0;
    let shots = 0;
    let maxTurn = 0;
    run(w, 6, () => {
      maxTurn = Math.max(maxTurn, Math.abs(angleDiff(u.pTurret, u.turret)));
      for (const e of w.events) {
        if (e.t === 'shot') {
          shots++;
          expect(Math.abs(angleDiff(u.turret, -Math.PI / 2))).toBeLessThan(0.2);
        }
        if (e.t === 'hit') hits++;
      }
      w.events.length = 0;
    });
    expect(shots).toBeGreaterThan(0);
    expect(hits).toBeGreaterThan(0);
    expect(d.hp).toBeLessThan(d.maxHp);
    expect(u.facing).toBe(facing);
    expect(maxTurn).toBeLessThanOrEqual(SIEGE.deployed.turretRate / 30 + 1e-9);
  });

  it('folds the gun forward in one smooth sweep when it packs up next to a target', () => {
    const w = siegeWorld();
    const u = tank(w);
    deploy(w, u);
    run(w, SIEGE.deployTime + 0.2);
    w.addStructure(1, ST.Depot, 107, 54, true);
    run(w, 3);
    const start = Math.abs(angleDiff(u.facing, u.turret));
    expect(start).toBeGreaterThan(0.3);
    deploy(w, u, false);
    let last = start;
    while (u.siege > 0) {
      w.step();
      const off = Math.abs(angleDiff(u.facing, u.turret));
      if (u.siege > 0) expect(off).toBeLessThanOrEqual(last + 1e-9);
      last = off;
    }
    expect(last).toBeLessThan(0.15);
  });

  it('is not pushed out of place by a crowd while deployed', () => {
    const w = siegeWorld();
    const u = tank(w);
    deploy(w, u);
    run(w, SIEGE.deployTime + 0.1);
    const ids: number[] = [];
    for (let i = 0; i < 12; i++) ids.push(w.spawnUnit(0, UT.Trooper, 92, 57 + i * 0.5)!.id);
    w.issue({ t: 'move', player: 0, units: ids, x: 112, y: 60, attack: false });
    run(w, 8);
    expect(Math.hypot(u.x - 100, u.y - 60)).toBeLessThan(0.05);
  });
});
