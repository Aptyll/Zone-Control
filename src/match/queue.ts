/**
 * Quick match: decides who plays together, and which seats go to computers.
 *
 * The rule that shapes everything here: a computer can fill any seat, so a bad match is never needed to
 * end a wait. A new player who finds no other new player gets computers, not veterans.
 *
 * Pure functions. The server calls findSeats and then planMatches when someone joins or leaves the queue and about once a second.
 */
import { FAIR_PLAY, MODES, QUEUE, RATING, type Difficulty, type Mode } from '../config';
import { nearestLevel, type Rating } from './rating';

export interface QueuePlayer {
  id: string;
  rating: Rating;
  games: number;
  /** See fairplay.ts. */
  leavePoints: number;
  /** Players this one asked not to be partnered with again. They can still meet as opponents. */
  avoid: string[];
}

/** One player, or friends who queued together and will share a team. */
export interface Party {
  players: QueuePlayer[];
  since: number; // seconds
  /** Pressed "Start now": play at once, with computers in the empty seats. */
  startNow?: boolean;
}

export type Seat = { id: string } | { ai: Difficulty };

export interface MatchPlan {
  mode: Mode;
  /** One per player number, team by team, like MODES. */
  seats: Seat[];
  parties: Party[];
}

/** Friends are matched by their strongest member, so a veteran cannot use a beginner to meet beginners. */
const strength = (p: Party) => Math.max(...p.players.map((q) => q.rating.mu));
const isNew = (p: Party) => p.players.every((q) => q.games < QUEUE.newGames);

function windowOf(p: Party, now: number): number {
  const t = Math.min(1, Math.max(0, (now - p.since) / QUEUE.maxWait));
  return QUEUE.window.start + (QUEUE.window.end - QUEUE.window.start) * t;
}

/** Can everybody in this group share a match? */
function fits(group: Party[], window: number): boolean {
  const s = group.map(strength);
  if (Math.max(...s) - Math.min(...s) > window) return false;
  return !group.some(isNew) || group.every((p) => isNew(p) || strength(p) <= RATING.start.mu);
}

const wantsComputer = (q: QueuePlayer) => q.leavePoints >= FAIR_PLAY.computerPartnerAt;

function canPartner(a: QueuePlayer, b: QueuePlayer): boolean {
  return !a.avoid.includes(b.id) && !b.avoid.includes(a.id) && !wantsComputer(a) && !wantsComputer(b);
}

/**
 * Best way to split a group into teams, or null when it does not fit. Tries every pairing (at most 764 for
 * eight singles) and prefers, in this order: a person as partner, partners of similar skill, even teams.
 */
export function formTeams(group: Party[], mode: Mode): QueuePlayer[][] | null {
  const { teamSize, names } = MODES[mode];
  if (teamSize > 2) throw new Error('formTeams knows teams of one or two');
  const maxTeams = names.length / teamSize;
  if (group.some((p) => p.players.length > teamSize)) return null;
  const fixed = group.filter((p) => p.players.length === teamSize).map((p) => p.players);
  const singles = teamSize === 1 ? [] : group.filter((p) => p.players.length === 1).map((p) => p.players[0]);
  const everyone = group.flatMap((p) => p.players);
  const mean = everyone.reduce((a, q) => a + q.rating.mu, 0) / Math.max(1, everyone.length);

  let best: QueuePlayer[][] | null = null;
  let bestCost = Infinity;
  const cost = (teams: QueuePlayer[][]) => {
    let c = 0;
    const averages = teams.map((t) => {
      if (t.length < teamSize) c += QUEUE.alone;
      else if (t.length === 2) c += QUEUE.partnerGap * Math.abs(t[0].rating.mu - t[1].rating.mu);
      return (t.reduce((a, q) => a + q.rating.mu, 0) + (teamSize - t.length) * mean) / teamSize;
    });
    return c + QUEUE.teamGap * (Math.max(...averages) - Math.min(...averages));
  };
  const place = (left: QueuePlayer[], teams: QueuePlayer[][]) => {
    if (teams.length > maxTeams) return;
    if (!left.length) {
      const c = cost(teams);
      if (c < bestCost) [best, bestCost] = [teams, c];
      return;
    }
    const [first, ...rest] = left;
    rest.forEach((other, i) => {
      if (canPartner(first, other)) place(rest.filter((_, j) => j !== i), [...teams, [first, other]]);
    });
    place(rest, [...teams, [first]]);
  };
  place(singles, fixed);
  return best;
}

function seat(group: Party[], teams: QueuePlayer[][], mode: Mode, random: () => number): MatchPlan {
  const { teamSize, names } = MODES[mode];
  const people = teams.flat();
  const level = nearestLevel(people.reduce((a, q) => a + q.rating.mu, 0) / people.length);
  const gentle = people.some((q) => q.games < QUEUE.gentleGames);
  const all: Seat[][] = [];
  for (let t = 0; t < names.length / teamSize; t++) {
    const team = teams[t] ?? [];
    const seats: Seat[] = team.map((q) => ({ id: q.id }));
    // a beginner's computer partner is never the weak link: only enemy computers are eased
    // above Easy it is no better than they are, unlike in a match against computers: two people who play together would be worse off
    const fill: Difficulty = team.length ? (level === 'easy' ? 'normal' : level) : gentle ? 'easy' : level;
    while (seats.length < teamSize) seats.push({ ai: fill });
    all.push(seats);
  }
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return { mode, seats: all.flat(), parties: group };
}

/**
 * Matches that should start right now. Parties in none of them keep waiting.
 * Longest wait first; a match starts when it is full, or when someone in it is out of patience.
 */
export function planMatches(waiting: Party[], now: number, random: () => number): MatchPlan[] {
  const mode = QUEUE.mode;
  const size = MODES[mode].names.length;
  const plans: MatchPlan[] = [];
  let queue = [...waiting].sort((a, b) => a.since - b.since);
  const skipped = new Set<Party>();
  for (;;) {
    const anchor = queue.find((p) => !skipped.has(p));
    if (!anchor) return plans;
    const window = windowOf(anchor, now);
    let group = [anchor];
    let teams = formTeams(group, mode);
    if (!teams) throw new Error('A party is larger than a team');
    const near = queue.filter((p) => p !== anchor)
      .sort((a, b) => Math.abs(strength(a) - strength(anchor)) - Math.abs(strength(b) - strength(anchor)) || a.since - b.since);
    let count = anchor.players.length;
    for (const p of near) {
      if (count + p.players.length > size) continue;
      const bigger = [...group, p];
      if (!fits(bigger, window)) continue;
      const t = formTeams(bigger, mode);
      if (!t) continue;
      [group, teams, count] = [bigger, t, count + p.players.length];
      if (count === size) break;
    }
    if (count === size || group.some((p) => p.startNow || now - p.since >= QUEUE.maxWait)) {
      plans.push(seat(group, teams, mode, random));
      queue = queue.filter((p) => !group.includes(p));
    } else skipped.add(anchor);
  }
}

/** A running match. The server keeps `seats` and `parties` up to date: a seat whose person dropped out stays theirs. */
export interface OpenMatch extends MatchPlan {
  startedAt: number;
}

/**
 * A place in a match that is already running, taken over from computers, or null. Try this before planMatches:
 * with few people online they are rarely in the queue at the same moment, but often playing at the same time.
 * Returns the seat for each member of the party.
 */
export function findSeats(party: Party, running: OpenMatch[], now: number): { match: OpenMatch; seats: number[] } | null {
  let best: { match: OpenMatch; seats: number[] } | null = null;
  let bestScore = -Infinity;
  for (const match of running) {
    if (now - match.startedAt > QUEUE.joinWindow || !match.parties.length) continue;
    if (!fits([...match.parties, party], QUEUE.window.end)) continue;
    const { teamSize } = MODES[match.mode];
    const everyone = new Map(match.parties.flatMap((p) => p.players).map((q) => [q.id, q]));
    for (let first = 0; first < match.seats.length; first += teamSize) {
      const team = Array.from({ length: teamSize }, (_, i) => first + i);
      const free = team.filter((i) => 'ai' in match.seats[i]);
      if (free.length < party.players.length) continue;
      const partners = team.flatMap((i) => { const s = match.seats[i]; return 'id' in s ? [everyone.get(s.id)] : []; });
      if (partners.some((q) => !q || party.players.some((me) => !canPartner(me, q)))) continue;
      // a person as partner first, then the liveliest match, then the youngest
      const score = partners.length * 100 + everyone.size - (now - match.startedAt) / QUEUE.joinWindow;
      if (score > bestScore) [best, bestScore] = [{ match, seats: free.slice(0, party.players.length) }, score];
    }
  }
  return best;
}

/** For the waiting screen: seconds until this party plays at the latest. */
export const secondsLeft = (p: Party, now: number) => Math.max(0, Math.ceil(QUEUE.maxWait - (now - p.since)));
