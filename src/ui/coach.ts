import { AI_TURRET, COACH, SIM_HZ, ST, STRENGTH, STRUCT_ORDERS, STRUCT_STATS, UNIT_STATS, UT, type StructType, type UnitType } from '../config';
import { ALT, buildKey } from '../settings/keys';
import { Order, type SimEvent, type Structure, type Unit } from '../sim/entities';
import type { World } from '../sim/world';
import { fmtTime } from './format';
import { worth, type Soldier } from './strength';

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
type Why = [cause: Cause, text: string, by?: Culprit];

/** Who did it, for the picture beside the words: a kind of soldier, a building or a nuke. */
export type Culprit = { owner: number } & ({ unit: UnitType } | { struct: StructType } | { nuke: true });
/** What the tip says. Nobody is named when the player did not see who it was. */
export interface Loss { /** Name of the reason, the same for every fight that was lost for it. */ why: string; text: string; by: Culprit | null }

/** The heading of the tip says what happened, and the line under it why, and what helps. */
const tell = (what: string, why: string) => `<strong>${what}</strong> ${why}`;

const sum = (kinds: Iterable<Kind>) => { let n = 0; for (const k of kinds) n += k.firing; return n; };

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
      if (w.time - f.last < COACH.calmSeconds && w.time - f.start < COACH.fightSeconds) continue;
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

  private judge(w: World, f: Fight): Loss | null {
    if (f.lost < COACH.minLosses || f.lost < f.mine.size * COACH.minShare) return null;
    const nuked = f.byNuke >= f.lost / 2;
    const fair = f.kills >= f.sideLost * COACH.fairTrade;
    const wiped = f.lost >= f.mine.size * COACH.wipeShare;
    if (!nuked && (wiped || !fair)) this.setbacks++;
    if (!nuked && w.time < this.quietUntil) return null; // a nuke always gets its line
    if (fair && !nuked && !wiped) return null;
    const why: Why | null = fair && !nuked
      ? ['even', tell(`You lost ${f.lost} soldiers`, `It was an even fight: ${f.kills} enemies died too. New soldiers are on the way, so wait until your army is full again.`)]
      : this.explain(w, f);
    if (!why || (this.said.get(why[0]) ?? 0) >= COACH.sayTimes) return null;
    this.said.set(why[0], (this.said.get(why[0]) ?? 0) + 1);
    this.quietUntil = w.time + COACH.quietSeconds;
    return { why: why[0], text: why[1], by: why[2] ?? this.busiest(f) };
  }

  /** The enemies that fired the most, of those the player saw. */
  private busiest(f: Fight): Culprit | null {
    const [most] = [...f.foes.values()].sort((a, b) => b.firing - a.firing);
    return most ? { owner: most.one.owner, unit: most.one.type } : null;
  }

  private explain(w: World, f: Fight): Why | null {
    if (f.byNuke >= f.lost * COACH.nukeShare) {
      const by: Culprit = { owner: f.nukeOwner, nuke: true };
      return f.nukeOwner === this.me
        ? ['ownNuke', tell(`Your own nuke hit ${f.byNuke} of your soldiers`, 'It hurts everyone in the circle, so call it away from your army.'), by]
        : ['nuke', tell(`${this.name(f.nukeOwner)}'s nuke killed ${f.byNuke} of your soldiers`, 'A crowd that stands still is the best target: keep moving, or split your army.'), by];
    }
    if (f.walking >= f.lost / 2) {
      return ['walking', tell(`You lost ${f.lost} soldiers while they were walking`, 'A right-click moves without shooting back. Press {attack}, then left-click, and they fight on the way.')];
    }
    if (f.onBuilding >= f.lost / 2) {
      return ['onBuilding', tell(`You lost ${f.lost} soldiers who shot only the building`, 'Press {attack} and click the <b>ground beside it</b>: they fight the soldiers first.')];
    }
    if (f.byTurret >= f.lost / 2) {
      return ['turret', tell(`A ${STRUCT_STATS[ST.Turret].name} killed ${f.byTurret} of your soldiers`, 'It burns out soon: stay out of its range until then.'), { owner: f.turretOwner, struct: ST.Turret }];
    }
    if (f.byHowitzer >= f.lost / 2) {
      return ['howitzer', tell(`A ${UNIT_STATS[UT.Howitzer].name} killed ${f.byHowitzer} of your soldiers`, 'Do not stand still in its range. Run at it: it cannot shoot what is close.'), { owner: f.howitzerOwner, unit: UT.Howitzer }];
    }
    const seconds = Math.max(1, f.last - f.start);
    const ours = sum(f.ours.values()) / seconds;
    const foes = sum(f.foes.values()) / seconds;
    const quality = this.quality(w, f);
    // better soldiers also end up with more of them shooting, because fewer of them die: that part is not about numbers
    const more = foes / Math.max(1, ours) / quality ** COACH.snowball;
    const better = quality ** (1 / STRENGTH.power + COACH.snowball);
    const numbers = more >= COACH.clear && foes >= ours * COACH.clear ? this.fewer(w, f, ours, foes) : null;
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
  private fewer(w: World, f: Fight, ours: number, foes: number): Why {
    const lost = `You lost ${f.lost} soldiers`;
    const partner = w.partners(this.me)[0];
    const [many, few] = [`About <b>${Math.round(foes)}</b> enemies`, `${ours < 1.5 ? 'hardly any' : `only <b>${Math.round(ours)}</b>`} ${partner ? 'on your side' : 'of yours'}`];
    const guns = `${many} were shooting at the same time, but ${few}.`;
    const all = sum(f.foes.values());
    const teams = new Map<number, number>();
    for (const k of f.foes.values()) teams.set(w.players[k.one.owner].team, (teams.get(w.players[k.one.owner].team) ?? 0) + k.firing);
    if (all - Math.max(...teams.values()) >= all * COACH.otherTeam) {
      return ['teams', tell(`${lost} between two teams`, `${guns} Let them fight each other first.`)];
    }
    const away = (s: Structure) => Math.hypot(s.x - f.x, s.y - f.y);
    const [bunker] = w.structures
      .filter((s) => s.alive && s.type === ST.Bunker && away(s) < COACH.bunkerRadius && w.structVisibilityFor(this.me, s) > 0)
      .sort((a, b) => away(a) - away(b));
    if (bunker && w.allied(bunker.owner, this.me)) {
      const where = bunker.owner === this.me ? 'at home' : `at ${this.name(bunker.owner)}'s bunker`;
      return ['home', tell(`${lost} ${where}`, `${guns} A <b>${STRUCT_STATS[ST.Turret].name}</b> fights like ${AI_TURRET.value} soldiers for a minute: press {builder}, {${buildKey(ST.Turret)}}.`)];
    }
    const together = this.together(f);
    if (together <= f.mine.size * COACH.gathered) {
      return ['late', tell(`${lost} who came one after another`, `Never more than <b>${together}</b> of them were in the fight at once. Gather them first, then attack together.`)];
    }
    const full = f.mine.size >= w.players[this.me].supplyCap * COACH.fullShare;
    if (full && partner?.alive && sum([...f.ours.values()].filter((k) => k.one.owner !== this.me)) < sum(f.ours.values()) * COACH.otherTeam) {
      return ['alone', tell(lost, `${guns} Attack together with ${this.name(partner.id)}: <kbd>${ALT}</kbd> and a click call your partner.`)];
    }
    if (bunker) {
      return ['bunker', tell(`${lost} at ${this.name(bunker.owner)}'s bunker`, `${many} were shooting, but ${few}, and new ones keep coming out. ${full ? 'Strike while they fight somebody else.' : 'Come back with a full army.'}`)];
    }
    return full
      ? ['few', tell(lost, `${guns} Go where fewer enemies stand, or build another bunker.`)]
      : ['small', tell(lost, `${guns} Wait until your army is full, then go together.`)];
  }

  /** The enemies were better soldiers: whose, by how much, and how to get such soldiers. */
  private weaker(w: World, f: Fight): Why | null {
    const top = (kinds: Kind[], weight: (k: Kind) => number) => kinds.sort((a, b) => weight(b) - weight(a))[0]?.one;
    const mine = top([...f.ours.values()].filter((k) => k.one.owner === this.me), (k) => k.firing);
    const them = mine && top([...f.foes.values()], (k) => k.firing * Math.log(worth(w, k.one, mine)));
    if (!them) return null;
    const n = Math.round(10 * worth(w, them, mine));
    if (n < COACH.better) return null;
    const kind = (s: Soldier) => `${s.elite ? 'elite ' : ''}${UNIT_STATS[s.type].plural}`;
    const same = them.type === mine.type && them.elite === mine.elite;
    const by: Culprit = { owner: them.owner, unit: them.type };
    const stronger = (why: string) => tell(`You lost ${f.lost} soldiers to stronger ones`, `10 of ${this.name(them.owner)}'s ${kind(them)} fight like ${n} of ${same ? 'yours' : `your ${kind(mine)}`}${why}`);
    // the same comparison with one difference at a time
    const own = (type: UnitType, elite: boolean): Soldier => ({ owner: this.me, type, elite });
    const byUpgrades = worth(w, them, own(them.type, them.elite));
    const byElite = worth(w, own(them.type, them.elite), own(them.type, mine.elite));
    const byKind = worth(w, own(them.type, mine.elite), mine);
    if (byUpgrades > byElite && byUpgrades > byKind) return ['upgrades', stronger(`, ${same ? '' : 'mostly '}thanks to upgrades. Press {upgrades} and buy Weapons and Armor.`), by];
    if (byKind > byElite) return ['kind', stronger(`. Build your next bunker on a tile with the ${UNIT_STATS[them.type].name} symbol.`), by];
    return ['elite', stronger(`. ${w.players[this.me].bunkerCount < STRUCT_ORDERS.elite.needBunkers ? 'With two bunkers you can make one elite' : 'Make one of your bunkers elite'}: press {bunkers}, {elite}.`), by];
  }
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
  const bought = levels(w, me);
  let advice = 'Pick your moment: attack a team while it is busy fighting someone else.';
  if (bought < COACH.fewUpgrades) advice = `You bought ${bought || 'no'} soldier upgrade${bought === 1 ? '' : 's'}. The first levels cost only 25 to 100 and help every soldier: press {upgrades}, then start with Weapons and Armor.`;
  else if (s.bunkersBuilt <= 1) advice = 'You never built a second bunker. Save 1,000 minerals, then press {builder} and {build0}: more bunkers mean more soldiers, and one more life.';
  else if (s.losses > s.kills * 2) advice = `You lost ${s.losses} soldiers for ${s.kills} kills. Gather a full army before you attack, and use {attack} so they shoot on the way.`;
  return { reason, advice };
}
