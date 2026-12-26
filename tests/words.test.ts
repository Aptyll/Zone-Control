import { describe, expect, it } from 'vitest';
import { WORDS, openAt } from '../src/render/words';

describe('bars and numbers of the board', () => {
  const scores = { left: 1700, top: 50, right: 1900, bottom: 300 };
  const partner = { left: 12, top: 8, right: 240, bottom: 36 };
  const both = [scores, partner];

  it('are gone where words of the HUD stand', () => {
    expect(openAt(both, 1800, 100)).toBe(0);
    expect(openAt(both, 1700, 50)).toBe(0);
    expect(openAt(both, 100, 20)).toBe(0);
  });

  it('are whole in the open, and everywhere without words', () => {
    expect(openAt(both, 960, 540)).toBe(1);
    expect(openAt(both, 1800, 300 + WORDS.fade)).toBe(1);
    expect(openAt([], 1800, 100)).toBe(1);
  });

  it('fade on the way there, from every side', () => {
    const half = WORDS.fade / 2;
    for (const [x, y] of [[1700 - half, 100], [1800, 300 + half], [240 + half, 20]]) expect(openAt(both, x, y)).toBeCloseTo(0.5);
  });
});
