import { describe, expect, it } from 'vitest';
import { Camera } from '../src/render/camera';

function make(ky: number): Camera {
  const c = new Camera();
  c.w = 1440;
  c.h = 900;
  c.x = 60;
  c.y = 140;
  c.zoom = 14;
  c.ky = ky;
  return c;
}

describe('Camera with a tilted ground plane', () => {
  for (const ky of [1, Math.sin((60 * Math.PI) / 180)]) {
    it(`screen and world conversions are inverses (ky ${ky.toFixed(2)})`, () => {
      const c = make(ky);
      for (const [x, y] of [[0, 0], [60, 140], [200, 200], [33.3, 171.7]]) {
        expect(c.wx(c.sx(x))).toBeCloseTo(x, 9);
        expect(c.wy(c.sy(y))).toBeCloseTo(y, 9);
      }
    });

    it(`bounds are exactly what the screen edges map to (ky ${ky.toFixed(2)})`, () => {
      const c = make(ky);
      const b = c.bounds();
      expect(b.x0).toBeCloseTo(c.wx(0), 9);
      expect(b.x1).toBeCloseTo(c.wx(c.w), 9);
      expect(b.y0).toBeCloseTo(c.wy(0), 9);
      expect(b.y1).toBeCloseTo(c.wy(c.h), 9);
    });

    it(`zooming keeps the world point under the cursor fixed (ky ${ky.toFixed(2)})`, () => {
      const c = make(ky);
      const wx = c.wx(300);
      const wy = c.wy(700);
      c.zoomAt(1.12, 300, 700);
      expect(c.wx(300)).toBeCloseTo(wx, 9);
      expect(c.wy(700)).toBeCloseTo(wy, 9);
    });
  }

  it('a tilted view shows more ground vertically than a flat one', () => {
    const flat = make(1).bounds();
    const tilted = make(0.866).bounds();
    expect(tilted.y1 - tilted.y0).toBeGreaterThan(flat.y1 - flat.y0);
    expect(tilted.x1 - tilted.x0).toBeCloseTo(flat.x1 - flat.x0, 9);
  });
});
