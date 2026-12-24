import { DurableObject } from 'cloudflare:workers';
import { cleanCode } from '../../src/net/protocol';
import { Room, TURN_MS, type Link } from '../room';

interface Env {
  ROOMS: DurableObjectNamespace<MatchRoom>;
  ALLOWED_ORIGINS: string;
}

/** The match server for Cloudflare. One Durable Object per match, in the data center nearest to whoever opens it. */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/api/match') return new Response('Zone Control match server\n');
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (!allowed(request.headers.get('Origin'), env)) return new Response('Not from here', { status: 403 });
    const code = cleanCode(url.searchParams.get('code') ?? '');
    if (!code) return new Response('No such match', { status: 400 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
  },
};

function allowed(origin: string | null, env: Env): boolean {
  if (!origin) return false;
  return env.ALLOWED_ORIGINS.split(' ').includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

/**
 * Lives in memory only. If Cloudflare restarts it (for example when a new version is deployed) its match is lost, so
 * deploy when nobody is playing.
 */
export class MatchRoom extends DurableObject<Env> {
  private room: Room | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;

  override async fetch(request: Request): Promise<Response> {
    const code = cleanCode(new URL(request.url).searchParams.get('code') ?? '');
    const room = (this.room ??= new Room(code));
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
      if (!gone) room.closed(link, Date.now());
      gone = true;
    };
    socket.addEventListener('message', (e) => (typeof e.data === 'string' ? room.receive(link, e.data, Date.now()) : socket.close()));
    socket.addEventListener('close', () => {
      socket.close();
      bye();
    });
    socket.addEventListener('error', bye);
    // the clock only runs while somebody needs it: an object without timers and connections costs nothing
    this.timer ??= setInterval(() => this.pulse(), TURN_MS / 2);
    return new Response(null, { status: 101, webSocket: client });
  }

  private pulse(): void {
    const now = Date.now();
    this.room?.pulse(now);
    if (this.room && !this.room.idle(now)) return;
    clearInterval(this.timer ?? null);
    this.timer = undefined;
    this.room = null;
  }
}
