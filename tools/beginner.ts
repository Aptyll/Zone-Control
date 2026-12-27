/**
 * Headless matches where a scripted beginner plays seat 0 against (and beside) the real AI, to see what a first match
 * is like: when things happen, whether the player survives, and how long it takes.
 *
 *   npx tsx tools/beginner.ts --style tips --mode teams --difficulty easy --games 6 --max 60
 *
 * Styles, from least to most help followed:
 *   idle    does nothing at all
 *   save    sends the army to the center once in a while and saves for bunkers, never buys an upgrade
 *   tips    does what the in-match tips say: attack-move, fight around the middle until the second bunker stands
 *           (not on Easy), collect crystals, cheap upgrades, then bunkers, more upgrades with every bunker, a supply cache, and elite
 *           bunkers when there is no room for more
 *   attack  as the test players did: waits at home for a full army, goes for the nearest enemy bunker until hardly
 *           anybody is left, and starts over. Buys the same things. Says how many armies that took until a bunker fell
 *
 * It also says how many of the first ten minutes went by without a fight, meaning without a single kill or loss, and
 * when each team fell, so that nobody has to be the one everybody knocks out.
 * With teams it counts how often the computer partner was there: in the player's own attacks on bunkers, and when
 * the player's bunkers were under attack. `--set` changes config values, see tools/overrides.ts; for a partner that
 * only follows its own plans: --set AI_PARTNER.joinFrom=9999. `--partner hard` gives it another level than the game would.
 *
 * `--asks defend` lets the player call the partner to a bunker under attack and bring its own army there. With `--asks guard` the partner is to
 * defend the bunker closest to the middle all match long, while the player goes on as usual. Both say how often the player asked, for how many
 * seconds enemies shot at something of the player's close to that place, and for how many of those the partner fought there.
 */
import * as config from '../src/config';
import { MAP, MODES, SIM_HZ, ST, STRUCT_STATS, TILE, UPGRADES, UT, type Difficulty, type Mode } from '../src/config';
import { AIController, levelFor } from '../src/sim/ai';
import type { Structure, Unit } from '../src/sim/entities';
import { World } from '../src/sim/world';
import { TIP_LIST, type TipCtx } from '../src/ui/tips';
import { override } from './overrides';

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const style = arg('style', 'tips');
const mode = arg('mode', 'teams') as Mode;
const difficulty = arg('difficulty', 'easy') as Difficulty;
const games = Number(arg('games', '4'));
const seed0 = Number(arg('seed', '1'));
const partnerLevel = arg('partner', '') as Difficulty | '';
const maxMin = Number(arg('max', '60'));
/** Seconds between two decisions. Beginners look away, read and hesitate. */
const think = Number(arg('think', '15'));
const asks = arg('asks', '') as 'defend' | 'guard' | '';
/** Looks for alarms this often, and does not ask again before the partner would leave. Seconds. */
const ASK = { every: 3, again: 40 };

/** One tile further in each time, starting next to home: what a beginner reading the tile symbols would try. */
const SITES: Array<[number, number]> = [[2, 6], [1, 5], [2, 5], [3, 6], [3, 5], [3, 4]];
/** Levels of each upgrade it buys before it saves for a bunker. */
const FIRST_LEVELS = 4;

/** Fights at one bunker, the player's own attacks or attacks on the player, and whether the partner took part. */
class Fights {
  private now = new Map<number, { partner: number; until: number }>();
  private all = 0;
  private together = 0;
  private fell = 0;

  /** `there` says whether soldiers fight at this bunker right now, `partner` how many of the partner's are around it. */
  see(b: Structure, there: boolean, partner: number, time: number): void {
    let f = this.now.get(b.id);
    if (there && !f) this.now.set(b.id, (f = { partner: 0, until: 0 }));
    if (!f) return;
    f.partner = Math.max(f.partner, partner);
    if (there) f.until = time + 10;
    if (b.alive && time < f.until) return;
    this.now.delete(b.id);
    this.all++;
    if (f.partner >= 8) this.together++;
    if (!b.alive) this.fell++;
  }

  toString(): string {
    return `${this.all}, partner there ${this.together}, bunker fell ${this.fell}`;
  }
}

function play(seed: number): string {
  const w = new World({ seed, humanPlayer: true, mode });
  const learns = style === 'tips' || style === 'attack';
  const levelOf = (p: number): Difficulty => (partnerLevel && w.allied(p, 0) ? partnerLevel : levelFor(w, p, difficulty));
  const ais = w.players.filter((p) => p.isAI).map((p) => new AIController(p.id, levelOf(p.id)));
  const me = w.players[0];
  const first: Record<string, number> = {};
  const mark = (k: string) => (first[k] ??= +(w.time / 60).toFixed(1));
  const army = () => w.units.filter((u) => u.alive && u.owner === 0 && u.type !== UT.Builder);
  const line: string[] = [];
  const advice: TipCtx = { w, me: 0, host: { human: 0, easy: difficulty === 'easy', name: (p) => MODES[mode].names[p], selected: () => 0 }, did: () => false, just: () => false, loss: null, losses: 0 };
  let toMiddle = false; // was told to fight there for now
  let out = false; // the army is on an attack
  const armies: string[] = []; // each one sent out until the first enemy bunker fell: when, and its kills and losses
  let spent = 0; // soldiers lost until then
  let sent = { at: 0, kills: 0, losses: 0 };
  const attacks = new Fights();
  const raids = new Fights();
  const fell: string[] = [];
  let quiet = 0;
  let fought = 0; // kills and losses until the last full minute
  let asked = { x: 0, y: 0, until: 0 }; // where the partner should defend
  const calls = { all: 0, fire: 0, helped: 0 };
  while (w.winner < 0 && w.time < maxMin * 60) {
    for (const ai of ais) ai.update(w);
    if (asks && me.alive && w.time >= asked.until && w.tick % (ASK.every * SIM_HZ) === 0) ask();
    if (style !== 'idle' && me.alive && w.tick % (think * SIM_HZ) === 0 && w.tick > 0 && !(asks === 'defend' && w.time < asked.until)) decide();
    w.step();
    if (me.alive && me.supplyUsed >= me.supplyCap) mark('supplyFull');
    for (const e of w.events) {
      if (e.t === 'death' && e.owner === 0) mark('firstLoss');
      if (e.t === 'death' && e.killer === 0) mark('firstKill');
      if (e.t === 'crystal' && e.owner === 0) mark('crystal');
      if (e.t === 'upgrade' && e.owner === 0) mark('upgrade');
      if (e.t === 'underAttack' && e.owner === 0) mark('attacked');
      if (e.t === 'built' && e.owner === 0 && e.type === ST.Bunker) mark('bunker2');
      if (e.t === 'structDeath' && e.killer === 0 && e.type === ST.Bunker) {
        if (first.bunkerKill === undefined) spent = me.stats.losses;
        mark('bunkerKill');
      }
      if (e.t === 'structDeath' && e.owner === 0 && e.type === ST.Bunker) mark('bunkerLost');
      if (e.t === 'eliminated' && e.player === 0) mark('OUT');
      const team = e.t === 'eliminated' ? w.players[e.player].team : -1;
      if (team >= 0 && !w.players.some((p) => p.alive && p.team === team)) fell.push(`${team === me.team ? 'own team' : `team ${team}`} ${(w.time / 60).toFixed(0)}`);
    }
    w.events.length = 0;
    if (mode === 'teams' && w.tick % 10 === 0) watch();
    if (w.tick % (60 * SIM_HZ) === 0 && w.time <= 600) {
      if (me.stats.kills + me.stats.losses === fought) quiet++;
      fought = me.stats.kills + me.stats.losses;
    }
    if (w.tick % (5 * 60 * SIM_HZ) === 0) line.push(`${Math.round(w.time / 60)}m:${me.bunkerCount}b/${army().length}u/${Math.round(me.stats.mineralsEarned)}m/${me.stats.kills}-${me.stats.losses}`);
  }

  function watch(): void {
    if (w.time < asked.until) {
      const shoot = w.units.filter((u) => u.alive && u.inRange && u.target >= 0 && Math.hypot(u.x - asked.x, u.y - asked.y) < 48);
      const at = (u: Unit) => (u.targetIsStruct ? w.structures[u.target] : w.units[u.target]);
      const fire = shoot.filter((u) => at(u).owner === 0 && Math.hypot(at(u).x - asked.x, at(u).y - asked.y) < 30).length;
      if (fire >= 4) calls.fire++;
      if (fire >= 4 && shoot.filter((u) => u.owner === w.partners(0)[0].id && !u.targetIsStruct).length >= 4) calls.helped++;
    }
    const around = (b: Structure, fits: (u: Unit) => boolean) => w.units.filter((u) => u.alive && u.type !== UT.Builder && fits(u) && Math.hypot(u.x - b.x, u.y - b.y) < 32).length;
    for (const b of w.structures) {
      if (b.type !== ST.Bunker) continue;
      const partner = around(b, (u) => u.owner === w.partners(0)[0].id);
      if (b.owner === 0) raids.see(b, b.alive && w.tick - b.lastHitTick < SIM_HZ && around(b, (u) => !w.allied(u.owner, 0)) >= 8, partner, w.time);
      else if (!w.allied(b.owner, 0)) attacks.see(b, b.alive && around(b, (u) => u.owner === 0) >= 10, partner, w.time);
    }
  }

  /** Asks the partner to defend a bunker. In trouble the player goes there too. */
  function ask(): void {
    const own = w.structures.filter((s) => s.alive && s.owner === 0 && s.type === ST.Bunker);
    const foes = (b: Structure) => w.units.filter((u) => u.alive && u.type !== UT.Builder && !w.allied(u.owner, 0) && w.unitVisibleTo(0, u) && Math.hypot(u.x - b.x, u.y - b.y) < 32).length;
    const middle = (b: Structure) => Math.hypot(b.x - MAP.size / 2, b.y - MAP.size / 2);
    const b = asks === 'guard' ? own.sort((p, q) => middle(p) - middle(q))[0] : own.find((s) => w.tick - s.lastHitTick < SIM_HZ && foes(s) >= 5);
    if (!b) return;
    asked = { x: b.x, y: b.y, until: w.time + ASK.again };
    calls.all++;
    w.issue({ t: 'signal', player: 0, kind: 'defend', x: b.x, y: b.y });
    const units = asks === 'guard' ? [] : army();
    if (units.length) w.issue({ t: 'move', player: 0, units: units.map((u) => u.id), x: b.x, y: b.y, attack: true });
  }

  function decide(): void {
    const units = army();
    toMiddle = me.bunkerCount < 2 && (toMiddle || (style === 'tips' && says('plan')));
    const cr = learns ? w.crystals.find((c) => w.fog.isVisible(0, c.x, c.y)) : undefined;
    if (style === 'attack') {
      const goes = out ? units.length >= me.supplyCap * 0.4 : me.supplyUsed >= me.supplyCap * 0.95;
      if (goes && !out) sent = { at: w.time, kills: me.stats.kills, losses: me.stats.losses };
      if (out && !goes && first.bunkerKill === undefined) armies.push(`${(sent.at / 60).toFixed(1)} ${me.stats.kills - sent.kills}-${me.stats.losses - sent.losses}`);
      out = goes;
    }
    if (units.length >= 10 && (style !== 'attack' || out)) {
      const home = w.structures.find((s) => s.alive && s.owner === 0)!;
      const goal = toMiddle ? { x: MAP.size / 2, y: MAP.size / 2 } : out || me.supplyUsed >= me.supplyCap * 0.8
        ? w.structures.filter((s) => s.alive && s.type === ST.Bunker && !w.allied(s.owner, 0)).sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))[0]
        : { x: MAP.size * 0.42, y: MAP.size * 0.58 };
      if (goal) w.issue({ t: 'move', player: 0, units: units.map((u) => u.id), x: goal.x, y: goal.y, attack: true });
      if (cr) w.issue({ t: 'move', player: 0, units: units.slice(0, 3).map((u) => u.id), x: cr.x, y: cr.y, attack: false });
    }
    const builder = w.units.find((u) => u.alive && u.owner === 0 && u.type === UT.Builder);
    if (learns) {
      // cheap levels first, then save for a bunker
      upgrade(['weapons', 'armor', 'regen', 'range'], FIRST_LEVELS);
      while (says('levels') && upgrade(['weapons', 'armor', 'regen', 'range'], Math.min(...['weapons', 'armor', 'regen', 'range'].map((id) => me.level(id))) + 1));
      if (builder && says('cache')) cache(builder);
    }
    if (me.minerals < STRUCT_STATS[ST.Bunker].cost) return;
    if (builder) for (const [c, r] of SITES) if (w.issueBuild(0, builder.id, ST.Bunker, (c + 0.5) * TILE, (r + 0.5) * TILE)) return;
    // no room for another bunker
    if (!learns || !says('elite')) return;
    const plain = w.structures.find((s) => s.owner === 0 && !w.structOrderError(s, 'elite'));
    if (plain) w.issueStructOrder(0, plain.id, 'elite');
    else upgrade(['weapons', 'armor', 'regen', 'range'], Infinity);
  }

  /** Whether the game would give this advice now (src/ui/tips.ts). */
  function says(id: string): boolean {
    const tip = TIP_LIST.find((t) => t.id === id)!;
    return tip.ready(advice) && !tip.done(advice);
  }

  /** Buys one level of each of these that it can afford, if it has fewer than `limit`. */
  function upgrade(ids: string[], limit: number): boolean {
    return ids.filter((id) => me.level(id) < limit && UPGRADES.some((u) => u.id === id) && me.minerals >= w.upgradeCostFor(0, id) && w.issueUpgrade(0, id)).length > 0;
  }

  /** A supply cache at the first free spot around home. */
  function cache(builder: Unit): void {
    const home = w.structures.find((s) => s.alive && s.owner === 0 && s.type === ST.Bunker)!;
    for (let dy = -20; dy <= 20; dy += 5) {
      for (let dx = -20; dx <= 20; dx += 5) if (w.issueBuild(0, builder.id, ST.Depot, home.x + dx, home.y + dy)) return;
    }
  }

  const won = w.winner >= 0 && w.allied(w.winner, 0);
  const end = w.winner < 0 ? `no winner by ${maxMin}` : `${won ? 'WON' : 'lost'} at ${(w.time / 60).toFixed(1)}`;
  const lost = style === 'attack' ? ` | armies lost before a bunker fell ${armies.length}: ${armies.join(', ')}, soldiers ${spent || me.stats.losses}` : '';
  const called = asks ? ` | asked for defense ${calls.all} times, under fire there for ${calls.fire / 2} s, partner fought ${calls.helped / 2} s` : '';
  const team = mode === 'teams' ? ` | own attacks ${attacks} | attacks on own bunkers ${raids}${called}` : '';
  return `seed ${seed}: ${end} | fell: ${fell.join(', ') || 'nobody'} | ${Object.entries(first).map(([k, v]) => `${k} ${v}`).join(', ')} | ${line.join(' ')} | quiet ${quiet} of the first 10 min | kills ${me.stats.kills} losses ${me.stats.losses}${lost}${team}`;
}

for (const change of override(config)) console.log(change);
console.log(`${style}, ${mode} (${MODES[mode].names.length} players), ${difficulty}. Times are game minutes; divide by 1.4 for real ones.`);
for (let g = 0; g < games; g++) console.log(play(seed0 + g));
