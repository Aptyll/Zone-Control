import { COLLECTION as C } from '../config';
import type { MatchRecord } from '../profile/record';

/** How playing fills the level bar. */

export interface Level {
  level: number;
  /** Points since this level began, and how many the whole level takes. */
  have: number;
  need: number;
}

export function levelAt(points: number): Level {
  let level = 1;
  let have = points;
  let need = C.levels[0];
  while (have >= need) {
    have -= need;
    level++;
    need = C.levels[Math.min(level - 1, C.levels.length - 1)];
  }
  return { level, have, need };
}

export interface Pay {
  time: number;
  win: number;
}

/**
 * Time played to the end counts, and winning. Kills and minerals do not: nobody should play worse for their team to
 * earn more. Leaving an online match pays nothing, because it lets a partner down.
 */
export function payFor(m: Pick<MatchRecord, 'kind' | 'result' | 'seconds'>): Pay {
  const minutes = Math.min(C.maxMinutes, m.seconds / 60);
  if (minutes < C.minMinutes || (m.result === 'left' && m.kind !== 'solo')) return { time: 0, win: 0 };
  return { time: Math.round(minutes * C.pointsPerMinute), win: m.result === 'won' ? C.win : 0 };
}
