type Look = 'pressed' | 'flash-ok' | 'flash-bad';

/** How long each look stays, in ms. The flashes are animations of the same length in style.css. */
const STAYS: Record<Look, number> = { pressed: 130, 'flash-ok': 400, 'flash-bad': 400 };

/** Short answers on buttons: pressed (by mouse or by key), accepted, refused. They outlast the console's redraws. */
export class Marks {
  private list: Array<{ find: string; look: Look; at: number }> = [];

  constructor(private root: ParentNode) {}

  /** `find` is a CSS selector, because the button itself may be replaced at any moment. */
  add(find: string, look: Look): void {
    this.list = this.list.filter((m) => m.find !== find || m.look !== look);
    const el = this.root.querySelector<HTMLElement>(find);
    el?.classList.remove(look);
    void el?.offsetWidth; // a running animation starts over
    this.list.push({ find, look, at: performance.now() });
    this.restore();
  }

  /** Call after buttons were redrawn. */
  restore(): void {
    for (const m of this.list) {
      const el = this.root.querySelector<HTMLElement>(m.find);
      if (!el || el.classList.contains(m.look)) continue;
      el.style.animationDelay = `${m.at - performance.now()}ms`;
      el.classList.add(m.look);
    }
  }

  /** Call every frame. */
  update(): void {
    const now = performance.now();
    this.list = this.list.filter((m) => {
      if (now - m.at < STAYS[m.look]) return true;
      this.root.querySelector(m.find)?.classList.remove(m.look);
      return false;
    });
  }
}
