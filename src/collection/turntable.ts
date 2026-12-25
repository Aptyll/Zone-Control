import type { Act, Figure, Frame } from '../render/three/studio/studio';
import { STUDIO } from '../render/three/studio/style';
import { screenShake } from '../settings/list';
import type { SkinUnit } from './catalog';
import { myColor } from './look';

const T = STUDIO.turntable;
const RIGHT = 0;
const FRONT = Math.PI / 2;

/** People who asked for less motion see everything in its place at once. */
export const calmMotion = (): boolean => !screenShake.value;

const ease = (now: number, goal: number, rate: number, dt: number): number => goal + (now - goal) * Math.exp(-rate * dt);

/**
 * One unit on a tile that breathes, sways a little and turns with the mouse. When another unit is asked for it runs
 * in while the first one runs off, and a new finish is painted on from the feet up.
 */
export class Turntable {
  private on: Figure | null = null;
  private off: Figure | null = null;
  private wipe: { at: number; finish: string | undefined } | null = null;
  /** How far the player has turned it, and how long ago. */
  private turned = 0;
  private since = Infinity;
  private clock = 0;
  private size = 0;
  private tile = 0;
  /** How much of the tile is there: it goes away while there is no unit. */
  private there = 0;
  private up = 0;

  /** `frame` tells where in the window it stands. */
  constructor(private readonly frame: () => Frame) {}

  show(unit: SkinUnit | null, finish?: string): void {
    const calm = calmMotion();
    if (this.on && this.on.unit === unit) {
      if (this.on.finish === finish) return;
      if (!calm) this.wipe = { at: 0, finish: this.on.finish };
      this.on = { ...this.on, finish };
      return;
    }
    const first = !this.on && !this.off;
    this.off = calm ? null : this.on;
    this.on = unit && { unit, finish, x: calm || first ? 0 : -T.away, z: 0, yaw: FRONT - T.turn[unit], run: 0, ran: 0 };
    this.wipe = null;
    this.turned = 0;
    this.since = Infinity;
    this.clock = 0;
    if (unit && (calm || !this.size)) this.fit(unit, 1);
  }

  /** Turns it by a movement of the mouse, in pixels. */
  drag(pixels: number): void {
    this.turned += pixels * T.drag;
    this.since = 0;
  }

  /** Brings camera and tile closer to what fits this unit, by a share of the way. */
  private fit(unit: SkinUnit, k: number): void {
    this.size += (STUDIO.body[unit].size * T.room - this.size) * k;
    this.up += (STUDIO.body[unit].up - T.lower - this.up) * k;
    this.tile += (STUDIO.tile[unit] - this.tile) * k;
  }

  readonly act: Act = (dt) => {
    const { on, off } = this;
    this.clock += dt;
    this.since += dt;
    if (off) {
      const step = T.speed * dt;
      this.off = off.x > T.away ? null : { ...off, x: off.x + step, ran: off.ran! + step, run: 1, yaw: ease(off.yaw, RIGHT, T.turnRate, dt) };
    }
    if (on) {
      this.fit(on.unit, 1 - Math.exp(-T.zoomRate * dt));
      if (on.x < 0) {
        // brakes on the last steps
        const speed = Math.min(T.speed, T.speed * 0.25 - on.x * T.brake);
        const step = Math.min(-on.x, speed * dt);
        Object.assign(on, { x: on.x + step, ran: on.ran! + step, run: Math.min(1, speed / T.speed), yaw: RIGHT });
        this.clock = 0;
      } else {
        if (this.since > T.rest) this.turned = ease(this.turned, 0, T.back, dt);
        const sway = calmMotion() ? 0 : Math.sin(this.clock * T.sway.speed) * T.sway.width;
        on.run = ease(on.run!, 0, T.turnRate, dt);
        on.yaw = this.since === 0 ? FRONT - T.turn[on.unit] + sway - this.turned : ease(on.yaw, FRONT - T.turn[on.unit] + sway - this.turned, T.turnRate, dt);
      }
    }
    this.there = calmMotion() ? Number(!!on) : ease(this.there, on ? 1 : 0, T.turnRate, dt);
    if (this.wipe && (this.wipe.at += dt / T.wipe) > 1) this.wipe = null;
    const figures = [this.on, this.off].filter((f) => f !== null);
    const frame = this.frame();
    const wide = 2 * this.tile * T.sides * Math.min(1, frame.height / frame.width); // in a narrow window the whole tile has to fit
    return {
      figures,
      color: myColor(),
      at: [0, this.up, 0],
      size: Math.max(this.size || STUDIO.body.trooper.size * T.room, wide),
      frame,
      tiles: [{ x: 0, z: 0, half: this.tile, light: 1, alpha: this.there }],
      wipe: this.wipe && this.on ? { height: this.wipe.at * T.top, before: [{ ...this.on, finish: this.wipe.finish }] } : undefined,
    };
  };
}
