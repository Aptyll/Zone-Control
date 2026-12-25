import { describe, expect, it } from 'vitest';
import { ST, UT, type UnitType } from '../src/config';
import type { Game } from '../src/game';
import type { Unit } from '../src/sim/entities';
import { World } from '../src/sim/world';
import { sumUp, worth } from '../src/ui/strength';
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
    expect(sumUp(g, post)).toMatch(/^Makes \w+s\. Destroy it for 500 minerals$/);
    const before = sumUp(g, post);
    const u = w.spawnUnit(enemy, UT.Trooper, post.x + 6, post.y)!;
    w.issue({ t: 'garrison', player: enemy, units: [u.id], bunker: post.id });
    for (let i = 0; i < 600 && u.inside < 0; i++) w.step();
    expect(u.inside).toBe(post.id);
    expect(sumUp(g, post)).toBe(before);
    expect(sumUp(g, w.addStructure(partner, ST.Bunker, 62.5, 87.5, true))).toMatch(/^Makes \w+s$/);
    expect(sumUp(g, w.addStructure(enemy, ST.Bunker, 87.5, 112.5, false))).toBe('Under construction. Destroy it for 500 minerals');
  });
});
