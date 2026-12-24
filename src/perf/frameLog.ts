const BIN = 0.25; // milliseconds per histogram bin
const BINS = 1000; // the last one holds everything slower

/** Counts values in bins, so a whole match can be summed up without storing or allocating anything per frame. */
class Histogram {
  private bins = new Uint32Array(BINS);
  n = 0;
  sum = 0;
  max = 0;

  add(v: number): void {
    this.bins[Math.min(BINS - 1, Math.floor(v / BIN))]++;
    this.n++;
    this.sum += v;
    if (v > this.max) this.max = v;
  }

  /** The value that a share `q` of all entries stays under. */
  quantile(q: number): number {
    const need = q * this.n;
    let seen = 0;
    for (let i = 0; i < BINS - 1; i++) {
      seen += this.bins[i];
      if (seen >= need && seen > 0) return Math.min(this.max, (i + 1) * BIN);
    }
    return this.max;
  }

  over(ms: number): number {
    let c = 0;
    for (let i = Math.floor(ms / BIN); i < BINS; i++) c += this.bins[i];
    return c;
  }

  clear(): void {
    this.bins.fill(0);
    this.n = this.sum = this.max = 0;
  }
}

export interface FrameSummary {
  frames: number;
  /** Average frames per second. */
  fps: number;
  /** Milliseconds from one frame to the next. */
  median: number;
  p95: number;
  p99: number;
  worst: number;
  /** Frames that took longer than 1/30 s: the ones people feel as stutter. */
  slow: number;
  /** Milliseconds of script per frame, and the part of it that is the simulation. */
  script: number;
  scriptP95: number;
  sim: number;
  simWorst: number;
}

/** A gap this long is a hidden tab or a sleeping computer, not a slow frame. */
const AWAY = 1000;

/** Frame times of the match so far. Always on, because it costs almost nothing. */
export class FrameLog {
  /** The latest frame times in milliseconds, as a ring that `at` points into. */
  readonly recent = new Float32Array(240);
  at = 0;
  private gap = new Histogram();
  private work = new Histogram();
  private sim = new Histogram();

  add(gap: number, work: number, sim: number): void {
    if (gap <= 0 || gap > AWAY) return;
    this.recent[this.at] = gap;
    this.at = (this.at + 1) % this.recent.length;
    this.gap.add(gap);
    this.work.add(work);
    this.sim.add(sim);
  }

  clear(): void {
    this.gap.clear();
    this.work.clear();
    this.sim.clear();
    this.recent.fill(0);
  }

  summary(): FrameSummary {
    const { gap, work, sim } = this;
    return {
      frames: gap.n, fps: gap.sum > 0 ? (1000 * gap.n) / gap.sum : 0, median: gap.quantile(0.5), p95: gap.quantile(0.95), p99: gap.quantile(0.99), worst: gap.max,
      slow: gap.over(1000 / 30 + 1), script: work.quantile(0.5), scriptP95: work.quantile(0.95), sim: sim.n ? sim.sum / sim.n : 0, simWorst: sim.max,
    };
  }
}
