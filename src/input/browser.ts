import type { Game } from '../game';

/**
 * Keeps the browser out of a match. Its shortcuts sit right next to ours: Ctrl is held for Ctrl + click and Alt for
 * signals, so a hotkey pressed too early would print the page, save it, or leave it.
 */

type Press = Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

/** Whether a key press belongs to the match alone. `key` is its name from `keyName`. */
export function onlyOurs(e: Press, key: string): boolean {
  if (key === 'F11' || key === 'F12') return false; // full screen and the developer tools
  if (/^F\d+$/.test(key)) return !e.altKey; // Alt + F4 closes the window
  if (/^(Shift|Control|Meta)$/.test(key)) return false;
  if (!e.ctrlKey && !e.metaKey) return true;
  if (e.shiftKey || e.altKey) return false; // more developer tools, and characters on many keyboards
  return key.length > 1 || (/[\p{L}\d]/u.test(key) && key !== 'R' && key !== 'C'); // loading the page again asks first. Copying, and the size of the page, do no harm
}

/**
 * What cannot be kept from the browser asks first: Ctrl + W, the button that loads the page again, a swipe back. The
 * browser chooses the words.
 */
export function guardMatch(game: Game): void {
  window.addEventListener('beforeunload', (e) => {
    if (game.atStake && !game.options.fixedCorners) e.preventDefault(); // links for testing never ask
  });
  // the thumb buttons of a mouse go back a page, which would leave the match
  for (const type of ['mousedown', 'mouseup'] as const) {
    window.addEventListener(type, (e) => {
      if (game.playing && e.button > 2) e.preventDefault();
    });
  }
}
