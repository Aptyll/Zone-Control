import { NUKE, ST, STRUCT_STATS, TIPS, type StructType } from '../config';
import type { Game } from '../game';

/** Why this spot is a bad one for a building, or ''. It stands right there while the player aims, see `Renderer.drawOverlay`. */
export function buildWarning(g: Game, type: StructType, x: number, y: number): string {
  const w = g.world;
  const time = STRUCT_STATS[type].buildTime;
  if (!time) return '';
  const near = w.units.filter((u) => u.alive && !w.allied(u.owner, g.human) && Math.hypot(u.x - x, u.y - y) < TIPS.dangerRadius && w.unitVisibleTo(g.human, u)).length;
  return near >= TIPS.dangerUnits ? `Enemies are close, and it takes ${time}s` : '';
}

/** The same for a nuke. `own` when it would hit the player's own side. */
export function nukeWarning(g: Game, x: number, y: number): { text: string; own: boolean } | null {
  const w = g.world;
  const own = w.units.filter((u) => u.alive && u.inside < 0 && w.allied(u.owner, g.human) && Math.hypot(u.x - x, u.y - y) < NUKE.radius).length;
  if (own) return { text: `Hits ${own} of your side`, own: true };
  const bunker = w.structures.some((s) => s.alive && s.type === ST.Bunker && Math.hypot(s.x - x, s.y - y) < s.look + 2 && g.structVisibility(s.id) > 0);
  return bunker ? { text: `A bunker loses only ${Math.round((100 * NUKE.structDamage) / STRUCT_STATS[ST.Bunker].hp)}% of its health`, own: false } : null;
}
