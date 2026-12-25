/**
 * A browser's saved data for somebody who has played a lot, to look at the profile with a full history.
 *
 *   npx tsx tools/sample-profile.ts --games 2 --matches 30 > profile.json
 *
 * Plays real matches between computers (about half a minute each) and turns them into a history: every player of every
 * match gives one entry, seen from their seat. Used by tools/profile-e2e.cjs.
 */
import { MODES, SIM_HZ, type Difficulty, type Mode } from '../src/config';
import { detailsOf, outcome, recordOf, type MatchDetails, type MatchRecord } from '../src/profile/record';
import { AIController } from '../src/sim/ai';
import { Rng } from '../src/sim/rng';
import { World } from '../src/sim/world';

const arg = (name: string, def: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : def;
};
type Entry = { record: MatchRecord; details: MatchDetails };
const LEVELS: Difficulty[] = ['easy', 'normal', 'hard'];

function play(seed: number, mode: Mode, difficulty: Difficulty): Entry[] {
  const w = new World({ seed, humanPlayer: false, mode, randomCorners: true });
  const ais = w.players.map((p) => new AIController(p.id, p.id === 0 ? 'normal' : difficulty));
  const info = (i: number) => ({ id: `${seed}-${i}`, at: 0, kind: 'solo' as const, difficulty, names: w.players.map(() => null) });
  const records: MatchRecord[] = [];
  while (records.filter(Boolean).length < w.players.length && w.tick < 60 * 60 * SIM_HZ) {
    for (const ai of ais) ai.update(w);
    w.step();
    w.players.forEach((_, i) => {
      const result = records[i] ? null : outcome(w, i);
      if (result) records[i] = recordOf(w, i, { ...info(i), result });
    });
  }
  return records.map((record, i) => ({ record, details: inFirstSeat(detailsOf(w, i, { ...info(i), result: record.result })) }));
}

/** Turns the board until the player of this entry sits in seat 0, as in every match against computers. */
function inFirstSeat(d: MatchDetails): MatchDetails {
  const n = d.players.length;
  const size = MODES[n === 8 ? 'teams' : 'ffa'].teamSize;
  const teams = n / size;
  const team = (t: number) => (t - Math.floor(d.me / size) + teams) % teams;
  const to = (i: number) => (i < 0 ? i : team(Math.floor(i / size)) * size + ((i % size) ^ (d.me % size)));
  const from = d.players.map((_, seat) => d.players.findIndex((_p, i) => to(i) === seat));
  const turn = <T>(list: T[]) => from.map((i) => list[i]);
  return {
    ...d, me: 0, winner: d.winner === null ? null : team(d.winner),
    players: turn(d.players).map((p, i) => ({ ...p, team: Math.floor(i / size), ai: i > 0 })),
    log: { at: d.log.at, soldiers: turn(d.log.soldiers), bunkers: turn(d.log.bunkers), kills: turn(d.log.kills) },
    moments: d.moments.map((m) => (m.t === 'nuke' ? { ...m, player: to(m.player) } : { ...m, player: to(m.player), by: to(m.by) })),
  };
}

const rng = new Rng(5);
const entries = Array.from({ length: arg('games', 2) }, (_, g) => play(11 + g, g % 3 === 1 ? 'ffa' : 'teams', LEVELS[g % 3])).flat();
const store: Record<string, string> = {};
let at = Date.now() - 25 * 60_000;
const matches = Array.from({ length: arg('matches', 30) }, (_, i): MatchRecord => {
  // two good matches, then one bad one
  const fits = entries.filter(({ record }) => (i % 3 === 1 ? record.place > 1 : record.place <= 2));
  const { record, details } = fits[Math.floor(rng.next() * fits.length)];
  const id = `sample-${i}`;
  store[`zc-details-${id}`] = JSON.stringify({ ...details, id });
  const then = Math.round(at);
  at -= (rng.next() < 0.3 ? 14 + rng.next() * 30 : 0.6 + rng.next()) * 3_600_000;
  return { ...record, id, at: then, ...(i % 9 === 4 ? { result: 'left', place: 0 } : {}) };
});
store['zc-matches'] = JSON.stringify(matches);
store['zc-profile'] = JSON.stringify({ since: at, name: 'Sam', nickname: 'Calm Otter' });
store['zc-difficulty'] = 'normal';
process.stdout.write(JSON.stringify(store));
