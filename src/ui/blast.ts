import { NUKE, UNIT_STATS } from '../config';
import { count } from '../profile/text';
import type { SimEvent } from '../sim/entities';
import type { World } from '../sim/world';
import { called } from './doing';

/** What a nuke hit, in words. To be asked in the step in which it goes off, while the deaths it causes are still among the events. */
type Blast = Extract<SimEvent, { t: 'nukeBlast' }>;

const reaches = (b: Blast, x: number, y: number) => Math.hypot(x - b.x, y - b.y) <= NUKE.radius;
const fallen = (w: World, b: Blast, side: number) =>
  w.events.filter((e): e is Extract<SimEvent, { t: 'death' }> => e.t === 'death' && e.killer === b.owner && w.allied(e.owner, side) && reaches(b, e.x, e.y));

/**
 * What it did, for those who called it, to stand behind "Your nuke". It kills soldiers and takes only a part of a building's health,
 * so without a kill this says what is left: "0 kills" sounded like a miss.
 */
export function nukeDid(w: World, b: Blast): string {
  if (b.kills) return `hit. ${count(b.kills, 'kill')}, +${b.minerals} minerals`;
  const foe = (o: { owner: number; lastHitTick: number }) => o.lastHitTick === w.tick && !w.allied(o.owner, b.owner);
  const buildings = w.structures.filter((s) => foe(s) && w.distToStruct(s, b.x, b.y) <= NUKE.radius);
  const fell = buildings.filter((s) => !s.alive);
  if (fell.length) return `destroyed ${fell.length > 1 ? `${fell.length} buildings` : `a ${called(fell[0])}`}. +${b.minerals} minerals`;
  const units = w.units.filter((u) => u.alive && foe(u) && reaches(b, u.x, u.y));
  const [largest] = [
    ...buildings.map((s) => ({ name: called(s), hp: s.hp, of: s.maxHp })),
    ...units.map((u) => ({ name: UNIT_STATS[u.type].name, hp: u.hp, of: w.maxHp(u.owner, u.type, u.elite) })),
  ].sort((one, other) => other.of - one.of);
  if (largest) return `hit a ${largest.name}. It has ${Math.max(1, Math.round((100 * largest.hp) / largest.of))}% left`;
  const friends = fallen(w, b, b.owner).length;
  return friends ? `hit friends. ${count(friends, 'soldier')} lost` : 'hit nothing';
}

/** How many soldiers an enemy's nuke cost the player, and whether it hit anything of their side at all. */
export function nukeTook(w: World, b: Blast, me: number, mine: (player: number) => boolean): { lost: number; hit: boolean } {
  const fell = fallen(w, b, me);
  return {
    lost: fell.filter((e) => mine(e.owner)).length,
    hit: fell.length > 0 || w.structures.some((s) => s.lastHitTick === w.tick && w.allied(s.owner, me) && w.distToStruct(s, b.x, b.y) <= NUKE.radius),
  };
}
