import { describe, expect, it } from 'vitest';
import { inTens, markSize, oneLine } from '../src/ui/roster';

describe('selection panel', () => {
  it('makes marks as large as the box allows, and never larger than asked', () => {
    expect(markSize(3, 300, 60, 24)).toBe(24);
    for (const [n, width, height] of [[50, 300, 60], [200, 400, 62], [7, 40, 62], [1, 10, 62]]) {
      const size = markSize(n, width, height, 24);
      const fits = (s: number) => Math.floor(width / s + 1e-9) * Math.floor(height / s + 1e-9) >= n;
      expect(fits(size)).toBe(true);
      expect(size === 24 || !fits(size * 1.01)).toBe(true);
    }
  });

  it('gives one squad one line, with plates that only get narrower once it is full', () => {
    for (const width of [230, 350]) {
      const few = oneLine(1, width).row;
      expect(width / few).toBeGreaterThan(12);
      for (let n = 1; n <= 160; n++) {
        const { row } = oneLine(n, width);
        expect(row).toBe(Math.max(few, n)); // so nobody stands in a second one
      }
    }
  });

  it('gives squads beside each other rows of ten, and never more rows than there is room for', () => {
    expect([1, 22, 50].map((n) => inTens(n).row)).toEqual([10, 10, 10]);
    expect([51, 100].map((n) => inTens(n).row)).toEqual([20, 20]);
    for (let n = 1; n <= 200; n++) {
      const { row, high, gap } = inTens(n);
      expect(Math.ceil(n / row) * (high + gap) - gap).toBeLessThanOrEqual(74); // the height of .roster in selection.css
    }
  });
});
