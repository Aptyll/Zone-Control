import { describe, expect, it } from 'vitest';
import { Losses } from '../src/ui/losses';

/** Looks ten times per second while a group goes from one size to another, and says for each look whether it calls. */
function during(l: Losses, from: number, seconds: number, size: (share: number) => number, seen: number, unseen: number): boolean[] {
  const looks = Math.round(seconds * 10);
  return Array.from({ length: looks }, (_, i) => l.look(from + i / 10, Math.round(size(i / looks)), seen, unseen));
}

describe('when a group of soldiers calls the player', () => {
  it('stays quiet while it is under fire and hardly anybody falls', () => {
    expect(during(new Losses(), 0, 60, (t) => 50 - 20 * t, 0, 12)).not.toContain(true);
  });

  it('calls when it is dying where nobody looks, with most of it still alive, until the fight is over', () => {
    const l = new Losses();
    const calls = during(l, 0, 20, (t) => 50 - 40 * t, 0, 12);
    const first = calls.indexOf(true);
    expect(50 - 2 * (first / 10)).toBeGreaterThan(40);
    expect(calls.slice(first)).not.toContain(false); // no flickering
    expect(l.look(21, 10, 0, 0)).toBe(true);
    expect(l.look(24, 10, 0, 0)).toBe(false);
  });

  it('is quiet at once when the player looks there, and never calls for what they see', () => {
    const l = new Losses();
    expect(during(l, 0, 10, (t) => 50 - 30 * t, 1, 12)).toContain(true);
    expect(l.look(10, 20, 12, 1)).toBe(false);
    expect(during(new Losses(), 0, 10, (t) => 50 - 30 * t, 12, 3)).not.toContain(true);
  });

  it('calls for a small group, too', () => {
    expect(during(new Losses(), 0, 5, (t) => 6 - 4 * t, 0, 2)).toContain(true);
    expect(during(new Losses(), 0, 5, () => 2, 0, 2)).not.toContain(true);
  });

  it('starts over with the next match', () => {
    const l = new Losses();
    during(l, 600, 5, () => 90, 0, 12);
    expect(during(l, 0, 5, () => 30, 0, 12)).not.toContain(true);
  });
});
