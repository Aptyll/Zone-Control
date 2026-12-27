import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Governor } from '../src/perf/governor';

const LOWEST = 4;

/** Plays `seconds` of a match on a pretend computer that needs `cost(level)` ms per frame. */
function play(g: Governor, seconds: number, cost: (level: number, t: number) => number): number[] {
  const seen = [g.level];
  for (let t = 0; t < seconds; ) {
    const ms = cost(g.level, t);
    t += ms / 1000;
    const level = g.add(ms);
    if (level !== seen[seen.length - 1]) seen.push(level);
  }
  return seen;
}

describe('automatic graphics quality', () => {
  it('leaves a fast computer alone, whatever hiccups it has', () => {
    const g = new Governor(0, LOWEST);
    let i = 0;
    expect(play(g, 300, () => (++i % 400 === 0 ? 900 : 16.7))).toEqual([0]);
    expect(play(g, 60, () => 6.9)).toEqual([0]);
  });

  it('is not moved by one short slow moment', () => {
    expect(play(new Governor(0, LOWEST), 60, (_, t) => (t > 20 && t < 22 ? 40 : 16.7))).toEqual([0]);
  });

  it('steps down until a weak graphics card keeps up, and stays there', () => {
    const g = new Governor(0, LOWEST);
    expect(play(g, 300, (l) => Math.max(16.7, [26, 22, 17, 12, 8][l]))).toEqual([0, 1, 2]);
    expect(g.futile).toBe(false);
  });

  it('reaches the lowest level within half a minute on a very weak one, after checking that it helps', () => {
    const g = new Governor(0, LOWEST);
    const cost = (l: number) => [120, 95, 70, 50, 36][l];
    play(g, 30, cost);
    expect(g.level).toBe(LOWEST);
    play(g, 300, cost);
    expect(g.level).toBe(LOWEST);
    expect(g.futile).toBe(false);
  });

  it('returns to the full picture when a slow processor or a 30 or 50 Hz screen is the reason', () => {
    for (const ms of [20, 24, 33.4]) {
      const g = new Governor(0, LOWEST);
      play(g, 60, () => ms);
      expect([ms, g.level, g.futile]).toEqual([ms, 0, true]);
    }
  });

  it('keeps going down when the fight grows while it is stepping', () => {
    const g = new Governor(0, LOWEST);
    const cost = (l: number, t: number) => Math.max(16.7, [22, 19, 16, 13, 9][l] * (1 + Math.min(t, 40) / 40));
    play(g, 200, cost);
    expect(g.futile).toBe(false);
    expect(g.level).toBeGreaterThanOrEqual(3);
  });

  it('ends a comparison at the lower level when a new match starts', () => {
    const g = new Governor(0, LOWEST);
    const slow = (l: number) => [30, 27, 24, 21, 19.5][l];
    for (let i = 0; i < 5000 && !(g.level === 0 && i > 500); i++) g.add(slow(g.level));
    g.begin();
    expect(g.level).toBe(2);
  });
});

describe('graphics quality choice', () => {
  const data: Record<string, string> = {};
  const load = async (search = '') => {
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v), removeItem: (k: string) => void delete data[k] });
    vi.stubGlobal('location', { search });
    return { ...(await import('../src/render/quality')), ...(await import('../src/settings/list')) };
  };
  beforeEach(() => {
    for (const k of Object.keys(data)) delete data[k];
    vi.useRealTimers();
  });

  it('starts new players at the full picture, and follows the setting at once', async () => {
    const { quality, graphicsQuality } = await load();
    expect(quality.level).toBe(0);
    graphicsQuality.set('low');
    expect(quality.look.name).toBe('low');
    graphicsQuality.set('medium');
    expect(quality.look.name).toBe('medium');
  });

  it('says in the settings where it stepped down to, remembers the level, and tries better again after a week', async () => {
    const { quality, graphicsQuality } = await load();
    expect(quality.lowered).toBeNull();
    quality.matchStarted();
    for (let i = 0; i < 3000; i++) quality.frame([40, 30, 17, 16.7, 16.7][quality.level]);
    expect(quality.level).toBe(2);
    expect(quality.lowered).toBe('Medium');
    graphicsQuality.set('high');
    expect(quality.lowered).toBeNull();
    graphicsQuality.set('auto');
    expect((await load()).quality.level).toBe(2);
    vi.useFakeTimers({ now: Date.now() + 8 * 86_400_000 });
    expect((await load()).quality.level).toBe(1);
  });

  it('never moves a level the player picked, or one from the address', async () => {
    const a = await load('?quality=high');
    for (let i = 0; i < 3000; i++) a.quality.frame(60);
    expect(a.quality.level).toBe(0);
    const b = await load();
    b.graphicsQuality.set('high');
    for (let i = 0; i < 3000; i++) b.quality.frame(60);
    expect(b.quality.level).toBe(0);
  });

  it('holds still during the performance test', async () => {
    const { quality } = await load();
    const release = quality.hold();
    for (let i = 0; i < 3000; i++) quality.frame(60);
    expect(quality.text).toBe('high');
    release();
    expect(quality.text).toBe('high, automatic');
  });

  it('survives damaged storage', async () => {
    data['zc-settings'] = '{"graphicsAuto":{"level":99,"day":"x"},"graphicsQuality":"ultra"}';
    expect((await load()).quality.level).toBe(0);
  });
});
