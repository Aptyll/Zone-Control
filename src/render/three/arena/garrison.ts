import { LIMITS } from '../../../config';
import type { Projectile, Structure, Unit } from '../../../sim/entities';
import type { World } from '../../../sim/world';
import { BUNKER, type BunkerDesign } from './bunkerDesigns';
import { wayOut } from './doorWalk';
import { HANGAR } from './pieces';
import { ARENA } from './style';

const TAU = Math.PI * 2;
/** Directions are measured from the door, so a walk from spot to spot never crosses it. */
const FRONT = Math.PI / 2;
const fromDoor = (a: number) => (((a - FRONT) % TAU) + TAU) % TAU;
const turn = (a: number) => Math.abs(((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI);

type Point = [x: number, y: number, h: number];

interface Soldier {
  bunker: number;
  /** Index into the design's firing spots, or -1 when they are all taken. */
  post: number;
  /** Direction on the walkway, from the door. */
  angle: number;
  /** The way in or out that is being walked, and how much of it is done in world units. */
  path: Point[] | null;
  length: number;
  gone: number;
  leaving: boolean;
  cooldown: number;
  sinceShot: number;
}

/**
 * Draws the soldiers inside a bunker: they walk in through the door, stand at its firing spots, shoot from
 * there and walk out again. Drawing only. In the simulation a soldier is inside or outside at once, and
 * range, damage and room inside are untouched.
 */
export class Garrison {
  readonly pos: Point = [0, 0, 0];
  /** Which way the soldier from the last `step` call looks and how fast it walks, or null to use the simulation's facing. */
  walk: { yaw: number; speed: number } | null = null;
  private soldiers = new Map<number, Soldier>();
  private last = new Float32Array(LIMITS.maxUnits * 2);
  /** Shots that left a firing spot, by projectile slot: how far the spot is from where the simulation launched them. */
  private shots = new Map<number, { sx: number; sy: number; dx: number; dy: number; h: number }>();
  private started = false;

  constructor(private design: BunkerDesign) {}

  static create(): Garrison | null {
    return BUNKER && new Garrison(BUNKER);
  }

  reset(): void {
    this.soldiers.clear();
    this.shots.clear();
    this.started = false;
  }

  endFrame(): void {
    this.started = true;
  }

  /** Seconds since a soldier inside last fired. Opponents only see soldiers that are shooting. */
  sinceShot(i: number): number {
    return this.soldiers.get(i)?.sinceShot ?? 99;
  }

  /** Call for every slot every frame with the simulation's position. True when the soldier is drawn at `pos` instead. */
  step(i: number, u: Unit, x: number, y: number, dt: number, world: World): boolean {
    this.walk = null;
    let m = this.soldiers.get(i);
    if (!u.alive) {
      if (m) this.soldiers.delete(i);
      return false;
    }
    if (m && u.inside !== m.bunker && !m.leaving) {
      const s = world.structures[m.bunker];
      if (!s?.alive || m.post < 0) {
        this.soldiers.delete(i);
        return false;
      }
      m.path = [this.spot(m, s), ...this.outside(s, x, y)];
      this.measure(m, true);
    }
    if (u.inside >= 0 && (!m || m.leaving)) {
      const s = world.structures[u.inside];
      m = { bunker: u.inside, post: this.free(u.inside), angle: 0, path: null, length: 0, gone: 0, leaving: false, cooldown: u.cooldown, sinceShot: 99 };
      this.soldiers.set(i, m);
      if (m.post >= 0) {
        const p = this.design.posts[m.post];
        m.angle = fromDoor(Math.atan2(p[1], p[0]));
        if (this.started) {
          m.path = [...this.outside(s, this.last[i * 2], this.last[i * 2 + 1]).reverse(), this.spot(m, s)];
          this.measure(m, false);
        }
      }
    }
    if (!m) {
      this.last[i * 2] = x;
      this.last[i * 2 + 1] = y;
      return false;
    }

    m.sinceShot += dt;
    if (u.cooldown > m.cooldown) m.sinceShot = 0;
    m.cooldown = u.cooldown;
    if (m.path) {
      // the end of the way out follows the real position, which keeps moving
      if (m.leaving) m.path[m.path.length - 1] = [x, y, 0];
      if (this.advance(m, dt)) return true;
      m.path = null;
      if (m.leaving) {
        this.soldiers.delete(i);
        this.last[i * 2] = x;
        this.last[i * 2 + 1] = y;
        return false;
      }
    }
    const s = world.structures[m.bunker];
    this.stand(m, u, s, dt);
    return true;
  }

  /** True while the soldier has no firing spot of its own and stays out of sight. */
  hidden(i: number): boolean {
    const m = this.soldiers.get(i);
    return !!m && !m.leaving && m.post < 0;
  }

  /** Call when a soldier inside fires, right after the simulation launched the shot. */
  fired(i: number, u: Unit, world: World): void {
    const m = this.soldiers.get(i);
    const s = world.structures[u.inside];
    if (!m || m.post < 0 || !s) return;
    const sx = s.x + Math.cos(u.facing) * s.half;
    const sy = s.y + Math.sin(u.facing) * s.half;
    const [x, y, h] = this.spot(m, s);
    for (let k = 0; k < world.projHigh; k++) {
      const p = world.projectiles[k];
      const old = this.shots.get(k);
      if (!p.alive || p.owner !== u.owner || Math.abs(p.sx - sx) > 0.01 || Math.abs(p.sy - sy) > 0.01 || (old && old.sx === p.sx && old.sy === p.sy)) continue;
      const reach = ARENA.garrison.muzzle;
      this.shots.set(k, { sx: p.sx, sy: p.sy, dx: x + Math.cos(u.facing) * reach - p.sx, dy: y + Math.sin(u.facing) * reach - p.sy, h });
      return;
    }
  }

  /** Where to draw a shot from a firing spot, as an offset that shrinks to nothing at its target. Null for every other shot. */
  shot(k: number, p: Projectile, x: number, y: number): Point | null {
    const o = this.shots.get(k);
    if (!o) return null;
    if (!p.alive || o.sx !== p.sx || o.sy !== p.sy) {
      this.shots.delete(k);
      return null;
    }
    const left = Math.hypot(p.tx - x, p.ty - y) / Math.max(0.01, Math.hypot(p.tx - p.sx, p.ty - p.sy));
    const f = Math.min(1, left);
    return [o.dx * f, o.dy * f, o.h * f];
  }

  private free(bunker: number): number {
    const taken = new Set<number>();
    for (const m of this.soldiers.values()) if (m.bunker === bunker && !m.leaving) taken.add(m.post);
    return this.design.posts.findIndex((_, k) => !taken.has(k));
  }

  private outside(s: Structure, x: number, y: number): Point[] {
    return wayOut([s.x, s.y, s.half / HANGAR.half], x, y).map(([a, b]) => [a, b, 0]);
  }

  private spot(m: Soldier, s: Structure): Point {
    const k = s.half / HANGAR.half;
    const [px, pz] = this.design.walkway?.(m.angle + FRONT) ?? this.design.posts[m.post];
    return [s.x + px * k, s.y + pz * k, this.design.stand * k];
  }

  private measure(m: Soldier, leaving: boolean): void {
    const p = m.path!;
    m.length = 0;
    for (let k = 1; k < p.length; k++) m.length += Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]);
    m.gone = 0;
    m.leaving = leaving;
  }

  /** Moves along the path. False once it is walked. */
  private advance(m: Soldier, dt: number): boolean {
    const { speed, maxSeconds } = ARENA.exit;
    const v = Math.max(speed, m.length / maxSeconds);
    m.gone += v * dt;
    let left = m.gone;
    const p = m.path!;
    for (let k = 1; k < p.length; k++) {
      const dx = p[k][0] - p[k - 1][0];
      const dy = p[k][1] - p[k - 1][1];
      const d = Math.hypot(dx, dy);
      if (left < d) {
        const f = left / d;
        this.pos[0] = p[k - 1][0] + dx * f;
        this.pos[1] = p[k - 1][1] + dy * f;
        this.pos[2] = p[k - 1][2] + (p[k][2] - p[k - 1][2]) * f;
        this.walk = { yaw: Math.atan2(dy, dx), speed: v };
        return true;
      }
      left -= d;
    }
    return false;
  }

  /** Stands at a firing spot. On a walkway, walks to the free spot that faces the enemy best. */
  private stand(m: Soldier, u: Unit, s: Structure, dt: number): void {
    if (m.post < 0) return;
    const G = ARENA.garrison;
    const { posts, walkway } = this.design;
    const look = Math.atan2(posts[m.post][1], posts[m.post][0]);
    if (walkway && m.sinceShot === 0) {
      const taken = new Set<number>();
      for (const o of this.soldiers.values()) if (o !== m && o.bunker === m.bunker && !o.leaving) taken.add(o.post);
      let best = turn(look - u.facing) - G.settle;
      posts.forEach(([x, z], k) => {
        const off = turn(Math.atan2(z, x) - u.facing);
        if (!taken.has(k) && off < best) {
          best = off;
          m.post = k;
        }
      });
    }
    const goal = fromDoor(Math.atan2(posts[m.post][1], posts[m.post][0]));
    const [ox, oy] = this.spot(m, s);
    if (walkway) m.angle += Math.max(-G.turnSpeed * dt, Math.min(G.turnSpeed * dt, goal - m.angle));
    const p = this.spot(m, s);
    this.pos[0] = p[0];
    this.pos[1] = p[1];
    this.pos[2] = p[2];
    const moved = Math.hypot(p[0] - ox, p[1] - oy);
    if (moved > 1e-3 && dt > 0) this.walk = { yaw: Math.atan2(p[1] - oy, p[0] - ox), speed: moved / dt };
    else if (m.sinceShot > G.watch) this.walk = { yaw: Math.atan2(posts[m.post][1], posts[m.post][0]), speed: 0 };
  }
}
