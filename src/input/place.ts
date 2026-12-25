import { BUILD, MAP, STRUCT_STATS, type StructType } from '../config';
import type { Unit } from '../sim/entities';
import { World, clamp } from '../sim/world';

export interface Place { x: number; y: number; err: string }

/**
 * Where a building goes with the mouse at (x, y), or why it cannot. When it does not fit right under the mouse, it
 * slides to the nearest place that is free, as long as the mouse stays on it: a bunker has to keep inside one tile, and
 * that alone would refuse half of a free tile. What is allowed stays up to the match.
 */
export function settle(w: World, player: number, type: StructType, x: number, y: number, ignore?: Unit): Place {
  const why = (px: number, py: number) => w.placementError(player, type, px, py, ignore);
  const half = STRUCT_STATS[type].size / 2;
  const edge = BUILD.edgeGap + half;
  x = clamp(x, edge, MAP.size - edge);
  y = clamp(y, edge, MAP.size - edge);
  const [sx, sy] = World.snap(type, x, y);
  const err = why(sx, sy);
  if (!err) return { x: sx, y: sy, err };
  const reach = half + 0.5; // places are one step apart, so the mouse may be half a step beside it
  const near: Array<{ x: number; y: number; d: number }> = [];
  for (let px = sx - Math.ceil(reach); px <= x + reach; px++) {
    for (let py = sy - Math.ceil(reach); py <= y + reach; py++) {
      if (px >= x - reach && py >= y - reach) near.push({ x: px, y: py, d: Math.hypot(px - x, py - y) });
    }
  }
  const free = near.sort((a, b) => a.d - b.d).find((p) => !why(p.x, p.y));
  return free ? { x: free.x, y: free.y, err: '' } : { x: sx, y: sy, err };
}
