import { describe, expect, it } from 'vitest';
import { ST, UT, type UnitType } from '../src/config';
import type { Game } from '../src/game';
import type { Unit } from '../src/sim/entities';
import { World } from '../src/sim/world';
import { purpose } from '../src/ui/doing';
import { matchups, prize, sumUp, worth } from '../src/ui/strength';
import { arena, duel } from '../tools/duel';

const FOOT: UnitType[] = [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper];
const one = (owner: number, type: UnitType, elite = false) => ({ owner, type, elite });

describe('how strong a soldier is next to another', () => {
  it('is even for the same soldier, and turned around it is the other way', () => {
    const w = arena(1);
    for (const a of FOOT) {
      expect(worth(w, one(0, a), one(1, a))).toBeCloseTo(1, 9);
      for (const b of FOOT) expect(worth(w, one(0, a), one(1, b)) * worth(w, one(1, b), one(0, a))).toBeCloseTo(1, 9);
      expect(worth(w, one(0, a, true), one(1, a))).toBeGreaterThan(1.1);
    }
  });

  it('counts the upgrades of both sides', () => {
    const w = arena(1);
    w.players[1].minerals = 1e6;
    const before = worth(w, one(0, UT.Trooper), one(1, UT.Trooper));
    for (const id of ['weapons', 'weapons', 'armor']) expect(w.perform({ t: 'upgrade', player: 1, id })).toBe(true);
    expect(worth(w, one(0, UT.Trooper), one(1, UT.Trooper))).toBeLessThan(before);
    expect(worth(w, one(1, UT.Trooper), one(0, UT.Trooper))).toBeGreaterThan(1.03);
  });

  it('says that every ring makes better soldiers than the one around it, whatever both sides have upgraded', () => {
    const w = arena(1);
    const kinds = (t: UnitType) => { const { good, weak } = matchups(w, 0, t); return [good.map((m) => m.type), weak.map((m) => m.type)]; };
    for (const level of [0, 12]) {
      Object.assign(w.players[0].upgrades, { weapons: level, armor: level });
      (w as unknown as { recomputeDerived(p: number): void }).recomputeDerived(0);
      expect(FOOT.map(kinds)).toEqual(FOOT.map((_, i) => [FOOT.slice(0, i), FOOT.slice(i + 1)]));
    }
    // both sides of a pair name the same number
    expect(matchups(w, 0, UT.Brute).good).toEqual([{ type: UT.Trooper, n: matchups(w, 0, UT.Trooper).weak[1].n }, { type: UT.Raider, n: matchups(w, 0, UT.Raider).weak[0].n }]);
    expect(FOOT.map((t) => matchups(w, 0, t).buildings)).toEqual([false, true, true, true]);
    expect(matchups(w, 0, UT.Howitzer)).toEqual({ good: [], buildings: true, weak: [] });
    expect(matchups(w, 0, UT.Builder)).toEqual({ good: [], buildings: false, weak: [] });
  });

  // "10 of them fight like 13 of yours" is a promise: whoever brings clearly more than that wins, whoever brings less loses
  it('says who wins real fights', () => {
    const w = arena(1);
    for (const [a, b] of [[UT.Brute, UT.Raider], [UT.Sniper, UT.Trooper], [UT.Raider, UT.Trooper]] as const) {
      const even = 20 * worth(w, one(0, a), one(1, b));
      const wins = (n: number) => [1, 2, 3].filter((seed) => duel({ type: a, n: 20, stance: 'attack' }, { type: b, n: Math.round(n), stance: 'attack' }, seed).winner === 0).length;
      expect(wins(even * 0.8)).toBe(3);
      expect(wins(even * 1.3)).toBe(0);
    }
  }, 60000);
});

describe('the line about somebody else\'s soldier or building', () => {
  const w = new World({ seed: 5, humanPlayer: true, mode: 'teams' });
  const [partner, enemy] = [1, 2, 3, 4, 5, 6, 7].sort((a, b) => +w.allied(b, 0) - +w.allied(a, 0));
  const selection = new Set<number>();
  const g = { world: w, human: 0, mine: (p: number) => p === 0, selection } as unknown as Game;
  const put = (owner: number, type: UnitType, n = 1): Unit[] => Array.from({ length: n }, (_, i) => w.spawnUnit(owner, type, 80 + i * 2, 80 + owner * 3)!);
  const mine = [...put(0, UT.Trooper, 40), ...put(0, UT.Sniper, 3)];

  it('compares a soldier with those in hand, or else with those the player has most of', () => {
    const [brute] = put(enemy, UT.Brute);
    expect(sumUp(g, brute)).toMatch(/^10 of them fight like 1[1-9] of your Troopers$/);
    selection.add(mine[41].id); // a Sniper
    expect(sumUp(g, brute)).toMatch(/^10 of them fight like [89] of your Snipers$/);
    expect(sumUp(g, put(partner, UT.Sniper)[0])).toBe('As strong as your Snipers');
    selection.clear();
  });

  it('says what killing pays, but only for enemies', () => {
    const line = (owner: number, type: UnitType) => sumUp(g, put(owner, type)[0]);
    expect(line(enemy, UT.Builder)).toBe('Kill it for 35 minerals');
    expect(line(enemy, UT.Howitzer)).toBe('Destroy it for 750 minerals');
    expect(line(partner, UT.Builder)).not.toContain('minerals');
  });

  it('tells what a bunker makes, not who is inside', () => {
    const post = w.addStructure(enemy, ST.Bunker, 112.5, 87.5, true);
    expect(purpose(post).line).toMatch(/^Makes \w+s$/);
    const before = purpose(post);
    const u = w.spawnUnit(enemy, UT.Trooper, post.x + 6, post.y)!;
    w.issue({ t: 'garrison', player: enemy, units: [u.id], bunker: post.id });
    for (let i = 0; i < 600 && u.inside < 0; i++) w.step();
    expect(u.inside).toBe(post.id);
    expect(purpose(post)).toEqual(before);
    expect(prize(g, post)).toBe(500);
    expect(prize(g, w.addStructure(partner, ST.Bunker, 62.5, 87.5, true))).toBe(0);
  });
});
