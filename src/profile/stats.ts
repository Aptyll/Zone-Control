import { RING_SPAWN, UNIT_STATS, type Difficulty, type Mode, type UnitType } from '../config';
import type { MatchRecord } from './record';

/** What a player's matches add up to. Pure functions over the match history, so the numbers always agree with the list. */

export interface Career {
  played: number;
  won: number;
  left: number;
  /** Real time, with the matches they left. */
  seconds: number;
  kills: number;
  losses: number;
  bunkers: number;
  /** Matches by the place of the player's team, winners first. */
  places: number[];
  made: number[];
  killed: number[];
  /** Wins in a row up to now, and the most there ever were. Matches they left do not count. */
  streak: number;
  bestStreak: number;
}

/** Wins in a row up to the newest match. Matches the player left do not count. */
export function streakOf(matches: readonly MatchRecord[]): number {
  const decided = matches.filter((m) => m.result !== 'left');
  const end = decided.findIndex((m) => m.result !== 'won');
  return end < 0 ? decided.length : end;
}

const sum = (list: readonly MatchRecord[], of: (m: MatchRecord) => number) => list.reduce((n, m) => n + of(m), 0);

/** `matches` with the newest first. */
export function careerOf(matches: readonly MatchRecord[]): Career {
  const decided = matches.filter((m) => m.result !== 'left');
  const runs = decided.map((m) => m.result === 'won' ? '1' : '0').join('').split('0').map((run) => run.length);
  const perType = (of: (m: MatchRecord) => number[]) => UNIT_STATS.map((_, type) => sum(matches, (m) => of(m)[type]));
  return {
    played: matches.length,
    won: decided.filter((m) => m.result === 'won').length,
    left: matches.length - decided.length,
    seconds: sum(matches, (m) => m.seconds),
    kills: sum(matches, (m) => m.stats.kills),
    losses: sum(matches, (m) => m.stats.losses),
    bunkers: sum(matches, (m) => m.stats.destroyed),
    places: Array.from({ length: Math.max(0, ...matches.map((m) => m.teams)) }, (_, i) => decided.filter((m) => m.place === i + 1).length),
    made: perType((m) => m.made),
    killed: perType((m) => m.killed),
    streak: streakOf(matches),
    bestStreak: Math.max(...runs),
  };
}

/**
 * The soldier an army was built around: the type worth the most minerals to the enemy, all together. Counting heads
 * would always say Trooper. Null when there were no soldiers.
 */
export function mainSoldier(made: readonly number[]): UnitType | null {
  const worth = (type: UnitType) => made[type] * UNIT_STATS[type].bounty;
  const best = RING_SPAWN.reduce((a, b) => (worth(b) > worth(a) ? b : a));
  return worth(best) > 0 ? best : null;
}

/** Won and decided matches of one mode against one level. Matches with other people are not in it. */
export function against(matches: readonly MatchRecord[], mode: Mode, difficulty: Difficulty): { won: number; played: number } {
  const all = matches.filter((m) => m.kind === 'solo' && m.mode === mode && m.difficulty === difficulty && m.result !== 'left');
  return { won: all.filter((m) => m.result === 'won').length, played: all.length };
}

/** A best of all matches and where it happened. */
export interface Best {
  id: 'kills' | 'army' | 'score' | 'fastest' | 'longest';
  match: MatchRecord;
}

/** Bests of the matches played to the end. Only a win can be the fastest. */
export function bestsOf(matches: readonly MatchRecord[]): Best[] {
  const decided = matches.filter((m) => m.result !== 'left');
  const top = (id: Best['id'], list: readonly MatchRecord[], of: (m: MatchRecord) => number): Best[] => {
    if (!list.length) return [];
    const match = list.reduce((a, b) => (of(b) >= of(a) ? b : a)); // the first one to do it holds the record
    return of(match) ? [{ id, match }] : [];
  };
  return [
    ...top('kills', decided, (m) => m.stats.kills),
    ...top('army', decided, (m) => m.stats.army),
    ...top('score', decided, (m) => m.stats.score),
    ...top('fastest', decided.filter((m) => m.result === 'won'), (m) => -m.seconds),
    ...top('longest', decided, (m) => m.seconds),
  ];
}
