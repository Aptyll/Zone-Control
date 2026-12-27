import { MAP, NUKE, SENSOR, SHIELD, SIEGE, ST, TILE, TURRET, WATCHTOWER } from '../config';
import type { Game } from '../game';
import type { Camera } from './camera';
import { FEEDBACK, type ReachLook } from './feedback';
import { TEAM, rgba } from './palette';

const { reach: R } = FEEDBACK;

/** A circle on the floor that shows how far something reaches. */
export interface Reach { look: ReachLook; x: number; y: number; radius: number; color: string }
/** A square on the floor: a tile, or the place for a building. */
export interface Square { x: number; y: number; half: number; color: string; /** How much stronger than usual. */ strength?: number }

/** Every circle of this moment. Both renderers draw the same ones. */
export function reaches(game: Game): Reach[] {
  const w = game.world;
  const list: Reach[] = [];
  if (game.scenic) return list;
  const add = (look: ReachLook, { x, y }: { x: number; y: number }, radius: number, color: string) => list.push({ look, x, y, radius, color });
  const middle = { x: MAP.size / 2, y: MAP.size / 2 };
  const holder = w.watchtowerController();
  add(R.tower, middle, WATCHTOWER.captureRadius, holder < 0 ? R.pale : TEAM[holder]);
  list.push(...(game.scenario?.circles?.() ?? []));
  for (const s of w.structures) {
    if (s.type === ST.Shield && s.alive && s.built && game.structVisibility(s.id) === 1) add(R.dome, s, SHIELD.radius, TEAM[s.owner]);
  }
  for (const u of game.nukesCalled()) add(R.called, { x: u.anchorX, y: u.anchorY }, NUKE.radius, R.danger);
  const guns = game.selectedHowitzers();
  if (guns.length <= R.guns) {
    for (const id of guns) {
      const u = w.units[id];
      const [packed, far] = [w.siegeRange(false), w.siegeRange(true)];
      add(R.own, u, packed + (far - packed) * u.siege, TEAM[game.focus]);
      if (u.siegeGoal === 1) add(R.close, u, SIEGE.deployed.minRange * u.siege, R.danger);
    }
  }
  const { mode, overBoard } = game.input;
  if (!overBoard) return list;
  const [x, y] = game.input.mouseWorld();
  if (mode.kind === 'build') {
    const at = game.placement(mode.struct, x, y);
    // a turret is dropped from a distance: how far the Builder can throw it
    if (mode.struct === ST.Turret && at.builder) add(R.cast, at.builder, TURRET.castRange, R.pale);
    const reach = mode.struct === ST.Shield ? SHIELD.radius : mode.struct === ST.Sensor ? SENSOR.radius : mode.struct === ST.Turret ? TURRET.range : 0;
    if (reach) add(R.own, at, reach, TEAM[game.focus]);
  } else if (mode.kind === 'nuke') {
    const caller = w.units[game.nukeCaller(x, y)];
    if (caller) add(R.cast, caller, NUKE.castRange, R.pale);
    add(R.blast, { x, y }, NUKE.radius, R.danger);
  }
  return list;
}

/** The tile next to home that is kept free for a Howitzer, while something else is being placed. A lesson points at one spot, so there it shows only under the mouse. */
export function keptTile(game: Game): { x: number; y: number; half: number } | null {
  const { mode, overBoard } = game.input;
  if (mode.kind !== 'build' || !overBoard || mode.struct === ST.Turret || mode.struct === ST.GunSite) return null;
  if (game.scenario?.hidesTips && !game.world.keptForGun(game.focus, ...game.input.mouseWorld())) return null;
  const [x, y] = game.world.starts[game.focus].map((v) => (v < MAP.size / 2 ? TILE * 1.5 : MAP.size - TILE * 1.5));
  return game.world.keptForGun(game.focus, x, y) ? { x, y, half: TILE / 2 - FEEDBACK.square.inset } : null;
}

/** Every square of this moment. Both renderers draw the same ones. */
export function squares(game: Game): Square[] {
  const kept = keptTile(game);
  return [...(kept ? [{ ...kept, color: R.danger }] : []), ...(game.scenario?.squares?.() ?? [])];
}

/** Width of the line, in world units. `px` is the size of a pixel there. */
export const lineOf = (look: ReachLook, px: number): number => Math.max(look.minPx * px, look.line);
/** How many dashes go once around a circle, so that the last one meets the first. */
export const dashesOn = (radius: number): number => Math.round((2 * Math.PI * radius) / R.dash.every);

/** Paints a circle with plain 2D calls. */
export function drawReach(ctx: CanvasRenderingContext2D, cam: Pick<Camera, 'sx' | 'sy' | 'zoom'>, { look, x, y, radius, color }: Reach): void {
  const z = cam.zoom;
  const [sx, sy, r] = [cam.sx(x), cam.sy(y), radius * z];
  ctx.save();
  if (look.shade) {
    const g = ctx.createRadialGradient(sx, sy, Math.max(0, r - look.band! * z), sx, sy, r);
    for (const k of [0, 0.5, 1]) g.addColorStop(k, rgba(color, look.shade * k * k));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const line = lineOf(look, 1 / z) * z;
  const around = 2 * Math.PI * r;
  if (look.dashed) {
    const one = around / dashesOn(radius);
    ctx.setLineDash([one * R.dash.share, one * (1 - R.dash.share)]);
  }
  ctx.beginPath();
  ctx.arc(sx, sy, r - line / 2, 0, Math.PI * 2);
  for (const [dx, dy] of look.ticks ? [[1, 0], [0, 1], [-1, 0], [0, -1]] : []) {
    ctx.moveTo(sx + dx * r, sy + dy * r);
    ctx.lineTo(sx + dx * (r - look.ticks! * z), sy + dy * (r - look.ticks! * z));
  }
  ctx.globalAlpha = look.alpha;
  if (!look.dashed) {
    ctx.strokeStyle = FEEDBACK.outline;
    ctx.lineWidth = line + 2;
    ctx.stroke();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = line;
  ctx.stroke();
  ctx.restore();
}

/** The spot where a nuke will land: four short lines around it, over everything that stands there. */
export function drawCross(ctx: CanvasRenderingContext2D, cam: Pick<Camera, 'sx' | 'sy' | 'zoom'>, x: number, y: number): void {
  const { from, to, line } = R.cross;
  const [sx, sy, z] = [cam.sx(x), cam.sy(y), cam.zoom];
  ctx.save();
  for (const [color, more] of [[FEEDBACK.outline, 1], [R.danger, 0]] as const) {
    ctx.beginPath();
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      ctx.moveTo(sx + dx * (from * z - more), sy + dy * (from * z - more));
      ctx.lineTo(sx + dx * (to * z + more), sy + dy * (to * z + more));
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = line + 2 * more;
    ctx.stroke();
  }
  ctx.restore();
}
