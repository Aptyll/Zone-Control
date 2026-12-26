import { describe, expect, it } from 'vitest';
import { arrowsOf, lightOn, spotOf, type Sign, type Way } from '../src/ui/pointer';
import { inset } from '../src/ui/steel';

const STEPS = [-1, 0, 1] as const;
const WAYS = STEPS.flatMap((x) => STEPS.map((y): Way => `${x} ${y}`)).filter((way) => way !== '0 0');
const BOX = 32;

describe('the mouse pointer', () => {
  it('fits in its box with its black edge, or browsers would cut a tip off', () => {
    for (const sign of ['arrow', 'pull', ...WAYS] as Sign[]) {
      for (const [x, y] of arrowsOf(sign).flatMap((arrow) => inset(arrow, -1.5))) {
        expect(Math.min(x, y), `${sign}: ${x}, ${y}`).toBeGreaterThanOrEqual(0);
        expect(Math.max(x, y), `${sign}: ${x}, ${y}`).toBeLessThanOrEqual(BOX);
      }
    }
  });

  it('points where the camera goes, and touches things with its tip', () => {
    for (const way of WAYS) {
      const [x, y] = way.split(' ').map(Number);
      const [[tip, ...others]] = arrowsOf(way);
      const far = (p: readonly [number, number]) => p[0] * x + p[1] * y;
      expect(Math.min(...others.map((p) => far(tip) - far(p))), way).toBeGreaterThan(5);
      expect(spotOf(way)).toEqual(tip);
    }
    expect(new Set(WAYS.map((way) => String(arrowsOf(way)))).size).toBe(8);
  });

  it('is lit from the upper left, like everything on the board', () => {
    const [right, left] = lightOn(arrowsOf('arrow')[0]);
    expect(left).toBeGreaterThan(right + 0.3);
    const [lower, upper] = lightOn(arrowsOf('1 0')[0]);
    expect(upper).toBeGreaterThan(lower);
    const [east, west] = lightOn(arrowsOf('0 -1')[0]);
    expect(west).toBeGreaterThan(east);
  });
});
