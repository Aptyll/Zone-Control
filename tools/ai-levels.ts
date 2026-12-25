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
import { winChances } from '../src/match/rating';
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
  /** How likely these finishing orders are when Normal is 0, by the model that rates people (src/match/rating.ts). Always at most 0. */
  const fits = (easy: number, hard: number): number => {
    const at = { easy, normal: 0, hard };
    let sum = 0;
    for (const { teams, places } of games) {
      const chances = winChances(teams.map((l) => [l, l].map((m) => ({ mu: at[m], sigma: RATING.aiSigma }))));
      places.forEach((place, i) => (sum += Math.log(chances[i] / chances.reduce((a, c, k) => a + (places[k] >= place ? c : 0), 0))));
    }
    return sum;
  };
  // Climbs to the values that fit best. A level that always wins has none, so there is an end.
  let [easy, hard] = [0, 0];
  for (let step = 8; step > 0.02; step /= 2) {
    for (let better = true; better; ) {
      better = false;
      for (const [e, h] of [[-step, 0], [step, 0], [0, -step], [0, step]]) {
        if (Math.abs(easy + e) > 60 || Math.abs(hard + h) > 60 || fits(easy + e, hard + h) <= fits(easy, hard)) continue;
        [easy, hard, better] = [easy + e, hard + h, true];
      }
    }
  }
  // How sharp the top is says how far off they can be.
  const bend = (e: number, h: number) => 2 * fits(easy, hard) - fits(easy + e, hard + h) - fits(easy - e, hard - h);
  const [ee, hh, eh] = [bend(1, 0), bend(0, 1), (bend(1, 1) - bend(1, -1)) / 4];
  const off = (other: number) => (2 * Math.sqrt(other / (ee * hh - eh * eh))).toFixed(1);
  console.log(`${games.length} matches; mean place: ${(['easy', 'normal', 'hard'] as Difficulty[]).map((l) => {
    const p = games.flatMap((g) => g.places.filter((_, t) => g.teams[t] === l));
    return `${l} ${(p.reduce((a, b) => a + b, 0) / p.length).toFixed(2)}`;
  }).join(', ')}`);
  console.log(`won: ${(['easy', 'normal', 'hard'] as Difficulty[]).map((l) => `${l} ${games.filter((g) => g.teams[g.places.indexOf(1)] === l).length}`).join(', ')}`);
  console.log(`relative to normal: easy ${easy.toFixed(1)} (give or take ${off(hh)}), hard ${hard.toFixed(1)} (give or take ${off(ee)}); config now: easy ${RATING.ai.easy - RATING.ai.normal}, hard ${RATING.ai.hard - RATING.ai.normal}`);
}
