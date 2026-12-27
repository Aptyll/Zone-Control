import { describe, expect, it } from 'vitest';
import { UT } from '../src/config';
import type { World } from '../src/sim/world';
import { WEAR, Wear, veteran } from '../src/ui/wear';

/** A match in which one player has so many healthy Troopers, for some seconds, with so many lost since it began. */
function match() {
  const wear = new Wear();
  let time = 0;
  const go = (n: number, seconds: number, { losses = 0, health = 1 } = {}): number => {
    for (const until = time + seconds; time < until - 0.01; ) {
      time += 0.1;
      const units = Array.from({ length: n }, () => ({ alive: true, owner: 0, type: UT.Trooper, elite: false, hp: 50 * health }));
      wear.look({ time, units, players: [{ stats: { losses } }], maxHp: () => 50 } as unknown as World);
    }
    return wear.of(0, UT.Trooper);
  };
  return { go, wear, again: () => (time = 0) };
}

describe('what a match leaves on the soldiers in the unit display', () => {
  it('is nothing at first, also while an army grows', () => {
    const { go, wear } = match();
    expect([go(4, 5), go(12, 5), go(30, 20)]).toEqual([0, 0, 0]);
    expect(wear.of(0, UT.Raider)).toBe(0); // nobody ever had one
  });

  it('shows how many of a kind just fell, and goes as others come or as it is forgotten', () => {
    const { go } = match();
    go(20, 10);
    const third = go(14, 0.1);
    expect(third).toBeCloseTo(0.3 * WEAR.strong, 1);
    const most = go(6, 0.1);
    expect(most).toBe(1);
    expect(go(12, 0.1)).toBeLessThan(most); // new ones came
    const later = go(12, WEAR.forgets);
    expect(later).toBeLessThan(0.45);
    expect(go(12, 4 * WEAR.forgets)).toBeLessThan(0.05);
  });

  it('counts wounds like the fallen, and says less about a few', () => {
    const many = match();
    many.go(20, 10);
    expect(many.go(20, 0.1, { health: 0.7 })).toBeCloseTo(0.3 * WEAR.strong, 1);
    const few = match();
    few.go(2, 10);
    expect(few.go(1, 0.1)).toBeLessThan(0.3);
  });

  it('leaves scratches for the rest of the match, but a new match begins without any', () => {
    const { go, again } = match();
    const some = go(20, 5, { losses: 100 });
    const more = go(20, 300, { losses: 700 });
    expect(some).toBeGreaterThan(0.05);
    expect(more).toBeGreaterThan(some);
    expect(more).toBeLessThanOrEqual(WEAR.stays);
    again();
    expect(go(6, 0.1)).toBe(0);
  });

  it('gives one soldier a mark for each enemy they beat, up to a limit', () => {
    expect(veteran(0)).toBe(0);
    expect(veteran(4)).toBeGreaterThan(veteran(2));
    expect(veteran(500)).toBe(WEAR.kills);
  });
});
