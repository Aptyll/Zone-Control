import { describe, expect, it } from 'vitest';
import { BUILD, EXPERT, MAP, NUKE, RAIDER_CHARGE, SHIELD, SIM_HZ, ST, STRUCT_ORDERS, STRUCT_STATS, TILE, TURRET, UPGRADE_EFFECTS, UT } from '../src/config';
import { nearCorner } from '../src/sim/map';
import { World } from '../src/sim/world';

// Rules the second check against the original found wrong (docs/design/original-reference.md).
const make = (mode: 'ffa' | 'teams' = 'ffa') => new World({ seed: 5, humanPlayer: false, mode });
const run = (w: World, seconds: number) => {
  for (let i = 0; i < seconds * SIM_HZ; i++) w.step();
};
const home = (w: World, p: number) => w.structures.find((s) => s.alive && s.owner === p && s.type === ST.Bunker)!;
const builder = (w: World, p: number) => w.units.find((u) => u.alive && u.owner === p && u.type === UT.Builder)!;

describe('blowing up a building', () => {
  it('works only at full health and with nobody inside', () => {
    const w = make();
    const b = home(w, 0);
    b.hp -= 1;
    expect(w.issueSelfDestruct(0, b.id)).toBe(false);
    b.hp = b.maxHp;
    const u = w.spawnUnit(0, UT.Trooper, b.x, b.y - b.half - 2)!;
    u.inside = b.id;
    expect(w.issueSelfDestruct(0, b.id)).toBe(false);
    u.inside = -1;
    expect(w.issueSelfDestruct(0, b.id)).toBe(true);
    expect(b.alive).toBe(false);
  });
});

describe('repairs', () => {
  const secondsFor = (w: World, hp: () => number, max: number) => {
    const from = hp();
    run(w, 5); // walk there
    const at = hp();
    expect(at).toBeGreaterThan(from);
    run(w, 1);
    return max / (hp() - at);
  };

  it('take as long as in the original', () => {
    const times: Array<[number, boolean, number]> = [[ST.Bunker, false, 100], [ST.Bunker, true, 110], [ST.Depot, false, 40], [ST.Sensor, false, 20], [ST.Shield, false, 20]];
    for (const [type, elite, seconds] of times) {
      const w = make();
      w.players[0].minerals = 5000;
      const s = w.addStructure(0, type as 0, 62.5, 187.5, true);
      s.elite = elite;
      s.maxHp = w.structMaxHp(s);
      s.hp = s.maxHp * 0.1;
      const b = builder(w, 0);
      b.x = b.px = s.x;
      b.y = b.py = s.y - s.half - 2;
      expect(w.issueRepair(0, b.id, s.id)).toBe(true);
      expect(secondsFor(w, () => s.hp, s.maxHp)).toBeCloseTo(seconds, 0);
    }
  });

  it('also fix a Howitzer, a partner\'s too, for a quarter of its price', () => {
    const w = make('teams');
    w.players[0].minerals = 5000;
    const b = builder(w, 0);
    const gun = w.spawnUnit(1, UT.Howitzer, b.x + 8, b.y)!;
    const enemy = w.spawnUnit(2, UT.Howitzer, 100, 60)!;
    const max = w.maxHp(1, UT.Howitzer, false);
    gun.hp = max * 0.1;
    enemy.hp = 100;
    expect(w.issueRepairUnit(0, b.id, enemy.id)).toBe(false);
    expect(w.issueRepairUnit(0, b.id, gun.id)).toBe(true);
    const before = w.players[0].minerals + 5 * 0;
    expect(secondsFor(w, () => gun.hp, max)).toBeCloseTo(70, 0);
    expect(before - w.players[0].minerals).toBeLessThan(STRUCT_STATS[ST.GunSite].cost * BUILD.repairCostShare);
  });
});

describe('upgrades', () => {
  it('Infantry weapons also raise Raider charges', () => {
    const hit = (level: number) => {
      const w = make();
      w.players[0].upgrades.weapons = level;
      const s = home(w, 1);
      const full = s.hp;
      const u = w.spawnUnit(0, UT.Raider, s.x, s.y + (s.y < MAP.size / 2 ? 1 : -1) * (s.half + 4))!;
      w.issue({ t: 'attack', player: 0, units: [u.id], target: s.id, isStruct: true });
      for (let i = 0; i < 60 && s.hp === full; i++) w.step();
      return full - s.hp;
    };
    expect(hit(0)).toBe(RAIDER_CHARGE.damage);
    expect(hit(7)).toBe(RAIDER_CHARGE.damage + 7 * UPGRADE_EFFECTS.weapons);
  });

  it('turrets take armor from the infantry upgrade, not the building one', () => {
    const w = make();
    const t = w.addStructure(0, ST.Turret, 100, 60, true);
    w.players[0].upgrades.armor = 4;
    w.players[0].upgrades.structArmor = 9;
    expect(w.structArmor(t)).toBe(4 * UPGRADE_EFFECTS.armor);
  });

  it('research needs a living soldier of its kind; Howitzer research also counts one being built', () => {
    const w = make();
    w.addStructure(0, ST.Bunker, 62.5, 162.5, true).retired = true; // makes Raiders, if it made any
    expect(w.upgradeBlocked(0, 'nitro')).not.toBe('');
    w.spawnUnit(0, UT.Raider, 60, 150);
    expect(w.upgradeBlocked(0, 'nitro')).toBe('');
    expect(w.upgradeBlocked(0, 'splash')).not.toBe('');
    w.addStructure(0, ST.GunSite, 90, 187, false);
    expect(w.upgradeBlocked(0, 'splash')).toBe('');
  });
});

describe('shield tower', () => {
  it('covers soldiers and not buildings', () => {
    const w = make();
    const b = home(w, 0);
    w.addStructure(0, ST.Shield, b.x + 12, b.y, true);
    expect(w.auraArmor(0, b.x, b.y)).toBe(SHIELD.armor);
    const hp = b.hp;
    w.damageStruct(b, 100, 1);
    expect(hp - b.hp).toBe(100);
  });
});

describe('crystals', () => {
  it('never drop in the two by two tiles at a corner', () => {
    expect(nearCorner(TILE * 1.9, MAP.size - TILE * 1.9)).toBe(true);
    expect(nearCorner(TILE * 2.1, TILE)).toBe(false);
    for (let seed = 1; seed <= 4; seed++) {
      const w = new World({ seed, humanPlayer: false });
      for (let i = 0; i < 60; i++) (w as unknown as { dropCrystal(): void }).dropCrystal();
      expect(w.crystals.length).toBeGreaterThan(50);
      for (const c of w.crystals) expect(nearCorner(c.x, c.y)).toBe(false);
    }
  });
});

describe('the expert switch', () => {
  const kept = [TILE * 1.5, TILE * 6.5] as const;

  it('opens the tile kept for a Howitzer and the builds that need two bunkers, for good', () => {
    const w = make();
    w.players[0].minerals = 9000;
    run(w, 1);
    expect(w.placementError(0, ST.Bunker, ...kept)).toMatch(/Howitzer/);
    expect(w.placementError(0, ST.Depot, ...kept)).toMatch(/Howitzer/);
    expect(w.placementError(0, ST.GunSite, ...kept)).toBe('');
    expect(w.placementError(0, ST.Turret, ...kept)).toBe('');
    expect(w.requirementError(0, ST.Depot)).not.toBe('');
    expect(w.structOrderError(home(w, 0), 'elite')).not.toBe('');
    expect(w.perform({ t: 'expert', player: 0 })).toBe(true);
    expect(w.perform({ t: 'expert', player: 0 })).toBe(false);
    expect(w.players[0].minerals).toBeGreaterThanOrEqual(9000); // free
    expect(w.placementError(0, ST.Bunker, ...kept)).toBe('');
    expect(w.requirementError(0, ST.Depot)).toBe('');
    expect(w.structOrderError(home(w, 0), 'elite')).toBe('');
    expect(w.players[1].expert).toBe(false);
  });

  it('turns on by itself for a team with too few bunkers, from 15:00', () => {
    const w = make('teams');
    w.addStructure(2, ST.Bunker, 100, 62.5, true);
    w.addStructure(3, ST.Bunker, 137.5, 62.5, true);
    w.recountPlayers();
    w.tick = EXPERT.helpFrom * SIM_HZ - 2;
    w.step();
    expect(w.players.some((p) => p.expert)).toBe(false);
    run(w, 1);
    expect(w.players.map((p) => p.expert)).toEqual([true, true, false, false, true, true, true, true]);
  });
});

it('a turret keeps its range whatever the infantry range upgrade says', () => {
  const w = make();
  w.players[0].upgrades.range = 20;
  const t = w.addStructure(0, ST.Turret, 100, 60, true);
  t.x = 100;
  w.spawnUnit(1, UT.Trooper, 100 + TURRET.range + t.half + 3, 60);
  for (let i = 0; i < 3; i++) w.step();
  expect(t.target).toBe(-1);
  expect(NUKE.max).toBe(1);
  expect(STRUCT_ORDERS.elite.needBunkers).toBe(2);
});
