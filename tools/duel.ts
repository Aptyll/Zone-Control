/**
 * Small armies in an empty arena, no computer players: how well soldiers fight and which type beats which.
 *
 *   npx tsx tools/duel.ts                                  every table, about half a minute
 *   npx tsx tools/duel.ts --only matchups --size 40 --seeds 40
 *
 * How to read the tables: docs/design/balance-testing.md.
 */
import { MAP, SIM_HZ, UNIT_STATS, UT, type UnitType } from '../src/config';
import type { Unit } from '../src/sim/entities';
import { Rng } from '../src/sim/rng';
import { World } from '../src/sim/world';
import { worth } from '../src/ui/strength';

export type Stance = 'attack' | 'hold' | 'idle' | 'move';
export interface Side {
  type: UnitType;
  n: number;
  stance: Stance;
  elite?: boolean;
  upgrades?: Record<string, number>;
  /** How many soldiers stand behind one another. About twice as wide as deep unless given. */
  deep?: number;
}

/** What one side did in a fight. Times are unit seconds. */
export interface SideResult {
  left: number; // soldiers still standing
  hpLeft: number; // share of the starting health
  shots: number;
  wasted: number; // shots that found their target already dead
  overkill: number; // damage beyond the last health of the victims
  damage: number;
  firing: number; // time with the gun running, while both sides fight
  alive: number; // time alive while both sides fight
  blind: number; // time with a ready gun and an enemy in range, not firing
}
export interface DuelResult { winner: number; seconds: number; sides: [SideResult, SideResult] }

const X = MAP.size / 2;
const Y = 45; // open ground, away from every bunker and from the steam vents
/** Seconds without a shot after which a fight is over: the last few of two even armies may walk past each other. */
const QUIET = 8;

/** An arena without builders or soldiers coming out of bunkers. */
export function arena(seed: number): World {
  const w = new World({ seed, humanPlayer: false, mode: 'ffa' });
  for (const s of w.structures) s.makesUnits = false;
  for (const u of w.units) if (u.alive) w.killUnit(u, -1);
  w.builderRespawns.length = 0;
  for (const p of w.fog.explored) p.fill(1);
  return w;
}

/** A block of soldiers, front row toward the enemy. `dir` is 1 for the left side and -1 for the right one. */
export function place(w: World, rng: Rng, owner: number, side: Side, dir: number, gap: number): Unit[] {
  const step = UNIT_STATS[side.type].radius * 2.6;
  const rows = Math.max(1, side.deep ? Math.ceil(side.n / side.deep) : Math.round(Math.sqrt(side.n * 2)));
  const out: Unit[] = [];
  for (let i = 0; i < side.n; i++) {
    const row = i % rows;
    const col = Math.floor(i / rows);
    const x = X - dir * (gap / 2 + col * step) + (rng.next() - 0.5) * 0.6;
    const y = Y + (row - (rows - 1) / 2) * step + (rng.next() - 0.5) * 0.6;
    out.push(w.spawnUnit(owner, side.type, x, y, side.elite)!);
  }
  return out;
}

export function order(w: World, units: Unit[], stance: Stance, dir: number, gap: number): void {
  const player = units[0].owner;
  const ids = units.map((u) => u.id);
  if (stance === 'hold') w.issue({ t: 'stop', player, units: ids, hold: true });
  if (stance === 'attack' || stance === 'move') w.issue({ t: 'move', player, units: ids, x: X + dir * (gap / 2 + 10), y: Y, attack: stance === 'attack' });
}

/** Side 0 stands left and side 1 right; `swap` turns that around, and who gets which player number. */
export function duel(a: Side, b: Side, seed: number, swap = false, gap = 50, maxSeconds = 240): DuelResult {
  const w = arena(seed);
  const rng = new Rng((seed * 2 + Number(swap)) * 7919 + 13);
  const setups = [a, b];
  const owner = swap ? [1, 0] : [0, 1];
  const dir = swap ? [-1, 1] : [1, -1];
  setups.forEach((s, i) => {
    if (s.upgrades) for (const [id, level] of Object.entries(s.upgrades)) w.players[owner[i]].upgrades[id] = level;
    (w as unknown as { recomputeDerived(p: number): void }).recomputeDerived(owner[i]);
  });
  const first = swap ? 1 : 0; // whoever is player 0 is placed first either way
  const armies: Unit[][] = [];
  for (const i of [first, 1 - first]) armies[i] = place(w, rng, owner[i], setups[i], dir[i], gap);
  const sideOf = (p: number) => (p === owner[0] ? 0 : 1);
  const res = [0, 1].map(() => ({ left: 0, hpLeft: 0, shots: 0, wasted: 0, overkill: 0, damage: 0, firing: 0, alive: 0, blind: 0 })) as [SideResult, SideResult];
  const startHp = armies.map((l) => l.reduce((s, u) => s + u.hp, 0));
  const hurt = w.damageUnit.bind(w);
  w.damageUnit = (v, base, attacker, type, shots, elite, by) => {
    const before = v.hp;
    hurt(v, base, attacker, type, shots, elite, by);
    const r = res[sideOf(attacker)];
    r.damage += before - v.hp;
    r.overkill += Math.max(0, -v.hp);
  };
  // The order units walk in turns around every tick, so fights that all began on the same tick would favor one side.
  for (let i = 1 + Math.floor(rng.next() * SIM_HZ); i > 0; i--) w.step();
  for (const i of [first, 1 - first]) order(w, armies[i], setups[i].stance, dir[i], gap);
  let started = -1;
  let latest = 0;
  let end = -1;
  const lastShot = new Map<number, number>();
  for (let t = 0; t < maxSeconds * SIM_HZ && end < 0; t++) {
    w.step();
    for (const e of w.events) {
      if (e.t === 'shot') {
        if (started < 0) started = w.tick;
        latest = w.tick;
        res[sideOf(e.owner)].shots++;
        lastShot.set(e.unit, w.tick);
      }
      if (e.t === 'hit') res[sideOf(e.owner)].wasted--;
    }
    w.events.length = 0;
    const standing = armies.map((l) => l.filter((u) => u.alive));
    if (!standing[0].length || !standing[1].length || (started >= 0 && w.tick - latest > QUIET * SIM_HZ)) end = latest;
    if (started < 0) continue;
    standing.forEach((l, i) => {
      for (const u of l) {
        const r = res[i];
        r.alive += 1 / SIM_HZ;
        if (u.cooldown > 0 || lastShot.get(u.id) === w.tick) {
          r.firing += 1 / SIM_HZ;
          continue;
        }
        const range = w.unitRange(u.owner, u.type, u.elite);
        if (standing[1 - i].some((v) => w.unitEdgeDist(u, v) <= range)) r.blind += 1 / SIM_HZ;
      }
    });
  }
  // let the last shots land, so that they do not count as wasted
  for (let t = 0; t < SIM_HZ; t++) w.step();
  for (const e of w.events) if (e.t === 'hit') res[sideOf(e.owner)].wasted--;
  armies.forEach((l, i) => {
    const alive = l.filter((u) => u.alive);
    res[i].left = alive.length;
    res[i].hpLeft = alive.reduce((s, u) => s + u.hp, 0) / startHp[i];
    res[i].wasted += res[i].shots;
  });
  const winner = res[0].left > 0 && !res[1].left ? 0 : res[1].left > 0 && !res[0].left ? 1 : -1;
  return { winner, seconds: end < 0 || started < 0 ? maxSeconds : (end - started) / SIM_HZ, sides: res };
}

const isMain = process.argv[1]?.endsWith('duel.ts');
if (isMain) {
  const arg = (name: string, def: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i >= 0 ? process.argv[i + 1] : def;
  };
  const n = Number(arg('size', '20'));
  const seeds = Number(arg('seeds', '10'));
  const TYPES = [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper];
  const name = (t: UnitType) => UNIT_STATS[t].name.padEnd(8);
  const pct = (v: number) => `${Math.round(v * 100)}%`.padStart(4);

  /** Averages over all seeds, each fought from both ends of the field. `leftWins` far from 50% in an even fight means that a side of the map is worth something. */
  const many = (a: Side, b: Side) => {
    const sides = [0, 1].map(() => ({ wins: 0, left: 0, hpLeft: 0, shots: 0, wasted: 0, overkill: 0, damage: 0, firing: 0, alive: 0, blind: 0 }));
    let seconds = 0;
    let leftWins = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      for (const swap of [false, true]) {
        const r = duel(a, b, seed, swap);
        seconds += r.seconds;
        if (r.winner >= 0) sides[r.winner].wins++;
        if (r.winner === (swap ? 1 : 0)) leftWins++;
        r.sides.forEach((s, i) => Object.entries(s).forEach(([k, v]) => (sides[i][k as keyof SideResult] += v)));
      }
    }
    const m = seeds * 2;
    for (const s of sides) for (const k of Object.keys(s) as Array<keyof typeof s>) s[k] /= m;
    return { sides, seconds: seconds / m, leftWins: leftWins / m };
  };

  const TABLES: Record<string, () => void> = {
    mirror() {
      console.log(`\nEven fights, ${n} against ${n}, both attack-move`);
      for (const type of TYPES) {
        const r = many({ type, n, stance: 'attack' }, { type, n, stance: 'attack' });
        const both = (k: keyof SideResult) => r.sides[0][k] + r.sides[1][k];
        console.log(`${name(type)} ${r.seconds.toFixed(1).padStart(5)} s | left side wins ${pct(r.leftWins)} | winner has ${pct(both('left') / n)} left | shots wasted ${pct(both('wasted') / both('shots'))} | time shooting ${pct(both('firing') / both('alive'))} | enemy in range, not shooting ${pct(both('blind') / both('alive'))}`);
      }
    },
    stances() {
      console.log(`\nSoldiers that wait against as many of the same type that attack-move`);
      for (const type of TYPES) for (const [stance, size] of [['hold', n], ['idle', n], ['idle', 3 * n]] as const) {
        const [a, b] = many({ type, n: size, stance }, { type, n: size, stance: 'attack' }).sides;
        console.log(`${name(type)} ${String(size).padStart(3)} ${stance} | win ${pct(a.wins)}, attackers ${pct(b.wins)} | health left ${pct(a.hpLeft)} and ${pct(b.hpLeft)} | shots ${a.shots.toFixed(0)} and ${b.shots.toFixed(0)}`);
      }
    },
    matchups() {
      console.log(`\nType against type, ${n} against ${n}, both attack-move: how often the row wins, and its health left`);
      console.log(`${''.padEnd(9)}${TYPES.map((t) => name(t).padEnd(14)).join('')}`);
      for (const type of TYPES) {
        const cells = TYPES.map((foe) => {
          const [a] = many({ type, n, stance: 'attack' }, { type: foe, n, stance: 'attack' }).sides;
          return `${pct(a.wins)} (${pct(a.hpLeft).trim()})`.padEnd(14);
        });
        console.log(`${name(type)} ${cells.join('')}`);
      }
    },
    strength() {
      console.log(`\nOne soldier is worth how many others: what the interface says, and what is even with ${n} of them in fights`);
      const w = arena(1);
      const pairs = TYPES.flatMap((type) => [...TYPES.filter((foe) => foe < type).map((foe) => [type, false, foe] as const), [type, true, type] as const]);
      for (const [type, elite, foe] of pairs) {
        const says = worth(w, { owner: 0, type, elite }, { owner: 1, type: foe, elite: false });
        let few = Math.floor(n / says / 1.4);
        let enough = Math.ceil((n / says) * 1.4);
        while (enough - few > 1) {
          const half = (few + enough) >> 1;
          if (many({ type, elite, n: half, stance: 'attack' }, { type: foe, n, stance: 'attack' }).sides[0].wins >= 0.5) enough = half;
          else few = half;
        }
        console.log(`${(elite ? 'Elite ' : '') + name(type)} in ${name(foe)} | says ${says.toFixed(2)} | fights ${(n / (enough - 0.5)).toFixed(2)}`);
      }
    },
  };
  for (const t of arg('only', Object.keys(TABLES).join(',')).split(',')) TABLES[t]();
}
