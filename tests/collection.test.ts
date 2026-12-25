import { existsSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COLLECTION } from '../src/config';
import { FIRST_PICTURE, ITEMS, SLOTS, findItem, type Item, type Slot } from '../src/collection/catalog';
import { rollCrate } from '../src/collection/crate';
import { levelAt, payFor } from '../src/collection/points';

const item = (id: string, slot: Slot, tier: Item['tier'] = 'common'): Item => ({ id, name: id, slot, tier, from: 'crate' });

/** A fixed row of random numbers. */
function dice(seed = 7) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

describe('catalog', () => {
  it('gives every item its own id and a place to go', () => {
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(ITEMS.length);
    for (const i of ITEMS) expect(SLOTS).toContain(i.slot);
    expect(findItem(FIRST_PICTURE)?.from).toBe('start');
  });

  it('has a file for every picture', () => {
    for (const i of ITEMS.filter((i) => i.slot === 'picture')) expect(existsSync(`public/forge/pictures/${i.id.slice(4)}.webp`), i.id).toBe(true);
  });
});

describe('points', () => {
  it('turns points into levels, and the last step repeats', () => {
    const [a, b] = COLLECTION.levels;
    const last = COLLECTION.levels[COLLECTION.levels.length - 1];
    const all = COLLECTION.levels.reduce((x, y) => x + y);
    expect(levelAt(0)).toEqual({ level: 1, have: 0, need: a });
    expect(levelAt(a - 1)).toEqual({ level: 1, have: a - 1, need: a });
    expect(levelAt(a)).toEqual({ level: 2, have: 0, need: b });
    expect(levelAt(all + last * 3 + 5)).toEqual({ level: COLLECTION.levels.length + 4, have: 5, need: last });
  });

  it('pays the tutorial exactly one level', () => {
    expect(levelAt(COLLECTION.tutorial)).toMatchObject({ level: 2, have: 0 });
  });

  it('pays for time played and for winning', () => {
    const m = { kind: 'solo', result: 'lost', seconds: 1200 } as const;
    expect(payFor(m)).toEqual({ time: 200, win: 0 });
    expect(payFor({ ...m, result: 'won' })).toEqual({ time: 200, win: COLLECTION.win });
    expect(payFor({ ...m, seconds: 1e6 }).time).toBe(COLLECTION.maxMinutes * COLLECTION.pointsPerMinute);
    expect(payFor({ ...m, result: 'won', seconds: 30 })).toEqual({ time: 0, win: 0 });
  });

  it('pays nothing for leaving people behind, but leaving computer players is fine', () => {
    expect(payFor({ kind: 'quick', result: 'left', seconds: 1200 })).toEqual({ time: 0, win: 0 });
    expect(payFor({ kind: 'solo', result: 'left', seconds: 1200 })).toEqual({ time: 200, win: 0 });
  });
});

describe('crates', () => {
  const pool = [
    ...(['trooper', 'raider', 'brute'] as const).flatMap((u) => [item(`${u}.a`, `skin.${u}`), item(`${u}.b`, `skin.${u}`, 'legendary')]),
    ...['a', 'b', 'c'].map((n) => item(`pic.${n}`, 'picture', 'rare')),
  ];

  it('offers a skin and a picture, all different and for different units', () => {
    const random = dice();
    for (let i = 0; i < 200; i++) {
      const crate = rollCrate(pool, false, random);
      expect(new Set(crate).size).toBe(COLLECTION.choices);
      expect(crate[0].slot).not.toBe('picture');
      expect(crate[1].slot).toBe('picture');
      expect(new Set(crate.map((c) => c.slot)).size).toBe(COLLECTION.choices);
    }
  });

  it('starts with skins only', () => {
    const slots = rollCrate(pool, true, dice()).map((i) => i.slot).sort();
    expect(slots).toEqual(['skin.brute', 'skin.raider', 'skin.trooper']);
  });

  it('gives what is left when there is little left', () => {
    expect(rollCrate(pool.slice(-2), false, dice())).toHaveLength(2);
    expect(rollCrate(pool.slice(-3), true, dice())).toHaveLength(3);
    expect(rollCrate([], false, dice())).toEqual([]);
  });

  it('holds common items more often than legendary ones', () => {
    const random = dice();
    const n = { common: 0, rare: 0, legendary: 0 };
    for (let i = 0; i < 2000; i++) n[rollCrate(pool.slice(0, 6), false, random)[0].tier]++;
    expect(n.common / n.legendary).toBeGreaterThan(4);
  });
});

describe('store', () => {
  function fakeStorage(start?: string) {
    const data: Record<string, string> = start === undefined ? {} : { 'zc-collection': start };
    vi.stubGlobal('localStorage', { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v), removeItem: (k: string) => void delete data[k] });
    return data;
  }
  const load = async () => {
    vi.resetModules();
    return import('../src/collection/store');
  };
  const match = (id: string, result: 'won' | 'lost' | 'left' = 'won', kind: 'solo' | 'quick' = 'solo') => ({ id, result, kind, seconds: 600 });

  beforeEach(() => vi.unstubAllGlobals());

  it('starts with the first picture and level 1', async () => {
    fakeStorage();
    const s = await load();
    expect(s.myPicture()).toBe(FIRST_PICTURE);
    expect(s.playerLevel().level).toBe(1);
    expect(s.cratesWaiting()).toBe(0);
    expect(s.nextCrate()).toEqual([]);
  });

  it('remembers what was chosen, and only what the player owns can be', async () => {
    fakeStorage();
    const a = await load();
    a.choose('picture', 'pic.sniper');
    a.choose('picture', 'pic.nothing');
    a.choose('skin.trooper', 'pic.brute');
    const b = await load();
    expect(b.myPicture()).toBe('pic.sniper');
    expect(b.chosen('skin.trooper')).toBeNull();
    b.choose('picture', null);
    expect((await load()).myPicture()).toBe(FIRST_PICTURE);
  });

  it('survives damaged storage, and keeps items of a newer version', async () => {
    fakeStorage('{"points":"many","owned":[1],"chosen":{"picture":"pic.gone"},"crate":7}');
    const s = await load();
    expect([s.playerLevel().level, s.myPicture(), s.cratesWaiting()]).toEqual([1, FIRST_PICTURE, 0]);
    const data = fakeStorage('{"points":5,"owned":{"pic.future":1}}');
    const t = await load();
    t.choose('picture', 'pic.brute');
    expect(JSON.parse(data['zc-collection']).owned).toEqual({ 'pic.future': 1 });
  });

  it('pays a match once, and the rest when somebody comes back and finishes it', async () => {
    fakeStorage();
    const s = await load();
    expect(s.payMatch(match('a')).after).toEqual(levelAt(200));
    expect(s.payMatch(match('a')).after).toEqual(levelAt(200));
    expect(s.payMatch(match('b', 'left', 'quick')).after).toEqual(levelAt(200));
    expect(s.payMatch(match('b', 'won', 'quick')).after).toEqual(levelAt(400));
    expect((await load()).payMatch(match('b', 'won', 'quick')).after).toEqual(levelAt(400));
  });

  it('pays the tutorial once, however many matches follow', async () => {
    fakeStorage();
    const s = await load();
    s.payTutorial();
    for (let i = 0; i < 80; i++) s.payMatch(match(`m${i}`));
    const before = s.playerLevel();
    expect(s.payTutorial().after).toEqual(before);
    expect(s.payMatch(match('m79')).after).toEqual(before);
  });
});
