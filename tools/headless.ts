/**
 * Headless AI-vs-AI matches for balance testing. No browser, no rendering.
 *
 *   npm run headless -- --games 4 --mode teams --difficulty normal --seed 1 --max 60
 *
 * Prints one line per match plus averages. Uses the exact simulation and AI the game uses.
 */
import * as CONFIG from '../src/config';
import { MODES, SIM_HZ, UT, type Difficulty, type Mode } from '../src/config';
import { AIController } from '../src/sim/ai';
import { World } from '../src/sim/world';

function arg(name: string, def: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

const games = Number(arg('games', '4'));
const seed0 = Number(arg('seed', '1'));
const maxMinutes = Number(arg('max', '60'));
const diffArg = arg('difficulty', 'normal');
const cliMode = arg('mode', 'ffa') as Mode;
if (!MODES[cliMode]) throw new Error(`--mode: use ${Object.keys(MODES).join(' or ')}`);
const NAMES = MODES[cliMode].names;
const zeros = () => NAMES.map(() => 0);
const verbose = process.argv.includes('--verbose');

/**
 * --set BLOCK.key=value (repeatable) overrides a config value for this run only, e.g.
 *   --set COMBAT.structureDamageMult=0.1 --set AI.normal.attackArmyMin=40
 * Lets you compare tuning candidates without editing src/config.ts.
 */
for (let i = 0; i < process.argv.length; i++) {
  if (process.argv[i] !== '--set') continue;
  const [path, raw] = process.argv[i + 1].split('=');
  const keys = path.split('.');
  let obj = (CONFIG as unknown as Record<string, unknown>)[keys[0]] as Record<string, unknown>;
  for (const k of keys.slice(1, -1)) obj = obj[k] as Record<string, unknown>;
  const last = keys[keys.length - 1];
  if (!obj || !(last in obj)) throw new Error(`--set: unknown config path ${path}`);
  obj[last] = raw === 'true' ? true : raw === 'false' ? false : Number(raw);
  console.log(`override ${path} = ${obj[last]}`);
}

export interface MatchResult {
  /** Corner of each team: 0 bottom left, then clockwise. */
  corners: number[];
  seed: number;
  winner: number;
  minutes: number;
  eliminations: Array<{ player: number; minute: number }>;
  peakUnits: number;
  peakArmy: number[];
  bunkersBuilt: number[];
  kills: number[];
  mineralsEarned: number[];
  nukes: number[];
  msPerTick: number;
  firstExpansion: number[];
  /** Elite bunkers finished, nukes bought, and minerals sent to a partner, per player. */
  elites: number[];
  nukesBought: number[];
  given: number[];
  howitzers: { built: number; shots: number; deployedShots: number; deploys: number };
}

export function runMatch(seed: number, difficulties: Difficulty[], maxMin: number, log = false, mode: Mode = cliMode): MatchResult {
  const NAMES = MODES[mode].names;
  const zeros = () => NAMES.map(() => 0);
  const w = new World({ seed, humanPlayer: false, mode, randomCorners: !process.argv.includes('--fixed') });
  const ais = w.players.map((p) => new AIController(p.id, difficulties[p.id % difficulties.length]));
  const maxTicks = maxMin * 60 * SIM_HZ;
  let peakUnits = 0;
  const peakArmy = zeros();
  const firstExpansion = NAMES.map(() => -1);
  const elim: Array<{ player: number; minute: number }> = [];
  const elites = zeros();
  const nukesBought = zeros();
  const given = zeros();
  const howitzers = { built: 0, shots: 0, deployedShots: 0, deploys: 0 };
  const t0 = performance.now();
  while (w.winner < 0 && w.tick < maxTicks) {
    for (const ai of ais) ai.update(w);
    w.step();
    for (const e of w.events) {
      if (e.t === 'eliminated') elim.push({ player: e.player, minute: +(w.time / 60).toFixed(1) });
      if (e.t === 'built' && e.type === 0 && firstExpansion[e.owner] < 0) firstExpansion[e.owner] = +(w.time / 60).toFixed(1);
    }
    for (const e of w.events) {
      if (e.t === 'spawn' && e.type === UT.Howitzer) howitzers.built++;
      if (e.t === 'shot' && e.type === UT.Howitzer && e.unit >= 0) {
        howitzers.shots++;
        if (w.units[e.unit].siege >= 1) howitzers.deployedShots++;
      }
      if (e.t === 'siege' && e.deploy) howitzers.deploys++;
      if (e.t === 'structOrder' && e.done && e.order === 'elite') elites[e.owner]++;
      if (e.t === 'nukeBought') nukesBought[e.owner]++;
      if (e.t === 'gift') given[e.from] += e.amount;
    }
    w.events.length = 0;
    if (w.tick % 30 === 0) {
      let n = 0;
      const army = zeros();
      for (let i = 0; i < w.unitHigh; i++) {
        const u = w.units[i];
        if (!u.alive) continue;
        n++;
        if (u.type !== UT.Builder) army[u.owner]++;
      }
      peakUnits = Math.max(peakUnits, n);
      for (let p = 0; p < NAMES.length; p++) peakArmy[p] = Math.max(peakArmy[p], army[p]);
      if (log && w.tick % (60 * SIM_HZ) === 0) {
        const pl = w.players.map((p) => `${NAMES[p.id]}:${p.alive ? `${p.bunkerCount}b/${army[p.id]}u/${p.minerals}m` : 'out'}`);
        console.log(`  t=${(w.time / 60).toFixed(0)}m ${pl.join(' ')}`);
      }
    }
  }
  const ms = performance.now() - t0;
  return {
    corners: w.corners.map((_, t) => w.corners.indexOf(t)),
    seed,
    winner: w.winner,
    minutes: +(w.time / 60).toFixed(1),
    eliminations: elim,
    peakUnits,
    peakArmy,
    bunkersBuilt: w.players.map((p) => p.stats.bunkersBuilt),
    kills: w.players.map((p) => p.stats.kills),
    mineralsEarned: w.players.map((p) => p.stats.mineralsEarned),
    nukes: w.players.map((p) => p.stats.nukes),
    msPerTick: ms / w.tick,
    firstExpansion,
    elites,
    nukesBought,
    given,
    howitzers,
  };
}

const isMain = process.argv[1]?.endsWith('headless.ts');
if (isMain) {
  const diffs: Difficulty[] = diffArg.includes(',')
    ? (diffArg.split(',') as Difficulty[])
    : [diffArg as Difficulty];
  const results: MatchResult[] = [];
  for (let g = 0; g < games; g++) {
    const r = runMatch(seed0 + g, diffs, maxMinutes, verbose);
    results.push(r);
    console.log(
      `seed ${r.seed}: winner ${r.winner >= 0 ? NAMES[r.winner] + ` (P${r.winner}${cliMode === 'teams' ? `, team ${Math.floor(r.winner / 2)}` : ''})` : 'none (time cap)'} from corner ${r.winner >= 0 ? r.corners[Math.floor(r.winner / MODES[cliMode].teamSize)] : '-'} at ${r.minutes} min | ` +
      `elims ${r.eliminations.map((e) => `P${e.player}@${e.minute}`).join(' ')} | peak units ${r.peakUnits} | ` +
      `bunkers built ${r.bunkersBuilt.join('/')} | 2nd bunker at ${r.firstExpansion.join('/')} min | nukes ${r.nukes.join('/')} (bought ${r.nukesBought.join('/')}) | elites ${r.elites.join('/')} | earned ${r.mineralsEarned.join('/')} | given ${r.given.join('/')} | howitzers ${r.howitzers.built} built, ${r.howitzers.shots} shots (${r.howitzers.deployedShots} deployed, ${r.howitzers.deploys} deploys) | ` +
      `${r.msPerTick.toFixed(2)} ms/tick`,
    );
  }
  const finished = results.filter((r) => r.winner >= 0);
  const avg = finished.reduce((a, r) => a + r.minutes, 0) / Math.max(1, finished.length);
  const inRange = finished.filter((r) => r.minutes >= 15 && r.minutes <= 25).length;
  console.log(`\n${finished.length}/${results.length} finished, average ${avg.toFixed(1)} min, ${inRange} in the 15 to 25 min target`);
  const wins = zeros();
  for (const r of finished) wins[r.winner]++; // in teams: whichever partner is listed first among the survivors
  console.log(`wins by seat: ${wins.join(' / ')}`);
  if (new Set(diffs).size > 1) {
    const by: Record<string, number> = {};
    for (const d of diffs) by[d] = 0;
    for (const r of finished) by[diffs[r.winner % diffs.length]]++;
    console.log(`wins by difficulty: ${Object.entries(by).map(([d, n]) => `${d} ${n}`).join(', ')}`);
  }
}
