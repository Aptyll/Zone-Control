/**
 * Staged fights around a place that a computer partner was asked to defend: does it help, what is left, and is it back afterwards?
 *
 *   npx tsx tools/guard.ts                                   every table, about a minute
 *   npx tsx tools/guard.ts --only near --level hard
 *   npx tsx tools/guard.ts --set AI_PARTNER.helpRadius=-1    the partner stays at the place, as it did until 2026-12-27
 *
 * 30 Troopers of the partner stand at the place: open ground, beside the steam around the center, or the player's first bunker.
 *   near   soldiers of the player fight some distance away
 *   both   the same, while a third team attacks the place
 *   next   enemies attack a bunker of the player one tile away
 *   post   enemies attack the bunker at the place, from the side where the partner does not stand
 */
import * as config from '../src/config';
import { MAP, SIM_HZ, ST, TILE, UT, type Difficulty } from '../src/config';
import { AIController } from '../src/sim/ai';
import type { Unit } from '../src/sim/entities';
import { World } from '../src/sim/world';
import { override } from './overrides';

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const level = arg('level', 'normal') as Difficulty;
const SETS = ['near', 'both', 'next', 'post'] as const;
type Set = (typeof SETS)[number];

const PLACES: Array<[number, number]> = [[2.5, 6.5], [3.5, 5.5], [1.5, 7.5]].map(([c, r]) => [c * TILE, r * TILE]);
/** Between the two armies. */
const APART = 13;
/** In `post` the partner comes from this far behind the bunker. */
const BEHIND = 26;
const SECONDS = 50;

interface Case {
  set: Set;
  place: [number, number];
  /** The direction of the fight from the place, in degrees, and how far away the player's soldiers start. */
  angle: number;
  d: number;
  mine: number;
  foes: number;
  /** The enemies hold their ground, or only have eyes for the bunker. Otherwise they come. */
  still: boolean;
  /** Soldiers of a third team that attack the place. */
  others: number;
}
interface Result { after: number; own: number; partner: number; enemies: number; health: number; back: number }

const alive = (list: Unit[]) => list.filter((u) => u.alive);
const mean = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : NaN);

/** Plays one fight, or returns null when it would not fit on the map. */
function run(c: Case): Result | null {
  const [px, py] = c.place;
  const [kx, ky] = [Math.cos((c.angle * Math.PI) / 180), -Math.sin((c.angle * Math.PI) / 180)];
  const at = (d: number, side = 0): [number, number] => [px + d * kx - side * ky, py + d * ky + side * kx];
  const ends = [at(c.set === 'next' ? TILE + 37 : c.d + APART), at(c.set === 'post' ? -BEHIND : 0)];
  if (ends.flat().some((v) => v < 6 || v > MAP.size - 6)) return null;
  const w = new World({ seed: 3, humanPlayer: true, mode: 'teams' });
  const post = c.set === 'post' ? at(0) : c.set === 'next' ? at(TILE) : null;
  const bunker = post && w.addStructure(0, ST.Bunker, ...post, true);
  w.recountPlayers();
  for (const s of w.structures) s.makesUnits = false;

  const squad = (owner: number, n: number, [x, y]: [number, number]) =>
    Array.from({ length: n }, (_, i) => w.spawnUnit(owner, UT.Trooper, x + (i % 6) * 2 - 5, y + Math.floor(i / 6) * 2 - n / 6)!);
  const attack = (player: number, units: Unit[], [x, y]: [number, number]) => w.issue({ t: 'move', player, units: units.map((u) => u.id), x, y, attack: true });
  const partner = squad(1, 30, c.set === 'post' ? at(-BEHIND) : at(0));
  const from = () => Math.hypot(mean(alive(partner).map((u) => u.x)) - px, mean(alive(partner).map((u) => u.y)) - py);
  const ai = new AIController(1, level);
  const step = () => {
    ai.update(w);
    w.step();
    w.events.length = 0;
  };
  for (let i = 0; i < 9 * SIM_HZ; i++) {
    if (i === SIM_HZ) w.issue({ t: 'signal', player: 0, kind: 'defend', x: px, y: py });
    step();
  }

  let own: Unit[] = [];
  let foes: Unit[];
  if (post && bunker) {
    foes = squad(2, c.foes, at((c.set === 'next' ? TILE : 0) + (c.still ? 17 : 37)));
    if (c.still) w.issue({ t: 'attack', player: 2, units: foes.map((u) => u.id), target: bunker.id, isStruct: true });
    else attack(2, foes, post);
  } else {
    own = squad(0, c.mine, at(c.d));
    foes = squad(2, c.foes, at(c.d + APART));
    attack(0, own, at(c.d + APART));
    if (c.still) w.issue({ t: 'stop', player: 2, units: foes.map((u) => u.id), hold: true });
    else attack(2, foes, at(c.d));
  }
  const others = squad(4, c.others, at(0, 24));
  if (others.length) attack(4, others, at(0));

  const targets = new Set(foes.map((u) => u.id));
  const start = w.tick;
  let after = Infinity;
  let over = Infinity;
  let back = Infinity;
  while (w.tick - start < SECONDS * SIM_HZ) {
    step();
    const t = (w.tick - start) / SIM_HZ;
    if (after === Infinity && partner.some((u) => u.alive && u.inRange && !u.targetIsStruct && targets.has(u.target))) after = t;
    if (over === Infinity && !alive(foes).length && !alive(others).length) over = t;
    if (over < Infinity && back === Infinity && from() < 15) back = t - over;
  }
  return { after, own: alive(own).length, partner: alive(partner).length, enemies: alive(foes).length + alive(others).length, health: bunker ? bunker.hp / bunker.maxHp : NaN, back };
}

function cases(set: Set): Case[] {
  const out: Case[] = [];
  const base = { set, d: 0, mine: 0, others: 0 };
  for (const place of PLACES) {
    if (set === 'near') {
      for (const d of [9, 13, 17, 21, 25, 29, 36]) for (const angle of [10, 45, 80]) for (const [mine, foes] of [[8, 14], [15, 25], [25, 32]]) for (const still of [false, true]) out.push({ ...base, place, angle, d, mine, foes, still });
    } else if (set === 'both') {
      for (const others of [6, 14, 28]) for (const d of [17, 21, 25, 29]) for (const angle of [10, 45, 80]) for (const mine of [15, 20]) out.push({ ...base, place, angle, d, mine, foes: 40 - mine, still: false, others });
    } else {
      for (const foes of [2, 5, 10, 15, 20, 28, 36]) for (const angle of [0, 90, 180, 270]) for (const still of [false, true]) out.push({ ...base, place, angle, foes, still });
    }
  }
  return out;
}

const ROWS: Record<Set, [title: string, by: (c: Case) => number]> = {
  near: ['units away', (c) => c.d],
  both: ['at the place', (c) => c.others],
  next: ['enemies', (c) => c.foes],
  post: ['enemies', (c) => c.foes],
};

for (const change of override(config)) console.log(change);
console.log(`The partner plays at ${level}. It fights there: in this share of the fights, and after so many seconds. The numbers of soldiers are what is left after ${SECONDS} seconds.`);
const only = arg('only', '');
for (const set of SETS) {
  if (only && only !== set) continue;
  const [title, by] = ROWS[set];
  const rows = new Map<number, Result[]>();
  for (const c of cases(set)) {
    const r = run(c);
    if (r) rows.set(by(c), [...(rows.get(by(c)) ?? []), r]);
  }
  console.log(`\n${set}\n${title.padStart(12)} fights | fights there  after | player partner enemies | bunker |  back  after`);
  for (const [key, list] of rows) {
    const share = (f: (r: Result) => boolean) => `${Math.round((list.filter(f).length / list.length) * 100)}%`.padStart(5);
    const num = (f: (r: Result) => number, width: number, digits = 1) => {
      const v = mean(list.map(f).filter((n) => Number.isFinite(n)));
      return (Number.isNaN(v) ? '-' : v.toFixed(digits)).padStart(width);
    };
    console.log(`${String(key).padStart(12)} ${String(list.length).padStart(6)} | ${share((r) => r.after < Infinity).padStart(12)} ${num((r) => r.after, 6)} | ${num((r) => r.own, 6)} ${num((r) => r.partner, 7)} ${num((r) => r.enemies, 7)} | ${num((r) => r.health * 100, 5, 0)}% | ${share((r) => r.back < Infinity)} ${num((r) => r.back, 6)}`);
  }
}
