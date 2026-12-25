/**
 * How does a match unfold? Plays all-computer matches and records them minute by minute: army size, minerals, purchases,
 * losses, what does the killing, and who goes out when. Then compares recordings with each other and with what we know of real matches.
 *
 *   npx tsx tools/pace.ts --seed 1 --games 2 --mode teams --difficulty normal > /tmp/now-1.jsonl
 *   npx tsx tools/pace.ts --report /tmp/before-*.jsonl -- /tmp/now-*.jsonl
 *
 * A match takes one to two minutes, so run several processes with different seeds. Use at least 8 matches a side: the
 * length of a single one swings between 20 and 60 minutes. `--set` changes config values, see tools/overrides.ts.
 */
import { readFileSync } from 'node:fs';
import * as CONFIG from '../src/config';
import { MODES, NUKE, SIM_HZ, ST, STRUCT_ORDERS, STRUCT_STATS, UNIT_STATS, UPGRADES, UT, upgradeCost, type Difficulty, type Mode } from '../src/config';
import { AIController } from '../src/sim/ai';
import { World } from '../src/sim/world';
import { override } from './overrides';

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};

/** What the recordings of real matches show (docs/design/research-notes.md, balance-testing.md). Game minutes. */
const REAL: Record<string, string> = {
  'length, minutes': '43 to 49',
  'first team out': '7 to 28',
  'second bunker': '7 to 8',
  'third bunker': '13 to 14',
  'first Howitzer': '14 to 17',
  'soldiers at 10:00': '37 to 42',
  'soldiers at 20:00': '60',
  'supply filled at 5:00': '88%',
  'supply filled at 10:00': '88%',
};

/** One player's state at the end of a minute. Money is counted since the start. */
interface Minute { alive: boolean; army: number; used: number; cap: number; bank: number; earned: number; spent: number; lost: number; levels: number }
interface Recording {
  seed: number;
  minutes: number;
  finished: boolean;
  /** Per player: its team, when it went out (-1: never), and when it started or finished things. */
  teams: number[];
  out: number[];
  bunkers: number[][];
  elites: number[][];
  howitzers: number[][];
  nukes: number[][];
  /** Share of the time alive with a full army, so that bunkers stood idle. */
  full: number[];
  /** Minerals by source: kills, buildings, crystals, and the steady income. */
  income: { kills: number; buildings: number; crystals: number; steady: number };
  /** Kills by what made them, for each ten minutes. Recordings from before 2026-12-25 have none. */
  killers?: Record<string, number>[];
  minute: Minute[][];
}

function record(seed: number, mode: Mode, difficulty: Difficulty, maxMinutes: number): Recording {
  const w = new World({ seed, humanPlayer: false, mode, randomCorners: true });
  const ais = w.players.map((p) => new AIController(p.id, difficulty));
  const zeros = () => w.players.map(() => 0);
  const lists = (): number[][] => w.players.map(() => []);
  const spent = zeros();
  const fullTicks = zeros();
  const income = { kills: 0, buildings: 0, crystals: 0, steady: 0 };
  const r: Recording = {
    seed, minutes: 0, finished: false, teams: w.players.map((p) => p.team), out: w.players.map(() => -1), bunkers: lists(), elites: lists(), howitzers: lists(), nukes: lists(),
    full: [], income, killers: [], minute: [],
  };
  // the events do not say what killed somebody, so listen in where the simulation counts it for the soldier or the building
  const killUnit = w.killUnit.bind(w);
  w.killUnit = (u, killer, by) => {
    if (u.alive && killer >= 0 && by) {
      const type = by.shooter >= 0 ? w.units[by.shooter].type : -1;
      const what = type === UT.Builder ? 'Nukes' : type >= 0 ? UNIT_STATS[type].plural : 'Turrets';
      const now = (r.killers![Math.floor(w.time / 600)] ??= {});
      now[what] = (now[what] ?? 0) + 1;
    }
    killUnit(u, killer, by);
  };
  let seen = w.structures.length;
  while (w.winner < 0 && w.time < maxMinutes * 60) {
    for (const ai of ais) ai.update(w);
    w.step();
    const now = +(w.time / 60).toFixed(2);
    for (const e of w.events) {
      if (e.t === 'death' && e.killer >= 0) income.kills += e.bounty;
      else if (e.t === 'structDeath' && e.killer >= 0) income.buildings += e.bounty;
      else if (e.t === 'crystal') income.crystals += e.value;
      else if (e.t === 'upgrade') spent[e.owner] += upgradeCost(UPGRADES.find((u) => u.id === e.id)!, e.level - 1);
      else if (e.t === 'structOrder' && !e.done) spent[e.owner] += e.order === 'elite' || e.order === 'depot' ? STRUCT_ORDERS[e.order].cost : 0;
      else if (e.t === 'structOrder' && e.order === 'elite') r.elites[e.owner].push(now);
      else if (e.t === 'nukeBought') spent[e.owner] += NUKE.cost;
      else if (e.t === 'nukeBlast') r.nukes[e.owner].push(now);
      else if (e.t === 'spawn' && e.type === UT.Howitzer) r.howitzers[e.owner].push(now);
      else if (e.t === 'eliminated') r.out[e.player] = now;
    }
    w.events.length = 0;
    for (; seen < w.structures.length; seen++) {
      const s = w.structures[seen];
      spent[s.owner] += STRUCT_STATS[s.type].cost;
      if (s.type === ST.Bunker) r.bunkers[s.owner].push(now);
    }
    for (const p of w.players) if (p.alive && p.supplyUsed >= p.supplyCap) fullTicks[p.id]++;
    if (w.tick % (60 * SIM_HZ)) continue;
    const army = zeros();
    for (let i = 0; i < w.unitHigh; i++) if (w.units[i].alive && w.units[i].type !== UT.Builder) army[w.units[i].owner]++;
    r.minute.push(w.players.map((p) => ({
      alive: p.alive, army: army[p.id], used: p.supplyUsed, cap: p.supplyCap, bank: p.minerals, earned: p.stats.mineralsEarned, spent: spent[p.id], lost: p.stats.losses,
      levels: UPGRADES.reduce((n, u) => n + (u.maxLevel > 1 ? p.level(u.id) : 0), 0),
    })));
  }
  r.minutes = +(w.time / 60).toFixed(1);
  r.finished = w.winner >= 0;
  r.full = w.players.map((p) => fullTicks[p.id] / ((r.out[p.id] < 0 ? r.minutes : r.out[p.id]) * 60 * SIM_HZ));
  income.steady = w.players.reduce((n, p) => n + p.stats.mineralsEarned, 0) - income.kills - income.buildings - income.crystals;
  return r;
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return !s.length ? NaN : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** When each team but the winner lost its last bunker, in order. */
function falls(r: Recording): number[] {
  const at = new Map<number, number>();
  r.teams.forEach((team, p) => at.set(team, Math.max(at.get(team) ?? 0, r.out[p] < 0 ? Infinity : r.out[p])));
  return [...at.values()].filter(Number.isFinite).sort((a, b) => a - b);
}

/** What part of everything earned in the five minutes before this one went to the best team. */
function lead(r: Recording, minute: number): number {
  const to = Math.max(1, Math.min(Math.floor(minute), r.minute.length)) - 1;
  const by = new Map<number, number>();
  r.minute[to].forEach((m, p) => by.set(r.teams[p], (by.get(r.teams[p]) ?? 0) + m.earned - (r.minute[to - 5]?.[p].earned ?? 0)));
  const all = [...by.values()];
  return Math.max(...all) / all.reduce((a, b) => a + b, 0);
}

function summary(rs: Recording[]): Map<string, string> {
  const out = new Map<string, string>();
  const put = (name: string, v: number, unit = '', digits = 0) => out.set(name, Number.isFinite(v) ? v.toFixed(digits) + unit : '-');
  const range = (v: number[]) => `${median(v).toFixed(0)} (${Math.min(...v).toFixed(0)} to ${Math.max(...v).toFixed(0)})`;
  /** The first of its kind in each match that had one. */
  const firsts = (key: 'elites' | 'howitzers' | 'nukes') => rs.map((r) => Math.min(...r[key].flat())).filter(Number.isFinite);
  out.set('matches', `${rs.length}${rs.some((r) => !r.finished) ? ` (${rs.filter((r) => !r.finished).length} unfinished)` : ''}`);
  out.set('length, minutes', range(rs.map((r) => r.minutes)));
  out.set('first player out', range(rs.map((r) => Math.min(...r.out.filter((o) => o >= 0), r.minutes))));
  const fell = rs.map(falls);
  const first = fell.map((f, i) => f[0] ?? rs[i].minutes);
  out.set('first team out', range(first));
  out.set('second team out', range(fell.map((f, i) => f[1] ?? rs[i].minutes)));
  out.set('matches with one out by 28', `${first.filter((t) => t <= 28).length} of ${rs.length}`);
  put('best team earned until then', 100 * median(rs.map((r, i) => lead(r, first[i]))), '%');
  put('second bunker', median(rs.flatMap((r) => r.bunkers.filter((b) => b.length > 0).map((b) => b[0]))), '', 1);
  put('third bunker', median(rs.flatMap((r) => r.bunkers.filter((b) => b.length > 1).map((b) => b[1]))), '', 1);
  put('first elite bunker', median(firsts('elites')), '', 1);
  put('first Howitzer', median(firsts('howitzers')), '', 1);
  put('first nuke', median(firsts('nukes')), '', 1);
  put('nukes a match', rs.reduce((n, r) => n + r.nukes.flat().length, 0) / rs.length, '', 1);
  for (const t of [5, 10, 20, 30]) {
    const at = rs.flatMap((r) => (r.minute[t - 1] ?? []).filter((m) => m.alive));
    if (at.length < rs.length * 2) continue;
    put(`soldiers at ${t}:00`, median(at.map((m) => m.army)));
    put(`supply filled at ${t}:00`, (100 * at.reduce((n, m) => n + m.used, 0)) / at.reduce((n, m) => n + m.cap, 0), '%');
    put(`earned by ${t}:00`, at.reduce((n, m) => n + m.earned, 0) / at.length);
    put(`upgrade levels at ${t}:00`, at.reduce((n, m) => n + m.levels, 0) / at.length);
  }
  const lives = rs.flatMap((r) => r.out.map((o, p) => ({ r, p, life: o < 0 ? r.minutes : o })));
  const total = lives.reduce((n, l) => n + l.life, 0);
  put('soldiers lost a minute', lives.reduce((n, { r, p }) => n + r.minute[r.minute.length - 1][p].lost, 0) / total);
  put('time with a full army', (100 * lives.reduce((n, { r, p, life }) => n + r.full[p] * life, 0)) / total, '%');
  // minutes in which a player bought nothing at all, and the longest stretch of them
  let dry = 0;
  let all = 0;
  const streaks: number[] = [];
  for (const { r, p } of lives) {
    let run = 0;
    let most = 0;
    r.minute.forEach((m, t) => {
      if (!m[p].alive) return;
      all++;
      if (m[p].spent > (t ? r.minute[t - 1][p].spent : 0)) run = 0;
      else {
        dry++;
        most = Math.max(most, ++run);
      }
    });
    streaks.push(most);
  }
  put('minutes without a purchase', (100 * dry) / all, '%');
  out.set('longest stretch of those', range(streaks));
  const kills = (what: string | null, from = 0) =>
    rs.reduce((n, r) => n + (r.killers ?? []).slice(from).reduce((m, k) => m + (what ? k?.[what] ?? 0 : Object.values(k ?? {}).reduce((a, b) => a + b, 0)), 0), 0);
  if (kills(null)) {
    for (const what of [...UNIT_STATS.slice(0, UT.Builder).map((u) => u.plural), 'Turrets', 'Nukes']) put(`kills by ${what}`, (100 * kills(what)) / kills(null), '%');
    if (kills(null, 3)) put('... by Howitzers from 30:00', (100 * kills('Howitzers', 3)) / kills(null, 3), '%');
  }
  const sum = (key: keyof Recording['income']) => rs.reduce((n, r) => n + r.income[key], 0);
  const earned = sum('kills') + sum('buildings') + sum('crystals') + sum('steady');
  for (const [key, name] of [['kills', 'kills'], ['buildings', 'buildings'], ['crystals', 'crystals'], ['steady', 'steady income']] as const) {
    put(`minerals from ${name}`, (100 * sum(key)) / earned, '%');
  }
  return out;
}

const reportAt = process.argv.indexOf('--report');
if (reportAt >= 0) {
  const sides: string[][] = [[]];
  for (const f of process.argv.slice(reportAt + 1)) {
    if (f === '--') sides.push([]);
    else sides[sides.length - 1].push(f);
  }
  const cols = sides.map((files) => summary(files.flatMap((f) => readFileSync(f, 'utf8').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as Recording))));
  const names = [...new Set(cols.flatMap((c) => [...c.keys()]))];
  console.log(['', ...sides.map((f) => f[0].replace(/^.*\//, '')), 'real matches'].map((s, i) => (i ? s.padStart(20) : s.padEnd(28))).join(''));
  for (const n of names) console.log(n.padEnd(28) + cols.map((c) => (c.get(n) ?? '-').padStart(20)).join('') + (REAL[n] ?? '').padStart(20));
} else {
  const mode = arg('mode', 'teams') as Mode;
  if (!MODES[mode]) throw new Error(`--mode: use ${Object.keys(MODES).join(' or ')}`);
  for (const change of override(CONFIG)) console.error(`override ${change}`);
  const seed = Number(arg('seed', '1'));
  for (let g = 0; g < Number(arg('games', '1')); g++) console.log(JSON.stringify(record(seed + g, mode, arg('difficulty', 'normal') as Difficulty, Number(arg('max', '75')))));
}
