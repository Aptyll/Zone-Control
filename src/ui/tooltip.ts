import { uiScale } from '../settings/uiScale';

/** Room between a tooltip and what it explains, and to the edge of the window, in HUD pixels. */
const GAP = 8;
/** And to the mouse, for a card on the board. */
const MOUSE_GAP = 18;
/** The first explanation waits this long, in ms, so a mouse on its way to somewhere else does not set one off. The next ones come at once. */
const DELAY = 180;

/**
 * Explains whatever has a `data-tip`, while the mouse is on it. It keeps up when the text changes and goes away with its
 * button. Inside a box with `data-tips` it stays above that box and as wide, so it never covers the other buttons.
 */
export class Tooltip {
  private of: HTMLElement | null = null;
  private shown = '';
  private timer = 0;

  constructor(private box: HTMLElement) {
    document.addEventListener('mouseover', (e) => {
      const of = (e.target as HTMLElement).closest?.<HTMLElement>('[data-tip]') ?? null;
      if (of && of === this.of) return;
      const next = !!this.of && !box.classList.contains('hidden');
      this.hide();
      this.of = of;
      if (of && next) this.show();
      else if (of) this.timer = window.setTimeout(() => this.show(), DELAY);
    });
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
    this.place(tip, (w, h) => {
      const y = at.top / k - h - GAP;
      return [(at.left + at.right) / 2 / k - w / 2, y < GAP ? at.bottom / k + GAP : y];
    }, home ? at.width / k : 0);
  }

  /** A card below the mouse, for something on the board, or above it where it would cover `clear`. False if a button is being explained. */
  onBoard(html: string, mouseX: number, mouseY: number, clear: Element): boolean {
    if (this.of) return false;
    const k = uiScale();
    const x = mouseX / k + MOUSE_GAP;
    const y = mouseY / k;
    const r = clear.getBoundingClientRect(); // empty while it is hidden
    this.place(html, (w, h) => {
      const covers = x + w > r.left / k && x < r.right / k && y + MOUSE_GAP + h > r.top / k && y < r.bottom / k;
      return [x, covers ? y - h - GAP : y + MOUSE_GAP];
    });
    return true;
  }

  offBoard(): void {
    if (!this.of) this.hide();
  }

  private place(html: string, spot: (w: number, h: number) => [x: number, y: number], width = 0): void {
    const { box } = this;
    box.innerHTML = html;
    box.classList.remove('hidden');
    // measured at the left edge, where nothing squeezes it
    box.style.left = '0';
    box.style.width = box.style.maxWidth = width ? `${width}px` : '';
    const k = uiScale();
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    const [x, y] = spot(w, h);
    box.style.left = `${Math.max(GAP, Math.min(window.innerWidth / k - w - GAP, x))}px`;
    box.style.top = `${Math.min(window.innerHeight / k - h - GAP, y)}px`;
  }
}
