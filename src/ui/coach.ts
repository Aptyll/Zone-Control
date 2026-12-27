import { AI_TURRET, COACH, SIM_HZ, ST, STRENGTH, STRUCT_ORDERS, STRUCT_STATS, TIPS, UNIT_STATS, UT, type StructType, type UnitType } from '../config';
import { ALT, buildKey } from '../settings/keys';
import { Order, type SimEvent, type Structure, type Unit } from '../sim/entities';
import type { World } from '../sim/world';
import { fmtTime, number, shortName } from './format';
import { markRead, timesRead } from './learned';
import { worth, type Soldier } from './strength';
import type { Subject } from './tips';

const UNIT_UPGRADES = ['weapons', 'armor', 'range', 'regen', 'speed'];
const levels = (w: World, player: number) => UNIT_UPGRADES.reduce((n, id) => n + w.players[player].level(id), 0);
const isSoldier = (type: number) => type !== UT.Builder && type !== UT.Howitzer;

/** Soldiers of one player and kind in a fight. `firing`: seconds spent shooting, so ten soldiers for five seconds are 50. */
interface Kind {
  one: Soldier;
  firing: number;
}

interface Fight {
  start: number;
  last: number;
  /** Follows the shots. */
  x: number;
  y: number;
  ours: Map<string, Kind>;
  foes: Map<string, Kind>;
  /** Each of the player's own soldiers, from when it had an enemy there until it died. Not everybody has room to shoot. */
  mine: Map<string, { from: number; to: number }>;
  /** The player's own soldiers that died, and how. */
  lost: number;
  walking: number;
  /** Died while ordered to shoot a building and nothing else. */
  onBuilding: number;
  byNuke: number;
  nukeOwner: number;
  byTurret: number;
  turretOwner: number;
  byHowitzer: number;
  howitzerOwner: number;
  /** Everybody that died on the player's side, and the enemies that side killed. */
  sideLost: number;
  kills: number;
}

/** Why a fight was lost. Each is said a few times in a match at most. */
type Cause = 'nuke' | 'ownNuke' | 'walking' | 'onBuilding' | 'turret' | 'howitzer' | 'teams' | 'home' | 'late' | 'bunker' | 'small' | 'alone' | 'few' | 'kind' | 'elite' | 'upgrades' | 'even';
/** `by` is only given when it is somebody else than the enemies that fired the most. */
type Why = [cause: Cause, advice: Advice, by?: Culprit];
/** What to do, and what to wait for first. */
interface Advice { text: string; goal?: Goal }

/** What there has to be enough of. */
export interface Need { of: 'soldiers' | 'minerals'; need: number }
/**
 * What the player was told to wait for. Once it is there, `then` says what to press, with a picture of what that is about. `tip`
 * is the calm tip that would say the same. Soldiers have only one use: a tip knows where to send them.
 */
export type Goal = Need & ({ of: 'soldiers' } | { of: 'minerals'; about: Subject; then: string; tip?: string });

/** Who did it or who helps, for the picture beside the words: a kind of soldier, a building or a nuke. */
export type Culprit = { owner: number } & ({ unit: UnitType } | { struct: StructType } | { nuke: true });
export interface Loss {
  /** Name of the reason, the same for every fight that was lost for it. */
  why: string;
  /** What the tip says. */
  text: string;
  goal?: Goal;
  /** Nobody is shown when the player did not see who it was. */
  by: Culprit | null;
  /** The army is gone, but it took as many with it: no trouble. */
  fair: boolean;
  /** It helps in this very fight, or in one that is going on. */
  now: boolean;
  /** What a player does who follows it, as the tips call it. */
  follow?: string;
}

/** These help right away. All others are about the next attack, or about what to buy. */
const RIGHT_NOW: ReadonlySet<Cause> = new Set(['nuke', 'ownNuke', 'walking', 'onBuilding', 'turret', 'howitzer', 'teams', 'home', 'alone']);

/** What the player does next when they follow it. The others ask to wait for something, or to stay away. */
const FOLLOWED: Partial<Record<Cause, string>> = { walking: 'attack', onBuilding: 'attack', alone: 'signal', home: 'turret', upgrades: 'upgrade', elite: 'elite' };

/** What to do next as the heading, and one line about what happened. Most people read only the heading in a fight, so it is never about the past. */
const tell = (now: string, why: string, goal?: Goal): Advice => ({ text: `<strong>${now}</strong> ${why}`, goal });

/** Has the minerals for this building, and everything else it needs. */
export const affords = (w: World, player: number, type: StructType): boolean => w.players[player].minerals >= STRUCT_STATS[type].cost && !w.requirementError(player, type);

const sum = (kinds: Iterable<Kind>) => { let n = 0; for (const k of kinds) n += k.firing; return n; };
/** Who did which part of the shooting, the most first: players, or what `of` makes of them. */
const shares = (kinds: Map<string, Kind>, of: (player: number) => number): Array<[number, number]> => {
  const parts = new Map<number, number>();
  for (const k of kinds.values()) parts.set(of(k.one.owner), (parts.get(of(k.one.owner)) ?? 0) + k.firing);
  const all = sum(kinds.values()) || 1;
  return parts.size ? [...parts].map(([id, n]): [number, number] => [id, n / all]).sort((a, b) => b[1] - a[1]) : [[-1, 0]];
};

/**
 * Watches the player's fights and explains a bad one in a sentence: why did I just lose all those soldiers?
 * What decides a fight is how many soldiers shoot at the same time and how good each of them is, so it counts exactly
 * that, from the shots (docs/design/balance-testing.md). It only uses what the player could see. No DOM, so it runs in tests.
 */
export class FightWatch {
  private fights: Fight[] = [];
  private quietUntil = 0;
  private said = new Map<Cause, number>();
  private nukeTick = -1;
  private nukeOwner = -1;
  /** What fired the latest shot that landed. The deaths it causes follow it in the same step. */
  private shooter: 'soldier' | 'turret' | 'howitzer' = 'soldier';
  /** Armies lost in a row, nukes aside. An enemy bunker that falls to the player's side starts the count again. */
  setbacks = 0;

  constructor(private me: number, private name: (player: number) => string) {}

  onEvent(ev: SimEvent, w: World): void {
    if (ev.t === 'hit') this.onHit(ev, w);
    else if (ev.t === 'death') this.onDeath(ev, w);
    else if (ev.t === 'nukeBlast') {
      // the deaths a blast causes follow it in the same step
      this.nukeTick = w.tick;
      this.nukeOwner = ev.owner;
    } else if (ev.t === 'structDeath' && ev.type === ST.Bunker && ev.killer >= 0 && w.allied(ev.killer, this.me) && !w.allied(ev.owner, this.me)) this.setbacks = 0;
  }

  private onHit(ev: Extract<SimEvent, { t: 'hit' }>, w: World): void {
    this.shooter = ev.turret ? 'turret' : ev.type === UT.Howitzer ? 'howitzer' : 'soldier';
    // only shots of soldiers at soldiers count from here on
    if (ev.struct || ev.target < 0 || ev.unit < 0) return;
    const from = w.units[ev.unit];
    const to = w.units[ev.target];
    if (!isSoldier(from.type) || !isSoldier(to.type) || w.allied(from.owner, to.owner)) return;
    const ours = w.allied(from.owner, this.me);
    if (!ours && !w.allied(to.owner, this.me)) return;
    const f = this.near(to.x, to.y) ?? this.begin(to.x, to.y, w);
    f.last = w.time;
    f.x += (to.x - f.x) * COACH.follow;
    f.y += (to.y - f.y) * COACH.follow;
    for (const u of [from, to]) if (u.owner === this.me) this.join(f, u, w);
    if (!ours && !w.unitVisibleTo(this.me, from)) return;
    const side = ours ? f.ours : f.foes;
    const key = `${from.owner} ${from.type} ${from.elite}`;
    let kind = side.get(key);
    if (!kind) side.set(key, (kind = { one: { owner: from.owner, type: from.type, elite: from.elite }, firing: 0 }));
    kind.firing += w.unitCooldownTicks(from.owner, from.type, from.elite) / SIM_HZ;
  }

  private onDeath(ev: Extract<SimEvent, { t: 'death' }>, w: World): void {
    if (ev.killer < 0 || !isSoldier(ev.type)) return;
    if (!w.allied(ev.owner, this.me)) {
      const f = w.allied(ev.killer, this.me) && this.near(ev.x, ev.y);
      if (f) f.kills++;
      return;
    }
    const mine = ev.owner === this.me;
    const f = this.near(ev.x, ev.y) ?? (mine ? this.begin(ev.x, ev.y, w) : null);
    if (!f) return;
    f.sideLost++;
    if (!mine) return;
    f.lost++;
    f.last = w.time;
    if (this.nukeTick === w.tick) {
      f.byNuke++;
      f.nukeOwner = this.nukeOwner;
    } else if (this.shooter === 'turret') {
      f.byTurret++;
      f.turretOwner = ev.killer;
    } else if (this.shooter === 'howitzer') {
      f.byHowitzer++;
      f.howitzerOwner = ev.killer;
    }
    // the event has no unit id; the dead soldier's slot still holds its last order
    const u = w.units.find((d) => !d.alive && d.owner === ev.owner && d.x === ev.x && d.y === ev.y);
    if (u && u.order === Order.Move) f.walking++;
    if (u && u.order === Order.AttackStruct) f.onBuilding++;
    if (u) this.join(f, u, w).to = w.time;
  }

  private join(f: Fight, u: Unit, w: World): { from: number; to: number } {
    const key = `${u.id} ${u.life}`; // ids are used again
    let stay = f.mine.get(key);
    if (!stay) f.mine.set(key, (stay = { from: w.time, to: Infinity }));
    return stay;
  }

  private near(x: number, y: number): Fight | null {
    let best: Fight | null = null;
    let d: number = COACH.radius;
    for (const f of this.fights) {
      const e = Math.hypot(f.x - x, f.y - y);
      if (e < d) [best, d] = [f, e];
    }
    return best;
  }

  private begin(x: number, y: number, w: World): Fight {
    this.forget(w);
    const f: Fight = {
      start: w.time, last: w.time, x, y, ours: new Map(), foes: new Map(), mine: new Map(),
      lost: 0, walking: 0, onBuilding: 0, byNuke: 0, nukeOwner: -1, byTurret: 0, turretOwner: -1, byHowitzer: 0, howitzerOwner: -1, sideLost: 0, kills: 0,
    };
    this.fights.push(f);
    return f;
  }

  /** Call a few times per second. Returns the explanation once a costly fight has calmed down. */
  update(w: World): Loss | null {
    let loss: Loss | null = null;
    this.forget(w);
    if (this.fights.length) {
      for (const u of w.units) {
        if (!u.alive || u.owner !== this.me || u.target < 0 || u.targetIsStruct || !isSoldier(u.type)) continue;
        const f = this.near(u.x, u.y);
        if (f) this.join(f, u, w);
      }
    }
    for (const f of [...this.fights]) {
      // what is said about an even one sounds like its end, so that waits twice as long for it
      if (w.time - f.last < COACH.calmSeconds && w.time - f.start < COACH.fightSeconds * (this.fair(f) ? 2 : 1)) continue;
      this.fights.splice(this.fights.indexOf(f), 1);
      const said = this.judge(w, f);
      loss ??= said;
    }
    return loss;
  }

  /** Drops fights that nobody asked about in time: the tips were off. */
  private forget(w: World): void {
    this.fights = this.fights.filter((f) => w.time - f.last < COACH.calmSeconds * 2);
  }

  /** It cost the enemies about as much, and that was no nuke. */
  private fair(f: Fight): boolean {
    return f.byNuke < f.lost / 2 && f.kills >= f.sideLost * COACH.fairTrade;
  }

  private judge(w: World, f: Fight): Loss | null {
    if (f.lost < COACH.minLosses || f.lost < f.mine.size * COACH.minShare) return null;
    const nuked = f.byNuke >= f.lost / 2;
    const even = this.fair(f);
    const wiped = f.lost >= f.mine.size * COACH.wipeShare;
    if (!nuked && (wiped || !even)) this.setbacks++;
    if (!nuked && w.time < this.quietUntil) return null; // a nuke always gets its line
    if (even && !wiped) return null;
    const why: Why | null = even
      ? ['even', tell(`${f.kills >= f.sideLost * COACH.goodTrade ? 'You won this fight' : 'A close fight'}. Go again with ${w.players[this.me].supplyCap} soldiers`, `${this.trade(w, f)}.`, this.everybody(w))]
      : this.explain(w, f);
    if (!why || (this.said.get(why[0]) ?? 0) >= COACH.sayTimes) return null;
    this.said.set(why[0], (this.said.get(why[0]) ?? 0) + 1);
    this.quietUntil = w.time + COACH.quietSeconds;
    return { why: why[0], ...why[1], by: why[2] ?? this.busiest(even ? this.own(f) : [...f.foes.values()]), fair: even, now: RIGHT_NOW.has(why[0]), follow: FOLLOWED[why[0]] };
  }

  /** What the fight cost both sides. A partner who fought along is in both numbers, or they would not belong together. */
  private trade(w: World, f: Fight): string {
    const partner = w.partners(this.me)[0];
    return `${partner && f.sideLost > f.lost ? `You and ${this.name(partner.id)} lost ${f.sideLost}` : `You lost ${f.sideLost} soldiers`}, ${this.enemy(f)} lost ${f.kills}`;
  }

  /** The enemies by name, when nearly all of them belonged to one player. */
  private enemy(f: Fight): string {
    const [[owner, most]] = shares(f.foes, (id) => id);
    return most >= 1 - COACH.otherTeam ? this.name(owner) : 'they';
  }

  /** As many soldiers as there is room for. */
  private everybody(w: World): Goal {
    return { of: 'soldiers', need: w.players[this.me].supplyCap };
  }

  /** Something to buy: `now` with its keys, or `later` and what to save. After that comes `now` again, with one line about what it is for. `tip`: see `Goal`. */
  private buy(w: World, cost: number, about: Subject, now: string, later: string, why: string, use: string, tip?: string): Advice {
    return w.players[this.me].minerals >= cost ? tell(now, why) : tell(later, why, { of: 'minerals', need: cost, about, then: tell(now, use).text, tip });
  }

  /** The player's own soldiers in a fight, by kind. */
  private own(f: Fight): Kind[] {
    return [...f.ours.values()].filter((k) => k.one.owner === this.me);
  }

  /** Those that fired the most. Of the enemies only the ones the player saw are counted. */
  private busiest(kinds: Kind[]): Culprit | null {
    const [most] = kinds.sort((a, b) => b.firing - a.firing);
    return most ? { owner: most.one.owner, unit: most.one.type } : null;
  }

  private explain(w: World, f: Fight): Why | null {
    if (f.byNuke >= f.lost * COACH.nukeShare) {
      const by: Culprit = { owner: f.nukeOwner, nuke: true };
      return f.nukeOwner === this.me
        ? ['ownNuke', tell('Keep your soldiers away from your own nuke', `It killed ${f.byNuke} of them. It hurts everybody in its circle.`), by]
        // nobody can hold two, so this is no secret. What it cost has just been told at the top of the screen
        : ['nuke', tell(`${this.name(f.nukeOwner)} has no nuke left now`, 'Everyone starts with one. It waits for a crowd that stands still.'), by];
    }
    if (f.walking >= f.lost / 2) {
      return ['walking', tell('Let them shoot on the way: {army} {attack} {LMB}', `You lost ${f.lost} soldiers who walked without shooting back.`)];
    }
    if (f.onBuilding >= f.lost / 2) {
      return ['onBuilding', tell('Click the ground, not the building: {army} {attack} {LMB}', `You lost ${f.lost} soldiers who shot only the building.`)];
    }
    if (f.byTurret >= f.lost / 2) {
      return ['turret', tell(`Stay away from that ${shortName(ST.Turret)} until it burns out`, `It killed ${f.byTurret} of your soldiers.`), { owner: f.turretOwner, struct: ST.Turret }];
    }
    if (f.byHowitzer >= f.lost / 2) {
      return ['howitzer', tell(`Run at the ${UNIT_STATS[UT.Howitzer].name}: it cannot shoot what is close`, `It killed ${f.byHowitzer} of your soldiers.`), { owner: f.howitzerOwner, unit: UT.Howitzer }];
    }
    const seconds = Math.max(1, f.last - f.start);
    const ours = sum(f.ours.values()) / seconds;
    const foes = sum(f.foes.values()) / seconds;
    const quality = this.quality(w, f);
    // better soldiers also end up with more of them shooting, because fewer of them die: that part is not about numbers
    const more = foes / Math.max(1, ours) / quality ** COACH.snowball;
    const better = quality ** (1 / STRENGTH.power + COACH.snowball);
    const numbers = more >= COACH.clear && foes >= ours * COACH.clear ? this.fewer(w, f) : null;
    const skill = better >= COACH.clear ? this.weaker(w, f) : null;
    return more > better ? numbers ?? skill : skill ?? numbers;
  }

  /** How good one enemy was, in soldiers of the player's side. */
  private quality(w: World, f: Fight): number {
    let log = 0;
    let weight = 0;
    for (const a of f.foes.values()) {
      for (const b of f.ours.values()) {
        log += Math.log(worth(w, a.one, b.one)) * a.firing * b.firing;
        weight += a.firing * b.firing;
      }
    }
    return weight ? Math.exp(log / weight) : 1;
  }

  /** The most soldiers of the player's own that were in the fight at the same moment. */
  private together(f: Fight): number {
    const stays = [...f.mine.values()];
    return Math.max(...stays.map(({ from }) => stays.filter((s) => s.from <= from && s.to >= from).length));
  }

  /** More enemies than soldiers of the player's side were shooting at the same time: why, and what helps. */
  private fewer(w: World, f: Fight): Why {
    const partner = w.partners(this.me)[0];
    const cap = w.players[this.me].supplyCap;
    const trade = this.trade(w, f);
    const [[, team]] = shares(f.foes, (id) => w.players[id].team);
    if (1 - team >= COACH.otherTeam) {
      return ['teams', tell('Let the two teams fight each other first', `You lost ${f.lost} soldiers between them. Attack what is left.`)];
    }
    const away = (s: Structure) => Math.hypot(s.x - f.x, s.y - f.y);
    const [bunker] = w.structures
      .filter((s) => s.alive && s.type === ST.Bunker && away(s) < COACH.bunkerRadius && w.structVisibilityFor(this.me, s) > 0)
      .sort((a, b) => away(a) - away(b));
    if (bunker && w.allied(bunker.owner, this.me)) {
      const { cost } = STRUCT_STATS[ST.Turret];
      const [what, where] = [shortName(ST.Turret), bunker.owner === this.me ? 'home' : `${this.name(bunker.owner)}'s bunker`];
      return ['home', this.buy(w, cost, { show: 'turret' }, `Build a ${what}: {builder} {${buildKey(ST.Turret)}}`, `Save ${cost} minerals for a ${what}`,
        `You lost ${f.lost} at ${where}. A ${what} fights like ${AI_TURRET.value}.`, `{LMB} Click beside a bunker. It fights like ${AI_TURRET.value} soldiers.`)];
    }
    const together = this.together(f);
    if (together <= f.mine.size * COACH.gathered) {
      return ['late', tell('Gather your whole army first, then attack', `Only <b>${together}</b> of your ${f.mine.size} soldiers fought at the same time.`, this.everybody(w))];
    }
    const full = f.mine.size >= cap * COACH.fullShare;
    if (full && partner?.alive && sum([...f.ours.values()].filter((k) => k.one.owner !== this.me)) < sum(f.ours.values()) * COACH.otherTeam) {
      const by: Culprit = { owner: partner.id, unit: UT.Trooper }; // the picture belongs to the heading
      return ['alone', tell(`Call ${this.name(partner.id)} to help: hold <kbd>${ALT}</kbd> and {LMB} click the place`, `${trade}.`), by];
    }
    if (bunker) {
      const there = `You lost ${f.lost} soldiers at ${this.name(bunker.owner)}'s bunker`;
      return ['bunker', full ? tell('Strike while they fight somebody else', `${there}: too many were there.`) : tell(`Come back with ${cap} soldiers`, `${there}.`, this.everybody(w))];
    }
    return full
      ? ['few', tell('Attack where fewer enemies stand', `${trade}: too many were there.`)]
      : ['small', tell(`Wait until you have ${cap} soldiers, then attack`, `${trade}.`, this.everybody(w))];
  }

  /** The enemies were better soldiers: whose, by how much, and how to get such soldiers. */
  private weaker(w: World, f: Fight): Why | null {
    const top = (kinds: Kind[], weight: (k: Kind) => number) => kinds.sort((a, b) => weight(b) - weight(a))[0]?.one;
    const mine = top(this.own(f), (k) => k.firing);
    const them = mine && top([...f.foes.values()], (k) => k.firing * Math.log(worth(w, k.one, mine)));
    if (!them) return null;
    if (10 * worth(w, them, mine) < COACH.better) return null;
    const by: Culprit = { owner: them.owner, unit: them.type };
    const [theirs, ours] = [them, mine].map((s) => UNIT_STATS[s.type].plural);
    const bunker = `{builder} {${buildKey(ST.Bunker)}}`;
    const bunkerCost = STRUCT_STATS[ST.Bunker].cost;
    // the same comparison with one difference at a time
    const own = (type: UnitType, elite: boolean): Soldier => ({ owner: this.me, type, elite });
    const byUpgrades = worth(w, them, own(them.type, them.elite));
    const byElite = worth(w, own(them.type, them.elite), own(them.type, mine.elite));
    const byKind = worth(w, own(them.type, mine.elite), mine);
    // the line below the heading says why that helps, with what this one difference is worth
    const match = (by: number, whom: string) => `match <b>${Math.round(10 * by)}</b> ${whom}.`;
    if (byUpgrades > byElite && byUpgrades > byKind) {
      const cost = w.upgradeCostFor(this.me, 'weapons');
      return ['upgrades', this.buy(w, cost, { sign: 'weapons' }, 'Upgrade your damage: {upgrades} {up-weapons}', `Save ${number(cost)} minerals to upgrade your damage`, `Theirs are upgraded: 10 ${match(byUpgrades, 'of yours')}`, 'It counts for all your soldiers.', 'levels'), by];
    }
    // every ring makes better soldiers than the one around it
    if (byKind > byElite) {
      return ['kind', this.buy(w, bunkerCost, { show: 'bunker' }, `Build a bunker closer to the middle: ${bunker}`, 'Build your next bunker closer to the middle', `Tiles there make ${theirs}: 10 ${match(byKind, ours)}`, 'The sign on a tile shows its soldiers.', 'bunker'), by];
    }
    const { cost, needBunkers } = STRUCT_ORDERS.elite;
    const beaten = `10 elite ${theirs} ${match(byElite, 'normal ones')}`;
    return ['elite', w.players[this.me].bunkerCount < needBunkers
      ? this.buy(w, bunkerCost, { show: 'bunker' }, `Build a second bunker: ${bunker}`, 'Build a second bunker: then one can be elite', beaten, 'Then one of them can be elite.', 'bunker')
      : this.buy(w, cost, { show: 'elite' }, 'Make a bunker elite: {bunkers} {elite}', `Save ${number(cost)} minerals to make a bunker elite`, beaten, 'Its soldiers are much stronger.', 'elite'), by];
  }
}

/** Something that a player finds out about the game in their first matches. */
interface Discovery {
  id: string;
  about: Subject;
  done(w: World, me: number): boolean;
  /** It follows after "Next time:". */
  text(): string;
}

/** What wins matches. After a defeat the first one that was missing is the advice. */
const BASICS: readonly Discovery[] = [
  {
    id: 'upgrades', about: { sign: 'weapons' }, done: (w, me) => levels(w, me) >= COACH.fewUpgrades,
    text: () => 'buy soldier upgrades early. Press {upgrades} and start with Damage and Armor: the first levels are cheap.',
  },
  {
    id: 'bunker', about: { show: 'bunker' }, done: (w, me) => w.players[me].stats.bunkersBuilt > 1, // the first one counts as built
    text: () => `build a second bunker. Save ${number(STRUCT_STATS[ST.Bunker].cost)} minerals, then press {builder} {build0}: more bunkers, more soldiers.`,
  },
];
/** The rest is for later: Easy can be won without ever seeing it. */
const DISCOVERIES: readonly Discovery[] = [
  ...BASICS,
  {
    id: 'nuke', about: { show: 'nuke' }, done: (w, me) => w.players[me].stats.nukes > 0,
    text: () => 'launch your nuke. Everyone starts with one. Press {builder} {nuke} and click a crowd that stands still.',
  },
  {
    id: 'elite', about: { show: 'elite' }, done: (w, me) => w.structures.some((s) => s.owner === me && s.elite),
    text: () => `make a bunker elite. Save ${number(STRUCT_ORDERS.elite.cost)} minerals, then press {bunkers} {elite}: its soldiers are much stronger.`,
  },
  {
    id: 'howitzer', about: { show: 'howitzer' }, done: (w, me) => w.players[me].stats.made[UT.Howitzer] > 0,
    text: () => `build a Howitzer: {builder} {${buildKey(ST.GunSite)}}. It wrecks bunkers from far away, but needs an elite bunker first.`,
  },
];

/**
 * For the end screen after a win: the first thing that this player has not done in any match, until they did it or have read about
 * it a few times. What they did in this match counts from now on, whoever won.
 */
export function nextThing(w: World, me: number, won: boolean): Discovery | null {
  const known = (d: Discovery) => timesRead(`next.${d.id}`) >= TIPS.reads;
  for (const d of DISCOVERIES) if (!known(d) && d.done(w, me)) markRead(`next.${d.id}`, TIPS.reads);
  const next = won ? DISCOVERIES.find((d) => !known(d)) : undefined;
  if (next) markRead(`next.${next.id}`);
  return next ?? null;
}

/** For the end screen: what decided the match for this player, and one thing to try next time. */
export function matchLesson(w: World, me: number, won: boolean, easy: boolean, name: (player: number) => string): { reason: string; advice: string } {
  const p = w.players[me];
  const s = p.stats;
  if (won) {
    const helped = w.mode === 'teams' ? ' Your partner plays better there, too.' : '';
    return { reason: '', advice: easy ? `That was Easy. Normal opponents attack from the first minute and use every building.${helped}` : '' };
  }
  const last = w.structures.filter((b) => b.owner === me && b.type === ST.Bunker && b.lastKiller >= 0).pop();
  const reason = p.eliminatedTick >= 0 && last ? `${name(last.lastKiller)} destroyed your last bunker at ${fmtTime(p.eliminatedTick * w.time / Math.max(1, w.tick))}.` : '';
  const missed = BASICS.find((b) => !b.done(w, me));
  const advice = missed ? missed.text()
    : s.losses > s.kills * 2 ? `gather everyone first, and attack with {attack} so they shoot on the way. You lost ${s.losses} soldiers for ${s.kills} kills.`
    : 'attack a team while it is busy fighting someone else.';
  return { reason, advice };
}
