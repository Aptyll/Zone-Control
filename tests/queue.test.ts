import { describe, expect, it } from 'vitest';
import { QuickMatch } from '../server/queue';
import type { Guest, Link, MatchRequest } from '../server/room';
import { CHAT, FAIR_PLAY, QUEUE } from '../src/config';
import { readCard, type PlayerCard } from '../src/match/card';
import { ChatLimit, cleanChat } from '../src/match/chat';
import type { QueueReply } from '../src/match/protocol';

class Browser implements Link {
  said: QueueReply[] = [];
  open = true;
  send(text: string) { this.said.push(JSON.parse(text) as QueueReply); }
  close() { this.open = false; }
  last<T extends QueueReply['t']>(t: T) { return this.said.filter((m) => m.t === t).at(-1) as Extract<QueueReply, { t: T }> | undefined; }
  get card() { return this.last('card')!.card; }
}

function setup() {
  const made: Array<MatchRequest> = [];
  const claims: Array<{ code: string; seat: number; person: Guest }> = [];
  const state = { claimOk: true, createOk: true };
  let ids = 0;
  const q = new QuickMatch({
    create: async (m) => {
      if (!state.createOk) throw new Error('no room');
      return `ROOM${made.push(m)}`;
    },
    claimSeat: async (code, seat, person) => state.claimOk && claims.push({ code, seat, person }) > 0,
  }, 'secret', () => 0.4, () => `id-${ids++}`);
  const say = (b: Browser, m: object, now: number) => q.receive(b, JSON.stringify(m), now);
  const arrive = async (now: number, card?: string) => {
    const b = new Browser();
    await say(b, { t: 'hello', v: '1', card }, now);
    await say(b, { t: 'queue', name: `Ann${ids}` }, now);
    return b;
  };
  const seatOf = (b: Browser) => made.flatMap((m) => m.seats).length && (() => {
    const { token, code } = b.last('match')!;
    const n = Number(code.slice(4)) - 1;
    const at = made[n].seats.findIndex((s) => 'token' in s && s.token === token);
    return at >= 0 ? at : claims.find((c) => c.person.token === token)!.seat;
  })();
  return { q, made, claims, state, say, arrive, seatOf };
}
const S = 1000;
const read = (b: Browser) => readCard(b.card, 'secret', 1e9, 1e12) as Promise<PlayerCard>;
const noOut = Array(8).fill(null) as null[];

describe('the quick match queue', () => {
  it('starts with computers when the wait is over, and tells each person where to go', async () => {
    const { q, made, arrive } = setup();
    const a = await arrive(0);
    const b = await arrive(5 * S);
    await q.pulse(6 * S);
    expect(a.last('waiting')).toMatchObject({ left: QUEUE.maxWait - 6, waiting: 2, playing: 0 });
    expect(made).toHaveLength(0);
    await q.pulse(QUEUE.maxWait * S);
    expect(made).toHaveLength(1);
    expect(a.last('match')!.code).toBe(b.last('match')!.code);
    expect(a.last('match')!.token).not.toBe(b.last('match')!.token);
    expect(made[0].seats.filter((s) => 'ai' in s)).toHaveLength(6);
  });

  it('puts a late arrival into a computer seat, and returns to the queue if the room says no', async () => {
    const { q, claims, state, say, arrive } = setup();
    const a = await arrive(0);
    await say(a, { t: 'now' }, 0);
    state.claimOk = false;
    const b = await arrive(10 * S);
    expect(b.last('match')).toBeUndefined();
    await q.pulse(11 * S);
    expect(b.last('waiting')!.left).toBe(QUEUE.maxWait - 1);
    state.claimOk = true;
    await say(b, { t: 'now' }, 12 * S);
    const c = await arrive(20 * S);
    expect(c.last('match')!.code).toBe('ROOM2');
    expect(claims).toHaveLength(1);
  });

  it('keeps waiting when no room can be opened', async () => {
    const { q, state, say, arrive } = setup();
    state.createOk = false;
    const quiet = console.error;
    console.error = () => {};
    const a = await arrive(0);
    await say(a, { t: 'now' }, 0);
    console.error = quiet;
    expect(a.last('match')).toBeUndefined();
    state.createOk = true;
    await q.pulse(S);
    expect(a.last('match')).toBeDefined();
  });

  it('forgets people who cancel or close the page, and sends people back into their running match', async () => {
    const { q, made, say, arrive } = setup();
    const a = await arrive(0);
    await say(a, { t: 'cancel' }, S);
    const b = await arrive(0);
    q.closed(b);
    await q.pulse(100 * S);
    expect(made).toHaveLength(0);
    const c = await arrive(200 * S);
    await say(c, { t: 'now' }, 200 * S);
    const again = await arrive(210 * S, c.card);
    expect(c.open).toBe(false);
    expect(again.last('match')).toEqual(c.last('match'));
  });

  it('updates the cards after a match, and a returning browser gets the new one', async () => {
    const { q, say, arrive, seatOf } = setup();
    const a = await arrive(0);
    const old = a.card;
    await say(a, { t: 'now' }, 0);
    const team = Math.floor((seatOf(a) as number) / 2);
    await q.roomEvent('ROOM1', { t: 'ended', result: { places: [0, 1, 2, 3].map((t) => (t === team ? 1 : 2)), outAt: noOut }, here: [] }, 1500 * S);
    const c = await read(a);
    expect(c.games).toBe(1);
    expect(c.rating.mu).toBeGreaterThan(25);
    const back = new Browser();
    await say(back, { t: 'hello', v: '1', card: old }, 1600 * S);
    expect((await read(back)).rating).toEqual(c.rating);
  });

  it('marks a leaver, but not someone who was already out, and spares the partner', async () => {
    for (const out of [null, 100]) {
      const { q, arrive, seatOf } = setup();
      const a = await arrive(0);
      const b = await arrive(0);
      await q.pulse(QUEUE.maxWait * S);
      const seat = seatOf(b) as number;
      await q.roomEvent('ROOM1', { t: 'left', seat, quit: true }, 300 * S);
      const outAt = noOut.map((_, i) => (i === seat ? out : null));
      await q.roomEvent('ROOM1', { t: 'ended', result: { places: [4, 4, 4, 4].map((_, t) => (t === Math.floor(seat / 2) ? 4 : t === 0 ? 1 : 2)), outAt }, here: [] }, 1500 * S);
      expect((await read(b)).leavePoints).toBe(out === null ? FAIR_PLAY.leavePoints : 0);
      expect((await read(a)).leavePoints).toBe(0);
      if (out === null) expect((await read(a)).rating.mu).toBeGreaterThanOrEqual(25);
    }
  });

  it('remembers "not my partner again" and takes chat away after reports from several matches', async () => {
    const { q, made, say, arrive, seatOf } = setup();
    let card: string | undefined;
    for (let k = 0; k < FAIR_PLAY.reportsToQuiet; k++) {
      const t = k * 10_000 * S;
      const bad = await arrive(t, card);
      const good = await arrive(t);
      await q.pulse(t + QUEUE.maxWait * S);
      const code = bad.last('match')!.code;
      const seat = seatOf(bad) as number;
      await say(good, { t: 'report', code, seat }, t + 30 * S);
      await say(good, { t: 'report', code, seat }, t + 31 * S);
      await say(good, { t: 'avoid', code, seat, on: true }, t + 32 * S);
      expect((await read(good)).avoid).toEqual([(await read(bad)).id]);
      await say(good, { t: 'avoid', code, seat, on: false }, t + 33 * S);
      expect((await read(good)).avoid).toEqual([]);
      await q.roomEvent(code, { t: 'ended', result: { places: [1, 2, 3, 4], outAt: noOut }, here: [] }, t + 900 * S);
      card = bad.card;
      q.closed(bad);
      q.closed(good);
    }
    const bad = await arrive(90_000 * S, card);
    await say(bad, { t: 'now' }, 90_000 * S);
    expect(made.at(-1)!.seats.find((s) => 'token' in s)).toMatchObject({ quiet: true });
  });

  it('gives a seat back when the person never turns up, and rates only people who played', async () => {
    const { q, claims, say, arrive } = setup();
    const a = await arrive(0);
    await say(a, { t: 'now' }, 0);
    const b = await arrive(10 * S);
    expect(claims).toHaveLength(1);
    for (let t = 11; t < 60; t++) await q.pulse(t * S);
    await q.roomEvent('ROOM1', { t: 'ended', result: { places: [1, 2, 3, 4], outAt: noOut }, here: [] }, 900 * S);
    expect((await read(a)).games).toBe(1);
    expect((await read(b)).games).toBe(0);
    expect((await read(b)).leavePoints).toBe(0);
  });

  it('never mixes two versions of the game', async () => {
    const { q, made, say, arrive } = setup();
    await arrive(0);
    const old = new Browser();
    await say(old, { t: 'hello', v: '0' }, 0);
    await say(old, { t: 'queue', name: 'Old' }, 0);
    await q.pulse(QUEUE.maxWait * S);
    expect(made.map((m) => m.version).sort()).toEqual(['0', '1']);
  });

  it('survives junk', async () => {
    const { q } = setup();
    for (const text of ['', '7', 'null', '{"t":"queue"}', '{"t":"hello","card":5}', 'x'.repeat(9999)]) await q.receive(new Browser(), text, 0);
  });
});

describe('chat', () => {
  it('hides slurs and links but not harmless words', () => {
    for (const ok of ['attack here', 'assault the center', 'class act', 'cockpit', 'pass me 250', 'go mid. co op', 'therapist', 'hold e.g. here', 'дальше']) expect(cleanChat(ok)).toBe(ok);
    for (const bad of ['fuuuck', 'k y s', 'kill yourself', 'n.i.g.g.e.r']) expect(cleanChat(bad)).toMatch(/^\*+$/);
    expect(cleanChat('see www.evil.com/a now')).toBe('see [link] now');
    expect(cleanChat('a\n\n\u202eb')).toBe('a b');
    expect(cleanChat('ab '.repeat(500)).length).toBeLessThanOrEqual(CHAT.maxLength);
    expect(cleanChat(5)).toBe('');
  });

  it('stops spam, and repeating sooner', () => {
    const count = (text: (i: number) => string) => {
      const l = new ChatLimit();
      return Array.from({ length: 20 }, (_, i) => l.allow(text(i), 1)).filter(Boolean).length;
    };
    expect(count(String)).toBe(CHAT.burst);
    expect(count(() => 'gg')).toBeLessThan(CHAT.burst);
  });
});
