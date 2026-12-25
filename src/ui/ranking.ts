/**
 * When somebody takes the place above them in a list of scores: with a clear lead after a moment, with any lead after a
 * while. Seconds, and a share of the higher score. How often that is: docs/visuals/hud.md, "Scoreboard".
 */
const LEAD = { clear: 0.05, moment: 3, while: 12 };

export interface Rank {
  id: number;
  score: number;
  /** Whoever is out goes last. */
  alive: boolean;
}

/** Keeps a list of scores in its order until somebody is really ahead. Two that are nearly level would change places again and again. */
export class Ranking {
  private order: number[] = [];
  private last = -Infinity;
  /** Pairs in the wrong order, and since when. */
  private since = new Map<string, number>();

  /** The numbers in the order to show. `list` is as it is right now, the best first. */
  update(now: number, list: readonly Rank[]): readonly number[] {
    const at = this.order;
    const place = new Map(list.map((r, i) => [r.id, i]));
    if (now < this.last || at.length !== list.length) {
      // the first look, or somebody went back in a replay
      this.order = list.map((r) => r.id);
      this.since.clear();
      this.last = now;
      return this.order;
    }
    this.last = now;
    for (let i = 0; i < at.length; i++) {
      for (let j = i + 1; j < at.length; j++) {
        const pair = `${at[i]} ${at[j]}`;
        if (place.get(at[j])! > place.get(at[i])!) this.since.delete(pair);
        else if (!this.since.has(pair)) this.since.set(pair, now);
      }
    }
    for (let i = 1; i < at.length; i++) {
      const [above, below] = [list[place.get(at[i - 1])!], list[place.get(at[i])!]];
      const since = this.since.get(`${above.id} ${below.id}`);
      if (since === undefined) continue;
      const clear = !above.alive || below.score - above.score >= below.score * LEAD.clear;
      if (now - since < (clear ? LEAD.moment : LEAD.while)) continue;
      this.since.delete(`${above.id} ${below.id}`);
      [at[i - 1], at[i]] = [below.id, above.id];
      i = 0; // it may go up further
    }
    return at;
  }
}
