import { describe, expect, it } from 'vitest';
import { closeIn, type Rings } from '../src/render/shapes';

const LOOK: Rings = { from: 24, to: 5, seconds: 0.6, count: 2, gap: 0.35 };
const SIZE = 224;

/** The radius of every ring there is at this age. */
function rings(x: number, y: number, age: number): number[] {
  const drawn: number[] = [];
  const g = { canvas: { width: SIZE, height: SIZE }, lineWidth: 2, globalAlpha: 1, beginPath() {}, stroke() {}, arc: (_x: number, _y: number, r: number) => drawn.push(r) };
  closeIn(g as unknown as CanvasRenderingContext2D, x, y, age, LOOK, 1);
  return drawn;
}

describe('rings on the minimap', () => {
  it('close in on the spot, one after the other, and are gone at the end', () => {
    expect(rings(112, 112, 0.001)[0]).toBeCloseTo(LOOK.from, 0);
    expect(rings(112, 112, 0.5)).toHaveLength(2);
    expect(rings(112, 112, 0.599)[0]).toBeCloseTo(LOOK.to, 0);
    expect(rings(112, 112, LOOK.gap + LOOK.seconds)).toEqual([]);
  });

  it('are never cut at the edge of the map', () => {
    for (const [x, y] of [[14, 42], [210, 14], [112, 214]]) {
      for (let age = 0.01; age < 1; age += 0.05) for (const r of rings(x, y, age)) expect(Math.min(x, y, SIZE - x, SIZE - y) - r).toBeGreaterThan(0);
    }
  });
});
