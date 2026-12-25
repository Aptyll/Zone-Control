import { describe, expect, it } from 'vitest';
import { MAP, NUKE, SHIELD, SIM_HZ, ST, TILE, TRADE, UT } from '../src/config';
import { AIController } from '../src/sim/ai';
import { bayAt, startPositions } from '../src/sim/map';
import { World } from '../src/sim/world';

const make = () => new World({ seed: 3, humanPlayer: false, mode: 'teams' });
const C = MAP.size / 2;
const run = (w: World, ticks: number) => {
  for (let i = 0; i < ticks; i++) w.step();
};
const bunkerOf = (w: World, p: number) => w.structures.find((s) => s.alive && s.owner === p && s.type === ST.Bunker)!;

describe('2v2v2v2', () => {
  it('starts partners on either side of the same corner, with four mirrored corners', () => {
    const s = startPositions('teams');
    expect(s).toHaveLength(8);
    expect(new Set(s.map((q) => q.join())).size).toBe(8);
    for (const [x, y] of s) expect(bayAt(x, y)).toBe(-1);
    for (let t = 0; t < 4; t++) {
      const [a, b] = [s[t * 2], s[t * 2 + 1]];
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeCloseTo(TILE * Math.SQRT2, 5);
      expect(Math.hypot(a[0] - C, a[1] - C)).toBeCloseTo(Math.hypot(s[0][0] - C, s[0][1] - C), 5);
      expect(Math.hypot(b[0] - C, b[1] - C)).toBeCloseTo(Math.hypot(s[0][0] - C, s[0][1] - C), 5);
    }
    // the first player of every team starts where free for all starts it
    expect([0, 2, 4, 6].map((i) => s[i])).toEqual(startPositions('ffa'));
  });

  it('partners see the same things and enemies do not', () => {
    const w = make();
    w.spawnUnit(1, UT.Trooper, C, 40);
    run(w, 10);
    expect(w.fog.isVisible(0, C, 40)).toBe(true);
    expect(w.fog.isVisible(4, C, 40)).toBe(false);
    expect(w.structVisibilityFor(0, bunkerOf(w, 1))).toBe(1);
    expect(w.structVisibilityFor(0, bunkerOf(w, 2))).toBe(0);
  });

  it('partners never fight, enemies do', () => {
    const w = make();
    const a = w.spawnUnit(0, UT.Trooper, 60, 100)!;
    const b = w.spawnUnit(1, UT.Trooper, 62, 100)!;
    w.issue({ t: 'attack', player: 0, units: [a.id], target: b.id, isStruct: false });
    run(w, 90);
    expect(b.hp).toBe(w.maxHp(1, UT.Trooper));
    expect(w.findEnemyUnit(0, b.x, b.y, 3)).toBe(-1);
    const e = w.spawnUnit(2, UT.Trooper, 63, 101)!;
    let low = e.hp;
    for (let i = 0; i < 60 && e.alive; i++) {
      w.step();
      low = Math.min(low, e.hp);
    }
    expect(low).toBeLessThan(w.maxHp(2, UT.Trooper));
  });

  it('a nuke still hurts a partner, but pays nothing for it', () => {
    const w = make();
    const t = w.spawnUnit(1, UT.Trooper, 100, 100)!;
    const before = w.players[0].minerals;
    w.detonate(0, 100, 100);
    expect(t.alive).toBe(false);
    expect(NUKE.damage).toBeGreaterThan(0);
    expect(w.players[0].minerals).toBe(before);
    expect(w.players[0].stats.kills).toBe(0);
  });

  it('shield towers cover partners', () => {
    const w = make();
    w.addStructure(0, ST.Shield, 80, 80, true);
    expect(w.auraArmor(1, 82, 80)).toBe(SHIELD.armor);
    expect(w.auraArmor(2, 82, 80)).toBe(0);
  });

  it('builders repair a partner\'s finished buildings only', () => {
    const w = make();
    const builder = w.units.find((u) => u.alive && u.owner === 0 && u.type === UT.Builder)!;
    const theirs = bunkerOf(w, 1);
    expect(w.issueRepair(0, builder.id, theirs.id)).toBe(true);
    expect(w.issueRepair(0, builder.id, w.addStructure(1, ST.Depot, 60, 190, false).id)).toBe(false);
    expect(w.issueRepair(0, builder.id, bunkerOf(w, 2).id)).toBe(false);
  });

  it('minerals can be given to a partner only, and only if there are enough', () => {
    const w = make();
    const [me, ally, enemy] = w.players;
    me.minerals = TRADE.step + 10;
    const start = ally.minerals;
    const foe = enemy.minerals;
    w.issue({ t: 'give', player: 0, to: 1, amount: TRADE.step });
    w.step();
    expect(ally.minerals).toBe(start); // not open yet
    w.tick = TRADE.opensAt * SIM_HZ;
    w.issue({ t: 'give', player: 0, to: 2, amount: TRADE.step });
    w.issue({ t: 'give', player: 0, to: 1, amount: -TRADE.step });
    w.issue({ t: 'give', player: 0, to: 1, amount: TRADE.step });
    w.issue({ t: 'give', player: 0, to: 1, amount: TRADE.step });
    run(w, 1);
    expect(me.minerals).toBe(10);
    expect(ally.minerals).toBe(start + TRADE.step);
    expect(enemy.minerals).toBe(foe);
  });

  it('minerals arrive at once, because they are sent from the menu, where the match stands still', () => {
    const w = make();
    const [me, ally] = w.players;
    const start = ally.minerals;
    w.tick = TRADE.opensAt * SIM_HZ;
    me.minerals = TRADE.step + 10;
    const send = () => w.perform({ t: 'give', player: 0, to: 1, amount: TRADE.step });
    expect([send(), send()]).toEqual([true, false]);
    expect([me.minerals, ally.minerals]).toEqual([10, start + TRADE.step]);
  });

  it('a player who is out leaves everything to the partner; the match ends when one team is left', () => {
    const w = make();
    w.players[1].minerals = 700;
    w.players[0].minerals = 0;
    w.destroyStruct(bunkerOf(w, 1), 2);
    run(w, 1);
    expect(w.players[1].alive).toBe(false);
    expect(w.players[0].minerals).toBe(700);
    expect(w.fog.isVisible(1, bunkerOf(w, 0).x, bunkerOf(w, 0).y)).toBe(true);
    for (const p of [2, 3, 4, 5]) w.destroyStruct(bunkerOf(w, p), 0);
    run(w, 1);
    expect(w.winner).toBe(-1);
    for (const p of [6, 7]) w.destroyStruct(bunkerOf(w, p), 0);
    run(w, 1);
    expect(w.winner).toBe(0);
  });

  it('two living partners win together', () => {
    const w = make();
    for (const p of [2, 3, 4, 5, 6, 7]) w.destroyStruct(bunkerOf(w, p), 1);
    run(w, 1);
    expect(w.winner).toBeGreaterThanOrEqual(0);
    expect(w.allied(w.winner, 0) && w.allied(w.winner, 1)).toBe(true);
  });

  it('when the last bunkers fall in the same moment, the one that falls last wins', () => {
    for (const order of [[0, 1, 6, 7], [6, 1, 7, 0], [7, 6, 0, 1]]) {
      const w = make();
      for (const p of [2, 3, 4, 5]) w.destroyStruct(bunkerOf(w, p), 0);
      run(w, 1);
      expect(w.winner).toBe(-1);
      for (const p of order) w.destroyStruct(bunkerOf(w, p), -1);
      const overs = () => w.events.filter((e) => e.t === 'gameOver').length;
      run(w, 1);
      expect(w.allied(w.winner, order[3])).toBe(true);
      run(w, 20);
      expect(overs()).toBeLessThanOrEqual(1);
      expect(w.allied(w.winner, order[3])).toBe(true);
    }
  });

  it('computer partners never target each other', () => {
    const w = make();
    const ais = w.players.map((p) => new AIController(p.id, 'normal'));
    let hits = 0;
    for (let i = 0; i < 30 * 60 * 4; i++) {
      for (const ai of ais) ai.update(w);
      w.step();
      for (const u of w.units) {
        if (!u.alive || u.target < 0 || u.type === UT.Builder) continue;
        const owner = u.targetIsStruct ? w.structures[u.target].owner : w.units[u.target].owner;
        if (owner !== u.owner && w.allied(owner, u.owner) && (u.targetIsStruct || w.units[u.target].alive)) hits++;
      }
      w.events.length = 0;
    }
    expect(hits).toBe(0);
    expect(w.players.reduce((n, p) => n + p.stats.kills, 0)).toBeGreaterThan(50);
  }, 60000);
});
