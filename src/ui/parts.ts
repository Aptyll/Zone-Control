import { screenShake } from '../settings/list';
import { number } from './format';

/** Small pieces the parts of the console share. They touch the page only where something changed. */

export const text = (e: Element | null, value: string): void => {
  if (e && e.textContent !== value) e.textContent = value;
};

/** Runs `then` when the transitions that a change of style just started on `e` are over, or at once without any. */
export const afterMoving = (e: Element, then: () => void): void => {
  void Promise.allSettled(e.getAnimations().map((a) => a.finished)).then(then);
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

/** How far along something is. Health has a color of its own unless `level` says otherwise. */
export interface Share {
  share: number;
  level?: string;
}

/** How good or bad this much health is. */
export const levelOf = (share: number): string => (share > 0.995 ? 'full' : share > 0.6 ? 'high' : share > 0.3 ? 'mid' : 'low');

/** Fills a `.bar`: green while all is well, then yellow and red. Work in progress takes the player's color. */
function fill(bar: HTMLElement, { share, level = levelOf(share) }: Share): void {
  (bar.firstElementChild as HTMLElement).style.width = `${100 * Math.max(0, Math.min(1, share))}%`;
  bar.dataset.level = level;
}

/** Fills the `.bar` inside `box`. */
export const fillBar = (box: Element, share: number, level?: string): void => fill(box.querySelector<HTMLElement>('.bar')!, { share, level });

/** Fills `row` with one bar for each of these. */
export function fillBars(row: Element, shares: readonly Share[]): void {
  while (row.childElementCount > shares.length) row.lastElementChild!.remove();
  while (row.childElementCount < shares.length) row.insertAdjacentHTML('beforeend', '<span class="bar"><i></i></span>');
  shares.forEach((s, i) => fill(row.children[i] as HTMLElement, s));
}

/** The first line of every card at the mouse: what it is, its key, and what it costs. */
export const cardHead = (title: string, key = '', end = ''): string =>
  `<div class="tip-head"><b>${title}</b>${key && `<kbd>${key}</kbd>`}${end && `<em>${end}</em>`}</div>`;

/** Markup inside an attribute. */
export const quoted = (html: string): string => html.replaceAll('"', '&quot;');

/** A number that runs to its new value within about a quarter of a second, and faster when it falls: that was a purchase. */
export class Counter {
  private value = 0;
  private goal = 0;

  constructor(private e: HTMLElement) {}

  /** `jump` shows it at once: another match, or somebody else's number. */
  set(value: number, jump = false): void {
    this.goal = value;
    if (jump) this.value = value;
    if (jump) text(this.e, number(value));
  }

  /** Every frame. */
  frame(dt: number): void {
    if (this.value === this.goal) return;
    const left = (this.goal - this.value) * Math.exp(-dt / (this.goal < this.value ? 0.03 : 0.06));
    this.value = Math.abs(left) < 1 ? this.goal : this.goal - left;
    text(this.e, number(this.value));
  }
}

/** Runs when a list of words has a new order, which `change` makes. Whoever has moved fades in at the new place: when they slid there, they ran through each other. */
export function reorder(items: HTMLElement[], change: () => void): void {
  if (!screenShake.value) return change();
  const before = items.map((e) => e.offsetTop);
  change();
  items.forEach((e, i) => {
    const away = before[i] - e.offsetTop;
    if (away) e.animate([{ opacity: 0.2, translate: `0 ${Math.sign(away) * 6}px` }, { opacity: 1, translate: '0 0' }], { duration: 260, easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)' });
  });
}
