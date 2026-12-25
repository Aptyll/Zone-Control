import { describe, expect, it } from 'vitest';
import { Counter } from '../src/ui/parts';

const FRAME = 1 / 60;

/** Runs until the number stands still and returns every value it showed. */
function run(from: number, to: number): number[] {
  const e = { textContent: '' };
  const c = new Counter(e as unknown as HTMLElement);
  c.set(from, true);
  c.set(to);
  const seen: number[] = [];
  for (let i = 0; i < 120; i++) {
    c.frame(FRAME);
    seen.push(Number(e.textContent));
  }
  return seen;
}

describe('a number that runs to its new value', () => {
  it('ends on the exact value and never goes past it or back', () => {
    for (const [from, to] of [[0, 5], [80, 492], [1299, 299], [99999, 0]]) {
      const seen = run(from, to);
      expect(seen.at(-1)).toBe(to);
      for (let i = 1; i < seen.length; i++) expect(Math.sign(seen[i] - seen[i - 1]) * Math.sign(to - from)).toBeGreaterThanOrEqual(0);
    }
  });

  it('is there within half a second, and sooner after a purchase', () => {
    const frames = (from: number, to: number) => run(from, to).indexOf(to) + 1;
    expect(frames(80, 492) * FRAME).toBeLessThan(0.5);
    expect(frames(492, 80)).toBeLessThan(frames(80, 492));
  });

  it('shows another match at once', () => {
    const e = { textContent: '' };
    new Counter(e as unknown as HTMLElement).set(50, true);
    expect(e.textContent).toBe('50');
  });
});
