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
  /** Nobody asked: the partner's soldiers are on their way there. */
  implied: boolean;
  /** The tick it is given up. */
  until: number;
  /** On the way with enough soldiers, and arrived. */
  started: boolean;
  there: boolean;
  /** The fight close to the place where it helps now, and the tick it goes back when it sees no more of it. */
  fight: { x: number; y: number; until: number } | null;
  /** Its own strength at the best moment of the attack. */
  best: number;
  /** The tick it stops trying to join the partner's army first. */
  meetUntil: number;
  /** Answers already given, so each is heard once. */
  said: Set<string>;
}

/** Where the army goes for the partner now. `at` is the place the partner meant, and `struct` the bunker to attack there, or -1 when there is none. */
interface Plan {
  x: number;
  y: number;
  struct: number;
  at: { x: number; y: number };
}

/** An enemy bunker that a player knows about. A negative id stands for a start corner nobody has looked at yet. */
export interface Known {
  id: number;
  x: number;
  y: number;
}

/**
 * The enemy bunker that a good part of a player's soldiers walks to or fights at, or null. This is how a partner sees
 * an attack without being told: the computer goes along, and the player reads it at the top left (src/team/activity.ts).
 */
export function attackOf(w: World, player: number, soldiers: readonly Unit[], bunkers: () => readonly Known[]): Known | null {
  const need = Math.max(AI_PARTNER.joinFrom, soldiers.length * AI_PARTNER.joinShare);
  if (soldiers.length < need) return null;
  const known = bunkers();
  const ours = w.structures.filter((b) => b.alive && b.type === ST.Bunker && w.allied(b.owner, player));
  const count = new Map<Known, number>();
  for (const u of soldiers) {
    const walking = u.order === Order.Move || u.order === Order.AttackMove;
    const x = walking ? u.goalX : u.x;
    const y = walking ? u.goalY : u.y;
    let to: Known | null = null;
    let near = Math.min(AI_PARTNER.joinRadius, ...ours.map((b) => hypot(b.x - x, b.y - y)));
    for (const b of known) {
      const d = u.order === Order.AttackStruct && u.target === b.id ? 0 : hypot(b.x - x, b.y - y);
      if (d >= near) continue;
      near = d;
      to = b;
    }
    if (to) count.set(to, (count.get(to) ?? 0) + 1);
  }
  let best: Known | null = null;
  for (const [b, n] of count) if (n >= need && (!best || n > count.get(best)!)) best = b;
  return best;
}

/** How things stand for the computer player in this decision. Strength is counted in Troopers. */
export interface Situation {
  mode: 'gather' | 'attack' | 'retreat' | 'defend';
  army: readonly Unit[];
  /** Middle of the army. */
  x: number;
  y: number;
  target: Known | null;
  /** The enemy bunkers it knows about. */
  bunkers(): readonly Known[];
  /** The bunker in most danger, its own or a partner's, how strong the attackers are, and whether soldiers are sent there. */
  threatened: Structure | null;
  threat: number;
  helping: boolean;
  strength: number;
  /** Where to help the partner in a fight close to a place, or null. `now` is where the army helps already. The place itself when it is needed there more. */
  fight(place: { x: number; y: number }, now: { x: number; y: number } | null): { x: number; y: number } | null;
  /** The enemies it can see, and how strong a number of units is within a radius of a spot. */
  enemies: readonly Unit[];
  worth(units: readonly Unit[], x: number, y: number, radius: number): number;
}

/**
 * How a computer player works with a person on its team, like StarCraft II's computer allies: it goes where a signal
 * asks it to, and signals its own attacks, its trouble and its help. Among computers it stays silent and changes nothing:
 * those only tell each other where they attack (AIController.call).
 */
export class Teamwork {
  request: Request | null = null;
  private heard = -1;
  /** It pulls back at the next decision: the partner asked it to, or the attack is lost. */
  private recall: 'asked' | 'lost' | null = null;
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
      this.recall = 'asked';
      return true;
    }
    const { kind, x, y, struct } = news;
    const time = kind === 'attack' ? AI_PARTNER.attackFor : AI_PARTNER.travelFor;
    this.request = { kind, x, y, struct, implied: false, until: w.tick + time * SIM_HZ, started: false, there: false, fight: null, best: 0, meetUntil: Infinity, said: new Set() };
    this.restUntil = 0;
    return true;
  }

  /** Sees that the partner attacks a bunker and goes along, without a word from them. A request they did make goes first. */
  private follow(w: World, s: Situation): void {
    const r = this.request;
    if ((r && !r.implied) || this.resting(w)) return;
    if (!r && s.army.filter((u) => u.type !== UT.Howitzer).length < AI_PARTNER.minArmy) return;
    const going = attackOf(w, this.player, this.friends(w).filter((u) => u.type !== UT.Howitzer), () => s.bunkers());
    if (!going) return;
    const until = w.tick + AI_PARTNER.joinHold * SIM_HZ;
    if (r && hypot(r.x - going.x, r.y - going.y) < AI_PARTNER.thereRadius / 2) {
      r.until = Math.max(r.until, until);
      return;
    }
    // it does not walk out of an attack of its own that is already being fought
    if (!r && s.mode === 'attack' && s.target && hypot(s.x - s.target.x, s.y - s.target.y) < AI_RADIUS.enemies && s.worth(s.enemies, s.target.x, s.target.y, AI_RADIUS.enemies) > 0) return;
    this.request = { kind: 'attack', x: going.x, y: going.y, struct: Math.max(-1, going.id), implied: true, until, started: false, there: false, fight: null, best: 0, meetUntil: Infinity, said: new Set() };
  }

  /** Whether it was asked to defend a place this close. */
  guards(b: { x: number; y: number }): boolean {
    const r = this.request;
    return r !== null && r.kind !== 'attack' && hypot(b.x - r.x, b.y - r.y) <= AI_PARTNER.helpRadius;
  }

  /** True once when it has to pull back: the partner asked for that, or their attack together is lost. */
  recalled(w: World): boolean {
    if (!this.recall) return false;
    if (this.recall === 'asked') w.events.push({ t: 'say', from: this.player, line: 'pullingBack' });
    this.recall = null;
    this.committed = false;
    this.restUntil = w.tick + AI_PARTNER.restAfter * SIM_HZ;
    return true;
  }

  /** It pulled back a moment ago, so it starts no attack by itself. */
  resting(w: World): boolean {
    return w.tick < this.restUntil;
  }

  /** Their attack is lost: it goes home and says so. */
  private giveUp(w: World, s: Situation): void {
    this.request = null;
    this.recall = 'lost';
    this.tell(w, 'retreat', s.x, s.y);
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
    this.follow(w, s);
    const r = this.request;
    if (!r) return null;
    const about = r.struct >= 0 ? w.structById(r.struct) : undefined;
    if (w.tick >= r.until || (about && !about.alive) || s.mode === 'retreat') {
      this.request = null;
      if (s.mode === 'retreat' && r.started) this.restUntil = w.tick + AI_PARTNER.restAfter * SIM_HZ;
      return null;
    }
    const enemies = s.worth(s.enemies, r.x, r.y, AI_RADIUS.threat);
    // its own bunker comes first, unless the place it is called to is in more trouble
    const trouble = s.mode === 'defend' && s.threatened?.owner === this.player && s.threatened.id !== r.struct;
    if (trouble && (r.kind === 'attack' || enemies <= s.threat)) {
      this.answer(w, r, 'busy');
      return null;
    }
    // to defend a place is also to help the partner in a fight close to it. Then the army goes back
    if (r.kind !== 'attack') {
      const fight = s.fight(r, r.fight);
      if (fight === r || (!fight && r.fight && w.tick >= r.fight.until)) r.fight = null;
      else if (fight) r.fight = { x: fight.x, y: fight.y, until: w.tick + AI_PARTNER.helpHold * SIM_HZ };
    }
    const to = r.fight ?? r;
    const soldiers = s.army.filter((u) => u.type !== UT.Howitzer);
    const close = soldiers.filter((u) => hypot(u.x - to.x, u.y - to.y) < AI_PARTNER.thereRadius).length;
    if (!r.there && close > 0 && close >= soldiers.length * AI_PARTNER.thereShare) {
      r.there = true;
      if (r.kind !== 'attack') r.until = w.tick + (r.kind === 'defend' ? AI_PARTNER.defendFor : AI_PARTNER.lookFor) * SIM_HZ;
    }
    if (r.kind !== 'attack') {
      if (r.there && (r.fight || enemies > 1)) r.until = Math.max(r.until, w.tick + AI_PARTNER.calm * SIM_HZ);
      this.answer(w, r, 'going');
      return { x: to.x, y: to.y, struct: -1, at: r };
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
      if (r.started) this.giveUp(w, s);
      else this.answer(w, r, 'gathering');
      return null;
    }
    r.started = true;
    r.best = Math.max(r.best, s.strength);
    if (s.strength < r.best * AI_PARTNER.lostArmy && this.beaten(w, r, s)) {
      this.giveUp(w, s);
      return null;
    }
    if (r.implied && r.there && s.strength > enemies) r.until = Math.max(r.until, w.tick + AI_PARTNER.joinHold * SIM_HZ); // it is winning: finish the bunker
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

  /** Whether the enemies near the target are too strong for what both partners have there. */
  private beaten(w: World, r: Request, s: Situation): boolean {
    let n = 0;
    let x = 0;
    let y = 0;
    for (const e of s.enemies) {
      if (hypot(e.x - r.x, e.y - r.y) > AI_PARTNER.fightRadius * 1.5) continue;
      n++;
      x += e.x;
      y += e.y;
    }
    if (!n) return false;
    x /= n;
    y /= n;
    const mine = s.worth(s.army, x, y, AI_PARTNER.fightRadius);
    const both = mine + s.worth(this.friends(w), x, y, AI_PARTNER.fightRadius);
    return both < s.worth(s.enemies, x, y, AI_PARTNER.fightRadius) * (mine < AI_PARTNER.minArmy ? AI_PARTNER.handful : AI_PARTNER.lostFight);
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
    if (kind !== 'retreat' && w.tick - this.lastTalk < AI_PARTNER.talkGap * SIM_HZ) return false;
    if (w.tick - (this.lastSaid.get(kind) ?? -Infinity) < AI_PARTNER.sayAgain[kind] * SIM_HZ) return false;
    this.lastTalk = w.tick;
    this.lastSaid.set(kind, w.tick);
    w.issue({ t: 'signal', player: this.player, kind, x, y });
    return true;
  }

  private answer(w: World, r: Request, line: 'going' | 'gathering' | 'busy'): void {
    if (r.said.has(line)) return;
    r.said.add(line);
    if (r.implied) {
      // nobody asked, so it makes no excuses, and says nothing when it is there already
      if (line === 'going' && !r.there) this.tell(w, 'going', r.x, r.y);
      return;
    }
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
