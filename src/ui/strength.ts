import { COMBAT, RING_SPAWN, SIM_HZ, ST, STRUCT_ORDERS, STRUCT_STATS, UNIT_STATS, UT, statsOf } from '../config';
import type { Game } from '../game';
import type { Structure, Unit } from '../sim/entities';
import type { World } from '../sim/world';

/**
 * How well soldiers fight against each other, for the interface only. Two sides are even when each has as much damage per
 * second times health as the other (Lanchester's square law). How often that is right: docs/design/balance-testing.md.
 */
export type Soldier = Pick<Unit, 'owner' | 'type' | 'elite'>;

/** What one shot takes from the other's health, after extra damage and armor. */
function hit(w: World, from: Soldier, to: Soldier): number {
  const st = statsOf(from.type, from.elite);
  const { cls } = UNIT_STATS[to.type];
  const extra = cls === 'light' ? st.bonusLight : cls === 'armored' ? st.bonusArmored : 0;
  return Math.max(COMBAT.minDamage, w.unitDamage(from.owner, from.type, from.elite) + extra - w.unitArmor(to.owner, to.type, to.elite)) * st.shots;
}

const perSecond = (w: World, from: Soldier, to: Soldier): number => (hit(w, from, to) * SIM_HZ) / w.unitCooldownTicks(from.owner, from.type, from.elite);

/** An army of `a` fights as well as an army of `b` with this many times as many soldiers. Range and speed do not count. */
export function worth(w: World, a: Soldier, b: Soldier): number {
  const power = (x: Soldier, y: Soldier) => perSecond(w, x, y) * w.maxHp(x.owner, x.type, x.elite);
  return Math.sqrt(power(a, b) / power(b, a));
}

/** The most common kind among these soldiers, or null. Builders and Howitzers do not count. */
function usual(units: Iterable<Unit>): Soldier | null {
  const kinds = new Map<string, { one: Unit; n: number }>();
  for (const u of units) {
    if (u.type === UT.Builder || u.type === UT.Howitzer) continue;
    const key = `${u.type} ${u.elite}`;
    const kind = kinds.get(key) ?? { one: u, n: 0 };
    kind.n++;
    kinds.set(key, kind);
  }
  return [...kinds.values()].sort((a, b) => b.n - a.n)[0]?.one ?? null;
}

/** How strong a soldier is next to one of the player's, in words. */
function compare(w: World, them: Soldier, mine: Soldier): string {
  const n = Math.max(1, Math.round(10 * worth(w, them, mine)));
  const yours = `your ${mine.elite ? 'elite ' : ''}${UNIT_STATS[mine.type].plural}`;
  return n === 10 ? `As strong as ${yours}` : `10 of them fight like ${n} of ${yours}`;
}

/**
 * What the player should know about somebody else's soldier or building, in one line. What it was told to do, and who is
 * inside a bunker, stays its owner's secret.
 */
export function sumUp(g: Game, thing: Unit | Structure): string {
  const w = g.world;
  const prize = (act: string, minerals: number) => (g.replay || w.allied(thing.owner, g.human) ? '' : `${act} it for ${minerals} minerals`);
  if ('look' in thing) {
    const { type, built, retired, elite, ring } = thing;
    const state = !built ? 'Under construction' : type === ST.Bunker && !retired ? `Makes ${elite ? 'elite ' : ''}${UNIT_STATS[RING_SPAWN[ring]].plural}` : '';
    const line = [state, prize('Destroy', elite ? STRUCT_ORDERS.elite.bounty : STRUCT_STATS[type].bounty)].filter(Boolean).join('. ');
    return line || STRUCT_STATS[type].blurb;
  }
  const { bounty, blurb } = UNIT_STATS[thing.type];
  if (thing.type === UT.Builder || thing.type === UT.Howitzer) return prize(thing.type === UT.Builder ? 'Kill' : 'Destroy', bounty) || blurb;
  // next to the soldiers the player has in hand, or else to those they have most of
  if (g.replay) return blurb;
  const mine = usual([...g.selection].map((id) => w.units[id])) ?? usual(w.units.filter((u) => u.alive && g.mine(u.owner)));
  return mine ? compare(w, thing, mine) : blurb;
}
