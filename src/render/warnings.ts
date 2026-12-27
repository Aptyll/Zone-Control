import { NUKE, ST, STRUCT_STATS, TIPS, type StructType } from '../config';
import type { Game } from '../game';
import type { Unit } from '../sim/entities';
import type { World } from '../sim/world';

/** Why this spot is a bad one for a building, or ''. It stands right there while the player aims, see `Renderer.drawOverlay`. */
export function buildWarning(g: Game, type: StructType, x: number, y: number): string {
  const w = g.world;
  const time = STRUCT_STATS[type].buildTime;
  if (!time) return '';
  const near = w.units.filter((u) => u.alive && !w.allied(u.owner, g.human) && Math.hypot(u.x - x, u.y - y) < TIPS.dangerRadius && w.unitVisibleTo(g.human, u)).length;
  return near >= TIPS.dangerUnits ? `Enemies are close, and it takes ${time}s` : '';
}

/** How many soldiers of the player's side a nuke would hit here. */
const ownNear = ({ world: w, human }: Game, x: number, y: number): number =>
  w.units.filter((u) => u.alive && u.inside < 0 && w.allied(u.owner, human) && Math.hypot(u.x - x, u.y - y) < NUKE.radius).length;

/** How far a Builder still walks until it is close enough for the nuke it was told to call. */
export const nukeWay = (u: Unit): number => Math.max(0, Math.hypot(u.x - u.anchorX, u.y - u.anchorY) - NUKE.castRange);
/** Seconds until then. It has to walk around things, so it can take a little longer. */
export const nukeIn = (u: Unit, w: World): number => Math.max(1, Math.ceil(nukeWay(u) / w.unitSpeed(u.owner, u.type, u.elite)));

/** What stands at the spot of a nuke while its Builder walks there. */
export function calledWarning(g: Game, caller: Unit): { text: string; own: boolean } {
  const own = ownNear(g, caller.anchorX, caller.anchorY);
  const left = `${nukeIn(caller, g.world)}s`;
  return { text: own ? `Hits ${own} of your side in ${left}` : `Nuke in ${left}`, own: own > 0 };
}

/** The same for a nuke. `own` when it would hit the player's own side. */
export function nukeWarning(g: Game, x: number, y: number): { text: string; own: boolean } | null {
  const w = g.world;
  const own = ownNear(g, x, y);
  if (own) return { text: `Hits ${own} of your side`, own: true };
  const bunker = w.structures.some((s) => s.alive && s.type === ST.Bunker && Math.hypot(s.x - x, s.y - y) < s.look + 2 && g.structVisibility(s.id) > 0);
  return bunker ? { text: `A bunker loses only ${Math.round((100 * NUKE.structDamage) / STRUCT_STATS[ST.Bunker].hp)}% of its health`, own: false } : null;
}
