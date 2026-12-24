import { cleanCode, randomCode } from '../src/net/protocol';
import { Room, type Guest, type Link, type MatchRequest, type RoomEvent } from './room';

/**
 * What quick match (the queue) may do with rooms. Everything is a promise because on some hosts, such as Cloudflare,
 * every room lives in its own place. The queue makes one secret token per person and sends the browser the code and
 * that token; the browser then joins the room the way it would join a friend's.
 */
export interface RoomDirectory {
  /** Starts a match. Returns its code. */
  create(match: MatchRequest): Promise<string>;
  /** Gives a computer's seat in a running match to somebody. False when it is no longer free. */
  claimSeat(code: string, seat: number, who: Guest): Promise<boolean>;
  /** Called for matches made with `create`. */
  onEvent: (code: string, e: RoomEvent) => void;
}

/** All rooms in one process: the local server, tests, or a single small machine. */
export class LocalRooms implements RoomDirectory {
  onEvent: RoomDirectory['onEvent'] = () => {};
  private readonly rooms = new Map<string, Room>();

  constructor(private readonly version = '', private readonly clock: () => number = Date.now) {}

  get size(): number {
    return this.rooms.size;
  }

  async create(match: MatchRequest): Promise<string> {
    let code = randomCode();
    while (this.rooms.has(code)) code = randomCode();
    const room = new Room(code);
    room.report = (e) => this.onEvent(code, e);
    this.rooms.set(code, room);
    room.open(match, this.version, this.clock());
    return code;
  }

  async claimSeat(code: string, seat: number, who: Guest): Promise<boolean> {
    return this.rooms.get(code)?.claim(seat, who, this.clock()) ?? false;
  }

  /** The room a new connection asks for, made on the spot when it does not exist. Undefined for a code that cannot be one. */
  find(text: string | null): Room | undefined {
    const code = cleanCode(text ?? '');
    if (!code) return undefined;
    let room = this.rooms.get(code);
    if (!room) this.rooms.set(code, (room = new Room(code)));
    return room;
  }

  /** Call about every TURN_MS or more often. */
  pulse(): void {
    const now = this.clock();
    for (const [code, room] of this.rooms) {
      room.pulse(now);
      if (!room.idle(now)) continue;
      this.rooms.delete(code);
      room.report({ t: 'closed' });
    }
  }
}

export type { Link, MatchRequest, RoomEvent };
