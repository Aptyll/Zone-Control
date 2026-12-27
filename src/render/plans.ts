import { ST } from '../config';
import type { Game } from '../game';
import { places } from '../input/groups';
import { rallyStops, route, type Stop } from '../input/route';
import { Order, type Unit } from '../sim/entities';
import type { Camera } from './camera';
import { FEEDBACK, MARKS, strokeMark, traceCorners, type OrderKind, type Spot } from './feedback';
import { rgba } from './palette';

const { plan } = FEEDBACK;

/**
 * Where everybody is going: new soldiers from the selected bunkers, and while Shift is down everybody selected. Both
 * renderers use it.
 */
export function drawPlans(ctx: CanvasRenderingContext2D, cam: Camera, g: Game, time: number): void {
  const w = g.world;
  ctx.save();
  ctx.lineCap = 'butt';
  for (const id of g.selStructs) {
    const s = w.structures[id];
    if (s.type !== ST.Bunker || !s.rally.length) continue;
    let from: Spot & { size: number } = { x: s.x, y: s.y, size: s.look };
    for (const to of rallyStops(g, s)) {
      drawLeg(ctx, cam, from, to, 'go', time);
      if (to.unit !== undefined) drawStop(ctx, cam, to);
      from = to;
    }
  }
  const units = [...g.selection].map((id) => w.units[id]).filter((u) => g.input.shift || u.order === Order.Nuke || w.plannedBy(u).length);
  if (units.length) drawRoutes(ctx, cam, g, units, time);
  ctx.restore();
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

/** A point on the ground, or the marks around a target. Planned buildings are drawn anyway. */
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
