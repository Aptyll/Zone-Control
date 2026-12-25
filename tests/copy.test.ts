import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COLLECTION, HISTORY } from '../src/config';
import type { MatchDetails, MatchRecord } from '../src/profile/record';

/** One browser. `visit` opens the game in it, and calling that again is the next visit. */
function browser(room = Infinity, data: Record<string, string> = {}) {
  const size = () => Object.entries(data).reduce((n, [k, v]) => n + k.length + v.length, 0);
  const visit = async () => {
    vi.resetModules();
    vi.stubGlobal('window', { addEventListener: () => {} });
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data[k] ?? null,
      removeItem: (k: string) => void delete data[k],
      setItem: (k: string, v: string) => {
        if (size() - (data[k]?.length ?? 0) + v.length > room) throw new Error('QuotaExceededError');
        data[k] = v;
      },
    });
    const list = await import('../src/settings/list');
    return {
      list, ...(await import('../src/profile/copy')), ...(await import('../src/profile/matches')), ...(await import('../src/profile/profile')),
      ...(await import('../src/collection/store')), keys: await import('../src/settings/keys'),
    };
  };
  return { data, visit };
}
type Game = Awaited<ReturnType<ReturnType<typeof browser>['visit']>>;

const record = (id: string, at: number, over: Partial<MatchRecord> = {}): MatchRecord => ({
  id, at, kind: 'solo', mode: 'teams', difficulty: 'easy', result: 'won', place: 1, teams: 4, clock: 1680, seconds: 1200,
  stats: { kills: 9, losses: 4, minerals: 900, crystals: 0, bunkersBuilt: 2, bunkersLost: 1, destroyed: 3, nukes: 1, score: 800, army: 60 },
  made: [40, 0, 9, 0, 0, 1], killed: [5, 0, 4, 0, 0, 0], shape: [0, 30, 60], ...over,
});
const player = (team: number) => ({ name: team ? null : 'Kim', ai: team > 0, team, outAt: team ? 90 : null, stats: record('', 0).stats, made: [1, 0, 0, 0, 0, 0], killed: [0, 0, 0, 0, 0, 0], upgrades: { weapons: 3 }, buildings: [1, 0, 0, 0, 0, 0] });
const details = (id: string): MatchDetails => ({
  id, me: 0, clock: 1680, winner: 0, players: [player(0), player(1)],
  log: { at: [0, 840, 1680], soldiers: [[1, 2, 3], [4, 0, 0]], bunkers: [[1, 1, 1], [1, 0, 0]], kills: [[0, 1, 2], [0, 0, 0]] },
  moments: [{ t: 'nuke', at: 80, player: 0, kills: 12 }, { t: 'out', at: 90, player: 1, by: 0 }],
});
const play = (g: Game, id: string, at: number, over: Partial<MatchRecord> = {}) => {
  const m = record(id, at, over);
  g.saveMatch(m, details(id));
  g.payMatch(m);
};
const load = (g: Game, text: string) => {
  const look = g.readCopy(text);
  if (typeof look === 'string') throw new Error(look);
  look.load();
  return look;
};
const worth = 200 + COLLECTION.win; // a win of 20 real minutes

beforeEach(() => vi.useRealTimers());

describe('a copy of the profile', () => {
  it('brings everything back in an empty browser', async () => {
    const old = browser(Infinity, { 'zc-mode': 'ffa', 'zc-difficulty': 'hard', 'zc-tutorial-done': '1', 'zc-tips-learned': '["rally"]' });
    const a = await old.visit();
    a.rename('Sam');
    play(a, 'a', 1000);
    play(a, 'b', 2000, { result: 'lost', place: 3 });
    a.choose('picture', 'pic.brute');
    a.list.cameraSpeed.set(1.5);
    a.list.interfaceSize.set('1.25');
    a.keys.bind('attack', 'Q');
    const { file, text } = a.makeCopy(new Date(2026, 11, 5));
    expect(file).toBe('centerfall-sam-2026-12-05.json');
    const before = { matches: a.allMatches(), details: a.matchDetails('a'), nickname: a.nickname(), since: a.playingSince(), level: a.playerLevel() };

    const fresh = browser();
    await fresh.visit();
    const b = await fresh.visit();
    expect(b.readCopy(text)).toMatchObject({ name: 'Sam', picture: 'pic.brute', level: before.level.level, matches: 2, fresh: 2 });
    expect(b.allMatches()).toEqual([]); // looking changes nothing
    load(b, text);
    const c = await fresh.visit();
    expect(c.allMatches()).toEqual(before.matches);
    expect(c.matchDetails('a')).toEqual(before.details);
    expect([c.playerName(), c.nickname(), c.playingSince(), c.playerLevel(), c.myPicture()]).toEqual(['Sam', before.nickname, before.since, before.level, 'pic.brute']);
    expect(c.list.cameraSpeed.value).toBe(1.5);
    expect(c.keys.keyFor('attack')).toBe('Q');
    expect(c.list.interfaceSize.value).toBe('auto'); // that belongs to the other screen
    expect(fresh.data).toMatchObject({ 'zc-mode': 'ffa', 'zc-difficulty': 'hard', 'zc-tutorial-done': '1', 'zc-tips-learned': '["rally"]' });
  });

  it('never takes anything away, however old it is', async () => {
    const b = browser();
    const g = await b.visit();
    g.rename('Sam');
    play(g, 'a', 1000);
    const { text } = g.makeCopy();
    play(g, 'b', 2000);
    g.list.cameraSpeed.set(2);
    const points = g.playerLevel();
    const look = load(g, text);
    load(g, text);
    expect(look.fresh).toBe(0);
    expect(g.allMatches().map((m) => m.id)).toEqual(['b', 'a']);
    expect(g.matchDetails('b')).not.toBeNull();
    expect(g.playerLevel()).toEqual(points);
    expect(g.list.cameraSpeed.value).toBe(2);
  });

  it('joins the matches and points of two computers', async () => {
    const a = await browser().visit();
    play(a, 'a1', 1000);
    play(a, 'a2', 3000);
    play(a, 'both', 2500, { kind: 'friends', result: 'left', place: 0 });
    const { text } = a.makeCopy();
    const b = await browser().visit();
    play(b, 'b1', 2000);
    play(b, 'both', 2600, { kind: 'friends' });
    load(b, text);
    expect(b.allMatches().map((m) => [m.id, m.result])).toEqual([['a2', 'won'], ['both', 'won'], ['b1', 'won'], ['a1', 'won']]);
    expect(JSON.parse(localStorage.getItem('zc-collection')!).points).toBe(4 * worth);
    // and the other way round: the match that was left here was finished there
    const back = b.makeCopy().text;
    const c = browser();
    const d = await c.visit();
    play(d, 'both', 2500, { kind: 'friends', result: 'left', place: 0 });
    load(d, back);
    expect(d.findMatch('both')?.result).toBe('won');
  });

  it('gives a crate back for an item that both computers had', async () => {
    const data = (owned: string[], points: number) => ({ points, owned: Object.fromEntries(owned.map((id) => [id, 1])), opened: owned.length, chosen: {}, crate: [], paid: {} });
    const here = browser(Infinity, { 'zc-collection': JSON.stringify(data(['x', 'y'], 500)) });
    const g = await here.visit();
    g.takeCollection(data(['y', 'z'], 400), []);
    expect(JSON.parse(here.data['zc-collection'])).toMatchObject({ points: 500, opened: 3, owned: { x: 1, y: 1, z: 1 } });
  });

  it('keeps the newest graphs when the browser has no room for all', async () => {
    const a = await browser().visit();
    for (let i = 0; i < 20; i++) play(a, `m${i}`, i);
    const { text } = a.makeCopy();
    const small = browser(20_000);
    const b = await small.visit();
    load(b, text);
    const c = await small.visit();
    expect(c.allMatches()).toHaveLength(20);
    expect(c.matchDetails('m19')).not.toBeNull();
    expect(c.matchDetails('m0')).toBeNull();
  });
});

describe('a file from somewhere else', () => {
  it('is refused when it is not a copy, or newer than the page', async () => {
    const g = await browser().visit();
    for (const text of ['', 'hello', '[]', 'null', '{"kind":"zc-profile-copy"}', '{"kind":"other","version":1}']) expect(g.readCopy(text), text).toBe('wrong');
    expect(g.readCopy('{"kind":"zc-profile-copy","version":2}')).toBe('newer');
  });

  it('cannot bring code or nonsense into the page', async () => {
    const bad = '<img src=x onerror=alert(1)>';
    const file = {
      kind: 'zc-profile-copy', version: 1, at: bad, profile: { since: 9e99, name: bad, nickname: bad },
      collection: { points: 1e300, owned: { [bad]: bad }, chosen: { picture: bad }, opened: bad },
      history: {
        matches: [
          { ...record('ok', 5), place: bad, teams: bad, clock: bad, difficulty: bad, kind: bad, shape: [bad], stats: { kills: bad }, made: bad },
          record(bad, 5), { ...record('m', 5), mode: 'constructor' }, { ...record('n', 5), result: bad }, record('ok', 6), null, bad,
        ],
        details: [
          { ...details('ok'), clock: bad, winner: bad, players: [{ ...player(0), name: bad, team: bad, outAt: bad, upgrades: { weapons: bad }, buildings: [bad] }], log: { at: [bad, 5], soldiers: bad }, moments: [{ t: bad, player: 0 }, { t: 'nuke', player: 7 }, { t: 'nuke', player: 0, at: bad, kills: bad }] },
          { ...details('x'), me: 5 }, bad,
        ],
      },
      settings: { cameraSpeed: bad, tips: 'no', hotkeys: { attack: bad, nothing: 'Q', move: 'Escape' } }, small: { 'zc-mode': 'constructor', 'zc-difficulty': bad, 'zc-tips-learned': bad, 'zc-card': bad },
    };
    const b = browser();
    const g = await b.visit();
    const look = load(g, JSON.stringify(file));
    expect(look.matches).toBe(1);
    const all = JSON.stringify([look, g.allMatches(), g.matchDetails('ok'), g.playerName(), g.nickname(), g.myPicture(), b.data['zc-settings'], b.data['zc-mode'], b.data['zc-difficulty'], b.data['zc-card'], b.data['zc-tips-learned']]);
    expect(all).not.toContain('<');
    expect(g.playerLevel().level).toBeGreaterThan(1); // and it did not run forever
    expect(g.matchDetails('ok')).toMatchObject({ clock: 0, winner: null, log: { at: [0, 5], soldiers: [[0, 0]] }, moments: [{ t: 'nuke', at: 0, player: 0, kills: 0 }] });
    expect(g.matchDetails('x')).toBeNull();
    expect(g.list.cameraSpeed.value).toBe(1);
    expect(g.keys.keyFor('attack')).toBe('A');
    expect(g.playingSince().getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('cannot hold more than the game would keep', async () => {
    const g = await browser().visit();
    const matches = Array.from({ length: HISTORY.keep + 50 }, (_, i) => record(`m${i}`, i));
    load(g, JSON.stringify({ kind: 'zc-profile-copy', version: 1, history: { matches } }));
    expect(g.allMatches()).toHaveLength(HISTORY.keep);
    expect(g.allMatches()[0].id).toBe(`m${HISTORY.keep + 49}`);
  });
});
