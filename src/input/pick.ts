import { CONTROLS, UT } from '../config';
import type { Game } from '../game';
import type { Structure, Unit } from '../sim/entities';
import type { Mode } from './input';

/**
 * What the mouse touches, judged by the picture: a soldier stands up from its feet and a building has walls, so both
 * reach further up the screen than the ground they stand on. Places are ground coordinates, like everywhere else.
 */

/** How far beside something still counts: world units, or this many pixels when the camera is far away. */
export interface Reach { units: number; px: number }
export interface Box { x0: number; y0: number; x1: number; y1: number }
export interface Things { units: number[]; structs: number[] }

const { near, exact, building } = CONTROLS.reach;
const free = (u: Unit): boolean => u.alive && u.inside < 0;

/** The unit whose body is closest to this place, if one is within reach. */
export function unitAt(g: Game, x: number, y: number, reach: Reach, ok: (u: Unit) => boolean): Unit | null {
  const w = g.world;
  let best: Unit | null = null;
  let least = Math.max(reach.units, reach.px / g.cam.zoom);
  for (let i = 0; i < w.unitHigh; i++) {
    const u = w.units[i];
    if (!free(u) || Math.abs(u.x - x) - u.radius >= least) continue;
    // on the screen a body is upright and round at both ends: from its feet to `top`, and its radius around that
    const up = (u.y - y) * g.cam.ky;
    const top = Math.max(0, g.view.unitRise(u.type) - u.radius);
    const d = Math.hypot(u.x - x, up - Math.min(Math.max(up, 0), top)) - u.radius;
    if (d < least && ok(u)) {
      best = u;
      least = d;
    }
  }
  return best;
}

/** The building at this place, as the player knows it. The one in front wins where its roof covers another. */
export function structureAt(g: Game, x: number, y: number, ok: (s: Structure) => boolean = () => true): Structure | null {
  let best: Structure | null = null;
  for (const s of g.buildings()) {
    if (best && s.y <= best.y) continue;
    const r = s.look + building;
    if (Math.abs(s.x - x) <= r && y <= s.y + r && y >= s.y - r - g.view.roofRise(s) / g.cam.ky && ok(s)) best = s;
  }
  return best;
}

/** Something the player may select: their own, or of a partner who shares control. */
export const ownUnitAt = (g: Game, x: number, y: number): Unit | null => unitAt(g, x, y, near, (u) => g.may(u.owner));
export const ownStructureAt = (g: Game, x: number, y: number): Structure | null => structureAt(g, x, y, (s) => g.may(s.owner));

const isFoe = (g: Game, u: Unit): boolean => !g.world.allied(u.owner, g.human) && g.unitVisible(u.id);
const isFoeStructure = (g: Game, s: Structure): boolean => !g.world.allied(s.owner, g.human);

export const enemyUnitAt = (g: Game, x: number, y: number, reach: Reach): Unit | null => unitAt(g, x, y, reach, (u) => isFoe(g, u));
export const enemyStructureAt = (g: Game, x: number, y: number): Structure | null => structureAt(g, x, y, (s) => isFoeStructure(g, s));

/** Something the player can only look at, not command: an enemy, or a partner's. */
export const otherAt = (g: Game, x: number, y: number): Unit | Structure | null =>
  unitAt(g, x, y, near, (u) => !g.may(u.owner) && g.inSight(u)) ?? structureAt(g, x, y, (s) => !g.may(s.owner) && g.inSight(s));

/** Whom new soldiers can follow. Only right on it, because next to it the ground is meant. */
export const leaderAt = (g: Game, x: number, y: number): Unit | null => unitAt(g, x, y, exact, (u) => g.world.allied(u.owner, g.human));

/** Soldiers that could go into a bunker. */
export const loadableAt = (g: Game, x: number, y: number): Unit | null =>
  unitAt(g, x, y, near, (u) => g.may(u.owner) && u.type !== UT.Builder && u.type !== UT.Howitzer);

/** What a Builder of the player could work on: damaged or unfinished buildings, and damaged Howitzers. */
export const repairableAt = (g: Game, x: number, y: number): Structure | null =>
  structureAt(g, x, y, (s) => (g.mine(s.owner) || g.world.mayRepair(g.human, s)) && (!s.built || s.hp < s.maxHp));
export const repairableGunAt = (g: Game, x: number, y: number): Unit | null => {
  const w = g.world;
  return unitAt(g, x, y, near, (u) => w.mayRepairUnit(g.human, u) && u.hp < w.maxHp(u.owner, u.type, u.elite));
};

/**
 * What a box selects: soldiers, or else Builders, or else buildings. A box around both armies means the player's own;
 * one around nothing but the army of a partner who shares control takes that.
 */
export function inBox(g: Game, b: Box): Things {
  const w = g.world;
  const [army, builders, theirs, theirBuilders]: number[][] = [[], [], [], []];
  const { ky } = g.cam;
  for (let i = 0; i < w.unitHigh; i++) {
    const u = w.units[i];
    if (!free(u) || !g.may(u.owner) || u.x + u.radius < b.x0 || u.x - u.radius > b.x1) continue;
    if (u.y + u.radius < b.y0 || u.y - Math.max(u.radius, g.view.unitRise(u.type) / ky) > b.y1) continue;
    const own = g.mine(u.owner);
    (u.type === UT.Builder ? own ? builders : theirBuilders : own ? army : theirs).push(i);
  }
  const units = [army, builders, theirs, theirBuilders].find((l) => l.length) ?? [];
  if (units.length) return { units, structs: [] };
  const structs = w.structures.filter((s) => s.alive && g.may(s.owner) &&
    s.x + s.look >= b.x0 && s.x - s.look <= b.x1 && s.y + s.look >= b.y0 && s.y - s.look - g.view.roofRise(s) / ky <= b.y1);
  const own = structs.filter((s) => g.mine(s.owner));
  return { units, structs: (own.length ? own : structs).map((s) => s.id) };
}

/** What the next click would hit: something to select, to give an order for or just to look at. */
export function targetAt(g: Game, x: number, y: number, mode: Mode['kind']): Unit | Structure | null {
  switch (mode) {
    case 'normal': {
      const army = g.selectionHasArmy();
      const thing = unitAt(g, x, y, near, (u) => g.may(u.owner) || (army && isFoe(g, u)))
        ?? structureAt(g, x, y, (s) => g.may(s.owner) || (army && isFoeStructure(g, s)));
      return thing ?? (g.selectionHasBuilder() ? targetAt(g, x, y, 'repair') : null) ?? otherAt(g, x, y);
    }
    case 'attack':
      return enemyUnitAt(g, x, y, exact) ?? enemyStructureAt(g, x, y);
    case 'load':
      return loadableAt(g, x, y);
    case 'repair':
      return repairableGunAt(g, x, y) ?? repairableAt(g, x, y);
    default:
      return null;
  }
}
