import { describe, expect, it } from 'vitest';
import { inset, outlines, points, shape, type Box, type Point } from '../src/ui/steel';

const round = (all: readonly Point[]) => all.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
/** The outline of these boxes with its corners cut by 2 and slopes of up to `slope`. */
const steel = (boxes: Box[], slope = 0, cut = 2) => outlines(boxes).map((o) => round(points(shape(o, () => cut, slope))));

describe('the steel around the console', () => {
  it('goes clockwise around a part and cuts its corners', () => {
    expect(steel([[0, 0, 10, 10]], 0, 0)).toEqual([[[0, 0], [10, 0], [10, 10], [0, 10]]]);
    expect(steel([[0, 0, 10, 10]])).toEqual([[[0, 2], [2, 0], [8, 0], [10, 2], [10, 8], [8, 10], [2, 10], [0, 8]]]);
  });

  it('is one line around parts that stand side by side', () => {
    expect(steel([[0, 0, 10, 10], [10, 0, 20, 10], [0, 10, 20, 30]], 0, 0)).toEqual([[[0, 0], [20, 0], [20, 30], [0, 30]]]);
  });

  it('slopes down from a high part to a lower one, and a small step is nothing but slope', () => {
    const [high, low]: Box[] = [[0, 0, 20, 50], [20, 10, 60, 50]];
    expect(steel([high, low], 30, 0)).toEqual([[[0, 0], [20, 0], [30, 10], [60, 10], [60, 50], [0, 50]]]);
    // no cut corner where the slope begins, but at the other end
    expect(steel([high, low], 30)[0]).toEqual([[0, 2], [2, 0], [20, 0], [30, 10], [58, 10], [60, 12], [60, 48], [58, 50], [2, 50], [0, 48]]);
    expect(steel([high, low], 4, 0)).toEqual([[[0, 0], [20, 0], [20, 6], [24, 10], [60, 10], [60, 50], [0, 50]]]);
  });

  it('goes up to the cut corner above it where hardly anything is left in between, so both are one straight line', () => {
    const boxes: Box[] = [[0, 0, 20, 50], [20, 16, 60, 50]];
    const line = (straight: number) => round(points(shape(outlines(boxes)[0], () => 2, 10, straight))).slice(2, 5);
    expect(line(4)).toEqual([[18, 0], [20, 2], [20, 6]]);
    expect(line(5)).toEqual([[18, 0], [20, 2], [34, 16]]);
  });

  it('fills a narrow gap no more than halfway from each side', () => {
    expect(steel([[0, 0, 10, 40], [10, 20, 20, 40], [20, 0, 30, 40]], 30, 0)).toEqual([[[0, 0], [10, 0], [10, 15], [15, 20], [20, 15], [20, 0], [30, 0], [30, 40], [0, 40]]]);
  });

  it('goes around parts one by one when they do not share an edge', () => {
    expect(steel([[0, 0, 10, 10], [10, 10, 20, 20]], 5, 0)).toHaveLength(2);
    expect(steel([[0, 0, 10, 10], [30, 0, 40, 10]], 5, 0)).toHaveLength(2);
  });

  it('keeps a line parallel, also where it slopes', () => {
    expect(round(inset([[0, 0], [10, 0], [10, 10], [0, 10]], 1))).toEqual([[1, 1], [9, 1], [9, 9], [1, 9]]);
    const line = steel([[0, 0, 20, 50], [20, 10, 60, 50]], 30)[0] as unknown as Point[];
    const inner = inset(line, 3);
    line.forEach(([x, y], i) => {
      const [a, b] = line[(i + 1) % line.length];
      const away = ((a - x) * (inner[i][1] - y) - (b - y) * (inner[i][0] - x)) / Math.hypot(a - x, b - y);
      expect(away).toBeCloseTo(3, 1);
    });
  });
});
