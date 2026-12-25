import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GAME_SPEED, HISTORY, SIM_HZ, ST, UT } from '../src/config';
import type { Game } from '../src/game';
import type { MatchRecord } from '../src/profile/record';
import { MatchLog } from '../src/sim/matchLog';
import { World } from '../src/sim/world';

/** localStorage with room for `room` characters. */
function fakeStorage(room = Infinity, start: Record<string, string> = {}) {
  const data: Record<string, string> = { ...start };
  const size = () => Object.entries(data).reduce((n, [k, v]) => n + k.length + v.length, 0);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data[k] ?? null,
    removeItem: (k: string) => void delete data[k],
    setItem: (k: string, v: string) => {
      if (size() - (data[k]?.length ?? 0) + v.length > room) throw new Error('QuotaExceededError');
      data[k] = v;
    },
  });
  return data;
}

const heard: Record<string, Array<(e: unknown) => void>> = {};
beforeEach(() => {
  vi.resetModules();
  for (const k of Object.keys(heard)) delete heard[k];
  vi.stubGlobal('window', { addEventListener: (type: string, f: (e: unknown) => void) => (heard[type] ??= []).push(f) });
});

const load = async () => ({
  ...(await import('../src/profile/matches')), ...(await import('../src/profile/record')), ...(await import('../src/profile/recorder')),
});
const match = (over: { mode?: 'teams' | 'ffa' } = {}) => new World({ seed: 3, humanPlayer: true, mode: over.mode ?? 'teams' });
const run = (w: World, seconds: number) => {
  for (let i = 0; i < seconds * SIM_HZ; i++) w.step();
};
/** Knocks a player out: `by` destroys the last bunker. */
const fell = (w: World, player: number, by: number) => {
  for (const s of w.structures) if (s.alive && s.owner === player && s.type === ST.Bunker) w.destroyStruct(s, by);
  w.step();
};

describe('match log', () => {
  it('takes no more room for a long match than for a short one', () => {
    const w = match();
    const log = new MatchLog(8);
    for (let t = 1; t <= 3 * 3600 * SIM_HZ; t++) log.sample(t, w.players);
    expect(log.at.length).toBeLessThan(HISTORY.maxSamples);
    expect(log.at.length).toBeGreaterThanOrEqual(HISTORY.maxSamples / 2 - 1);
    for (const lists of [log.soldiers, log.bunkers, log.kills]) for (const l of lists) expect(l).toHaveLength(log.at.length);
    const gaps = new Set(log.at.slice(1).map((t, i) => t - log.at[i]));
    expect(gaps.size).toBe(1);
  });

  it('never changes how a match plays out', () => {
    const [a, b] = [match(), match()];
    b.log.sample = () => {};
    run(a, 20);
    run(b, 20);
    expect(a.checksum()).toBe(b.checksum());
    expect(a.log.at).toHaveLength(20 / HISTORY.sampleEvery);
  });
});

describe('a match record', () => {
  const info = { id: 'm1', at: 1000, kind: 'solo' as const, difficulty: 'easy' as const, names: Array<null>(8).fill(null) };

  it('knows when the match is decided for the player, and which place that was', async () => {
    fakeStorage();
    const { outcome, recordOf } = await load();
    const w = match();
    run(w, 30);
    expect(outcome(w, 0)).toBeNull();
    fell(w, 4, 2);
    fell(w, 5, 2);
    fell(w, 0, 3);
    expect(outcome(w, 0)).toBeNull(); // the partner fights on
    fell(w, 1, 3);
    expect(outcome(w, 0)).toBe('lost');
    expect(w.winner).toBe(-1);
    const m = recordOf(w, 0, { ...info, result: 'lost' });
    expect([m.place, m.teams]).toEqual([3, 4]);
    fell(w, 6, 2);
    fell(w, 7, 2);
    expect(outcome(w, 2)).toBe('won');
    expect(recordOf(w, 3, { ...info, result: 'won' }).place).toBe(1);
  });

  it('counts units by type, and keeps the graph up to the last moment', async () => {
    fakeStorage();
    const { recordOf, detailsOf } = await load();
    const w = match({ mode: 'ffa' });
    run(w, 63);
    const foe = w.spawnUnit(1, UT.Brute, 100, 100)!;
    w.killUnit(foe, 0);
    w.detonate(0, 100, 100);
    fell(w, 2, 0);
    const m = recordOf(w, 0, { ...info, result: 'left' });
    const d = detailsOf(w, 0, { ...info, result: 'left' });
    expect(m.place).toBe(0);
    expect(m.killed[UT.Brute]).toBe(1);
    expect(m.made[UT.Trooper]).toBe(w.players[0].stats.unitsSpawned);
    expect(m.stats.army).toBeGreaterThan(20);
    expect(m.shape).toHaveLength(HISTORY.shapePoints);
    expect(m.shape[0]).toBe(0);
    expect(m.shape.at(-1)).toBe(w.players[0].supplyUsed);
    expect(m.seconds).toBe(Math.round(m.clock / GAME_SPEED));
    expect(d.log.at.at(-1)).toBeCloseTo(d.clock, 1);
    expect(d.log.soldiers[2].at(-1)).toBe(0);
    expect(Math.abs(d.players[2].outAt! - w.time)).toBeLessThan(0.1);
    expect(d.players[1].outAt).toBeNull();
    expect(d.moments.map((x) => x.t)).toEqual(['nuke', 'bunker', 'out']);
    expect(d.players.map((p) => p.ai)).toEqual([false, true, true, true]);
    expect(d.players[0].buildings[ST.Bunker]).toBe(1);
  });

  it('spreads a list evenly', async () => {
    fakeStorage();
    const { evenly } = await load();
    expect(evenly([10, 20], [10, 40], 20, 5)).toEqual([0, 5, 10, 25, 40]);
    expect(evenly([0, 0], [3, 7], 0, 3)).toHaveLength(3);
  });
});

const fake = (id: string, over: Partial<MatchRecord> = {}): MatchRecord => ({
  id, at: 1, kind: 'solo', mode: 'teams', difficulty: 'easy', result: 'won', place: 1, teams: 4, clock: 600, seconds: 429,
  stats: { kills: 1, losses: 1, minerals: 1, crystals: 0, bunkersBuilt: 1, bunkersLost: 0, destroyed: 0, nukes: 0, score: 1, army: 1 },
  made: [1, 0, 0, 0, 0, 1], killed: [0, 0, 0, 0, 0, 0], shape: [0, 1], ...over,
});
type Details = Parameters<Awaited<ReturnType<typeof load>>['saveDetails']>[0];
const fakeDetails = (id: string, size = 10) => ({ id, me: 0, players: [{}], filler: 'x'.repeat(size) }) as unknown as Details;

describe('match history', () => {
  it('remembers matches between visits, newest first', async () => {
    fakeStorage();
    const a = await load();
    const seen: string[] = [];
    a.onMatchSaved((m) => seen.push(m.id));
    a.saveMatch(fake('a'), fakeDetails('a'));
    a.saveMatch(fake('b'), fakeDetails('b'));
    vi.resetModules();
    const b = await load();
    expect(b.allMatches().map((m) => m.id)).toEqual(['b', 'a']);
    expect(b.matchDetails('a')?.id).toBe('a');
    expect(b.matchDetails('zzz')).toBeNull();
    expect(seen).toEqual(['a', 'b']);
  });

  it('counts a match once when somebody comes back to finish it', async () => {
    fakeStorage();
    const { allMatches, saveMatch } = await load();
    saveMatch(fake('a', { result: 'left', place: 0 }), fakeDetails('a'));
    saveMatch(fake('a'), fakeDetails('a'));
    expect(allMatches().map((m) => m.result)).toEqual(['won']);
  });

  it('drops the oldest graphs, then the oldest matches', async () => {
    const data = fakeStorage();
    const { allMatches, matchDetails, saveMatch } = await load();
    for (let i = 0; i < HISTORY.keep + 3; i++) saveMatch(fake(`m${i}`), fakeDetails(`m${i}`));
    expect(allMatches()).toHaveLength(HISTORY.keep);
    expect(allMatches()[0].id).toBe(`m${HISTORY.keep + 2}`);
    expect(Object.keys(data).filter((k) => k.startsWith('zc-details-'))).toHaveLength(HISTORY.keepDetails);
    expect(matchDetails(`m${HISTORY.keep + 2}`)).not.toBeNull();
  });

  it('makes room when the browser has none left', async () => {
    const data = fakeStorage(4000);
    const { allMatches, matchDetails, saveMatch } = await load();
    for (let i = 0; i < 6; i++) saveMatch(fake(`m${i}`), fakeDetails(`m${i}`, 800));
    expect(allMatches()).toHaveLength(6);
    expect(JSON.parse(data['zc-matches'])).toHaveLength(6);
    expect(matchDetails('m0')).toBeNull();
    expect(matchDetails('m5')).not.toBeNull();
  });

  it('survives damaged data and fills in what an older version did not save', async () => {
    fakeStorage(Infinity, { 'zc-matches': JSON.stringify([{ id: 'old', at: 5, mode: 'ffa', result: 'won', stats: { kills: 4 } }, { id: 7 }, null, 'x']) });
    const { allMatches } = await load();
    expect(allMatches()).toHaveLength(1);
    expect(allMatches()[0]).toMatchObject({ id: 'old', kind: 'solo', stats: { kills: 4, losses: 0 }, made: [0, 0, 0, 0, 0, 0] });
    vi.resetModules();
    fakeStorage(Infinity, { 'zc-matches': '{oops' });
    expect((await load()).allMatches()).toEqual([]);
  });

  it('works without any storage, and does not lose what another tab saved', async () => {
    vi.stubGlobal('localStorage', undefined);
    const a = await load();
    a.saveMatch(fake('a'), fakeDetails('a'));
    expect(a.allMatches()).toHaveLength(1);
    vi.resetModules();
    const data = fakeStorage();
    const b = await load();
    b.saveMatch(fake('b'), fakeDetails('b'));
    data['zc-matches'] = JSON.stringify([fake('other-tab'), fake('b')]);
    b.saveMatch(fake('c'), fakeDetails('c'));
    expect(b.allMatches().map((m) => m.id)).toEqual(['c', 'other-tab', 'b']);
    let told = 0;
    b.onMatchesChange(() => told++);
    data['zc-matches'] = '[]';
    heard.storage.at(-1)!({ key: 'zc-matches' });
    expect([told, b.allMatches().length]).toEqual([1, 0]);
  });
});

describe('recorder', () => {
  const setup = async (w = match()) => {
    fakeStorage();
    const m = await load();
    const game = { world: w, playing: true, online: null, scenario: null, human: 0, options: { difficulty: 'easy', mode: 'teams' } } as unknown as Game & { world: World };
    const recorder = new m.MatchRecorder(game);
    recorder.update();
    return { ...m, game, recorder };
  };

  it('saves a lost match once, and its details again when the others have finished', async () => {
    const { game, recorder, allMatches, matchDetails } = await setup();
    const w = game.world;
    run(w, 10);
    fell(w, 0, 2);
    fell(w, 1, 2);
    recorder.update();
    expect(allMatches().map((m) => [m.result, m.place])).toEqual([['lost', 4]]);
    const { id } = allMatches()[0];
    expect(recorder.id).toBe(id);
    expect(matchDetails(id)?.winner).toBeNull();
    run(w, 5);
    for (const p of [4, 5, 6, 7]) fell(w, p, 2);
    recorder.update();
    game.playing = false;
    recorder.update();
    expect(allMatches()).toHaveLength(1);
    expect(matchDetails(id)?.winner).toBe(1);
    expect(allMatches()[0].clock).toBeLessThan(matchDetails(id)!.clock);
  });

  it('notes a match the player quits, but not a wrong click', async () => {
    const { game, recorder, allMatches } = await setup();
    run(game.world, HISTORY.minSeconds - 5);
    game.world = match();
    recorder.update();
    expect(allMatches()).toHaveLength(0);
    run(game.world, HISTORY.minSeconds + 1);
    game.playing = false;
    recorder.update();
    recorder.update();
    expect(allMatches().map((m) => m.result)).toEqual(['left']);
  });

  it('notes a match when the page closes in the middle of it', async () => {
    const { game, allMatches } = await setup();
    run(game.world, HISTORY.minSeconds + 1);
    heard.pagehide[0]({});
    expect(allMatches().map((m) => m.result)).toEqual(['left']);
  });

  it('leaves the tutorial and test links out', async () => {
    const { game, recorder, allMatches } = await setup();
    game.scenario = {} as Game['scenario'];
    game.world = match();
    recorder.update();
    fell(game.world, 0, 2);
    fell(game.world, 1, 2);
    recorder.update();
    game.scenario = null;
    game.options.fixedCorners = true;
    game.world = match();
    recorder.update();
    fell(game.world, 0, 2);
    fell(game.world, 1, 2);
    recorder.update();
    expect(allMatches()).toHaveLength(0);
  });

  it('knows an online match again after it was replayed to catch up', async () => {
    const { game, recorder, allMatches } = await setup();
    const online = (w: World) => Object.assign(game, { world: w, human: 2, online: { setup: { seed: 99, difficulty: 'hard' }, seat: 2, quick: true, sim: { names: [null, null, 'Ana', 'Bo', null, null, null, null] } } });
    online(match());
    recorder.update();
    run(game.world, HISTORY.minSeconds + 1);
    online(match()); // the same match from the start
    recorder.update();
    expect(allMatches()).toHaveLength(0);
    for (const p of [0, 1, 4, 5, 6, 7]) fell(game.world, p, 2);
    recorder.update();
    expect(allMatches().map((m) => [m.kind, m.difficulty, m.result])).toEqual([['quick', 'hard', 'won']]);
  });
});
