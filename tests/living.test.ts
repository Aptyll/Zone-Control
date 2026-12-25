import { describe, expect, it } from 'vitest';
import { Gaze, Guard, LIVE } from '../src/ui/living';

/** Lets time pass at this frame rate. */
function wait(seconds: number, step: (dt: number) => void, fps = 60): void {
  for (let i = 0; i < Math.round(seconds * fps); i++) step(1 / fps);
}

describe('a soldier in the unit display', () => {
  it('looks to where they were sent, without swinging past, and then to the front again', () => {
    const g = new Gaze();
    g.look(1, -1, LIVE.order);
    let furthest = 0;
    wait(1, (dt) => {
      g.step(dt);
      furthest = Math.max(furthest, g.yaw);
    });
    expect(g.yaw).toBeCloseTo(LIVE.yaw, 1);
    expect(g.pitch).toBeCloseTo(-LIVE.pitch, 1);
    expect(furthest).toBeLessThanOrEqual(LIVE.yaw * 1.001);
    wait(LIVE.order, (dt) => g.step(dt));
    expect(g.yaw).toBeCloseTo(0, 1);
    expect(g.busy).toBe(false);
  });

  it('never turns their head further than the pictures allow', () => {
    const g = new Gaze();
    g.look(40, 40, 5);
    wait(2, (dt) => g.step(dt));
    expect(g.yaw).toBeCloseTo(LIVE.yaw, 2);
    expect(g.pitch).toBeCloseTo(LIVE.pitch, 2);
  });

  it('moves the same at every frame rate', () => {
    const [slow, fast] = [30, 144].map((fps) => {
      const g = new Gaze();
      g.look(1, 1, 5);
      wait(0.2, (dt) => g.step(dt), fps);
      return g.yaw;
    });
    expect(Math.abs(slow - fast)).toBeLessThan(0.25);
  });
});

describe('several soldiers in the unit display', () => {
  it('look around one at a time, and as often as one alone would', () => {
    const looks = [1, 4].map((n) => {
      let seed = 7;
      const guard = new Guard(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
      const all = Array.from({ length: n }, () => new Gaze());
      let count = 0;
      let before = 0;
      wait(600, (dt) => {
        guard.step(dt, all);
        const busy = all.filter((g) => g.busy).length;
        expect(busy).toBeLessThanOrEqual(1);
        if (busy > before) count++;
        before = busy;
      });
      return count;
    });
    for (const n of looks) {
      expect(n).toBeGreaterThan(600 / 11);
      expect(n).toBeLessThan(600 / 5);
    }
  });

  it('wait while somebody looks to where they were sent', () => {
    const guard = new Guard(() => 0);
    const [sent, other] = [new Gaze(), new Gaze()];
    sent.look(1, 0, LIVE.pause[0] + 2);
    wait(LIVE.pause[0] + 1, (dt) => guard.step(dt, [sent, other]));
    expect(other.busy).toBe(false);
  });
});
