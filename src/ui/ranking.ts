/** Seconds somebody has to be ahead before they take the place above them. How often that is: docs/visuals/hud.md, "Scoreboard". */
const AHEAD = 2;

export interface Rank {
  id: number;
  score: number;
  /** Whoever is out goes last. */
  alive: boolean;
}

/** Keeps a list of scores in its order until somebody stays ahead. Two that are level would change places with every kill. */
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
      const pair = `${at[i - 1]} ${at[i]}`;
      const since = this.since.get(pair);
      if (since === undefined || now - since < AHEAD) continue;
      this.since.delete(pair);
      [at[i - 1], at[i]] = [at[i], at[i - 1]];
      i = 0; // it may go up further
    }
    return at;
  }
}
