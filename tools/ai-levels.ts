/**
 * How strong are the computer levels next to each other? Plays 2v2v2v2 with one Easy pair, one Hard pair
 * and two Normal pairs, moving the pairs around the corners, and prints every pair's finishing place.
 *
 *   npx tsx tools/ai-levels.ts --games 4 --seed 1
 *
 * A match takes a minute or more, so run several processes with different seeds. Feed the printed lines to
 * `npx tsx tools/ai-levels.ts --fit file...`, which prints the values for RATING.ai in src/config.ts.
 */
import { readFileSync } from 'node:fs';
import type { Difficulty } from '../src/config';
import { RATING } from '../src/config';
import { startRating, rate } from '../src/match/rating';
import { Rng } from '../src/sim/rng';
import { runMatch } from './headless';

const arg = (name: string, def: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : def;
};
const LEVELS: Difficulty[] = ['easy', 'normal', 'hard', 'normal'];
const fitAt = process.argv.indexOf('--fit');

if (fitAt < 0) {
  const seed0 = arg('seed', 1);
  for (let seed = seed0; seed < seed0 + arg('games', 4); seed++) {
    const teams = LEVELS.map((_, t) => LEVELS[(t + seed) % 4]);
    const r = runMatch(seed, teams.flatMap((l) => [l, l]), 90, false, 'teams');
    // a pair is out when its second player is; players still in at the end count as last to fall
    const out = teams.map((_, t) => Math.max(...[t * 2, t * 2 + 1].map((p) => r.eliminations.findIndex((e) => e.player === p)).map((i) => (i < 0 ? 99 : i))));
    const places = out.map((o) => 1 + out.filter((q) => q > o).length);
    console.log(JSON.stringify({ seed, teams, places, minutes: r.minutes, finished: r.winner >= 0 }));
  }
} else {
  const games = process.argv.slice(fitAt + 1).flatMap((f) => readFileSync(f, 'utf8').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)))
    .filter((g) => g.finished) as Array<{ teams: Difficulty[]; places: number[] }>;
  // Replays the same matches in many orders and averages, because each update depends on the one before.
  const rng = new Rng(1);
  const sum = { easy: 0, normal: 0, hard: 0 };
  const rounds = 200;
  for (let n = 0; n < rounds; n++) {
    const now = { easy: startRating(), normal: startRating(), hard: startRating() };
    const order = games.map((g) => ({ g, k: rng.next() })).sort((a, b) => a.k - b.k);
    for (const { g } of order) {
      const res = rate(g.teams.map((l) => [now[l], now[l]]), g.places);
      for (const l of ['easy', 'normal', 'hard'] as Difficulty[]) {
        const mine = res.filter((_, t) => g.teams[t] === l).map((team) => team[0]);
        now[l] = { mu: mine.reduce((a, r) => a + r.mu, 0) / mine.length, sigma: mine[0].sigma };
      }
    }
    for (const l of ['easy', 'normal', 'hard'] as Difficulty[]) sum[l] += (now[l].mu - now.normal.mu) / rounds;
  }
  console.log(`${games.length} matches; mean place: ${(['easy', 'normal', 'hard'] as Difficulty[]).map((l) => {
    const p = games.flatMap((g) => g.places.filter((_, t) => g.teams[t] === l));
    return `${l} ${(p.reduce((a, b) => a + b, 0) / p.length).toFixed(2)}`;
  }).join(', ')}`);
  console.log(`relative to normal: easy ${sum.easy.toFixed(1)}, hard ${sum.hard.toFixed(1)} (config now: easy ${RATING.ai.easy - RATING.ai.normal}, hard ${RATING.ai.hard - RATING.ai.normal})`);
}
