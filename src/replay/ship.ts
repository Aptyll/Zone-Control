import { SoloSim, type Sim } from './tape';
import { MatchSim } from '../net/sim';
import { AIController } from '../sim/ai';
import { Crowd } from '../sim/crowd';
import { Player, Projectile, Structure, Unit } from '../sim/entities';
import { Fog } from '../sim/fog';
import { Places } from '../sim/formation';
import { FrontRow } from '../sim/front';
import { MatchLog } from '../sim/matchLog';
import { Teamwork } from '../sim/partner';
import { Rng } from '../sim/rng';
import { Scout } from '../sim/scout';
import { SpatialHash } from '../sim/spatial';
import { Targeting } from '../sim/targeting';
import { Board, Corners, Heap, Turn, Way, Ways } from '../sim/ways';
import { World } from '../sim/world';
import { clone, visit } from './clone';

/**
 * A message between a page and its worker keeps what an object holds, but not what class it is. So the classes travel
 * beside it, as places in KINDS, which both sides have.
 */
export interface Shipped {
  sim: Sim;
  /** For each class of KINDS, the objects that are of it. */
  of: object[][];
}

/** Every class a match is made of. A new one in src/sim that holds a part of the match belongs here, and tests/replay.test.ts says so. */
const KINDS: object[] = [
  World, Unit, Structure, Projectile, Player, AIController, MatchSim, SoloSim, Crowd, Fog, FrontRow, Places, MatchLog, Teamwork, Rng, Scout, SpatialHash, Targeting, Board, Corners, Heap, Turn, Way, Ways,
].map((c) => c.prototype);

export function pack(sim: Sim): Shipped {
  const of: object[][] = KINDS.map(() => []);
  visit(sim, (o, kind) => {
    const i = KINDS.indexOf(kind);
    if (i < 0) throw new Error(`src/replay/ship.ts does not know the class ${kind.constructor.name}`);
    of[i].push(o);
  });
  return { sim, of };
}

/** A new match from it. It can be unpacked again and again. */
export function unpack({ sim, of }: Shipped): Sim {
  const kindOf = new Map<object, object>();
  of.forEach((list, i) => list.forEach((o) => kindOf.set(o, KINDS[i])));
  return clone(sim, kindOf);
}
