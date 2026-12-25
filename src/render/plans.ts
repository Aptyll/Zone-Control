import { ST, STRUCT_STATS } from '../config';
import type { Game } from '../game';
import { places } from '../input/groups';
import { route, type Stop } from '../input/route';
import type { Unit } from '../sim/entities';
import type { Camera } from './camera';
import { FEEDBACK, MARKS, strokeMark, traceCorners, type OrderKind, type Spot } from './feedback';
import { TEAM, rgba } from './palette';

const { plan } = FEEDBACK;

/**
 * What the player has planned: outlines of buildings that are not placed yet, the way of new soldiers from the selected
 * bunkers, and while Shift is down the way of everybody selected. Both renderers use it.
 */
export function drawPlans(ctx: CanvasRenderingContext2D, cam: Camera, g: Game, time: number): void {
  const w = g.world;
  for (let i = 0; i < w.unitHigh; i++) {
    const u = w.units[i];
    if (u.alive && g.mine(u.owner)) for (const s of w.plannedBy(u)) drawSite(ctx, cam, s.x, s.y, STRUCT_STATS[s.type].size / 2, TEAM[u.owner]);
  }
  ctx.save();
  ctx.lineCap = 'butt';
  for (const id of g.selStructs) {
    const s = w.structures[id];
    if (s.type !== ST.Bunker || s.rallyX < 0) continue;
    let from: Spot & { size: number } = { x: s.x, y: s.y, size: s.look };
    for (const q of [{ x: s.rallyX, y: s.rallyY }, ...s.rallyPath]) {
      const to = { ...q, size: 0 };
      drawLeg(ctx, cam, from, to, 'go', time);
      from = to;
    }
  }
  const units = [...g.selection].map((id) => w.units[id]).filter((u) => g.input.shift || w.plannedBy(u).length);
  if (units.length) drawRoutes(ctx, cam, g, units, time);
  ctx.restore();
}

/** The outline of a building that a Builder is going to place. */
function drawSite(ctx: CanvasRenderingContext2D, cam: Camera, x: number, y: number, half: number, color: string): void {
  const z = cam.zoom;
  const at = [cam.sx(x - half), cam.sy(y - half), 2 * half * z, 2 * half * z] as const;
  ctx.setLineDash([0.4 * z, 0.3 * z]);
  ctx.strokeStyle = rgba(color, 0.8);
  ctx.lineWidth = Math.max(1, 0.12 * z);
  ctx.strokeRect(...at);
  ctx.fillStyle = rgba(color, 0.1);
  ctx.fillRect(...at);
  ctx.setLineDash([]);
}

/** The ways of several units. Whoever goes the same way shares one line, so an army is as easy to read as one soldier. */
function drawRoutes(ctx: CanvasRenderingContext2D, cam: Camera, g: Game, units: Unit[], time: number): void {
  const stops: Stop[] = [];
  /** The place of one soldier in a group can differ a little from that of the others. */
  const shared = (s: Stop): number => {
    const known = stops.findIndex((o) => o.kind === s.kind && o.unit === s.unit && o.struct === s.struct && Math.hypot(o.x - s.x, o.y - s.y) < plan.same);
    return known < 0 ? stops.push(s) - 1 : known;
  };
  const legs = new Map<string, [from: number, to: number]>();
  const starts = new Map<number, Unit[]>();
  for (const u of units) {
    let from = -1;
    for (const s of route(g, u)) {
      const to = shared(s);
      if (from < 0) starts.set(to, [...(starts.get(to) ?? []), u]);
      else legs.set(`${from} ${to}`, [from, to]);
      from = to;
    }
  }
  for (const [to, group] of starts) {
    // (at no tick is anybody under fire, so everyone counts the same)
    for (const from of places(group, plan.together, Infinity)) drawLeg(ctx, cam, { ...from, size: 0 }, stops[to], stops[to].kind, time);
  }
  for (const [from, to] of legs.values()) drawLeg(ctx, cam, stops[from], stops[to], stops[to].kind, time);
  for (const s of stops) drawStop(ctx, cam, s);
}

/** A dashed line that runs toward the next stop. Dashes count from there, so that lines which end at the same stop and lie on each other look like one. */
function drawLeg(ctx: CanvasRenderingContext2D, cam: Camera, a: Spot & { size: number }, b: Spot & { size: number }, kind: OrderKind, time: number): void {
  const z = cam.zoom;
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const from = a.size / d;
  const to = 1 - b.size / d;
  if (!(from < to)) return;
  const at = (k: number) => [cam.sx(a.x + (b.x - a.x) * k), cam.sy(a.y + (b.y - a.y) * k)] as const;
  const start = at(from);
  const stop = at(1);
  const [on, off] = plan.dash;
  ctx.setLineDash([on * z, off * z]);
  ctx.lineDashOffset = (on - ((time * plan.speed) % (on + off))) * z - Math.hypot(stop[0] - start[0], stop[1] - start[1]);
  ctx.strokeStyle = rgba(FEEDBACK[kind], plan.alpha);
  ctx.lineWidth = Math.max(plan.minPx, plan.line * z);
  ctx.beginPath();
  ctx.moveTo(...start);
  ctx.lineTo(...at(to));
  ctx.stroke();
  ctx.setLineDash([]);
}

/** A point on the ground, or the marks around a target. Building sites have their own outline. */
function drawStop(ctx: CanvasRenderingContext2D, cam: Camera, s: Stop): void {
  const x = cam.sx(s.x);
  const y = cam.sy(s.y);
  if (s.size) {
    if (s.unit === undefined && s.struct === undefined) return;
    ctx.beginPath();
    if (s.struct === undefined) ctx.arc(x, y, (s.size + FEEDBACK.unitGap) * cam.zoom, 0, Math.PI * 2);
    else traceCorners(ctx, x, y, (s.size + FEEDBACK.buildingGap) * cam.zoom);
    strokeMark(ctx, Math.max(plan.minPx, plan.line * cam.zoom), MARKS.soft[s.kind]);
    return;
  }
  const r = Math.max(plan.minDot, plan.dot * cam.zoom);
  const width = Math.max(plan.minPx, plan.line * cam.zoom);
  ctx.beginPath();
  if (s.kind === 'attack') {
    const arm = r * plan.cross;
    ctx.moveTo(x - arm, y);
    ctx.lineTo(x + arm, y);
    ctx.moveTo(x, y - arm);
    ctx.lineTo(x, y + arm);
    ctx.strokeStyle = FEEDBACK.attack;
    ctx.lineWidth = r * 0.8;
    ctx.stroke();
  } else {
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = FEEDBACK.go;
    ctx.fill();
  }
  if (!s.stays) return;
  ctx.beginPath();
  ctx.arc(x, y, r * plan.stays, 0, Math.PI * 2);
  strokeMark(ctx, width, MARKS.soft[s.kind]);
}
