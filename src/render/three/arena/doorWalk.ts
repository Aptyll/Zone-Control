import { LIMITS, SIM_HZ, ST } from '../../../config';
import type { Unit } from '../../../sim/entities';
import type { World } from '../../../sim/world';
import { BUNKER } from './bunkerDesigns';
import { HANGAR } from './pieces';
import { ARENA } from './style';

/** How far from its bunker's edge a unit can appear and still count as having come out of it. */
const NEAR = 4.5;
/** Where on the deck a unit starts and how far off its middle it may leave, on a hangar of the modeled size. */
const DECK = 0.6;
/** A unit cannot move this far in one frame, so a jump means its slot now holds another unit. */
const REUSED = 6;
const DOOR = BUNKER ? 0.5 : 1.4;
const WALLS = BUNKER?.outline ?? HANGAR;

/** Corner points from the middle of a bunker to (x, y): out of the door, then round the building if the unit is beside or behind it. */
export function wayOut([bx, by, k]: [number, number, number], x: number, y: number): Array<[number, number]> {
  const { clear } = ARENA.exit;
  const side = x < bx ? -1 : 1;
  const wall = WALLS.side * k + clear;
  const front = by + WALLS.front * k + clear;
  const back = by - WALLS.back * k - clear;
  const pts: Array<[number, number]> = [[bx, by + DECK * k]];
  if (y < front) {
    // drawn just past the ramp, then level with the side wall
    pts.push([bx + side * Math.min(DOOR * k, Math.abs(x - bx)), front]);
    if (Math.abs(x - bx) < wall || y < front - clear) pts.push([bx + side * Math.max(wall, Math.min(Math.abs(x - bx), wall + 1)), front - clear]);
    if (Math.abs(x - bx) < wall && y < by) pts.push([bx + side * wall, Math.max(y, back)]);
  } else {
    pts.push([bx + Math.max(-DOOR * k, Math.min(DOOR * k, x - bx)), by + WALLS.front * k]);
  }
  pts.push([x, y]);
  return pts;
}

/**
 * Makes new units walk out of their bunker's door. The simulation places them beside the bunker on the
 * side they are headed for; that is unchanged. For the first moment they are only drawn on a path that
 * starts on the hangar deck, goes round the building and joins their real position.
 */
export class DoorWalk {
  readonly pos: [number, number] = [0, 0];
  /** Which way the unit from the last `step` call walks and how fast, or null when it is not on its way out. */
  walk: { yaw: number; speed: number } | null = null;
  /** How far under the floor the unit from the last `step` call still is: 0, or less while it comes up through an open bunker. */
  height = 0;
  private rising = new Float32Array(LIMITS.maxUnits);
  /** Share of the way out that is done, 0..1. */
  private done = new Float32Array(LIMITS.maxUnits).fill(1);
  /** The bunker a unit came from: its position and its size against the modeled hangar. */
  private from: Array<[number, number, number]> = [];
  private alive = new Uint8Array(LIMITS.maxUnits);
  /** Owner and real position last frame, to notice a slot that was reused between two frames. */
  private last = new Float32Array(LIMITS.maxUnits * 3);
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
    this.height = 0;
    if (!u.alive) {
      this.alive[i] = 0;
      return p;
    }
    const o = i * 3;
    const reused = this.last[o] !== u.owner || Math.hypot(x - this.last[o + 1], y - this.last[o + 2]) > REUSED;
    this.last[o] = u.owner;
    this.last[o + 1] = x;
    this.last[o + 2] = y;
    if (!this.alive[i] || reused) {
      this.alive[i] = 1;
      this.done[i] = 1;
      const s = this.started ? this.door(u, world) : null;
      if (s) {
        this.done[i] = 0;
        this.rising[i] = BUNKER?.lift ? 1 : 0;
        this.from[i] = s;
      }
    }
    if (this.done[i] >= 1) return p;
    if (this.rising[i] > 0) {
      const [bx, by, k] = this.from[i];
      this.rising[i] = Math.max(0, this.rising[i] - dt / ARENA.exit.riseSeconds);
      this.height = -BUNKER!.lift * k * this.rising[i];
      this.walk = { yaw: Math.PI / 2, speed: 0 };
      p[0] = bx;
      p[1] = by + DECK * k;
      return p;
    }
    const path = wayOut(this.from[i], x, y);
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

  /** Units already on the board when a match opens did not just walk out of anything. */
  endFrame(): void {
    this.started = true;
  }

  private door(u: Unit, world: World): [number, number, number] | null {
    for (const s of world.structures) {
      if (!s.alive || !s.built || s.type !== ST.Bunker || s.owner !== u.owner) continue;
      const d = Math.max(Math.abs(u.x - s.x), Math.abs(u.y - s.y)) - s.half;
      // a bunker that made a unit in the last few ticks has a long way to go to the next one
      if (d < NEAR && s.spawnTimer > SIM_HZ / 2) return [s.x, s.y, s.half / HANGAR.half];
    }
    return null;
  }
}
