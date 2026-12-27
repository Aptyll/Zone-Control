import { enoughDots, uiScale, wholeDots } from '../settings/uiScale';

/** Room between a tooltip and what it explains, and to the edge of the window, in HUD pixels. */
const GAP = 12;
/** And to the mouse, for a card on the board. */
const MOUSE_GAP = 18;

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
/** The first explanation waits this long, in ms, so a mouse on its way to somewhere else does not set one off. */
const DELAY = 180;
/** The next one comes sooner, but the mouse has to stay for a moment: one that crossed five orders flashed five cards. A card also waits this long before it goes, so a gap between two buttons does not close it, and twice as long while the mouse crosses others. */
const CROSS = 70;
/** So long after a card, the next one still counts as the next one. */
const WARM = 400;

/**
 * Explains whatever has a `data-tip`, while the mouse is on it. It keeps up when the text changes and goes away with its
 * button. It stands above the middle, or as far along a line as `data-at` says, from 0 to 1. Inside a box with `data-tips` it stays above that box and as wide, so it never covers the other buttons.
 * Something that comes up under a mouse that rests, such as the unit display after a click on a tab, is only explained once
 * the mouse moves. A box that draws its buttons anew goes on explaining the one under the mouse.
 */
export class Tooltip {
  /** What the mouse is on. */
  private on: HTMLElement | null = null;
  /** What the card explains. The mouse can be further along already. */
  private of: HTMLElement | null = null;
  private shown = '';
  /** Until the next card comes, and until this one goes. */
  private timer = 0;
  private going = 0;
  /** When the mouse left what the card explains, and when the last card of a button went away. */
  private left = 0;
  private gone = -WARM;
  /** The box with `data-tips` around what the mouse went to last, null without such a box, undefined without anything to explain. */
  private home: Element | null | undefined;

  /** `box` holds the plate with the words, and draws the line and the shadow around it: the cut corners of a plate would cut those off as well. */
  constructor(private box: HTMLElement) {
    let x = NaN;
    let y = NaN;
    let later: HTMLElement | null = null;
    document.addEventListener('mouseover', (e) => {
      const on = (e.target as HTMLElement).closest?.<HTMLElement>('[data-tip]') ?? null;
      const rests = e.clientX === x && e.clientY === y;
      later = rests && on && on !== this.on && !this.anew(on) ? on : null;
      if (!later && on === this.on) return;
      this.over(later ? null : on);
    });
    document.addEventListener('mousemove', (e) => {
      if (e.clientX === x && e.clientY === y) return;
      x = e.clientX;
      y = e.clientY;
      if (later) this.over(later);
      later = null;
    });
  }

  /** The box around it, or this very thing, was there before and is only drawn anew. */
  private anew(on: HTMLElement): boolean {
    const { on: old } = this;
    const home = on.closest('[data-tips]');
    if (home) return home === this.home;
    return !!old && !old.isConnected && on.className === old.className && Object.entries(on.dataset).every(([key, is]) => key === 'tip' || is === old.dataset[key]);
  }

  private over(on: HTMLElement | null): void {
    if (!this.of) this.hide(); // a card about something on the board does not wait
    clearTimeout(this.timer);
    clearTimeout(this.going);
    const now = performance.now();
    if (this.on === this.of) this.left = now;
    this.on = on;
    this.home = on?.closest('[data-tips]');
    if (on === this.of) return; // it came back before the card could change
    if (on) this.timer = window.setTimeout(() => this.explain(on), this.of || now - this.gone < WARM ? CROSS : DELAY);
    if (this.of) this.going = window.setTimeout(() => this.close(), (on ? 2 * CROSS : CROSS) - (now - this.left));
  }

  private explain(of: HTMLElement): void {
    clearTimeout(this.going);
    this.of = of;
    this.shown = '';
    this.update();
  }

  /** The card goes. The one about what the mouse is on now may still come. */
  private close(): void {
    clearTimeout(this.going);
    if (this.of) this.gone = performance.now();
    this.of = null;
    this.shown = '';
    this.box.classList.add('hidden');
  }

  hide(): void {
    this.close();
    clearTimeout(this.timer);
    this.on = null;
  }

  /** Call when the texts may have changed. */
  update(): void {
    const { of } = this;
    if (!of) return;
    // what is on its way out can still be seen, but there is nothing left to explain
    const there = !of.closest('.hidden') && of.getClientRects().length && getComputedStyle(of).visibility !== 'hidden';
    const tip = (there && of.dataset.tip) || '';
    if (!tip) return this.hide();
    if (tip === this.shown) return;
    this.shown = tip;
    // the HUD can be scaled: work in its own pixels
    const k = uiScale();
    const home = of.closest('[data-tips]');
    const at = (home ?? of).getBoundingClientRect();
    const along = Number(of.dataset.at ?? 0.5);
    this.place(tip, (w, h) => {
      const y = at.top / k - h - GAP;
      return [(at.left + along * at.width) / k - w / 2, y < GAP ? at.bottom / k + GAP : y];
    }, home ? at.width / k : 0);
  }

  /**
   * A card about something on the board. It stands beside that, at the right or else at the left, and never on it. `of` is where
   * it is on the screen. Without edges, the card stands below the mouse. It stays above `clear` and what is below that, and off
   * the words that stand on the board without a plate, such as the scores (`bare`). False if a button is being explained.
   */
  onBoard(html: string, mouse: { x: number; y: number }, of: Box | null, clear: Element, bare: readonly Box[]): boolean {
    if (this.on || this.of) return false;
    const k = uiScale();
    const words = clear.getBoundingClientRect();
    this.place(html, (w, h) => {
      const right = Math.max(of ? of.right / k + GAP : 0, mouse.x / k + MOUSE_GAP);
      const y = of ? (of.top + of.bottom) / 2 / k - h / 2 : mouse.y / k + MOUSE_GAP;
      const lies = right + w + GAP > window.innerWidth / k || bare.some((b) => right + w + GAP > b.left / k && right < b.right / k && y < b.bottom / k + GAP && y + h > b.top / k);
      const x = of && lies ? Math.min(of.left / k - GAP, mouse.x / k - MOUSE_GAP) - w : right;
      return [x, x + w > words.left / k && x < words.right / k ? Math.min(y, words.top / k - GAP - h) : y];
    });
    return true;
  }

  offBoard(): void {
    if (!this.on && !this.of) this.hide();
  }

  private place(html: string, spot: (w: number, h: number) => [x: number, y: number], width = 0): void {
    const { box } = this;
    const plate = box.firstElementChild as HTMLElement;
    plate.innerHTML = html;
    box.classList.remove('hidden');
    // measured at the left edge, where nothing squeezes it
    box.style.left = '0';
    box.style.width = box.style.maxWidth = width ? `${width}px` : '';
    plate.style.height = '';
    const k = uiScale();
    // its edges lie on whole pixels of the screen, wherever its words end
    const dots = k * window.devicePixelRatio;
    const whole = (v: number) => wholeDots(v, dots);
    const w = width || enoughDots(written(plate) / k, dots);
    if (!width) box.style.width = `${w}px`;
    const h = enoughDots(box.getBoundingClientRect().height / k, dots);
    plate.style.height = `${h}px`;
    const [x, y] = spot(w, h);
    // one as wide as a box ends where that ends, also at the edge of the window
    box.classList.toggle('edge', width > 0 && x + w > window.innerWidth / k - 1);
    box.style.left = `${whole(width ? x : Math.max(GAP, Math.min(window.innerWidth / k - w - GAP, x)))}px`;
    box.style.top = `${whole(Math.max(GAP, Math.min(window.innerHeight / k - h - GAP, y)))}px`;
  }
}

/** How wide a plate has to be for its words, in pixels of the screen. A text that wraps makes it as wide as it may be, and then its lines end before that. */
function written(plate: HTMLElement): number {
  const { left } = plate.getBoundingClientRect();
  const { paddingRight } = getComputedStyle(plate);
  const range = document.createRange();
  const ends = [...plate.querySelectorAll('kbd, .icon, .gem')].map((e) => e.getBoundingClientRect().right);
  const words = document.createTreeWalker(plate, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) {
    range.selectNodeContents(words.currentNode);
    ends.push(range.getBoundingClientRect().right);
  }
  return Math.max(...ends) - left + parseFloat(paddingRight) * uiScale();
}
