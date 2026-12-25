/**
 * When soldiers call the player: not when some are shot at, because an army is under fire for a quarter of a match and
 * more, but when it is dying. Game seconds. How often that is: docs/visuals/hud.md, "Tabs".
 */
const DYING = {
  fire: 3, // so many are under fire, or all of a smaller group
  seconds: 10, // within this time...
  share: 0.15, // ...this share of the group has fallen
  calm: 3, // the call ends when nobody was under fire for so long, or as soon as the player looks
};

/** Follows one group: how many it had in the last seconds, and whether it calls. */
export class Losses {
  private counts: Array<{ at: number; n: number }> = [];
  private until = -Infinity;

  /** Look several times per second. `seen` and `unseen`: how many of its `n` soldiers are under fire in sight of the player, and out of sight. */
  look(at: number, n: number, seen: number, unseen: number): boolean {
    const { counts } = this;
    if (counts.length && counts[counts.length - 1].at > at) counts.length = 0; // another match
    counts.push({ at, n });
    while (counts[0].at < at - DYING.seconds) counts.shift();
    // a few hits at the edge of a fight in plain sight are part of that fight
    const away = unseen > seen && unseen >= Math.min(DYING.fire, n);
    const most = Math.max(...counts.map((c) => c.n));
    const fallen = most - n;
    if (seen && !away) this.until = -Infinity;
    else if (away && (at < this.until || fallen >= Math.max(DYING.fire, most * DYING.share))) this.until = at + DYING.calm;
    return at < this.until;
  }
}
