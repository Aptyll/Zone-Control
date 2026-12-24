import { describe, expect, it } from 'vitest';
import { DT, SIEGE, SIM_HZ, ST, UT } from '../src/config';
import type { Unit } from '../src/sim/entities';
import { angleDiff, World } from '../src/sim/world';

function siegeWorld(): World {
  const w = new World({ humanPlayer: false });
  for (const s of w.structures) s.makesUnits = false;
  for (const u of w.units) if (u.alive) w.killUnit(u, -1);
  w.builderRespawns.length = 0;
  for (const p of w.fog.explored) p.fill(1);
  return w;
}

function run(w: World, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds * SIM_HZ); i++) {
    w.step();
    each?.();
  }
}

const tank = (w: World, x = 100, y = 60, owner = 0): Unit => w.spawnUnit(owner, UT.Howitzer, x, y)!;
const deploy = (w: World, u: Unit, on = true) => w.issue({ t: 'deploy', player: u.owner, units: [u.id], on });

describe('Howitzer siege mode', () => {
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
    expect(biggest).toBeLessThan(DT / Math.min(SIEGE.deployTime, SIEGE.packTime) + 1e-6);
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
    const X = 100 + (SIEGE.mobile.range + SIEGE.deployed.range) / 2;
    const far = w.spawnUnit(1, UT.Brute, X, 60)!;
    w.spawnUnit(0, UT.Builder, X, 75); // sees the target for the gun
    far.hp = 1e6;
    w.issue({ t: 'stop', player: 0, units: [u.id] });
    const hold = () => { far.x = X; far.y = 60; far.target = -1; };
    run(w, 3, hold);
    expect(u.lastShotTick).toBeLessThan(0);
    deploy(w, u);
    run(w, SIEGE.deployTime + 4, hold);
    expect(u.lastShotTick).toBeGreaterThan(0);

    const w2 = siegeWorld();
    const u2 = tank(w2);
    const close = w2.spawnUnit(1, UT.Brute, 106, 60)!;
    deploy(w2, u2);
    run(w2, SIEGE.deployTime + 4, () => { close.x = 106; close.target = -1; close.cooldown = 99; close.y = 60; close.hp = u2.hp = 100; });
    expect(u2.lastShotTick).toBeLessThan(0);
  });

  it('turns the gun to the target before it fires, and the shell lands after an arc', () => {
    const w = siegeWorld();
    const u = tank(w);
    deploy(w, u);
    run(w, SIEGE.deployTime + 0.2);
    const facing = u.facing;
    const d = w.addStructure(1, ST.Depot, 100, 40, true);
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
    expect(maxTurn).toBeLessThanOrEqual(SIEGE.deployed.turretRate * DT + 1e-9);
  });

  it('folds the gun forward in one smooth sweep when it packs up next to a target', () => {
    const w = siegeWorld();
    const u = tank(w);
    deploy(w, u);
    run(w, SIEGE.deployTime + 0.2);
    w.addStructure(1, ST.Depot, 114, 48, true);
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
    expect(last).toBeLessThan(start / 2);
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

  it('a deployed shell hurts friends too, but not the gun that fired it', () => {
    const w = siegeWorld();
    const u = tank(w);
    deploy(w, u);
    run(w, SIEGE.deployTime + 0.2);
    const enemy = w.spawnUnit(1, UT.Brute, 100, 38)!;
    const friend = w.spawnUnit(0, UT.Brute, 101.5, 38)!;
    w.issue({ t: 'stop', player: 0, units: [friend.id], hold: true });
    w.issue({ t: 'stop', player: 1, units: [enemy.id], hold: true });
    enemy.cooldown = friend.cooldown = 1e9;
    run(w, 5);
    expect(enemy.hp).toBeLessThan(300);
    expect(friend.hp).toBeLessThan(300);
    expect(u.hp).toBe(25000);
  });
});
