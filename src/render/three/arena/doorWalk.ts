import { LIMITS, SIM_HZ, ST } from '../../../config';
import type { Unit } from '../../../sim/entities';
import type { World } from '../../../sim/world';
import { ARENA } from './style';

/** How far from its bunker's edge a unit can appear and still count as having come out of it. */
const NEAR = 4.5;
/** Outline of the hangar model from its center (see `hangarGeometry`), and where on its deck a unit starts. */
const HANGAR = { side: 3.35, front: 4.35, back: 3.4 };
const DECK = 0.6;

/**
 * Makes new units walk out of their bunker's door. The simulation places them beside the bunker on the
 * side they are headed for; that is unchanged. For the first moment they are only drawn on a path that
 * starts on the hangar deck, goes round the building and joins their real position.
 */
export class DoorWalk {
  readonly pos: [number, number] = [0, 0];
  /** Which way the unit from the last `step` call walks and how fast, or null when it is not on its way out. */
  walk: { yaw: number; speed: number } | null = null;
  /** Share of the way out that is done, 0..1. */
  private done = new Float32Array(LIMITS.maxUnits).fill(1);
  private from: Array<[number, number]> = [];
  private alive = new Uint8Array(LIMITS.maxUnits);
  private started = false;

  reset(): void {
    this.alive.fill(0);
    this.done.fill(1);
    this.started = false;
  }

  /** Call for every slot every frame. Returns where to draw the unit. */
  step(i: number, u: Unit, x: number, y: number, dt: number, world: World): [number, number] {
    const p = this.pos;
    p[0] = x;
    p[1] = y;
    this.walk = null;
    if (!u.alive) {
      this.alive[i] = 0;
      return p;
    }
    if (!this.alive[i]) {
      this.alive[i] = 1;
      this.done[i] = 1;
      const s = this.started ? this.door(u, world) : null;
      if (s) {
        this.done[i] = 0;
        this.from[i] = s;
      }
    }
    if (this.done[i] >= 1) return p;
    const path = this.path(this.from[i], x, y);
    let length = 0;
    for (let k = 1; k < path.length; k++) length += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]);
    const speed = Math.max(ARENA.exit.speed, length / ARENA.exit.maxSeconds);
    this.done[i] = Math.min(1, this.done[i] + (speed * dt) / Math.max(length, 0.01));
    let left = this.done[i] * length;
    for (let k = 1; k < path.length; k++) {
      const [ax, ay] = path[k - 1];
      const dx = path[k][0] - ax;
      const dy = path[k][1] - ay;
      const d = Math.hypot(dx, dy);
      if (left <= d || k === path.length - 1) {
        const f = d > 0 ? Math.min(1, left / d) : 1;
        p[0] = ax + dx * f;
        p[1] = ay + dy * f;
        this.walk = { yaw: Math.atan2(dy, dx), speed };
        break;
      }
      left -= d;
    }
    return p;
  }

  /** Corner points from the deck to (x, y): out of the door, then round the building if the unit is beside or behind it. */
  private path([bx, by]: [number, number], x: number, y: number): Array<[number, number]> {
    const { clear } = ARENA.exit;
    const side = x < bx ? -1 : 1;
    const wall = HANGAR.side + clear;
    const front = by + HANGAR.front + clear;
    const back = by - HANGAR.back - clear;
    const pts: Array<[number, number]> = [[bx, by + DECK]];
    if (y < front) {
      // drawn just past the ramp, then level with the side wall
      pts.push([bx + side * Math.min(1.4, Math.abs(x - bx)), front]);
      if (Math.abs(x - bx) < wall || y < front - clear) pts.push([bx + side * Math.max(wall, Math.min(Math.abs(x - bx), wall + 1)), front - clear]);
      if (Math.abs(x - bx) < wall && y < by) pts.push([bx + side * wall, Math.max(y, back)]);
    } else {
      pts.push([bx + Math.max(-1.4, Math.min(1.4, x - bx)), by + HANGAR.front]);
    }
    pts.push([x, y]);
    return pts;
  }

  /** Units already on the board when a match opens did not just walk out of anything. */
  endFrame(): void {
    this.started = true;
  }

  private door(u: Unit, world: World): [number, number] | null {
    for (const s of world.structures) {
      if (!s.alive || !s.built || s.type !== ST.Bunker || s.owner !== u.owner) continue;
      const d = Math.max(Math.abs(u.x - s.x), Math.abs(u.y - s.y)) - s.half;
      // a bunker that made a unit in the last few ticks has a nearly full timer
      if (d < NEAR && s.spawnTimer > SIM_HZ) return [s.x, s.y];
    }
    return null;
  }
}
