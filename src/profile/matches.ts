import { HISTORY, MODES, UNIT_STATS } from '../config';
import { Saved, forget, keep, parse, recall } from './saved';
import type { MatchDetails, MatchRecord, MatchStats } from './record';

/** The match history: the player's matches, newest first, and what happened in each of the newest ones. */

const NO_STATS: MatchStats = { kills: 0, losses: 0, minerals: 0, crystals: 0, bunkersBuilt: 0, bunkersLost: 0, destroyed: 0, nukes: 0, score: 0, army: 0 };
const perType = (list: unknown) => UNIT_STATS.map((_, i) => (Array.isArray(list) ? Number(list[i]) || 0 : 0));

/** Fills in what an older version of the game did not save. Null when there is nothing to save. */
function cleanRecord(data: unknown): MatchRecord | null {
  if (typeof data !== 'object' || data === null) return null;
  const m = data as Partial<MatchRecord>;
  if (typeof m.id !== 'string' || typeof m.at !== 'number' || !m.mode || !(m.mode in MODES) || !m.result || !['won', 'lost', 'left'].includes(m.result)) return null;
  return {
    kind: 'solo', difficulty: 'normal', place: 0, teams: 4, clock: 0, seconds: 0, ...m,
    stats: { ...NO_STATS, ...m.stats }, made: perType(m.made), killed: perType(m.killed), shape: Array.isArray(m.shape) ? m.shape : [],
  } as MatchRecord;
}

const list = new Saved<readonly MatchRecord[]>('zc-matches', (data) =>
  (Array.isArray(data) ? data.map(cleanRecord).filter((m) => m !== null) : []));

const detailsKey = (id: string) => `zc-details-${id}`;
const listeners = new Set<(m: MatchRecord) => void>();

/** Every saved match, newest first. */
export const allMatches = (): readonly MatchRecord[] => list.value;

export const findMatch = (id: string): MatchRecord | undefined => list.value.find((m) => m.id === id);

/** The scoreboard, graph and moments of a match, or null for one that is too old. */
export const matchDetails = (id: string): MatchDetails | null => (parse(recall(detailsKey(id))) as MatchDetails | undefined) ?? null;

/**
 * Runs when a match is decided for the player or they leave it. Returns a function that stops it. Somebody who leaves
 * an online match can come back and finish it: that runs it again, with the same `id` and the new result.
 */
export function onMatchSaved(f: (m: MatchRecord) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** Calls `f` whenever the list changes, also from another tab. */
export const onMatchesChange = (f: () => void): (() => void) => list.watch(f);

export function saveMatch(m: MatchRecord, details: MatchDetails): void {
  const add = () => list.update((now) => [m, ...now.filter((o) => o.id !== m.id)].slice(0, HISTORY.keep));
  // no room: the graphs of old matches go first
  while (!add() && dropOldestDetails());
  saveDetails(details);
  for (const f of listeners) f(m);
}

/** On its own when a match goes on after it was decided for the player. */
export function saveDetails(d: MatchDetails): void {
  list.value.slice(HISTORY.keepDetails).forEach((m) => forget(detailsKey(m.id)));
  const text = JSON.stringify(d);
  while (!keep(detailsKey(d.id), text) && dropOldestDetails(d.id));
}

/** False when there is nothing left to drop. */
function dropOldestDetails(except = ''): boolean {
  const oldest = [...list.value].reverse().find((m) => m.id !== except && recall(detailsKey(m.id)) !== null);
  if (oldest) forget(detailsKey(oldest.id));
  return oldest !== undefined;
}
