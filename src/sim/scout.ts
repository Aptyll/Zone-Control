import { AI_SCOUT, SIM_HZ, SPAWN, SUPPLY, UT } from '../config';
import type { Unit } from './entities';
import { hypot } from './exact';
import type { World } from './world';

/** What a player believes about an enemy army: how many soldiers it has, and what one of them is worth. */
interface Army {
  size: number;
  worth: number;
  /** The bunkers that make its soldiers, and how many it can have with them. */
  homes: number;
  most: number;
}

/**
 * Keeps count of the enemy armies like a person does: those it can see, plus as many as an enemy can have made since, minus
 * those it saw die. It never looks at anything out of its player's sight.
 */
export class Scout {
  /** By player. */
  private readonly armies: Army[] = [];
  /** The enemy soldiers in sight at the last look, and whose they were. */
  private readonly watched = new Map<number, number>();
  private lastLook = 0;

  /** `enemies` are those in sight, `bunkers` the enemy bunkers it knows about. */
  look(w: World, enemies: readonly Unit[], bunkers: ReadonlyArray<{ owner: number }>, worth: (u: Unit) => number): void {
    const seconds = (w.tick - this.lastLook) / SIM_HZ;
    this.lastLook = w.tick;
    for (const [id, owner] of this.watched) if (!w.units[id].alive || w.units[id].owner !== owner) this.armies[owner].size--;
    this.watched.clear();
    const seen = w.players.map(() => ({ size: 0, worth: 0 }));
    for (const u of enemies) {
      if (u.type === UT.Builder) continue;
      this.watched.set(u.id, u.owner);
      seen[u.owner].size++;
      seen[u.owner].worth += worth(u);
    }
    for (const p of w.players) {
      const army = (this.armies[p.id] ??= { size: 0, worth: 1, homes: 1, most: 0 });
      const now = seen[p.id];
      army.homes = Math.max(1, bunkers.reduce((n, b) => n + (b.owner === p.id ? 1 : 0), 0));
      army.most = SUPPLY.base + SUPPLY.perBunker * army.homes;
      army.size = p.alive ? Math.max(now.size, Math.min(army.most, Math.max(0, army.size) + (army.homes * seconds) / SPAWN.every)) : 0;
      if (now.size >= AI_SCOUT.sample) army.worth = now.worth / now.size;
    }
  }

  /** How strong a team can be at this spot in time: all its soldiers, except those seen somewhere else. */
  expected(w: World, team: number, enemies: readonly Unit[], x: number, y: number): number {
    let sum = 0;
    for (const p of w.players) {
      if (p.team !== team || !p.alive) continue;
      let away = 0;
      for (const u of enemies) if (u.owner === p.id && u.type !== UT.Builder && hypot(u.x - x, u.y - y) > AI_SCOUT.home) away++;
      const { size, worth, most, homes } = this.armies[p.id];
      sum += Math.max(0, Math.min(Math.max(most, size), size + (homes * AI_SCOUT.lead) / SPAWN.every) - away) * worth;
    }
    return sum;
  }
}
