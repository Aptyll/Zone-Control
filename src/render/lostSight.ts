import { FOG_VIEW } from './palette';
import type { World } from '../sim/world';

/**
 * Marks the fog cells where the player has just lost sight of an enemy, so the drawn fog can shut there at once.
 * The enemy itself is never drawn longer than the rules allow.
 *
 * Only an enemy that was in view a moment ago counts. Reacting to any hidden enemy would make the fog give away
 * units the player is not supposed to know about.
 */
export class LostSight {
  /** 1 where the fog should close fast. The caller clears a cell once its fog has closed. */
  readonly cells: Uint8Array;
  private seen = new Uint8Array(0);

  constructor(private readonly width: number) {
    this.cells = new Uint8Array(width * width);
  }

  /** Call once for every drawn frame. */
  update(world: World, player: number): void {
    const units = world.units;
    if (this.seen.length < units.length) {
      const grown = new Uint8Array(units.length * 2);
      grown.set(this.seen);
      this.seen = grown;
    }
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      const present = u.alive && u.inside < 0 && !world.allied(u.owner, player);
      const now = present && world.unitVisibleTo(player, u);
      if (this.seen[i] && present && !now) this.mark(world, player, u.x, u.y);
      this.seen[i] = now ? 1 : 0;
    }
  }

  private mark(world: World, player: number, x: number, y: number): void {
    const { cell } = world.fog;
    const visible = world.fog.visible[player];
    const w = this.width;
    const r = FOG_VIEW.lostCells;
    const cx = x / cell - 0.5;
    const cy = y / cell - 0.5;
    for (let j = Math.max(0, Math.ceil(cy - r)); j <= Math.min(w - 1, Math.floor(cy + r)); j++) {
      for (let i = Math.max(0, Math.ceil(cx - r)); i <= Math.min(w - 1, Math.floor(cx + r)); i++) {
        if ((i - cx) ** 2 + (j - cy) ** 2 <= r * r && !visible[j * w + i]) this.cells[j * w + i] = 1;
      }
    }
  }
}
