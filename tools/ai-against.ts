/**
 * Does a change make the computer players better? Puts them into the same 2v2v2v2 matches as the computer players of
 * another checkout, two pairs each, with the corners changing from seed to seed.
 *
 *   git worktree add /tmp/old origin/main
 *   npx tsx tools/ai-against.ts --other /tmp/old --seed 1 --games 3 > /tmp/against-1.jsonl
 *   npx tsx tools/ai-against.ts --report /tmp/against-*.jsonl
 *
 * A match takes one to two minutes, so run several processes with different seeds. Even sides win half of the matches:
 * with 12 matches, 9 wins or more happen by luck 7 times in 100. `--level` and `--other-level` set the difficulty.
 * `--set` changes config values for the new side, `--set-other` for the other one (tools/overrides.ts). The rules come
 * from this checkout, so only values that computer players alone use can differ between the sides.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as CONFIG from '../src/config';
import { SIM_HZ, type Difficulty } from '../src/config';
import { AIController } from '../src/sim/ai';
import { World } from '../src/sim/world';
import { override } from './overrides';

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
/** Which two of the four pairs play the new version. */
const SPLITS = [[0, 1], [0, 2], [0, 3], [2, 3], [1, 3], [1, 2]];

interface Result { seed: number; minutes: number; won: boolean | null; places: number[]; kills: number[]; losses: number[] }

async function play(): Promise<void> {
  const other = resolve(arg('other', ''), 'src');
  const theirs = (await import(`${other}/sim/ai.ts`)) as { AIController: typeof AIController };
  const theirConfig = (await import(`${other}/config.ts`)) as object;
  for (const change of override(CONFIG).concat(override(theirConfig, '--set-other').map((c) => `${c} (other side)`))) console.error(`override ${change}`);
  const level = arg('level', 'normal') as Difficulty;
  const otherLevel = arg('other-level', level) as Difficulty;
  const seed0 = Number(arg('seed', '1'));
  for (let seed = seed0; seed < seed0 + Number(arg('games', '1')); seed++) {
    const w = new World({ seed, humanPlayer: false, mode: 'teams', randomCorners: true });
    const mine = SPLITS[seed % SPLITS.length];
    const ais = w.players.map((p) => (mine.includes(p.team) ? new AIController(p.id, level) : new theirs.AIController(p.id, otherLevel)));
    const out = w.players.map(() => Infinity);
    while (w.winner < 0 && w.time < Number(arg('max', '75')) * 60) {
      for (const ai of ais) ai.update(w);
      w.step();
      for (const e of w.events) if (e.t === 'eliminated') out[e.player] = w.tick;
      w.events.length = 0;
    }
    // a pair is out when its second player is
    const teamOut = [0, 1, 2, 3].map((t) => Math.max(...w.players.filter((p) => p.team === t).map((p) => out[p.id])));
    const sums = (key: 'kills' | 'losses') => [true, false].map((side) => w.players.filter((p) => mine.includes(p.team) === side).reduce((n, p) => n + p.stats[key], 0));
    const r: Result = {
      seed, minutes: +(w.tick / SIM_HZ / 60).toFixed(1), won: w.winner >= 0 ? mine.includes(w.players[w.winner].team) : null,
      places: mine.map((t) => 1 + teamOut.filter((o) => o > teamOut[t]).length), kills: sums('kills'), losses: sums('losses'),
    };
    console.log(JSON.stringify(r));
  }
}

const reportAt = process.argv.indexOf('--report');
if (reportAt >= 0) {
  const rs = process.argv.slice(reportAt + 1).flatMap((f) => readFileSync(f, 'utf8').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as Result));
  const done = rs.filter((r) => r.won !== null);
  const places = rs.flatMap((r) => r.places);
  const ratio = (side: number) => (rs.reduce((n, r) => n + r.kills[side], 0) / Math.max(1, rs.reduce((n, r) => n + r.losses[side], 0))).toFixed(2);
  console.log(`${rs.length} matches: the new side won ${done.filter((r) => r.won).length} of ${done.length}, mean place ${(places.reduce((a, b) => a + b, 0) / places.length).toFixed(2)} (even: 2.50)`);
  console.log(`kills for each soldier lost: new ${ratio(0)}, other ${ratio(1)}. Minutes: ${rs.map((r) => r.minutes).sort((a, b) => a - b).join(', ')}`);
} else void play();
