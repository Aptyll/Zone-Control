/**
 * Headless matches where a scripted beginner plays seat 0 against (and beside) the real AI, to see what a first match
 * is like: when things happen, whether the player survives, and how long it takes.
 *
 *   npx tsx tools/beginner.ts --style tips --mode teams --difficulty easy --games 6 --max 60
 *
 * Styles, from least to most help followed:
 *   idle    does nothing at all
 *   save    sends the army to the center once in a while and saves for bunkers, never buys an upgrade
 *   tips    does what the in-match tips say: attack-move, collect crystals, cheap upgrades, then bunkers
 */
import { MAP, MODES, SIM_HZ, ST, STRUCT_STATS, TILE, UPGRADES, UT, type Difficulty, type Mode } from '../src/config';
import { AIController, levelFor } from '../src/sim/ai';
import { World } from '../src/sim/world';

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const style = arg('style', 'tips');
const mode = arg('mode', 'teams') as Mode;
const difficulty = arg('difficulty', 'easy') as Difficulty;
const games = Number(arg('games', '4'));
const seed0 = Number(arg('seed', '1'));
const maxMin = Number(arg('max', '60'));
/** Seconds between two decisions. Beginners look away, read and hesitate. */
const think = Number(arg('think', '15'));

/** One tile further in each time, starting next to home: what a beginner reading the tile symbols would try. */
const SITES: Array<[number, number]> = [[2, 6], [1, 5], [2, 5], [3, 6], [3, 5], [3, 4]];

function play(seed: number): string {
  const w = new World({ seed, humanPlayer: true, mode });
  const ais = w.players.filter((p) => p.isAI).map((p) => new AIController(p.id, levelFor(w, p.id, difficulty)));
  const me = w.players[0];
  const first: Record<string, number> = {};
  const mark = (k: string) => (first[k] ??= +(w.time / 60).toFixed(1));
  const army = () => w.units.filter((u) => u.alive && u.owner === 0 && u.type !== UT.Builder);
  const line: string[] = [];
  while (w.winner < 0 && w.time < maxMin * 60) {
    for (const ai of ais) ai.update(w);
    if (style !== 'idle' && me.alive && w.tick % (think * SIM_HZ) === 0 && w.tick > 0) decide();
    w.step();
    if (me.alive && me.supplyUsed >= me.supplyCap) mark('supplyFull');
    for (const e of w.events) {
      if (e.t === 'death' && e.owner === 0) mark('firstLoss');
      if (e.t === 'death' && e.killer === 0) mark('firstKill');
      if (e.t === 'crystal' && e.owner === 0) mark('crystal');
      if (e.t === 'upgrade' && e.owner === 0) mark('upgrade');
      if (e.t === 'underAttack' && e.owner === 0) mark('attacked');
      if (e.t === 'built' && e.owner === 0 && e.type === ST.Bunker) mark('bunker2');
      if (e.t === 'structDeath' && e.killer === 0 && e.type === ST.Bunker) mark('bunkerKill');
      if (e.t === 'structDeath' && e.owner === 0 && e.type === ST.Bunker) mark('bunkerLost');
      if (e.t === 'eliminated' && e.player === 0) mark('OUT');
    }
    w.events.length = 0;
    if (w.tick % (5 * 60 * SIM_HZ) === 0) line.push(`${Math.round(w.time / 60)}m:${me.bunkerCount}b/${army().length}u/${Math.round(me.stats.mineralsEarned)}m`);
  }

  function decide(): void {
    const units = army();
    const cr = style === 'tips' ? w.crystals.find((c) => w.fog.isVisible(0, c.x, c.y)) : undefined;
    if (units.length >= 10) {
      const home = w.structures.find((s) => s.alive && s.owner === 0)!;
      const goal = me.supplyUsed >= me.supplyCap * 0.8
        ? w.structures.filter((s) => s.alive && s.type === ST.Bunker && !w.allied(s.owner, 0)).sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))[0]
        : { x: MAP.size * 0.42, y: MAP.size * 0.58 };
      if (goal) w.issue({ t: 'move', player: 0, units: units.map((u) => u.id), x: goal.x, y: goal.y, attack: true });
      if (cr) w.issue({ t: 'move', player: 0, units: units.slice(0, 3).map((u) => u.id), x: cr.x, y: cr.y, attack: false });
    }
    if (style === 'tips') {
      // cheap levels first, then save for a bunker
      for (const id of ['weapons', 'armor', 'regen', 'range']) {
        if (me.level(id) < 4 && UPGRADES.some((u) => u.id === id) && me.minerals >= w.upgradeCostFor(0, id)) w.issueUpgrade(0, id);
      }
    }
    if (me.minerals >= STRUCT_STATS[ST.Bunker].cost) {
      const b = w.units.find((u) => u.alive && u.owner === 0 && u.type === UT.Builder);
      if (b) for (const [c, r] of SITES) if (w.issueBuild(0, b.id, ST.Bunker, (c + 0.5) * TILE, (r + 0.5) * TILE)) break;
    }
  }

  const won = w.winner >= 0 && w.allied(w.winner, 0);
  const end = w.winner < 0 ? `no winner by ${maxMin}` : `${won ? 'WON' : 'lost'} at ${(w.time / 60).toFixed(1)}`;
  return `seed ${seed}: ${end} | ${Object.entries(first).map(([k, v]) => `${k} ${v}`).join(', ')} | ${line.join(' ')} | kills ${me.stats.kills} losses ${me.stats.losses}`;
}

console.log(`${style}, ${mode} (${MODES[mode].names.length} players), ${difficulty}. Times are game minutes; divide by 1.4 for real ones.`);
for (let g = 0; g < games; g++) console.log(play(seed0 + g));
