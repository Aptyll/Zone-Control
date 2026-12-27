/** Seconds two stay where they are after they have changed places. How often that is: docs/visuals/hud.md, "Scoreboard". */
const REST = 3;

export interface Rank {
  id: number;
  score: number;
  /** Whoever is out goes last. */
  alive: boolean;
}

const ahead = (a: Rank, b: Rank) => (a.alive === b.alive ? a.score > b.score : a.alive);

/** Keeps a list of scores in order. Whoever passes somebody goes up at once, but the same two do not change back right away: two that are level would move with every kill. */
export class Ranking {
  private order: number[] = [];
  private last = -Infinity;
  /** When two last changed places. */
  private changed = new Map<string, number>();

  /** The numbers in the order to show. `list` is as it is right now, the best first. */
  update(now: number, list: readonly Rank[]): readonly number[] {
    if (now < this.last || this.order.length !== list.length) {
      // the first look, or somebody went back in a replay
      this.order = list.map((r) => r.id);
      this.changed.clear();
    }
    this.last = now;
    const at = this.order;
    const by = new Map(list.map((r) => [r.id, r]));
    for (let i = 1; i < at.length; i++) {
      const [above, below] = [at[i - 1], at[i]];
      if (!ahead(by.get(below)!, by.get(above)!)) continue;
      const pair = `${Math.min(above, below)} ${Math.max(above, below)}`;
      if (now - (this.changed.get(pair) ?? -Infinity) < REST) continue;
      this.changed.set(pair, now);
      [at[i - 1], at[i]] = [below, above];
      i = 0; // it may go up further
    }
    return at;
  }
}
