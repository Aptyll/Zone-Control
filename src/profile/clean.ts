import { HISTORY, STRUCT_STATS, UNIT_STATS } from '../config';
import { cleanName, isDifficulty, isMode } from '../net/protocol';
import type { Kind, MatchDetails, MatchMoment, MatchPlayer, MatchRecord, MatchStats, Result } from './record';

/**
 * Makes valid matches out of whatever was stored. It may be from an older version of the game, damaged, or from a file
 * that somebody made to do harm, so every field that is shown is checked here. Fields this version does not know stay:
 * they come from a newer one, open in another tab.
 */

const NO_STATS: MatchStats = { kills: 0, losses: 0, minerals: 0, crystals: 0, bunkersBuilt: 0, bunkersLost: 0, destroyed: 0, nukes: 0, score: 0, army: 0 };
const KINDS: readonly Kind[] = ['solo', 'friends', 'quick'];
const RESULTS: readonly Result[] = ['won', 'lost', 'left'];

export const object = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const array = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown, or = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : or);
const oneOf = <T extends string>(all: readonly T[], v: unknown, or: T): T => (all.includes(v as T) ? (v as T) : or);
/** It is part of a storage key and of the page. */
const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);

const perType = (v: unknown): number[] => UNIT_STATS.map((_, i) => num(array(v)[i]));
const cleanStats = (v: unknown): MatchStats => ({ ...object(v), ...(Object.fromEntries(Object.keys(NO_STATS).map((k) => [k, num(object(v)[k])])) as unknown as MatchStats) });

/** Null when it is no match. */
export function cleanRecord(data: unknown): MatchRecord | null {
  const m = object(data);
  if (!isId(m.id) || typeof m.at !== 'number' || !Number.isFinite(m.at) || !isMode(m.mode) || !RESULTS.includes(m.result as Result)) return null;
  return {
    ...m,
    id: m.id, at: m.at, mode: m.mode, result: m.result as Result, kind: oneOf(KINDS, m.kind, 'solo'), difficulty: isDifficulty(m.difficulty) ? m.difficulty : 'normal',
    place: num(m.place), teams: num(m.teams, 4), clock: num(m.clock), seconds: num(m.seconds),
    stats: cleanStats(m.stats), made: perType(m.made), killed: perType(m.killed), shape: array(m.shape).slice(0, HISTORY.shapePoints).map((v) => num(v)),
  };
}

const time = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function cleanPlayer(data: unknown): MatchPlayer {
  const p = object(data);
  return {
    ...p,
    name: typeof p.name === 'string' ? cleanName(p.name) : null, ai: p.ai === true, team: num(p.team), outAt: time(p.outAt),
    stats: cleanStats(p.stats), made: perType(p.made), killed: perType(p.killed),
    upgrades: Object.fromEntries(Object.entries(object(p.upgrades)).map(([id, level]) => [id, num(level)])),
    buildings: STRUCT_STATS.map((_, i) => num(array(p.buildings)[i])),
  };
}

function cleanMoment(data: unknown, players: number): MatchMoment | null {
  const m = object(data);
  const seat = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < players;
  if (!seat(m.player)) return null;
  const at = num(m.at);
  const player = m.player as number;
  if (m.t === 'nuke') return { t: 'nuke', at, player, kills: num(m.kills) };
  return m.t === 'bunker' || m.t === 'out' ? { t: m.t, at, player, by: seat(m.by) ? (m.by as number) : -1 } : null;
}

/** Null when there is nobody in it. */
export function cleanDetails(data: unknown): MatchDetails | null {
  const d = object(data);
  const players = array(d.players).slice(0, 8).map(cleanPlayer);
  if (!isId(d.id) || !players[num(d.me, -1)]) return null;
  const log = object(d.log);
  const at = array(log.at).slice(0, 2 * HISTORY.maxSamples).map((v) => num(v));
  const lists = (v: unknown): number[][] => players.map((_, i) => at.map((_t, k) => num(array(array(v)[i])[k])));
  return {
    ...d,
    id: d.id, me: d.me as number, clock: num(d.clock), winner: time(d.winner), players,
    log: { at, soldiers: lists(log.soldiers), bunkers: lists(log.bunkers), kills: lists(log.kills) },
    moments: array(d.moments).map((m) => cleanMoment(m, players.length)).filter((m) => m !== null),
  };
}
