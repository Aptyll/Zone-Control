/** A box of the screen in which words of the HUD stand straight on the board, in pixels of the canvas. */
export type Words = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;

export const WORDS = {
  /** Bars and numbers of the board fade out in front of words, over this many pixels. */
  fade: 24,
  /** The three.js bars look at no more boxes than this. */
  most: 5,
};

/** How much is left of a bar or a number at a point of the screen: all of it in the open, nothing on words. */
export function openAt(words: readonly Words[], x: number, y: number): number {
  const away = Math.min(...words.map((w) => Math.hypot(Math.max(w.left - x, x - w.right, 0), Math.max(w.top - y, y - w.bottom, 0))));
  const k = Math.min(1, away / WORDS.fade);
  return k * k * (3 - 2 * k);
}
