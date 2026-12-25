/// <reference types="vite/client" />
import { GAME_SPEED, SIM_HZ, type Difficulty, type Mode } from '../config';
import type { SimEvent } from '../sim/entities';
import type { Command } from '../sim/world';
import { MatchSim } from './sim';
import {
  ACK_MS, CHECK_TICKS, PROTOCOL, cleanCode, cleanLook, randomCode,
  type ChatTo, type ClientMessage, type LobbyPlayer, type LobbyState, type LogEntry, type MatchSetup, type Order, type ServerMessage,
} from './protocol';

declare const __MATCH_VERSION__: string;
declare const __MADE_AT__: number;
/** Address of the match server, set when the game is built. Empty: online play is not offered. */
export const MATCH_SERVER: string = import.meta.env.VITE_MATCH_SERVER ?? '';
export const version = `${PROTOCOL}.${typeof __MATCH_VERSION__ === 'string' ? __MATCH_VERSION__ : 'dev'}`;
const made = typeof __MADE_AT__ === 'number' ? __MADE_AT__ : 0;

const TICKS_PER_SECOND = SIM_HZ * GAME_SPEED;
/** Further behind than this, the match is played quickly and silently instead of a little faster. */
const FAR_BEHIND = 3 * TICKS_PER_SECOND;
/** Milliseconds of each frame to spend on catching up. Long frames get there sooner, and nobody plays meanwhile. */
const CATCH_UP_MS = 100;
/** Give up on a lost connection after this long. */
const RETRY_FOR = 90_000;
/** During a match a message arrives many times a second, so this much silence means the connection is dead. */
const DEAD_AFTER = 5000;

const TOUCHES = ['pointermove', 'pointerdown', 'wheel', 'keydown'] as const;
const BACK_AT_ONCE = 60_000;

/** The link to share: opens the game and joins this match. */
export function inviteLink(code: string): string {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('match', code);
  return url.href;
}

/** The match code in this page's address, or ''. */
export const invitedTo = (): string => cleanCode(new URLSearchParams(location.search).get('match') ?? '');

/** An online match while it is played: the simulation, plus the pace the server sets. */
export class OnlineMatch {
  readonly sim: MatchSim;
  /** The last tick we may simulate. */
  horizon = 0;
  private orders = new Map<number, Order[]>();
  /** Every order that has taken effect, to watch the match again later. */
  readonly played: Array<readonly [tick: number, order: Order]> = [];
  /** Part of the next tick that has already passed. */
  private part = 0;
  /** How many ticks we like to stay behind the server, so a late message does not freeze the picture. */
  private cushion = 3;
  private catchUpFrom = -1;
  sum: [number, number] | undefined;
  /** With strangers from quick match, not with friends by link. */
  quick = false;
  /** What the person in each seat shows to others. It stays when they leave, because their army stays too. */
  readonly looks: string[][] = [];

  constructor(readonly setup: MatchSetup, readonly seat: number, private readonly session: OnlineSession) {
    this.sim = new MatchSim(setup);
  }

  /** Notes what the people in the room show. */
  see(people: readonly LobbyPlayer[]): void {
    for (const p of people) this.looks[p.seat] = cleanLook(p.look);
  }

  get tick(): number {
    return this.sim.world.tick;
  }

  /** 0 to 1 while the match is replayed after joining late or coming back, or null when up to date. */
  get catchingUp(): number | null {
    return this.catchUpFrom < 0 ? null : (this.tick - this.catchUpFrom) / Math.max(1, this.horizon - this.catchUpFrom);
  }

  /** Somebody else still gives the orders for this seat, until the server hands it back. */
  get covered(): boolean {
    return this.sim.isAI(this.seat) || this.sim.world.players[this.seat].commander !== this.seat;
  }

  order(cmd: Command): void {
    this.session.send({ t: 'cmd', c: cmd });
  }

  leave(): void {
    this.session.leave();
  }

  extend(to: number, log: readonly LogEntry[]): void {
    for (const e of log) this.orders.set(e.at, e.o);
    this.horizon = Math.max(this.horizon, to);
  }

  /** Follows the server's clock for `dt` seconds. Returns how far we are into the next tick, 0 to 1. */
  advance(dt: number, afterStep: () => void): number {
    if (this.sim.world.events.length) afterStep(); // left over from a quiet stretch
    if (this.horizon - this.tick > FAR_BEHIND || this.catchUpFrom >= 0) {
      this.quietly(CATCH_UP_MS);
      this.part = 0;
      return 1;
    }
    this.cushion = Math.max(3, this.cushion - dt * 0.05);
    const early = this.horizon - this.tick - this.part - this.cushion;
    this.part += dt * TICKS_PER_SECOND * (1 + Math.max(-0.08, Math.min(0.6, early * 0.05)));
    while (this.part >= 1 && this.tick < this.horizon) {
      this.step();
      afterStep();
      this.part--;
    }
    if (this.part >= 1) {
      // nothing left to play: hold the picture and keep a bigger cushion from now on
      this.part = 1;
      if (this.horizon > 0) this.cushion = Math.min(14, this.cushion + dt * 10);
    }
    return this.part;
  }

  /** Plays towards the present without sounds or effects, for at most `ms` milliseconds. */
  quietly(ms: number): void {
    if (this.catchUpFrom < 0) this.catchUpFrom = this.tick;
    const until = performance.now() + ms;
    const { events } = this.sim.world;
    while (this.tick < this.horizon - this.cushion && performance.now() < until) {
      const kept: SimEvent[] = events.filter((e) => e.t === 'gameOver');
      events.length = 0;
      events.push(...kept);
      this.step();
    }
    if (this.horizon - this.tick <= this.cushion + TICKS_PER_SECOND) {
      const over = events.filter((e) => e.t === 'gameOver');
      events.length = 0;
      events.push(...over);
      this.catchUpFrom = -1;
    }
  }

  private step(): void {
    const orders = this.orders.get(this.tick);
    this.orders.delete(this.tick);
    for (const o of orders ?? []) this.played.push([this.tick, o]);
    this.sim.step(orders);
    if (this.tick % CHECK_TICKS === 0) this.sum = [this.tick, this.sim.world.checksum()];
  }
}

export type LinkState = 'connecting' | 'open' | 'lost' | 'closed';
export type Problem = (ServerMessage & { t: 'error' })['why'] | 'unreachable';

/** This browser's place in one match room: the lobby, the match, and the connection behind both. */
export class OnlineSession {
  readonly code: string;
  link: LinkState = 'connecting';
  /** Why the session ended, when `link` is 'closed' and nobody pressed Leave. */
  problem: Problem | null = null;
  lobby: LobbyState | null = null;
  /** This person's id in `lobby.players`. */
  you = -1;
  match: OnlineMatch | null = null;
  /** The lobby, the link or the problem changed. */
  onChange: () => void = () => {};
  /** A match begins, or is played again from the start to get back into it. Show `match` from now on. */
  onMatch: (match: OnlineMatch) => void = () => {};
  /** Somebody in seat `from` said something. */
  onChat: (from: number, to: ChatTo, text: string) => void = () => {};
  /** This person's chat is not passed on. */
  onQuiet: () => void = () => {};
  /** Whether the game has loaded everything it needs to draw a match. */
  loaded: () => boolean = () => true;

  private socket: WebSocket | null = null;
  private readonly token: string;
  private readonly before: string | undefined;
  private lostAt = 0;
  private tries = 0;
  private heardAt = 0;
  private ackAt = 0;
  private touchedAt = performance.now();
  private saidReady = false;
  private saidOver = false;
  private sentSum = -1;
  /** Connected again to a match that is still on screen, and waiting to hear what became of it. */
  private returning = false;
  private readonly timer: ReturnType<typeof setInterval>;

  /**
   * `look`: what others see of this person, as in `LobbyPlayer`. Without a code, opens a new room with these settings.
   * `ticket` is the token quick match reserved a seat with.
   */
  constructor(private name: string, private look: string[], code: string | null, private readonly create: { mode: Mode; difficulty: Difficulty } | undefined, ticket?: string, private readonly server = MATCH_SERVER) {
    this.code = code ?? randomCode();
    const key = `zc-match-${this.code}`;
    const mine = ticket ?? read(sessionStorage, key);
    this.token = mine ?? crypto.randomUUID();
    this.before = mine ? undefined : read(localStorage, key) ?? undefined;
    write(sessionStorage, key, this.token);
    write(localStorage, key, this.token);
    this.connect();
    this.timer = setInterval(() => this.check(), 500);
    for (const e of TOUCHES) window.addEventListener(e, this.touched, { passive: true });
  }

  private touched = (): void => {
    const now = performance.now();
    if (now - this.touchedAt > BACK_AT_ONCE) this.ackAt = 0; // tell the server right away that we are back
    this.touchedAt = now;
  };

  /** Seconds since this person last touched mouse or keyboard. */
  get idle(): number {
    return (performance.now() - this.touchedAt) / 1000;
  }

  // ------------------------------------------------------------------ what the lobby can do

  get hosting(): boolean {
    return this.lobby !== null && this.lobby.host === this.you;
  }

  rename(name: string): void {
    this.name = name;
    this.send({ t: 'name', name });
  }
  /** Shows something else to the others from now on. */
  wear(look: string[]): void {
    if (look.join() === this.look.join()) return;
    this.look = look;
    this.send({ t: 'look', look });
  }
  sit(seat: number): void {
    this.send({ t: 'seat', seat });
  }
  /** Host only. */
  set(change: { mode?: Mode; difficulty?: Difficulty }): void {
    this.send({ t: 'set', ...change });
  }
  /** Host only. */
  start(): void {
    this.send({ t: 'start' });
  }
  /** After a match: back to the lobby for another one. */
  again(): void {
    this.match = null;
    this.send({ t: 'again' });
  }
  say(to: ChatTo, text: string): void {
    this.send({ t: 'chat', to, text });
  }
  leave(): void {
    if (this.link === 'closed') return;
    this.send({ t: 'leave' });
    this.close(null);
  }

  send(m: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(m));
  }

  // ------------------------------------------------------------------ connection

  private connect(): void {
    const url = new URL('api/match', this.server.replace(/^http/, 'ws').replace(/\/?$/, '/'));
    url.searchParams.set('code', this.code);
    const s = new WebSocket(url);
    this.socket = s;
    this.heardAt = performance.now();
    s.onopen = () => {
      const have = this.match && !this.saidOver ? this.match.horizon : undefined;
      this.returning = have !== undefined;
      // only the very first connection may create the room, or a finished one would come back empty
      this.send({ t: 'join', v: version, made, token: this.token, before: this.before, name: this.name, look: this.look, create: this.lobby ? undefined : this.create, have });
    };
    s.onmessage = (e) => {
      if (this.socket !== s) return;
      this.heardAt = performance.now();
      this.hear(JSON.parse(e.data as string) as ServerMessage);
    };
    s.onclose = () => {
      if (this.socket === s) this.lose();
    };
  }

  private lose(): void {
    this.socket = null;
    if (this.link === 'closed') return;
    const now = performance.now();
    if (this.link !== 'lost') {
      this.lostAt = now;
      this.tries = 0;
      this.link = 'lost';
      this.onChange();
    }
    // a first connection that fails is reported sooner than a match somebody wants to get back to
    if (now - this.lostAt > (this.lobby ? RETRY_FOR : 8000)) return this.close('unreachable');
    setTimeout(() => {
      if (this.link === 'lost' && !this.socket) this.connect();
    }, Math.min(5000, 400 * 2 ** this.tries++));
  }

  private close(problem: Problem | null): void {
    clearInterval(this.timer);
    for (const e of TOUCHES) window.removeEventListener(e, this.touched);
    this.link = 'closed';
    this.problem = problem;
    const s = this.socket;
    this.socket = null;
    s?.close();
    this.onChange();
  }

  private hear(m: ServerMessage): void {
    switch (m.t) {
      case 'lobby':
        // the match ended while we were away, and the others are already back in the lobby
        if (this.returning && m.lobby.phase === 'lobby') this.match = null;
        this.returning = false;
        this.lobby = m.lobby;
        this.match?.see(m.lobby.players);
        this.you = m.you;
        this.link = 'open';
        this.onChange();
        break;
      case 'begin':
        this.match = new OnlineMatch(m.setup, m.seat, this);
        if (this.lobby) this.match.see(this.lobby.players);
        this.match.extend(m.to, m.log);
        this.saidReady = this.saidOver = false;
        this.sentSum = -1;
        this.onMatch(this.match);
        break;
      case 'resume':
        this.saidReady = false;
        this.match?.extend(m.to, m.log);
        break;
      case 'turn':
        this.match?.extend(m.to, m.o ? [{ at: m.at, o: m.o }] : []);
        break;
      case 'chat':
        this.onChat(m.from, m.to, m.text);
        return;
      case 'quiet':
        this.onQuiet();
        return;
      case 'error':
        this.close(m.why);
        return;
    }
    if (document.hidden) this.match?.quietly(200); // browsers stop drawing hidden tabs, but the match goes on
    this.report();
  }

  /** Runs twice a second, also when no messages come in. */
  private check(): void {
    const playing = this.match && this.lobby?.phase === 'match';
    if (playing && this.socket?.readyState === WebSocket.OPEN && this.saidReady && this.match!.horizon > 0 && performance.now() - this.heardAt > DEAD_AFTER) {
      const s = this.socket;
      this.lose();
      s.close();
    }
    this.report();
  }

  private report(): void {
    const m = this.match;
    const now = performance.now();
    if (m && !this.saidReady && m.catchingUp === null && m.horizon - m.tick < FAR_BEHIND && this.loaded()) {
      this.saidReady = true;
      this.send({ t: 'ready' });
    }
    if (m && !this.saidOver && m.sim.over) {
      this.saidOver = true;
      this.send({ t: 'over', result: m.sim.result() });
    }
    if (now - this.ackAt < (m ? ACK_MS : 20_000)) return;
    this.ackAt = now;
    const sum = m?.sum && m.sum[0] !== this.sentSum ? m.sum : undefined;
    if (sum) this.sentSum = sum[0];
    this.send({ t: 'ack', tick: m?.tick ?? 0, idle: Math.round((now - this.touchedAt) / 1000), sum });
  }
}

function read(store: Storage, key: string): string | null {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

function write(store: Storage, key: string, value: string): void {
  try {
    store.setItem(key, value);
  } catch {
    /* private windows may refuse; the seat is then only safe while the tab is open */
  }
}
