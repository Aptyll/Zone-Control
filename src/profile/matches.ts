import { HISTORY } from '../config';
import { cleanDetails, cleanRecord, object } from './clean';
import type { MatchDetails, MatchRecord } from './record';
import { Saved, forget, keep, parse, recall } from './saved';

/** The match history: the player's matches, newest first, and what happened in each of the newest ones. */

const cleanList = (data: unknown): MatchRecord[] => (Array.isArray(data) ? data.map(cleanRecord).filter((m) => m !== null) : []);
const list = new Saved<readonly MatchRecord[]>('zc-matches', cleanList);

const detailsKey = (id: string) => `zc-details-${id}`;
const listeners = new Set<(m: MatchRecord) => void>();

/** Every saved match, newest first. */
export const allMatches = (): readonly MatchRecord[] => list.value;

export const findMatch = (id: string): MatchRecord | undefined => list.value.find((m) => m.id === id);

/** The scoreboard, graph and moments of a match, or null for one that is too old. */
export const matchDetails = (id: string): MatchDetails | null => cleanDetails(parse(recall(detailsKey(id))));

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
  store((now) => [m, ...now.filter((o) => o.id !== m.id)]);
  saveDetails(details);
  for (const f of listeners) f(m);
}

/** Saves a changed list. When there is no room for it, the graphs of old matches go first. */
function store(change: (now: readonly MatchRecord[]) => MatchRecord[]): void {
  while (!list.update((now) => change(now).slice(0, HISTORY.keep)) && dropOldestDetails());
}

/** Everything about the history, to save it somewhere else. `addMatches` takes it. */
export const historyData = () => ({ matches: allMatches(), details: allMatches().map((m) => matchDetails(m.id)).filter((d) => d !== null) });

/** The matches in such data, and those of them that are not in this history. One left here and finished elsewhere is new. */
export function matchesIn(data: unknown): { all: MatchRecord[]; fresh: MatchRecord[] } {
  const all = [...new Map(cleanList(object(data).matches).map((m) => [m.id, m])).values()];
  const here = new Map(allMatches().map((m) => [m.id, m.result]));
  return { all, fresh: all.filter((m) => !here.has(m.id) || (here.get(m.id) === 'left' && m.result !== 'left')) };
}

/** Puts the matches of two places together. Nothing that is here gets lost. Returns the ones that were new. */
export function addMatches(data: unknown): MatchRecord[] {
  const added = matchesIn(data).fresh;
  const ids = new Set(added.map((m) => m.id));
  if (added.length) store((now) => [...added, ...now.filter((m) => !ids.has(m.id))].sort((a, b) => b.at - a.at));
  const theirs = object(data).details;
  const details = new Map((Array.isArray(theirs) ? theirs : []).map(cleanDetails).filter((d) => d !== null).map((d) => [d.id, d]));
  allMatches().forEach((m, i) => {
    const d = details.get(m.id);
    if (i >= HISTORY.keepDetails) forget(detailsKey(m.id));
    else if (d && (ids.has(m.id) || recall(detailsKey(m.id)) === null)) keep(detailsKey(m.id), JSON.stringify(d)); // newest first, until there is no room
  });
  return added;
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
