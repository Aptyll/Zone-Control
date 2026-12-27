import { RING_SPAWN, SIEGE, SIM_HZ, SPAWN, ST, STRUCT_ORDERS, STRUCT_STATS, SUPPLY, TURRET, U, UNIT_STATS, UT, type StructType } from '../config';
import { spawnFraction } from '../render/view';
import { nukeIn, nukeWay } from '../render/warnings';
import { Order, type Structure, type Unit } from '../sim/entities';
import { ringAt } from '../sim/map';
import type { World } from '../sim/world';
import { structPicture, unitPicture, type PictureName } from './portraits';

/** What somebody is doing in a few words, and for the card at the mouse what that means. */
export interface Doing { line: string; why?: string }
/** The same for a building, with how far along it is and whether the player should do something about it. */
export interface Work extends Doing { share: number | null; warn: boolean }

/**
 * What a Builder works on: its `name`, how much of it is done, and `now` as a number, the seconds that are left or its
 * health, or nothing for what stands at once. `ring` is the tile a bunker stands on, and `key` changes when the Builder
 * goes on to something else. `repairs` is what it repairs, unless it builds. A nuke is `ready` before the Builder is there.
 */
export interface Job { key: string; name: string; picture: PictureName; ring: number; share: number; now: string; repairs?: Unit | Structure; ready?: boolean }

/** What a unit is doing, and how many more orders wait. On a patrol none do: it just goes round. */
export function doing(u: Unit, w: World): Doing & { more: number } {
  const now = u.type === UT.Builder ? { line: builder(u) } : u.type === UT.Howitzer ? howitzer(u) : soldier(u, w.tick);
  return { ...now, more: u.patrol ? 0 : u.path.length };
}

/** The key of the button for what a unit is doing. Without one it only stands there, or walks back to where it stood. */
export function orderKey(u: Unit, w: World): string {
  if (u.patrol) return 'P';
  switch (u.order) {
    case Order.Move: case Order.Follow: case Order.Garrison: return 'M';
    case Order.AttackMove: case Order.AttackUnit: case Order.AttackStruct: return 'A';
    case Order.Repair: return 'R';
    case Order.Nuke: return 'N';
    case Order.Build: return STRUCT_STATS[(w.structures[u.buildSite]?.type ?? u.buildType) as StructType]?.hotkey ?? '';
    default: return u.hold ? 'H' : '';
  }
}

function soldier(u: Unit, tick: number): Doing {
  if (u.stimUntil > tick) return { line: `Surge: faster for ${Math.ceil((u.stimUntil - tick) / SIM_HZ)}s` };
  if (u.patrol) return { line: 'On patrol', why: 'Fights everything on the way' };
  switch (u.order) {
    case Order.Move: return { line: 'Moving', why: 'Does not stop to fight' };
    case Order.Follow: return { line: 'Following', why: 'Stays close to one unit and does not stop to fight' };
    case Order.AttackMove: return { line: 'Attacking', why: 'Fights everything on the way' };
    case Order.AttackUnit: case Order.AttackStruct: return { line: 'Attacking one target', why: 'Only the one you clicked' };
    case Order.Return: return { line: 'Going back to its post', why: 'It returns to where it stood guard' };
    default: return u.hold ? { line: 'Holding this spot', why: 'Shoots, but never chases' } : { line: 'Standing guard', why: 'Fights whoever comes close' };
  }
}

function howitzer(u: Unit): Doing {
  if (u.siege !== u.siegeGoal) return { line: u.siegeGoal ? 'Digging in' : 'Packing up' };
  return u.siege ? { line: 'Deployed', why: `It cannot move, or hit anything closer than ${Math.round(SIEGE.deployed.minRange / U)}` }
    : { line: 'Packed up', why: 'It can drive. Deploy it to wreck bunkers from far away' };
}

/** Seconds until a building stands, while its Builder keeps working on it. */
export const timeLeft = (site: Structure): number => Math.ceil((1 - site.progress) * STRUCT_STATS[site.type].buildTime);

/** Where each Builder began to walk that was told to call a nuke: to which spot, and how far it was. */
const began = new WeakMap<Unit, { x: number; y: number; way: number }>();
/** How much of that way is behind it, from 0 to 1. */
function walked(u: Unit): number {
  const way = nukeWay(u);
  let from = began.get(u);
  if (from?.x !== u.anchorX || from.y !== u.anchorY || from.way < way) began.set(u, (from = { x: u.anchorX, y: u.anchorY, way }));
  return way ? 1 - way / from.way : 1;
}

/** The order of several buildings, in the tab as in the unit display: by kind, those under construction last, bunkers from the center out, then the oldest. */
export const inOrder = (a: Structure, b: Structure): number => a.type - b.type || Number(b.built) - Number(a.built) || b.ring - a.ring || a.id - b.id;

/** What a building is called: a bunker is one of the soldiers it makes. */
export const called = ({ type, ring }: { type: StructType; ring: number }): string => (type === ST.Bunker && ring >= 0 ? `${UNIT_STATS[RING_SPAWN[ring]].name} bunker` : STRUCT_STATS[type].name);

/** What it builds or repairs, `jobOf` says. */
function builder(u: Unit): string {
  if (u.order === Order.Nuke) return 'On the way';
  if (u.order === Order.Repair && u.target >= 0) return 'Repairing';
  if (u.buildSite >= 0) return 'Building';
  if (u.buildType >= 0) return 'On the way';
  return u.order === Order.Idle ? 'Idle' : 'Moving';
}

/** What a Builder builds, goes to build or repairs, or null while it does nothing that has a picture. */
export function jobOf(u: Unit, w: World): Job | null {
  const site = w.structures[u.buildSite];
  if (site) return { key: `site ${site.id}`, name: called(site), ...looks(site), share: site.progress, now: `${timeLeft(site)}s` };
  if (u.order === Order.Build && u.buildType >= 0) {
    const type = u.buildType as StructType;
    const ring = type === ST.Bunker ? ringAt(u.anchorX, u.anchorY) : -1;
    return { key: `plan ${type} ${ring}`, name: called({ type, ring }), picture: structPicture(type), ring, share: 0, now: STRUCT_STATS[type].buildTime ? `${STRUCT_STATS[type].buildTime}s` : '' };
  }
  if (u.order === Order.Nuke) return { key: 'nuke', name: 'Nuke', picture: 'nuke', ring: -1, share: walked(u), now: `${nukeIn(u, w)}s`, ready: true };
  if (u.order !== Order.Repair || u.target < 0) return null;
  const health = (share: number) => ({ share, now: `${Math.floor(100 * share)}%` });
  if (u.targetIsStruct) {
    const s = w.structures[u.target];
    return { key: `repair ${s.id}`, name: called(s), ...looks(s), ...health(s.hp / s.maxHp), repairs: s };
  }
  const v = w.units[u.target];
  return { key: `repair unit ${v.id}`, name: UNIT_STATS[v.type].name, picture: unitPicture(v.type), ring: -1, ...health(v.hp / w.maxHp(v.owner, v.type, v.elite)), repairs: v };
}

/** The picture of a building: a bunker has the sign of its tile on the roof. */
export const looks = (s: Structure): { picture: PictureName; ring: number } => ({ picture: structPicture(s.type, s.elite), ring: s.type === ST.Bunker ? s.ring : -1 });

/** What a building is good for, now that it stands: everybody can see that. */
export function purpose(s: Structure): Doing {
  switch (s.type) {
    case ST.Bunker: {
      const { name, plural } = UNIT_STATS[RING_SPAWN[s.ring]];
      if (s.retired) return { line: `Retired: room for ${STRUCT_ORDERS.retire.supply} more`, why: 'Your army can have that many more soldiers. It makes none itself until you reopen it' };
      return { line: `Makes ${s.elite ? 'elite ' : ''}${plural}`, why: `One ${name} every ${SPAWN.every} seconds, because it stands on a ${name} tile` };
    }
    case ST.Depot: return { line: `Makes room for ${supplyOf(s)} more soldiers`, why: s.upgraded ? '' : `Expand it, and there is room for another ${STRUCT_ORDERS.depot.supply}` };
    case ST.Sensor: return { line: 'Sees enemies through the fog' };
    case ST.Shield: return { line: 'Protects soldiers near it' };
    case ST.Turret: return { line: 'Shoots very fast, but not for long' };
    default: return { line: STRUCT_STATS[s.type].blurb };
  }
}

/** What is going on in a building. Nothing in those that only stand there, see `purpose`. */
export function workOf(s: Structure, w: World): Work {
  const p = w.players[s.owner];
  if (!s.built) return { line: `Ready in ${timeLeft(s)}s`, share: null, warn: false }; // the line of its health shows how far it is
  if (s.morph) {
    const total = STRUCT_ORDERS[s.morph].time * SIM_HZ;
    const what = { elite: 'Becoming elite', retire: 'Closing down', unretire: 'Reopening', depot: 'Expanding' }[s.morph];
    return { line: `${what}: ${Math.ceil(s.morphLeft / SIM_HZ)}s`, share: total ? 1 - s.morphLeft / total : 1, warn: false };
  }
  if (s.type === ST.Turret) {
    const left = s.expiresTick - w.tick;
    const life = p.level('turretLife') ? TURRET.lifeUpgraded : TURRET.life;
    return { line: `Burns out in ${Math.ceil(left / SIM_HZ)}s`, share: Math.min(1, left / (life * SIM_HZ)), warn: false };
  }
  if (s.type !== ST.Bunker) return { line: '', share: null, warn: false };
  if (!s.retired && p.supplyUsed >= p.supplyCap) return { line: 'Your army is full', why: 'It waits until there is room for more soldiers', share: null, warn: true };
  return { ...purpose(s), share: s.retired ? null : spawnFraction(s) ?? null, warn: false };
}

/** How many more soldiers an army can have because of this supply cache. */
export const supplyOf = (depot: Structure): number => SUPPLY.perDepot + (depot.upgraded ? STRUCT_ORDERS.depot.supply : 0);
