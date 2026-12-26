import { MAX_PLAYERS, UT, type UnitType } from '../config';
import type { Unit } from '../sim/entities';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import type { QuickShot } from './effects';
import { FEEDBACK, MARKS, SelectionPop, strokeMark, type Mark } from './feedback';
import { HEALTH, TEAM, TEAM_LIGHT, barShown } from './palette';
import { traceUnitShape } from './shapes';
import { openAt, type Words } from './words';

const buckets: number[][] = Array.from({ length: MAX_PLAYERS * 6 }, () => []);
const damaged: number[] = [];
const marked = [MARKS.firm.go, MARKS.firm.attack, MARKS.soft.go, MARKS.soft.attack].map((mark) => ({ mark, ids: [] as number[] }));
const pop = new SelectionPop();

/**
 * Draws every visible unit, batched into one path per (player, unit type) so 800+ units
 * cost only a few dozen fill calls.
 */
export function drawUnits(
  ctx: CanvasRenderingContext2D,
  world: World,
  cam: Camera,
  alpha: number,
  visible: (id: number) => boolean,
  markOf: (u: Unit) => Mark | null,
  sensorOnly: (id: number) => boolean,
  time: number,
  words: readonly Words[],
): void {
  const units = world.units;
  pop.keep((id) => markOf(units[id])?.soft === false);
  const z = cam.zoom;
  const b = cam.bounds(2);
  for (const arr of buckets) arr.length = 0;
  damaged.length = 0;
  for (const m of marked) m.ids.length = 0;
  for (let i = 0; i < world.unitHigh; i++) {
    const u = units[i];
    if (!u.alive) continue;
    const x = u.px + (u.x - u.px) * alpha;
    const y = u.py + (u.y - u.py) * alpha;
    if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
    if (!visible(i)) continue;
    buckets[u.owner * 6 + u.type].push(i);
    if (barShown(u.hp / world.maxHp(u.owner, u.type)) && openAt(words, cam.sx(x), cam.sy(y)) > 0.5) damaged.push(i);
    const mark = markOf(u);
    if (mark) marked.find((m) => m.mark === mark)!.ids.push(i);
  }

  const U = FEEDBACK.unit;
  // rings under units that are selected, looked at, or what the next click would hit
  for (const { mark, ids } of marked) {
    if (!ids.length) continue;
    ctx.beginPath();
    for (const i of ids) {
      const u = units[i];
      const x = cam.sx(u.px + (u.x - u.px) * alpha);
      const y = cam.sy(u.py + (u.y - u.py) * alpha);
      const r = u.radius * U.size * (mark.soft ? 1 : pop.scale(i, time)) * z;
      ctx.moveTo(x + r, y);
      ctx.ellipse(x, y, r, r, 0, 0, Math.PI * 2);
    }
    ctx.globalAlpha = U.alpha;
    strokeMark(ctx, Math.max(U.minPx, U.line * z), mark);
    ctx.globalAlpha = 1;
  }

  for (let p = 0; p < MAX_PLAYERS; p++) {
    for (let t = 0; t < 6; t++) {
      const list = buckets[p * 6 + t];
      if (!list.length) continue;
      const type = t as UnitType;
      ctx.beginPath();
      for (const i of list) {
        const u = units[i];
        const x = cam.sx(u.px + (u.x - u.px) * alpha);
        const y = cam.sy(u.py + (u.y - u.py) * alpha);
        traceUnitShape(ctx, type, x, y, u.radius * z, u.facing);
      }
      ctx.fillStyle = TEAM[p];
      ctx.fill();
      ctx.strokeStyle = TEAM_LIGHT[p];
      ctx.lineWidth = Math.max(0.8, 0.07 * z);
      ctx.stroke();
      if (type === UT.Howitzer || type === UT.Sniper) {
        // barrels
        ctx.beginPath();
        for (const i of list) {
          const u = units[i];
          const x = cam.sx(u.px + (u.x - u.px) * alpha);
          const y = cam.sy(u.py + (u.y - u.py) * alpha);
          const gun = type === UT.Howitzer;
          const len = (type === UT.Howitzer ? 1.7 : 1.25) + (gun ? 0.7 * u.siege : 0);
          const aim = gun ? u.turret : u.facing;
          ctx.moveTo(x, y);
          ctx.lineTo(x + Math.cos(aim) * u.radius * z * len, y + Math.sin(aim) * u.radius * z * len);
          if (gun && u.siege > 0) {
            // trail legs swing out behind the hull while it deploys
            for (const s of [-1, 1]) {
              const a = u.facing + Math.PI - s * 0.55 * u.siege;
              ctx.moveTo(x, y);
              ctx.lineTo(x + Math.cos(a) * u.radius * z * (1 + 0.9 * u.siege), y + Math.sin(a) * u.radius * z * (1 + 0.9 * u.siege));
            }
          }
        }
        ctx.strokeStyle = TEAM_LIGHT[p];
        ctx.lineWidth = Math.max(1.2, (type === UT.Howitzer ? 0.32 : 0.14) * z);
        ctx.stroke();
      }
      if (type === UT.Builder && z >= 6) {
        ctx.beginPath();
        for (const i of list) {
          const u = units[i];
          const x = cam.sx(u.px + (u.x - u.px) * alpha);
          const y = cam.sy(u.py + (u.y - u.py) * alpha);
          ctx.moveTo(x + u.radius * z * 0.25, y);
          ctx.arc(x, y, u.radius * z * 0.25, 0, Math.PI * 2);
        }
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
    }
  }

  // units seen only through a sensor tower get a pulsing outline
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  let anySensor = false;
  for (let p = 0; p < MAX_PLAYERS; p++) {
    for (let t = 0; t < 6; t++) {
      for (const i of buckets[p * 6 + t]) {
        if (!sensorOnly(i)) continue;
        anySensor = true;
        const u = units[i];
        const x = cam.sx(u.px + (u.x - u.px) * alpha);
        const y = cam.sy(u.py + (u.y - u.py) * alpha);
        const r = (u.radius + 0.5) * z;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
    }
  }
  if (anySensor) ctx.stroke();

  // health bars on damaged units
  if (damaged.length && z >= 5) {
    const h = Math.max(2, 0.15 * z);
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.beginPath();
    for (const i of damaged) {
      const u = units[i];
      const x = cam.sx(u.px + (u.x - u.px) * alpha);
      const y = cam.sy(u.py + (u.y - u.py) * alpha) - (u.radius + 0.55) * z;
      const w = Math.max(6, u.radius * 2.1 * z);
      ctx.rect(x - w / 2 - 1, y - 1, w + 2, h + 2);
    }
    ctx.fill();
    for (const pass of [0, 1, 2]) {
      ctx.fillStyle = pass === 0 ? HEALTH.high : pass === 1 ? HEALTH.mid : HEALTH.low;
      ctx.beginPath();
      for (const i of damaged) {
        const u = units[i];
        const f = Math.max(0, u.hp / world.maxHp(u.owner, u.type));
        const band = f > 0.6 ? 0 : f > 0.3 ? 1 : 2;
        if (band !== pass) continue;
        const x = cam.sx(u.px + (u.x - u.px) * alpha);
        const y = cam.sy(u.py + (u.y - u.py) * alpha) - (u.radius + 0.55) * z;
        const w = Math.max(6, u.radius * 2.1 * z);
        ctx.rect(x - w / 2, y, w * f, h);
      }
      ctx.fill();
    }
  }
}

/** Length and width of each weapon's streak: short for rifles and pistols, fat for the Brute, long and thin for the Sniper. */
const STREAK: Record<number, [length: number, width: number]> = {
  [UT.Trooper]: [1.4, 0.12], [UT.Raider]: [1.0, 0.2], [UT.Brute]: [0.7, 0.42], [UT.Sniper]: [5.5, 0.1], [UT.Howitzer]: [1.6, 0.4],
};

/** Everything in the air, and the streaks of shots that hit at once. */
export function drawProjectiles(ctx: CanvasRenderingContext2D, world: World, cam: Camera, alpha: number, visibleAt: (x: number, y: number) => boolean, quick: readonly QuickShot[]): void {
  const z = cam.zoom;
  const b = cam.bounds(2);
  const paths: Path2D[][] = [];
  const shells: Path2D[] = [];
  const shown = (x: number, y: number) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && visibleAt(x, y);
  // a streak with its head at (x, y), on the way from (sx, sy) to (tx, ty)
  const streak = (owner: number, type: number, sx: number, sy: number, x: number, y: number, tx: number, ty: number) => {
    if (!shown(x, y)) return;
    const d = Math.hypot(tx - sx, ty - sy) || 1;
    const len = Math.min(STREAK[type][0], Math.hypot(x - sx, y - sy));
    const path = ((paths[owner] ??= [])[type] ??= new Path2D());
    path.moveTo(cam.sx(x - ((tx - sx) / d) * len), cam.sy(y - ((ty - sy) / d) * len));
    path.lineTo(cam.sx(x), cam.sy(y));
  };
  for (let i = 0; i < world.projHigh; i++) {
    const p = world.projectiles[i];
    if (!p.alive) continue;
    const x = p.px + (p.x - p.px) * alpha;
    const y = p.py + (p.y - p.py) * alpha;
    if (p.splash <= 0) streak(p.owner, p.srcType, p.sx, p.sy, x, y, p.tx, p.ty);
    else if (shown(x, y)) {
      const r = Math.max(2, 0.35 * z);
      const path = (shells[p.owner] ??= new Path2D());
      path.moveTo(cam.sx(x) + r, cam.sy(y));
      path.arc(cam.sx(x), cam.sy(y), r, 0, Math.PI * 2);
    }
  }
  for (const s of quick) {
    const q = Math.min(1, s.t / s.dur);
    streak(s.owner, s.type, s.sx, s.sy, s.sx + (s.x - s.sx) * q, s.sy + (s.y - s.sy) * q, s.x, s.y);
  }
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (let p = 0; p < MAX_PLAYERS; p++) {
    ctx.strokeStyle = ctx.fillStyle = TEAM_LIGHT[p];
    paths[p]?.forEach((path, type) => {
      ctx.lineWidth = Math.max(1, STREAK[type][1] * z);
      ctx.stroke(path);
    });
    if (shells[p]) ctx.fill(shells[p]);
  }
  ctx.restore();
}
