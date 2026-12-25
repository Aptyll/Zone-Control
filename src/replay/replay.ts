import { GAME_SPEED, SIM_HZ } from '../config';
import type { World } from '../sim/world';
import { runBeside } from './beside';
import { clone } from './clone';
import { unpack } from './ship';
import { ordersAt, simOf, type Mark, type Sim, type Tape } from './tape';

export const REPLAY = {
  speeds: [0.5, 1, 2, 4, 8],
  /** A copy of the match is kept every so many game seconds, so that going back does not start from the beginning. */
  keepEvery: 60,
  /** At most this many copies. When there are more, every second one goes. */
  keepMost: 40,
  /** Milliseconds of each frame for playing, and for jumping to another place. */
  playFor: 30,
  seekFor: 100,
  /** A jump to a big moment lands this many game seconds before it. */
  lead: 6,
  /** The newest matches that can be watched again. */
  matches: 20,
};

interface Kept {
  tick: number;
  /** The first order that has not been given yet. */
  next: number;
  /** A new match that goes on from here. */
  open(): Sim;
}

/** Everybody's eyes at once. */
export const EVERYONE = -1;

/** A match that is watched again. It plays by itself; `Game` shows its world. */
export class Replay {
  private sim: Sim;
  private next = 0;
  private part = 0;
  private kept: Kept[] = [];
  private every = REPLAY.keepEvery * SIM_HZ;
  private target = -1;
  private from = 0;
  playing = true;
  speed = 1;
  /** Whose view it is: a player, or EVERYONE. */
  eye = EVERYONE;

  /** Stops the work beside the page. */
  readonly close: () => void;

  /** `beside` works out the whole match while this one is watched, so that a jump does not have to wait for it. */
  constructor(readonly tape: Tape, beside = runBeside) {
    this.sim = simOf(tape);
    this.keep();
    this.close = beside(tape, this.every, ({ tick, next, shipped }) => this.add({ tick, next, open: () => unpack(shipped) }));
  }

  get world(): World {
    return this.sim.world;
  }

  get tick(): number {
    return this.world.tick;
  }

  get atEnd(): boolean {
    return this.tick >= this.tape.end;
  }

  /** 0 to 1 while it runs quickly to another place, or null. */
  get seeking(): number | null {
    return this.target < 0 ? null : (this.tick - this.from) / Math.max(1, this.target - this.from);
  }

  /** Where it is, or is going. */
  get at(): number {
    return this.target < 0 ? this.tick : this.target;
  }

  toggle(): void {
    if (!this.playing && this.atEnd && this.target < 0) this.seek(0);
    this.playing = !this.playing;
  }

  /** Goes to a tick, at once or during the next calls of `advance`. `world` can be another one afterwards. */
  seek(tick: number): void {
    const to = Math.max(0, Math.min(this.tape.end, Math.round(tick)));
    if (to < this.tick) this.goOnFrom(this.before(to));
    this.part = 0;
    this.from = this.tick;
    this.target = to > this.tick ? to : -1;
  }

  /** The last copy up to this tick. */
  private before(tick: number): Kept {
    return this.kept.filter((k) => k.tick <= tick).at(-1)!;
  }

  private goOnFrom(k: Kept): void {
    this.sim = k.open();
    this.next = k.next;
  }

  /** The next big moment after now, or null. */
  get coming(): Mark | null {
    return this.tape.marks.find((m) => m.tick > this.at + (REPLAY.lead + 1) * SIM_HZ) ?? null;
  }

  /** Moves on by `dt` real seconds. Returns how far it is into the next tick, 0 to 1. */
  advance(dt: number, afterStep: () => void): number {
    if (this.target >= 0) {
      const until = performance.now() + REPLAY.seekFor;
      const best = this.before(this.target);
      if (best.tick > this.tick) this.goOnFrom(best);
      while (this.tick < this.target && performance.now() < until) {
        this.world.events.length = 0; // nobody hears or sees what is skipped
        this.step();
      }
      this.world.events.length = 0;
      if (this.tick >= this.target) this.target = -1;
      return 1;
    }
    if (!this.playing) return this.part || 1;
    if (this.atEnd) {
      this.playing = false;
      return 1;
    }
    this.part += dt * this.speed * GAME_SPEED * SIM_HZ;
    const until = performance.now() + REPLAY.playFor;
    while (this.part >= 1 && !this.atEnd) {
      if (performance.now() > until) {
        this.part = 1; // this computer is too slow for this speed
        break;
      }
      this.step();
      afterStep();
      this.part--;
    }
    return Math.min(1, this.part);
  }

  private step(): void {
    const now = ordersAt(this.tape, this.next, this.tick);
    this.next += now.length;
    this.sim.step(now);
    if (this.tick % this.every === 0) this.keep();
  }

  private keep(): void {
    const { tick, next } = this;
    if (this.kept.some((k) => k.tick === tick)) return;
    const sim = clone(this.sim);
    sim.world.events.length = 0; // they still have to be shown here, but not again after a jump back
    this.add({ tick, next, open: () => clone(sim) });
  }

  private add(k: Kept): void {
    if (k.tick % this.every !== 0 || this.kept.some((o) => o.tick === k.tick)) return;
    this.kept.push(k);
    this.kept.sort((a, b) => a.tick - b.tick);
    if (this.kept.length <= REPLAY.keepMost) return;
    this.every *= 2;
    this.kept = this.kept.filter((o) => o.tick % this.every === 0);
  }
}
