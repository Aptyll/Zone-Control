import { UPGRADES } from '../config';
import type { SteelName } from './icons';
import { steelSign } from './steelSigns';
import './bought.css';

/** Real seconds a line stays, and how long it takes to fade. */
const STAY = 3;
const FADE = 0.4;
/** More would grow into the battlefield. */
const MOST = 3;
/** How wide the grid of a sign is, in HUD pixels. */
const SIGN = 24;

interface Line { root: HTMLElement; level: HTMLElement; timers: number[] }

/**
 * Upgrades that were just bought, in small lines above the clock: the sign, the name and the new level. The original has
 * StarCraft II's alert there. The next level of the same upgrade changes its line in place, so buying ten in a row is one line.
 */
export class Bought {
  private lines = new Map<string, Line>();

  constructor(private root: HTMLElement) {}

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
    }
    if (def.maxLevel > 1) line.level.textContent = `level ${level}`;
    line.timers.forEach((t) => window.clearTimeout(t));
    line.root.classList.remove('fade');
    line.timers = [
      window.setTimeout(() => line.root.classList.add('fade'), STAY * 1000),
      window.setTimeout(() => this.drop(id), (STAY + FADE) * 1000),
    ];
  }

  private drop(id: string): void {
    const line = this.lines.get(id);
    line?.timers.forEach((t) => window.clearTimeout(t));
    line?.root.remove();
    this.lines.delete(id);
  }

  clear(): void {
    for (const id of [...this.lines.keys()]) this.drop(id);
  }
}
