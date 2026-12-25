import type { Act, Figure, Frame, Shot } from '../render/three/studio/studio';
import { STUDIO } from '../render/three/studio/style';
import { isLegendary, unitOf, type Item, type SkinUnit } from './catalog';
import { myColor } from './look';
import { bob, calmMotion } from './turntable';

const C = STUDIO.opening;
const P = STUDIO.plaque;
/** Who runs first: the outer ones, so nobody stands in the way. */
const ORDER = [0, 2, 1];
const FRONT = Math.PI / 2;

const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const toward = (now: number, goal: number, rate: number, dt: number): number => goal + (now - goal) * Math.exp(-rate * dt);

/** One of the things in the crate, on its way between the crate and its tile. */
interface Prize {
  item: Item;
  /** Undefined for a profile picture or a background, which fly. */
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
  /** Brightness of the line on its tile, and how much of the tile is there. */
  light: number;
  tile: number;
}

interface Dust { x: number; z: number; vx: number; vz: number; size: number; age: number }

/** Half the width of the tile an item stands on, how high its middle is, and what the camera shows of it. */
function spaceOf({ slot }: Item): { tile: number; up: number; size: number } {
  const unit = unitOf(slot);
  if (unit) return { ...STUDIO.body[unit], tile: STUDIO.tile[unit] };
  return slot === 'background' ? { ...P, ...STUDIO.wide } : P;
}
const halfOf = (item: Item): number => spaceOf(item).tile;

/** The items as they stand next to each other. Of three, a legendary one is in the middle, or else the largest. */
export function inRow(items: readonly Item[]): Item[] {
  const row = [...items].sort((a, b) => Number(isLegendary(a)) - Number(isLegendary(b)) || halfOf(a) - halfOf(b));
  return row.length === 3 ? [row[0], row[2], row[1]] : row;
}

/** The way out: straight down the ramp, then in a curve to the tile. Returns the spot and the direction of the way there. */
function path({ x, unit, turn, item }: Pick<Prize, 'x' | 'unit' | 'turn' | 'item'>, way: number): { x: number; z: number; dx: number; dz: number } {
  // soldiers wait side by side; a Howitzer comes from the dark behind them, through the back wall
  const inside = C.crate + (unit === 'howitzer' ? C.deep : 0.9 - turn * 1.1);
  const [door, tile] = [C.crate + 3.3, C.tiles];
  const side = Math.sign(Math.round(x)) * (unit ? 0.5 : item.slot === 'picture' ? 0.3 : 0); // a picture fills most of the door, and a background all of it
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

/** How much of the way between the door and the tile is done, 0 to 1. A picture turns and rises only there, or it would hit the door. */
const afterDoor = (way: number): number => clamp((way - 0.45) / 0.55);

/**
 * What happens when a crate is opened, as an act for the studio: it drops from above, its front falls open, the
 * soldiers in it run to their tiles, and pictures fly to their own. A legendary one takes its time and comes last.
 * After the choice the others go back inside, the crate leaves, and the camera goes to the one that stays.
 */
export class CrateShow {
  readonly prizes: Prize[];
  /** Index of the prize under the mouse. */
  hover = -1;
  private chosen = -1;
  private time = 0;
  /** Seconds it has waited for the armor of a special skin. */
  private waited = 0;
  private landed = false;
  private opened = false;
  private crate = { x: 0, y: C.height as number, z: C.crate, open: 0 };
  private dust: Dust[] = [];
  private shake = 0;
  private view = { x: 0, y: 0, size: 0 };

  /** `frame` is the part of the window the show has. `onStep` hears what happens. */
  constructor(items: readonly Item[], private readonly frame: () => Frame, private readonly onStep: (what: 'land' | 'open' | 'legend' | 'leave') => void) {
    const halves = items.map(halfOf);
    let x = -(halves.reduce((n, h) => n + 2 * h, 0) + C.gap * (items.length - 1)) / 2;
    this.prizes = items.map((item, i) => {
      const half = halves[i];
      x += half;
      const p: Prize = { item, unit: unitOf(item.slot) ?? undefined, x, half, turn: items.length === 3 ? ORDER[i] : i, way: 0, ran: 0, run: 0, yaw: FRONT, light: 0, tile: 1 };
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
    if (!calmMotion()) return;
    Object.assign(this.crate, { y: C.height, open: 0 });
    this.prizes.forEach((p, i) => i === index || Object.assign(p, { way: 0, tile: 0 }));
  }

  readonly act: Act = (dt, isHere) => {
    const missing = this.prizes.filter(({ unit, item }) => unit && !isHere({ unit, finish: item.finish }));
    if (this.time > 0 || !missing.length || (this.waited += dt) > C.patience) this.time += dt;
    this.moveCrate(dt);
    this.prizes.forEach((p, i) => this.movePrize(p, i, dt));
    this.moveDust(dt);
    return { ...this.shot(dt), frame: this.frame() };
  };

  private moveCrate(dt: number): void {
    const { crate } = this;
    if (this.chosen >= 0) {
      if (this.prizes.some((p, i) => i !== this.chosen && p.way > 0)) return;
      crate.open = Math.max(0, crate.open - dt / C.ramp);
      if (crate.open > 0) return;
      if (crate.y === 0) this.onStep('leave');
      crate.y = Math.min(C.height, crate.y + (C.leave.start + crate.y * C.leave.gain) * dt);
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
      if (p.way < 0.5) p.tile = toward(p.tile, 0, 6, dt);
      this.go(p, -1, dt);
      return;
    }
    if (p.way < 1) {
      const start = C.fall + C.wait + C.ramp + C.after * p.turn + (isLegendary(p.item) ? C.legend.wait : 0);
      if (this.time <= start) return;
      if (p.way === 0 && isLegendary(p.item)) this.onStep('legend');
      this.go(p, 1, dt);
      return;
    }
    p.run = toward(p.run, 0, 10, dt);
    const turn = p.unit ? STUDIO.turntable.turn[p.unit] : P.turn;
    p.yaw = toward(p.yaw, FRONT - turn * (i === this.hover && !kept ? 1 - C.look : 1), 9, dt);
  }

  /** A step on the way out (1) or back (-1). */
  private go(p: Prize, sign: 1 | -1, dt: number): void {
    const at = path(p, p.way);
    const length = Math.hypot(at.dx, at.dz);
    const reverse = sign < 0 && p.unit === 'howitzer'; // it does not turn around, it backs up
    const out = afterDoor(p.way);
    // the last steps are slower
    const speed = C.speed * (sign < 0 ? 1 : Math.min(isLegendary(p.item) ? C.legend.pace : 1, 0.35 + (1 - p.way) * 4));
    p.way = clamp(p.way + (sign * speed * dt) / length);
    p.ran += reverse ? -speed * dt : speed * dt;
    p.run = toward(p.run, speed / C.speed, 14, dt);
    if (!p.unit) {
      p.yaw = FRONT - P.turn - (1 - out) * Math.PI * 2; // one turn on the way
      return;
    }
    const goal = reverse ? FRONT : Math.atan2(sign * at.dz, sign * at.dx);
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

  /** The camera shows the whole row, comes a little closer while a legendary one walks out, and after the choice shows only the one that stays. */
  private shot(dt: number): Shot {
    const { prizes, view } = this;
    const { width, height } = this.frame();
    const kept = prizes[this.chosen];
    const wide = (prizes[prizes.length - 1].x + prizes[prizes.length - 1].half - prizes[0].x + prizes[0].half) * C.sides;
    const row = Math.max(C.size, (wide * Math.min(width, height)) / width);
    const walk = prizes.some((p) => isLegendary(p.item) && p.way > 0 && p.way < C.legend.until);
    const goal = kept ? { x: kept.x, y: spaceOf(kept.item).up - STUDIO.turntable.lower, size: spaceOf(kept.item).size * C.close } : { x: 0, y: C.up, size: walk ? row * C.legend.close : row };
    if (!view.size || calmMotion()) Object.assign(view, goal);
    for (const k of ['x', 'y', 'size'] as const) view[k] = toward(view[k], goal[k], C.camera, dt);
    const out = prizes.filter((p) => p.way > 0 || this.crate.open > 0);
    const figures: Figure[] = out.filter((p) => p.unit).map((p) => {
      const at = path(p, p.way);
      return { unit: p.unit!, finish: p.item.finish, x: at.x, z: at.z, yaw: p.yaw, run: p.run, ran: p.ran };
    });
    const plaques = out.filter((p) => !p.unit).map((p) => {
      const at = path(p, p.way);
      return { picture: p.item.id, x: at.x, y: P.up + Math.sin(afterDoor(p.way) * Math.PI) * P.arc + bob(this.time), z: at.z, yaw: p.yaw };
    });
    const tremble = this.shake * C.shake;
    return {
      figures,
      plaques,
      color: myColor(),
      at: [view.x + Math.sin(this.time * 71) * tremble, view.y + Math.sin(this.time * 83) * tremble, C.tiles - 0.6],
      size: view.size,
      tiles: prizes.map((p) => ({ x: p.x, z: C.tiles, half: p.half, light: p.light, alpha: p.tile })),
      crate: this.crate.y < C.height ? this.crate : undefined,
      dust: this.dust.map((d) => ({ x: d.x, y: 0.25, z: d.z, size: d.size, alpha: STUDIO.dust.alpha * (1 - d.age / STUDIO.dust.seconds) ** 2 })),
    };
  }
}
