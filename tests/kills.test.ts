import { describe, expect, it } from 'vitest';
import { SIM_HZ, ST, UT, type UnitType } from '../src/config';
import type { Unit } from '../src/sim/entities';
import { World } from '../src/sim/world';
import { rankOf } from '../src/ui/ranks';

/** Nobody but the soldiers of the test. */
function quiet(): World {
  const w = new World({ seed: 1, humanPlayer: true, mode: 'ffa' });
  for (const s of w.structures) s.makesUnits = false;
  for (const u of w.units) if (u.alive) w.killUnit(u, -1);
  w.builderRespawns.length = 0;
  return w;
}

const put = (w: World, owner: number, type: UnitType, x: number, y: number, hp?: number): Unit => {
  const u = w.spawnUnit(owner, type, x, y)!;
  if (hp) u.hp = hp;
  return u;
};
const run = (w: World, seconds: number) => {
  for (let i = 0; i < seconds * SIM_HZ; i++) w.step();
};

describe('kills of a soldier', () => {
  it('count for the one who fired', () => {
    for (const type of [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper, UT.Howitzer]) {
      const w = quiet();
      const u = put(w, 0, type, 100, 60);
      const friend = put(w, 0, UT.Builder, 98, 64);
      for (let i = 0; i < 3; i++) put(w, 1, UT.Builder, 108, 58 + i * 2, 1);
      w.issue({ t: 'move', player: 0, units: [u.id], x: 110, y: 60, attack: true });
      run(w, 25);
      expect([type, u.kills, friend.kills]).toEqual([type, w.players[0].stats.kills, 0]);
      expect(u.kills).toBeGreaterThan(0);
    }
  });

  it('include buildings, and start again with the next soldier in the same place of the list', () => {
    const w = quiet();
    const u = put(w, 0, UT.Trooper, 100, 60);
    const s = w.addStructure(1, ST.Depot, 108, 60, true);
    s.hp = 1;
    w.issue({ t: 'attack', player: 0, units: [u.id], target: s.id, isStruct: true });
    run(w, 5);
    expect(s.alive).toBe(false);
    expect(u.kills).toBe(1);
    w.killUnit(u, -1);
    for (let i = 0; i < w.units.length; i++) {
      const v = w.spawnUnit(0, UT.Trooper, 100, 60);
      if (v !== u) continue;
      expect(v.kills).toBe(0);
      return;
    }
    throw new Error('its place was not used again');
  });

  it('count for the bunker it stands in too', () => {
    const w = quiet();
    const b = w.structures.find((s) => s.owner === 0)!;
    const u = put(w, 0, UT.Trooper, b.x + 8, b.y);
    w.issue({ t: 'garrison', player: 0, units: [u.id], bunker: b.id });
    run(w, 5);
    expect(u.inside).toBe(b.id);
    put(w, 1, UT.Builder, b.x + 10, b.y, 1);
    run(w, 3);
    expect([u.kills, b.kills]).toEqual([1, 1]);
  });

  it('count for a sentry turret', () => {
    const w = quiet();
    const t = w.addStructure(0, ST.Turret, 100, 60, true);
    t.expiresTick = w.tick + 60 * SIM_HZ;
    put(w, 1, UT.Builder, 106, 60, 1);
    run(w, 3);
    expect(t.kills).toBe(1);
  });

  it('of a nuke count for the Builder who called it', () => {
    const w = quiet();
    const b = put(w, 0, UT.Builder, 95, 60);
    w.players[0].nukes = 1;
    w.fog.explored[0].fill(1);
    for (let i = 0; i < 4; i++) put(w, 1, UT.Trooper, 118 + i, 60);
    expect(w.perform({ t: 'nuke', player: 0, x: 120, y: 60 })).toBe(true);
    run(w, 3);
    expect(b.kills).toBe(w.players[0].stats.kills);
    expect(b.kills).toBeGreaterThan(0);
  });

  it('do not count friends', () => {
    const w = quiet();
    const b = put(w, 0, UT.Builder, 100, 60);
    put(w, 0, UT.Trooper, 101, 60);
    w.detonate(0, 101, 60, b.id);
    expect(b.kills).toBe(0);
  });
});

it('ranks go up every five kills and end at twenty', () => {
  expect([0, 4, 5, 10, 15, 19, 20, 500].map(rankOf)).toEqual(['Recruit', 'Recruit', 'Corporal', 'Sergeant', 'Captain', 'Captain', 'Commander', 'Commander']);
});
