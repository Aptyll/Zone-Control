import { screenShake } from '../settings/list';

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
export function fillBar(box: Element, share: number, level = share > 0.995 ? 'full' : share > 0.6 ? 'high' : share > 0.3 ? 'mid' : 'low'): void {
  const bar = box.querySelector<HTMLElement>('.bar')!;
  (bar.firstElementChild as HTMLElement).style.width = `${100 * Math.max(0, Math.min(1, share))}%`;
  bar.dataset.level = level;
}

/** A number that runs to its new value within about a quarter of a second, and faster when it falls: that was a purchase. */
export class Counter {
  private value = 0;
  private goal = 0;

  constructor(private e: HTMLElement) {}

  /** `jump` shows it at once: another match, or somebody else's number. */
  set(value: number, jump = false): void {
    this.goal = value;
    if (jump) this.value = value;
    if (jump) text(this.e, String(value));
  }

  /** Every frame. */
  frame(dt: number): void {
    if (this.value === this.goal) return;
    const left = (this.goal - this.value) * Math.exp(-dt / (this.goal < this.value ? 0.03 : 0.06));
    this.value = Math.abs(left) < 1 ? this.goal : this.goal - left;
    text(this.e, String(Math.round(this.value)));
  }
}

/** Runs when a list has a new order: everybody slides from where they were. `change` puts them in order. */
export function reorder(items: HTMLElement[], change: () => void): void {
  if (!screenShake.value) return change();
  const before = items.map((e) => e.offsetTop);
  change();
  items.forEach((e, i) => {
    const away = before[i] - e.offsetTop;
    if (away) e.animate([{ translate: `0 ${away}px` }, { translate: '0 0' }], { duration: 260, easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)' });
  });
}
