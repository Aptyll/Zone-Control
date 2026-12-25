import { pack, type Shipped } from './ship';
import { ordersAt, simOf, type Tape } from './tape';

/** The match as it is on one tick. `next` is the first order that has not been given yet. */
export interface Ahead {
  tick: number;
  next: number;
  shipped: Shipped;
}

/** Runs through a whole match and hands out a copy every `every` ticks. */
export function runAhead(tape: Tape, every: number, give: (a: Ahead) => void): void {
  const sim = simOf(tape);
  let next = 0;
  for (let tick = 0; tick + every - (tick % every) <= tape.end;) {
    const now = ordersAt(tape, next, tick);
    next += now.length;
    sim.step(now);
    sim.world.events.length = 0;
    tick = sim.world.tick;
    if (tick % every === 0) give({ tick, next, shipped: pack(sim) });
  }
}
