import { describe, expect, it } from 'vitest';
import { FAIR_PLAY, MODES, QUEUE, RATING } from '../src/config';
import { readCard, signCard, type PlayerCard } from '../src/match/card';
import { cleanChat } from '../src/match/chat';
import { nextLeavePoints, rateMatch, seatControl, walkedOut } from '../src/match/fairplay';
import { isListedName, randomName, shortName } from '../src/match/names';
import { findSeats, formTeams, planMatches, type OpenMatch, type MatchPlan, type Party, type QueuePlayer } from '../src/match/queue';
import { aiRating, nearestLevel, placesFrom, rate, startRating, winChances } from '../src/match/rating';
import { cleanName } from '../src/net/protocol';
import { Rng } from '../src/sim/rng';

const rng = new Rng(7);
const random = () => rng.next();
let n = 0;
const player = (mu = 25, over: Partial<QueuePlayer> = {}): QueuePlayer =>
  ({ id: `p${n++}`, rating: { mu, sigma: 2 }, games: 50, leavePoints: 0, avoid: [], ...over });
const solo = (p: QueuePlayer, since = 0): Party => ({ players: [p], since });
const teamOf = (m: MatchPlan, id: string) => {
  const i = m.seats.findIndex((s) => 'id' in s && s.id === id);
  return i < 0 ? -1 : Math.floor(i / 2);
};
const people = (m: MatchPlan) => m.seats.filter((s) => 'id' in s).length;

describe('quick match', () => {
  it('starts at once with eight people, and nobody is lost or doubled', () => {
    const q = Array.from({ length: 19 }, () => solo(player()));
    const plans = planMatches(q, 1, random);
    expect(plans.map(people)).toEqual([8, 8]);
    const ids = plans.flatMap((m) => m.seats.flatMap((s) => ('id' in s ? [s.id] : [])));
    expect(new Set(ids).size).toBe(16);
  });

  it('waits for people, then fills up with computers', () => {
    const q = [solo(player()), solo(player(), 20)];
    expect(planMatches(q, QUEUE.maxWait - 1, random)).toEqual([]);
    const [m] = planMatches(q, QUEUE.maxWait, random);
    expect(m.seats).toHaveLength(MODES.teams.names.length);
    expect(people(m)).toBe(2);
    expect(teamOf(m, q[0].players[0].id)).toBe(teamOf(m, q[1].players[0].id)); // two people are partners
  });

  it('starts right away for someone who does not want to wait', () => {
    const [m] = planMatches([{ ...solo(player()), startNow: true }], 0, random);
    expect(people(m)).toBe(1);
  });

  it('never puts a new player with a veteran, however long they wait', () => {
    const fresh = solo(player(25, { games: 0 }));
    const vet = solo(player(29));
    const plans = planMatches([fresh, vet], 1000, random);
    expect(plans.map(people)).toEqual([1, 1]);
    const mine = plans.find((m) => teamOf(m, fresh.players[0].id) >= 0)!;
    const t = teamOf(mine, fresh.players[0].id);
    mine.seats.forEach((s, i) => {
      if ('ai' in s) expect(s.ai).toBe(Math.floor(i / 2) === t ? 'normal' : 'easy');
    });
  });

  it('matches a veteran by their own skill when they bring a new friend', () => {
    const duo: Party = { players: [player(40), player(25, { games: 0 })], since: 0 };
    const plans = planMatches([duo, solo(player(25, { games: 0 })), solo(player(25))], 1000, random);
    expect(plans.map(people).sort()).toEqual([2, 2]);
  });

  it('keeps friends together and seats partners of similar skill', () => {
    const duo: Party = { players: [player(24), player(26)], since: 0 };
    const [a, b, c, d] = [22, 22, 27, 27].map((mu) => player(mu));
    const teams = formTeams([duo, ...[a, c, b, d].map((p) => solo(p))], 'teams')!;
    const has = (x: QueuePlayer, y: QueuePlayer) => teams.some((t) => t.includes(x) && t.includes(y));
    expect(has(duo.players[0], duo.players[1]) && has(a, b) && has(c, d)).toBe(true);
  });

  it('respects "not my partner again", but they can still be opponents', () => {
    const a = player();
    const b = player(25, { avoid: [a.id] });
    const [m] = planMatches([solo(a), solo(b)], 100, random);
    expect(people(m)).toBe(2);
    expect(teamOf(m, a.id)).not.toBe(teamOf(m, b.id));
  });

  it('gives a repeat leaver a computer partner, and still fits everyone in', () => {
    const leaver = player(25, { leavePoints: FAIR_PLAY.computerPartnerAt });
    const q = [solo(leaver), ...Array.from({ length: 7 }, () => solo(player()))];
    for (const m of planMatches(q, 100, random)) {
      const t = teamOf(m, leaver.id);
      if (t >= 0) expect(m.seats.slice(t * 2, t * 2 + 2).filter((s) => 'id' in s)).toHaveLength(1);
    }
    expect(planMatches(q, 100, random).reduce((a, m) => a + people(m), 0)).toBe(8);
  });
});

describe('joining a running match', () => {
  const start = (...ps: QueuePlayer[]): OpenMatch => ({ ...planMatches(ps.map((p) => solo(p)), QUEUE.maxWait, random)[0], startedAt: 100 });

  it('seats a person next to someone who has a computer partner', () => {
    const a = player();
    const m = start(a);
    const got = findSeats(solo(player()), [m], 200)!;
    expect('ai' in m.seats[got.seats[0]]).toBe(true);
    expect(Math.floor(got.seats[0] / 2)).toBe(teamOf(m, a.id));
  });

  it('takes a whole computer team for friends, and for someone the player avoids', () => {
    const a = player();
    const m = start(a);
    const duo = findSeats({ players: [player(), player()], since: 0 }, [m], 200)!;
    expect(new Set(duo.seats.map((s) => Math.floor(s / 2))).size).toBe(1);
    const other = findSeats(solo(player(25, { avoid: [a.id] })), [m], 200)!;
    for (const s of [duo.seats[0], other.seats[0]]) expect(Math.floor(s / 2)).not.toBe(teamOf(m, a.id));
  });

  it('is closed to a full match, an old one, and players of the wrong strength', () => {
    const full = start(...Array.from({ length: 8 }, () => player()));
    expect(findSeats(solo(player()), [full], 200)).toBeNull();
    const m = start(player(25, { games: 0 }));
    expect(findSeats(solo(player()), [m], 101 + QUEUE.joinWindow)).toBeNull();
    expect(findSeats(solo(player(31)), [m], 200)).toBeNull();
    expect(findSeats(solo(player(23)), [m], 200)).not.toBeNull();
  });

  it('keeps the seat of someone who dropped out', () => {
    const a = player();
    const m = start(a);
    const seats = m.seats.map((s, i) => (Math.floor(i / 2) === teamOf(m, a.id) ? s : { id: 'x' }));
    const got = findSeats(solo(player()), [{ ...m, seats }], 200)!;
    expect(got.seats).toEqual([m.seats.findIndex((s, i) => 'ai' in s && Math.floor(i / 2) === teamOf(m, a.id))]);
  });
});

describe('rating', () => {
  it('moves winners up and losers down, and keeps the total steady', () => {
    const before = [0, 1, 2, 3].map(() => [startRating(), startRating()]);
    const after = rate(before, [1, 2, 3, 4]).map((t) => t[0].mu);
    expect(after[0]).toBeGreaterThan(25);
    expect(after[3]).toBeLessThan(25);
    expect([...after].sort((a, b) => b - a)).toEqual(after);
    expect(after.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6);
    for (const t of rate(before, [1, 2, 3, 4])) expect(t[0].sigma).toBeLessThan(RATING.start.sigma);
  });

  it('changes nothing for equal teams that tie, and chances add up to one', () => {
    const t = [0, 1, 2, 3].map(() => [startRating(), startRating()]);
    for (const r of rate(t, [1, 1, 1, 1])) expect(r[0].mu).toBeCloseTo(25, 6);
    expect(winChances(t)).toEqual([0.25, 0.25, 0.25, 0.25]);
  });

  it('finds out who is good', () => {
    const skill = [10, 18, 22, 25, 25, 28, 32, 40];
    let now = skill.map(startRating);
    for (let g = 0; g < 300; g++) {
      const order = skill.map((_, i) => ({ i, k: random() })).sort((a, b) => a.k - b.k).map((o) => o.i);
      const teams = [0, 1, 2, 3].map((t) => [order[t * 2], order[t * 2 + 1]]);
      const score = teams.map((t) => skill[t[0]] + skill[t[1]] + (random() + random() - 1) * 12);
      const res = rate(teams.map((t) => t.map((i) => now[i])), score.map((s) => 1 + score.filter((q) => q > s).length));
      now = now.slice();
      teams.forEach((t, k) => t.forEach((i, m) => { now[i] = res[k][m]; }));
    }
    const mu = now.map((r) => r.mu);
    expect(mu[0]).toBeLessThan(mu[2]);
    expect(mu[2]).toBeLessThan(mu[5]);
    expect(mu[5]).toBeLessThan(mu[7]);
  });

  it('sends a newcomer who won the gentle matches to Normal computers, not straight to Hard ones', () => {
    let me = startRating();
    for (let g = 0; g < QUEUE.gentleGames; g++) {
      const enemies = [0, 1, 2].map(() => [aiRating('easy'), aiRating('easy')]);
      me = rate([[me, aiRating('normal')], ...enemies], [1, 2, 3, 4])[0][0];
    }
    expect(nearestLevel(me.mu)).toBe('normal');
  });

  it('reads places from the order teams fell in', () => {
    expect(placesFrom([900, null, 400, 900])).toEqual([2, 1, 4, 2]);
  });
});

describe('fair play', () => {
  it('hands the seat to the computer and back', () => {
    const here = { goneSince: null, quit: false, lastInput: 100 };
    expect(seatControl(here, 110)).toBe('person');
    expect(seatControl(here, 100 + FAIR_PLAY.idleWarn)).toBe('ask-still-there');
    expect(seatControl(here, 100 + FAIR_PLAY.idleOut)).toBe('computer');
    expect(seatControl({ ...here, goneSince: 110 }, 112)).toBe('person');
    expect(seatControl({ ...here, goneSince: 110 }, 110 + FAIR_PLAY.dropGrace)).toBe('computer');
    expect(seatControl({ ...here, goneSince: 110, quit: true }, 110)).toBe('computer');
  });

  it('only counts walking out on other people', () => {
    expect(walkedOut(100, 1000, true)).toBe(true);
    expect(walkedOut(100, 1000, false)).toBe(false);
    expect(walkedOut(null, 1000, true)).toBe(false);
    expect(walkedOut(950, 1000, true)).toBe(false);
  });

  it('forgives one bad match but not a habit', () => {
    const once = nextLeavePoints(0, true);
    expect(once).toBeLessThan(FAIR_PLAY.computerPartnerAt);
    expect(nextLeavePoints(once, true)).toBeGreaterThanOrEqual(FAIR_PLAY.computerPartnerAt);
    expect(nextLeavePoints(nextLeavePoints(once, false), false)).toBe(0);
  });

  it('protects whoever was left behind, and the leaver gains nothing', () => {
    const team = (place: number, left = false) =>
      ({ place, members: [{ rating: startRating(), left: false }, { rating: startRating(), left }] });
    const lost = rateMatch([team(1), team(2), team(3), team(4, true)]);
    expect(lost[3][0]).toEqual(startRating());
    expect(lost[3][1].mu).toBeLessThan(25);
    const won = rateMatch([team(1, true), team(2), team(3), team(4)]);
    expect(won[0][0].mu).toBeGreaterThan(25);
    expect(won[0][1].mu).toBeLessThanOrEqual(25);
  });

  it('makes names from the lists only', () => {
    for (let i = 0; i < 50; i++) expect(isListedName(randomName(random))).toBe(true);
    expect(isListedName('Lucky Loser')).toBe(false);
  });

  it('shortens its own names, but none that somebody typed', () => {
    expect(['Electric Voyager', 'Silver Falcon', 'Sam', 'Mad Max', 'Aqua'].map(shortName)).toEqual(['Voyager', 'Falcon', 'Sam', 'Mad Max', 'Aqua']);
  });

  it('makes no name that is cut off or an insult, and none with an animal, but whoever has one keeps it', () => {
    const every = new Set<string>();
    for (let a = 0; a < 100; a++) {
      for (let b = 0; b < 100; b++) {
        const rolls = [a / 100, b / 100];
        every.add(randomName(() => rolls.shift()!));
      }
    }
    expect([...every].filter((name) => cleanName(name) !== name || cleanChat(name) !== name)).toEqual([]);
    for (const old of ['Silver Falcon', 'Calm Otter', 'Amber Pilot']) {
      expect(every.has(old)).toBe(false);
      expect(isListedName(old)).toBe(true);
    }
  });
});

describe('player card', () => {
  const card: PlayerCard = { id: 'abc', rating: { mu: 27.5, sigma: 4 }, games: 9, leavePoints: 1, avoid: [], reports: 0, quiet: 0, issued: 1000 };
  it('survives a round trip and rejects edits, other keys, old cards and junk', async () => {
    const text = await signCard(card, 'secret');
    expect(await readCard(text, 'secret', 2000, 5000)).toEqual(card);
    expect(await readCard(text, 'other', 2000, 5000)).toBeNull();
    expect(await readCard(text, 'secret', 9000, 5000)).toBeNull();
    const forged = (await signCard({ ...card, games: 0 }, 'mine')).split('.')[0] + '.' + text.split('.')[1];
    expect(await readCard(forged, 'secret', 2000, 5000)).toBeNull();
    expect(await readCard('junk', 'secret', 2000, 5000)).toBeNull();
  });
});
