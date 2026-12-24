import { describe, expect, it } from 'vitest';
import { ST, UT } from '../src/config';
import { MatchSim } from '../src/net/sim';
import { byOwner, World } from '../src/sim/world';

const setup = { mode: 'teams' as const, difficulty: 'easy' as const, seed: 5, seats: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }, { name: 'E' }, { name: 'F' }, { name: 'G' }, { name: 'H' }] };
const make = () => new World({ seed: 3, humanPlayer: false, mode: 'teams' });
const builderOf = (w: World, p: number) => w.units.find((u) => u.alive && u.owner === p && u.type === UT.Builder)!;
const bunkerOf = (w: World, p: number) => w.structures.find((s) => s.alive && s.owner === p && s.type === ST.Bunker)!;

describe('commanding a partner who left', () => {
  it('puts both on one purse and splits it when the partner returns', () => {
    const w = make();
    const [a, b] = w.players;
    a.minerals = 300;
    b.minerals = 700;
    b.autoBuy.add('weapons');
    w.handOver(1, 0);
    expect([a.minerals, b.minerals, b.commander, b.autoBuy.size]).toEqual([1000, 1000, 0, 0]);
    w.addMinerals(1, 50);
    expect(a.minerals).toBe(1050);
    w.takeBack(1);
    expect([a.minerals, b.minerals, b.commander]).toEqual([525, 525, 1]);
    b.minerals += 10;
    expect(a.minerals).toBe(525);
  });

  it('never hands an army to an enemy', () => {
    const w = make();
    w.handOver(1, 2);
    expect(w.players[1].commander).toBe(1);
  });

  it('keeps the purse when one of the two is out', () => {
    for (const out of [0, 1]) {
      const w = make();
      w.handOver(1, 0);
      w.players[0].minerals = 900;
      w.structures.filter((s) => s.owner === out).forEach((s) => w.perform({ t: 'selfDestruct', player: out, struct: s.id }));
      w.step();
      expect(w.players[out].alive).toBe(false);
      expect(w.players[1 - out].minerals).toBeGreaterThanOrEqual(900);
      expect(w.players[1 - out].minerals).toBeLessThan(1000);
    }
  });

  it('splits an order for both armies by owner', () => {
    const w = make();
    const units = [builderOf(w, 0).id, builderOf(w, 1).id];
    const orders = byOwner(w, { t: 'move', player: 0, units, x: 100, y: 100, attack: false });
    expect(orders.map((o) => [o.player, 'units' in o && o.units])).toEqual([[0, [units[0]]], [1, [units[1]]]]);
    expect(byOwner(w, { t: 'structOrder', player: 0, struct: bunkerOf(w, 1).id, order: 'retire' })[0].player).toBe(1);
  });

  it('works online: hand over, order, hand back, and a computer when the commander leaves too', () => {
    const m = new MatchSim(setup);
    const u = builderOf(m.world, 1);
    m.step([{ t: 'control', player: 1, ai: true, by: 0 }]);
    expect([m.isAI(1), m.world.players[1].commander]).toEqual([false, 0]);
    const x = u.x;
    for (let i = 0; i < 40; i++) m.step(i ? [] : [{ t: 'move', player: 1, units: [u.id], x: 100, y: 100, attack: false }]);
    expect(Math.abs(u.x - x)).toBeGreaterThan(1);
    m.step([{ t: 'control', player: 0, ai: true }]);
    expect([m.isAI(0), m.isAI(1), m.world.players[1].commander]).toEqual([true, true, 1]);
    m.step([{ t: 'control', player: 1, ai: false }]);
    expect([m.isAI(0), m.isAI(1)]).toEqual([true, false]);
  });
});
