import { describe, expect, it } from 'vitest';
import { SIM_HZ, ST, STRUCT_STATS, UPGRADES, UPGRADE_EFFECTS, U, UT } from '../src/config';
import { World } from '../src/sim/world';
import { doing, jobOf, workOf } from '../src/ui/doing';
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
  const build = (x: number, queue = false) => { w.issue({ t: 'build', player: 0, builder: b.id, struct: ST.Sensor, x, y: 95.25, queue }); w.step(); };
  return { w, b, run, build };
}

describe('what a Builder is doing', () => {
  it('shows the building it goes to, then how much of it stands, then nothing', () => {
    const { w, b, run, build } = site();
    expect([doing(b, w), jobOf(b, w)]).toEqual(['Waiting for a job', null]);
    build(60.25);
    expect(doing(b, w)).toBe('On the way to build: Sensor Tower');
    expect(jobOf(b, w)).toMatchObject({ picture: 'sensor', ring: -1, share: 0, note: '' });
    run(30, () => w.structures.some((s) => s.type === ST.Sensor));
    const { key } = jobOf(b, w)!;
    expect(doing(b, w)).toBe('Building: Sensor Tower');
    let last = 0;
    for (let i = 0; i < 4; i++) {
      run(STRUCT_STATS[ST.Sensor].buildTime / 6);
      const job = jobOf(b, w)!;
      expect(job.key).toBe(key); // the panel is not built again, only its numbers change
      expect(job.share).toBeGreaterThan(last);
      expect(job.note).toMatch(/^\d+s left$/);
      last = job.share;
    }
    run(30, () => !jobOf(b, w));
    expect(doing(b, w)).toBe('Waiting for a job');
  });

  it('counts the orders that wait', () => {
    const { w, b, build } = site();
    build(60.25);
    build(70.25, true);
    expect(doing(b, w)).toBe('On the way to build: Sensor Tower. Then 1 more order');
    build(80.25, true);
    expect(doing(b, w)).toBe('On the way to build: Sensor Tower. Then 2 more orders');
  });

  it('shows the health of what it repairs', () => {
    const { w, b } = site();
    const s = w.addStructure(0, ST.Sensor, 50, 95, true);
    s.hp = s.maxHp / 4;
    w.issueRepair(0, b.id, s.id);
    expect(doing(b, w)).toBe('Repairing: Sensor Tower');
    expect(jobOf(b, w)).toMatchObject({ picture: 'sensor', note: 'health' });
    expect(jobOf(b, w)!.share).toBeCloseTo(0.25, 1);
    const gun = w.spawnUnit(0, UT.Howitzer, 44, 95)!;
    gun.hp /= 2;
    w.issueRepairUnit(0, b.id, gun.id);
    expect(doing(b, w)).toBe('Repairing: Howitzer');
    expect(jobOf(b, w)).toMatchObject({ picture: 'howitzer', ring: -1 });
    expect(jobOf(b, w)!.share).toBeCloseTo(0.5, 1);
  });
});

describe('what a building is doing', () => {
  it('says what a bunker makes, and warns when there is no room for more', () => {
    const { w } = site();
    const [bunker] = w.structures.filter((s) => s.owner === 0 && s.type === ST.Bunker);
    expect(workOf(bunker, w)).toMatchObject({ line: expect.stringMatching(/^Makes a \w+ every 2 seconds/), warn: false });
    w.players[0].supplyUsed = w.players[0].supplyCap;
    expect(workOf(bunker, w)).toMatchObject({ share: null, warn: true });
  });

  it('says what the others are good for once they stand', () => {
    const { w } = site();
    const line = (type: typeof ST.Depot | typeof ST.Sensor | typeof ST.Shield) => workOf(w.addStructure(0, type, 60, 95, true), w).line;
    expect(line(ST.Depot)).toBe('Room for 5 more soldiers. Expand it for another 5');
    expect(line(ST.Sensor)).toBe('Shows enemies through the fog, 2 tiles around');
    expect(line(ST.Shield)).toBe('Soldiers near it take 6 less damage from every shot');
  });
});

describe('what upgrades add up to', () => {
  const lines = [...SUMS.infantry, ...SUMS.buildings];

  it('covers every upgrade that has levels', () => {
    expect(lines.map((l) => l.id).sort()).toEqual(UPGRADES.filter((d) => d.maxLevel > 1).map((d) => d.id).sort());
  });

  it('adds up the levels like the simulation does', () => {
    const of = (id: string, level: number) => sumOf(lines.find((l) => l.id === id)!, level);
    expect(of('armor', 0)).toBe('0');
    expect(of('armor', 9)).toBe(`+${9 * UPGRADE_EFFECTS.armor}`);
    expect(of('range', 4)).toBe(`+${((4 * UPGRADE_EFFECTS.range) / U).toFixed(1)}`);
  });

  it('knows the last level', () => {
    for (const { id } of lines) {
      const { maxLevel } = UPGRADES.find((d) => d.id === id)!;
      expect([hasNext(id, 0), hasNext(id, maxLevel - 1), hasNext(id, maxLevel)]).toEqual([true, true, false]);
    }
  });
});
