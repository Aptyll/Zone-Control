import { beforeAll, expect, it } from 'vitest';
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
