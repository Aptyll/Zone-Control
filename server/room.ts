import { GAME_SPEED, MODES, SIM_HZ, type Difficulty, type Mode } from '../src/config';
import { ChatLimit, cleanChat } from '../src/match/chat';
import { seatControl } from '../src/match/fairplay';
import {
  MAX_MESSAGE, TURN_TICKS, checkOrder, cleanLook, cleanName, isDifficulty, isMode,
  type ClientMessage, type LobbyState, type LogEntry, type MatchResult, type MatchSetup, type Order, type ServerMessage,
} from '../src/net/protocol';
import { SHARED_ORDERS } from '../src/sim/entities';

/** Real milliseconds between two turns. Whoever hosts a room calls `pulse` about this often. */
export const TURN_MS = (1000 * TURN_TICKS) / (SIM_HZ * GAME_SPEED);

const T = {
  /** A browser that says nothing for this long during a match counts as gone, even if its connection looks open. */
  silence: 12_000,
  /** The match starts without anybody who is still loading after this long. Computer players cover for them. */
  loading: 25_000,
  /** Somebody who drops out of the lobby keeps the place this long. */
  lobbyGrace: 15_000,
  /** Somebody quick match sent here who never shows up loses the seat after this long. */
  reserved: 30_000,
  /** A match nobody is watching ends after this long. So does a finished one that somebody might still come back to. */
  empty: 120_000,
};
/** Messages one person may send: a burst, then so many a second. Fast players give about 5 orders a second. */
const BURST = 80;
const PER_SECOND = 25;
/** Browsers that drift apart get the match again this many times before we give up on them. */
const MAX_RESYNCS = 3;

/** One open connection. The host of the room (Node or a Cloudflare Durable Object) provides these. */
export interface Link {
  send(text: string): void;
  close(): void;
}

interface Person {
  id: number;
  token: string;
  name: string;
  look: string[];
  seat: number;
  link: Link | null;
  /** When the connection was lost, or when the last message came in. */
  seen: number;
  /** Loaded and caught up: this person controls their seat. */
  ready: boolean;
  /** Left the match on purpose. */
  left: boolean;
  /** Has connected at least once. People quick match sends here have a seat before they arrive. */
  came: boolean;
  lastInput: number;
  chat: ChatLimit;
  /** What `report` heard last about this person. */
  away: boolean;
  sums: Map<number, number>;
  resyncs: number;
  /** How the match ended, as this browser saw it. */
  result: MatchResult | null;
  /** Chat from this person goes nowhere. */
  quiet: boolean;
  budget: number;
  budgetAt: number;
}

/** A seat in a match that quick match puts together. */
export interface Guest {
  name: string;
  token: string;
  /** Reported by several people: nobody hears this person's chat. */
  quiet?: boolean;
}
export type Reservation = Guest | { ai: Difficulty };

export interface MatchRequest {
  mode: Mode;
  /** The version of the game these people run. Nobody else gets in. */
  version: string;
  /** For computers that cover for somebody. Computer seats have their own. */
  difficulty: Difficulty;
  /** One for every player number, team by team. */
  seats: Reservation[];
}

/** What quick match needs to know about its matches. */
export type RoomEvent =
  | { t: 'started' }
  | { t: 'left'; seat: number; quit: boolean }
  | { t: 'returned'; seat: number }
  | { t: 'claimed'; seat: number }
  /** `result` is null when the browsers do not agree. `here`: seats whose person saw the end. */
  | { t: 'ended'; result: MatchResult | null; here: number[] }
  | { t: 'closed' };

const AI = -1;

/**
 * One match and its lobby. It knows nothing about sockets, timers or hosting: `now` is passed in, connections are
 * `Link`s, and `pulse` drives the clock. That keeps it easy to test and to move to another host.
 */
export class Room {
  private people: Person[] = [];
  private byLink = new Map<Link, Person>();
  private nextId = 1;
  private phase: LobbyState['phase'] = 'lobby';
  private mode: MatchSetup['mode'] = 'teams';
  private difficulty: MatchSetup['difficulty'] = 'normal';
  private host = -1;
  private created = false;
  private openedAt = -1;
  /** Everybody connected runs this version, made at this time. */
  private version = '';
  private made = 0;

  private setup: MatchSetup | null = null;
  private log: LogEntry[] = [];
  /** Everybody may simulate up to this tick. */
  private tick = 0;
  /** Orders waiting for the next turn. */
  private pending: Order[] = [];
  /** Real time of tick 0, or -1 while people are still loading. */
  private clock = -1;
  private beganAt = 0;
  /** The person each seat belongs to, as everybody's `MatchSim.names` has it. */
  private seatNames: Array<string | null> = [];
  /** For every seat, the seat of the person giving its orders, or `AI`. */
  private control: number[] = [];
  /** Seats whose person shares control with the partner, as everybody's `Player.sharing` has it. */
  private readonly sharing = new Set<number>();
  private lastPresent = 0;

  /** Tells quick match what happens here. */
  report: (e: RoomEvent) => void = () => {};

  constructor(readonly code: string, private readonly randomSeed: () => number = () => Math.floor(Math.random() * 2 ** 31)) {}

  /** Nobody is here and nobody can come back: the host may forget this room. */
  idle(now: number): boolean {
    // somebody has connected but not said hello yet
    if (this.openedAt < 0) this.openedAt = now;
    if (!this.created) return now - this.openedAt > T.lobbyGrace;
    if (this.people.some((p) => p.link || (!p.came && now - p.seen < T.reserved))) return false;
    return now - this.lastPresent > (this.phase === 'lobby' ? T.lobbyGrace : T.empty);
  }

  // ------------------------------------------------------------------ quick match

  /** Starts a match for people who are not here yet. They join with the tokens given to them. */
  open(m: MatchRequest, now: number): void {
    this.created = true;
    this.version = m.version;
    this.mode = m.mode;
    this.difficulty = m.difficulty;
    this.lastPresent = now;
    m.seats.forEach((s, seat) => {
      if ('token' in s) this.people.push(this.person(s, seat, now));
    });
    this.host = this.people[0]?.id ?? -1;
    this.start(now, m.seats);
  }

  /** Gives a computer's seat in the running match to somebody new. False when it is no longer free. */
  claim(seat: number, who: Guest, now: number): boolean {
    if (this.phase !== 'match' || this.control[seat] !== AI || this.people.some((p) => p.seat === seat)) return false;
    this.people.push(this.person(who, seat, now));
    return true;
  }

  private person(who: Guest, seat: number, now: number): Person {
    const id = this.nextId++;
    return {
      id, token: who.token, name: cleanName(who.name) || `Player ${id}`, look: [], quiet: !!who.quiet, seat, link: null, seen: now, ready: false, left: false, came: false, lastInput: now,
      chat: new ChatLimit(), away: false, sums: new Map(), resyncs: 0, result: null, budget: BURST, budgetAt: now,
    };
  }

  // ------------------------------------------------------------------ connections

  receive(link: Link, text: string, now: number): void {
    if (text.length > MAX_MESSAGE) return this.drop(link);
    let m: ClientMessage;
    try {
      m = JSON.parse(text) as ClientMessage;
    } catch {
      return this.drop(link);
    }
    if (typeof m !== 'object' || m === null) return this.drop(link);
    const p = this.byLink.get(link);
    if (!p) {
      if (m.t === 'join') this.join(link, m, now);
      return;
    }
    p.budget = Math.min(BURST, p.budget + ((now - p.budgetAt) / 1000) * PER_SECOND);
    p.budgetAt = now;
    p.seen = now;
    if (p.budget < 1) return;
    p.budget--;
    this.handle(p, m, now);
  }

  closed(link: Link, now: number): void {
    const p = this.byLink.get(link);
    this.byLink.delete(link);
    if (!p || p.link !== link) return;
    p.link = null;
    p.seen = now;
    this.lastPresent = now;
    this.sendLobby();
  }

  private drop(link: Link): void {
    link.close();
  }

  private refuse(link: Link, why: (ServerMessage & { t: 'error' })['why']): void {
    link.send(JSON.stringify({ t: 'error', why } satisfies ServerMessage));
    link.close();
  }

  private join(link: Link, m: ClientMessage & { t: 'join' }, now: number): void {
    if (typeof m.token !== 'string' || m.token.length < 16 || m.token.length > 64) return this.drop(link);
    if (!this.created) {
      if (!m.create || !isMode(m.create.mode) || !isDifficulty(m.create.difficulty)) return this.refuse(link, 'missing');
      this.created = true;
      this.version = String(m.v);
      this.made = Number(m.made) || 0;
      this.mode = m.create.mode;
      this.difficulty = m.create.difficulty;
    }
    if (String(m.v) !== this.version) {
      if (this.phase !== 'lobby') return this.refuse(link, 'updated');
      if (!(Number(m.made) > this.made)) return this.refuse(link, 'version');
    }
    let p = this.people.find((q) => q.token === m.token);
    if (!p && typeof m.before === 'string') {
      p = this.people.find((q) => q.token === m.before && !q.link);
      if (p) p.token = m.token;
    }
    // was away when the match ended, and still has to see how
    const missedEnd = this.phase === 'over' && !!p && !p.result;
    if (!p) {
      if (this.phase === 'match') return this.refuse(link, 'started');
      const seat = this.freeSeat();
      if (seat < 0) return this.refuse(link, 'full');
      p = this.person({ token: m.token, name: '' }, seat, now);
      this.people.push(p);
      if (this.host < 0) this.host = p.id;
    }
    if (String(m.v) !== this.version) this.moveTo(String(m.v), Number(m.made), now);
    if (p.link && p.link !== link) {
      const old = p.link;
      this.byLink.delete(old);
      this.refuse(old, 'taken');
    }
    p.link = link;
    p.seen = p.lastInput = now;
    p.left = false;
    p.came = true;
    // during a match everybody already knows this seat by its name
    if (this.phase !== 'match') p.name = cleanName(m.name) || p.name;
    p.look = cleanLook(m.look);
    this.byLink.set(link, p);
    this.lastPresent = now;
    if (missedEnd) this.catchUp(p, m.have); // before the lobby, or the browser would leave the finished match right away
    this.sendLobby();
    if (p.quiet) this.send(p, { t: 'quiet' });
    if (this.phase === 'match') this.catchUp(p, m.have);
  }

  /** Sends what this person missed of the match: a part when their browser still shows it, or else everything. */
  private catchUp(p: Person, last: unknown): void {
    const have = Number(last);
    const to = this.tick;
    if (Number.isInteger(have) && have >= 0 && have <= to) {
      p.ready = false;
      this.send(p, { t: 'resume', log: this.log.filter((e) => e.at >= have), to });
    } else this.begin(p);
  }

  /** The game was updated while people sit in the lobby. Everybody else loads the page again and finds their seat kept. */
  private moveTo(version: string, made: number, now: number): void {
    this.version = version;
    this.made = made;
    for (const p of this.people) {
      const { link } = p;
      if (!link) continue;
      this.byLink.delete(link);
      p.link = null;
      p.seen = now;
      this.refuse(link, 'version');
    }
  }

  private freeSeat(): number {
    const taken = new Set(this.people.map((p) => p.seat));
    const n = MODES[this.mode].colors.length;
    for (let i = 0; i < n; i++) if (!taken.has(i)) return i;
    return -1;
  }

  // ------------------------------------------------------------------ messages

  private handle(p: Person, m: ClientMessage, now: number): void {
    const lobby = this.phase === 'lobby';
    const hosting = p.id === this.host;
    switch (m.t) {
      case 'name': {
        const name = cleanName(m.name);
        if (lobby && name) p.name = name;
        return this.sendLobby();
      }
      case 'look':
        p.look = cleanLook(m.look);
        return this.sendLobby();
      case 'seat':
        if (lobby && Number.isInteger(m.seat) && m.seat >= 0 && m.seat < MODES[this.mode].colors.length && !this.people.some((q) => q.seat === m.seat)) p.seat = m.seat;
        return this.sendLobby();
      case 'set':
        if (lobby && hosting) {
          if (isDifficulty(m.difficulty)) this.difficulty = m.difficulty;
          if (isMode(m.mode)) this.setMode(m.mode);
        }
        return this.sendLobby();
      case 'start':
        if (lobby && hosting) this.start(now);
        return;
      case 'ready':
        p.ready = true;
        return;
      case 'cmd': {
        if (this.phase !== 'match' || !p.ready) return;
        // the partner's seat too, but only while this person commands it, or its person shares control. Whether somebody
        // has taken over a computer partner's army only the match itself knows: MatchSim ignores the order if not
        const c = m.c as { t?: unknown; player?: unknown } | null;
        const claimed = Number(c?.player);
        const here = this.control[p.seat] === p.seat;
        const partner = here && this.team(claimed) === this.team(p.seat);
        const lent = partner && (this.control[claimed] === AI || (this.sharing.has(claimed) && SHARED_ORDERS.has(String(c?.t))));
        const seat = lent || this.control[claimed] === p.seat ? claimed : p.seat;
        if (!lent && this.control[seat] !== p.seat) return;
        const order = checkOrder(m.c, seat);
        if (!order) return;
        if (order.t === 'share') {
          if (seat !== p.seat) return; // nobody decides this for somebody else
          if (order.on) this.sharing.add(seat);
          else this.sharing.delete(seat);
        }
        this.pending.push(order);
        return;
      }
      case 'ack':
        if (typeof m.idle === 'number' && m.idle >= 0) p.lastInput = now - m.idle * 1000;
        if (this.phase === 'match' && Array.isArray(m.sum)) this.checkSum(p, Number(m.sum[0]), Number(m.sum[1]));
        return;
      case 'over':
        if (this.phase === 'lobby') return;
        p.result = checkResult(m.result, this.mode);
        if (this.phase === 'match') this.checkOver();
        return;
      case 'chat': {
        if ((m.to !== 'team' && m.to !== 'all') || !p.chat.allow(String(m.text), now / 1000)) return;
        const text = cleanChat(m.text);
        if (text && !p.quiet) for (const q of this.people) if (m.to === 'all' || this.team(q.seat) === this.team(p.seat)) this.send(q, { t: 'chat', from: p.seat, to: m.to, text });
        return;
      }
      case 'again':
        if (this.phase === 'over') {
          this.phase = 'lobby';
          for (const q of this.people) if (!q.link) q.seen = now; // from here on they are holding up a seat
        }
        return this.sendLobby();
      case 'leave': {
        const link = p.link;
        p.link = null;
        p.left = true;
        p.seen = now;
        this.lastPresent = now;
        if (link) this.byLink.delete(link);
        if (this.phase !== 'match') this.remove(p);
        this.sendLobby();
        link?.close();
      }
    }
  }

  /** Free for all has fewer seats than teams. Whoever does not fit moves to a free one; if there is none, the mode stays. */
  private setMode(mode: MatchSetup['mode']): void {
    const n = MODES[mode].colors.length;
    if (this.people.length > n) return;
    this.mode = mode;
    for (const p of this.people) if (p.seat >= n) p.seat = this.freeSeat();
  }

  private remove(p: Person): void {
    this.people = this.people.filter((q) => q !== p);
    if (this.host === p.id) this.host = (this.people.find((q) => q.link) ?? this.people[0])?.id ?? -1;
  }

  // ------------------------------------------------------------------ the match

  private start(now: number, plan?: Reservation[]): void {
    if (!plan) for (const p of [...this.people]) if (!p.link) this.remove(p);
    const seats: MatchSetup['seats'] = MODES[this.mode].colors.map((_, i) => {
      const s = plan?.[i];
      return { ai: s && 'ai' in s ? s.ai : this.difficulty };
    });
    for (const p of this.people) seats[p.seat] = { name: p.name };
    this.setup = { mode: this.mode, difficulty: this.difficulty, seed: this.randomSeed(), seats };
    this.phase = 'match';
    this.log = [];
    this.pending = [];
    this.tick = 0;
    this.clock = -1;
    this.beganAt = now;
    this.seatNames = seats.map((s) => ('name' in s ? s.name : null));
    this.control = seats.map((s, i) => ('ai' in s ? AI : i));
    this.sharing.clear();
    for (const p of this.people) {
      p.ready = false;
      p.left = false;
      p.sums.clear();
      p.resyncs = 0;
      p.result = null;
      p.away = false;
      p.seen = p.lastInput = now;
    }
    this.sendLobby();
    for (const p of this.people) this.begin(p);
  }

  private begin(p: Person): void {
    p.ready = false;
    p.sums.clear();
    this.send(p, { t: 'begin', seat: p.seat, setup: this.setup!, log: this.log, to: this.tick });
  }

  /** Runs the clock. Call it about every `TURN_MS`. */
  pulse(now: number): void {
    if (this.phase === 'over') return; // whoever dropped out keeps the place, to come back and see the end
    if (this.phase === 'lobby') {
      for (const p of [...this.people]) if (!p.link && now - p.seen > T.lobbyGrace) {
        this.remove(p);
        this.sendLobby();
      }
      return;
    }
    for (const p of this.people) {
      if (p.link && now - p.seen > T.silence) {
        const link = p.link;
        this.closed(link, now - T.silence);
        link.close();
      }
    }
    if (this.clock < 0) {
      const waiting = this.people.some((p) => (p.link || !p.came) && !p.ready);
      if (waiting && now - this.beganAt < T.loading) return;
      this.clock = now;
      this.report({ t: 'started' });
    }
    this.updateControl(now);
    const perMs = (SIM_HZ * GAME_SPEED) / 1000;
    let due = Math.floor((now - this.clock) * perMs);
    if (due - this.tick > 5 * SIM_HZ) {
      // the server itself was asleep: go on from here instead of rushing everybody through the gap
      this.clock = now - this.tick / perMs;
      due = this.tick + TURN_TICKS;
    }
    due -= due % TURN_TICKS;
    if (due <= this.tick) return;
    const turn: ServerMessage = { t: 'turn', at: this.tick, to: due };
    if (this.pending.length) {
      turn.o = this.pending;
      this.log.push({ at: this.tick, o: this.pending });
      this.pending = [];
    }
    this.tick = due;
    const text = JSON.stringify(turn);
    for (const p of this.people) p.link?.send(text);
  }

  /**
   * Decides who gives the orders for every seat. A person who is away is covered by their partner, or by a computer
   * when no person is left on the team, and gets the seat back on return.
   */
  private updateControl(now: number): void {
    // somebody who claimed a seat and never came: the seat is a computer's again, and free for the next person
    this.people = this.people.filter((p) => p.came || this.control[p.seat] !== AI || now - p.seen < T.reserved || this.names(p.seat));
    const here = (p: Person) => p.link !== null && p.ready && seatControl({ goneSince: null, quit: false, lastInput: p.lastInput / 1000 }, now / 1000) !== 'computer';
    const gone = (p: Person) => {
      if (p.link && !p.ready) return this.tick === 0; // still loading: no reason to give the seat away later on
      return seatControl({ goneSince: p.link ? null : p.seen / 1000, quit: p.left, lastInput: p.lastInput / 1000 }, now / 1000) === 'computer';
    };
    for (const p of this.people) {
      let to = this.control[p.seat];
      if (here(p)) to = p.seat;
      else if (gone(p) || to !== p.seat) {
        const partner = this.people.find((q) => q !== p && this.team(q.seat) === this.team(p.seat) && here(q));
        // a claimed seat stays with its computer until the new person is really there
        to = partner && this.names(p.seat) ? partner.seat : AI;
      }
      if (to === this.control[p.seat]) continue;
      const fresh = !this.names(p.seat);
      this.control[p.seat] = to;
      for (const s of this.sharing) if (this.team(s) === this.team(p.seat)) this.sharing.delete(s); // like World.stopSharing
      const order: Order = { t: 'control', player: p.seat, ai: to !== p.seat };
      if (to !== AI && to !== p.seat) order.by = to;
      if (fresh) order.name = this.seatNames[p.seat] = p.name;
      this.pending.push(order);
      const away = to !== p.seat;
      if (fresh) this.report({ t: 'claimed', seat: p.seat });
      else if (away !== p.away) this.report(away ? { t: 'left', seat: p.seat, quit: p.left } : { t: 'returned', seat: p.seat });
      p.away = away;
    }
  }

  private team(seat: number): number {
    return Math.floor(seat / MODES[this.mode].teamSize);
  }

  /** Whether a person has already played this seat in this match. */
  private names(seat: number): boolean {
    return this.seatNames[seat] !== null;
  }

  /**
   * Compares fingerprints of the same tick. Browsers that disagree show different matches, so whoever is in the
   * minority gets the whole match again.
   */
  private checkSum(p: Person, tick: number, sum: number): void {
    if (!Number.isInteger(tick) || !Number.isInteger(sum) || tick > this.tick) return;
    p.sums.set(tick, sum);
    if (p.sums.size > 30) p.sums.delete(p.sums.keys().next().value!);
    const votes = this.people.filter((q) => q.link && q.sums.has(tick));
    if (votes.length < 2) return;
    const count = new Map<number, number>();
    for (const q of votes) count.set(q.sums.get(tick)!, (count.get(q.sums.get(tick)!) ?? 0) + 1);
    if (count.size === 1) return;
    // most votes win; on a tie the version of whoever joined first
    const right = [...count].sort((a, b) => b[1] - a[1])[0][0];
    for (const q of votes) {
      if (q.sums.get(tick) === right) continue;
      console.warn(`${this.code}: player ${q.id} drifted apart at tick ${tick}`);
      q.sums.clear();
      if (q.resyncs++ < MAX_RESYNCS) {
        q.ready = false;
        this.begin(q);
      }
    }
  }

  /** The match is over once most of the people still here have seen it end. */
  private checkOver(): void {
    const here = this.people.filter((p) => p.link);
    const done = here.filter((p) => p.result);
    if (done.length * 2 < here.length || !done.length) return;
    this.phase = 'over';
    this.report({ t: 'ended', result: majority(done.map((p) => p.result!)), here: here.map((p) => p.seat) });
    for (const p of [...this.people]) if (p.left) this.remove(p);
    this.sendLobby();
  }

  // ------------------------------------------------------------------ sending

  private send(p: Person, m: ServerMessage): void {
    p.link?.send(JSON.stringify(m));
  }

  private sendLobby(): void {
    const lobby: LobbyState = {
      code: this.code, phase: this.phase, mode: this.mode, difficulty: this.difficulty, host: this.host,
      players: this.people.map((p) => ({ id: p.id, name: p.name, look: p.look, seat: p.seat, online: p.link !== null })),
    };
    for (const p of this.people) this.send(p, { t: 'lobby', you: p.id, lobby });
  }
}

function checkResult(raw: unknown, mode: Mode): MatchResult {
  const r = raw as Partial<MatchResult> | null | undefined;
  const ok = (list: unknown, n: number) => Array.isArray(list) && list.length === n && list.every((v) => v === null || (Number.isInteger(v) && v >= 0 && v < 1e6));
  const n = MODES[mode].colors.length;
  return r && ok(r.places, n / MODES[mode].teamSize) && ok(r.outAt, n) ? { places: r.places!, outAt: r.outAt! } : { places: [], outAt: [] };
}

/** What more than half of the browsers say, or null. One that sends nonsense counts as a vote for nothing. */
function majority(results: MatchResult[]): MatchResult | null {
  const votes = new Map<string, number>();
  for (const r of results) votes.set(JSON.stringify(r), (votes.get(JSON.stringify(r)) ?? 0) + 1);
  for (const [key, n] of votes) if (n * 2 > results.length) {
    const r = JSON.parse(key) as MatchResult;
    return r.places.length ? r : null;
  }
  return null;
}
