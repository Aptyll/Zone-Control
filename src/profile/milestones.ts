import { MILESTONES as NEED, MODES, RING_SPAWN, UT, type Difficulty, type Mode } from '../config';
import type { MatchDetails, MatchRecord } from './record';
import { against, streakOf } from './stats';

/**
 * Milestones: things a player does for the first time, does well, or does often. They bring a medal, and some also a
 * profile picture (collection/catalog.ts says which). This file says what there is and when it is reached, and works
 * without a browser. reached.ts remembers what the player has.
 *
 * Ids are saved in players' browsers and named by the collection: never rename one or use it for something else.
 */

export type Metal = 'bronze' | 'steel' | 'gold';

export interface Milestone {
  id: string;
  name: string;
  /** What to do. It makes sense on its own, for example under a locked picture. No full stop. */
  goal: string;
  metal: Metal;
  /** How much it takes, or 1 for something that is done or not. */
  need: number;
  /** What a single match counts for it. The best match is what matters. */
  inMatch?(m: MatchRecord, details: Details): number;
  /** What all these matches count for it together, newest first. */
  inAll?(matches: readonly MatchRecord[]): number;
}

/** Gets the details of a match, or null when it is too old to have them. A function, because reading them takes time. */
type Details = () => MatchDetails | null;

const yes = (b: boolean): number => (b ? 1 : 0);
const number = (n: number): string => n.toLocaleString('en-US');
const won = (m: MatchRecord): boolean => m.result === 'won';
/** Against computers of this level. Strangers bring their own. */
const wonAt = (m: MatchRecord, ...levels: Difficulty[]): boolean => won(m) && m.kind !== 'quick' && levels.includes(m.difficulty);

/** The kills of the player's best nuke. */
const bestNuke = (d: MatchDetails | null): number => Math.max(0, ...(d?.moments ?? []).map((o) => (o.t === 'nuke' && o.player === d!.me ? o.kills : 0)));

/** The player had more than one bunker, and then one or none. */
function nearlyOut(d: MatchDetails | null): boolean {
  const mine = d?.log.bunkers[d.me] ?? [];
  const grown = mine.findIndex((n) => n > 1);
  return grown >= 0 && mine.slice(grown).some((n) => n < 2);
}

const finished = (all: readonly MatchRecord[]): number => all.filter((m) => m.result !== 'left').length;
const wins = (all: readonly MatchRecord[]): number => all.filter(won).length;
const kills = (all: readonly MatchRecord[]): number => all.reduce((n, m) => n + m.stats.kills, 0);
const LADDER = (Object.keys(MODES) as Mode[]).flatMap((mode) => (['easy', 'normal', 'hard'] as const).map((level) => ({ mode, level })));

/** In the order they are shown. */
export const MILESTONE_GROUPS: ReadonlyArray<{ title: string; list: readonly Milestone[] }> = [
  {
    title: 'First steps',
    list: [
      { id: 'tutorial', name: 'Basic training', goal: 'Finish the tutorial', metal: 'bronze', need: 1 }, // the one that no match brings
      { id: 'match', name: 'First match', goal: 'Play a match to the end', metal: 'bronze', need: 1, inMatch: (m) => yes(m.result !== 'left') },
      { id: 'expand', name: 'Room to grow', goal: 'Build a second bunker', metal: 'bronze', need: 1, inMatch: (m) => yes(m.stats.bunkersBuilt > 1) }, // the first one counts as built
      { id: 'breach', name: 'First strike', goal: 'Destroy an enemy building', metal: 'bronze', need: 1, inMatch: (m) => m.stats.destroyed },
      { id: 'nuke', name: 'Red button', goal: 'Launch a nuke', metal: 'bronze', need: 1, inMatch: (m) => m.stats.nukes },
      { id: 'howitzer', name: 'Big gun', goal: 'Build a Howitzer', metal: 'bronze', need: 1, inMatch: (m) => m.made[UT.Howitzer] },
    ],
  },
  {
    title: 'Victories',
    list: [
      { id: 'win', name: 'First victory', goal: 'Win a match', metal: 'bronze', need: 1, inMatch: (m) => yes(won(m)) },
      { id: 'win-ffa', name: 'Last one standing', goal: 'Win a Free for all', metal: 'steel', need: 1, inMatch: (m) => yes(won(m) && m.mode === 'ffa') },
      { id: 'win-normal', name: 'Fair fight', goal: 'Win on Normal or Hard', metal: 'steel', need: 1, inMatch: (m) => yes(wonAt(m, 'normal', 'hard')) },
      { id: 'win-clean', name: 'Not one step back', goal: 'Win without losing a bunker', metal: 'steel', need: 1, inMatch: (m) => yes(won(m) && !m.stats.bunkersLost) },
      { id: 'comeback', name: 'Back from the brink', goal: 'Win after you were down to your last bunker', metal: 'gold', need: 1, inMatch: (m, details) => yes(won(m) && nearlyOut(details())) },
      { id: 'win-hard', name: 'Against the odds', goal: 'Win on Hard', metal: 'gold', need: 1, inMatch: (m) => yes(wonAt(m, 'hard')) },
    ],
  },
  {
    title: 'In one match',
    list: [
      { id: 'all-soldiers', name: 'Combined arms', goal: 'Make all four kinds of soldiers in one match', metal: 'steel', need: RING_SPAWN.length, inMatch: (m) => RING_SPAWN.filter((t) => m.made[t] > 0).length },
      { id: 'army', name: 'Grand army', goal: `Lead ${NEED.army} soldiers at once`, metal: 'steel', need: NEED.army, inMatch: (m) => m.stats.army },
      { id: 'nuke-hit', name: 'Direct hit', goal: `Kill ${NEED.nukeKills} enemies with one nuke`, metal: 'steel', need: NEED.nukeKills, inMatch: (m, details) => (m.stats.nukes ? bestNuke(details()) : 0) },
      { id: 'kills', name: 'Relentless', goal: `Kill ${number(NEED.kills)} enemies in one match`, metal: 'steel', need: NEED.kills, inMatch: (m) => m.stats.kills },
      { id: 'wreck', name: 'Wrecking crew', goal: `Destroy ${NEED.buildings} buildings in one match`, metal: 'gold', need: NEED.buildings, inMatch: (m) => m.stats.destroyed },
      { id: 'fast', name: 'Lightning strike', goal: `Win on Normal or Hard in under ${NEED.fastMinutes} minutes`, metal: 'gold', need: 1, inMatch: (m) => yes(wonAt(m, 'normal', 'hard') && m.clock < 60 * NEED.fastMinutes) },
    ],
  },
  {
    title: 'Over all matches',
    list: [
      { id: 'matches', name: 'Veteran', goal: `Finish ${NEED.matches[0]} matches`, metal: 'steel', need: NEED.matches[0], inAll: finished },
      { id: 'wins', name: 'Winning habit', goal: `Win ${NEED.wins[0]} matches`, metal: 'steel', need: NEED.wins[0], inAll: wins },
      { id: 'all-kills', name: 'War machine', goal: `Kill ${number(NEED.allKills[0])} enemies`, metal: 'steel', need: NEED.allKills[0], inAll: kills },
      { id: 'matches-2', name: 'Centurion', goal: `Finish ${NEED.matches[1]} matches`, metal: 'gold', need: NEED.matches[1], inAll: finished },
      { id: 'wins-2', name: 'Conqueror', goal: `Win ${NEED.wins[1]} matches`, metal: 'gold', need: NEED.wins[1], inAll: wins },
      { id: 'all-kills-2', name: 'Force of nature', goal: `Kill ${number(NEED.allKills[1])} enemies`, metal: 'gold', need: NEED.allKills[1], inAll: kills },
      { id: 'streak', name: 'On a roll', goal: `Win ${NEED.streak} matches in a row`, metal: 'steel', need: NEED.streak, inAll: streakOf },
      { id: 'all-wreck', name: 'Demolisher', goal: `Destroy ${NEED.allBuildings} buildings`, metal: 'steel', need: NEED.allBuildings, inAll: (all) => all.reduce((n, m) => n + m.stats.destroyed, 0) },
      { id: 'ladder', name: 'Master of the arena', goal: 'Win both modes on Easy, Normal and Hard', metal: 'gold', need: LADDER.length, inAll: (all) => LADDER.filter(({ mode, level }) => against(all, mode, level).won).length },
    ],
  },
];

export const MILESTONES: readonly Milestone[] = MILESTONE_GROUPS.flatMap((g) => g.list);

export const findMilestone = (id: string): Milestone | undefined => MILESTONES.find((x) => x.id === id);

/** Those that the newest of these matches brings, when the others came before it. */
export const broughtBy = (matches: readonly MatchRecord[], details: Details): Milestone[] =>
  MILESTONES.filter((x) => (x.inMatch?.(matches[0], details) ?? x.inAll?.(matches) ?? 0) >= x.need);

/** How far the player is with one they have not reached: in their best match, or in all matches together. */
export function progress(x: Milestone, matches: readonly MatchRecord[], details: (id: string) => MatchDetails | null): number {
  const have = x.inAll?.(matches) ?? Math.max(0, ...matches.map((m) => x.inMatch?.(m, () => details(m.id)) ?? 0));
  return Math.min(x.need, have);
}
