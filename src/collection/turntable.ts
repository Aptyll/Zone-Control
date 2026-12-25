import type { Plaque } from '../render/three/studio/plaque';
import type { Act, Figure, Frame } from '../render/three/studio/studio';
import { STUDIO } from '../render/three/studio/style';
import { screenShake } from '../settings/list';
import type { SkinUnit } from './catalog';
import { myColor } from './look';

const T = STUDIO.turntable;
const P = STUDIO.plaque;
const RIGHT = 0;
const FRONT = Math.PI / 2;

/** People who asked for less motion see everything in its place at once. */
export const calmMotion = (): boolean => !screenShake.value;

/** How far a picture that hangs in the air is above or below its place. */
export const bob = (time: number): number => (calmMotion() ? 0 : Math.sin(time * P.bob.speed) * P.bob.height);

const ease = (now: number, goal: number, rate: number, dt: number): number => goal + (now - goal) * Math.exp(-rate * dt);

/** A unit in a finish, or a profile picture. */
export type Subject = { unit: SkinUnit; finish?: string } | { picture: string };

type Place = Pick<Figure, 'x' | 'z' | 'yaw' | 'run' | 'ran'>;
type Body = Subject & Place;

type Unit = Extract<Body, { unit: SkinUnit }>;
type Picture = Extract<Body, { picture: string }>;

const isUnit = (b: Body): b is Unit => 'unit' in b;
const isPicture = (b: Body): b is Picture => 'picture' in b;

/** How large it is, and how it stands. */
const shape = (s: Subject): { size: number; up: number; tile: number; turn: number; sway: number } =>
  'unit' in s ? { ...STUDIO.body[s.unit], tile: STUDIO.tile[s.unit], turn: T.turn[s.unit], sway: T.sway.width } : { ...P, sway: P.sway * T.sway.width };

/**
 * One unit on a tile that breathes, sways a little and turns with the mouse. When another unit is asked for it runs
 * in while the first one runs off, and a new finish is painted on from the feet up. A profile picture hangs over the
 * tile, and turns around to show another one.
 */
export class Turntable {
  private on: Body | null = null;
  private off: Body | null = null;
  private wipe: { at: number; finish: string | undefined } | null = null;
  /** The picture that was there before, and how much of the turn to the new one is done, 0 to 1. */
  private flip: { at: number; picture: string } | null = null;
  /** How far the player has turned it, and how long ago. */
  private turned = 0;
  private since = Infinity;
  private clock = 0;
  private size = 0;
  private tile = 0;
  private up = 0;

  /** `frame` tells where in the window it stands. */
  constructor(private readonly frame: () => Frame) {}

  show(what: Subject): void {
    const calm = calmMotion();
    const { on } = this;
    if (on && 'unit' in what && isUnit(on) && on.unit === what.unit) {
      if (on.finish === what.finish) return;
      if (!calm) this.wipe = { at: 0, finish: on.finish };
      this.on = { ...on, finish: what.finish };
      return;
    }
    if (on && 'picture' in what && isPicture(on)) {
      if (on.picture === what.picture) return;
      if (!calm) this.flip = { at: 0, picture: on.picture };
      this.on = { ...on, picture: what.picture };
      return;
    }
    this.off = calm ? null : on;
    this.on = { ...what, x: calm || !on ? 0 : -T.away, z: 0, yaw: FRONT - shape(what).turn, run: 0, ran: 0 };
    this.wipe = this.flip = null;
    this.turned = 0;
    this.since = Infinity;
    this.clock = 0;
    if (calm || !this.size) this.fit(what, 1);
  }

  /** Turns it by a movement of the mouse, in pixels. */
  drag(pixels: number): void {
    this.turned += pixels * T.drag;
    this.since = 0;
  }

  /** Brings camera and tile closer to what fits this one, by a share of the way. */
  private fit(what: Subject, k: number): void {
    const { size, up, tile } = shape(what);
    this.size += (size * T.room - this.size) * k;
    this.up += (up - T.lower - this.up) * k;
    this.tile += (tile - this.tile) * k;
  }

  readonly act: Act = (dt, isHere) => {
    const { on, off } = this;
    this.clock += dt;
    this.since += dt;
    if (off) {
      const step = T.speed * dt;
      this.off = off.x > T.away ? null : { ...off, x: off.x + step, ran: off.ran! + step, run: 1, yaw: ease(off.yaw, RIGHT, T.turnRate, dt) };
    }
    if (on) {
      this.fit(on, 1 - Math.exp(-T.zoomRate * dt));
      if (on.x < 0) {
        // brakes on the last steps
        const speed = Math.min(T.speed, T.speed * 0.25 - on.x * T.brake);
        const step = Math.min(-on.x, speed * dt);
        Object.assign(on, { x: on.x + step, ran: on.ran! + step, run: Math.min(1, speed / T.speed), yaw: RIGHT });
        this.clock = 0;
      } else {
        if (this.since > T.rest) this.turned = ease(this.turned, 0, T.back, dt);
        const { turn, sway } = shape(on);
        const goal = FRONT - turn + (calmMotion() ? 0 : Math.sin(this.clock * T.sway.speed) * sway) - this.turned;
        on.run = ease(on.run!, 0, T.turnRate, dt);
        on.yaw = this.since === 0 ? goal : ease(on.yaw, goal, T.turnRate, dt);
      }
    }
    // the armor of a special skin may still be on its way: the unit waits for it in what it wore before
    if (on && isUnit(on) && !isHere(on) && !calmMotion()) this.wipe ??= { at: 0, finish: undefined };
    else if (this.wipe && (this.wipe.at += dt / T.wipe) > 1) this.wipe = null;
    if (this.flip && (this.flip.at += dt / P.flip) > 1) this.flip = null;
    const bodies = [this.on, this.off].filter((b) => b !== null);
    const frame = this.frame();
    const wide = 2 * this.tile * T.sides * Math.min(1, frame.height / frame.width); // in a narrow window the whole tile has to fit
    return {
      figures: bodies.filter(isUnit),
      plaques: bodies.filter(isPicture).map((b) => this.plaque(b)),
      color: myColor(),
      at: [0, this.up, 0],
      size: Math.max(this.size || STUDIO.body.trooper.size * T.room, wide),
      frame,
      tiles: [{ x: 0, z: 0, half: this.tile, light: 1 }],
      wipe: this.wipe && this.on && isUnit(this.on) ? { height: this.wipe.at * T.top, before: [{ ...this.on, finish: this.wipe.finish }] } : undefined,
    };
  };

  private plaque(b: Picture): Plaque {
    const at = b === this.on && this.flip ? this.flip.at : 1;
    const turned = at * at * (3 - 2 * at); // starts and stops softly
    return { picture: turned < 0.5 ? this.flip!.picture : b.picture, x: b.x, y: P.up + bob(this.clock), z: b.z, yaw: b.yaw - (1 - turned) * Math.PI * 2 };
  }
}
