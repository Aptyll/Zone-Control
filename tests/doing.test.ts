import { describe, expect, it } from 'vitest';
import { SIM_HZ, ST, STRUCT_STATS, UPGRADES, UPGRADE_EFFECTS, U, UT, type StructType } from '../src/config';
import { World, type Command } from '../src/sim/world';
import { called, doing, inOrder, jobOf, orderKey, purpose, workOf } from '../src/ui/doing';
import { SUMS, hasNext, sumOf } from '../src/ui/sums';

/** What the unit display says about the work of a unit or a building, and about upgrades. */

/** A world where nothing is produced, with a Builder that has plenty of money. */
function site() {
  const w = new World({ humanPlayer: false });
  for (const s of w.structures) s.makesUnits = false;
  for (const u of w.units) if (u.alive) w.killUnit(u, -1);
  w.builderRespawns.length = 0;
  w.players[0].minerals = 10_000;
  w.fog.explored[0].fill(1);
  const b = w.spawnUnit(0, UT.Builder, 40, 95)!;
  const run = (seconds: number, until = () => false) => { for (let i = 0; i < seconds * SIM_HZ && !until(); i++) w.step(); };
  const build = (x: number, queue = false, struct: StructType = ST.Sensor) => { w.issue({ t: 'build', player: 0, builder: b.id, struct, x, y: 95.25, queue }); w.step(); };
  return { w, b, run, build };
}

describe('what a Builder is doing', () => {
  it('shows the building it goes to, then how much of it stands, then nothing', () => {
    const { w, b, run, build } = site();
    expect([doing(b, w), jobOf(b, w)]).toEqual([{ line: 'Idle', more: 0 }, null]);
    build(60.25);
    expect(doing(b, w).line).toBe('On the way');
    expect(jobOf(b, w)).toMatchObject({ name: 'Sensor Tower', picture: 'sensor', ring: -1, share: 0, now: `${STRUCT_STATS[ST.Sensor].buildTime}s` });
    run(30, () => w.structures.some((s) => s.type === ST.Sensor));
    const { key } = jobOf(b, w)!;
    expect(doing(b, w).line).toBe('Building');
    let last = 0;
    let left = STRUCT_STATS[ST.Sensor].buildTime + 1;
    for (let i = 0; i < 4; i++) {
      run(STRUCT_STATS[ST.Sensor].buildTime / 6);
      const job = jobOf(b, w)!;
      expect(job.key).toBe(key); // the panel is not built again, only its numbers change
      expect(job.share).toBeGreaterThan(last);
      expect(parseInt(job.now)).toBeLessThan(left);
      last = job.share;
      left = parseInt(job.now);
    }
    run(30, () => !jobOf(b, w));
    expect(doing(b, w).line).toBe('Idle');
  });

  it('counts down while it walks to where it calls a nuke', () => {
    const { w, b, run } = site();
    w.players[0].nukes = 1;
    w.issue({ t: 'nuke', player: 0, x: 120, y: 95 });
    w.step();
    const first = jobOf(b, w)!;
    expect(first).toMatchObject({ key: 'nuke', name: 'Nuke', picture: 'nuke', ready: true });
    run(3);
    const then = jobOf(b, w)!;
    expect(parseInt(first.now) - parseInt(then.now)).toBe(3);
    expect(then.share).toBeGreaterThan(first.share);
    run(60, () => !w.players[0].nukes);
    expect(jobOf(b, w)).toBeNull();
  });

  it('says no time for a turret, which stands at once', () => {
    const { w, b, build } = site();
    build(60.25, false, ST.Turret);
    expect(jobOf(b, w)).toMatchObject({ name: 'Sentry Turret', share: 0, now: '' });
  });

  it('counts the orders that wait', () => {
    const { w, b, build } = site();
    build(60.25);
    build(70.25, true);
    expect(doing(b, w)).toEqual({ line: 'On the way', more: 1 });
    build(80.25, true);
    expect(doing(b, w)).toEqual({ line: 'On the way', more: 2 });
  });

  it('shows the health of what it repairs', () => {
    const { w, b } = site();
    const s = w.addStructure(0, ST.Sensor, 50, 95, true);
    s.hp = s.maxHp / 4;
    w.issueRepair(0, b.id, s.id);
    expect(doing(b, w).line).toBe('Repairing');
    expect(jobOf(b, w)).toMatchObject({ name: 'Sensor Tower', picture: 'sensor', now: expect.stringMatching(/^2[45]%$/) });
    expect(jobOf(b, w)!.repairs).toBe(s);
    expect(jobOf(b, w)!.share).toBeCloseTo(0.25, 1);
    const gun = w.spawnUnit(0, UT.Howitzer, 44, 95)!;
    gun.hp /= 2;
    w.issueRepairUnit(0, b.id, gun.id);
    expect(doing(b, w).line).toBe('Repairing');
    expect(jobOf(b, w)).toMatchObject({ name: 'Howitzer', picture: 'howitzer', ring: -1 });
    expect(jobOf(b, w)!.share).toBeCloseTo(0.5, 1);
  });
});

describe('what a building is doing', () => {
  it('says what a bunker makes, and warns when there is no room for more', () => {
    const { w } = site();
    const [bunker] = w.structures.filter((s) => s.owner === 0 && s.type === ST.Bunker);
    expect(workOf(bunker, w)).toMatchObject({ line: expect.stringMatching(/^Makes \w+s$/), why: expect.stringMatching(/^One \w+ every 2 seconds/), warn: false });
    w.players[0].supplyUsed = w.players[0].supplyCap;
    expect(workOf(bunker, w)).toMatchObject({ share: null, warn: true });
  });

  it('says what the others are good for, and that nothing is going on in them once they stand', () => {
    const { w } = site();
    const line = (type: typeof ST.Depot | typeof ST.Sensor | typeof ST.Shield) => {
      const s = w.addStructure(0, type, 60, 95, true);
      expect(workOf(s, w)).toEqual({ line: '', share: null, warn: false });
      return purpose(s).line;
    };
    expect(line(ST.Depot)).toBe('Makes room for 5 more soldiers');
    expect(line(ST.Sensor)).toBe('Sees enemies through the fog');
    expect(line(ST.Shield)).toBe('Protects soldiers near it');
  });

  it('counts down until a building is ready', () => {
    const { w } = site();
    const s = w.addStructure(0, ST.Sensor, 60, 95, false);
    expect(workOf(s, w)).toMatchObject({ line: expect.stringMatching(/^Ready in \d+s$/), share: null });
  });
});

it('several buildings are called after what they make, and stand from the center out', () => {
  const { w } = site();
  const at = (x: number, y: number) => w.addStructure(0, ST.Bunker, x, y, true);
  const [outer, inner, ring] = [at(20, 100), at(90, 90), at(40, 100)];
  const cache = w.addStructure(0, ST.Depot, 60, 95, true);
  expect([cache, outer, ring, inner].sort(inOrder).map(called)).toEqual(['Sniper bunker', 'Raider bunker', 'Trooper bunker', 'Supply Cache']);
});

it('knows which button started what somebody is doing, and none for whoever only stands there', () => {
  const { w, b, build } = site();
  const enemy = w.spawnUnit(2, UT.Brute, 100, 95)!;
  const u = w.spawnUnit(0, UT.Trooper, 50, 95)!;
  const [player, units, there] = [0, [u.id], { x: 90, y: 95 }];
  const after = (order: Command) => { w.issue(order); w.step(); return orderKey(u, w); };
  expect([orderKey(u, w), orderKey(b, w)]).toEqual(['', '']);
  expect(after({ t: 'move', player, units, ...there, attack: false })).toBe('M');
  expect(after({ t: 'move', player, units, ...there, attack: true })).toBe('A');
  expect(after({ t: 'attack', player, units, target: enemy.id, isStruct: false })).toBe('A');
  expect(after({ t: 'patrol', player, units, ...there })).toBe('P');
  expect(after({ t: 'stop', player, units, hold: true })).toBe('H');
  expect(after({ t: 'stop', player, units })).toBe('');
  build(60.25);
  expect(orderKey(b, w)).toBe(STRUCT_STATS[ST.Sensor].hotkey);
});

describe('what upgrades add up to', () => {
  const lines = [...SUMS.soldiers, ...SUMS.base];

  it('covers every upgrade that has levels', () => {
    expect(lines.map((l) => l.id).sort()).toEqual(UPGRADES.filter((d) => d.maxLevel > 1).map((d) => d.id).sort());
  });

  it('names them like their buttons, which have room for eleven letters', () => {
    expect(lines.map((l) => l.label)).toEqual(['armor', 'damage', 'range', 'healing', 'speed', 'armor', 'repair', 'gunners']);
    for (const { name } of UPGRADES) expect(name.length, name).toBeLessThanOrEqual(11);
  });

  it('adds up the levels like the simulation does', () => {
    const of = (id: string, level: number) => sumOf(lines.find((l) => l.id === id)!, level);
    expect(of('armor', 0)).toBe('0');
    expect(of('armor', 9)).toBe(`+${9 * UPGRADE_EFFECTS.armor}`);
    expect(of('range', 4)).toBe(`+${((4 * UPGRADE_EFFECTS.range) / U).toFixed(2)}`);
  });

  it('shows every level', () => {
    for (const l of lines) {
      const all = Array.from({ length: UPGRADES.find((d) => d.id === l.id)!.maxLevel + 1 }, (_, level) => sumOf(l, level));
      expect(new Set(all).size, l.id).toBe(all.length);
    }
  });

  it('knows the last level', () => {
    for (const { id } of lines) {
      const { maxLevel } = UPGRADES.find((d) => d.id === id)!;
      expect([hasNext(id, 0), hasNext(id, maxLevel - 1), hasNext(id, maxLevel)]).toEqual([true, true, false]);
    }
  });
});
