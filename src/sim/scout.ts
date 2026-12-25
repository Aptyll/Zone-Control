import { AI_SCOUT, SIM_HZ, SPAWN, SUPPLY, UT } from '../config';
import type { Unit } from './entities';
import { hypot } from './exact';
import type { World } from './world';

/** What a player believes about an enemy army: how many soldiers it has, and what one of them is worth. */
interface Army {
  size: number;
  worth: number;
}

/**
 * Keeps count of the enemy armies like a person does: those it can see, minus those it saw die. Out of sight, an army grows or shrinks to the usual size for a player
 * with so many bunkers on a team with such a score, as fast as those bunkers make soldiers. It never looks at anything out of its player's sight; the scores are
 * on the scoreboard.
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
    const score = (team = -1) => {
      const of = w.players.filter((p) => p.alive && (team < 0 || p.team === team));
      return AI_SCOUT.scoreFrom + of.reduce((n, p) => n + p.stats.score, 0) / Math.max(1, of.length);
    };
    const average = score();
    for (const p of w.players) {
      const army = (this.armies[p.id] ??= { size: 0, worth: 1 });
      const now = seen[p.id];
      const homes = Math.max(1, bunkers.reduce((n, b) => n + (b.owner === p.id ? 1 : 0), 0));
      const usual = AI_SCOUT.usual * (SUPPLY.base + SUPPLY.perBunker * homes) * (homes / (homes + 1)) * Math.sqrt(score(p.team) / average);
      const made = (homes * seconds) / SPAWN.every;
      army.size = p.alive ? Math.max(now.size, army.size < usual ? Math.min(usual, Math.max(0, army.size) + made) : Math.max(usual, army.size - made)) : 0;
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
      sum += Math.max(0, this.armies[p.id].size - away) * this.armies[p.id].worth;
    }
    return sum;
  }
}
