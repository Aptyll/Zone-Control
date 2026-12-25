/**
 * How often a new player's first attack works: with a full army, everybody goes for the nearest enemy bunker, and again
 * whenever the army has filled up. No upgrades, no second bunker. It works when a bunker falls to the player's side within
 * four and a half minutes.
 *
 *   npx tsx tools/first-attack.ts --games 40 --seed 1 --from 0      (attacks from the first full army on)
 *   npx tsx tools/first-attack.ts --games 40 --seed 1 --from 240    (stays home until 4:00, as slower players do)
 *
 * `--set` changes config values, see tools/overrides.ts; without the careless start: --set AI.easy.early.until=0
 */
import * as config from '../src/config';
import { SIM_HZ, ST, UT, type Difficulty, type Mode } from '../src/config';
import { AIController, levelFor } from '../src/sim/ai';
import { World } from '../src/sim/world';
import { override } from './overrides';

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const games = Number(arg('games', '10'));
const seed0 = Number(arg('seed', '1'));
const from = Number(arg('from', '0'));
const mode = arg('mode', 'teams') as Mode;
const difficulty = arg('difficulty', 'easy') as Difficulty;
/** Seconds between two orders. */
const THINK = 30;
const LIMIT = 270;

function play(seed: number): { fell: number; losses: number } {
  const w = new World({ seed, humanPlayer: true, mode });
  const ais = w.players.filter((p) => p.isAI).map((p) => new AIController(p.id, levelFor(w, p.id, difficulty)));
  const me = w.players[0];
  const home = w.structures.find((s) => s.owner === 0)!;
  const far = (s: { x: number; y: number }) => Math.hypot(s.x - home.x, s.y - home.y);
  let out = false;
  while (w.time < from + LIMIT) {
    for (const ai of ais) ai.update(w);
    if (w.tick && w.tick % (THINK * SIM_HZ) === 0) {
      const army = w.units.filter((u) => u.alive && u.owner === 0 && u.type !== UT.Builder);
      out = w.time >= from && army.length >= me.supplyCap * (out ? 0.4 : 0.94);
      const [target] = w.structures.filter((s) => s.alive && s.type === ST.Bunker && !w.allied(s.owner, 0)).sort((a, b) => far(a) - far(b));
      if (out) w.issue({ t: 'move', player: 0, units: army.map((u) => u.id), x: target.x, y: target.y, attack: true });
    }
    w.step();
    const fell = w.events.some((e) => e.t === 'structDeath' && e.type === ST.Bunker && e.killer >= 0 && w.allied(e.killer, 0));
    w.events.length = 0;
    if (fell) return { fell: w.time, losses: me.stats.losses };
  }
  return { fell: Infinity, losses: me.stats.losses };
}

for (const change of override(config)) console.log(change);
const all = Array.from({ length: games }, (_, i) => play(seed0 + i));
const middle = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)];
console.log(`${mode}, ${difficulty}, from ${from} s: worked in ${all.filter((r) => r.fell < Infinity).length} of ${games}, bunker down at ${Math.round(middle(all.map((r) => r.fell)))} s, ${middle(all.map((r) => r.losses))} soldiers lost`);
