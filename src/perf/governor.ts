/** Seconds of frames averaged before judging. */
const WINDOW = 2;
/** After a change, frames are ignored this long, because the change itself causes a slow one. */
const SETTLE = 0.6;
/** The start of a match is not typical either. */
const WARM_UP = 4;
/** Average milliseconds per frame above which a match feels slow. 60 frames a second is 16.7. */
const SLOW = 19;
/** This slow, it goes down two steps at once. */
const VERY_SLOW = 34;
/** A single long gap (a hidden tab, a hiccup of the system) counts as this much, so it cannot fill a window by itself. */
const LONGEST = 200;
/** Steps to try before checking whether they help at all. */
const TRY = 2;
/** Frames have to get this much shorter for lower quality to be worth it. */
const WORTH = 0.92;

/**
 * Picks the graphics level during a match from how long frames take. Level 0 is the best picture.
 *
 * It only ever goes down, with one exception. Some computers are slow for other reasons (a busy processor, a screen
 * that only shows 30 or 50 frames a second), and there a worse picture would buy nothing. So after two steps that did
 * not fix it, it goes back up for a moment and compares. If lower was no faster, it stays up and stops trying.
 */
export class Governor {
  /** Lower levels turned out not to help on this computer. */
  futile = false;
  private proven = false;
  private wait = WARM_UP * 1000;
  private sum = 0;
  private n = 0;
  private slowBefore = false;
  /** The level before the first step, and how many steps were taken from it. */
  private from = 0;
  private steps = 0;
  /** While comparing: the lower level and its frame time. */
  private low: { level: number; ms: number } | null = null;

  constructor(public level: number, private readonly lowest: number) {
    this.from = level;
  }

  /** A new match: the first seconds do not count. */
  begin(): void {
    if (this.low) this.level = this.low.level;
    this.low = null;
    this.restart(WARM_UP);
  }

  /** Takes the time since the last frame in milliseconds and returns the level to draw at. */
  add(gap: number): number {
    if (this.futile || gap <= 0) return this.level;
    if (this.wait > 0) {
      this.wait -= Math.min(gap, LONGEST);
      return this.level;
    }
    this.sum += Math.min(gap, LONGEST);
    this.n++;
    if (this.sum < WINDOW * 1000) return this.level;
    const ms = this.sum / this.n;
    this.sum = this.n = 0;
    this.judge(ms);
    return this.level;
  }

  private judge(ms: number): void {
    if (this.low) {
      if (this.low.ms < ms * WORTH) {
        this.proven = true;
        this.level = this.low.level;
      } else {
        this.futile = true;
      }
      this.low = null;
      this.restart(SETTLE);
      return;
    }
    if (ms <= SLOW) {
      this.slowBefore = false;
      return;
    }
    // two slow windows in a row, so one explosion is not enough
    if (!this.slowBefore) {
      this.slowBefore = true;
      return;
    }
    if (!this.proven && this.steps > 0 && (this.steps >= TRY || this.level === this.lowest)) {
      this.low = { level: this.level, ms };
      this.level = this.from;
      this.restart(SETTLE);
      return;
    }
    if (this.level >= this.lowest) return;
    this.level = Math.min(this.lowest, this.level + (ms > VERY_SLOW ? 2 : 1));
    this.steps++;
    this.restart(SETTLE);
  }

  private restart(seconds: number): void {
    this.wait = seconds * 1000;
    this.sum = this.n = 0;
    this.slowBefore = false;
  }
}
