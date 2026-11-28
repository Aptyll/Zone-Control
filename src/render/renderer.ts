import { MAP, RING_NAMES, RING_SPAWN, ST, UNIT_STATS } from '../config';
import type { Structure } from '../sim/entities';
import { WATCHTOWER_RADIUS } from '../sim/map';
import type { World } from '../sim/world';
import type { Game } from '../game';
import type { Camera } from './camera';
import { GROUND, TEAM, TEAM_DARK, TEAM_LIGHT, rgba } from './palette';
import { traceUnitShape } from './shapes';

export interface RockShape {
  x: number;
  y: number;
  pts: Array<[number, number]>;
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private rockShapes: RockShape[] = [];
  time = 0; // seconds, for animation
  fogCanvas: HTMLCanvasElement | null = null;

  constructor(canvas: HTMLCanvasElement, world: World) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
    this.buildRockShapes(world);
  }

  private buildRockShapes(world: World): void {
    let seed = 7;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    this.rockShapes = world.map.rocks.map((r) => {
      const pts: Array<[number, number]> = [];
      const n = 9;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand() * 0.3;
        const rr = r.r * (0.88 + rand() * 0.24);
        pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
      }
      return { x: r.x, y: r.y, pts };
    });
  }

  resize(cam: Camera): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    cam.w = w;
    cam.h = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
  }

  beginFrame(): void {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  drawGround(cam: Camera): void {
    const ctx = this.ctx;
    ctx.fillStyle = GROUND.void;
    ctx.fillRect(0, 0, cam.w, cam.h);
    const c = MAP.size / 2;
    const z = cam.zoom;
    // ring fills, outermost first
    for (let i = 0; i < 4; i++) {
      const h = MAP.ringOuterHalf[i];
      ctx.fillStyle = GROUND.ring[i];
      ctx.fillRect(cam.sx(c - h), cam.sy(c - h), 2 * h * z, 2 * h * z);
    }
    // grid
    const b = cam.bounds(1);
    ctx.strokeStyle = GROUND.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const step = 10;
    for (let x = Math.max(0, Math.ceil(b.x0 / step) * step); x <= Math.min(MAP.size, b.x1); x += step) {
      const sx = Math.round(cam.sx(x)) + 0.5;
      ctx.moveTo(sx, cam.sy(Math.max(0, b.y0)));
      ctx.lineTo(sx, cam.sy(Math.min(MAP.size, b.y1)));
    }
    for (let y = Math.max(0, Math.ceil(b.y0 / step) * step); y <= Math.min(MAP.size, b.y1); y += step) {
      const sy = Math.round(cam.sy(y)) + 0.5;
      ctx.moveTo(cam.sx(Math.max(0, b.x0)), sy);
      ctx.lineTo(cam.sx(Math.min(MAP.size, b.x1)), sy);
    }
    ctx.stroke();
    // glowing ring boundaries
    for (let i = 0; i < 4; i++) {
      const h = MAP.ringOuterHalf[i];
      const x = cam.sx(c - h);
      const y = cam.sy(c - h);
      const s = 2 * h * z;
      ctx.strokeStyle = rgba(GROUND.ringLine[i], 0.12);
      ctx.lineWidth = Math.max(4, 0.9 * z);
      ctx.strokeRect(x, y, s, s);
      ctx.strokeStyle = rgba(GROUND.ringLine[i], 0.7);
      ctx.lineWidth = Math.max(1, 0.12 * z);
      ctx.strokeRect(x, y, s, s);
    }
    this.drawRingLabels(cam);
  }

  private drawRingLabels(cam: Camera): void {
    const ctx = this.ctx;
    const z = cam.zoom;
    if (z < 6) return;
    const c = MAP.size / 2;
    const alpha = Math.min(0.55, (z - 6) / 10 + 0.25);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const size = Math.max(10, Math.min(22, 1.5 * z));
    ctx.font = `600 ${size}px Rajdhani, "Segoe UI", system-ui, sans-serif`;
    for (let i = 0; i < 4; i++) {
      const outer = MAP.ringOuterHalf[i];
      const inner = i < 3 ? MAP.ringOuterHalf[i + 1] : 0;
      const mid = i < 3 ? (outer + inner) / 2 : 10;
      const label = `${RING_NAMES[i].toUpperCase()}  ·  ${UNIT_STATS[RING_SPAWN[i]].plural.toUpperCase()}`;
      ctx.fillStyle = rgba(GROUND.ringLine[i], alpha);
      // label on all four sides of each ring band
      // outer ring labels sit off-center so they don't overlap the edge chokepoint rocks
      const o = i === 0 ? 42 : 0;
      const spots: Array<[number, number, number]> = i < 3
        ? [[c - o, c - mid, 0], [c + o, c + mid, 0], [c - mid, c + o, -Math.PI / 2], [c + mid, c - o, Math.PI / 2]]
        : [[c, c - mid, 0], [c, c + mid, 0]];
      for (const [wx, wy, rot] of spots) {
        const sx = cam.sx(wx);
        const sy = cam.sy(wy);
        if (sx < -300 || sy < -300 || sx > cam.w + 300 || sy > cam.h + 300) continue;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(rot);
        ctx.fillText(label, 0, 0);
        ctx.restore();
      }
    }
  }

  drawRocks(cam: Camera): void {
    const ctx = this.ctx;
    const z = cam.zoom;
    const b = cam.bounds(6);
    for (const r of this.rockShapes) {
      if (r.x < b.x0 || r.x > b.x1 || r.y < b.y0 || r.y > b.y1) continue;
      const sx = cam.sx(r.x);
      const sy = cam.sy(r.y);
      ctx.beginPath();
      r.pts.forEach(([px, py], i) => (i ? ctx.lineTo(sx + px * z, sy + py * z) : ctx.moveTo(sx + px * z, sy + py * z)));
      ctx.closePath();
      ctx.fillStyle = GROUND.rockFill;
      ctx.fill();
      ctx.lineWidth = Math.max(1, 0.15 * z);
      ctx.strokeStyle = GROUND.rockEdge;
      ctx.stroke();
      // top facet highlight
      ctx.beginPath();
      r.pts.forEach(([px, py], i) => {
        const x = sx + px * z * 0.55 - 0.15 * z;
        const y = sy + py * z * 0.55 - 0.25 * z;
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = GROUND.rockTop;
      ctx.fill();
    }
  }

  drawWatchtower(cam: Camera, controller: number, captureRadius: number): void {
    const ctx = this.ctx;
    const c = MAP.size / 2;
    const sx = cam.sx(c);
    const sy = cam.sy(c);
    const z = cam.zoom;
    const col = controller >= 0 ? TEAM[controller] : '#cfd8e6';
    // capture radius
    ctx.setLineDash([0.6 * z, 0.6 * z]);
    ctx.lineWidth = Math.max(1, 0.1 * z);
    ctx.strokeStyle = rgba(col, 0.35);
    ctx.beginPath();
    ctx.arc(sx, sy, captureRadius * z, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // base
    ctx.fillStyle = '#1a2233';
    ctx.strokeStyle = '#3a4a66';
    ctx.lineWidth = Math.max(1, 0.18 * z);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const x = sx + Math.cos(a) * WATCHTOWER_RADIUS * z;
      const y = sy + Math.sin(a) * WATCHTOWER_RADIUS * z;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // rotating beacon
    const a = this.time * 1.5;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = rgba(col, 0.12);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.arc(sx, sy, 6 * z, a, a + 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(sx, sy, 0.55 * z, 0, Math.PI * 2);
    ctx.fill();
  }

  drawStructure(cam: Camera, s: Structure, opts: { selected: boolean; remembered?: boolean; spawnFrac?: number }): void {
    const ctx = this.ctx;
    const z = cam.zoom;
    const sx = cam.sx(s.x);
    const sy = cam.sy(s.y);
    const hs = s.half * z;
    const col = TEAM[s.owner];
    const alphaMul = opts.remembered ? 0.45 : 1;
    ctx.globalAlpha = alphaMul;
    if (opts.selected) {
      ctx.strokeStyle = '#7dff9a';
      ctx.lineWidth = Math.max(1.5, 0.15 * z);
      ctx.strokeRect(sx - hs - 0.5 * z, sy - hs - 0.5 * z, 2 * hs + z, 2 * hs + z);
    }
    // glow
    ctx.fillStyle = rgba(col, s.built ? 0.16 : 0.08);
    ctx.fillRect(sx - hs - 0.4 * z, sy - hs - 0.4 * z, 2 * hs + 0.8 * z, 2 * hs + 0.8 * z);
    const r = Math.min(hs * 0.35, 0.9 * z);
    roundRect(ctx, sx - hs, sy - hs, 2 * hs, 2 * hs, r);
    ctx.fillStyle = TEAM_DARK[s.owner];
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, 0.22 * z);
    ctx.strokeStyle = s.built ? col : rgba(col, 0.6);
    if (!s.built) ctx.setLineDash([0.5 * z, 0.4 * z]);
    ctx.stroke();
    ctx.setLineDash([]);

    if (s.type === ST.Bunker) {
      // inner plate showing which unit this bunker produces
      const unitType = RING_SPAWN[s.ring];
      roundRect(ctx, sx - hs * 0.62, sy - hs * 0.62, hs * 1.24, hs * 1.24, r * 0.6);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fill();
      ctx.save();
      ctx.translate(sx, sy);
      ctx.beginPath();
      traceUnitShape(ctx, unitType, 0, 0, hs * 0.38, -Math.PI / 2);
      ctx.fillStyle = s.built ? TEAM_LIGHT[s.owner] : rgba(col, 0.4);
      ctx.fill();
      ctx.restore();
      if (s.built && opts.spawnFrac !== undefined) {
        ctx.strokeStyle = rgba(col, 0.9);
        ctx.lineWidth = Math.max(1.5, 0.25 * z);
        ctx.beginPath();
        ctx.arc(sx, sy, hs * 0.78, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * opts.spawnFrac);
        ctx.stroke();
      }
    } else if (s.type === ST.Depot) {
      ctx.fillStyle = rgba(col, 0.7);
      for (let i = -1; i <= 1; i += 2) ctx.fillRect(sx - hs * 0.6, sy + i * hs * 0.3 - hs * 0.12, hs * 1.2, hs * 0.24);
    } else if (s.type === ST.Sensor) {
      ctx.strokeStyle = rgba(col, 0.9);
      ctx.lineWidth = Math.max(1, 0.15 * z);
      for (let i = 1; i <= 2; i++) {
        ctx.beginPath();
        ctx.arc(sx, sy, hs * 0.3 * i, 0, Math.PI * 2);
        ctx.stroke();
      }
      const a = this.time * 2;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + Math.cos(a) * hs * 0.75, sy + Math.sin(a) * hs * 0.75);
      ctx.stroke();
    } else if (s.type === ST.Shield) {
      ctx.fillStyle = rgba(col, 0.85);
      ctx.beginPath();
      ctx.moveTo(sx, sy - hs * 0.6);
      ctx.lineTo(sx + hs * 0.5, sy - hs * 0.35);
      ctx.lineTo(sx + hs * 0.4, sy + hs * 0.25);
      ctx.lineTo(sx, sy + hs * 0.6);
      ctx.lineTo(sx - hs * 0.4, sy + hs * 0.25);
      ctx.lineTo(sx - hs * 0.5, sy - hs * 0.35);
      ctx.closePath();
      ctx.fill();
    }
    if (!s.built) {
      // construction progress bar
      const w = 2 * hs;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(sx - hs, sy + hs + 0.4 * z, w, Math.max(3, 0.35 * z));
      ctx.fillStyle = '#e8f0ff';
      ctx.fillRect(sx - hs, sy + hs + 0.4 * z, w * s.progress, Math.max(3, 0.35 * z));
    }
    // health bar: always for bunkers, otherwise when damaged
    if (s.type === ST.Bunker || s.hp < s.maxHp) {
      this.healthBar(sx, sy - hs - Math.max(6, 0.7 * z), 2 * hs, Math.max(3, 0.4 * z), s.hp / s.maxHp, col);
    }
    ctx.globalAlpha = 1;
  }

  drawCrystals(_cam: Camera, _world: World, _visible: (x: number, y: number) => boolean): void {}

  drawStructureExtras(_cam: Camera, _game: Game): void {}

  drawFog(_cam: Camera, _world: World, _player: number): void {}

  drawNukes(_cam: Camera, _world: World): void {}

  drawOverlay(_cam: Camera, _game: Game): void {}

  healthBar(cx: number, y: number, w: number, h: number, frac: number, col: string): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(cx - w / 2 - 1, y - 1, w + 2, h + 2);
    const f = Math.max(0, Math.min(1, frac));
    ctx.fillStyle = f > 0.6 ? '#5dff8a' : f > 0.3 ? '#ffd23d' : '#ff4a4a';
    ctx.fillRect(cx - w / 2, y, w * f, h);
    if (col) {
      ctx.fillStyle = col;
      ctx.fillRect(cx - w / 2, y + h - 1, w * f, 1);
    }
  }
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
