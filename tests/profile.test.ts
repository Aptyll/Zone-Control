import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UT } from '../src/config';
import { isListedName } from '../src/match/names';
import { teamsOf, ticks, timeTicks, valuesOf } from '../src/profile/graph';
import type { MatchDetails, MatchMoment, MatchPlayer, MatchRecord, MatchStats } from '../src/profile/record';
import { against, bestsOf, careerOf, mainSoldier } from '../src/profile/stats';
import { dayName, duration, momentText, ordinal } from '../src/profile/text';

const stats = (over: Partial<MatchStats> = {}): MatchStats => ({ kills: 0, losses: 0, minerals: 0, crystals: 0, bunkersBuilt: 0, bunkersLost: 0, destroyed: 0, nukes: 0, score: 0, army: 0, ...over });
let made = 0;
const match = (over: Partial<MatchRecord> & { stats?: MatchStats } = {}): MatchRecord => ({
  id: `m${++made}`, at: 1e12 - made * 1e6, kind: 'solo', mode: 'teams', difficulty: 'easy', result: 'won', place: 1, teams: 4, clock: 1400, seconds: 1000,
  stats: stats(), made: [0, 0, 0, 0, 0, 0], killed: [0, 0, 0, 0, 0, 0], shape: [], ...over,
});
const lost = (place: number, over: Partial<MatchRecord> = {}) => match({ result: 'lost', place, ...over });
const left = (over: Partial<MatchRecord> = {}) => match({ result: 'left', place: 0, ...over });

describe('career', () => {
  it('adds up a history, newest first', () => {
    const c = careerOf([match({ stats: stats({ kills: 10, losses: 4 }) }), match(), lost(2), match(), match(), match(), lost(4), left({ seconds: 60, stats: stats({ kills: 5 }) })]);
    expect(c).toMatchObject({ played: 8, won: 5, left: 1, seconds: 7060, kills: 15, losses: 4, places: [5, 1, 0, 1], streak: 2, bestStreak: 3 });
  });

  it('does not break a row of wins when a match was left', () => {
    expect(careerOf([match(), left(), match()]).streak).toBe(2);
    expect(careerOf([lost(2), match()])).toMatchObject({ streak: 0, bestStreak: 1 });
  });

  it('has an answer for somebody who never played', () => {
    expect(careerOf([])).toMatchObject({ played: 0, won: 0, places: [], streak: 0, bestStreak: 0 });
    expect(bestsOf([])).toEqual([]);
    expect(mainSoldier(careerOf([]).made)).toBeNull();
  });

  it('names the soldier with the most worth, not the most heads', () => {
    expect(mainSoldier([600, 0, 313, 78, 0, 9])).toBe(UT.Brute);
    expect(mainSoldier([600, 0, 100, 0, 0, 9])).toBe(UT.Trooper);
    expect(mainSoldier([0, 0, 0, 0, 0, 3])).toBeNull(); // a Howitzer is no soldier
  });

  it('counts wins against computers of one level, without the matches with people', () => {
    const all = [match(), lost(3), left(), match({ kind: 'friends' }), match({ difficulty: 'hard' }), match({ mode: 'ffa' })];
    expect(against(all, 'teams', 'easy')).toEqual({ won: 1, played: 2 });
    expect(against(all, 'ffa', 'normal')).toEqual({ won: 0, played: 0 });
  });

  it('keeps the match in which a best was reached first', () => {
    const first = match({ seconds: 900, stats: stats({ kills: 50, army: 40 }) });
    const later = match({ seconds: 1200, stats: stats({ kills: 50, army: 30 }) });
    const quick = lost(2, { seconds: 100 });
    const bests = Object.fromEntries(bestsOf([left({ stats: stats({ kills: 99 }) }), later, quick, first]).map((b) => [b.id, b.match.id]));
    expect(bests).toEqual({ kills: first.id, army: first.id, fastest: first.id, longest: later.id }); // no score at all is no best
  });
});

const player = (team: number, outAt: number | null): MatchPlayer => ({ name: null, ai: true, team, outAt, stats: stats(), made: [], killed: [], upgrades: {}, buildings: [] });
const details = (over: Partial<MatchDetails> = {}): MatchDetails => ({
  id: 'd', me: 1, clock: 100, winner: 1,
  players: [player(0, 80), player(0, 90), player(1, 60), player(1, null), player(2, 40), player(2, 30)],
  log: { at: [0, 50, 100], soldiers: [[1, 2, 0], [3, 4, 0], [5, 6, 0], [7, 8, 9], [1, 0, 0], [1, 0, 0]], bunkers: [], kills: [] }, moments: [], ...over,
});

describe('match details', () => {
  it('puts the teams in the order they finished, and the player before their partner', () => {
    expect(teamsOf(details())).toEqual([
      { players: [2, 3], own: false, outAt: null, place: 1 }, { players: [1, 0], own: true, outAt: 90, place: 2 }, { players: [4, 5], own: false, outAt: 40, place: 3 },
    ]);
  });

  it('gives no place to teams that were still in when the player left', () => {
    const d = details({ winner: null, players: [player(0, null), player(0, null), player(1, 60), player(1, null), player(2, 40), player(2, 30)] });
    expect(teamsOf(d).map((t) => [t.players[0], t.place])).toEqual([[1, null], [2, null], [4, 3]]);
  });

  it('has no winner when the last two teams fall together', () => {
    const d = details({ winner: null, players: [player(0, 90), player(0, 90), player(1, 90), player(1, 90), player(2, 40), player(2, 30)] });
    expect(teamsOf(d).map((t) => t.place)).toEqual([2, 2, 3]);
  });

  it('adds partners together', () => {
    const d = details();
    expect(valuesOf(d, teamsOf(d)[0], 'soldiers')).toEqual([12, 14, 9]);
  });

  it('uses round numbers on the axis', () => {
    expect(ticks(230)).toEqual([0, 50, 100, 150, 200, 250]);
    expect(ticks(3)).toEqual([0, 1, 2, 3]);
    expect(ticks(0)).toEqual([0, 1]);
    for (const n of [7, 12, 80, 333, 2633]) {
      const t = ticks(n);
      expect(t.at(-1)).toBeGreaterThanOrEqual(n);
      expect(t.length).toBeLessThanOrEqual(7);
    }
  });

  it('writes a few times under the graph, however long the match was', () => {
    expect(timeTicks(1477, 640)).toEqual([0, 300, 600, 900, 1200]);
    expect(timeTicks(45, 640)).toEqual([0, 10, 20, 30, 40]);
    for (const end of [30, 200, 700, 1500, 3000, 9000]) for (const room of [300, 640, 900]) {
      const t = timeTicks(end, room);
      expect(t.length, `${end} seconds in ${room} pixels`).toBeGreaterThanOrEqual(2);
      expect(t.length * 60).toBeLessThanOrEqual(room + 60);
    }
  });

  it('tells a moment from the side of the player', () => {
    const names = ['Azure', 'You', 'Crimson', 'Rose', 'Amber', 'Copper'];
    const out: MatchMoment = { t: 'out', at: 40, player: 4, by: 1 };
    const last: MatchMoment = { t: 'bunker', at: 40, player: 4, by: 1 };
    const d = details({ moments: [last, out] });
    const text = (m: MatchMoment) => momentText(d, m, names);
    expect(text(out)).toBe('You knocked Amber out');
    expect(text(last)).toBeNull(); // the line above says it
    expect(text({ t: 'bunker', at: 10, player: 1, by: 2 })).toBe('Crimson destroyed your bunker');
    expect(text({ t: 'bunker', at: 10, player: 3, by: -1 })).toBe('Rose lost a bunker');
    expect(text({ t: 'nuke', at: 10, player: 2, kills: 1 })).toBe('Crimson nuked 1 soldier');
    expect(text({ t: 'nuke', at: 10, player: 1, kills: 0 })).toBe('Your nuke killed nobody'); // it may have hit a bunker
    expect(text({ t: 'out', at: 10, player: 1, by: -1 })).toBe('You were knocked out');
  });
});

describe('words for numbers', () => {
  it('writes places', () => expect([1, 2, 3, 4, 11, 12, 13, 21, 102].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '102nd']));
  it('writes time that adds up', () => expect([20, 1800, 3600, 5400, 360_000].map(duration)).toEqual(['0 min', '30 min', '1 h', '1 h 30 min', '100 h']));
  it('writes days as people say them', () => {
    const now = new Date(2026, 11, 24, 0, 30).getTime();
    const day = (y: number, m: number, d: number) => dayName(new Date(y, m, d, 23, 50).getTime(), false, now);
    expect([day(2026, 11, 24), day(2026, 11, 23), day(2026, 11, 3), day(2025, 5, 9)]).toEqual(['Today', 'Yesterday', '3 December', '9 June 2025']);
  });
});

describe('profile', () => {
  let data: Record<string, string>;
  const load = async () => {
    vi.resetModules();
    return import('../src/profile/profile');
  };
  beforeEach(() => {
    data = {};
    vi.stubGlobal('localStorage', { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v), removeItem: (k: string) => void delete data[k] });
  });

  it('gives a new player a name that stays', async () => {
    const first = await load();
    expect(isListedName(first.playerName())).toBe(true);
    expect(first.typedName()).toBe('');
    const name = first.playerName();
    const since = first.playingSince().getTime();
    const again = await load();
    expect(again.playerName()).toBe(name);
    expect(again.playingSince().getTime()).toBe(since);
  });

  it('shows a chosen name to friends and keeps the nickname for strangers', async () => {
    const p = await load();
    const nick = p.nickname();
    p.rename('  <b>Noah</b>  the   very first of his name ');
    expect(p.playerName()).toBe('bNoahb the very');
    expect(p.nickname()).toBe(nick);
    p.rename('   ');
    expect(p.playerName()).toBe(nick);
  });

  it('keeps a nickname whose words are no longer given out', async () => {
    data['zc-profile'] = '{"since":1700000000000,"name":"","nickname":"Silver Falcon"}';
    const p = await load();
    expect(p.playerName()).toBe('Silver Falcon');
    p.rename('Sam');
    expect((await load()).nickname()).toBe('Silver Falcon');
  });

  it('always rolls another nickname', async () => {
    const p = await load();
    for (let i = 0; i < 40; i++) {
      const before = p.nickname();
      expect(p.newNickname()).not.toBe(before);
      expect(isListedName(p.nickname())).toBe(true);
    }
  });

  it('survives damaged data', async () => {
    data['zc-profile'] = '{"since":"x","name":7,"nickname":"<img>"}';
    const p = await load();
    expect(isListedName(p.playerName())).toBe(true);
    expect(p.playingSince().getTime()).toBeGreaterThan(0);
  });
});
