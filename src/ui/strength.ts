import { COMBAT, RING_SPAWN, SIM_HZ, STRENGTH, STRUCT_ORDERS, STRUCT_STATS, UNIT_STATS, UT, statsOf, type UnitType } from '../config';
import type { Game } from '../game';
import type { Structure, Unit } from '../sim/entities';
import type { World } from '../sim/world';

/**
 * How well soldiers fight against each other, for the interface only: how much damage per second they do to each other,
 * times how much health they have. How often that is right: docs/design/balance-testing.md.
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
  return (power(a, b) / power(b, a)) ** STRENGTH.power;
}

/** How many of `b` fight as well as 10 of `a`. */
const likeTen = (w: World, a: Soldier, b: Soldier): number => Math.max(1, Math.round(10 * worth(w, a, b)));

/** From here on one kind clearly beats another, in how many of them 10 fight like. */
const BEATS = 11;
/** A kind of soldier, and how many of the weaker kind fight like 10 of the better one. */
export interface Match { type: UnitType; n: number }

/**
 * Whom a kind of soldier beats and who beats it, one side as many as the other and with the same upgrades. It is not only about
 * extra damage: Brutes have none against Troopers, and beat them more clearly than Raiders do.
 */
export function matchups(w: World, owner: number, type: UnitType): { good: Match[]; buildings: boolean; weak: Match[] } {
  const others = RING_SPAWN.includes(type) ? RING_SPAWN.filter((t) => t !== type) : [];
  const one = (t: UnitType): Soldier => ({ owner, type: t, elite: false });
  return {
    good: others.map((t) => ({ type: t, n: likeTen(w, one(type), one(t)) })).filter(({ n }) => n >= BEATS),
    // Raiders switch to charges against buildings, and a deployed Howitzer is made for them
    buildings: type === UT.Raider || type === UT.Howitzer || UNIT_STATS[type].bonusArmored > 0,
    weak: others.map((t) => ({ type: t, n: likeTen(w, one(t), one(type)) })).filter(({ n }) => n >= BEATS),
  };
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
  const n = likeTen(w, them, mine);
  const yours = `your ${mine.elite ? 'elite ' : ''}${UNIT_STATS[mine.type].plural}`;
  return n === 10 ? `As strong as ${yours}` : `10 of them fight like ${n} of ${yours}`;
}

/** How many minerals the player gets for killing or destroying this. Nothing for what belongs to their own side, in a replay, or once they are out. */
export function prize(g: Game, thing: Unit | Structure): number {
  if (g.replay || g.teamOut || g.world.allied(thing.owner, g.human)) return 0;
  if ('look' in thing) return thing.elite ? STRUCT_ORDERS.elite.bounty : STRUCT_STATS[thing.type].bounty;
  return UNIT_STATS[thing.type].bounty;
}

/** What the player should know about somebody else's soldier, in one line. What it was told to do stays its owner's secret. */
export function sumUp(g: Game, thing: Unit): string {
  const w = g.world;
  const { blurb } = UNIT_STATS[thing.type];
  const minerals = prize(g, thing);
  if (thing.type === UT.Builder || thing.type === UT.Howitzer) return minerals ? `${thing.type === UT.Builder ? 'Kill' : 'Destroy'} it for ${minerals} minerals` : blurb;
  // next to the soldiers the player has in hand, or else to those they have most of
  if (g.replay) return blurb;
  const mine = usual([...g.selection].map((id) => w.units[id])) ?? usual(w.units.filter((u) => u.alive && g.mine(u.owner)));
  return mine ? compare(w, thing, mine) : blurb;
}
