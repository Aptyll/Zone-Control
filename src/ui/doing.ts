import { RING_NAMES, RING_SPAWN, SENSOR, SHIELD, SIEGE, SIM_HZ, SPAWN, ST, STRUCT_ORDERS, STRUCT_STATS, SUPPLY, TILE, TURRET, U, UNIT_STATS, UT, type StructType } from '../config';
import { spawnFraction } from '../render/view';
import { Order, type Structure, type Unit } from '../sim/entities';
import { ringAt } from '../sim/map';
import type { World } from '../sim/world';
import { structPicture, unitPicture, type PictureName } from './portraits';

/** What a building is doing, how far along it is, and whether the player should do something about it. */
export interface Work { line: string; share: number | null; warn: boolean }

/** What a Builder works on. `share` is how much of it is done, `ring` the tile a bunker stands on, and `key` changes when it goes on to something else. */
export interface Job { key: string; picture: PictureName; ring: number; share: number; note: string }

/** What a unit is doing, and whether more orders wait. On a patrol none do: it just goes round. */
export function doing(u: Unit, w: World): string {
  const now = u.type === UT.Builder ? builder(u, w) : u.type === UT.Howitzer ? howitzer(u) : soldier(u, w.tick);
  const more = u.patrol ? 0 : u.path.length;
  return now + (more ? `. Then ${more} more order${more === 1 ? '' : 's'}` : '');
}

function soldier(u: Unit, tick: number): string {
  if (u.stimUntil > tick) return `Surge: faster for ${Math.ceil((u.stimUntil - tick) / SIM_HZ)}s`;
  if (u.patrol) return 'On patrol: fights everything on the way';
  switch (u.order) {
    case Order.Move: return 'Moving: does not stop to fight';
    case Order.AttackMove: return 'Attacking: fights everything on the way';
    case Order.AttackUnit: case Order.AttackStruct: return 'Attacking only the target you clicked';
    case Order.Return: return 'Going back to where it stood guard';
    default: return u.hold ? 'Holding this spot: shoots, but never chases' : 'Standing guard: fights whoever comes close';
  }
}

function howitzer(u: Unit): string {
  if (u.siege !== u.siegeGoal) return u.siegeGoal ? 'Digging in' : 'Packing up';
  return u.siege ? `Deployed: cannot move, or hit anything closer than ${Math.round(SIEGE.deployed.minRange / U)}` : 'Packed up: it can drive. Deploy it to wreck bunkers from far away';
}

function builder(u: Unit, w: World): string {
  if (u.order === Order.Nuke) return 'Going to call a nuke';
  if (u.order === Order.Repair && u.target >= 0) return `Repairing: ${(u.targetIsStruct ? STRUCT_STATS[w.structures[u.target].type] : UNIT_STATS[w.units[u.target].type]).name}`;
  const site = w.structures[u.buildSite];
  if (site) return `Building: ${STRUCT_STATS[site.type].name}`;
  if (u.buildType >= 0) return `On the way to build: ${STRUCT_STATS[u.buildType].name}`;
  return u.order === Order.Idle ? 'Waiting for a job' : 'Moving';
}

/** What a Builder builds, goes to build or repairs, or null while it does nothing that has a picture. */
export function jobOf(u: Unit, w: World): Job | null {
  const site = w.structures[u.buildSite];
  if (site) return { key: `site ${site.id}`, ...looks(site), share: site.progress, note: `${Math.ceil((1 - site.progress) * STRUCT_STATS[site.type].buildTime)}s left` };
  if (u.order === Order.Build && u.buildType >= 0) {
    const type = u.buildType as StructType;
    const ring = type === ST.Bunker ? ringAt(u.anchorX, u.anchorY) : -1;
    return { key: `plan ${type} ${ring}`, picture: structPicture(type), ring, share: 0, note: '' };
  }
  if (u.order !== Order.Repair || u.target < 0) return null;
  const note = 'health';
  if (u.targetIsStruct) {
    const s = w.structures[u.target];
    return { key: `repair ${s.id}`, ...looks(s), share: s.hp / s.maxHp, note };
  }
  const v = w.units[u.target];
  return { key: `repair unit ${v.id}`, picture: unitPicture(v.type), ring: -1, share: v.hp / w.maxHp(v.owner, v.type, v.elite), note };
}

/** The name of a building where there is little room, such as "Cache". */
export const shortName = (type: StructType): string => STRUCT_STATS[type].name.replace(/^(Supply|Sentry) | Tower$/g, '');

/** The picture of a building: a bunker has the sign of its tile on the roof. */
export const looks = (s: Structure): { picture: PictureName; ring: number } => ({ picture: structPicture(s.type, s.elite), ring: s.type === ST.Bunker ? s.ring : -1 });

export function workOf(s: Structure, w: World): Work {
  const p = w.players[s.owner];
  const idle = (line: string, warn = false): Work => ({ line, share: null, warn });
  if (!s.built) return { line: `Under construction: ${Math.floor(s.progress * 100)}%`, share: s.progress, warn: false };
  if (s.morph) {
    const total = STRUCT_ORDERS[s.morph].time * SIM_HZ;
    const what = { elite: 'Becoming elite', retire: 'Closing down', unretire: 'Reopening', depot: 'Expanding' }[s.morph];
    return { line: `${what}: ${Math.ceil(s.morphLeft / SIM_HZ)}s`, share: total ? 1 - s.morphLeft / total : 1, warn: false };
  }
  switch (s.type) {
    case ST.Turret: {
      const left = s.expiresTick - w.tick;
      const life = p.level('turretLife') ? TURRET.lifeUpgraded : TURRET.life;
      return { line: `Burns out in ${Math.ceil(left / SIM_HZ)}s`, share: Math.min(1, left / (life * SIM_HZ)), warn: false };
    }
    case ST.Bunker: {
      if (s.retired) return idle(`Retired: makes no soldiers, gives ${STRUCT_ORDERS.retire.supply} more supply`);
      if (p.supplyUsed >= p.supplyCap) return idle('Your army is full. It waits until there is room.', true);
      const unit = UNIT_STATS[RING_SPAWN[s.ring]].name;
      return { line: `Makes ${s.elite ? 'an elite' : 'a'} ${unit} every ${SPAWN.every} seconds (${RING_NAMES[s.ring].toLowerCase()})`, share: spawnFraction(s) ?? null, warn: false };
    }
    // their blurbs are for somebody who still has to decide whether to build one
    case ST.Depot: return idle(s.upgraded ? `Room for ${supplyOf(s)} more soldiers` : `Room for ${supplyOf(s)} more soldiers. Expand it for another ${STRUCT_ORDERS.depot.supply}`);
    case ST.Sensor: return idle(`Shows enemies through the fog, ${Math.floor(SENSOR.radius / TILE)} tiles around`);
    case ST.Shield: return idle(`Soldiers near it take ${SHIELD.armor} less damage from every shot`);
    default: return idle(STRUCT_STATS[s.type].blurb);
  }
}

/** How many more soldiers an army can have because of this supply cache. */
export const supplyOf = (depot: Structure): number => SUPPLY.perDepot + (depot.upgraded ? STRUCT_ORDERS.depot.supply : 0);
