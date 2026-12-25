import { cleanCode } from '../net/protocol';
import { MATCH_SERVER, version } from '../net/session';
import type { QueueReply, QueueRequest } from './protocol';

/** The card the server signed for this browser (card.ts). Nobody else keeps it: clearing site data starts over. */
const CARD_KEY = 'zc-card';
/** While waiting, the server says something every second. */
const DEAD_AFTER = 6000;
/** Give up on a server that cannot be reached after this long. */
const RETRY_FOR = 20_000;
/** Without a reason to stay connected, hang up after this long. A new card may still arrive in that time. */
const LINGER = 30_000;

export type Waiting = Extract<QueueReply, { t: 'waiting' }>;
export type QueueProblem = 'full' | 'taken' | 'unreachable';

/** This browser's side of the quick match queue (server/queue.ts). Connects only while there is something to say. */
export class QueueClient {
  onWaiting: (w: Waiting) => void = () => {};
  onMatch: (code: string, token: string) => void = () => {};
  onProblem: (why: QueueProblem) => void = () => {};

  private socket: WebSocket | null = null;
  /** The request that put us in the queue, sent again after a lost connection. */
  private wanted: (QueueRequest & { t: 'queue' }) | null = null;
  private outbox: QueueRequest[] = [];
  private heardAt = 0;
  private lostAt = 0;
  private busyAt = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly server = MATCH_SERVER) {}

  /** Gets in line, or changes the name of somebody already in it. `left`: a match this person walked out of and does not want back. */
  find(name: string, left?: string): void {
    this.wanted = { t: 'queue', name, left };
    this.lostAt = performance.now();
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(this.wanted));
    this.wake();
  }

  startNow(): void {
    this.say({ t: 'now' });
  }

  cancel(): void {
    if (!this.wanted) return;
    this.wanted = null;
    this.say({ t: 'cancel' });
  }

  avoid(code: string, seat: number, on: boolean): void {
    this.say({ t: 'avoid', code, seat, on });
  }

  report(code: string, seat: number): void {
    this.say({ t: 'report', code, seat });
  }

  /** After a match: stay reachable for a moment, because the server is about to hand out a new card. */
  collectCard(): void {
    this.lostAt = performance.now();
    this.wake();
  }

  private say(m: QueueRequest): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(m));
    else if (m.t === 'avoid' || m.t === 'report') this.outbox.push(m); // the others mean nothing on a new connection
    this.lostAt = performance.now();
    this.wake();
  }

  private wake(): void {
    this.busyAt = performance.now();
    this.timer ??= setInterval(() => this.check(), 1000);
    if (!this.socket) this.connect();
  }

  private connect(): void {
    const s = new WebSocket(new URL('api/queue', this.server.replace(/^http/, 'ws').replace(/\/?$/, '/')));
    this.socket = s;
    this.heardAt = performance.now();
    s.onopen = () => {
      if (this.socket !== s) return;
      const all: QueueRequest[] = [{ t: 'hello', v: version, card: read(CARD_KEY) }, ...this.outbox, ...(this.wanted ? [this.wanted] : [])];
      this.outbox = [];
      for (const m of all) s.send(JSON.stringify(m));
    };
    s.onmessage = (e) => {
      if (this.socket === s) this.hear(JSON.parse(String(e.data)) as QueueReply);
    };
    s.onclose = () => {
      if (this.socket !== s) return;
      this.socket = null; // `check` connects again if needed
    };
  }

  private hear(m: QueueReply): void {
    this.heardAt = this.lostAt = performance.now();
    switch (m.t) {
      case 'card':
        write(CARD_KEY, m.card);
        return;
      case 'waiting':
        if (this.wanted) this.onWaiting(m);
        return;
      case 'match': {
        const code = cleanCode(m.code);
        if (!code || !this.wanted) return;
        this.wanted = null;
        this.onMatch(code, m.token);
        return;
      }
      case 'error': {
        const waiting = this.wanted !== null;
        this.wanted = null;
        this.hangUp();
        if (waiting) this.onProblem(m.why);
      }
    }
  }

  private check(): void {
    const now = performance.now();
    if (this.wanted && this.socket && now - this.heardAt > DEAD_AFTER) this.drop();
    if (this.wanted && now - this.lostAt > RETRY_FOR) {
      this.wanted = null;
      this.hangUp();
      return this.onProblem('unreachable');
    }
    const needed = this.wanted !== null || now - this.busyAt < LINGER;
    if (!needed) this.hangUp();
    else if (!this.socket) this.connect();
  }

  private drop(): void {
    const s = this.socket;
    this.socket = null;
    s?.close();
  }

  private hangUp(): void {
    this.drop();
    this.outbox = [];
    clearInterval(this.timer);
    this.timer = undefined;
  }
}

function read(key: string): string | undefined {
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* a private window: this person starts over next time */
  }
}
