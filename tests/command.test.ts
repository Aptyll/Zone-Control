import { describe, expect, it } from 'vitest';
import { ST, UT } from '../src/config';
import { MatchSim } from '../src/net/sim';
import { AIController } from '../src/sim/ai';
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

  it('gives the seat back while the one who commanded it leaves in the same moment', () => {
    const w = make();
    w.handOver(1, 0);
    w.players[0].minerals = 900;
    w.handOver(0, 1); // player 0 leaves just as player 1 comes back
    expect(w.players.slice(0, 2).map((p) => p.commander)).toEqual([1, 1]);
    expect(w.players[1].minerals).toBe(900);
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

describe('taking over the army of a computer partner', () => {
  /** Player 0 has a computer partner, lots of soldiers of theirs, and no bunkers any more. */
  const fallen = () => {
    const w = new World({ seed: 3, humanPlayer: true, mode: 'teams' });
    for (let i = 0; i < 20; i++) w.spawnUnit(1, UT.Trooper, 60 + (i % 5) * 2, 130 + Math.floor(i / 5) * 2);
    w.players[1].minerals = 700;
    w.destroyStruct(bunkerOf(w, 0), 2);
    w.step();
    return w;
  };
  const army = (w: World) => w.units.filter((u) => u.alive && u.owner === 1 && u.type === UT.Trooper);

  it('is only for a player without bunkers, and never takes the army of a person', () => {
    const w = new World({ seed: 3, humanPlayer: true, mode: 'teams' });
    w.issue({ t: 'takeOver', player: 0 });
    w.step();
    expect([w.successor(0), w.players[1].commander]).toEqual([-1, 1]);
    const other = fallen();
    other.players[1].isAI = false;
    other.issue({ t: 'takeOver', player: 0 });
    other.step();
    expect([other.successor(0), other.players[1].commander]).toEqual([-1, 1]);
  });

  it('gives the player soldiers, bunkers and minerals, and the computer stops giving orders', () => {
    const w = fallen();
    const ai = new AIController(1, 'normal');
    const minerals = w.players[1].minerals;
    expect(w.successor(0)).toBe(1);
    w.issue({ t: 'takeOver', player: 0 });
    w.step();
    expect([w.players[1].commander, w.successor(0)]).toEqual([0, -1]);
    expect(w.players[1].minerals).toBe(minerals);
    const sent = army(w);
    w.issue({ t: 'move', player: 1, units: sent.map((u) => u.id), x: 40, y: 100, attack: false });
    for (let i = 0; i < 30 * 20; i++) {
      ai.update(w);
      w.step();
    }
    expect(sent.filter((u) => u.alive && Math.hypot(u.x - 40, u.y - 100) < 12)).toHaveLength(sent.length);
    expect(w.players[1].minerals).toBeGreaterThanOrEqual(minerals); // it buys nothing either
  });

  it('gives everything back when a computer plays on', () => {
    const w = fallen();
    w.issue({ t: 'takeOver', player: 0 });
    w.step();
    const { minerals } = w.players[1];
    w.takeBack(1);
    expect([w.players[1].commander, w.players[1].minerals, w.successor(0)]).toEqual([1, minerals, 1]);
  });

  it('counts online only from the moment it happened, and a computer takes over again when the person leaves', () => {
    const seats = setup.seats.map((s, i) => (i === 1 ? { ai: 'easy' as const } : s));
    const m = new MatchSim({ ...setup, seats });
    const w = m.world;
    const rally = (x: number) => {
      m.step([{ t: 'rally', player: 1, x, y: 20 }]);
      m.step();
      return bunkerOf(w, 1).rally[0]?.x === x;
    };
    expect(rally(11)).toBe(false); // the computer's own business
    w.destroyStruct(bunkerOf(w, 0), 2);
    m.step();
    expect(rally(12)).toBe(false);
    m.step([{ t: 'takeOver', player: 0 }]);
    expect(rally(13)).toBe(true);
    m.step([{ t: 'control', player: 0, ai: true }]);
    expect([m.isAI(1), w.players[1].commander]).toEqual([true, 1]);
    expect(rally(14)).toBe(false);
  });
});
