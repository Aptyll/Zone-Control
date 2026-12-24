/**
 * Plays computer-only matches and prints a fingerprint of the world as it goes. The same code must print the same
 * lines in every JavaScript engine, otherwise online matches drift apart between browsers.
 *
 *   npx tsx tools/sync-check.ts                 Chrome's engine (V8)
 *   npx bun@1 tools/sync-check.ts               Safari's engine (JavaScriptCore)
 *
 * For Firefox, bundle it for the browser and open it in a page (docs/design/online.md).
 */
import type { Mode } from '../src/config';
import { MatchSim } from '../src/net/sim';

export function trace(mode: Mode, seed: number, ticks: number): string {
  const seats = Array.from({ length: mode === 'teams' ? 8 : 4 }, () => ({ ai: 'hard' as const }));
  const sim = new MatchSim({ mode, seed, difficulty: 'hard', seats });
  const sums: string[] = [];
  let all = 0;
  while (sim.world.tick < ticks) {
    // a seat changes hands now and then, as when somebody drops out and comes back
    const t = sim.world.tick;
    sim.step(t % 5000 === 2500 ? [{ t: 'control', player: 1, ai: false }] : t % 5000 === 3200 ? [{ t: 'control', player: 1, ai: true }] : undefined);
    sim.world.events.length = 0;
    all = Math.imul(all ^ sim.world.checksum(), 0x01000193) >>> 0;
    if (sim.world.tick % 6000 === 0) sums.push(all.toString(16).padStart(8, '0'));
  }
  return `${mode} seed ${seed}: ${sums.join(' ')}`;
}

for (const [mode, seed] of [['teams', 1], ['ffa', 2]] as const) console.log(trace(mode, seed, 24000));
