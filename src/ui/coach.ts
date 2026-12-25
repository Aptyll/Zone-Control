import { COACH, ST, UNIT_STATS, UT, type UnitType } from '../config';
import { Order, type SimEvent } from '../sim/entities';
import type { World } from '../sim/world';
import { fmtTime } from './format';

const UNIT_UPGRADES = ['weapons', 'armor', 'range', 'regen', 'speed'];
const levels = (w: World, player: number) => UNIT_UPGRADES.reduce((n, id) => n + w.players[player].level(id), 0);
const isSoldier = (type: number) => type !== UT.Builder && type !== UT.Howitzer;

interface Fight {
  start: number;
  lastLoss: number;
  x: number;
  y: number;
  own: number;
  enemies: number;
  lost: number;
  kills: number;
  walking: number;
  /** Died while ordered to shoot a building and nothing else. */
  onBuilding: number;
  byNuke: number;
  nukeOwner: number;
  /** Soldiers lost to each player. */
  by: Map<number, number>;
}

/**
 * Watches the player's fights and explains a bad one in a sentence: why did I just lose all those soldiers?
 * It only uses what the player could see. No DOM, so it runs in tests.
 */
export class FightWatch {
  private fight: Fight | null = null;
  private quietUntil = 0;
  private nukeTick = -1;
  private nukeOwner = -1;
  /** Armies lost in a row, nukes aside. An enemy bunker that falls to the player's side starts the count again. */
  setbacks = 0;

  constructor(private me: number, private name: (player: number) => string) {}

  onEvent(ev: SimEvent, w: World): void {
    if (ev.t === 'nukeBlast') {
      // the deaths a blast causes follow it in the same step
      this.nukeTick = w.tick;
      this.nukeOwner = ev.owner;
      return;
    }
    if (ev.t === 'structDeath' && ev.type === ST.Bunker && ev.killer >= 0 && w.allied(ev.killer, this.me) && !w.allied(ev.owner, this.me)) this.setbacks = 0;
    if (ev.t !== 'death') return;
    if (ev.killer === this.me && !w.allied(ev.owner, this.me) && this.fight) this.fight.kills++;
    if (ev.owner !== this.me || ev.killer < 0 || !isSoldier(ev.type)) return;
    const f = (this.fight ??= {
      start: w.time, lastLoss: w.time, x: ev.x, y: ev.y, own: 0, enemies: 0, lost: 0, kills: 0, walking: 0, onBuilding: 0, byNuke: 0, nukeOwner: -1, by: new Map(),
    });
    f.lost++;
    f.lastLoss = w.time;
    f.by.set(ev.killer, (f.by.get(ev.killer) ?? 0) + 1);
    if (this.nukeTick === w.tick) {
      f.byNuke++;
      f.nukeOwner = this.nukeOwner;
    }
    // the event has no unit id; the dead soldier's slot still holds its last order
    const u = w.units.find((d) => !d.alive && d.owner === ev.owner && d.x === ev.x && d.y === ev.y);
    if (u && u.order === Order.Move) f.walking++;
    if (u && u.order === Order.AttackStruct) f.onBuilding++;
    if (f.lost === 1) this.count(w, f);
  }

  /** Call a few times per second. Returns the explanation once a costly fight has calmed down. */
  update(w: World): string | null {
    const f = this.fight;
    if (!f) return null;
    if (w.time - f.start < COACH.countSeconds) this.count(w, f);
    if (w.time - f.lastLoss < COACH.calmSeconds && w.time - f.start < COACH.fightSeconds) return null;
    this.fight = null;
    if (f.lost < COACH.minLosses || f.lost < f.own * COACH.minShare) return null;
    const nuked = f.byNuke >= f.lost / 2;
    const fair = f.kills >= f.lost * COACH.fairTrade;
    const wiped = f.lost >= f.own * COACH.wipeShare;
    if (!nuked && (wiped || !fair)) this.setbacks++;
    if (!nuked && w.time < this.quietUntil) return null; // a nuke always gets its line
    if (fair && !nuked && !wiped) return null;
    const text = fair && !nuked
      ? `Your army of ${f.lost} is gone, but it took ${f.kills} enemies with it. New soldiers are already on the way: wait until you have a full army again.`
      : this.explain(w, f);
    if (text) this.quietUntil = w.time + COACH.quietSeconds;
    return text;
  }

  /** Soldiers on both sides around the fight, at their highest. */
  private count(w: World, f: Fight): void {
    let own = f.lost;
    let enemies = 0;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || !isSoldier(u.type) || Math.hypot(u.x - f.x, u.y - f.y) > COACH.radius) continue;
      if (w.allied(u.owner, this.me)) own++;
      else if (u.inside < 0 && w.unitVisibleTo(this.me, u)) enemies++;
    }
    f.own = Math.max(f.own, own);
    f.enemies = Math.max(f.enemies, enemies);
  }

  private explain(w: World, f: Fight): string | null {
    if (f.byNuke >= f.lost / 2) {
      return f.nukeOwner === this.me
        ? `Your own nuke hit ${f.byNuke} of your soldiers. It hurts everyone in the circle, so call it away from your army.`
        : `${this.name(f.nukeOwner)}'s nuke killed ${f.byNuke} of your soldiers. An army that stands still in one crowd is the best target, so keep it moving or send it in two groups.`;
    }
    if (f.walking >= f.lost / 2) {
      return `You lost ${f.lost} soldiers while they were walking. A right-click moves without shooting back. Press {attack}, then left-click, and they fight on the way.`;
    }
    if (f.onBuilding >= f.lost / 2) {
      return `You lost ${f.lost} soldiers who shot <b>only the building</b> you clicked. Press {attack} and click the <b>ground beside it</b>: they fight the soldiers first.`;
    }
    const full = f.own >= w.players[this.me].supplyCap * COACH.fullShare;
    if (f.enemies >= f.own * COACH.outnumbered) {
      return `You lost ${f.lost} soldiers: about ${f.own} on your side met ${f.enemies} enemies. ${full
        ? 'Go where fewer enemies stand, or build a second bunker for a bigger army.'
        : 'Wait until your army is full, then attack with everyone at once.'}`;
    }
    const [worst] = [...f.by].sort((a, b) => b[1] - a[1])[0];
    const enemyBunker = w.structures.find((s) => s.alive && s.type === ST.Bunker && !w.allied(s.owner, this.me) && Math.hypot(s.x - f.x, s.y - f.y) < COACH.bunkerRadius);
    if (enemyBunker) {
      return `You lost ${f.lost} soldiers next to ${this.name(enemyBunker.owner)}'s bunker. Fresh enemies keep coming out of it${full ? '. Buy Weapons and Armor, or strike while they fight somebody else' : ', so arrive with a full army'}.`;
    }
    const mine = this.usual(w, this.me);
    const theirs = this.usual(w, worst);
    if (theirs > mine) {
      return `${this.name(worst)}'s ${UNIT_STATS[theirs].plural} are stronger than your ${UNIT_STATS[mine].plural}. A bunker on a tile closer to the center makes better soldiers.`;
    }
    if (levels(w, worst) >= levels(w, this.me) + COACH.upgradeGap) {
      return `${this.name(worst)}'s soldiers have more upgrades than yours. Press {upgrades} and buy Weapons and Armor: the first levels are cheap.`;
    }
    if ([...f.by.keys()].filter((p, i, l) => l.findIndex((q) => w.allied(p, q)) === i).length > 1) {
      return `You fought two teams at once. Let them fight each other first, then attack the one that is left.`;
    }
    return null;
  }

  /** The most common soldier of a player that this player can see. */
  private usual(w: World, player: number): UnitType {
    const n = [0, 0, 0, 0];
    for (const u of w.units) if (u.alive && u.owner === player && isSoldier(u.type) && w.unitVisibleTo(this.me, u)) n[u.type]++;
    return n.indexOf(Math.max(...n)) as UnitType;
  }
}

/** For the end screen: what decided the match for this player, and one thing to try next time. */
export function matchLesson(w: World, me: number, won: boolean, easy: boolean, name: (player: number) => string): { reason: string; advice: string } {
  const p = w.players[me];
  const s = p.stats;
  if (won) {
    return { reason: '', advice: easy ? 'That was Easy. Normal opponents attack from the first minute and use every building.' : '' };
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
