import { DT, SIM_HZ, UT, type UnitType } from '../config';
import type { Camera } from '../render/camera';
import { screenShake } from '../settings/list';
import { Order, type Unit } from '../sim/entities';
import { World } from '../sim/world';

/**
 * Something to look at behind a page of the main menu: a small world of its own that nobody plays on, and where the
 * camera is in it. A page brings one along with `stage`, see pages.ts.
 */
export interface Stage {
  readonly world: World;
  /**
   * Lets time pass and aims the camera, usually with `Camera.shot`. `mouse` is where it is in the window, -1 to 1.
   * Returns how far the world is on the way to its next step, for smooth drawing.
   */
  update(dt: number, mouse: [number, number]): number;
  /** Looks around, by a movement of the mouse in pixels. */
  drag?(pixels: number): void;
}

/** A soldier's place: steps to the right of its bunker's middle and toward the viewer, and where it looks. */
type Spot = [type: UnitType, right: number, front: number, facing: number];

/**
 * Looks at the squad from low down. `width` is how much of the window the scene needs, as a multiple of its height, and
 * `detail` asks for the best models there are.
 */
const LOOK = { eye: [48.5, 2.9, 214], at: [39.6, 2.25, 198], fov: 19.5, up: -0.03, width: 0.96, reach: 32, fade: [70, 400], detail: 60 } as const;
/**
 * A page that wants the scene in a part of the window puts the class `scene-part` on that part. The camera then shows
 * this much more and looks this much higher, because such a page is about the background.
 */
const APART = { more: 0.5, up: -0.03 };
const SQUAD: Spot[] = [
  [UT.Brute, 2.7, 12.6, 1.3], [UT.Trooper, -0.2, 11.6, 1.4], [UT.Sniper, 5, 12.1, 1.15],
  [UT.Raider, 2.9, 9, 1.25], [UT.Howitzer, -4.9, 3, 2.4],
];
/** The partner's soldiers, before the door of the bunker in the distance. Further left they would stand under the logo, and further right behind the Howitzer. */
const PARTNER: Spot[] = [[UT.Brute, 2.5, 11.4, 1.3], [UT.Raider, 4.8, 12, 1.2], [UT.Trooper, 0.4, 9.2, 1.4], [UT.Trooper, 3.2, 8.4, 1.2]];
/** From above, in the 2D view: how much of the board fits into the window, and its middle as steps from the bunker. */
const FLAT = { height: 38, right: 2, front: 2 };
/** Every so many seconds a new soldier marches past the squad and off to the partner, until that bunker hides it. The stops are steps from the player's bunker. */
const MARCH = { every: 8, stops: [[-9, 7], [-17, -36], [-32.7, -36]] };
/** The camera wanders this far to each side of its place, in this many seconds there and back, and follows the mouse a little. */
const DRIFT = { by: 0.55, seconds: 38 };
const FOLLOW = { x: 0.7, up: 0.25, seconds: 0.6 };
/** Dragged with the mouse, the camera goes around the squad: radians per pixel, and how far to each side. After `rest` seconds it returns, at this rate. */
const AROUND = { drag: 0.004, most: 0.6, rest: 2.5, back: 1.6 };

/**
 * The player's bunker and soldiers, with the partner's in the distance. One soldier after the other leaves the bunker,
 * as in a match.
 */
export class Camp implements Stage {
  readonly world = new World({ humanPlayer: true, mode: 'teams' });
  /** Everybody who keeps a place, whoever pushes past. */
  private posted = new Map<Unit, [number, number]>();
  /** When the next soldier may come out. */
  private next = 0;
  private acc = 0;
  private time = 0;
  /** How far the mouse has pulled the camera, -1 to 1. */
  private pull = [0, 0];
  /** How far the camera was dragged around the squad, in radians, and seconds since. */
  private turned = 0;
  private since = Infinity;
  /** The part of the window that the menu or the settings leave free, as shares of its width, and whether it is a page about the background, 0 to 1. */
  private free = { from: 0, to: 1, apart: 0 };

  constructor(private readonly cam: Camera, private readonly low: boolean) {
    const w = this.world;
    const partner = w.players.findIndex((p) => p.id !== 0 && p.team === w.players[0].team);
    this.place(0, SQUAD);
    this.place(partner, PARTNER);
    for (const u of w.units) if (u.alive) this.posted.set(u, [u.x, u.y]);
    const [hx, hy] = w.starts[0];
    for (const [i, [dx, dy]] of MARCH.stops.entries()) w.issue({ t: 'rally', player: 0, x: hx + dx, y: hy + dy, queue: i > 0 });
  }

  private place(player: number, spots: Spot[]): void {
    const [hx, hy] = this.world.starts[player];
    for (const [type, right, front, facing] of spots) {
      const u = this.world.spawnUnit(player, type, hx + right, hy + front);
      if (u) u.facing = u.turret = facing;
    }
  }

  private step(): void {
    const w = this.world;
    for (const u of w.units) if (u.alive && u.order === Order.Idle && !this.posted.has(u)) w.killUnit(u, -1);
    for (const s of w.structures) s.makesUnits = s.owner === 0 && w.time >= this.next;
    w.step();
    if (w.events.some((e) => e.t === 'spawn')) this.next = w.time + MARCH.every;
    w.events.length = 0;
    for (const [u, [x, y]] of this.posted) {
      u.x = x;
      u.y = y;
    }
  }

  update(dt: number, mouse: [number, number]): number {
    this.time += dt;
    this.acc += dt;
    for (let n = 0; this.acc >= DT && n < 8; n++, this.acc -= DT) this.step();
    this.aim(dt, mouse);
    return Math.min(1, this.acc * SIM_HZ);
  }

  drag(pixels: number): void {
    this.turned = Math.max(-AROUND.most, Math.min(AROUND.most, this.turned + pixels * AROUND.drag));
    this.since = 0;
  }

  private aim(dt: number, mouse: [number, number]): void {
    const { cam, pull, free } = this;
    const k = 1 - Math.exp(-dt / FOLLOW.seconds);
    const el = document.querySelector('#settings:not([inert]) .set-card') ?? document.querySelector('.scene-part') ?? document.querySelector('.home-main');
    const box = el?.getBoundingClientRect();
    if (box?.width) {
      const apart = el!.classList.contains('scene-part');
      const goal = apart ? { from: box.left / cam.w, to: box.right / cam.w, apart: 1 } : { from: box.right / cam.w, to: 1, apart: 0 };
      // there at once in the first picture, and later it glides over
      for (const i of ['from', 'to', 'apart'] as const) free[i] += (goal[i] - free[i]) * (this.time === dt ? 1 : k);
    }
    const wide = (free.to - free.from) * (cam.w / cam.h);
    const middle = (free.from + free.to - 1) / 2;
    if (!this.low) {
      const [hx, hy] = this.world.starts[0];
      cam.zoom = (cam.h * Math.min(1, wide)) / FLAT.height;
      cam.x = hx + FLAT.right - (middle * cam.w) / cam.zoom;
      cam.y = hy + FLAT.front;
      return;
    }
    // people who asked for less motion get a still picture
    const move = screenShake.value ? 1 : 0;
    pull[0] += (mouse[0] * move - pull[0]) * k;
    pull[1] += (mouse[1] * move - pull[1]) * k;
    const sway = Math.sin((this.time * 2 * Math.PI) / DRIFT.seconds) * DRIFT.by * move;
    if ((this.since += dt) > AROUND.rest) this.turned *= Math.exp(-AROUND.back * dt);
    const [x, up, y] = LOOK.eye;
    const [mx, , my] = LOOK.at;
    const [dx, dy] = [x + sway + pull[0] * FOLLOW.x - mx, y - my];
    const [c, s] = [Math.cos(this.turned), Math.sin(this.turned)];
    cam.zoom = LOOK.detail;
    cam.shot = {
      eye: [mx + dx * c - dy * s, up - pull[1] * FOLLOW.up, my + dy * c + dx * s],
      at: [...LOOK.at],
      fov: LOOK.fov * Math.max(1, LOOK.width / wide) * (1 + APART.more * free.apart),
      shift: [middle, -LOOK.up - APART.up * free.apart],
      reach: LOOK.reach,
      fade: [...LOOK.fade],
    };
  }
}
