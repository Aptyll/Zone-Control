/** Small pieces the parts of the console share. They touch the page only where something changed. */

export const text = (e: Element | null, value: string): void => {
  if (e && e.textContent !== value) e.textContent = value;
};

/** Which corners of a slab are cut, because its group ends there: some of "tl tr br bl". */
export const cutCorners = (e: HTMLElement, corners: string): void => {
  if (e.dataset.cut !== corners) e.dataset.cut = corners;
};

const drawn = new WeakMap<Element, string>();
/** The same for markup. Nothing else may change what is inside `e`. */
export function markup(e: Element, value: string): void {
  if (drawn.get(e) === value) return;
  drawn.set(e, value);
  e.innerHTML = value;
}

/** Fills the `.bar` inside `box`, in the three colors of the health bars on the board. Work in progress takes the player's color. */
export function fillBar(box: Element, share: number, level = share > 0.6 ? 'high' : share > 0.3 ? 'mid' : 'low'): void {
  const bar = box.querySelector<HTMLElement>('.bar')!;
  (bar.firstElementChild as HTMLElement).style.width = `${100 * Math.max(0, Math.min(1, share))}%`;
  bar.dataset.level = level;
}
