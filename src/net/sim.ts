import { GAME_SPEED, SIM_HZ, type Difficulty } from '../config';
import { AIController } from '../sim/ai';
import { World } from '../sim/world';
import type { ControlOrder, MatchResult, MatchSetup, Order } from './protocol';

/** The part of an online match that every browser computes for itself. The same setup and orders always give the same match. */
export class MatchSim {
  readonly world: World;
  private readonly ais: Array<AIController | null>;
  private readonly difficulty: Difficulty;
  /** The person each seat belongs to, or null for a computer's seat. It stays theirs while they are away. */
  readonly names: Array<string | null>;
  /** For every seat, the seat of the person giving its orders, or -1 for a computer. */
  readonly commander: number[];

  constructor(setup: MatchSetup) {
    this.world = new World({ seed: setup.seed, mode: setup.mode, humanPlayer: false });
    this.difficulty = setup.difficulty;
    this.ais = this.world.players.map(() => null);
    this.names = setup.seats.map((s) => ('name' in s ? s.name : null));
    this.commander = setup.seats.map((s, i) => ('ai' in s ? -1 : i));
    setup.seats.forEach((s, i) => this.control(i, 'ai' in s ? s.ai : null));
  }

  /** Whether a computer player runs this seat right now. */
  isAI(player: number): boolean {
    return this.ais[player] !== null;
  }

  private control(player: number, ai: Difficulty | null): void {
    this.world.players[player].isAI = ai !== null;
    this.ais[player] = ai ? new AIController(player, ai) : null;
  }

  private handle(o: ControlOrder): void {
    if (o.name !== undefined) this.names[o.player] = o.name;
    this.commander[o.player] = o.ai ? -1 : o.by ?? o.player;
    // World.handOver(o.player, o.by) belongs here once it exists; until then a computer covers for the partner too
    this.control(o.player, o.ai || o.by !== undefined ? this.difficulty : null);
  }

  /** Decided, or nobody is left at all. */
  get over(): boolean {
    return this.world.winner >= 0 || !this.world.players.some((p) => p.alive);
  }

  /** Who came in where. Teams that went out on the same tick share a place. */
  result(): MatchResult {
    const { players } = this.world;
    const teams = [...new Set(players.map((p) => p.team))];
    const lasted = teams.map((t) => Math.max(...players.filter((p) => p.team === t).map((p) => (p.alive ? Infinity : p.eliminatedTick))));
    return {
      places: lasted.map((mine) => 1 + lasted.filter((other) => other > mine).length),
      outAt: players.map((p) => (p.alive ? null : Math.round(p.eliminatedTick / (SIM_HZ * GAME_SPEED)))),
    };
  }

  /** Applies the orders of this moment and advances the match by one tick. */
  step(orders?: readonly Order[]): void {
    for (const o of orders ?? []) {
      if (o.t === 'control') this.handle(o);
      else this.world.issue(o);
    }
    for (const ai of this.ais) ai?.update(this.world);
    this.world.step();
  }
}
