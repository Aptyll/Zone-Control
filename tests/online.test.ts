import { describe, expect, it } from 'vitest';
import { Room, TURN_MS, type Link, type RoomEvent } from '../server/room';
import { LocalRooms } from '../server/rooms';
import { OnlineMatch, type OnlineSession } from '../src/net/session';
import { MatchSim } from '../src/net/sim';
import { checkOrder, cleanCode, cleanName, type ClientMessage, type LobbyState, type Order, type ServerMessage } from '../src/net/protocol';
import { ST, UT } from '../src/config';
import type { Command } from '../src/sim/world';

/** A browser without a browser: speaks the protocol and simulates what it is told. */
class Player {
  got: ServerMessage[] = [];
  closed = false;
  lobby!: LobbyState;
  sim: MatchSim | null = null;
  seat = -1;
  horizon = 0;
  orders = new Map<number, Order[]>();
  sums = new Map<number, number>();
  /** Makes this browser's math wrong, to test the repair. */
  broken = false;
  begins = 0;
  readonly link: Link = {
    send: (text) => this.hear(JSON.parse(text) as ServerMessage),
    close: () => {
      this.closed = true;
      this.table.room.closed(this.link, this.table.now);
    },
  };

  constructor(readonly table: Table, readonly name: string, readonly token = `${name}-token-0123456789`) {}

  say(m: ClientMessage): void {
    this.table.room.receive(this.link, JSON.stringify(m), this.table.now);
  }
  join(extra: Partial<ClientMessage & { t: 'join' }> = {}): this {
    this.say({ t: 'join', v: '1', made: 1, token: this.token, name: this.name, look: [], ...extra });
    return this;
  }
  hear(m: ServerMessage): void {
    this.got.push(m);
    if (m.t === 'lobby') this.lobby = m.lobby;
    if (m.t === 'begin') {
      this.begins++;
      this.sim = new MatchSim(m.setup);
      this.seat = m.seat;
      this.orders.clear();
      this.sums.clear();
      this.horizon = 0;
    }
    if (m.t === 'begin' || m.t === 'resume') {
      for (const e of m.log) this.orders.set(e.at, e.o);
      this.horizon = m.to;
    }
    if (m.t === 'turn') {
      if (m.o) this.orders.set(m.at, m.o);
      this.horizon = m.to;
    }
  }
  play(limit = Infinity): void {
    const w = this.sim!.world;
    for (let n = 0; w.tick < this.horizon && n < limit; n++) {
      this.sim!.step(this.orders.get(w.tick));
      w.events.length = 0;
      if (this.broken && w.tick === 150) w.units[0].x += 1e-9;
      if (w.tick % 100 === 0) {
        this.sums.set(w.tick, w.checksum());
        this.say({ t: 'ack', tick: w.tick, sum: [w.tick, w.checksum()] });
      }
    }
  }
  order(c: Command): void {
    this.say({ t: 'cmd', c });
  }
}

class Table {
  now = 1_000_000;
  room = new Room('ABCDEF', () => 7);
  run(seconds: number, each: () => void = () => {}): void {
    for (const end = this.now + seconds * 1000; this.now < end;) {
      this.now += TURN_MS;
      this.room.pulse(this.now);
      each();
    }
  }
}

function lobbyOf(n: number, mode: 'teams' | 'ffa' = 'teams'): { table: Table; people: Player[] } {
  const table = new Table();
  const people = Array.from({ length: n }, (_, i) => new Player(table, `P${i}`).join(i ? {} : { create: { mode, difficulty: 'easy' } }));
  return { table, people };
}

function started(n: number, mode: 'teams' | 'ffa' = 'teams'): { table: Table; people: Player[] } {
  const t = lobbyOf(n, mode);
  t.people[0].say({ t: 'start' });
  for (const p of t.people) p.say({ t: 'ready' });
  return t;
}

const builderOf = (p: Player) => p.sim!.world.units.find((u) => u.alive && u.owner === p.seat && u.type === UT.Builder)!.id;

describe('lobby', () => {
  it('seats people in join order, lets them move, and only the host starts', () => {
    const { people: [a, b] } = lobbyOf(2);
    expect(a.lobby.players.map((p) => p.seat)).toEqual([0, 1]);
    b.say({ t: 'seat', seat: 5 });
    b.say({ t: 'seat', seat: 0 }); // taken
    b.say({ t: 'seat', seat: 99 });
    expect(a.lobby.players[1].seat).toBe(5);
    b.say({ t: 'start' });
    b.say({ t: 'set', difficulty: 'hard' });
    expect(a.lobby).toMatchObject({ phase: 'lobby', difficulty: 'easy' });
    a.say({ t: 'set', mode: 'ffa' });
    expect(b.lobby.mode).toBe('ffa');
    expect(b.lobby.players[1].seat).toBe(1); // seat 5 does not exist in free for all
  });

  it('keeps out strangers without a room, latecomers, and a fifth player in free for all', () => {
    const empty = new Table();
    expect(new Player(empty, 'x').join().got.at(-1)).toEqual({ t: 'error', why: 'missing' });
    const { table, people } = lobbyOf(4, 'ffa');
    expect(new Player(table, 'fifth').join().got.at(-1)).toEqual({ t: 'error', why: 'full' });
    people[0].say({ t: 'start' });
    expect(new Player(table, 'late').join().got.at(-1)).toEqual({ t: 'error', why: 'started' });
    expect(new Player(table, 'old').join({ v: '0' }).got.at(-1)).toEqual({ t: 'error', why: 'updated' });
  });

  it('moves a lobby to the newest version of the game, and everybody keeps their seat', () => {
    const { table, people: [a, b] } = lobbyOf(2);
    b.say({ t: 'seat', seat: 5 });
    expect(new Player(table, 'old').join({ v: '0', made: 0 }).got.at(-1)).toEqual({ t: 'error', why: 'version' });
    expect([a.closed, b.closed]).toEqual([false, false]);
    const c = new Player(table, 'new').join({ v: '2', made: 2 });
    for (const p of [a, b]) {
      expect(p.got.at(-1)).toEqual({ t: 'error', why: 'version' });
      expect(p.closed).toBe(true);
    }
    table.run(5);
    const again = [a, b].map((p) => new Player(table, p.name, p.token).join({ v: '2', made: 2 }));
    expect(c.lobby.players.map((p) => [p.name, p.seat, p.online])).toEqual([['P0', 0, true], ['P1', 5, true], ['new', 1, true]]);
    again[0].say({ t: 'start' }); // still the host
    expect(c.lobby.phase).toBe('match');
  });

  it('tells everybody what the others show, and passes on only what can be an item', () => {
    const { table, people: [a] } = lobbyOf(1);
    const b = new Player(table, 'b').join({ look: ['pic.bunker', 'trooper.frost'] });
    expect(a.lobby.players.map((p) => p.look)).toEqual([[], ['pic.bunker', 'trooper.frost']]);
    b.say({ t: 'look', look: ['pic.turret', 7, '<b>', 'x'.repeat(99)] as string[] });
    expect(a.lobby.players[1].look).toEqual(['pic.turret']);
    b.say({ t: 'look', look: Array<string>(30).fill('pic.bunker') });
    expect(a.lobby.players[1].look).toHaveLength(8);
    b.say({ t: 'look' } as ClientMessage);
    expect(a.lobby.players[1].look).toEqual([]);
  });

  it('passes the host on when the host leaves', () => {
    const { people: [a, b] } = lobbyOf(2);
    a.say({ t: 'leave' });
    expect(b.lobby.players).toHaveLength(1);
    expect(b.lobby.host).toBe(b.lobby.players[0].id);
  });
});

describe('online match', () => {
  it('gives everybody the same match, orders included', () => {
    const { table, people } = started(3);
    const [a, b, c] = people;
    let n = 0;
    table.run(25, () => {
      a.play();
      b.play(1 + (n % 4)); // uneven frame rate
      if (n % 20 === 0) c.say({ t: 'ack', tick: 0 }); // here, but far behind
      if (n++ === 40) {
        a.order({ t: 'move', player: 0, units: [builderOf(a)], x: 70, y: 150, attack: false });
        b.order({ t: 'upgrade', player: 0, id: 'weapons' });
        c.order({ t: 'rally', player: 2, x: 90, y: 90 });
      }
    });
    for (const p of people) p.play();
    expect(a.sums.size).toBeGreaterThan(5);
    expect([...b.sums]).toEqual([...a.sums]);
    expect([...c.sums]).toEqual([...a.sums]);
    expect(people.map((p) => p.begins)).toEqual([1, 1, 1]);
    // b claimed to be player 0; the order counts for b's own seat
    expect(a.sim!.world.players[0].level('weapons')).toBe(0);
    expect(a.sim!.world.structures.find((s) => s.owner === 2 && s.type === ST.Bunker)!.rally[0]?.x).toBe(90);
  });

  it('shows a new look in the middle of a match, and keeps looks out of the match itself', () => {
    const { table, people: [a, b] } = started(2);
    table.run(1);
    b.say({ t: 'look', look: ['pic.turret'] });
    table.run(1);
    expect(a.lobby.players[1].look).toEqual(['pic.turret']);
    expect(JSON.stringify(a.got.filter((m) => m.t !== 'lobby'))).not.toMatch(/pic\.|look/);
  });

  it('remembers what somebody showed who has left, because their army is still there', () => {
    const { people: [a] } = started(2);
    const begin = a.got.find((m) => m.t === 'begin')!;
    const match = new OnlineMatch(begin.setup, 0, {} as OnlineSession);
    const person = { id: 1, name: 'P0', seat: 0, online: true };
    match.see([{ ...person, look: ['pic.bunker'] }, { ...person, id: 2, seat: 1, look: ['pic.radar'] }]);
    match.see([{ ...person, look: ['pic.crystal'] }]);
    expect(match.looks).toEqual([['pic.crystal'], ['pic.radar']]);
  });

  it('carries signals: a computer partner answers a person, the same in every browser', () => {
    const { table, people: [a, b] } = lobbyOf(2);
    b.say({ t: 'seat', seat: 2 }); // so both of them have a computer on their side
    a.say({ t: 'start' });
    for (const p of [a, b]) p.say({ t: 'ready' });
    let n = 0;
    table.run(20, () => {
      a.play();
      b.play();
      if (n++ === 60) a.order({ t: 'signal', player: 5, kind: 'defend', x: 60, y: 60 });
    });
    const heard = a.sim!.world.signals;
    expect(heard[0]).toMatchObject({ from: 0, kind: 'defend' }); // from the sender's seat, whatever it claimed
    expect(heard.some((s) => s.from === 1)).toBe(true);
    expect(b.sim!.world.signals).toEqual(heard);
    expect(a.sums.size).toBeGreaterThan(4);
    expect([...b.sums]).toEqual([...a.sums]);
  });

  it('covers for a dropped player with a computer, and gives the seat back after a replay', () => {
    const { table, people: [a, b] } = started(2, 'ffa');
    table.run(5, () => a.play());
    table.room.closed(b.link, table.now);
    table.run(2, () => a.play());
    expect(a.sim!.isAI(1)).toBe(false); // short drops change nothing
    table.run(4, () => a.play());
    expect(a.sim!.isAI(1)).toBe(true);

    const again = new Player(table, 'P1', 'a-new-tab-0123456789').join({ before: b.token });
    expect(again.seat).toBe(1);
    again.order({ t: 'buyNuke', player: 1 });
    again.play();
    again.say({ t: 'ready' });
    table.run(3, () => {
      a.play();
      again.play();
    });
    expect(a.sim!.isAI(1)).toBe(false);
    expect(again.sim!.isAI(1)).toBe(false);
    expect(again.sim!.world.checksum()).toBe(a.sim!.world.checksum());
  });

  it('lets a partner command both armies while somebody is away, and a computer when both are', () => {
    const { table, people: [a, b, c] } = started(3);
    table.run(2, () => c.play());
    table.room.closed(b.link, table.now);
    c.order({ t: 'rally', player: 1, x: 11, y: 11 }); // not c's partner
    a.order({ t: 'rally', player: 1, x: 22, y: 22 }); // too early: b may still come back
    table.run(6, () => c.play());
    const w = c.sim!.world;
    const rally = () => w.structures.find((s) => s.owner === 1 && s.type === ST.Bunker)!.rally[0]?.x ?? -1;
    expect(c.sim!.isAI(1)).toBe(false);
    expect(w.players[1].commander).toBe(0);
    expect(rally()).toBe(-1);
    a.order({ t: 'rally', player: 1, x: 33, y: 33 });
    c.order({ t: 'rally', player: 1, x: 44, y: 44 });
    table.run(1, () => c.play());
    expect(rally()).toBe(33);

    a.say({ t: 'leave' });
    table.run(1, () => c.play());
    expect([c.sim!.isAI(0), c.sim!.isAI(1)]).toEqual([true, true]);
    const back = new Player(table, 'P1', b.token).join();
    back.play();
    back.say({ t: 'ready' });
    table.run(1, () => [c, back].forEach((p) => p.play()));
    expect([w.players[0].commander, w.players[1].commander, c.sim!.isAI(0), c.sim!.isAI(1)]).toEqual([1, 1, false, false]);
    expect(back.sim!.world.checksum()).toBe(w.checksum());
  });

  it('lets a person without bunkers command the army of their computer partner', () => {
    const { table, people: [a, b, c] } = started(3); // c plays with a computer
    const run = (seconds = 1) => table.run(seconds, () => [a, c].forEach((p) => p.play()));
    run(2);
    const w = c.sim!.world;
    const bunker = (owner: number) => w.structures.find((s) => s.alive && s.owner === owner && s.type === ST.Bunker)!;
    const tell = (p: Player, x: number) => {
      p.order({ t: 'rally', player: 3, x, y: 20 });
      run();
      return bunker(3).rally[0]?.x === x;
    };
    c.order({ t: 'takeOver', player: 2 });
    expect(tell(c, 11)).toBe(false); // still has a bunker
    c.order({ t: 'selfDestruct', player: 2, struct: bunker(2).id });
    run(1);
    expect(w.players[2].alive).toBe(false);
    expect(tell(c, 12)).toBe(false); // has not asked for it
    a.order({ t: 'takeOver', player: 2 }); // nobody else can ask for it
    run(1);
    expect(w.players[3].commander).toBe(3);
    c.order({ t: 'takeOver', player: 2 });
    run(1);
    expect(w.players[3].commander).toBe(2);
    expect([tell(c, 13), tell(a, 14), tell(b, 15)]).toEqual([true, false, false]);
    expect(a.sim!.world.checksum()).toBe(w.checksum());
  });

  it('lets a partner command the army of somebody who shares control, but not their minerals', () => {
    const { table, people: [a, b, c] } = started(3);
    const run = (seconds = 1) => table.run(seconds, () => c.play());
    run(2);
    const w = c.sim!.world;
    const tell = (p: Player, x: number) => {
      p.order({ t: 'rally', player: 1, x, y: 20 });
      run();
      return w.structures.find((s) => s.owner === 1 && s.type === ST.Bunker)!.rally[0]?.x ?? -1;
    };
    a.order({ t: 'share', player: 1, on: true }); // nobody decides this for somebody else: a shares with b
    expect([tell(a, 10), w.players[0].sharing, w.players[1].sharing]).toEqual([-1, true, false]);
    b.order({ t: 'share', player: 1, on: true });
    expect([tell(a, 11), tell(b, 12), tell(c, 13)]).toEqual([11, 12, 12]); // the partner, the player, but never an enemy
    a.order({ t: 'autoRepair', player: 1, on: true });
    run();
    expect(w.players[1].autoRepair).toBe(false);
    b.order({ t: 'share', player: 1, on: false });
    expect(tell(a, 14)).toBe(12);
    // somebody leaves: whoever sits there next was not meant
    b.order({ t: 'share', player: 1, on: true });
    expect(tell(a, 15)).toBe(15);
    a.say({ t: 'leave' });
    run();
    expect([w.players[0].sharing, w.players[1].sharing, w.players[0].commander]).toEqual([false, false, 1]);
    const back = new Player(table, 'P0', a.token).join();
    back.play();
    back.say({ t: 'ready' });
    run();
    expect([w.players[0].commander, tell(back, 16)]).toEqual([0, 15]);
    expect(back.sim!.world.checksum()).not.toBe(0);
    back.play();
    expect(back.sim!.world.checksum()).toBe(w.checksum());
  });

  it('resumes after a short drop with only what was missed', () => {
    const { table, people: [a, b] } = started(2);
    table.run(3, () => b.play());
    table.room.closed(b.link, table.now);
    a.order({ t: 'rally', player: 0, x: 80, y: 80 });
    table.run(1);
    const have = b.horizon;
    b.join({ have });
    b.say({ t: 'ready' });
    table.run(1, () => b.play());
    a.play();
    b.play();
    expect(b.begins).toBe(1);
    expect(b.sim!.world.checksum()).toBe(a.sim!.world.checksum());
  });

  it('notices a browser that drifted apart and gives it the match again', () => {
    const { table, people } = started(3);
    people[1].broken = true;
    table.run(15, () => {
      for (const p of people) p.play();
      if (people[1].begins === 2) people[1].broken = false;
    });
    expect(people.map((p) => p.begins)).toEqual([1, 2, 1]);
    people[1].say({ t: 'ready' });
    for (const p of people) p.play();
    expect(people[1].sim!.world.checksum()).toBe(people[0].sim!.world.checksum());
  });

  it('starts without a player who never loads, and does not wait for silent ones', () => {
    const { table, people } = lobbyOf(2);
    people[0].say({ t: 'start' });
    people[0].say({ t: 'ready' });
    const alive = setIntervalAcks(people);
    table.run(20, alive);
    expect(people[0].horizon).toBe(0);
    table.run(8, alive);
    expect(people[0].horizon).toBeGreaterThan(0);
    people[0].play();
    expect(people[0].sim!.world.players[1].commander).toBe(0); // the partner covers
  });

  it('goes back to the lobby with the same people after the match', () => {
    const { table, people: [a, b] } = started(2);
    table.run(1);
    a.say({ t: 'over', result: { places: [1, 2, 3, 4], outAt: [null, null, 9, 9, 9, 9, 9, 9] } });
    b.say({ t: 'over', result: { places: [1, 2, 3, 4], outAt: [null, null, 9, 9, 9, 9, 9, 9] } });
    expect(a.lobby.phase).toBe('over');
    b.say({ t: 'again' });
    expect(a.lobby).toMatchObject({ phase: 'lobby', players: [{ name: 'P0' }, { name: 'P1' }] });
    a.say({ t: 'start' });
    expect(b.begins).toBe(2);
  });

  it('shows the end to somebody who was away when it came', () => {
    const result = { places: [1, 2, 3, 4], outAt: [null, null, 9, 9, 9, 9, 9, 9] };
    const { table, people: [a, b, c, d] } = started(4);
    table.run(3);
    const have = b.horizon;
    b.link.close(); // drops, and connects again with the match still on screen
    c.link.close(); // closed the tab, and opens the link again
    d.say({ t: 'leave' });
    table.run(2);
    a.say({ t: 'over', result });
    expect(a.lobby.phase).toBe('over');
    table.run(60);
    b.got.length = c.got.length = 0;
    b.join({ have });
    expect(b.got[0]).toMatchObject({ t: 'resume', to: a.horizon });
    c.join();
    expect(c.got.map((m) => m.t).slice(0, 2)).toEqual(['begin', 'lobby']); // the match first, or the browser would go to the lobby
    expect(c.horizon).toBe(a.horizon);
    expect(a.lobby.players.map((p) => p.name)).toEqual(['P0', 'P1', 'P2']); // the one who left is not kept
    // whoever has seen the end goes straight to the lobby after a refresh
    b.say({ t: 'over', result });
    b.link.close();
    b.got.length = 0;
    b.join();
    expect(b.got.map((m) => m.t)).toEqual(['lobby']);
    b.link.close();
    table.run(60);
    expect(a.lobby.players).toHaveLength(3);
    c.say({ t: 'again' });
    expect(a.lobby.phase).toBe('lobby');
    table.run(10);
    expect(a.lobby.players).toHaveLength(3);
    table.run(10);
    expect(a.lobby.players.map((p) => p.name)).toEqual(['P0', 'P2']);
  });

  it('keeps a new room while its creator is still connecting', () => {
    const table = new Table();
    expect(table.room.idle(table.now)).toBe(false);
    expect(table.room.idle(table.now + 20_000)).toBe(true);
  });

  it('forgets a room once nobody can come back to it', () => {
    const { table, people } = started(2);
    table.run(1);
    for (const p of people) table.room.closed(p.link, table.now);
    expect(table.room.idle(table.now + 60_000)).toBe(false);
    expect(table.room.idle(table.now + 130_000)).toBe(true);
  });
});

describe('quick match', () => {
  const token = (n: string) => `${n}-secret-0123456789`;
  const guest = (name: string, extra = {}) => ({ name, token: token(name), ...extra });
  const four = { version: '1', mode: 'ffa' as const, difficulty: 'normal' as const, seats: [guest('A'), { ai: 'easy' as const }, guest('B', { quiet: true }), { ai: 'hard' as const }] };

  function open() {
    const table = new Table();
    const events: RoomEvent[] = [];
    table.room.report = (e) => events.push(e);
    table.room.open(four, table.now);
    return { table, events, a: new Player(table, 'A', token('A')), b: new Player(table, 'B', token('B')) };
  }

  it('starts a prepared match when everybody has arrived, and refuses strangers', () => {
    const { table, events, a, b } = open();
    a.join().say({ t: 'ready' });
    table.run(3);
    expect(a.horizon).toBe(0); // B is still on the way
    expect(new Player(table, 'X').join().got.at(-1)).toEqual({ t: 'error', why: 'started' });
    b.join().say({ t: 'ready' });
    table.run(2, () => a.play());
    expect(events).toEqual([{ t: 'started' }]);
    expect([a.seat, b.seat]).toEqual([0, 2]);
    expect(a.sim!.names).toEqual(['A', null, 'B', null]);
  });

  it('gives a computer seat to somebody new, once they are there', () => {
    const { table, events, a, b } = open();
    for (const p of [a, b]) p.join().say({ t: 'ready' });
    table.run(3, () => a.play());
    expect(table.room.claim(2, guest('C'), table.now)).toBe(false); // B sits there
    expect(table.room.claim(1, guest('C'), table.now)).toBe(true);
    expect(table.room.claim(1, guest('D'), table.now)).toBe(false);
    table.run(2, () => a.play());
    expect(a.sim!.isAI(1)).toBe(true);
    const c = new Player(table, 'C', token('C')).join({ look: ['pic.radar'] });
    expect(a.lobby.players.find((p) => p.seat === 1)?.look).toEqual(['pic.radar']);
    c.play();
    c.say({ t: 'ready' });
    table.run(1, () => [a, c].forEach((p) => p.play()));
    expect(a.sim!.isAI(1)).toBe(false);
    expect(a.sim!.names[1]).toBe('C');
    expect(c.sim!.world.checksum()).toBe(a.sim!.world.checksum());
    expect(events.at(-1)).toEqual({ t: 'claimed', seat: 1 });

    expect(table.room.claim(3, guest('Ghost'), table.now)).toBe(true);
    table.run(40, () => [a, b, c].forEach((p) => p.say({ t: 'ack', tick: 0 })));
    expect(table.room.claim(3, guest('E'), table.now)).toBe(true); // Ghost never came
  });

  it('reports leaving, coming back, idling and the agreed result', () => {
    const { table, events, a, b } = open();
    for (const p of [a, b]) p.join().say({ t: 'ready' });
    table.run(1);
    b.say({ t: 'leave' });
    table.run(1);
    const again = new Player(table, 'B', token('B')).join();
    again.say({ t: 'ready' });
    table.run(1);
    again.say({ t: 'ack', tick: 0, idle: 500 });
    table.run(1);
    again.say({ t: 'ack', tick: 0, idle: 0 });
    table.run(1);
    expect(events.slice(1)).toEqual([
      { t: 'left', seat: 2, quit: true }, { t: 'returned', seat: 2 }, { t: 'left', seat: 2, quit: false }, { t: 'returned', seat: 2 },
    ]);
    const result = { places: [1, 4, 2, 3], outAt: [null, 60, 200, 100] };
    a.say({ t: 'over', result });
    expect(events.at(-1)).toEqual({ t: 'ended', result, here: [0, 2] });
  });

  it('passes chat to the right people, and nobody hears a quiet person', () => {
    const { people } = started(3);
    const heard = (p: Player) => p.got.filter((m) => m.t === 'chat').map((m) => (m as { text: string }).text);
    people[0].say({ t: 'chat', to: 'team', text: ' attack   left ' });
    people[2].say({ t: 'chat', to: 'all', text: 'good luck' });
    expect(people.map(heard)).toEqual([['attack left', 'good luck'], ['attack left', 'good luck'], ['good luck']]);
    const { a, b } = open();
    a.join();
    b.join();
    expect(b.got).toContainEqual({ t: 'quiet' });
    b.say({ t: 'chat', to: 'all', text: 'grr' });
    expect(heard(a)).toEqual([]);
  });

  it('runs whole rooms through the directory', async () => {
    let now = 1000;
    const rooms = new LocalRooms(() => now);
    const events: string[] = [];
    rooms.onEvent = (code, e) => events.push(`${code} ${e.t}`);
    const code = await rooms.create(four);
    expect(await rooms.claimSeat('ZZZZZZ', 1, guest('C'))).toBe(false);
    expect(await rooms.claimSeat(code, 1, guest('C'))).toBe(true);
    for (let i = 0; i < 4; i++) {
      now += 60_000;
      rooms.pulse();
    };
    expect(rooms.size).toBe(0);
    expect(events.at(-1)).toBe(`${code} closed`);
  });
});

const setIntervalAcks = (people: Player[]) => () => people.forEach((p) => p.say({ t: 'ack', tick: 0 }));

describe('what comes in from the network', () => {
  it('lets only well-formed orders through, always for the sender', () => {
    expect(checkOrder({ t: 'move', player: 3, units: [1], x: 5, y: 6, attack: true, extra: 1 }, 2)).toEqual({ t: 'move', player: 2, units: [1], x: 5, y: 6, attack: true });
    expect(checkOrder({ t: 'build', builder: 1, struct: 2, x: 5, y: 6, queue: true }, 2)).toEqual({ t: 'build', player: 2, builder: 1, struct: 2, x: 5, y: 6, queue: true });
    for (const bad of [
      null, 5, 'move', [], {}, { t: 'control', player: 0, ai: true }, { t: 'constructor' }, { t: 'toString' },
      { t: 'move', units: [1], x: null, y: 6, attack: true }, { t: 'move', units: [1.5], x: 1, y: 6, attack: true },
      { t: 'move', units: [-1], x: 1, y: 6, attack: true }, { t: 'move', units: 'all', x: 1, y: 6, attack: true },
      { t: 'give', to: 1, amount: -50 }, { t: 'give', to: 1, amount: 0.5 }, { t: 'upgrade', id: '__proto__' },
      { t: 'build', builder: 1, struct: 99, x: 1, y: 1 }, { t: 'structOrder', struct: 1, order: 'win' }, { t: 'rally', x: 1e300, y: 0 },
      { t: 'signal', kind: 'win', x: 1, y: 1 }, { t: 'signal', x: 1, y: 1 }, { t: 'signal', kind: 'look', x: '1', y: 1 }, { t: 'share' }, { t: 'share', on: 1 },
      { t: 'attack', units: [1], target: 2, isStruct: true, queue: 1 }, { t: 'stop', units: [1], queue: 'yes' },
    ]) expect(checkOrder(bad, 0), JSON.stringify(bad)).toBeNull();
  });

  it('survives any order that gets through, however silly', () => {
    const sim = new MatchSim({ mode: 'teams', difficulty: 'easy', seed: 3, seats: Array.from({ length: 8 }, () => ({ name: 'x' })) });
    const junk = [0, 1, 7, 99, 4199, 999_999];
    const orders: Command[] = [];
    for (const i of junk) {
      for (const queue of [undefined, true]) for (const raw of [
        { t: 'give', to: i, amount: 5 }, { t: 'move', units: junk, x: -i, y: i, attack: true, queue: true }, { t: 'patrol', units: junk, x: i, y: -i, queue },
        { t: 'attack', units: junk, target: i, isStruct: i % 2 === 0, queue }, { t: 'stop', units: junk, hold: queue, queue }, { t: 'deploy', units: junk, on: true, queue },
        { t: 'stim', units: junk }, { t: 'garrison', units: junk, bunker: i, queue }, { t: 'unload', bunkers: junk }, { t: 'rally', x: i, y: i, bunkers: junk },
        ...[0, 1, 2, 3, 4, 5].map((struct) => ({ t: 'build', builder: i, struct, x: i, y: i, queue })), { t: 'repair', builder: i, struct: i, queue }, { t: 'repairUnit', builder: i, unit: i, queue },
        { t: 'extraBuilder', builder: i },
        { t: 'nuke', x: i, y: i }, { t: 'cancelStruct', struct: i }, { t: 'structOrder', struct: i, order: 'elite' }, { t: 'autoBuy', id: 'weapons', on: true },
        ...['look', 'attack', 'defend', 'going', 'retreat'].map((kind) => ({ t: 'signal', kind, x: -i, y: i })),
      ]) {
        const o = checkOrder(raw, i % 8);
        if (o) orders.push(o);
      }
    }
    expect(orders.length).toBeGreaterThan(100);
    for (let t = 0; t < 400; t++) sim.step(orders.slice((t * 3) % orders.length, ((t * 3) % orders.length) + 3));
    expect(sim.world.units.every((u) => !u.alive || Number.isFinite(u.x + u.y + u.hp))).toBe(true);
  });

  it('cleans names and codes', () => {
    expect(cleanName('  <b>Zoë  92</b> ')).toBe('bZoë 92b');
    expect(cleanName('x'.repeat(50))).toHaveLength(16);
    expect(cleanName({})).toBe('');
    expect(cleanCode(' abcdef ')).toBe('ABCDEF');
    expect(cleanCode('ABCDE1')).toBe('');
    expect(cleanCode('../../x')).toBe('');
  });

  it('ignores garbage and floods', () => {
    const { table, people: [a, b] } = started(2);
    table.room.receive(b.link, 'not json', table.now);
    expect(b.closed).toBe(true);
    for (let i = 0; i < 1000; i++) a.order({ t: 'rally', player: 0, x: i % 200, y: 5 });
    table.run(0.2);
    expect([...a.orders.values()].flat().length).toBeLessThan(120);
  });
});
