import { HISTORY, SIM_HZ } from '../config';
import type { Player } from './entities';

/** Something worth a mark on the graph of a match. */
export type Moment =
  /** `by` destroyed a bunker of `player`. -1 when nobody did. */
  | { t: 'bunker'; tick: number; player: number; by: number }
  /** `player` used a nuke. */
  | { t: 'nuke'; tick: number; player: number; kills: number }
  /** `player` lost the last bunker, to `by`. */
  | { t: 'out'; tick: number; player: number; by: number };

/**
 * How a match went, for the match history: every player's soldiers, bunkers and kills every few seconds, and the big
 * moments. It is kept by the simulation, so it is complete even after a match was replayed to catch up, but the
 * simulation never reads it.
 */
export class MatchLog {
  /** The tick of each sample. */
  at: number[] = [];
  soldiers: number[][];
  bunkers: number[][];
  kills: number[][];
  readonly moments: Moment[] = [];
  /** Ticks between two samples. Doubles whenever the lists are full, so a long match takes no more room than a short one. */
  private every = HISTORY.sampleEvery * SIM_HZ;

  constructor(players: number) {
    const lists = () => Array.from({ length: players }, (): number[] => []);
    this.soldiers = lists();
    this.bunkers = lists();
    this.kills = lists();
  }

  /** Call once per tick. */
  sample(tick: number, players: readonly Player[]): void {
    if (tick % this.every) return;
    this.at.push(tick);
    players.forEach((p, i) => {
      this.soldiers[i].push(p.supplyUsed);
      this.bunkers[i].push(p.bunkerCount);
      this.kills[i].push(p.stats.kills);
    });
    if (this.at.length < HISTORY.maxSamples) return;
    this.every *= 2;
    const keep = this.at.map((t) => t % this.every === 0);
    const thin = (list: number[]) => list.filter((_, i) => keep[i]);
    this.soldiers = this.soldiers.map(thin);
    this.bunkers = this.bunkers.map(thin);
    this.kills = this.kills.map(thin);
    this.at = thin(this.at);
  }
}
