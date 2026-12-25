import { LIMITS } from '../../../config';
import type { Projectile, Structure, Unit } from '../../../sim/entities';
import type { World } from '../../../sim/world';
import { BARREL, BUNKER, PORTS, portAt, slitAngle } from './bunker';
import { wayOut } from './doorWalk';
import { ARENA } from './style';

const TAU = Math.PI * 2;
/** Signed smallest turn, -PI..PI. */
const wrap = (a: number) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

interface Soldier {
  bunker: number;
  /** Gun port it uses, or -1 when they are all taken. */
  port: number;
  /** The way in or out that is being walked, and how much of it is done in world units. */
  path: Array<[number, number]> | null;
  length: number;
  gone: number;
  leaving: boolean;
  cooldown: number;
  sinceShot: number;
  /** How far its gun is out of the slit, 0..1. */
  out: number;
  /** Tip of its gun at its last shot: x, y and height. */
  tip: [number, number, number] | null;
}

export interface Gun {
  x: number;
  y: number;
  height: number;
  yaw: number;
  /** World size of the bunker against its model. */
  scale: number;
  /** Tip of the barrel. */
  tip: [x: number, y: number];
  sinceShot: number;
}

/**
 * Draws who is inside a bunker: soldiers walk in through the door and are gone, then their guns come out of the
 * slits that face the enemy. Drawing only. In the simulation a soldier is inside or outside at once, and range,
 * damage and room inside are untouched.
 */
export class Garrison {
  /** Where to draw the soldier from the last `step` call, while it walks through the door. */
  readonly pos: [number, number] = [0, 0];
  walk: { yaw: number; speed: number } | null = null;
  private soldiers = new Map<number, Soldier>();
  private last = new Float32Array(LIMITS.maxUnits * 2);
  /** Flying shots that left a slit, by projectile slot: how far the gun is from where the simulation launched them. */
  private shots = new Map<number, { sx: number; sy: number; dx: number; dy: number; h: number }>();
  /** Lit slits per bunker, one bit each. */
  private lit = new Map<number, number>();
  private started = false;

  reset(): void {
    this.soldiers.clear();
    this.shots.clear();
    this.lit.clear();
    this.started = false;
  }

  /** Call after the structures are drawn and before the units. */
  begin(): void {
    this.lit.clear();
  }

  endFrame(): void {
    this.started = true;
  }

  /** Slits that showed light last frame. */
  light(bunker: number): number {
    return this.lit.get(bunker) ?? 0;
  }

  /** Call for every slot every frame with the simulation's position. True while the soldier walks in or out and is drawn at `pos`. */
  step(i: number, u: Unit, x: number, y: number, dt: number, world: World): boolean {
    this.walk = null;
    let m = this.soldiers.get(i);
    if (!u.alive) {
      if (m) this.soldiers.delete(i);
      return false;
    }
    if (m && u.inside !== m.bunker && !m.leaving) {
      const s = world.structures[m.bunker];
      if (!s?.alive) {
        this.soldiers.delete(i);
        return false;
      }
      this.go(m, this.outside(s, x, y), true);
    }
    if (u.inside >= 0 && (!m || m.leaving)) {
      const s = world.structures[u.inside];
      m = { bunker: u.inside, port: -1, path: null, length: 0, gone: 0, leaving: false, cooldown: u.cooldown, sinceShot: 99, out: 0, tip: null };
      this.soldiers.set(i, m);
      m.port = this.free(m);
      if (this.started) this.go(m, this.outside(s, this.last[i * 2], this.last[i * 2 + 1]).reverse(), false);
    }
    if (!m) {
      this.last[i * 2] = x;
      this.last[i * 2 + 1] = y;
      return false;
    }

    m.sinceShot += dt;
    if (u.cooldown > m.cooldown) {
      m.sinceShot = 0;
      this.aim(m, u.facing);
    }
    m.cooldown = u.cooldown;
    if (m.path) {
      // the end of the way out follows the real position, which keeps moving
      if (m.leaving) m.path[m.path.length - 1] = [x, y];
      if (this.advance(m, dt)) return true;
      m.path = null;
      if (m.leaving) {
        this.soldiers.delete(i);
        this.last[i * 2] = x;
        this.last[i * 2 + 1] = y;
      }
    }
    return false;
  }

  /**
   * The gun of a soldier inside, or null when none shows. `known` is true for a bunker whose soldiers the player
   * may count: its slits stay lit and its guns stay half out. Anyone else's show only while they shoot.
   */
  gun(i: number, u: Unit, dt: number, world: World, known: boolean): Gun | null {
    const m = this.soldiers.get(i);
    if (!m || m.leaving || m.port < 0) return null;
    const G = ARENA.garrison;
    const firing = m.sinceShot < G.watch;
    const goal = firing ? 1 : known && !m.path ? G.rest : 0;
    m.out += Math.max(-G.gunSpeed * dt, Math.min(G.gunSpeed * dt, goal - m.out));
    // a shot on the first frame must not come out of an empty slit
    if (m.sinceShot === 0) m.out = 1;
    if (m.out <= 0) return null;
    this.lit.set(m.bunker, this.light(m.bunker) | (1 << (PORTS[m.port].slit - 1)));
    return this.place(m, u, world.structures[m.bunker]);
  }

  /** Call when a soldier inside fires, right after the simulation launched the shot. */
  fired(i: number, u: Unit, world: World): void {
    const m = this.soldiers.get(i);
    const s = world.structures[u.inside];
    if (!m || !s) return;
    this.aim(m, u.facing);
    if (m.port < 0) return;
    m.out = 1;
    const gun = this.place(m, u, s);
    m.tip = [gun.tip[0], gun.tip[1], gun.height];
    for (let k = 0; k < world.projHigh; k++) {
      const p = world.projectiles[k];
      if (p.alive && p.shooter === i) this.shots.set(k, { sx: p.sx, sy: p.sy, dx: gun.tip[0] - p.sx, dy: gun.tip[1] - p.sy, h: gun.height });
    }
  }

  /** Where the last shot of a soldier inside left its gun: x, y and height. Null for everyone outside. */
  muzzle(i: number): readonly [number, number, number] | null {
    const m = this.soldiers.get(i);
    return m && !m.leaving ? m.tip : null;
  }

  /** Where to draw a flying shot from a slit: an offset that shrinks to nothing at its target, and its height above `flat`. Null for every other shot. */
  shot(k: number, p: Projectile, x: number, y: number, flat: number): [dx: number, dy: number, dh: number] | null {
    const o = this.shots.get(k);
    if (!o) return null;
    if (!p.alive || o.sx !== p.sx || o.sy !== p.sy) {
      this.shots.delete(k);
      return null;
    }
    const f = Math.min(1, Math.hypot(p.tx - x, p.ty - y) / Math.max(0.01, Math.hypot(p.tx - p.sx, p.ty - p.sy)));
    return [o.dx * f, o.dy * f, (o.h - flat) * f];
  }

  /** Ports other soldiers in the same bunker use. */
  private taken(m: Soldier): Set<number> {
    const t = new Set<number>();
    for (const o of this.soldiers.values()) if (o !== m && o.bunker === m.bunker && !o.leaving) t.add(o.port);
    return t;
  }

  private free(m: Soldier): number {
    const t = this.taken(m);
    return PORTS.findIndex((_, k) => !t.has(k));
  }

  /** Moves to the free port that faces a direction best, unless the one it has is nearly as good. */
  private aim(m: Soldier, facing: number): void {
    const taken = this.taken(m);
    const off = (port: number) => Math.abs(wrap(slitAngle(PORTS[port].slit) - facing));
    let best = m.port < 0 ? Infinity : off(m.port) - ARENA.garrison.settle;
    PORTS.forEach((_, k) => {
      const o = off(k);
      // the margin keeps equally good ports in their order
      if (taken.has(k) || o >= best - 1e-6) return;
      best = o;
      m.port = k;
    });
  }

  private place(m: Soldier, u: Unit, s: Structure): Gun {
    const G = ARENA.garrison;
    const k = s.look / BUNKER.half;
    const [px, pz, ph] = portAt(m.port);
    const slit = slitAngle(PORTS[m.port].slit);
    const yaw = m.sinceShot < G.watch ? slit + Math.max(-G.swing, Math.min(G.swing, wrap(u.facing - slit))) : slit;
    const back = (1 - m.out) * BARREL + G.recoil * Math.exp(-m.sinceShot * 14);
    const x = s.x + (px - Math.cos(yaw) * back) * k;
    const y = s.y + (pz - Math.sin(yaw) * back) * k;
    return { x, y, height: ph * k, yaw, scale: k, tip: [x + Math.cos(yaw) * BARREL * k, y + Math.sin(yaw) * BARREL * k], sinceShot: m.sinceShot };
  }

  private outside(s: Structure, x: number, y: number): Array<[number, number]> {
    return wayOut([s.x, s.y, s.look / BUNKER.half], x, y);
  }

  private go(m: Soldier, path: Array<[number, number]>, leaving: boolean): void {
    m.path = path;
    m.length = 0;
    for (let k = 1; k < path.length; k++) m.length += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]);
    m.gone = 0;
    m.leaving = leaving;
  }

  /** Moves along the path. False once it is walked. */
  private advance(m: Soldier, dt: number): boolean {
    const v = Math.max(ARENA.exit.speed, m.length / ARENA.exit.maxSeconds);
    m.gone += v * dt;
    let left = m.gone;
    const p = m.path!;
    for (let k = 1; k < p.length; k++) {
      const dx = p[k][0] - p[k - 1][0];
      const dy = p[k][1] - p[k - 1][1];
      const d = Math.hypot(dx, dy);
      if (left < d) {
        this.pos[0] = p[k - 1][0] + (dx * left) / d;
        this.pos[1] = p[k - 1][1] + (dy * left) / d;
        this.walk = { yaw: Math.atan2(dy, dx), speed: v };
        return true;
      }
      left -= d;
    }
    return false;
  }
}
