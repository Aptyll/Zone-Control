import { describe, expect, it } from 'vitest';
import { MAP, UT } from '../src/config';
import { Camera } from '../src/render/camera';
import { World } from '../src/sim/world';
import { armyAt } from '../src/team/line';
import { Follower, WATCH } from '../src/team/watch';

const C = MAP.size / 2;
const make = () => {
  const cam = new Camera();
  cam.look(C - 40, C);
  return { cam, follower: new Follower(cam) };
};
const run = (f: Follower, seconds: number, at: { x: number; y: number } | null = { x: C, y: C }) => {
  for (let i = 0; i < seconds * 60; i++) f.update(1 / 60, at);
};

describe('the camera of a player without bunkers', () => {
  it('goes to the partner after a moment, and stays with them', () => {
    const { cam, follower } = make();
    const from = cam.x;
    follower.soon(WATCH.startAfter);
    run(follower, WATCH.startAfter - 0.2);
    expect(cam.x).toBe(from);
    run(follower, 6);
    expect(follower.on).toBe(true);
    expect(cam.x).toBeCloseTo(C, 0);
    run(follower, 6, { x: C + 20, y: C });
    expect(cam.x).toBeCloseTo(C + 20, 0);
  });

  it('is left alone once the player moves it, before or after that', () => {
    for (const wait of [1, 6]) {
      const { cam, follower } = make();
      follower.soon(WATCH.startAfter);
      run(follower, wait);
      cam.x -= 5;
      const at = cam.x;
      run(follower, 6);
      expect(follower.on).toBe(false);
      expect(cam.x).toBe(at);
    }
  });

  it('may be zoomed on the way', () => {
    const { cam, follower } = make();
    follower.set(true);
    run(follower, 0.2);
    cam.zoomAt(1.3, 100, 100);
    run(follower, 6);
    expect(follower.on).toBe(true);
    expect(cam.x).toBeCloseTo(C, 0);
  });

  it('looks at most of the army, not at the middle between the front and the soldiers who just came out', () => {
    const w = new World({ seed: 3, humanPlayer: true, mode: 'teams' });
    for (let i = 0; i < 12; i++) w.spawnUnit(1, UT.Trooper, 150 + (i % 4) * 2, 150);
    for (let i = 0; i < 5; i++) w.spawnUnit(1, UT.Trooper, 20 + i * 2, 160);
    expect(Math.hypot(armyAt(w, 1)!.x - 153, armyAt(w, 1)!.y - 150)).toBeLessThan(6);
  });
});
