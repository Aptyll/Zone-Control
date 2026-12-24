import { FAIR_PLAY, type Difficulty } from '../src/config';
import { readCard, signCard, type PlayerCard } from '../src/match/card';
import { nextLeavePoints, rateMatch, walkedOut } from '../src/match/fairplay';
import { isListedName, randomName } from '../src/match/names';
import type { QueueReply, QueueRequest } from '../src/match/protocol';
import { findSeats, planMatches, secondsLeft, type OpenMatch, type Party, type QueuePlayer } from '../src/match/queue';
import { aiRating, startRating } from '../src/match/rating';
import { cleanName } from '../src/net/protocol';
import type { Guest, Link, RoomEvent } from './room';
import type { RoomDirectory } from './rooms';

/**
 * Quick match: puts strangers into rooms and keeps their skill cards up to date. Like the rooms it knows nothing about
 * sockets, timers or hosting: `now` is passed in (milliseconds), connections are `Link`s, and `pulse` is the clock.
 *
 * It keeps everything in memory and stores nothing. After a restart, waiting browsers reconnect, and running matches
 * go on in their rooms but no longer change anybody's rating.
 */

/** How long a card stays good without playing. */
const CARD_AGE = 365 * 24 * 3600;
/** Cards and finished matches are remembered this long, so that everybody gets their new card and can report. */
const REMEMBER = 2 * 3600;
/** Somebody who was sent to a computer's seat but has not turned up after this long is not coming (the room gives up a little sooner). */
const NO_SHOW = 40;
const MAX_WAITING = 2000;
const MAX_MESSAGE = 4096;

interface Visitor {
  link: Link;
  version: string;
  card: PlayerCard;
  name: string;
  party: Party | null;
  /** The room is being prepared: no longer in the queue. */
  placing: boolean;
  told: string;
}

interface Seat {
  id: string;
  person: Guest;
  /** When they were sent to a computer's seat they have not taken over yet, or null once they play. */
  sentAt: number | null;
  awaySince: number | null;
  /** Other people were still playing when this one went away. */
  leftOthers: boolean;
}

interface Running extends OpenMatch {
  version: string;
  difficulty: Difficulty;
  code: string;
  people: Map<number, Seat>;
  beganAt: number;
  endedAt: number | null;
  /** Who reported whom, so that each person counts once per match. */
  reported: Set<string>;
}

export class QuickMatch {
  private visitors = new Map<Link, Visitor>();
  private matches = new Map<string, Running>();
  /** The newest card of everybody seen lately, which beats an older one a browser might bring. */
  private cards = new Map<string, { card: PlayerCard; at: number }>();
  /** Connections whose card is still being checked. */
  private greeting = new Set<Link>();

  constructor(
    private readonly rooms: Pick<RoomDirectory, 'create' | 'claimSeat'>,
    private readonly secret: string,
    private readonly random: () => number = Math.random,
    private readonly newId: () => string = () => crypto.randomUUID(),
  ) {}

  // ------------------------------------------------------------------ connections

  /** People connected right now, waiting or not. */
  get connected(): number {
    return this.visitors.size + this.greeting.size;
  }

  async receive(link: Link, text: string, now: number): Promise<void> {
    let m: QueueRequest;
    try {
      if (text.length > MAX_MESSAGE) throw new Error('too long');
      m = JSON.parse(text) as QueueRequest;
      if (typeof m !== 'object' || m === null) throw new Error('not a message');
    } catch {
      this.closed(link);
      return link.close();
    }
    if (m.t === 'hello') return this.hello(link, m, now);
    const v = this.visitors.get(link);
    if (!v) return;
    switch (m.t) {
      case 'queue': return this.enqueue(v, m.name, m.left, now);
      case 'now':
        if (v.party) v.party.startNow = true;
        return this.match(now);
      case 'cancel':
        v.party = null;
        return;
      case 'avoid': return this.avoid(v, m, now);
      case 'report': return this.report(v, m, now);
    }
  }

  closed(link: Link, _now = 0): void {
    this.visitors.delete(link);
    this.greeting.delete(link);
  }

  private async hello(link: Link, m: QueueRequest & { t: 'hello' }, now: number): Promise<void> {
    if (this.visitors.has(link) || this.greeting.has(link)) return;
    this.greeting.add(link);
    const sent = typeof m.card === 'string' ? await readCard(m.card, this.secret, now / 1000, CARD_AGE) : null;
    if (!this.greeting.delete(link)) return; // hung up in the meantime
    const card = (sent && this.cards.get(sent.id)?.card) ?? sent ?? {
      id: this.newId(), rating: startRating(), games: 0, leavePoints: 0, avoid: [], reports: 0, quiet: 0, issued: 0,
    };
    // the same person in a second tab: the newer one counts
    for (const v of this.visitors.values()) if (v.card.id === card.id) {
      this.visitors.delete(v.link);
      this.tell(v.link, { t: 'error', why: 'taken' });
      v.link.close();
    }
    this.visitors.set(link, { link, version: String(m.v).slice(0, 64), card, name: '', party: null, placing: false, told: '' });
    await this.keep(card, now);
  }

  /** Remembers a changed card and hands it to its owner, if connected. */
  private async keep(card: PlayerCard, now: number): Promise<void> {
    card.issued = Math.floor(now / 1000);
    this.cards.set(card.id, { card, at: now });
    const text = await signCard(card, this.secret);
    for (const v of this.visitors.values()) if (v.card.id === card.id) {
      v.card = card;
      this.tell(v.link, { t: 'card', card: text });
    }
  }

  private tell(link: Link, m: QueueReply): void {
    link.send(JSON.stringify(m));
  }

  // ------------------------------------------------------------------ the queue

  private async enqueue(v: Visitor, name: unknown, left: unknown, now: number): Promise<void> {
    // strangers only see names from our own list, so nobody can put an insult there
    v.name = isListedName(cleanName(name)) ? cleanName(name) : randomName(this.random);
    if (v.party || v.placing) return;
    // still in a match: back there instead of into a second one
    for (const m of this.matches.values()) {
      if (m.endedAt !== null || m.code === left) continue;
      for (const s of m.people.values()) if (s.id === v.card.id) return this.tell(v.link, { t: 'match', code: m.code, token: s.person.token });
    }
    if (this.waiting().length >= MAX_WAITING) return this.tell(v.link, { t: 'error', why: 'full' });
    const { id, rating, games, leavePoints, avoid } = v.card;
    v.party = { players: [{ id, rating, games, leavePoints, avoid } satisfies QueuePlayer], since: now / 1000 };
    return this.match(now);
  }

  private waiting(): Visitor[] {
    return [...this.visitors.values()].filter((v) => v.party);
  }

  /** Call about once a second. */
  async pulse(now: number): Promise<void> {
    for (const [id, c] of this.cards) if (now - c.at > REMEMBER * 1000 && ![...this.visitors.values()].some((v) => v.card.id === id)) this.cards.delete(id);
    for (const [code, m] of this.matches) if (m.endedAt !== null && now - m.endedAt > REMEMBER * 1000) this.matches.delete(code);
    for (const m of this.matches.values()) for (const [seat, s] of m.people) if (s.sentAt !== null && now - s.sentAt > NO_SHOW * 1000) {
      m.people.delete(seat);
      m.seats[seat] = { ai: m.difficulty };
      m.parties = m.parties.filter((p) => !p.players.some((q) => q.id === s.id));
    }
    await this.match(now);
    const waiting = this.waiting();
    const playing = [...this.matches.values()].reduce((n, m) => n + (m.endedAt === null ? [...m.people.values()].filter((s) => s.awaySince === null && s.sentAt === null).length : 0), 0);
    for (const v of waiting) {
      const m: QueueReply = { t: 'waiting', left: secondsLeft(v.party!, now / 1000), waiting: waiting.length, playing };
      const text = JSON.stringify(m);
      if (text !== v.told) v.link.send(v.told = text);
    }
  }

  private async match(now: number): Promise<void> {
    const t = now / 1000;
    const jobs: Array<Promise<void>> = [];
    const open = [...this.matches.values()].filter((m) => m.endedAt === null);
    for (const v of this.waiting()) {
      const got = findSeats(v.party!, open.filter((m) => m.version === v.version && ![...m.people.values()].some((s) => s.id === v.card.id)), t);
      if (!got) continue;
      // taken before the room answers, so that nobody else is sent to the same seat
      const m = got.match as Running;
      m.seats[got.seats[0]] = { id: v.card.id };
      m.parties.push(v.party!);
      jobs.push(this.claim(v, m, got.seats[0], now));
    }
    // everybody in a match runs the same version of the game, so a page that was opened before an update meets only its like
    const left = this.waiting();
    for (const version of new Set(left.map((v) => v.version))) {
      const alike = left.filter((v) => v.version === version);
      for (const plan of planMatches(alike.map((v) => v.party!), t, this.random)) {
        jobs.push(this.open(plan, version, alike.filter((v) => plan.parties.includes(v.party!)), now));
      }
    }
    await Promise.all(jobs);
  }

  private person(v: Visitor): Guest {
    return { name: v.name, token: this.newId(), ...(v.card.quiet > 0 ? { quiet: true } : {}) };
  }

  /** Out of the queue while the room is prepared; returns how to go back in with the same waiting time. */
  private hold(v: Visitor): () => void {
    const party = v.party!;
    v.party = null;
    v.placing = true;
    return () => {
      v.placing = false;
      v.party = party;
    };
  }

  private async claim(v: Visitor, m: Running, seat: number, now: number): Promise<void> {
    const party = v.party!;
    const back = this.hold(v);
    const person = this.person(v);
    const ok = await this.rooms.claimSeat(m.code, seat, person).catch(() => false);
    if (!ok) {
      // the room knows better: this match takes nobody else
      m.parties = m.parties.filter((p) => p !== party);
      m.startedAt = -Infinity;
      return back();
    }
    v.placing = false;
    m.people.set(seat, { id: v.card.id, person, sentAt: now, awaySince: null, leftOthers: false });
    this.tell(v.link, { t: 'match', code: m.code, token: person.token });
  }

  private async open(plan: ReturnType<typeof planMatches>[number], version: string, people: Visitor[], now: number): Promise<void> {
    const backs = people.map((v) => this.hold(v));
    const seats = new Map<number, { v: Visitor; person: Guest }>();
    const list = plan.seats.map((s, i) => {
      if ('ai' in s) return s;
      const v = people.find((q) => q.card.id === s.id)!;
      const person = this.person(v);
      seats.set(i, { v, person });
      return person;
    });
    // a computer that takes over later plays like the ones already there
    const difficulty = (plan.seats.find((s) => 'ai' in s && s.ai !== 'easy') as { ai: Difficulty } | undefined)?.ai ?? 'normal';
    let code: string;
    try {
      code = await this.rooms.create({ mode: plan.mode, version, difficulty, seats: list });
    } catch (err) {
      console.error('quick match could not open a room', err);
      return backs.forEach((back) => back());
    }
    const m: Running = {
      ...plan, code, version, difficulty, startedAt: now / 1000, beganAt: now, endedAt: null, reported: new Set(),
      people: new Map([...seats].map(([i, { v, person }]) => [i, { id: v.card.id, person, sentAt: null, awaySince: null, leftOthers: false }])),
    };
    this.matches.set(code, m);
    for (const { v, person } of seats.values()) {
      v.placing = false;
      this.tell(v.link, { t: 'match', code, token: person.token });
    }
  }

  // ------------------------------------------------------------------ during and after a match

  async roomEvent(code: string, e: RoomEvent, now: number): Promise<void> {
    const m = this.matches.get(code);
    if (!m || m.endedAt !== null) return;
    const seat = 'seat' in e ? m.people.get(e.seat) : undefined;
    switch (e.t) {
      case 'started':
        m.beganAt = now;
        m.startedAt = now / 1000;
        return;
      case 'left':
        if (!seat) return;
        seat.awaySince = now;
        seat.leftOthers = [...m.people.values()].some((s) => s !== seat && s.awaySince === null);
        return;
      case 'claimed':
        if (seat) seat.sentAt = null;
        return;
      case 'returned':
        if (seat) seat.awaySince = null;
        return;
      case 'closed':
        // nobody stayed to the end: no result, but walking out on others still counts
        m.endedAt = now;
        return this.finish(m, false, null, [], now);
      case 'ended':
        m.endedAt = now;
        return this.finish(m, true, e.result?.places ?? null, e.result?.outAt ?? [], now);
    }
  }

  private async finish(m: Running, toTheEnd: boolean, places: number[] | null, outAt: Array<number | null>, now: number): Promise<void> {
    const left = new Map([...m.people].map(([i, s]) => {
      const out = outAt[i];
      const over = typeof out === 'number' ? m.beganAt / 1000 + out : now / 1000;
      return [i, walkedOut(s.awaySince === null ? null : s.awaySince / 1000, over, s.leftOthers)];
    }));
    const cards = new Map([...m.people].flatMap(([i, s]) => {
      const c = s.sentAt === null && this.cards.get(s.id)?.card;
      return c ? [[i, c] as const] : [];
    }));
    const teamSize = m.seats.length / (places?.length || 1);
    const rated = places && Number.isInteger(teamSize) ? rateMatch(places.map((place, t) => ({
      place,
      members: Array.from({ length: teamSize }, (_, k) => {
        const i = t * teamSize + k;
        const s = m.seats[i];
        return { rating: cards.get(i)?.rating ?? ('ai' in s ? aiRating(s.ai) : startRating()), left: left.get(i) ?? false };
      }),
    }))).flat() : null;
    for (const [i, { id }] of cards) {
      const gone = left.get(i)!;
      const finished = toTheEnd && !gone;
      const c = this.cards.get(id)!.card; // fresh: a report may have come in meanwhile
      await this.keep({
        ...c,
        rating: rated?.[i] ?? c.rating,
        games: c.games + (finished ? 1 : 0),
        leavePoints: finished || gone ? nextLeavePoints(c.leavePoints, gone) : c.leavePoints,
        quiet: finished ? Math.max(0, c.quiet - 1) : c.quiet,
      }, now);
    }
  }

  /** The person in this seat, if `v` was in the same match. */
  private met(v: Visitor, code: unknown, seat: unknown): { m: Running; other: Seat } | null {
    const m = this.matches.get(String(code));
    const other = m?.people.get(Number(seat));
    if (!m || !other || other.id === v.card.id || ![...m.people.values()].some((s) => s.id === v.card.id)) return null;
    return { m, other };
  }

  private async avoid(v: Visitor, r: { code: string; seat: number; on: boolean }, now: number): Promise<void> {
    const found = this.met(v, r.code, r.seat);
    if (!found) return;
    const rest = v.card.avoid.filter((id) => id !== found.other.id);
    await this.keep({ ...v.card, avoid: r.on ? [...rest, found.other.id].slice(-FAIR_PLAY.maxAvoid) : rest }, now);
  }

  /** Counts once per match however many people press it, so a group of friends cannot silence somebody in one go. */
  private async report(v: Visitor, r: { code: string; seat: number }, now: number): Promise<void> {
    const found = this.met(v, r.code, r.seat);
    if (!found || found.m.reported.has(found.other.id)) return;
    found.m.reported.add(found.other.id);
    const card = this.cards.get(found.other.id)?.card;
    if (!card) return;
    const reports = card.reports + 1;
    const enough = reports >= FAIR_PLAY.reportsToQuiet;
    await this.keep({ ...card, reports: enough ? 0 : reports, quiet: enough ? FAIR_PLAY.quietMatches : card.quiet }, now);
  }
}
