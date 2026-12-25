import { onTutorialDone, tutorialDone } from '../tutorial/done';
import { object } from './clean';
import { allMatches, matchDetails, onMatchSaved } from './matches';
import { MILESTONES, broughtBy, findMilestone, type Milestone } from './milestones';
import { Saved, keep, recall } from './saved';

/** Which milestones the player has reached. They stay reached when the match is no longer in the history. */
export interface Reached {
  /** In milliseconds since 1970, or 0 when nobody knows. */
  at: number;
  /** The id of the match it happened in, or '' for the tutorial. */
  match: string;
}

type Data = Readonly<Record<string, Reached>>;

const KEY = 'zc-milestones';
const CHECKED = 'zc-milestones-checked';
const MOST = 500; // in a file that somebody made to do harm

/** Milestones that this version does not know stay: they come from a newer one. */
function clean(data: unknown): Data {
  const valid = Object.entries(object(data)).slice(0, MOST).filter(([id]) => /^[\w-]{1,40}$/.test(id));
  return Object.fromEntries(valid.map(([id, v]) => {
    const { at, match } = object(v);
    return [id, { at: typeof at === 'number' && at > 0 ? Math.min(at, Date.now()) : 0, match: typeof match === 'string' && /^[\w-]{1,64}$/.test(match) ? match : '' }];
  }));
}

const saved = new Saved<Data>(KEY, clean);
const listeners = new Set<(x: Milestone) => void>();

export const milestoneReached = (id: string): boolean => id in saved.value;

/** When and in which match, or null while it is still open. */
export const reachedAt = (id: string): Reached | null => saved.value[id] ?? null;

/** The reached ones, the newest first. */
export const reachedOnes = (): Milestone[] =>
  MILESTONES.filter((x) => milestoneReached(x.id)).reverse().sort((a, b) => reachedAt(b.id)!.at - reachedAt(a.id)!.at);

/** What a match brought. */
export const milestonesOf = (match: string): Milestone[] => MILESTONES.filter((x) => reachedAt(x.id)?.match === match);

/** Calls `f` for each milestone at the moment the player reaches it. Returns a function that stops it. */
export function onMilestone(f: (x: Milestone) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** Calls `f` after every change, also from another tab. Returns a function that stops it. */
export const onMilestonesChange = (f: () => void): (() => void) => saved.watch(f);

/** Saves what is new in `more` and tells about it. */
function reach(more: Data): void {
  const fresh = Object.entries(more).filter(([id]) => !milestoneReached(id));
  if (!fresh.length) return;
  saved.update((now) => ({ ...Object.fromEntries(fresh), ...now }));
  for (const [id] of fresh) listeners.forEach((f) => f(findMilestone(id)!));
}

/** Goes through the whole history, as if the matches were played again one by one. */
function replay(): Data {
  const all = allMatches();
  const found: Record<string, Reached> = {};
  for (let i = all.length - 1; i >= 0; i--) {
    const { id, at } = all[i];
    for (const x of broughtBy(all.slice(i), () => matchDetails(id))) found[x.id] ??= { at, match: id };
  }
  return found;
}

/** `at` is 0 when it was some time before. */
const reachTutorial = (at: number): void => reach({ tutorial: { at, match: '' } });

/** The newest match and all goals, as they are now. While that stays the same, the history holds nothing new. */
function stamp(): string {
  const [newest] = allMatches();
  return JSON.stringify([newest?.id, newest?.result, ...MILESTONES.map((x) => x.goal)]);
}

const checked = (): void => void keep(CHECKED, stamp());

/** Finds what the history holds and nobody has noticed yet. */
function catchUp(): void {
  if (tutorialDone()) reachTutorial(0);
  reach(replay());
  checked();
}

/** Call once when the game starts. From then on every match counts. */
export function startMilestones(): void {
  // The first time, after a goal is new or changed, or after a match in a tab that still had an older version of the game.
  if (recall(CHECKED) !== stamp()) catchUp();
  onTutorialDone(() => reachTutorial(Date.now()));
  onMatchSaved((m) => {
    const brought = broughtBy(allMatches(), () => matchDetails(m.id));
    reach(Object.fromEntries(brought.map((x) => [x.id, { at: m.at, match: m.id }])));
    checked();
  });
}

/** Everything about the milestones, to save it somewhere else. `takeMilestones` takes it. */
export const milestoneData = (): unknown => saved.value;

/** Puts the milestones of two places together. Call it when everything else is joined, because more matches can bring more. */
export function takeMilestones(data: unknown): void {
  const there = clean(data);
  const first = (a: Reached, b: Reached | undefined) => (!b || (a.at && (!b.at || a.at <= b.at)) ? a : b);
  saved.update((here) => ({ ...there, ...Object.fromEntries(Object.entries(here).map(([id, r]) => [id, first(r, there[id])])) }));
  catchUp();
}
