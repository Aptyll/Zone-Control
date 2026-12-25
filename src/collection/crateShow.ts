import type { Act, Figure, Frame, Shot } from '../render/three/studio/studio';
import { STUDIO } from '../render/three/studio/style';
import type { Item, SkinUnit } from './catalog';
import { myColor } from './look';
import { calmMotion } from './turntable';

const C = STUDIO.opening;
/** Who runs first: the outer ones, so nobody stands in the way. */
const ORDER = [0, 2, 1];
const FRONT = Math.PI / 2;

const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const toward = (now: number, goal: number, rate: number, dt: number): number => goal + (now - goal) * Math.exp(-rate * dt);

/** One of the things in the crate, on its way between the crate and its tile. */
interface Prize {
  item: Item;
  /** Undefined for a profile picture, which stands on its tile as a plate. */
  unit?: SkinUnit;
  /** Middle of its tile and half the tile's width. */
  x: number;
  half: number;
  /** Who runs out first, 0, 1, 2. */
  turn: number;
  /** How far along the way out it is, 0 to 1, how far it has come, and how fast it goes. */
  way: number;
  ran: number;
  run: number;
  yaw: number;
  /** Brightness of the line on its tile. */
  light: number;
}

interface Dust { x: number; z: number; vx: number; vz: number; size: number; age: number }

/** The way out: straight down the ramp, then in a curve to the tile at `x`. `turn` is who goes first. Returns the spot and the direction of the way there. */
function path(x: number, turn: number, way: number): { x: number; z: number; dx: number; dz: number } {
  const [inside, door, tile] = [C.crate + 0.9 - turn * 1.1, C.crate + 3.3, C.tiles];
  const side = Math.sign(x) * 0.5; // they wait side by side and leave the same way
  const straight = 0.5;
  if (way < straight) return { x: side, z: inside + ((door - inside) * way) / straight, dx: 0, dz: (door - inside) / straight };
  const t = (way - straight) / (1 - straight);
  const [cx, cz] = [side + x * 0.05, tile - 0.5];
  return {
    x: (1 - t) ** 2 * side + 2 * t * (1 - t) * cx + t * t * x,
    z: (1 - t) ** 2 * door + 2 * t * (1 - t) * cz + t * t * tile,
    dx: (-2 * (1 - t) * side + 2 * (1 - 2 * t) * cx + 2 * t * x) / (1 - straight),
    dz: (-2 * (1 - t) * door + 2 * (1 - 2 * t) * cz + 2 * t * tile) / (1 - straight),
  };
}

/**
 * What happens when a crate is opened, as an act for the studio: it drops from above, its front falls open, and the
 * soldiers in it run to their tiles. After the choice the others go back inside, the crate leaves, and the camera
 * goes to the one that stays.
 */
export class CrateShow {
  readonly prizes: Prize[];
  /** Index of the prize under the mouse. */
  hover = -1;
  private chosen = -1;
  private time = 0;
  private landed = false;
  private opened = false;
  /** Seconds since the choice. */
  private since = 0;
  private crate = { x: 0, y: C.height as number, z: C.crate, open: 0 };
  private dust: Dust[] = [];
  private shake = 0;
  private view = { x: 0, y: 0, size: 0 };

  /** `frame` is the part of the window the show has. `onStep` hears the crate land and open. */
  constructor(items: readonly Item[], private readonly frame: () => Frame, private readonly onStep: (what: 'land' | 'open' | 'leave') => void) {
    const halves = items.map((i) => (i.slot === 'picture' ? C.picture : STUDIO.tile[i.slot.slice('skin.'.length) as SkinUnit]));
    let x = -(halves.reduce((n, h) => n + 2 * h, 0) + C.gap * (items.length - 1)) / 2;
    this.prizes = items.map((item, i) => {
      const half = halves[i];
      x += half;
      const p: Prize = { item, unit: item.slot === 'picture' ? undefined : (item.slot.slice('skin.'.length) as SkinUnit), x, half, turn: items.length === 3 ? ORDER[i] : i, way: 0, ran: 0, run: 0, yaw: FRONT, light: 0 };
      x += half + C.gap;
      return p;
    });
    if (calmMotion()) this.skip();
  }

  /** True once everything stands on its tile and can be chosen. */
  get settled(): boolean {
    return this.prizes.every((p) => p.way >= 1);
  }

  /** Jumps to the moment everything stands on its tile. */
  skip(): void {
    if (this.chosen >= 0) return;
    this.time = Math.max(this.time, C.fall + C.wait + C.ramp);
    this.crate.y = 0;
    this.crate.open = 1;
    this.landed = this.opened = true;
    for (const p of this.prizes) Object.assign(p, { way: 1, run: 0 });
  }

  /** Keeps one of them. */
  choose(index: number): void {
    this.skip();
    this.chosen = index;
    this.since = 0;
  }

  readonly act: Act = (dt) => {
    this.time += dt;
    this.moveCrate(dt);
    this.prizes.forEach((p, i) => this.movePrize(p, i, dt));
    this.moveDust(dt);
    return { ...this.shot(dt), frame: this.frame() };
  };

  private moveCrate(dt: number): void {
    const { crate } = this;
    if (this.chosen >= 0) {
      this.since += dt;
      const back = calmMotion() || this.prizes.every((p, i) => i === this.chosen || p.way <= 0);
      if (!back) return;
      crate.open = Math.max(0, crate.open - dt / C.ramp);
      if (crate.open > 0) return;
      if (crate.y === 0) this.onStep('leave');
      crate.y += (C.leave.start + crate.y * C.leave.gain) * dt;
      return;
    }
    const fall = this.time / C.fall;
    if (fall < 1) {
      crate.y = C.height * (1 - fall * fall);
      return;
    }
    if (!this.landed) {
      this.landed = true;
      crate.y = 0;
      this.shake = 1;
      this.puff();
      this.onStep('land');
    }
    const open = (this.time - C.fall - C.wait) / C.ramp;
    if (open <= 0) return;
    if (!this.opened) {
      this.opened = true;
      this.onStep('open');
    }
    // it falls like a real door, and jumps a little when it hits the floor
    const after = open - 1;
    crate.open = after < 0 ? open * open : 1 - Math.max(0, Math.sin(Math.min(1, after / 0.5) * Math.PI)) * 0.03;
  }

  private movePrize(p: Prize, i: number, dt: number): void {
    const kept = i === this.chosen;
    p.light = toward(p.light, kept || i === this.hover ? 1 : p.way >= 1 && this.chosen < 0 ? 0.45 : 0, 10, dt);
    if (this.chosen >= 0 && !kept) {
      this.go(p, -1, dt);
      return;
    }
    const start = C.fall + C.wait + C.ramp + C.after * p.turn;
    if (p.way < 1) {
      if (this.time > start) this.go(p, 1, dt);
      return;
    }
    p.run = toward(p.run, 0, 10, dt);
    p.yaw = toward(p.yaw, FRONT - (p.unit ? STUDIO.turntable.turn[p.unit] : 0), 9, dt);
  }

  /** A step on the way out (1) or back (-1). */
  private go(p: Prize, sign: 1 | -1, dt: number): void {
    if (calmMotion()) p.way = sign > 0 ? 1 : 0;
    const at = path(p.x, p.turn, p.way);
    const length = Math.hypot(at.dx, at.dz);
    // the last steps are slower
    const speed = C.speed * (sign > 0 ? Math.min(1, 0.35 + (1 - p.way) * 4) : 1);
    p.way = clamp(p.way + (sign * speed * dt) / length);
    p.ran += speed * dt;
    p.run = toward(p.run, speed / C.speed, 14, dt);
    const goal = Math.atan2(sign * at.dz, sign * at.dx);
    const turn = Math.atan2(Math.sin(goal - p.yaw), Math.cos(goal - p.yaw));
    p.yaw += turn * (1 - Math.exp(-(sign > 0 ? 14 : 11) * dt));
  }

  private puff(): void {
    const { count, speed, size } = STUDIO.dust;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const v = speed * (0.6 + Math.random() * 0.8);
      this.dust.push({ x: c * 1.9, z: C.crate + s * 2.3, vx: c * v, vz: s * v, size: size * (0.7 + Math.random() * 0.6), age: 0 });
    }
  }

  private moveDust(dt: number): void {
    const { seconds } = STUDIO.dust;
    for (const d of this.dust) {
      d.age += dt;
      const slow = Math.exp(-3 * dt);
      d.x += d.vx * dt;
      d.z += d.vz * dt;
      d.vx *= slow;
      d.vz *= slow;
      d.size += dt * 1.4;
    }
    this.dust = this.dust.filter((d) => d.age < seconds);
    this.shake = toward(this.shake, 0, 7, dt);
  }

  /** The camera shows the whole row, and after the choice only the one that stays. */
  private shot(dt: number): Shot {
    const { prizes, view } = this;
    const { width, height } = this.frame();
    const kept = prizes[this.chosen];
    const wide = prizes[prizes.length - 1].x + prizes[prizes.length - 1].half - prizes[0].x + prizes[0].half + 0.6;
    const row = Math.max(C.size, (wide * Math.min(width, height)) / width);
    const goal = kept ? { x: kept.x, y: kept.unit ? STUDIO.body[kept.unit].up : 1, size: (kept.unit ? STUDIO.body[kept.unit].size : 2.2) * C.close } : { x: 0, y: C.up, size: row };
    if (!view.size || calmMotion()) Object.assign(view, goal);
    for (const k of ['x', 'y', 'size'] as const) view[k] = toward(view[k], goal[k], C.camera, dt);
    const out = prizes.filter((p) => p.way > 0 || this.crate.open > 0);
    const figures: Figure[] = out.filter((p) => p.unit).map((p) => {
      const at = path(p.x, p.turn, p.way);
      return { unit: p.unit!, finish: p.item.finish, x: at.x, z: at.z, yaw: p.yaw, run: p.run, ran: p.ran };
    });
    const tremble = this.shake * C.shake;
    return {
      figures,
      color: myColor(),
      at: [view.x + Math.sin(this.time * 71) * tremble, view.y + Math.sin(this.time * 83) * tremble, C.tiles - 0.6],
      size: view.size,
      tiles: prizes.map((p) => ({ x: p.x, z: C.tiles, half: p.half, light: p.light })),
      crate: this.crate.y < C.height ? this.crate : undefined,
      dust: this.dust.map((d) => ({ x: d.x, y: 0.25, z: d.z, size: d.size, alpha: STUDIO.dust.alpha * (1 - d.age / STUDIO.dust.seconds) ** 2 })),
    };
  }
}
