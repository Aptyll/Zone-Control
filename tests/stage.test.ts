import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Camera } from '../src/render/camera';
import { Camp } from '../src/menu/stage';

beforeAll(() => {
  (globalThis as { document?: unknown }).document ??= { querySelector: () => null };
});

it('keeps the camp behind the menu alive without filling it up', () => {
  const cam = new Camera();
  const camp = new Camp(cam, true);
  const w = camp.world;
  const alive = () => w.units.filter((u) => u.alive);
  const squad = alive().map((u) => ({ u, x: u.x, y: u.y }));
  let marched = 0;
  let most = 0;
  let before = new Set(alive());
  for (let i = 0; i < 30 * 120; i++) {
    camp.update(1 / 30, [0, 0]);
    const now = new Set(alive());
    for (const u of now) if (!before.has(u)) marched++;
    most = Math.max(most, now.size - squad.length);
    before = now;
  }
  expect(marched).toBeGreaterThan(10); // one after the other
  expect(most).toBeLessThanOrEqual(3); // and none stays
  for (const { u, x, y } of squad) expect([u.alive, u.x, u.y]).toEqual([true, x, y]);
  expect(w.events.length).toBe(0);
  expect(cam.shot).not.toBeNull();
});

describe('the camera', () => {
  const window = { w: 1280, h: 720 };
  const look = (el: { left?: number; right: number; apart?: boolean } | null, then?: (camp: Camp) => void) => {
    const fake = el && { getBoundingClientRect: () => ({ left: 0, width: el.right - (el.left ?? 0), ...el }), classList: { contains: () => !!el.apart } };
    vi.stubGlobal('document', { querySelector: () => fake });
    const cam = Object.assign(new Camera(), window);
    const camp = new Camp(cam, true);
    camp.update(1 / 60, [0, 0]);
    then?.(camp);
    camp.update(1 / 60, [0, 0]);
    vi.unstubAllGlobals();
    return cam.shot!;
  };

  it('puts the squad in the middle of what the menu leaves free', () => {
    expect(look(null).shift[0]).toBeCloseTo(0);
    expect(look({ right: 576 }).shift[0]).toBeCloseTo((576 + 1280) / 2 / 1280 - 0.5);
    expect(look({ left: 224, right: 848, apart: true }).shift[0]).toBeCloseTo((224 + 848) / 2 / 1280 - 0.5);
  });

  it('steps back on a page about the background', () => {
    expect(look({ left: 224, right: 848, apart: true }).fov).toBeGreaterThan(look({ right: 1280 - 624 }).fov * 1.2);
  });

  it('goes around the squad with the mouse, but not behind the bunker', () => {
    const far = ({ eye, at }: { eye: number[]; at: number[] }) => Math.hypot(eye[0] - at[0], eye[2] - at[2]);
    const [still, left, right] = [look(null), look(null, (c) => c.drag(-9999)), look(null, (c) => c.drag(9999))];
    expect(left.eye[0]).toBeGreaterThan(still.eye[0] + 5);
    expect(right.eye[0]).toBeLessThan(still.eye[0] - 5);
    for (const s of [left, right]) {
      expect(far(s)).toBeCloseTo(far(still), 1);
      expect(s.eye[2]).toBeGreaterThan(200);
    }
  });
});
