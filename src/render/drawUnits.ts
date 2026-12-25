import { MAX_PLAYERS, UT, type UnitType } from '../config';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { FEEDBACK, SelectionPop, strokeSelection, type Pointed } from './feedback';
import { HEALTH, TEAM, TEAM_LIGHT, barShown } from './palette';
import { traceUnitShape } from './shapes';

const buckets: number[][] = Array.from({ length: MAX_PLAYERS * 6 }, () => []);
const damaged: number[] = [];
const selectedBuf: number[] = [];
const pointedBuf: number[] = [];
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
  selected: Set<number>,
  pointed: Pointed,
  sensorOnly: (id: number) => boolean,
  time: number,
): void {
  pop.keep(selected);
  const z = cam.zoom;
  const b = cam.bounds(2);
  for (const arr of buckets) arr.length = 0;
  damaged.length = 0;
  selectedBuf.length = 0;
  pointedBuf.length = 0;
  const units = world.units;
  for (let i = 0; i < world.unitHigh; i++) {
    const u = units[i];
    if (!u.alive) continue;
    const x = u.px + (u.x - u.px) * alpha;
    const y = u.py + (u.y - u.py) * alpha;
    if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
    if (!visible(i)) continue;
    buckets[u.owner * 6 + u.type].push(i);
    if (barShown(u.hp / world.maxHp(u.owner, u.type))) damaged.push(i);
    if (selected.has(i)) selectedBuf.push(i);
    else if (pointed.units.has(i)) pointedBuf.push(i);
  }

  // rings under selected units, and under what the next click would hit
  for (const list of [selectedBuf, pointedBuf]) {
    if (!list.length) continue;
    ctx.beginPath();
    for (const i of list) {
      const u = units[i];
      const x = cam.sx(u.px + (u.x - u.px) * alpha);
      const y = cam.sy(u.py + (u.y - u.py) * alpha);
      const r = (u.radius + FEEDBACK.unitGap) * (list === selectedBuf ? pop.scale(i, time) : 1) * z;
      ctx.moveTo(x + r, y);
      ctx.ellipse(x, y, r, r, 0, 0, Math.PI * 2);
    }
    strokeSelection(ctx, Math.max(1.2, 0.09 * z), list === selectedBuf ? undefined : pointed.kind);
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

export function drawProjectiles(ctx: CanvasRenderingContext2D, world: World, cam: Camera, alpha: number, visibleAt: (x: number, y: number) => boolean): void {
  const z = cam.zoom;
  const b = cam.bounds(2);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (let p = 0; p < MAX_PLAYERS; p++) {
    let heavy = false;
    const paths: Path2D[] = [];
    for (let i = 0; i < world.projHigh; i++) {
      const pr = world.projectiles[i];
      if (!pr.alive || pr.owner !== p) continue;
      const x = pr.px + (pr.x - pr.px) * alpha;
      const y = pr.py + (pr.y - pr.py) * alpha;
      if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
      if (!visibleAt(x, y)) continue;
      if (pr.splash > 0) {
        heavy = true;
        continue;
      }
      const type = pr.srcType;
      const dx = pr.tx - x;
      const dy = pr.ty - y;
      const d = Math.hypot(dx, dy) || 1;
      const len = Math.min(STREAK[type][0], Math.hypot(x - pr.sx, y - pr.sy));
      const path = (paths[type] ??= new Path2D());
      path.moveTo(cam.sx(x - (dx / d) * len), cam.sy(y - (dy / d) * len));
      path.lineTo(cam.sx(x), cam.sy(y));
    }
    ctx.strokeStyle = TEAM_LIGHT[p];
    paths.forEach((path, type) => {
      ctx.lineWidth = Math.max(1, STREAK[type][1] * z);
      ctx.stroke(path);
    });
    if (heavy) {
      ctx.beginPath();
      for (let i = 0; i < world.projHigh; i++) {
        const pr = world.projectiles[i];
        if (!pr.alive || pr.owner !== p || pr.splash <= 0) continue;
        const x = pr.px + (pr.x - pr.px) * alpha;
        const y = pr.py + (pr.y - pr.py) * alpha;
        if (!visibleAt(x, y)) continue;
        const r = Math.max(2, 0.35 * z);
        ctx.moveTo(cam.sx(x) + r, cam.sy(y));
        ctx.arc(cam.sx(x), cam.sy(y), r, 0, Math.PI * 2);
      }
      ctx.fillStyle = TEAM_LIGHT[p];
      ctx.fill();
    }
  }
  ctx.restore();
}
