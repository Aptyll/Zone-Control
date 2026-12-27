import { CONTROLS, SIM_HZ } from '../config';
import { OWN_GROUPS } from '../settings/keys';
import type { Structure, Unit } from '../sim/entities';
import type { World } from '../sim/world';

/** Soldiers and Builders, or buildings: never both, like the selection. */
export interface OwnGroup {
  readonly units: Set<number>;
  readonly structs: Set<number>;
}

/** The groups the player makes, on 6 to 0. Only this browser knows them: an order names the soldiers it is for. */
export class OwnGroups {
  private readonly groups = new Map<string, OwnGroup>(OWN_GROUPS.map((id) => [id, { units: new Set(), structs: new Set() }]));

  get(id: string): OwnGroup | undefined {
    return this.groups.get(id);
  }

  clear(): void {
    for (const g of this.groups.values()) {
      g.units.clear();
      g.structs.clear();
    }
  }

  set(id: string, from: OwnGroup): void {
    const to = this.groups.get(id)!;
    to.units.clear();
    to.structs.clear();
    this.add(id, from);
  }

  /** False when that would put soldiers and buildings together. */
  add(id: string, from: OwnGroup): boolean {
    const to = this.groups.get(id)!;
    if (from.units.size ? to.structs.size : to.units.size) return false;
    for (const u of from.units) to.units.add(u);
    for (const s of from.structs) to.structs.add(s);
    return true;
  }

  /** After every step, because the numbers of the dead go to new soldiers later. */
  prune(w: World, mine: (owner: number) => boolean): void {
    for (const g of this.groups.values()) {
      for (const id of g.units) if (!w.units[id].alive || !mine(w.units[id].owner)) g.units.delete(id);
      for (const id of g.structs) if (!w.structures[id].alive || !mine(w.structures[id].owner)) g.structs.delete(id);
    }
  }
}

interface Spot { x: number; y: number }
interface Thing extends Spot { lastHitTick: number }

/** Was hit a moment ago. */
export const underFire = (t: { lastHitTick: number }, tick: number): boolean => tick - t.lastHitTick < CONTROLS.fire.seconds * SIM_HZ;

/**
 * Where a group stands, for the camera: first the place with most of it, then the next one, and so on. `reach` is how
 * far around the middle the camera sees. The average of everybody would often be the empty ground between two armies.
 */
export function places(things: readonly Thing[], reach: number, tick: number): Spot[] {
  const weight = (t: Thing): number => (underFire(t, tick) ? CONTROLS.fire.weight : 1);
  const found: Spot[] = [];
  for (let left = [...things]; left.length;) {
    let best = { x: 0, y: 0, n: 0 };
    for (const a of left) {
      let x = 0;
      let y = 0;
      let n = 0;
      for (const b of left) {
        if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 > reach * reach) continue;
        const k = weight(b);
        x += k * b.x;
        y += k * b.y;
        n += k;
      }
      if (n > best.n) best = { x: x / n, y: y / n, n };
    }
    found.push({ x: best.x, y: best.y });
    const rest = left.filter((t) => (t.x - best.x) ** 2 + (t.y - best.y) ** 2 > reach * reach);
    // the middle of a ring can be out of reach of everybody in it
    left = rest.length < left.length ? rest : rest.slice(1);
  }
  return found;
}

/**
 * Where to look when those of a group who stand at `at` are in a fight: between them and whom they shoot at. The enemy
 * bunker they attack was otherwise at the edge of the view or behind the console.
 */
export function toFight(w: World, group: ReadonlyArray<Unit | Structure>, at: Spot, reach: number): Spot {
  const near = (t: Spot) => (t.x - at.x) ** 2 + (t.y - at.y) ** 2 <= reach * reach;
  let [x, y, n] = [0, 0, 0];
  for (const u of group) {
    if (!('target' in u) || u.target < 0 || !near(u)) continue;
    const foe = u.targetIsStruct ? w.structures[u.target] : w.units[u.target];
    if (!foe?.alive || w.allied(foe.owner, u.owner) || !near(foe)) continue;
    x += foe.x;
    y += foe.y;
    n++;
  }
  const share = n && CONTROLS.facing;
  return { x: at.x + (x / (n || 1) - at.x) * share, y: at.y + (y / (n || 1) - at.y) * share };
}
