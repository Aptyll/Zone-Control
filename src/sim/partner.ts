import { AI_PARTNER, AI_RADIUS, SIM_HZ, ST, UT } from '../config';
import { Order, type Signal, type SignalKind, type Structure, type Unit } from './entities';
import { hypot } from './exact';
import type { World } from './world';

/** What a person asked for, until it is done or takes too long. */
interface Request {
  kind: 'attack' | 'defend' | 'look';
  x: number;
  y: number;
  /** The building it is about, or -1. */
  struct: number;
  /** The tick it is given up. */
  until: number;
  /** On the way with enough soldiers, and arrived. */
  started: boolean;
  there: boolean;
  /** The tick it stops trying to join the partner's army first. */
  meetUntil: number;
  /** Answers already given, so each is heard once. */
  said: Set<string>;
}

/** Where the army goes for the partner now. `struct` is the bunker to attack at `at`, or -1 when there is none. */
interface Plan {
  x: number;
  y: number;
  struct: number;
  at: { x: number; y: number };
}

/** How things stand for the computer player in this decision. Strength is counted in Troopers. */
export interface Situation {
  mode: 'gather' | 'attack' | 'retreat' | 'defend';
  army: readonly Unit[];
  /** Middle of the army. */
  x: number;
  y: number;
  target: { x: number; y: number; id: number } | null;
  /** The bunker in most danger, its own or a partner's, how strong the attackers are, and whether soldiers are sent there. */
  threatened: Structure | null;
  threat: number;
  helping: boolean;
  strength: number;
  /** How strong the enemies are that can be seen around a spot. */
  enemiesAt(x: number, y: number): number;
}

/**
 * How a computer player works with a person on its team, like StarCraft II's computer allies: it goes where a signal
 * asks it to, and signals its own attacks, its trouble and its help. Among computers it stays silent and changes nothing.
 */
export class Teamwork {
  request: Request | null = null;
  private heard = -1;
  private recall = false;
  private restUntil = 0;
  private lastTalk = -Infinity;
  private readonly lastSaid = new Map<SignalKind, number>();
  /** The bunker it last said it would attack. */
  private announced = -1;
  /** On an attack the partner knows about. Turning back from that is worth a word. */
  private committed = false;

  constructor(private readonly player: number) {}

  private person(w: World): number {
    return w.partners(this.player).find((p) => !p.isAI)?.id ?? -1;
  }

  /** Hears what a person on the team wants. True when there is something new, so the answer does not wait for the next decision. */
  listen(w: World): boolean {
    let news: Signal | null = null;
    for (const s of w.signals) {
      if (s.id <= this.heard) continue;
      if (w.tick - s.tick < AI_PARTNER.answerAfter * SIM_HZ) break;
      this.heard = s.id;
      if (s.from !== this.player && w.allied(s.from, this.player) && !w.players[s.from].isAI && w.tick - s.tick < AI_PARTNER.stale * SIM_HZ) news = s;
    }
    if (!news || news.kind === 'going') return false;
    if (news.kind === 'retreat') {
      this.request = null;
      this.recall = true;
      return true;
    }
    const { kind, x, y, struct } = news;
    const time = kind === 'attack' ? AI_PARTNER.attackFor : AI_PARTNER.travelFor;
    this.request = { kind, x, y, struct, until: w.tick + time * SIM_HZ, started: false, there: false, meetUntil: Infinity, said: new Set() };
    this.restUntil = 0;
    return true;
  }

  /** True once after the partner asked it to pull back. */
  recalled(w: World): boolean {
    if (!this.recall) return false;
    this.recall = false;
    this.committed = false;
    this.restUntil = w.tick + AI_PARTNER.restAfter * SIM_HZ;
    w.events.push({ t: 'say', from: this.player, line: 'pullingBack' });
    return true;
  }

  /** The partner asked it to pull back a moment ago, so it starts no attack by itself. */
  resting(w: World): boolean {
    return w.tick < this.restUntil;
  }

  /** The soldiers of a person on the team. They count when the computer decides whether a fight can be won. */
  friends(w: World): Unit[] {
    const person = this.person(w);
    const out: Unit[] = [];
    if (person >= 0) for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (u.alive && u.owner === person && u.inside < 0 && u.type !== UT.Builder) out.push(u);
    }
    return out;
  }

  /** Where the army should go for the partner right now, or null when nothing was asked or its own plan comes first. */
  plan(w: World, s: Situation): Plan | null {
    const r = this.request;
    if (!r) return null;
    const about = r.struct >= 0 ? w.structById(r.struct) : undefined;
    if (w.tick >= r.until || (about && !about.alive) || s.mode === 'retreat') {
      this.request = null;
      return null;
    }
    const enemies = s.enemiesAt(r.x, r.y);
    // its own bunker comes first, unless the place it is called to is in more trouble
    const trouble = s.mode === 'defend' && s.threatened?.owner === this.player && s.threatened.id !== r.struct;
    if (trouble && (r.kind === 'attack' || enemies <= s.threat)) {
      this.answer(w, r, 'busy');
      return null;
    }
    const soldiers = s.army.filter((u) => u.type !== UT.Howitzer);
    const close = soldiers.filter((u) => hypot(u.x - r.x, u.y - r.y) < AI_PARTNER.thereRadius).length;
    if (!r.there && close > 0 && close >= soldiers.length * AI_PARTNER.thereShare) {
      r.there = true;
      if (r.kind !== 'attack') r.until = w.tick + (r.kind === 'defend' ? AI_PARTNER.defendFor : AI_PARTNER.lookFor) * SIM_HZ;
    }
    if (r.kind !== 'attack') {
      if (r.there && enemies > 1) r.until = Math.max(r.until, w.tick + AI_PARTNER.calm * SIM_HZ);
      this.answer(w, r, 'going');
      return { x: r.x, y: r.y, struct: -1, at: r };
    }
    if (r.struct < 0) {
      // the spot was only a rough hint: take the bunker next to it, or be done when nothing is left there
      const b = this.bunkerNear(w, r.x, r.y);
      if (b) Object.assign(r, { x: b.x, y: b.y, struct: b.id });
      else if (r.there && enemies < 1) {
        this.request = null;
        return null;
      }
    }
    const partner = this.onTheWay(w, r);
    if (soldiers.length < AI_PARTNER.minArmy && partner.soldiers < AI_PARTNER.minArmy) {
      if (r.started) {
        this.request = null; // it was tried
        this.tell(w, 'retreat', s.x, s.y);
      } else this.answer(w, r, 'gathering');
      return null;
    }
    r.started = true;
    this.answer(w, r, 'going');
    const gap = hypot(partner.x - s.x, partner.y - s.y);
    const toGo = partner.distance - AI_PARTNER.meetBefore;
    const level = partner.distance > hypot(s.x - r.x, s.y - r.y) - AI_PARTNER.meetGap; // not hopelessly behind them
    if (!r.there && partner.soldiers >= AI_PARTNER.minArmy && toGo > 0 && gap > AI_PARTNER.meetGap && level && w.tick < r.meetUntil) {
      r.meetUntil = Math.min(r.meetUntil, w.tick + AI_PARTNER.meetFor * SIM_HZ);
      // both walk about as fast, so they meet half the gap further along the partner's way
      const k = Math.min(toGo, gap / 2) / partner.distance;
      return { x: partner.x + (r.x - partner.x) * k, y: partner.y + (r.y - partner.y) * k, struct: r.struct, at: r };
    }
    return { x: r.x, y: r.y, struct: r.struct, at: r };
  }

  /** Signals what the computer is doing on its own account. */
  report(w: World, s: Situation): void {
    const person = this.person(w);
    if (person < 0) return;
    const { threatened: site, target } = s;
    if (s.mode === 'retreat') {
      if (this.committed) this.tell(w, 'retreat', s.x, s.y);
    } else if (site && site.owner === this.player && s.threat > s.strength * AI_PARTNER.helpAt) {
      this.tell(w, 'defend', site.x, site.y);
    } else if (this.request) {
      // already answered
    } else if (site && site.owner === person && s.helping) {
      this.tell(w, 'going', site.x, site.y);
    } else if (s.mode === 'attack' && target && target.id !== this.announced && hypot(s.x - target.x, s.y - target.y) > AI_PARTNER.announceFrom) {
      if (this.tell(w, 'attack', target.x, target.y)) this.announced = target.id;
    }
    this.committed = this.request !== null || (s.mode === 'attack' && target !== null && target.id === this.announced);
  }

  private tell(w: World, kind: SignalKind, x: number, y: number): boolean {
    if (w.tick - this.lastTalk < AI_PARTNER.talkGap * SIM_HZ) return false;
    if (w.tick - (this.lastSaid.get(kind) ?? -Infinity) < AI_PARTNER.sayAgain[kind] * SIM_HZ) return false;
    this.lastTalk = w.tick;
    this.lastSaid.set(kind, w.tick);
    w.issue({ t: 'signal', player: this.player, kind, x, y });
    return true;
  }

  private answer(w: World, r: Request, line: 'going' | 'gathering' | 'busy'): void {
    if (r.said.has(line)) return;
    r.said.add(line);
    this.lastTalk = w.tick;
    if (line === 'going') w.issue({ t: 'signal', player: this.player, kind: 'going', x: r.x, y: r.y });
    else w.events.push({ t: 'say', from: this.player, line });
  }

  /** The partner's soldiers that are going to the target or already there: how many, their middle, and how far that is from the target. */
  private onTheWay(w: World, r: Request): { soldiers: number; x: number; y: number; distance: number } {
    let soldiers = 0;
    let x = 0;
    let y = 0;
    for (const u of this.friends(w)) {
      if (u.type === UT.Howitzer) continue;
      const moving = (u.order === Order.Move || u.order === Order.AttackMove) && hypot(u.goalX - r.x, u.goalY - r.y) < AI_RADIUS.enemies;
      const attacking = u.order === Order.AttackStruct && u.target === r.struct;
      if (!moving && !attacking && hypot(u.x - r.x, u.y - r.y) > AI_RADIUS.enemies) continue;
      soldiers++;
      x += u.x;
      y += u.y;
    }
    if (!soldiers) return { soldiers, x: r.x, y: r.y, distance: 0 };
    x /= soldiers;
    y /= soldiers;
    return { soldiers, x, y, distance: hypot(x - r.x, y - r.y) };
  }

  private bunkerNear(w: World, x: number, y: number): Structure | null {
    let best: Structure | null = null;
    let near = AI_RADIUS.threat;
    for (const b of w.structures) {
      if (!b.alive || b.type !== ST.Bunker || w.allied(b.owner, this.player) || !w.structVisibilityFor(this.player, b)) continue;
      const d = hypot(b.x - x, b.y - y);
      if (d < near) {
        near = d;
        best = b;
      }
    }
    return best;
  }
}
