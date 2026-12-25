import { saveValue, savedValue } from '../settings/store';

/**
 * Which explanations the player has read, and how often, in all matches together. What explains itself on the match
 * screen stops doing so once it is known, so that the screen gets emptier with every match.
 */
const SAVED = 'promptsRead';

const counts = (): Record<string, number> => ({ ...(savedValue(SAVED) as Record<string, number> | undefined) });

export const timesRead = (id: string): number => counts()[id] ?? 0;

export function markRead(id: string, times = 1): void {
  const all = counts();
  all[id] = (all[id] ?? 0) + times;
  saveValue(SAVED, all);
}

/** Everything explains itself again. */
export const forgetRead = (): void => saveValue(SAVED, undefined);
