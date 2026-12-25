import { GAME_SPEED, HISTORY, SIM_HZ, ST, STRUCT_STATS, UT, type Difficulty, type Mode } from '../config';
import type { PlayerStats } from '../sim/entities';
import type { World } from '../sim/world';

/*
 * What is remembered about a match. These shapes are stored in players' browsers, so add to them, but never rename or
 * reuse a field, and let clean.ts fill in what older ones do not have and check what is new.
 */

/** `left`: the player went away before the match was decided for their team. */
export type Result = 'won' | 'lost' | 'left';
/** Alone with computer players, with friends by link, or with strangers from quick match. */
export type Kind = 'solo' | 'friends' | 'quick';

export interface MatchStats {
  kills: number;
  losses: number;
  minerals: number;
  crystals: number;
  bunkersBuilt: number;
  bunkersLost: number;
  /** Enemy buildings destroyed. */
  destroyed: number;
  nukes: number;
  score: number;
  /** Most soldiers at one time. */
  army: number;
}

/** One line of the match history. */
export interface MatchRecord {
  id: string;
  /** When it was decided for the player, in milliseconds since 1970. */
  at: number;
  kind: Kind;
  mode: Mode;
  /** Of the computer players. */
  difficulty: Difficulty;
  result: Result;
  /** Of the player's team, 1 is the winner. 0 for a match the player left. */
  place: number;
  teams: number;
  /** Seconds on the match clock when it was decided. */
  clock: number;
  /** The same in real seconds. Pauses do not count. */
  seconds: number;
  stats: MatchStats;
  /** Units the player made and enemy units they killed, by unit type. */
  made: number[];
  killed: number[];
  /** The player's army over the match, evenly spaced, to draw it small. */
  shape: number[];
}

export interface MatchPlayer {
  /** What a person called themselves, or null: the player alone at this computer, or a computer player. */
  name: string | null;
  ai: boolean;
  team: number;
  /** Match clock when the last bunker fell, or null. */
  outAt: number | null;
  stats: MatchStats;
  made: number[];
  killed: number[];
  /** Levels by upgrade id. */
  upgrades: Record<string, number>;
  /** Buildings finished during the match, by building type. */
  buildings: number[];
}

/** Moments of the match with the time on the match clock. See MatchLog. */
export type MatchMoment =
  | { t: 'bunker'; at: number; player: number; by: number }
  | { t: 'nuke'; at: number; player: number; kills: number }
  | { t: 'out'; at: number; player: number; by: number };

/** Everything behind one line of the match history. Kept for the newest matches only. */
export interface MatchDetails {
  id: string;
  /** The player's number in `players`. */
  me: number;
  /** Match clock when the player last saw the match, which goes on after their team is out. */
  clock: number;
  /** The team that won, or null when the match was still on. */
  winner: number | null;
  players: MatchPlayer[];
  /** Counts for the graph: the times, then a list per player for each thing. */
  log: { at: number[]; soldiers: number[][]; bunkers: number[][]; kills: number[][] };
  moments: MatchMoment[];
}

export interface MatchInfo {
  id: string;
  at: number;
  kind: Kind;
  difficulty: Difficulty;
  result: Result;
  /** Names of the people in the match by player number; null for computer players. */
  names: Array<string | null>;
}

const statsOf = (s: PlayerStats): MatchStats => ({
  kills: s.kills, losses: s.losses, minerals: s.mineralsEarned, crystals: s.crystalsCollected, bunkersBuilt: s.bunkersBuilt,
  bunkersLost: s.bunkersLost, destroyed: s.structuresDestroyed, nukes: s.nukes, score: s.score, army: s.peakArmy,
});

const seconds = (tick: number) => Math.round((10 * tick) / SIM_HZ) / 10;

/** Whether the match is decided for this player: their team won, or it has no bunker left. */
export function outcome(w: World, me: number): 'won' | 'lost' | null {
  if (w.winner >= 0) return w.allied(w.winner, me) ? 'won' : 'lost';
  return w.players.some((p) => p.alive && w.allied(p.id, me)) ? null : 'lost';
}

/** The place of this player's team: one behind every team that lasted longer. */
export function placeOf(w: World, me: number): number {
  const lasted = (team: number) => Math.max(...w.players.filter((p) => p.team === team).map((p) => (p.alive ? Infinity : p.eliminatedTick)));
  const mine = w.players[me].team;
  return 1 + [...new Set(w.players.map((p) => p.team))].filter((t) => lasted(t) > lasted(mine)).length;
}

/** `list` was counted at the times `at`. Returns `points` values at even steps from 0 to `end`. */
export function evenly(at: number[], list: number[], end: number, points: number): number[] {
  let i = 0;
  return Array.from({ length: points }, (_, k) => {
    const t = (end * k) / (points - 1);
    while (i < at.length && at[i] < t) i++;
    if (i === at.length) return list[i - 1] ?? 0;
    const [t0, v0] = i ? [at[i - 1], list[i - 1]] : [0, 0];
    return Math.round(at[i] === t0 ? list[i] : v0 + ((list[i] - v0) * (t - t0)) / (at[i] - t0));
  });
}

export function recordOf(w: World, me: number, info: MatchInfo): MatchRecord {
  const p = w.players[me];
  const clock = seconds(w.tick);
  return {
    id: info.id, at: info.at, kind: info.kind, mode: w.mode, difficulty: info.difficulty, result: info.result,
    place: info.result === 'left' ? 0 : info.result === 'won' ? 1 : Math.max(2, placeOf(w, me)), // two last teams can fall together: nobody wins then
    teams: new Set(w.players.map((q) => q.team)).size,
    clock, seconds: Math.round(clock / GAME_SPEED),
    stats: statsOf(p.stats), made: [...p.stats.made], killed: [...p.stats.killed],
    shape: evenly([...w.log.at, w.tick], [...w.log.soldiers[me], p.supplyUsed], w.tick, HISTORY.shapePoints),
  };
}

export function detailsOf(w: World, me: number, info: MatchInfo): MatchDetails {
  const { log } = w;
  const fresh = log.at[log.at.length - 1] !== w.tick; // the last moment is not in the log yet
  const lists = (of: number[][], now: (i: number) => number) => of.map((l, i) => (fresh ? [...l, now(i)] : [...l]));
  return {
    id: info.id, me, clock: seconds(w.tick), winner: w.winner >= 0 ? w.players[w.winner].team : null,
    players: w.players.map((p, i) => ({
      name: info.names[i] ?? null, ai: i !== me && info.names[i] === null, team: p.team, outAt: p.alive ? null : seconds(p.eliminatedTick),
      stats: statsOf(p.stats), made: [...p.stats.made], killed: [...p.stats.killed], upgrades: { ...p.upgrades },
      buildings: STRUCT_STATS.map((_, type) => (type === ST.GunSite ? p.stats.made[UT.Howitzer] : w.structures.filter((s) => s.owner === i && s.type === type && s.built).length)),
    })),
    log: {
      at: (fresh ? [...log.at, w.tick] : log.at).map(seconds),
      soldiers: lists(log.soldiers, (i) => w.players[i].supplyUsed),
      bunkers: lists(log.bunkers, (i) => w.players[i].bunkerCount),
      kills: lists(log.kills, (i) => w.players[i].stats.kills),
    },
    moments: log.moments.map(({ tick, ...m }) => ({ ...m, at: seconds(tick) })),
  };
}
