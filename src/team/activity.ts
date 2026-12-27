import { SIM_HZ, ST, UT } from '../config';
import { Order, type Unit } from '../sim/entities';
import { attackOf } from '../sim/partner';
import type { World } from '../sim/world';

/** What a partner is up to, as far as the player has to know about it. */
export interface Activity {
  /** A bunker in trouble, an attack on an enemy bunker, a fight anywhere else, soldiers on their way to help the player, or an army that stays where the player asked for it. */
  kind: 'threat' | 'attack' | 'fight' | 'help' | 'stay';
  /** The enemy it is about, or -1. */
  enemy: number;
  /** Where to look. */
  x: number;
  y: number;
}

/** When the line speaks up. Distances in world units, times in seconds. */
export const ACTIVITY = {
  /** A bunker is in trouble while it is being hit and at least this many enemies stand this close to it. */
  foes: 5,
  near: 30,
  hit: 3,
  /** A fight needs this many soldiers who shoot at soldiers. */
  fight: 4,
  /** Soldiers come to help when this share of them goes where the player signalled, or is being shot at, in the last `call` seconds. */
  share: 0.4,
  call: 45,
  /** They stay where the player asked them to defend, for up to so many seconds after that (`SIGNAL.keep`), while less than `share` of the player's own army is there. */
  stay: 60,
  /** News has to last `settle` before it shows, and a line stays at least `hold`. Without news it stays `rest` longer. */
  settle: 0.5,
  hold: 2.5,
  rest: 1.5,
};

/** What this partner does right now, or null when there is nothing the player needs to know. */
export function activityOf(w: World, partner: number, me: number): Activity | null {
  const p = w.players[partner];
  if (!p.alive) return null;
  const hit = ACTIVITY.hit * SIM_HZ;

  let worst: Activity | null = null;
  let left = Infinity;
  for (const s of w.structures) {
    if (!s.alive || s.owner !== partner || s.type !== ST.Bunker || w.tick - s.lastHitTick > hit || s.hp / s.maxHp >= left) continue;
    const foes = around(w, me, s.x, s.y);
    if (foes.length < ACTIVITY.foes) continue;
    left = s.hp / s.maxHp;
    worst = { kind: 'threat', enemy: most(foes.map((u) => u.owner)), x: s.x, y: s.y };
  }
  if (worst) return worst;

  const soldiers = w.units.filter((u) => u.alive && u.owner === partner && u.inside < 0 && u.type !== UT.Builder && u.type !== UT.Howitzer);
  const attack = attackOf(w, partner, soldiers, () => {
    const seen = w.structures.filter((s) => s.alive && s.type === ST.Bunker && !w.allied(s.owner, me) && w.structVisibilityFor(me, s) > 0);
    const hidden = w.players.filter((q) => q.alive && !w.allied(q.id, me) && !seen.some((s) => s.owner === q.id));
    return [...seen, ...hidden.map((q) => ({ id: -1 - q.id, x: w.starts[q.id][0], y: w.starts[q.id][1] }))];
  });
  if (attack) return { kind: 'attack', enemy: attack.id < 0 ? -1 - attack.id : w.structures[attack.id].owner, x: attack.x, y: attack.y };

  const fighters = soldiers.filter((u) => u.target >= 0 && !u.targetIsStruct);
  if (fighters.length >= ACTIVITY.fight) return { kind: 'fight', enemy: most(fighters.map((u) => w.units[u.target].owner)), ...middle(fighters) };

  for (const to of calls(w, me)) {
    const coming = soldiers.filter((u) => (u.order === Order.Move || u.order === Order.AttackMove) && Math.hypot(u.goalX - to.x, u.goalY - to.y) < ACTIVITY.near);
    if (!coming.length || coming.length < soldiers.length * ACTIVITY.share) continue;
    const at = middle(coming);
    if (Math.hypot(at.x - to.x, at.y - to.y) > ACTIVITY.near) return { kind: 'help', enemy: -1, ...at };
  }

  const asked = w.signals.filter((s) => s.from === me).at(-1);
  if (asked?.kind !== 'defend' || w.tick - asked.tick > ACTIVITY.stay * SIM_HZ) return null;
  const stands = (army: Unit[]) => army.length > 0 && army.filter((u) => Math.hypot(u.x - asked.x, u.y - asked.y) < ACTIVITY.near).length >= army.length * ACTIVITY.share;
  const own = w.units.filter((u) => u.alive && u.owner === me && u.type !== UT.Builder && u.type !== UT.Howitzer);
  return stands(soldiers) && !stands(own) ? { kind: 'stay', enemy: -1, x: asked.x, y: asked.y } : null;
}

/** Where the player could use a hand: what they signalled last, and their bunkers under fire. */
function calls(w: World, me: number): Array<{ x: number; y: number }> {
  const since = w.tick - ACTIVITY.call * SIM_HZ;
  const signal = w.signals.filter((s) => s.from === me && s.tick > since).slice(-1);
  return [...signal, ...w.structures.filter((s) => s.alive && s.type === ST.Bunker && s.owner === me && s.lastHitTick > since)];
}

/** Enemy soldiers that the player can see around a spot. */
function around(w: World, me: number, x: number, y: number): Unit[] {
  return w.units.filter((u) => u.alive && u.type !== UT.Builder && !w.allied(u.owner, me) && Math.hypot(u.x - x, u.y - y) < ACTIVITY.near && w.unitVisibleTo(me, u));
}

function middle(units: Unit[]): { x: number; y: number } {
  return { x: units.reduce((sum, u) => sum + u.x, 0) / units.length, y: units.reduce((sum, u) => sum + u.y, 0) / units.length };
}

/** The number that comes up most often. */
function most(list: number[]): number {
  const count = new Map<number, number>();
  for (const n of list) count.set(n, (count.get(n) ?? 0) + 1);
  return [...count].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}

/** Keeps the line calm: no blinking when a fight pauses for a second. Only trouble shows at once. */
export class Calm {
  shown: Activity | null = null;
  private age = 0;
  private next: Activity | null = null;
  private waited = 0;

  update(now: Activity | null, dt: number): Activity | null {
    this.age += dt;
    if (same(now, this.shown)) {
      this.shown = now;
      this.next = now;
      return now;
    }
    this.waited = same(now, this.next) ? this.waited + dt : 0;
    this.next = now;
    const ready = now?.kind === 'threat' || (this.waited >= (now ? ACTIVITY.settle : ACTIVITY.rest) && (!this.shown || this.age >= ACTIVITY.hold));
    if (ready) {
      this.shown = now;
      this.age = 0;
    }
    return this.shown;
  }
}

const same = (a: Activity | null, b: Activity | null) => a?.kind === b?.kind && a?.enemy === b?.enemy;
