import { COMBAT, LIMITS, ST, UNIT_STATS, UT } from '../config';
import { Order, Structure, type Unit } from './entities';
import { hypot, sq } from './exact';
import type { World } from './world';

/** Anything that can shoot or be shot. Units are round (`radius`), buildings square (`half`). */
export type Body = Unit | Structure;

/** What gets shot first. Among equals, the nearest. */
export const RANK = { Building: 0, Bunker: 1, Builder: 2, Armed: 3 } as const;

const MAX_UNIT_RADIUS = Math.max(...UNIT_STATS.map((s) => s.radius));

/** Distance from edge to edge. Weapon and search ranges are measured like this. */
export function gap(a: Body, b: Body): number {
  const h = a.half + b.half;
  return hypot(Math.max(Math.abs(a.x - b.x) - h, 0), Math.max(Math.abs(a.y - b.y) - h, 0)) - a.radius - b.radius;
}

/**
 * What soldiers, garrisons, turrets and Howitzers shoot at when nobody tells them. The rules are StarCraft II's own, see
 * "Choosing targets" in docs/design/original-reference.md.
 */
export class Targeting {
  private near = new Int32Array(LIMITS.maxUnits);
  private standing: Structure[] = [];
  /** Soldiers shooting out of each building, by building id. */
  private gunners: number[] = [];
  // the best target of a search so far
  private best: Body | null = null;
  private bestRank = -1;
  private bestGap = 0;

  constructor(private readonly w: World) {}

  /** Call once per tick, before anyone looks for a target. */
  update(): void {
    const { units, structures, unitHigh } = this.w;
    this.standing.length = 0;
    for (const s of structures) {
      this.gunners[s.id] = 0;
      if (s.alive) this.standing.push(s);
    }
    for (let i = 0; i < unitHigh; i++) if (units[i].alive && units[i].inside >= 0) this.gunners[units[i].inside]++;
  }

  /** Sentry turrets, and bunkers with soldiers inside. */
  private isGun(s: Structure): boolean {
    return s.type === ST.Turret ? s.built : this.gunners[s.id] > 0;
  }

  rank(t: Body): number {
    if (t instanceof Structure) return this.isGun(t) ? RANK.Armed : t.type === ST.Bunker ? RANK.Bunker : RANK.Building;
    if (t.type !== UT.Builder) return RANK.Armed;
    // a Builder that repairs a gun is as dangerous as the gun; the only units it can repair are Howitzers
    return t.order === Order.Repair && t.target >= 0 && (!t.targetIsStruct || this.isGun(this.w.structures[t.target])) ? RANK.Armed : RANK.Builder;
  }

  /**
   * The target to have now, or null if there is none. The one so far stays while it is in range, unless something more
   * dangerous is in range too. Otherwise it is the best one within `reach`, which may be farther than the weapon shoots.
   * `min` is a gun's dead zone.
   */
  choose(from: Body, now: Body | null, range: number, reach = range, min = 0): Body | null {
    const d = now ? gap(from, now) : 0;
    if (!now || d < min || d > range) return this.find(from, min, reach);
    const rank = this.rank(now);
    return rank === RANK.Armed ? now : this.find(from, min, range, rank) ?? now;
  }

  /** The best target between two distances, or null. Only what ranks above `above` counts. */
  find(from: Body, min: number, max: number, above = -1): Body | null {
    const { w, near } = this;
    this.best = null;
    this.bestRank = above;
    this.bestGap = -1; // so that nothing ties with `above`
    const n = w.hash.query(from.x, from.y, max + from.radius + from.half * Math.SQRT2 + MAX_UNIT_RADIUS, near);
    for (let k = 0; k < n; k++) this.weigh(from, w.units[near[k]], min, max);
    for (const s of this.standing) this.weigh(from, s, min, max);
    return this.best;
  }

  private weigh(from: Body, t: Body, min: number, max: number): void {
    const { w } = this;
    if (!t.alive || w.allied(t.owner, from.owner)) return;
    const d = gap(from, t);
    if (d < min || d > max) return;
    const rank = this.rank(t);
    if (rank < this.bestRank || (rank === this.bestRank && d >= this.bestGap)) return;
    if (!(t instanceof Structure ? w.fog.footprintVisible(from.owner, t) : w.fog.isVisible(from.owner, t.x, t.y))) return;
    this.best = t;
    this.bestRank = rank;
    this.bestGap = d;
  }

  /** What the nearest shooting soldier of the same player is shooting at, or null: for soldiers who see no enemy from where they are. */
  help(u: Unit): Body | null {
    const { w, near } = this;
    const n = w.hash.query(u.x, u.y, COMBAT.helpRadius, near);
    let best: Body | null = null;
    let bestD = Infinity;
    for (let k = 0; k < n; k++) {
      const v = w.units[near[k]];
      if (v === u || !v.alive || v.owner !== u.owner || v.type === UT.Builder) continue;
      const d = sq(v.x - u.x) + sq(v.y - u.y);
      if (d >= bestD) continue;
      const t = w.targetOf(v);
      if (!t || this.rank(t) < RANK.Builder || gap(v, t) > w.unitRange(v.owner, v.type, v.elite)) continue;
      best = t;
      bestD = d;
    }
    return best;
  }
}
