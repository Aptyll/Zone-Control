import { uiScale } from '../settings/uiScale';

/** Room between a tooltip and what it explains, and to the edge of the window, in HUD pixels. */
const GAP = 12;
/** And to the mouse, for a card on the board. */
const MOUSE_GAP = 18;

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
/** The first explanation waits this long, in ms, so a mouse on its way to somewhere else does not set one off. The next ones come at once. */
const DELAY = 180;

/**
 * Explains whatever has a `data-tip`, while the mouse is on it. It keeps up when the text changes and goes away with its
 * button. It stands above the middle, or as far along a line as `data-at` says, from 0 to 1. Inside a box with `data-tips` it stays above that box and as wide, so it never covers the other buttons.
 * Something that comes up under a mouse that rests, such as the console when somebody takes over an army, is only
 * explained once the mouse moves. A box that draws its buttons anew goes on explaining the one under the mouse.
 */
export class Tooltip {
  private of: HTMLElement | null = null;
  private shown = '';
  private timer = 0;
  /** The box with `data-tips` around what the mouse went to last, null without such a box, undefined without anything to explain. */
  private home: Element | null | undefined;

  /** `box` holds the plate with the words, and draws the line and the shadow around it: the cut corners of a plate would cut those off as well. */
  constructor(private box: HTMLElement) {
    let x = NaN;
    let y = NaN;
    let later: HTMLElement | null = null;
    document.addEventListener('mouseover', (e) => {
      const of = (e.target as HTMLElement).closest?.<HTMLElement>('[data-tip]') ?? null;
      if (of && of === this.of) return;
      const rests = e.clientX === x && e.clientY === y;
      later = rests && of && of.closest('[data-tips]') !== this.home ? of : null;
      this.over(later ? null : of);
    });
    document.addEventListener('mousemove', (e) => {
      if (e.clientX === x && e.clientY === y) return;
      x = e.clientX;
      y = e.clientY;
      if (later) this.over(later);
      later = null;
    });
  }

  private over(of: HTMLElement | null): void {
    const next = !!this.of && !this.box.classList.contains('hidden');
    this.hide();
    this.of = of;
    this.home = of?.closest('[data-tips]');
    if (of && next) this.show();
    else if (of) this.timer = window.setTimeout(() => this.show(), DELAY);
  }

  hide(): void {
    clearTimeout(this.timer);
    this.timer = 0;
    this.of = null;
    this.shown = '';
    this.box.classList.add('hidden');
  }

  private show(): void {
    this.timer = 0;
    this.update();
  }

  /** Call when the texts may have changed. */
  update(): void {
    const { of } = this;
    if (!of || this.timer) return;
    const tip = of.getClientRects().length ? of.dataset.tip ?? '' : '';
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
   * it is on the screen. Without edges, the card stands below the mouse. It stays above `clear`. False if a button is being explained.
   */
  onBoard(html: string, mouse: { x: number; y: number }, of: Box | null, clear: Element): boolean {
    if (this.of) return false;
    const k = uiScale();
    const lid = clear.getBoundingClientRect(); // empty while it is hidden
    this.place(html, (w, h) => {
      const right = Math.max(of ? of.right / k + GAP : 0, mouse.x / k + MOUSE_GAP);
      const x = of && right + w + GAP > window.innerWidth / k ? Math.min(of.left / k - GAP, mouse.x / k - MOUSE_GAP) - w : right;
      const y = of ? (of.top + of.bottom) / 2 / k - h / 2 : mouse.y / k + MOUSE_GAP;
      return [x, x + w > lid.left / k && x < lid.right / k ? Math.min(y, lid.top / k - GAP - h) : y];
    });
    return true;
  }

  offBoard(): void {
    if (!this.of) this.hide();
  }

  private place(html: string, spot: (w: number, h: number) => [x: number, y: number], width = 0): void {
    const { box } = this;
    const plate = box.firstElementChild as HTMLElement;
    plate.innerHTML = html;
    box.classList.remove('hidden');
    // measured at the left edge, where nothing squeezes it
    box.style.left = '0';
    box.style.width = box.style.maxWidth = width ? `${width}px` : '';
    const k = uiScale();
    if (!width) box.style.width = `${Math.ceil(written(plate) / k)}px`;
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    const [x, y] = spot(w, h);
    box.style.left = `${Math.max(GAP, Math.min(window.innerWidth / k - w - GAP, x))}px`;
    box.style.top = `${Math.max(GAP, Math.min(window.innerHeight / k - h - GAP, y))}px`;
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
