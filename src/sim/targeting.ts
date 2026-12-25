import { COMBAT, LIMITS, SIM_HZ, ST, UNIT_STATS, UT } from '../config';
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
  private howitzers: Unit[] = [];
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
    this.howitzers.length = 0;
    for (let i = 0; i < unitHigh; i++) {
      const u = units[i];
      if (!u.alive) continue;
      if (u.inside >= 0) this.gunners[u.inside]++;
      if (u.type === UT.Howitzer) this.howitzers.push(u);
    }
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
    const n = w.hash.queryOthers(w.players[from.owner].team, from.x, from.y, max + from.radius + from.half * Math.SQRT2 + MAX_UNIT_RADIUS, near);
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

  /** The enemy to go for when a soldier sees none from where it is but its friends are in a fight, or null. */
  help(u: Unit): Body | null {
    const fight = this.fightNear(u);
    if (u.order === Order.AttackMove) return fight;
    const at = fight ?? this.raidNear(u);
    if (!at) return null;
    // an idle soldier stays if it would have to turn back before it gets there
    const reach = COMBAT.idleLeash + this.w.unitRange(u.owner, u.type, u.elite);
    return hypot(at.x - u.anchorX, at.y - u.anchorY) <= reach ? this.partIn(u, at) : null;
  }

  /**
   * What the nearest soldier of the same player who shoots is shooting at. Idle soldiers who stand together fight together:
   * with no shooter around them they follow a friend who is on the way, so in a big army the word gets to the last row.
   * Nobody runs after the shells of a Howitzer, which land far away.
   */
  private fightNear(u: Unit): Body | null {
    const { w, near } = this;
    const idle = u.order !== Order.AttackMove;
    const n = w.hash.query(u.x, u.y, COMBAT.helpRadius, near);
    let best: Body | null = null;
    let bestD = Infinity;
    let shoots = false;
    for (let k = 0; k < n; k++) {
      const v = w.units[near[k]];
      if (v === u || !v.alive || v.owner !== u.owner || v.type === UT.Builder || v.type === UT.Howitzer) continue;
      const d = sq(v.x - u.x) + sq(v.y - u.y);
      if (shoots && d >= bestD) continue;
      const t: Body | undefined = v.target < 0 ? undefined : v.targetIsStruct ? w.structures[v.target] : w.units[v.target];
      if (!t) continue;
      const far = gap(v, t);
      const inRange = far <= w.unitRange(v.owner, v.type, v.elite);
      // only behind somebody who is closer to the enemy, so there is always one in front who sees it
      if (!inRange && (shoots || !idle || d >= bestD || far >= gap(u, t))) continue;
      // last, because most friends are out already and looking up who sees the target takes longest
      if (!w.targetOf(v) || this.rank(t) < RANK.Builder) continue;
      best = t;
      bestD = d;
      shoots = inRange;
    }
    return best;
  }

  /**
   * Whoever shoots at a building or Howitzer of the same player that an idle soldier stands next to, the closest of them.
   * Not a sentry turret: it burns out by itself, and running at it costs more than it does to the building.
   */
  private raidNear(u: Unit): Body | null {
    this.best = null;
    this.bestGap = Infinity;
    for (const s of this.standing) this.seekRaider(u, s, COMBAT.raidSight);
    for (const h of this.howitzers) this.seekRaider(u, h, COMBAT.gunRaidSight);
    return this.best;
  }

  private seekRaider(u: Unit, own: Body, sight: number): void {
    const { w, near } = this;
    if (own.owner !== u.owner || w.tick - own.lastHitTick >= SIM_HZ || gap(u, own) > COMBAT.helpRadius) return;
    const isStruct = own instanceof Structure;
    const n = w.hash.query(own.x, own.y, sight, near);
    for (let k = 0; k < n; k++) {
      const v = w.units[near[k]];
      // (a Builder that repairs it has it as its target too)
      if (!v.alive || v.target !== own.id || v.targetIsStruct !== isStruct || w.allied(v.owner, u.owner)) continue;
      const d = gap(u, v);
      if (d >= this.bestGap || !w.fog.isVisible(u.owner, v.x, v.y)) continue;
      this.best = v;
      this.bestGap = d;
    }
  }

  /**
   * Whom an idle soldier goes for in the fight around `at`: the enemy closest to it, so that the army spreads out along the
   * front. Null if enough friends are closer already: a single soldier does not pull a whole army away. A building or a Howitzer
   * needs everybody.
   */
  private partIn(u: Unit, at: Body): Body | null {
    if (at instanceof Structure) return at;
    const { w, near } = this;
    const way = hypot(u.x - at.x, u.y - at.y);
    const around = 2 * COMBAT.helpRadius;
    const n = w.hash.query(at.x, at.y, Math.max(way, around), near);
    let friends = 0;
    let enemies = 0;
    let closest = at;
    let closestD = way;
    for (let k = 0; k < n; k++) {
      const v = w.units[near[k]];
      if (!v.alive || v.type === UT.Builder) continue;
      const d = hypot(v.x - at.x, v.y - at.y);
      if (w.allied(v.owner, u.owner)) {
        if (d < way && v.target >= 0 && !v.targetIsStruct) friends++;
      } else if (d < around && w.fog.isVisible(u.owner, v.x, v.y)) {
        enemies += v.type === UT.Howitzer ? Infinity : 1; // as tough as a building
        const away = hypot(u.x - v.x, u.y - v.y);
        if (away >= closestD) continue;
        closest = v;
        closestD = away;
      }
    }
    return friends < COMBAT.helpOdds * enemies ? closest : null;
  }
}
