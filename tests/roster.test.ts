import { describe, expect, it } from 'vitest';
import { markSize, needsLine } from '../src/ui/roster';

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

  it('shows a squad as marks as long as they fit into one row and can be read', () => {
    for (const width of [300, 340]) {
      const most = Array.from({ length: 60 }, (_, i) => i + 1).filter((n) => !needsLine(n, width)).length;
      expect(needsLine(most, width)).toBe(false);
      expect(needsLine(most + 1, width)).toBe(true);
      expect(width / most).toBeGreaterThanOrEqual(16);
      expect(markSize(most, width, 32, 24) * most).toBeLessThanOrEqual(width); // one row is enough for them
    }
  });
});
