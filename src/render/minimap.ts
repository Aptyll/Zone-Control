import { MAP, NUKE } from '../config';
import { RING_HALF, bayRect } from '../sim/map';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { FEEDBACK } from './feedback';
import { drawSignalsOnMinimap } from '../team/draw';
import type { SignalMark } from '../team/signals';
import { GROUND, TEAM, cornerColor, rgba } from './palette';

export interface MinimapView {
  /** Returns true if this structure should be drawn for the viewer and whether it is a memory. */
  structVisible: (sid: number) => 0 | 1 | 2; // 0 hidden, 1 visible, 2 remembered
  unitVisible: (uid: number) => boolean;
  fogCanvas: HTMLCanvasElement | null;
  nukes: Array<{ x: number; y: number; frac: number }>;
  rallies: Array<{ x: number; y: number }>;
  pings: Array<{ x: number; y: number; age: number; color: string }>;
  signals: readonly SignalMark[];
}

/** Buildings, units and fog are redrawn this many times a second. A unit crosses one dot in about half a second. */
const LIVE_HZ = 15;

export class Minimap {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement;
  private live: HTMLCanvasElement;
  private liveAt = -1;
  readonly size: number;
  private dpr = 1;

  constructor(canvas: HTMLCanvasElement, world: World, size = 220) {
    this.canvas = canvas;
    this.size = size;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    this.ctx = canvas.getContext('2d')!;
    this.bg = document.createElement('canvas');
    this.live = document.createElement('canvas');
    this.setScale(world, 1);
  }

  /** Keeps the picture sharp when the HUD is enlarged. */
  setScale(world: World, scale: number): void {
    this.dpr = Math.min(3, (window.devicePixelRatio || 1) * scale);
    for (const c of [this.canvas, this.bg, this.live]) c.width = c.height = Math.round(this.size * this.dpr);
    this.liveAt = -1;
    this.drawBackground(world);
  }

  /** Repaints the board for a new match, whose teams may have other colors. */
  setWorld(world: World): void {
    this.liveAt = -1;
    this.drawBackground(world);
  }

  private drawBackground(world: World): void {
    const ctx = this.bg.getContext('2d')!;
    const k = (this.size * this.dpr) / MAP.size;
    const c = MAP.size / 2;
    for (let i = 0; i < 4; i++) {
      const h = RING_HALF[i];
      ctx.fillStyle = GROUND.ring[i];
      ctx.fillRect((c - h) * k, (c - h) * k, 2 * h * k, 2 * h * k);
      ctx.strokeStyle = rgba(GROUND.ringLine[i], 0.55);
      ctx.lineWidth = 1 * this.dpr;
      ctx.strokeRect((c - h) * k + 0.5, (c - h) * k + 0.5, 2 * h * k - 1, 2 * h * k - 1);
    }
    // upgrade bays (cut out of the playfield)
    for (let p = 0; p < 4; p++) {
      const [x0, y0, x1, y1] = bayRect(p);
      if (x1 <= x0) continue;
      ctx.fillStyle = GROUND.bay;
      ctx.fillRect(x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k);
      ctx.strokeStyle = rgba(cornerColor(p), 0.6);
      ctx.strokeRect(x0 * k + 0.5, y0 * k + 0.5, (x1 - x0) * k - 1, (y1 - y0) * k - 1);
    }
    ctx.fillStyle = '#2a3548';
    for (const r of world.map.rocks) {
      ctx.beginPath();
      ctx.arc(r.x * k, r.y * k, Math.max(1, r.r * k), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#cfd8e6';
    ctx.fillRect(c * k - 2 * this.dpr, c * k - 2 * this.dpr, 4 * this.dpr, 4 * this.dpr);
  }

  /** Converts a minimap pixel (CSS px relative to canvas) to world coords. */
  toWorld(px: number, py: number): [number, number] {
    const k = MAP.size / this.size;
    return [Math.max(0, Math.min(MAP.size, px * k)), Math.max(0, Math.min(MAP.size, py * k))];
  }

  /** Everything that moves slowly at this size. */
  private drawLive(world: World, view: MinimapView): void {
    const ctx = this.live.getContext('2d')!;
    const d = this.dpr;
    const k = (this.size * d) / MAP.size;
    ctx.drawImage(this.bg, 0, 0);

    // crystals (only where visible or remembered is handled by fog overlay)
    for (const s of world.structures) {
      if (!s.alive) continue;
      const vis = view.structVisible(s.id);
      if (!vis) continue;
      const hs = Math.max(2.5 * d, s.half * k);
      ctx.fillStyle = vis === 2 ? rgba(TEAM[s.owner], 0.5) : TEAM[s.owner];
      ctx.fillRect(s.x * k - hs, s.y * k - hs, hs * 2, hs * 2);
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = d;
      ctx.strokeRect(s.x * k - hs, s.y * k - hs, hs * 2, hs * 2);
    }
    const units = world.units;
    const dot = Math.max(1.5, 1.2 * d);
    for (let p = 0; p < TEAM.length; p++) {
      ctx.fillStyle = TEAM[p];
      for (let i = 0; i < world.unitHigh; i++) {
        const u = units[i];
        if (!u.alive || u.owner !== p) continue;
        if (!view.unitVisible(i)) continue;
        ctx.fillRect(u.x * k - dot, u.y * k - dot, dot * 2, dot * 2);
      }
    }

    if (view.fogCanvas) {
      ctx.imageSmoothingEnabled = true;
      // lighter than on the board: at this size the shape of the map matters more than the fog
      ctx.globalAlpha = 0.75;
      ctx.drawImage(view.fogCanvas, 0, 0, this.size * d, this.size * d);
      ctx.globalAlpha = 1;
    }
  }

  draw(world: World, cam: Camera, view: MinimapView, time: number): void {
    if (this.liveAt < 0 || time < this.liveAt || time - this.liveAt >= 1 / LIVE_HZ) {
      this.liveAt = time;
      this.drawLive(world, view);
    }
    const ctx = this.ctx;
    const d = this.dpr;
    const k = (this.size * d) / MAP.size;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.live, 0, 0);

    for (const r of view.rallies) {
      ctx.strokeStyle = FEEDBACK.go;
      ctx.lineWidth = 1.5 * d;
      const x = r.x * k;
      const y = r.y * k;
      ctx.beginPath();
      ctx.moveTo(x - 4 * d, y - 4 * d);
      ctx.lineTo(x + 4 * d, y + 4 * d);
      ctx.moveTo(x + 4 * d, y - 4 * d);
      ctx.lineTo(x - 4 * d, y + 4 * d);
      ctx.stroke();
    }

    for (const n of view.nukes) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 14);
      ctx.strokeStyle = `rgba(255,60,60,${0.6 + 0.4 * pulse})`;
      ctx.fillStyle = `rgba(255,40,40,${0.15 + 0.2 * pulse})`;
      ctx.lineWidth = 2 * d;
      ctx.beginPath();
      ctx.arc(n.x * k, n.y * k, NUKE.radius * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    for (const p of view.pings) {
      const t = p.age;
      ctx.strokeStyle = rgba(p.color, Math.max(0, 1 - t));
      ctx.lineWidth = 2 * d;
      ctx.beginPath();
      ctx.arc(p.x * k, p.y * k, (4 + t * 14) * d, 0, Math.PI * 2);
      ctx.stroke();
    }

    // camera rectangle
    const b = cam.visible();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.2 * d;
    ctx.strokeRect(b.x0 * k, b.y0 * k, (b.x1 - b.x0) * k, (b.y1 - b.y0) * k);

    drawSignalsOnMinimap(ctx, d, k, view.signals);
  }
}
