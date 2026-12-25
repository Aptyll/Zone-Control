import { DurableObject } from 'cloudflare:workers';
import { cleanCode, randomCode } from '../../src/net/protocol';
import { QuickMatch } from '../queue';
import { Room, TURN_MS, type Guest, type Link, type MatchRequest, type RoomEvent } from '../room';

interface Env {
  ROOMS: DurableObjectNamespace<MatchRoom>;
  QUEUE: DurableObjectNamespace<MatchQueue>;
  ALLOWED_ORIGINS: string;
}

/** A room with a quick match in it says so this often, because the queue forgets everything when nobody calls it for a while. */
const ALIVE_EVERY = 30_000;
/** A room that has not called for this long is gone without a goodbye. */
const ROOM_LOST = 4 * ALIVE_EVERY;
/** With no visitor and no match, the queue still remembers cards for this long. Longer costs running time, see docs/design/online.md. */
const QUEUE_LINGER = 10 * 60_000;

/**
 * The match server for Cloudflare. One Durable Object per match, in the data center nearest to whoever opens it, and
 * one for the quick match queue.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const queue = url.pathname === '/api/queue';
    if (!queue && url.pathname !== '/api/match') return new Response('Zone Control match server\n');
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (!allowed(request.headers.get('Origin'), env)) return new Response('Not from here', { status: 403 });
    if (queue) return theQueue(env).fetch(request);
    const code = cleanCode(url.searchParams.get('code') ?? '');
    if (!code) return new Response('No such match', { status: 400 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
  },
};

const theQueue = (env: Env) => env.QUEUE.get(env.QUEUE.idFromName('queue'));

function allowed(origin: string | null, env: Env): boolean {
  if (!origin) return false;
  return env.ALLOWED_ORIGINS.split(' ').includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

/** Opens a connection and passes what it says to a room or the queue. */
function connect(to: { receive(link: Link, text: string, now: number): void | Promise<void>; closed(link: Link, now: number): void }): Response {
  const { 0: client, 1: socket } = new WebSocketPair();
  socket.accept();
  const link: Link = {
    send: (text) => {
      try {
        socket.send(text);
      } catch {
        /* closing: the close event follows */
      }
    },
    close: () => socket.close(),
  };
  let gone = false;
  const bye = () => {
    if (!gone) to.closed(link, Date.now());
    gone = true;
  };
  socket.addEventListener('message', (e) => {
    if (typeof e.data === 'string') void to.receive(link, e.data, Date.now());
    else socket.close();
  });
  socket.addEventListener('close', () => {
    socket.close();
    bye();
  });
  socket.addEventListener('error', bye);
  return new Response(null, { status: 101, webSocket: client });
}

/**
 * Lives in memory only. If Cloudflare restarts it (for example when a new version is deployed) its match is lost, so
 * deploy when nobody is playing.
 */
export class MatchRoom extends DurableObject<Env> {
  private room: Room | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  /** When the queue last heard from this room, or null when it does not need to. */
  private toldAt: number | null = null;
  /** Calls to the queue wait for each other, so that they arrive in order. */
  private calls: Promise<void> = Promise.resolve();

  override async fetch(request: Request): Promise<Response> {
    return connect(this.wake(cleanCode(new URL(request.url).searchParams.get('code') ?? '')));
  }

  /** For the queue: starts a match here. False when this code is in use. */
  async open(code: string, match: MatchRequest): Promise<boolean> {
    if (this.room) return false;
    const room = this.wake(code);
    this.toldAt = Date.now();
    room.report = (e) => {
      this.toldAt = e.t === 'ended' || e.t === 'closed' ? null : Date.now();
      this.call(code, e);
    };
    room.open(match, Date.now());
    return true;
  }

  /** For the queue: gives a computer's seat to somebody. */
  async claim(seat: number, who: Guest): Promise<boolean> {
    return this.room?.claim(seat, who, Date.now()) ?? false;
  }

  private call(code: string, e: RoomEvent | null): void {
    this.calls = this.calls
      .then(() => theQueue(this.env).roomEvent(code, e))
      .catch((err) => console.error(`${code}: the queue did not answer`, err));
  }

  private wake(code: string): Room {
    // the clock only runs while somebody needs it: an object without timers and connections costs nothing
    this.timer ??= setInterval(() => this.pulse(), TURN_MS / 2);
    return (this.room ??= new Room(code));
  }

  private pulse(): void {
    const { room } = this;
    if (!room) return;
    const now = Date.now();
    room.pulse(now);
    if (this.toldAt !== null && now - this.toldAt > ALIVE_EVERY) {
      this.toldAt = now;
      this.call(room.code, null);
    }
    if (!room.idle(now)) return;
    clearInterval(this.timer ?? null);
    this.timer = undefined;
    this.room = null;
    room.report({ t: 'closed' });
  }
}

/**
 * The quick match queue: a single object for everybody. People, cards and matches live in memory only. The one thing
 * it stores is the random key that signs the cards; without it everybody's rating would start over.
 */
export class MatchQueue extends DurableObject<Env> {
  private quick!: QuickMatch;
  private timer: ReturnType<typeof setInterval> | undefined;
  private busyAt = 0;
  /** Running matches and when their rooms last called. */
  private rooms = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      let secret = await ctx.storage.get<string>('card-secret');
      if (!secret) await ctx.storage.put('card-secret', (secret = crypto.randomUUID() + crypto.randomUUID()));
      this.quick = new QuickMatch({
        create: async (match) => {
          for (;;) {
            const code = randomCode();
            if (!(await env.ROOMS.get(env.ROOMS.idFromName(code)).open(code, match))) continue;
            this.rooms.set(code, Date.now());
            return code;
          }
        },
        claimSeat: async (code, seat, who) => env.ROOMS.get(env.ROOMS.idFromName(code)).claim(seat, who),
      }, secret);
    });
  }

  override async fetch(): Promise<Response> {
    this.wake();
    return connect(this.quick);
  }

  /** For rooms: something happened there, or null for "still playing". */
  async roomEvent(code: string, e: RoomEvent | null): Promise<void> {
    // after a restart this may be a match we know nothing about: nothing to stay awake for
    if (!this.rooms.has(code)) return;
    this.wake();
    if (e?.t === 'ended' || e?.t === 'closed') this.rooms.delete(code);
    else this.rooms.set(code, Date.now());
    if (e) await this.quick.roomEvent(code, e, Date.now());
  }

  private wake(): void {
    this.busyAt = Date.now();
    this.timer ??= setInterval(() => void this.pulse(), 1000);
  }

  private async pulse(): Promise<void> {
    const now = Date.now();
    for (const [code, at] of this.rooms) if (now - at > ROOM_LOST) await this.roomEvent(code, { t: 'closed' });
    await this.quick.pulse(now);
    if (this.rooms.size || this.quick.connected) this.busyAt = now;
    if (now - this.busyAt < QUEUE_LINGER) return;
    clearInterval(this.timer ?? null);
    this.timer = undefined;
  }
}
