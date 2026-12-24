import type { Difficulty } from '../config';
import { AIController } from '../sim/ai';
import { World } from '../sim/world';
import type { MatchSetup, Order } from './protocol';

/** The part of an online match that every browser computes for itself. The same setup and orders always give the same match. */
export class MatchSim {
  readonly world: World;
  private readonly ais: Array<AIController | null>;
  private readonly difficulty: Difficulty;

  constructor(setup: MatchSetup) {
    this.world = new World({ seed: setup.seed, mode: setup.mode, humanPlayer: false });
    this.difficulty = setup.difficulty;
    this.ais = this.world.players.map(() => null);
    setup.seats.forEach((name, i) => this.control(i, name === null));
  }

  /** Whether a computer player runs this seat right now. */
  isAI(player: number): boolean {
    return this.ais[player] !== null;
  }

  private control(player: number, ai: boolean, by?: number): void {
    const { players } = this.world;
    if (ai && by !== undefined) {
      this.world.handOver(player, by);
      this.ais[player] = null;
      return;
    }
    this.world.takeBack(player);
    // whoever commanded for a partner and leaves too: a computer takes both armies
    if (ai) for (const p of players) if (p.id !== player && p.commander === player) this.control(p.id, true);
    this.world.players[player].isAI = ai;
    this.ais[player] = ai ? new AIController(player, this.difficulty) : null;
  }

  /** Applies the orders of this moment and advances the match by one tick. */
  step(orders?: readonly Order[]): void {
    for (const o of orders ?? []) {
      if (o.t === 'control') this.control(o.player, o.ai, o.by);
      else this.world.issue(o);
    }
    for (const ai of this.ais) ai?.update(this.world);
    this.world.step();
  }
}
