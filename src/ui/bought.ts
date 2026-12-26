import { UPGRADES } from '../config';
import { icon, type SteelName } from './icons';
import { steelSign } from './steelSigns';
import './bought.css';

/** Real seconds a line stays, and how long it is still there while it goes down into the console (`gone` in bought.css). */
const STAY = 3;
const GOES = 0.25;
/** More would grow into the battlefield. */
const MOST = 3;
/** How wide the grid of a sign is, in HUD pixels. */
const SIGN = 24;

interface Line { root: HTMLElement; level: HTMLElement; timers: number[] }

/**
 * Upgrades that were just bought, in small lines above the clock: the sign, the name and the new level, or a tick where there
 * is only one. The original has StarCraft II's alert there. The next level of the same upgrade changes its line in place, so buying ten in a row is one line.
 */
export class Bought {
  private lines = new Map<string, Line>();

  /** `changed`: a line comes or goes, and the steel around it with it. */
  constructor(private root: HTMLElement, private changed: () => void) {}

  show(id: string, level: number): void {
    const def = UPGRADES.find((u) => u.id === id);
    if (!def) return;
    let line = this.lines.get(id);
    if (!line) {
      const root = document.createElement('div');
      root.className = 'slab';
      root.innerHTML = `<span>${def.name}</span><b></b>`;
      root.prepend(steelSign(id as SteelName, SIGN));
      line = { root, level: root.querySelector('b')!, timers: [] };
      this.lines.set(id, line);
      this.root.append(root);
      if (this.lines.size > MOST) this.drop(this.lines.keys().next().value!);
      this.changed();
    }
    line.level.innerHTML = def.maxLevel > 1 ? `<small>level</small> ${level}` : icon('check');
    line.timers.forEach((t) => window.clearTimeout(t));
    line.root.classList.remove('gone');
    line.timers = [
      window.setTimeout(() => {
        line.root.classList.add('gone');
        this.changed();
      }, STAY * 1000),
      window.setTimeout(() => this.drop(id), (STAY + GOES) * 1000),
    ];
  }

  private drop(id: string): void {
    const line = this.lines.get(id);
    line?.timers.forEach((t) => window.clearTimeout(t));
    line?.root.remove();
    this.lines.delete(id);
    this.changed();
  }

  clear(): void {
    for (const id of [...this.lines.keys()]) this.drop(id);
  }
}
