import { SIM_HZ, ST, type Difficulty, type Mode } from '../config';
import type { MatchSetup, Order } from '../net/protocol';
import { MatchSim } from '../net/sim';
import { AIController, levelFor } from '../sim/ai';
import type { SimEvent } from '../sim/entities';
import type { Moment } from '../sim/matchLog';
import { World, isInstant, type Command } from '../sim/world';

/** What a match alone against the computer starts from. */
export interface SoloSetup {
  seed?: number;
  mode: Mode;
  difficulty: Difficulty;
  randomCorners: boolean;
}

/** Orders by the tick they were given on, in the order they were given. */
export type Orders = Array<readonly [tick: number, order: Order]>;

/**
 * A match to watch again: where it started and every order people gave. The simulation does the rest, because the same
 * start and orders always give the same match. That only holds for the same rules, so `rules` names the ones it was
 * played with, and other versions of the game cannot play it.
 */
export interface Tape {
  /** Of the match in the history. */
  id: string;
  /** When it was saved, in milliseconds since 1970. */
  at: number;
  rules: string;
  /** The seat of the player who watches. */
  me: number;
  solo?: SoloSetup;
  online?: MatchSetup;
  orders: Orders;
  /** The last tick. */
  end: number;
  /** By seat; null for computer players and for the player alone at this computer. */
  names: Array<string | null>;
  marks: Mark[];
}

/** A big moment. `x` and `y` are where it happened, if this browser saw it. */
export type Mark = Moment & { x?: number; y?: number };

/** One running match that can be moved on step by step. */
export interface Sim {
  readonly world: World;
  step(orders: readonly Order[]): void;
}

export function soloWorld(setup: SoloSetup, prepare?: (w: World) => void): { world: World; ais: AIController[] } {
  const { seed, mode, randomCorners, difficulty } = setup;
  const world = new World({ seed, humanPlayer: true, mode, randomCorners });
  prepare?.(world);
  return { world, ais: world.players.filter((p) => p.isAI).map((p) => new AIController(p.id, levelFor(world, p.id, difficulty))) };
}

/** Takes orders exactly like `Game.act`: some work at once, the others with the next step. */
export class SoloSim implements Sim {
  readonly world: World;
  private readonly ais: AIController[];

  constructor(setup: SoloSetup) {
    const { world, ais } = soloWorld(setup);
    this.world = world;
    this.ais = ais;
  }

  step(orders: readonly Order[]): void {
    for (const o of orders as readonly Command[]) {
      if (isInstant(o)) this.world.perform(o);
      else this.world.issue(o);
    }
    for (const ai of this.ais) ai.update(this.world);
    this.world.step();
  }
}

/** The orders to give on this tick, when those before `next` have been given. */
export function ordersAt({ orders }: Tape, next: number, tick: number): Order[] {
  const now: Order[] = [];
  while (next < orders.length && orders[next][0] <= tick) now.push(orders[next++][1]);
  return now;
}

export const simOf = (tape: Tape): Sim => (tape.online ? new MatchSim(tape.online) : new SoloSim(tape.solo!));

/** Writes a tape while a match is played. */
export class TapeWriter {
  /** The tick on which the match was decided. What people do on the battlefield afterwards is not part of it. */
  private over = -1;
  private readonly places: Array<{ t: 'bunker' | 'nuke'; tick: number; player: number; x: number; y: number }> = [];

  constructor(private readonly world: World, private readonly start: Pick<Tape, 'solo' | 'online' | 'me'>, private readonly orders: Orders = []) {}

  /** An order that is about to be given. */
  add(order: Command): void {
    this.orders.push([this.world.tick, order]);
  }

  /** Remembers where the big moments happened. */
  see(ev: SimEvent): void {
    const { tick } = this.world;
    if (ev.t === 'gameOver' && this.over < 0) this.over = tick;
    if (ev.t === 'structDeath' && ev.type === ST.Bunker) this.places.push({ t: 'bunker', tick, player: ev.owner, x: ev.x, y: ev.y });
    if (ev.t === 'nukeBlast') this.places.push({ t: 'nuke', tick, player: ev.owner, x: ev.x, y: ev.y });
  }

  tape(id: string, rules: string, names: Tape['names']): Tape {
    const { world, places, start } = this;
    const end = this.over < 0 ? world.tick : this.over;
    const marks = world.log.moments.filter((m) => m.tick <= end).map((m): Mark => {
      const at = places.find((p) => p.player === m.player && Math.abs(p.tick - m.tick) <= 1 && p.t === (m.t === 'nuke' ? 'nuke' : 'bunker'));
      return at ? { ...m, x: at.x, y: at.y } : { ...m };
    });
    return { ...start, id, at: Date.now(), rules, orders: this.orders.filter(([tick]) => tick < end), end, names, marks };
  }
}

/** Shorter ones are not worth a second look. */
export const worthWatching = (tape: Tape): boolean => tape.end > 5 * SIM_HZ;
