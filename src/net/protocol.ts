import { AI, LIMITS, MODES, STRUCT_STATS, UPGRADES, type Difficulty, type Mode } from '../config';
import { SIGNALS } from '../sim/entities';
import type { Command } from '../sim/world';

/**
 * Messages between the game and the match server (server/room.ts), shared by both sides.
 *
 * How an online match works: every browser runs the whole simulation. The server never simulates anything.
 * It collects orders and sends them to everybody with the tick they take effect on, so all browsers compute
 * the same match. The server also keeps the clock, which means a slow player only slows down their own screen.
 * See docs/design/online.md.
 */

/**
 * Raise this with every change that makes the same orders play out differently: rules, numbers, computer players or
 * these messages.
 */
export const PROTOCOL = 13;

/** Simulation ticks per message from the server's clock. */
export const TURN_TICKS = 2;
/** How often a browser reports how far it is, in real milliseconds. */
export const ACK_MS = 2000;
/** Ticks between two fingerprints of the match, which catch browsers that drifted apart. */
export const CHECK_TICKS = 100;
export const MAX_NAME = 16;
/** Ids in a look: a picture and a skin for every type of unit, with room for one more. */
const MAX_LOOK = 8;
export const MAX_MESSAGE = 16_384;

export interface MatchSetup {
  mode: Mode;
  /** For computer players, also the ones covering for somebody who dropped out. */
  difficulty: Difficulty;
  seed: number;
  /** Who sits where when the match begins. `MatchSim.names` knows who sits there now. */
  seats: Array<{ name: string } | { ai: Difficulty }>;
}

/**
 * A seat changes hands. With `ai`, somebody covers for its person: the partner in seat `by` (World.handOver), or a
 * computer player when there is no `by`. Without `ai`, the person gets it back. `name` comes with a new person who takes over a computer's seat.
 */
export interface ControlOrder {
  t: 'control';
  player: number;
  ai: boolean;
  by?: number;
  name?: string;
}

/** Something that happens on an exact tick: a player's order, or a seat changing hands. */
export type Order = Command | ControlOrder;

/** Orders that take effect right after tick `at`. */
export interface LogEntry {
  at: number;
  o: Order[];
}

export interface LobbyPlayer {
  id: number;
  name: string;
  /** What this person shows to others: ids of their picture and skins (src/collection). It is only here, never in the match itself. */
  look: string[];
  seat: number;
  online: boolean;
}

export interface LobbyState {
  code: string;
  phase: 'lobby' | 'match' | 'over';
  mode: Mode;
  difficulty: Difficulty;
  /** Player id of whoever may change settings and start. */
  host: number;
  players: LobbyPlayer[];
}

/** How a match ended. Every browser works this out for itself; the server believes the majority. */
export interface MatchResult {
  /** Finishing place of each team, 1 for the winner. */
  places: number[];
  /** For every seat, real seconds into the match when it lost its last bunker, or null. */
  outAt: Array<number | null>;
}

export type ChatTo = 'team' | 'all';

export type ServerMessage =
  | { t: 'lobby'; you: number; lobby: LobbyState }
  /** A match starts, or somebody comes back to one: play `log` up to tick `to`, then follow the turns. */
  | { t: 'begin'; seat: number; setup: MatchSetup; log: LogEntry[]; to: number }
  /** After a short drop: only what was missed. */
  | { t: 'resume'; log: LogEntry[]; to: number }
  /** The clock: everybody may simulate up to tick `to`. `o` takes effect right after tick `at`. */
  | { t: 'turn'; at: number; to: number; o?: Order[] }
  /** `from` is a seat. Never stored anywhere. */
  | { t: 'chat'; from: number; to: ChatTo; text: string }
  /** Other people asked not to hear from this person: their chat goes nowhere. Sent once per connection. */
  | { t: 'quiet' }
  | { t: 'error'; why: 'missing' | 'started' | 'full' | 'taken'
    /** This page is older than the one the lobby waits for, so it has to be loaded again. */
    | 'version'
    /** The match runs on another version of the game, which this page cannot join. */
    | 'updated' };

export type ClientMessage =
  /**
   * `token` is this tab's secret for its seat. `before` is the one an earlier tab of this browser used, so somebody
   * who closed the tab gets their seat back, while two tabs open at once stay two players.
   * `v` must be the same for everybody in a match. `made` says which of two versions is the newer one.
   * `have`: the last tick this browser received, when it reconnects to a match it is still showing. */
  | { t: 'join'; v: string; made: number; token: string; before?: string; name: string; look: string[]; create?: { mode: Mode; difficulty: Difficulty }; have?: number }
  | { t: 'name'; name: string }
  /** Also in the middle of a match. */
  | { t: 'look'; look: string[] }
  | { t: 'seat'; seat: number }
  | { t: 'set'; mode?: Mode; difficulty?: Difficulty }
  | { t: 'start' }
  /** Models are loaded and the match is caught up. */
  | { t: 'ready' }
  | { t: 'cmd'; c: Command }
  /** `idle`: seconds since the last touch of mouse or keyboard. */
  | { t: 'ack'; tick: number; idle?: number; sum?: [tick: number, checksum: number] }
  | { t: 'over'; result: MatchResult }
  | { t: 'chat'; to: ChatTo; text: string }
  /** Back to the lobby after a match. */
  | { t: 'again' }
  | { t: 'leave' };

// ------------------------------------------------------------------ codes and names

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O, which look like digits
export const CODE_LENGTH = 6;

export function randomCode(): string {
  return Array.from(crypto.getRandomValues(new Uint32Array(CODE_LENGTH)), (n) => LETTERS[n % LETTERS.length]).join('');
}

/** A match code typed or pasted by a person, or '' if it cannot be one. */
export function cleanCode(text: string): string {
  const code = text.trim().toUpperCase();
  return code.length === CODE_LENGTH && [...code].every((c) => LETTERS.includes(c)) ? code : '';
}

/** Names reach other people's screens, so only letters, digits and a little punctuation get through. */
export function cleanName(text: unknown): string {
  return typeof text === 'string' ? text.normalize('NFKC').replace(/[^\p{L}\p{N} _.-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim() : '';
}

/**
 * A look from another browser. Which of its items exist is not decided here but where it is shown: pages of different
 * ages can meet in one match, and the server is older than both.
 */
export function cleanLook(look: unknown): string[] {
  return Array.isArray(look) ? look.filter((id) => typeof id === 'string' && /^[a-z0-9.-]{1,40}$/.test(id)).slice(0, MAX_LOOK) : [];
}

export const isMode = (v: unknown): v is Mode => typeof v === 'string' && Object.hasOwn(MODES, v);
export const isDifficulty = (v: unknown): v is Difficulty => typeof v === 'string' && Object.hasOwn(AI, v);

// ------------------------------------------------------------------ checking orders

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e6;
const id = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1e6;
const ids = (v: unknown): v is number[] => Array.isArray(v) && v.length <= LIMITS.maxUnits && v.every(id);
const flag = (v: unknown): v is boolean => typeof v === 'boolean';
const maybe = (check: (v: unknown) => boolean) => (v: unknown) => v === undefined || check(v);
const upgrade = (v: unknown) => UPGRADES.some((u) => u.id === v);

type Fields<C> = { [K in Exclude<keyof C, 't' | 'player'>]-?: (v: unknown) => boolean };

/** The fields of every order. TypeScript complains here when an order is added to the game but not to this list. */
const ORDERS: { [T in Command['t']]: Fields<Extract<Command, { t: T }>> } = {
  give: { to: id, amount: (v) => id(v) && (v as number) > 0 },
  share: { on: flag },
  takeOver: {},
  signal: { kind: (v) => (SIGNALS as readonly unknown[]).includes(v), x: num, y: num },
  move: { units: ids, x: num, y: num, attack: flag, queue: maybe(flag) },
  patrol: { units: ids, x: num, y: num, queue: maybe(flag) },
  attack: { units: ids, target: id, isStruct: flag, queue: maybe(flag) },
  stop: { units: ids, hold: maybe(flag), queue: maybe(flag) },
  deploy: { units: ids, on: flag, queue: maybe(flag) },
  stim: { units: ids },
  garrison: { units: ids, bunker: id, queue: maybe(flag) },
  unload: { bunkers: ids },
  rally: { x: num, y: num, unit: maybe(id), bunkers: maybe(ids), queue: maybe(flag) },
  build: { builder: id, struct: (v) => id(v) && (v as number) < STRUCT_STATS.length, x: num, y: num, queue: maybe(flag) },
  repair: { builder: id, struct: id, queue: maybe(flag) },
  repairUnit: { builder: id, unit: id, queue: maybe(flag) },
  expert: {},
  autoRepair: { on: flag },
  extraBuilder: { builder: id },
  nuke: { x: num, y: num },
  buyNuke: {},
  upgrade: { id: upgrade },
  autoBuy: { id: upgrade, on: flag },
  structOrder: { struct: id, order: (v) => ['elite', 'retire', 'unretire', 'depot'].includes(v as string) },
  cancelStruct: { struct: id },
  selfDestruct: { struct: id },
};

/**
 * Turns an order from the network into one that is safe to simulate, given by `player` whatever it claimed.
 * Null when it makes no sense. A bad order must never get through: it would break the match for everyone.
 */
export function checkOrder(raw: unknown, player: number): Command | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const c = raw as Record<string, unknown>;
  if (typeof c.t !== 'string' || !Object.hasOwn(ORDERS, c.t)) return null;
  const out: Record<string, unknown> = { t: c.t, player };
  for (const [key, ok] of Object.entries(ORDERS[c.t as Command['t']]) as Array<[string, (v: unknown) => boolean]>) {
    if (!ok(c[key])) return null;
    if (c[key] !== undefined) out[key] = c[key];
  }
  return out as unknown as Command;
}
