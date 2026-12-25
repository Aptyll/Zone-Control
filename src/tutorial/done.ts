/** Whether the player has finished the tutorial. It is a file of its own, so that small pages do not load the tutorial. */

const DONE_KEY = 'zc-tutorial-done';

export function tutorialDone(): boolean {
  try {
    return localStorage.getItem(DONE_KEY) === '1';
  } catch {
    return false;
  }
}

const doneListeners = new Set<() => void>();

/** Runs when the player finishes the tutorial, also when they had finished it before. */
export const onTutorialDone = (f: () => void): void => void doneListeners.add(f);

export function markTutorialDone(): void {
  try {
    localStorage.setItem(DONE_KEY, '1');
  } catch {
    /* storage can be blocked; the tutorial still works */
  }
  doneListeners.forEach((f) => f());
}
