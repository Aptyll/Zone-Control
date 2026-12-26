import { describe, expect, it } from 'vitest';
import { CONTROLS, MAP } from '../src/config';
import { wheelNotches } from '../src/input/wheel';
import { Camera, cornerView } from '../src/render/camera';

function make(ky: number): Camera {
  const c = new Camera();
  c.w = 1440;
  c.h = 900;
  c.x = 60;
  c.y = 140;
  c.zoom = 14;
  c.ky = ky;
  c.covered = 206;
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

describe('Camera framing', () => {
  it('looks at a place in the middle of what the console leaves free', () => {
    const c = make(0.866);
    c.look(100, 100);
    expect(c.sx(100)).toBeCloseTo(c.w / 2, 9);
    expect(c.sy(100)).toBeCloseTo((c.h - c.covered) / 2, 9);
    expect(c.middle().x).toBeCloseTo(100, 9);
    expect(c.middle().y).toBeCloseTo(100, 9);
    const v = c.visible();
    expect(c.sy(v.y1)).toBeCloseTo(c.h - c.covered, 9);
    expect((v.y0 + v.y1) / 2).toBeCloseTo(100, 9);
  });

  it('keeps most of the visible part on the board at every zoom, and can still show every corner', () => {
    for (const zoom of [5, 8, 14, 32]) {
      for (const [x, y] of [[-500, -500], [500, -500], [-500, 500], [500, 500]]) {
        const c = make(0.866);
        c.zoom = zoom;
        c.look(x, y);
        const v = c.visible();
        const share = (lo: number, hi: number) => (Math.min(MAP.size, hi) - Math.max(0, lo)) / Math.min(MAP.size, hi - lo);
        expect(share(v.x0, v.x1)).toBeGreaterThan(0.79);
        expect(share(v.y0, v.y1)).toBeGreaterThan(0.79);
        const corner = [Math.sign(x) > 0 ? MAP.size : 0, Math.sign(y) > 0 ? MAP.size : 0];
        expect(corner[0]).toBeGreaterThanOrEqual(v.x0 - 1e-9);
        expect(corner[0]).toBeLessThanOrEqual(v.x1 + 1e-9);
        expect(corner[1]).toBeGreaterThanOrEqual(v.y0 - 1e-9);
        expect(corner[1]).toBeLessThanOrEqual(v.y1 + 1e-9);
      }
    }
  });

  it('shows the same ground in a bigger window, and keeps what the player chose when the window changes', () => {
    const c = new Camera();
    c.h = 720;
    c.fit();
    expect(c.zoom).toBe(CONTROLS.zoom.start);
    c.zoom = 20;
    c.h = 1440;
    c.fit();
    expect(c.zoom).toBeCloseTo(40, 9);
    expect(c.startZoom).toBeCloseTo(28, 9);
    c.h = 500; // never smaller than in a normal window
    c.fit();
    expect(c.zoom).toBeCloseTo(20, 9);
  });

  it('zooms smoothly, ends exactly on the goal, and holds the place under the mouse', () => {
    const c = make(0.866);
    c.look(100, 100);
    const [wx, wy] = [c.wx(900), c.wy(300)];
    c.zoomSmoothly(1.15, 900, 300);
    c.zoomSmoothly(1.15, 900, 300);
    c.update(1 / 60);
    expect(c.zoom).toBeGreaterThan(14.5); // it starts in the first frame
    expect(c.zoom).toBeLessThan(18);
    for (let i = 0; i < 60; i++) c.update(1 / 60);
    expect(c.zoom).toBe(14 * 1.15 * 1.15);
    expect(c.wx(900)).toBeCloseTo(wx, 6);
    expect(c.wy(300)).toBeCloseTo(wy, 6);
    c.zoomSmoothly(100, 0, 0);
    for (let i = 0; i < 60; i++) c.update(1 / 60);
    expect(c.zoom).toBe(c.maxZoom);
  });
});

describe('wheel', () => {
  const n = (deltaY: number, deltaMode = 0, ctrlKey = false) => wheelNotches({ deltaX: 0, deltaY, deltaMode, ctrlKey, shiftKey: false });
  it('counts one notch of a mouse as about one step on every system', () => {
    expect(n(-100)).toBe(1); // Chrome on Windows
    expect(n(120)).toBeCloseTo(-1.2); // Chrome on Linux
    expect(n(3, 1)).toBeCloseTo(-1, 1); // Firefox counts lines
    expect(n(-4.000244140625)).toBe(1); // a slow notch on a Mac
    expect(n(-100, 0, true)).toBe(1); // with Ctrl held
  });
  it('takes the many small steps of a trackpad for what they are', () => {
    expect(n(-4)).toBeCloseTo(0.04);
    expect(n(2.5)).toBeCloseTo(-0.025);
    expect(n(-2, 0, true)).toBeCloseTo(0.2); // a pinch
  });
  it('still zooms with Shift, which makes the browser scroll sideways', () => {
    expect(wheelNotches({ deltaX: -100, deltaY: 0, deltaMode: 0, ctrlKey: false, shiftKey: true })).toBe(1);
    expect(wheelNotches({ deltaX: -100, deltaY: 0, deltaMode: 0, ctrlKey: false, shiftKey: false })).toBeCloseTo(0);
  });
  it('never jumps far in one event', () => {
    expect(n(-5000)).toBe(3);
    expect(n(0)).toBeCloseTo(0);
  });
});

describe('the first view of a match', () => {
  const view = (home: number, half: number) => cornerView(home, half, 6, 6, 8);

  it('is the same for both partners and mirrored between corners', () => {
    expect(view(12.5, 45)).toBe(39);
    expect(view(37.5, 45)).toBe(39);
    expect(view(162.5, 45)).toBe(MAP.size - 39);
    expect(view(187.5, 45)).toBe(MAP.size - 39);
  });

  it('keeps the first bunker inside a small window', () => {
    for (const home of [12.5, 37.5, 162.5, 187.5]) expect(Math.abs(view(home, 15) - home)).toBeLessThanOrEqual(7);
  });

  it('stops at the middle of the board in a very wide window', () => {
    expect(view(37.5, 200)).toBe(MAP.size / 2);
    expect(view(162.5, 200)).toBe(MAP.size / 2);
  });
});
