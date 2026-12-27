import { UT, type UnitType } from '../config';
import type { World } from '../sim/world';

/**
 * What a match leaves on the armor of a player's soldiers in the unit display, on top of what their health says. Health
 * alone leaves nearly nothing: those who are shot at soon fall, and the rest are untouched, so squads that looked like
 * their average health looked new in 99 of 100 moments (numbers: docs/visuals/hud.md, "The selection panel"). So a kind
 * of soldier also looks like those it just lost, until others have come or it has forgotten them.
 */
export const WEAR = {
  /** In so many seconds a kind forgets almost two thirds of those it lost. */
  forgets: 25,
  /** When a share of a kind has fallen, this many times that share of all marks shows: every mark when two of three are gone. */
  strong: 1.5,
  /** Below this many soldiers it says less: one of two is no battle. */
  squad: 6,
  /** What never goes again, as a share of all marks: scratches of the whole match, almost two thirds of them after so many losses. */
  stays: 0.25,
  losses: 200,
  /** One soldier alone has a mark for each enemy they beat, up to this share of all marks. */
  kill: 0.035,
  kills: 0.35,
} as const;

/** The marks on one soldier who has beaten so many. */
export const veteran = (kills: number): number => Math.min(WEAR.kills, kills * WEAR.kill);

/** Follows every kind of soldier of every player. */
export class Wear {
  private at = 0;
  /** By player and kind: how many healthy ones all of them together make, and the most it was, slowly forgotten. */
  private now = new Map<string, number>();
  private most = new Map<string, number>();
  private stays: number[] = [];

  /** Look several times per second. */
  look(w: World): void {
    if (w.time < this.at) this.most.clear(); // another match
    const forgotten = 1 - Math.exp((this.at - w.time) / WEAR.forgets);
    this.at = w.time;
    this.now.clear();
    for (const u of w.units) {
      if (!u.alive || u.type === UT.Builder) continue; // there is only one of them
      const key = `${u.owner} ${u.type}`;
      this.now.set(key, (this.now.get(key) ?? 0) + u.hp / w.maxHp(u.owner, u.type, u.elite));
    }
    for (const [key, n] of this.now) {
      const most = this.most.get(key) ?? n;
      this.most.set(key, n > most ? n : most + (n - most) * forgotten);
    }
    this.stays = w.players.map((p) => WEAR.stays * (1 - Math.exp(-p.stats.losses / WEAR.losses)));
  }

  /** How much of all marks this kind of soldier of a player has, from 0 to 1. */
  of(owner: number, type: UnitType): number {
    const key = `${owner} ${type}`;
    const most = this.most.get(key) ?? 0;
    const fallen = most ? 1 - (this.now.get(key) ?? 0) / most : 0;
    return Math.max(this.stays[owner] ?? 0, Math.min(1, fallen * WEAR.strong * Math.min(1, most / WEAR.squad)));
  }
}
