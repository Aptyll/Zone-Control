import { describe, expect, it } from 'vitest';
import { Room, TURN_MS, type Link } from '../server/room';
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
    this.say({ t: 'join', v: '1', token: this.token, name: this.name, ...extra });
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
    expect(new Player(table, 'old').join({ v: '0' }).got.at(-1)).toEqual({ t: 'error', why: 'version' });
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
    expect(a.sim!.world.structures.find((s) => s.owner === 2 && s.type === ST.Bunker)!.rallyX).toBe(90);
  });

  it('covers for a dropped player with a computer, and gives the seat back after a replay', () => {
    const { table, people: [a, b] } = started(2);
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
    expect(people[0].sim!.isAI(1)).toBe(true);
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

const setIntervalAcks = (people: Player[]) => () => people.forEach((p) => p.say({ t: 'ack', tick: 0 }));

describe('what comes in from the network', () => {
  it('lets only well-formed orders through, always for the sender', () => {
    expect(checkOrder({ t: 'move', player: 3, units: [1], x: 5, y: 6, attack: true, extra: 1 }, 2)).toEqual({ t: 'move', player: 2, units: [1], x: 5, y: 6, attack: true });
    for (const bad of [
      null, 5, 'move', [], {}, { t: 'control', player: 0, ai: true }, { t: 'constructor' }, { t: 'toString' },
      { t: 'move', units: [1], x: null, y: 6, attack: true }, { t: 'move', units: [1.5], x: 1, y: 6, attack: true },
      { t: 'move', units: [-1], x: 1, y: 6, attack: true }, { t: 'move', units: 'all', x: 1, y: 6, attack: true },
      { t: 'give', to: 1, amount: -50 }, { t: 'give', to: 1, amount: 0.5 }, { t: 'upgrade', id: '__proto__' },
      { t: 'build', builder: 1, struct: 99, x: 1, y: 1 }, { t: 'structOrder', struct: 1, order: 'win' }, { t: 'rally', x: 1e300, y: 0 },
    ]) expect(checkOrder(bad, 0), JSON.stringify(bad)).toBeNull();
  });

  it('survives any order that gets through, however silly', () => {
    const sim = new MatchSim({ mode: 'teams', difficulty: 'easy', seed: 3, seats: Array.from({ length: 8 }, () => ({ name: 'x' })) });
    const junk = [0, 1, 7, 99, 4199, 999_999];
    const orders: Command[] = [];
    for (const i of junk) {
      for (const raw of [
        { t: 'give', to: i, amount: 5 }, { t: 'move', units: junk, x: -i, y: i, attack: true, queue: true }, { t: 'patrol', units: junk, x: i, y: -i },
        { t: 'attack', units: junk, target: i, isStruct: i % 2 === 0 }, { t: 'stop', units: junk }, { t: 'deploy', units: junk, on: true },
        { t: 'stim', units: junk }, { t: 'garrison', units: junk, bunker: i }, { t: 'unload', bunkers: junk }, { t: 'rally', x: i, y: i, bunkers: junk },
        ...[0, 1, 2, 3, 4, 5].map((struct) => ({ t: 'build', builder: i, struct, x: i, y: i })), { t: 'repair', builder: i, struct: i }, { t: 'extraBuilder', builder: i },
        { t: 'nuke', x: i, y: i }, { t: 'cancelStruct', struct: i }, { t: 'structOrder', struct: i, order: 'elite' }, { t: 'autoBuy', id: 'weapons', on: true },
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
