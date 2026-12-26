import { STRUCT_STATS } from '../config';
import type { Game } from '../game';
import type { OrderKind } from '../render/feedback';
import { Order, type Structure, type Unit } from '../sim/entities';

/** One place on the way of a unit. */
export interface Stop {
  x: number;
  y: number;
  kind: OrderKind;
  /** The soldier or building that is the target there, by its id. */
  unit?: number;
  struct?: number;
  /** Half the width of what stands there or will be built there, or 0 for bare ground. */
  size: number;
  /** It stays there: it digs in or holds the spot. */
  stays?: boolean;
}

/** Where a bunker sends its new soldiers right now: a leader is wherever it walked meanwhile. */
export function rallyStops(g: Game, s: Structure): Stop[] {
  return s.rally.map(({ x, y, leader }) => {
    const u = leader && g.world.leading(leader);
    return u ? { x: u.x, y: u.y, kind: 'go', unit: u.id, size: u.radius } : { x, y, kind: 'go', size: 0 };
  });
}

/** Where a unit goes: its current order and everything planned after it. Without targets that the player cannot see. */
export function route(g: Game, u: Unit): Stop[] {
  const w = g.world;
  const stops: Stop[] = [];
  const at = (kind: OrderKind, x: number, y: number, size = 0) => stops.push({ x, y, kind, size });
  const target = (kind: OrderKind, id: number, isStruct: boolean, life?: number): void => {
    if (isStruct) {
      const s = w.structures[id];
      if (s?.alive && g.structVisibility(id) > 0) stops.push({ x: s.x, y: s.y, kind, struct: id, size: s.look });
    } else {
      const v = w.units[id];
      if (v?.alive && v.life === (life ?? v.life) && g.unitVisible(id)) stops.push({ x: v.x, y: v.y, kind, unit: id, size: v.radius });
    }
  };
  switch (u.order) {
    case Order.Move: at('go', u.goalX, u.goalY); break;
    case Order.AttackMove: at('attack', u.goalX, u.goalY); break;
    case Order.AttackUnit: case Order.AttackStruct: target('attack', u.target, u.targetIsStruct); break;
    case Order.Repair: target('go', u.target, u.targetIsStruct); break;
    case Order.Follow: if (u.leader) target('go', u.leader.unit, false, u.leader.life); break;
    case Order.Garrison: target('go', u.target, true); break;
    case Order.Build: at('go', u.anchorX, u.anchorY, STRUCT_STATS[u.buildType].size / 2); break;
    case Order.Nuke: at('attack', u.anchorX, u.anchorY); break;
  }
  for (const s of u.path) {
    switch (s.t) {
      case 'go': at(s.attack ? 'attack' : 'go', s.x, s.y); break;
      case 'attack': target('attack', s.target, s.isStruct, s.life); break;
      case 'repair': target('go', s.target, s.isStruct, s.life); break;
      case 'follow': target('go', s.unit, false, s.life); break;
      case 'enter': target('go', s.bunker, true); break;
      case 'build': at('go', s.x, s.y, STRUCT_STATS[s.type].size / 2); break;
      default: if (stops.length) stops[stops.length - 1].stays = true;
    }
  }
  if (u.patrol) stops.push(stops[0]); // and round again
  return stops;
}
