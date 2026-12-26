/**
 * What matches give a player: how long they take, what they pay and which milestones they reach. The numbers of
 * COLLECTION and MILESTONES in src/config.ts depend on the pace of matches, so run this after changing it.
 *
 *   npx tsx tools/rewards.ts --mode teams --difficulty normal --seat hard --games 6 --seed 1 > a.txt
 *   npx tsx tools/rewards.ts --sum a.txt b.txt
 *
 * A computer of the level `--seat` plays for the person, and the others take it for one. A match takes a minute or
 * more, so run several with different seeds side by side. `--sum` puts their lines together.
 */
import { readFileSync } from 'node:fs';
import { COLLECTION, type Difficulty, type Mode } from '../src/config';
import { payFor } from '../src/collection/points';
import { MILESTONES } from '../src/profile/milestones';
import { detailsOf, outcome, recordOf } from '../src/profile/record';
import { AIController, levelFor } from '../src/sim/ai';
import { World } from '../src/sim/world';

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
};

interface Line {
  who: string; // the settings, in words
  seed: number;
  result: string;
  clock: number; // minutes on the match clock
  real: number; // and real ones
  points: number;
  /** What the match counts for every milestone that a single match can reach. */
  counts: Record<string, number>;
}

function play(seed: number, mode: Mode, difficulty: Difficulty, seat: Difficulty): Line {
  const w = new World({ seed, humanPlayer: true, mode });
  const ais = w.players.map((p) => new AIController(p.id, p.id ? levelFor(w, p.id, difficulty) : seat));
  while (!outcome(w, 0) && w.time < 90 * 60) {
    for (const ai of ais) ai.update(w);
    w.step();
    w.events.length = 0;
  }
  const info = { id: '', at: 0, kind: 'solo' as const, difficulty, result: outcome(w, 0) ?? ('left' as const), names: w.players.map(() => null) };
  const m = recordOf(w, 0, info);
  const details = detailsOf(w, 0, info);
  const pay = payFor(m);
  return {
    who: `${mode}, ${difficulty}, played as by ${seat}`, seed, result: m.result, clock: +(m.clock / 60).toFixed(1), real: +(m.seconds / 60).toFixed(1), points: pay.time + pay.win,
    counts: Object.fromEntries(MILESTONES.flatMap((x) => (x.inMatch ? [[x.id, x.inMatch(m, () => details)]] : []))),
  };
}

const middle = (list: number[]): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? NaN;

function sum(lines: Line[]): void {
  for (const who of new Set(lines.map((l) => l.who))) {
    const of = lines.filter((l) => l.who === who);
    const wins = of.filter((l) => l.result === 'won').map((l) => l.clock).sort((a, b) => a - b);
    const mean = (f: (l: Line) => number) => of.reduce((n, l) => n + f(l), 0) / of.length;
    const last = COLLECTION.levels[COLLECTION.levels.length - 1];
    console.log(`\n${who}: ${of.length} matches, ${wins.length} won${wins.length ? ` at ${wins.join(', ')} on the clock` : ''}`);
    console.log(`  a match: ${mean((l) => l.real).toFixed(0)} real minutes, ${mean((l) => l.points).toFixed(0)} points, ${(mean((l) => l.points) / last).toFixed(1)} crates. An hour: ${((60 * mean((l) => l.points)) / mean((l) => l.real) / last).toFixed(1)} crates`);
    for (const x of MILESTONES) {
      if (!x.inMatch) continue;
      const have = of.map((l) => l.counts[x.id]);
      const reached = have.filter((n) => n >= x.need).length;
      console.log(`  ${`${reached}/${of.length}`.padStart(6)}  ${x.goal}${x.need > 1 ? ` (usually ${middle(have)}, at best ${Math.max(...have)})` : ''}`);
    }
  }
}

const at = process.argv.indexOf('--sum');
if (at >= 0) sum(process.argv.slice(at + 1).flatMap((f) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Line)));
else {
  const seed0 = Number(arg('seed', '1'));
  for (let seed = seed0; seed < seed0 + Number(arg('games', '4')); seed++) {
    console.log(JSON.stringify(play(seed, arg('mode', 'teams') as Mode, arg('difficulty', 'normal') as Difficulty, arg('seat', 'normal') as Difficulty)));
  }
}
