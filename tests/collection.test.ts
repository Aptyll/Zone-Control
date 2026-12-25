import { existsSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COLLECTION } from '../src/config';
import { FIRST_BACKGROUND, FIRST_PICTURE, ITEMS, SKIN_UNITS, SLOTS, artOf, findItem, honorOf, idNow, isLegendary, pictureIn, skinsIn, unitOf, type Item, type Slot } from '../src/collection/catalog';
import { FIRST_LEVEL, rollCrate } from '../src/collection/crate';
import { CrateShow, inRow } from '../src/collection/crateShow';
import { levelAt, payFor } from '../src/collection/points';
import { Turntable } from '../src/collection/turntable';
import { findMilestone } from '../src/profile/milestones';
import { screenShake } from '../src/settings/list';
import { BACKGROUNDS } from '../src/render/three/backgrounds/style';
import { FINISHES } from '../src/render/three/forge/skins/finishes';
import { SPECIALS } from '../src/render/three/forge/skins/specials';
import type { IsHere } from '../src/render/three/studio/studio';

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
    for (const id of [FIRST_PICTURE, FIRST_BACKGROUND]) expect(findItem(id)?.from).toBe('start');
  });

  it('has a file for every picture and background', () => {
    for (const i of ITEMS.filter((i) => !unitOf(i.slot))) expect(existsSync(`public/forge/${artOf(i.id)}`), i.id).toBe(true);
  });

  it('has an item for every background that is built, and everybody has one of them from the start', () => {
    const all = ITEMS.filter((i) => i.slot === 'background');
    expect(all.map((i) => i.scene).sort()).toEqual([...BACKGROUNDS].sort());
    for (const i of all) expect(i.id).toBe(`bg.${i.scene}`);
    expect(all.filter((i) => i.from === 'start').map((i) => i.id)).toEqual([FIRST_BACKGROUND]);
  });

  it('ties some pictures to a milestone each', () => {
    const honors = ITEMS.filter((i) => i.from === 'milestone');
    expect(honors.length).toBeGreaterThan(0);
    for (const i of honors) {
      expect(findMilestone(i.milestone!), i.id).toBeDefined();
      expect(honorOf(i.milestone!), i.id).toBe(i);
    }
    expect(ITEMS.filter((i) => i.milestone)).toEqual(honors);
  });

  it('has another picture for everybody who had one that left the game', () => {
    const crate = ['fox', 'boar', 'ram', 'raven', 'wolf', 'bear', 'lynx', 'tiger', 'stag'];
    const milestone = ['eagle', 'owl', 'rhino', 'cobra', 'phoenix', 'dragon', 'shark', 'lion'];
    const next = (name: string) => findItem(idNow(`pic.${name}`))!;
    for (const n of [...crate, ...milestone]) expect(findItem(`pic.${n}`), n).toBeUndefined();
    expect(new Set([...crate, ...milestone].map(next)).size).toBe(17);
    expect([...crate, ...milestone].map((n) => next(n).slot)).toEqual(Array(17).fill('picture'));
    expect(crate.map((n) => next(n).from)).toEqual(crate.map(() => 'crate'));
    expect(milestone.map((n) => next(n).milestone)).toEqual(['win', 'matches', 'wreck', 'fast', 'comeback', 'win-hard', 'all-kills-2', 'ladder']);
    expect(pictureIn(['pic.owl'])).toBe('pic.laurels'); // from somebody whose page is older
  });

  it('has a skin of every finish for every unit, so that a whole army can match', () => {
    const skins = ITEMS.filter((i) => unitOf(i.slot));
    for (const u of SKIN_UNITS) expect(skins.filter((i) => unitOf(i.slot) === u && !isLegendary(i)).map((i) => i.finish).sort(), u).toEqual(Object.keys(FINISHES).sort());
    expect(new Set(skins.map((i) => i.name)).size).toBe(skins.length);
  });

  it('has every special skin for the unit it was made for, and they are the legendary ones', () => {
    const special = ITEMS.filter(isLegendary);
    expect(Object.fromEntries(special.map((i) => [i.finish, unitOf(i.slot)]))).toEqual(SPECIALS);
  });

  it('reads what another player shows, and passes over what it does not know', () => {
    const look = ['brute.of-tomorrow', 'pic.of-tomorrow', 'pic.radar', 'pic.bunker', 'brute.frost', 'brute.tiger', 'raider.hive'];
    expect(pictureIn(look)).toBe('pic.radar');
    expect(skinsIn(look)).toEqual({ brute: 'frost', raider: 'hive' });
    expect(pictureIn()).toBe(FIRST_PICTURE);
    expect(skinsIn()).toEqual({});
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
    ...['a', 'b', 'c'].map((n) => item(`bg.${n}`, 'background')),
  ];

  it('offers a skin and a picture, all different and for different units', () => {
    const random = dice();
    for (let i = 0; i < 200; i++) {
      const crate = rollCrate(pool, 3, random);
      expect(new Set(crate).size).toBe(COLLECTION.choices);
      expect(unitOf(crate[0].slot)).not.toBeNull();
      expect(crate[1].slot).toBe('picture');
      expect(new Set(crate.map((c) => c.slot)).size).toBe(COLLECTION.choices);
    }
  });

  it('has a background in third place as often as the config says, until the player owns them all', () => {
    const random = dice();
    const all = ITEMS.filter((i) => i.from === 'crate');
    const third = (from: Item[]) => Array.from({ length: 1000 }, () => rollCrate(from, 3, random)[2].slot);
    const share = third(all).filter((s) => s === 'background').length / 1000;
    expect(Math.abs(share - COLLECTION.backgrounds)).toBeLessThan(0.06);
    expect(third(all.filter((i) => i.slot !== 'background')).every((s) => s.startsWith('skin.'))).toBe(true);
  });

  it('starts with a skin for each of the first units, one of them rare', () => {
    const random = dice();
    const all = ITEMS.filter((i) => i.from === 'crate');
    const rare = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const crate = rollCrate(all, FIRST_LEVEL, random);
      expect(crate.map((c) => c.slot)).toEqual(COLLECTION.firstCrate.map((u) => `skin.${u}`));
      expect(crate.filter((c) => c.tier === 'rare')).toHaveLength(1);
      rare.add(crate.find((c) => c.tier === 'rare')!.slot);
    }
    expect(rare.size).toBe(3);
  });

  it('has a legendary item beside a skin and a picture every few levels, while there are any', () => {
    const random = dice();
    const all = ITEMS.filter((i) => i.from === 'crate');
    for (let k = 1; k < 50; k++) {
      const crate = rollCrate(all, k * COLLECTION.legendaryEvery, random);
      expect(crate.some(isLegendary)).toBe(true);
      expect(crate.filter((c) => c.slot === 'picture')).toHaveLength(1);
      expect(new Set(crate.map((c) => c.slot)).size).toBe(COLLECTION.choices);
      expect(rollCrate(all.filter((i) => !isLegendary(i)), k * COLLECTION.legendaryEvery, random)).toHaveLength(COLLECTION.choices);
    }
  });

  it('gives what is left when there is little left', () => {
    expect(rollCrate(pool.slice(-2), 3, dice())).toHaveLength(2);
    expect(rollCrate(pool.slice(-3), FIRST_LEVEL, dice())).toHaveLength(3);
    expect(rollCrate(pool.slice(-6), 3, dice())).toHaveLength(3);
    expect(rollCrate([], 3, dice())).toEqual([]);
  });

  it('holds common items more often than legendary ones', () => {
    const random = dice();
    const n = { common: 0, rare: 0, legendary: 0 };
    for (let i = 0; i < 2000; i++) n[rollCrate(pool.slice(0, 6), 3, random)[0].tier]++;
    expect(n.common / n.legendary).toBeGreaterThan(4);
  });
});

const frame = () => ({ x: 0, y: 0, width: 1280, height: 500 });
const allHere = () => true;
const noArmor: IsHere = ({ finish }) => finish !== 'knight';

describe('opening a crate', () => {
  const crate = (...ids: string[]) => inRow(ids.map((id) => findItem(id)!));
  const heard: string[] = [];
  const open = (items: Item[]) => {
    heard.length = 0;
    const show = new CrateShow(items, frame, (what) => heard.push(what));
    /** Lets time pass, and returns what is to be seen. */
    const run = (seconds: number, isHere: IsHere = allHere) => {
      let shot = show.act(1 / 60, isHere);
      for (let t = 1 / 60; t < seconds; t += 1 / 60) shot = show.act(1 / 60, isHere);
      return shot;
    };
    return { show, run };
  };

  it('puts the largest of three in the middle', () => {
    expect(crate('howitzer.frost', 'trooper.frost', 'raider.frost')[1].id).toBe('howitzer.frost');
    expect(crate('trooper.frost', 'raider.frost', 'brute.frost')[1].id).toBe('brute.frost');
    expect(crate('trooper.frost', 'raider.frost')).toHaveLength(2);
  });

  it('lets everybody out within three seconds, each on their own tile', () => {
    for (const items of [crate('trooper.frost', 'raider.tiger', 'brute.hive'), crate('howitzer.frost', 'builder.onyx', 'sniper.onyx'), crate('pic.bunker', 'brute.hive', 'trooper.frost'), crate('bg.storm', 'pic.bunker', 'trooper.frost'), crate('raider.onyx')]) {
      const { show, run } = open(items);
      const early = run(0.3);
      expect([early.figures, early.plaques]).toEqual([[], []]);
      const { figures, plaques, tiles } = run(2.7);
      expect(show.settled).toBe(true);
      expect(heard).toEqual(['land', 'open']);
      expect([...figures.map((f) => `${f.unit}.${f.finish}`), ...plaques!.map((p) => p.picture)].sort()).toEqual(items.map((i) => i.id).sort());
      for (const { x, z } of [...figures, ...plaques!]) expect(tiles!.filter((t) => Math.hypot(t.x - x, t.z - z) < 0.01)).toHaveLength(1);
      tiles!.slice(1).forEach((t, i) => expect(t.x - t.half).toBeGreaterThan(tiles![i].x + tiles![i].half));
    }
  });

  it('lets a legendary one out last, in the middle', () => {
    const items = crate('trooper.knight', 'howitzer.frost', 'pic.bunker');
    expect(items[1].id).toBe('trooper.knight');
    const { show, run } = open(items);
    const order: string[] = [];
    for (let frames = 0; frames < 5 * 60; frames++) {
      run(1 / 60);
      for (const p of show.prizes) if (p.way >= 1 && !order.includes(p.item.id)) order.push(p.item.id);
    }
    expect(order).toHaveLength(3);
    expect(order[2]).toBe('trooper.knight');
    expect(heard).toEqual(['land', 'open', 'legend']);
  });

  it('waits for the armor of a special skin, but not forever', () => {
    const { show, run } = open(crate('trooper.knight', 'raider.frost', 'pic.bunker'));
    run(2, noArmor);
    expect(heard).toEqual([]);
    run(4.5);
    expect(show.settled).toBe(true);
    const slow = open(crate('trooper.knight', 'raider.frost', 'pic.bunker'));
    slow.run(12, noArmor);
    expect(slow.show.settled).toBe(true);
  });

  it('keeps one, sends the others back and flies off', () => {
    const { show, run } = open(crate('trooper.frost', 'howitzer.tiger', 'brute.hive'));
    run(3);
    show.choose(0);
    const { figures, at, crate: gone } = run(4);
    expect(figures.map((f) => f.unit)).toEqual([show.prizes[0].unit]);
    expect(at[0]).toBeCloseTo(show.prizes[0].x, 1);
    expect(gone).toBeUndefined();
    expect(heard).toEqual(['land', 'open', 'leave']);
  });

  it('shows everything in its place at once to people who asked for less motion', () => {
    screenShake.set(false);
    const { show, run } = open(crate('trooper.frost', 'raider.tiger', 'brute.hive'));
    expect(run(0.02).figures).toHaveLength(3);
    show.choose(1);
    expect(run(0.02).figures).toHaveLength(1);
    screenShake.set(true);
  });

  it('can be skipped at any time', () => {
    const { show, run } = open(crate('trooper.frost', 'raider.tiger', 'brute.hive'));
    run(0.2);
    show.skip();
    expect(run(0.02).figures).toHaveLength(3);
    expect(show.settled).toBe(true);
  });
});

describe('the turntable', () => {
  const stand = () => {
    const table = new Turntable(frame);
    const run = (seconds: number, isHere: IsHere = allHere) => {
      let shot = table.act(1 / 60, isHere);
      for (let t = 1 / 60; t < seconds; t += 1 / 60) shot = table.act(1 / 60, isHere);
      return shot;
    };
    return { table, run };
  };

  it('turns a picture around to show another one', () => {
    const { table, run } = stand();
    table.show({ picture: 'pic.bunker' });
    const [{ yaw }] = run(0.5).plaques!;
    table.show({ picture: 'pic.turret' });
    expect(run(0.1).plaques!.map((p) => p.picture)).toEqual(['pic.bunker']);
    const after = run(1).plaques!;
    expect(after.map((p) => p.picture)).toEqual(['pic.turret']);
    expect(Math.abs(after[0].yaw - yaw)).toBeLessThan(0.5);
  });

  it('leaves a unit in its old look until the armor of a special skin is here', () => {
    const { table, run } = stand();
    table.show({ unit: 'trooper', finish: 'tiger' });
    expect(run(1).wipe).toBeUndefined();
    table.show({ unit: 'trooper', finish: 'knight' });
    expect(run(2, noArmor).wipe).toMatchObject({ height: 0, before: [{ finish: 'tiger' }] });
    expect(run(0.1).wipe!.height).toBeGreaterThan(0);
    expect(run(1)).toMatchObject({ figures: [{ finish: 'knight' }], wipe: undefined });
  });

  it('lets a unit run in while the picture flies off', () => {
    const { table, run } = stand();
    table.show({ picture: 'pic.bunker' });
    run(0.5);
    table.show({ unit: 'brute', finish: 'hive' });
    const between = run(0.1);
    expect([between.figures.length, between.plaques!.length]).toEqual([1, 1]);
    const { figures, plaques } = run(3);
    expect(plaques).toEqual([]);
    expect(figures).toMatchObject([{ unit: 'brute', finish: 'hive', x: 0 }]);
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
    expect(b.myLook()).toEqual(['pic.sniper']);
    expect(b.chosen('skin.trooper')).toBeNull();
    b.choose('picture', null);
    const c = await load();
    expect([c.myPicture(), c.myLook()]).toEqual([FIRST_PICTURE, []]);
  });

  it('shows the background that was chosen, and nobody else hears of it', async () => {
    fakeStorage(JSON.stringify({ owned: { 'bg.storm': 1 }, chosen: { background: 'bg.gone' } }));
    const a = await load();
    expect([a.myBackground(), a.chosen('background')]).toEqual(['rig', null]);
    a.choose('background', 'bg.orbit'); // not theirs
    expect(a.myBackground()).toBe('rig');
    a.choose('background', 'bg.storm');
    const b = await load();
    expect([b.myBackground(), b.myLook()]).toEqual(['storm', []]);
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

  it('gives another picture for one that left the game, wherever it was', async () => {
    fakeStorage(JSON.stringify({ points: 1000, opened: 1, owned: { 'pic.wolf': 5, 'brute.frost': 6 }, chosen: { picture: 'pic.wolf' }, crate: ['brute.onyx', 'pic.fox', 'sniper.onyx'] }));
    const s = await load();
    const [wolf, fox] = [idNow('pic.wolf'), idNow('pic.fox')];
    expect([s.owns(wolf), s.owns('brute.frost'), s.owns(fox), s.myPicture()]).toEqual([true, true, false, wolf]);
    expect(s.nextCrate().map((i) => i.id)).toEqual(['brute.onyx', fox, 'sniper.onyx']);
    s.takeFromCrate(fox);
    expect([s.owns(wolf), s.owns(fox), s.myPicture()]).toEqual([true, true, wolf]);
  });

  it('gives the picture of a milestone when it is reached, and never in a crate', async () => {
    const honor = ITEMS.find((i) => i.from === 'milestone')!;
    const gift = honor.id;
    const data = fakeStorage(JSON.stringify({ points: 1e6, owned: { [gift]: 1 } }));
    const s = await load();
    s.choose('picture', gift);
    expect([s.owns(gift), s.myPicture()]).toEqual([false, FIRST_PICTURE]);
    while (s.cratesWaiting()) {
      const crate = s.nextCrate();
      expect(crate.map((i) => i.from)).toEqual(crate.map(() => 'crate'));
      s.takeFromCrate(crate[0].id);
    }
    expect(ITEMS.filter((i) => !s.owns(i.id)).every((i) => i.from === 'milestone')).toBe(true);
    data['zc-milestones'] = JSON.stringify({ [honor.milestone!]: { at: 5, match: 'a' } });
    const t = await load();
    t.choose('picture', gift);
    expect([t.owns(gift), t.myPicture()]).toEqual([true, gift]);
  });

  it('says which level brings the next legendary item', async () => {
    const every = COLLECTION.legendaryEvery;
    const next = async (start: object) => {
      fakeStorage(JSON.stringify(start));
      return (await load()).legendaryLevel();
    };
    expect(await next({})).toBe(every);
    expect(await next({ opened: every - 2 })).toBe(every); // the crate that comes with it is not open yet
    expect(await next({ opened: every - 1 })).toBe(2 * every);
    expect(await next({ owned: Object.fromEntries(ITEMS.filter(isLegendary).map((i) => [i.id, 1])) })).toBeNull();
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
