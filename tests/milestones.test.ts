import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MILESTONES as NEED, UT } from '../src/config';
import { MILESTONES, broughtBy, findMilestone, progress } from '../src/profile/milestones';
import type { MatchDetails, MatchRecord, MatchStats } from '../src/profile/record';
import { browser, details, record, type Game } from './profileData';

const NOTHING: MatchStats = { kills: 0, losses: 0, minerals: 0, crystals: 0, bunkersBuilt: 1, bunkersLost: 1, destroyed: 0, nukes: 0, score: 0, army: 0 };
/** A lost match on Easy in which the player did nothing, but for `stats` and `over`. */
const match = (stats: Partial<MatchStats> = {}, over: Partial<MatchRecord> = {}, id = 'm', at = 1000): MatchRecord =>
  record(id, at, { result: 'lost', place: 4, made: [30, 0, 0, 0, 0, 0], stats: { ...NOTHING, ...stats }, ...over });
const won = (over: Partial<MatchRecord> = {}, stats: Partial<MatchStats> = {}) => match(stats, { result: 'won', place: 1, ...over });
const bunkers = (...mine: number[]) => details('m', { log: { at: mine.map((_, i) => 60 * i), soldiers: [], bunkers: [mine, mine], kills: [] } });
const nuke = (player: number, kills: number) => details('m', { moments: [{ t: 'nuke', at: 9, player, kills }] });
const times = (n: number, m: MatchRecord) => Array.from({ length: n }, (_, i) => ({ ...m, id: `m${i}` }));

const brings = (id: string, matches: MatchRecord | MatchRecord[], d: MatchDetails | null = null) =>
  broughtBy([matches].flat(), () => d).some((x) => x.id === id);

beforeEach(() => vi.useRealTimers());

describe('milestones', () => {
  it('keep their ids, because browsers have saved them and pictures are tied to them. Add new ones here, never change one', () => {
    expect(MILESTONES.map((x) => x.id).sort()).toEqual([
      'all-kills', 'all-kills-2', 'all-soldiers', 'all-wreck', 'army', 'breach', 'comeback', 'expand', 'fast', 'howitzer', 'kills', 'ladder', 'match', 'matches', 'matches-2',
      'nuke', 'nuke-hit', 'streak', 'tutorial', 'win', 'win-clean', 'win-ffa', 'win-hard', 'win-normal', 'wins', 'wins-2', 'wreck',
    ]);
  });

  it('have a name, a goal and a medal each', async () => {
    await browser().visit();
    const { medal } = await import('../src/profile/medals');
    for (const x of MILESTONES) {
      expect(x.goal, x.id).toMatch(/^[A-Z].*[^.]$/);
      expect(medal(x, 40), x.id).toMatch(/<(path|circle) /);
    }
    expect(new Set(MILESTONES.map((x) => x.name)).size).toBe(MILESTONES.length);
  });

  it('start with a first match to the end, also a lost one', () => {
    expect(broughtBy([match()], () => null).map((x) => x.id)).toEqual(['match']);
    expect(broughtBy([match({}, { result: 'left' })], () => null)).toEqual([]);
  });

  it('come from what the player did in one match', () => {
    expect(brings('expand', match({ bunkersBuilt: 2 }))).toBe(true); // the first bunker counts as built
    expect(brings('breach', match({ destroyed: 1 }))).toBe(true);
    expect(brings('nuke', match({ nukes: 1 }))).toBe(true);
    expect(brings('howitzer', match({}, { made: [30, 0, 0, 0, 1, 0] }))).toBe(UT.Howitzer === 4);
    expect(brings('all-soldiers', match({}, { made: [30, 1, 1, 0, 1, 1] }))).toBe(false);
    expect(brings('all-soldiers', match({}, { made: [30, 1, 1, 1, 0, 0] }))).toBe(true);
    expect([brings('army', match({ army: NEED.army - 1 })), brings('army', match({ army: NEED.army }))]).toEqual([false, true]);
    expect([brings('kills', match({ kills: NEED.kills - 1 })), brings('kills', match({ kills: NEED.kills }))]).toEqual([false, true]);
    expect([brings('wreck', match({ destroyed: NEED.buildings - 1 })), brings('wreck', match({ destroyed: NEED.buildings }))]).toEqual([false, true]);
  });

  it('count one nuke of the player, not of somebody else', () => {
    const m = match({ nukes: 2 });
    expect(brings('nuke-hit', m, nuke(0, NEED.nukeKills))).toBe(true);
    expect(brings('nuke-hit', m, nuke(0, NEED.nukeKills - 1))).toBe(false);
    expect(brings('nuke-hit', m, nuke(1, 200))).toBe(false);
    expect(brings('nuke-hit', m, null)).toBe(false);
  });

  it('know every kind of victory', () => {
    expect(brings('win', won())).toBe(true);
    expect([brings('win-ffa', won()), brings('win-ffa', won({ mode: 'ffa' }))]).toEqual([false, true]);
    expect([brings('win-clean', won()), brings('win-clean', won({}, { bunkersLost: 0 })), brings('win-clean', match({ bunkersLost: 0 }))]).toEqual([false, true, false]);
    const level = (difficulty: 'easy' | 'normal' | 'hard', kind: 'solo' | 'friends' | 'quick' = 'solo') => ['win-normal', 'win-hard'].map((id) => brings(id, won({ difficulty, kind })));
    expect([level('easy'), level('normal'), level('hard')]).toEqual([[false, false], [true, false], [true, true]]);
    expect([level('hard', 'friends'), level('hard', 'quick')]).toEqual([[true, true], [false, false]]);
    const at = (clock: number, difficulty: 'easy' | 'hard') => brings('fast', won({ clock, difficulty }));
    expect([at(60 * NEED.fastMinutes - 1, 'hard'), at(60 * NEED.fastMinutes, 'hard'), at(60, 'easy')]).toEqual([true, false, false]);
  });

  it('call it a comeback when there was more than one bunker before, and a win in the end', () => {
    expect(brings('comeback', won(), bunkers(1, 2, 3, 1, 2, 4))).toBe(true);
    expect(brings('comeback', won(), bunkers(1, 2, 0, 0))).toBe(true); // the partner did it
    expect(brings('comeback', won(), bunkers(1, 1, 2, 3))).toBe(false);
    expect(brings('comeback', won(), bunkers(1, 1, 1))).toBe(false);
    expect(brings('comeback', match(), bunkers(1, 3, 1, 0))).toBe(false);
    expect(brings('comeback', won(), null)).toBe(false);
  });

  it('add up over all matches', () => {
    expect([brings('matches', times(NEED.matches[0] - 1, match())), brings('matches', times(NEED.matches[0], match()))]).toEqual([false, true]);
    expect(brings('matches', times(NEED.matches[1], match({}, { result: 'left' })))).toBe(false);
    expect([brings('wins', times(NEED.wins[0], won())), brings('wins-2', times(NEED.wins[1] - 1, won())), brings('wins-2', times(NEED.wins[1], won()))]).toEqual([true, false, true]);
    expect(brings('all-kills', times(10, match({ kills: NEED.allKills[0] / 10 }, { result: 'left' })))).toBe(true); // kills count, however it ended
    expect(brings('all-wreck', times(10, match({ destroyed: NEED.allBuildings / 10 })))).toBe(true);
    expect(brings('streak', [won(), won(), match(), won(), won()])).toBe(false);
    expect(brings('streak', [won(), match({}, { result: 'left' }), won(), won(), match()])).toBe(true);
    const all = (['teams', 'ffa'] as const).flatMap((mode) => (['easy', 'normal', 'hard'] as const).map((difficulty) => won({ mode, difficulty })));
    expect([brings('ladder', all), brings('ladder', all.slice(1)), brings('ladder', all.map((m) => ({ ...m, kind: 'friends' as const })))]).toEqual([true, false, false]);
  });

  it('say how far the player is', () => {
    const far = (id: string, matches: MatchRecord[], d: MatchDetails | null = null) => progress(findMilestone(id)!, matches, () => d);
    expect(far('army', [match({ army: 40 }), match({ army: 70 }), match({ army: 10 })])).toBe(70);
    expect(far('nuke-hit', [match({ nukes: 1 })], nuke(0, 33))).toBe(33);
    expect(far('streak', [won(), won(), match(), won(), won(), won()])).toBe(2); // now, not the best there ever was
    expect(far('wins', times(99, won()))).toBe(NEED.wins[0]);
    expect(far('wins', [])).toBe(0);
  });
});

describe('what the player has reached', () => {
  const ids = (g: Game) => g.reachedOnes().map((x) => x.id);
  const play = (g: Game, m: MatchRecord) => g.saveMatch(m, details(m.id));

  it('is saved with the day and the match, and told once', async () => {
    const b = browser();
    const g = await b.visit();
    const told: string[] = [];
    g.startMilestones();
    g.onMilestone((x) => told.push(x.id));
    play(g, match({ nukes: 1 }, {}, 'one', 5000));
    play(g, match({ nukes: 1, destroyed: 2 }, {}, 'two', 9000));
    expect(told).toEqual(['match', 'nuke', 'breach']);
    expect(g.milestonesOf('two').map((x) => x.id)).toEqual(['breach']);
    const next = await b.visit();
    next.startMilestones();
    expect(ids(next)).toEqual(['breach', 'nuke', 'match']); // newest first, and the harder one of a match before the easier one
    expect(next.reachedAt('nuke')).toEqual({ at: 5000, match: 'one' });
    expect([next.milestoneReached('breach'), next.milestoneReached('win'), next.reachedAt('win')]).toEqual([true, false, null]);
  });

  it('counts the matches from before there were milestones, each on its day', async () => {
    const b = browser(Infinity, { 'zc-tutorial-done': '1' });
    const old = await b.visit();
    play(old, match({}, {}, 'a', 1000));
    for (let i = 0; i < 4; i++) play(old, won({ id: `w${i}`, at: 2000 + i }));
    const g = await b.visit();
    g.startMilestones();
    expect([g.reachedAt('match'), g.reachedAt('win'), g.reachedAt('streak')]).toEqual([{ at: 1000, match: 'a' }, { at: 2000, match: 'w0' }, { at: 2002, match: 'w2' }]);
    expect(g.reachedAt('tutorial')).toEqual({ at: 0, match: '' }); // nobody knows when
    expect(ids(g).at(-1)).toBe('tutorial');
  });

  it('counts them again for a goal that is new or changed, and when a tab with an older version saved a match', async () => {
    const b = browser();
    const g = await b.visit();
    g.startMilestones();
    play(g, match({ nukes: 1 }, {}, 'a', 1000));
    const [stored, stamp] = ['zc-milestones', 'zc-milestones-checked'].map((k) => JSON.parse(b.data[k]));
    delete stored.nuke;
    b.data['zc-milestones'] = JSON.stringify(stored);
    const same = await b.visit();
    same.startMilestones();
    expect(same.milestoneReached('nuke')).toBe(false); // it does not read everything at every start
    b.data['zc-milestones-checked'] = JSON.stringify(stamp.filter((x: string) => x !== findMilestone('nuke')!.goal));
    const g2 = await b.visit();
    g2.startMilestones();
    expect(g2.reachedAt('nuke')).toEqual({ at: 1000, match: 'a' });
    play(await b.visit(), won({ id: 'b', at: 2000 })); // no startMilestones there, like before there were milestones
    const g3 = await b.visit();
    g3.startMilestones();
    expect(g3.reachedAt('win')).toEqual({ at: 2000, match: 'b' });
  });

  it('stays when the match is gone, and comes with a match that was left first and finished later', async () => {
    const b = browser();
    const g = await b.visit();
    g.startMilestones();
    play(g, match({}, { kind: 'friends', result: 'left' }, 'x', 1000));
    expect(ids(g)).toEqual([]);
    play(g, won({ id: 'x', at: 2000, kind: 'friends' }));
    expect(ids(g)).toEqual(['win', 'match']);
    delete b.data['zc-matches'];
    const later = await b.visit();
    later.startMilestones();
    expect(ids(later)).toEqual(['win', 'match']);
  });

  it('travels with a copy of the profile: the earlier day counts, and two halves can make a whole', async () => {
    const half = NEED.wins[0] / 2;
    const a = await browser().visit();
    a.startMilestones();
    for (let i = 0; i < half; i++) play(a, won({ id: `a${i}`, at: 1000 + i }));
    const { text } = a.makeCopy();
    const b = browser();
    const g = await b.visit();
    g.startMilestones();
    for (let i = 0; i < half; i++) play(g, won({ id: `b${i}`, at: 5000 + i }));
    expect(g.milestoneReached('wins')).toBe(false);
    const look = g.readCopy(text);
    if (typeof look === 'string') throw new Error(look);
    look.load();
    expect(g.reachedAt('win')).toEqual({ at: 1000, match: 'a0' });
    expect(g.reachedAt('wins')).toEqual({ at: 5000 + half - 1, match: `b${half - 1}` });
  });

  it('survives damaged data, and keeps what a newer version of the game added', async () => {
    const b = browser(Infinity, { 'zc-milestones': JSON.stringify({ win: { at: 'x', match: '<img>' }, 'from-the-future': { at: 7, match: 'm' }, '<b>': { at: 1 }, match: null }) });
    const g = await b.visit();
    g.startMilestones();
    expect(g.reachedAt('win')).toEqual({ at: 0, match: '' });
    expect(g.reachedAt('<b>')).toBeNull();
    play(g, match({ nukes: 1 }));
    expect(Object.keys(JSON.parse(b.data['zc-milestones'])).sort()).toEqual(['from-the-future', 'match', 'nuke', 'win']);
  });

  it('looks through a full history quickly', async () => {
    const b = browser(Infinity, { 'zc-matches': JSON.stringify(Array.from({ length: 1000 }, (_, i) => match({ kills: 1 }, {}, `m${i}`, 2_000_000 - i))) });
    const g = await b.visit();
    const start = performance.now();
    g.startMilestones();
    expect(performance.now() - start).toBeLessThan(1000);
    expect(g.reachedAt('matches')).toMatchObject({ match: `m${1000 - NEED.matches[0]}` });
  });
});
