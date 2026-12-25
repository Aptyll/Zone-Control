import {
  CRYSTALS, MAP, NUKE, RING_NAMES, RING_SPAWN, SENSOR, SHIELD, SIEGE, SIM_HZ, ST, STRUCT_STATS, TILE, TURRET, UNIT_STATS, UT, type StructType,
} from '../config';
import { Order } from '../sim/entities';
import { World } from '../sim/world';
import { RING_HALF, bayAt, bayRect, ringAt, tileRing } from '../sim/map';
import type { Structure } from '../sim/entities';
import { WATCHTOWER_RADIUS } from '../sim/map';
import type { Game } from '../game';
import type { Camera } from './camera';
import { FEEDBACK, strokeSelection, traceCorners, type OrderKind } from './feedback';
import { FOG_VIEW, GROUND, TEAM, TEAM_DARK, TEAM_LIGHT, cornerColor, healthColor, rgba } from './palette';
import { traceUnitShape } from './shapes';
import { steamPuffs } from './steam';
import { symbolCanvas } from './symbols';
import { LostSight } from './lostSight';

export interface RockShape {
  x: number;
  y: number;
  pts: Array<[number, number]>;
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  rockShapes: RockShape[] = [];
  private symbols: HTMLCanvasElement[] = [];
  time = 0; // seconds, for animation
  fogCanvas: HTMLCanvasElement | null = null;
  /** How far below its usual place the count of soldiers in a bunker is written, in world units. */
  countDrop = 0;

  /** `overlay` makes the canvas transparent so it can sit on top of another renderer. */
  constructor(canvas: HTMLCanvasElement, world: World, overlay = false) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: overlay });
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
    this.buildRockShapes(world);
  }

  /** Called when a match restarts with a new world. */
  setWorld(world: World): void {
    this.buildRockShapes(world);
    this.fogCanvas = null;
    this.lifted = false;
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

  /** yScale squashes everything drawn afterwards vertically (used for a tilted ground plane). */
  beginFrame(yScale = 1): void {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr * yScale, 0, 0);
  }

  clear(): void {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  drawGround(cam: Camera): void {
    const ctx = this.ctx;
    ctx.fillStyle = GROUND.void;
    ctx.fillRect(0, 0, cam.w, cam.h);
    const c = MAP.size / 2;
    const z = cam.zoom;
    // ring fills, outermost first
    for (let i = 0; i < 4; i++) {
      const h = RING_HALF[i];
      ctx.fillStyle = GROUND.ring[i];
      ctx.fillRect(cam.sx(c - h), cam.sy(c - h), 2 * h * z, 2 * h * z);
    }
    // tiles: faint sub grid, then brighter tile borders so the 8x8 tile layout reads at a glance
    const b = cam.bounds(1);
    const gridLines = (step: number) => {
      ctx.beginPath();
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
    };
    ctx.strokeStyle = GROUND.grid;
    ctx.lineWidth = 1;
    gridLines(TILE / 5);
    ctx.strokeStyle = GROUND.seam;
    ctx.lineWidth = Math.max(1, 0.34 * z);
    gridLines(TILE);
    this.drawBays(cam);
    this.drawTileSymbols(cam);
  }

  /** Corner upgrade bays: cut out of the playfield, tinted with the owner's color. */
  drawBays(cam: Camera): void {
    const ctx = this.ctx;
    const z = cam.zoom;
    for (let p = 0; p < 4; p++) {
      const [x0, y0, x1, y1] = bayRect(p);
      if (x1 <= x0) continue;
      const sx = cam.sx(x0);
      const sy = cam.sy(y0);
      const w = (x1 - x0) * z;
      const h = (y1 - y0) * z;
      if (sx > cam.w || sy > cam.h || sx + w < 0 || sy + h < 0) continue;
      ctx.fillStyle = GROUND.bay;
      ctx.fillRect(sx, sy, w, h);
      ctx.fillStyle = rgba(cornerColor(p), 0.12);
      ctx.fillRect(sx, sy, w, h);
      // hazard stripes mark it as off limits
      ctx.save();
      ctx.beginPath();
      ctx.rect(sx, sy, w, h);
      ctx.clip();
      ctx.strokeStyle = rgba(cornerColor(p), 0.16);
      ctx.lineWidth = Math.max(2, 0.8 * z);
      for (let d = -h; d < w; d += 3 * z) {
        ctx.beginPath();
        ctx.moveTo(sx + d, sy + h);
        ctx.lineTo(sx + d + h, sy);
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = rgba(cornerColor(p), 0.6);
      ctx.lineWidth = Math.max(1, 0.2 * z);
      ctx.strokeRect(sx + 0.5, sy + 0.5, w - 1, h - 1);
      if (z >= 5) {
        ctx.fillStyle = rgba(cornerColor(p), 0.75);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 ${Math.max(10, Math.min(20, 1.4 * z))}px Rajdhani, "Segoe UI", system-ui, sans-serif`;
        ctx.fillText('UPGRADE BAY', sx + w / 2, sy + h / 2);
      }
    }
  }

  /** One faint symbol per tile for the unit a bunker there makes. */
  private drawTileSymbols(cam: Camera): void {
    const size = 7 * cam.zoom;
    for (let r = 0; r < MAP.tiles; r++) {
      for (let c = 0; c < MAP.tiles; c++) {
        const x = (c + 0.5) * TILE;
        const y = (r + 0.5) * TILE;
        const sx = cam.sx(x);
        const sy = cam.sy(y);
        if (bayAt(x, y) >= 0 || sx < -size || sy < -size || sx > cam.w + size || sy > cam.h + size) continue;
        const ring = tileRing(c, r);
        const img = (this.symbols[ring] ??= symbolCanvas(RING_SPAWN[ring], 256, GROUND.ringLine[ring]));
        this.ctx.drawImage(img, sx - size / 2, sy - size / 2, size, size);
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
    this.drawCaptureRadius(cam, controller, captureRadius);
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
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(sx, sy, 0.55 * z, 0, Math.PI * 2);
    ctx.fill();
  }

  drawCaptureRadius(cam: Camera, controller: number, captureRadius: number): void {
    const ctx = this.ctx;
    const z = cam.zoom;
    const c = MAP.size / 2;
    const col = controller >= 0 ? TEAM[controller] : '#cfd8e6';
    ctx.setLineDash([0.6 * z, 0.6 * z]);
    ctx.lineWidth = Math.max(1, 0.1 * z);
    ctx.strokeStyle = rgba(col, 0.35);
    ctx.beginPath();
    ctx.arc(cam.sx(c), cam.sy(c), captureRadius * z, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  drawStructure(cam: Camera, s: Structure, opts: { selected: boolean; pointed?: OrderKind; remembered?: boolean; spawnFrac?: number }): void {
    const ctx = this.ctx;
    const z = cam.zoom;
    const sx = cam.sx(s.x);
    const sy = cam.sy(s.y);
    const hs = s.look * z;
    const col = TEAM[s.owner];
    const alphaMul = opts.remembered ? 0.45 : s.retired ? 0.65 : 1;
    ctx.globalAlpha = alphaMul;
    if (opts.selected || opts.pointed) {
      ctx.beginPath();
      traceCorners(ctx, sx, sy, (s.look + FEEDBACK.buildingGap) * z);
      strokeSelection(ctx, Math.max(1.5, 0.15 * z), opts.selected ? undefined : opts.pointed);
    }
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
    if (s.type === ST.Turret || s.type === ST.GunSite) {
      // a gun on a round mount; the Howitzer's is longer and heavier
      const big = s.type === ST.GunSite;
      ctx.strokeStyle = ctx.fillStyle = s.built ? TEAM_LIGHT[s.owner] : rgba(col, 0.6);
      ctx.beginPath();
      ctx.arc(sx, sy, hs * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = hs * (big ? 0.4 : 0.22);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + Math.cos(s.aim) * hs * 1.1, sy + Math.sin(s.aim) * hs * 1.1);
      ctx.stroke();
    }
    if (s.elite || s.upgraded) {
      // a second bright frame marks the better version of a building
      roundRect(ctx, sx - hs * 0.84, sy - hs * 0.84, hs * 1.68, hs * 1.68, r * 0.8);
      ctx.strokeStyle = TEAM_LIGHT[s.owner];
      ctx.lineWidth = Math.max(1, 0.18 * z);
      ctx.stroke();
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

  drawCrystals(cam: Camera, world: World, visible: (x: number, y: number) => boolean): void {
    const ctx = this.ctx;
    const z = cam.zoom;
    const b = cam.bounds(2);
    const t = this.time;
    for (const c of world.crystals) {
      if (c.x < b.x0 || c.x > b.x1 || c.y < b.y0 || c.y > b.y1) continue;
      const sx = cam.sx(c.x);
      const sy = cam.sy(c.y);
      const def = CRYSTALS[c.kind];
      const seen = visible(c.x, c.y);
      if (!seen) continue;
      const size = (0.55 + c.kind * 0.18) * z;
      const bob = Math.sin(t * 2.2 + c.x) * 0.12 * z;
      ctx.beginPath();
      ctx.moveTo(sx, sy + bob - size * 1.3);
      ctx.lineTo(sx + size * 0.7, sy + bob);
      ctx.lineTo(sx, sy + bob + size * 1.1);
      ctx.lineTo(sx - size * 0.7, sy + bob);
      ctx.closePath();
      ctx.fillStyle = def.color;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(sx, sy + bob - size * 1.3);
      ctx.lineTo(sx + size * 0.7, sy + bob);
      ctx.lineTo(sx, sy + bob);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fill();
      if (z >= 10) {
        ctx.font = `700 ${Math.round(0.55 * z)}px Rajdhani, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = rgba('#ffffff', 0.75);
        ctx.fillText(String(def.value), sx, sy + bob + size * 1.1 + 0.55 * z);
      }
    }
  }

  /** Builder plans: ghost footprints of buildings that builders are walking to, and their paths. */
  drawStructureExtras(cam: Camera, game: Game): void {
    const ctx = this.ctx;
    const w = game.world;
    const z = cam.zoom;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || !game.mine(u.owner) || u.type !== UT.Builder) continue;
      if (u.order === Order.Build && u.buildSite < 0 && u.buildType >= 0) {
        const half = STRUCT_STATS[u.buildType].size / 2;
        const x = cam.sx(u.anchorX - half);
        const y = cam.sy(u.anchorY - half);
        ctx.setLineDash([0.4 * z, 0.3 * z]);
        ctx.strokeStyle = rgba(TEAM[u.owner], 0.8);
        ctx.lineWidth = Math.max(1, 0.12 * z);
        ctx.strokeRect(x, y, 2 * half * z, 2 * half * z);
        ctx.fillStyle = rgba(TEAM[u.owner], 0.1);
        ctx.fillRect(x, y, 2 * half * z, 2 * half * z);
        if (game.selection.has(i)) {
          ctx.beginPath();
          ctx.moveTo(cam.sx(u.x), cam.sy(u.y));
          ctx.lineTo(cam.sx(u.anchorX), cam.sy(u.anchorY));
          ctx.strokeStyle = 'rgba(125,255,154,0.5)';
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
    }
    // rally lines of the selected bunkers
    for (const id of game.selStructs) {
      const s = w.structures[id];
      if (s.type !== ST.Bunker || !game.mine(s.owner) || s.rallyX < 0) continue;
      ctx.setLineDash([0.5 * z, 0.4 * z]);
      ctx.strokeStyle = 'rgba(125,255,154,0.45)';
      ctx.lineWidth = Math.max(1, 0.1 * z);
      ctx.beginPath();
      ctx.moveTo(cam.sx(s.x), cam.sy(s.y));
      ctx.lineTo(cam.sx(s.rallyX), cam.sy(s.rallyY));
      for (const q of s.rallyPath) ctx.lineTo(cam.sx(q.x), cam.sy(q.y));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // how many soldiers shoot from inside each of the player's bunkers
    if (z >= 7) {
      ctx.font = `700 ${Math.max(11, Math.round(0.9 * z))}px Rajdhani, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const s of w.structures) {
        if (!s.alive || !game.mine(s.owner) || s.type !== ST.Bunker) continue;
        const n = w.garrisonOf(s).length;
        if (!n) continue;
        const y = cam.sy(s.y + s.look) + this.countDrop * z;
        ctx.fillStyle = 'rgba(5,10,20,0.8)';
        ctx.fillRect(cam.sx(s.x) - 1.4 * z, y - 0.9 * z, 2.8 * z, 1.3 * z);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(`${n}/${w.garrisonCapacity(s.owner)}`, cam.sx(s.x), y - 0.2 * z);
      }
    }
    // shield tower domes
    for (const s of w.structures) {
      if (!s.alive || !s.built || s.type !== ST.Shield) continue;
      if (game.structVisibility(s.id) !== 1) continue;
      const sx = cam.sx(s.x);
      const sy = cam.sy(s.y);
      const r = SHIELD.radius * z;
      if (sx < -r || sy < -r || sx > cam.w + r || sy > cam.h + r) continue;
      const g = ctx.createRadialGradient(sx, sy, r * 0.6, sx, sy, r);
      g.addColorStop(0, rgba(TEAM[s.owner], 0));
      g.addColorStop(1, rgba(TEAM[s.owner], 0.12 + 0.04 * Math.sin(this.time * 2)));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = rgba(TEAM[s.owner], 0.35);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  private fogCtx: CanvasRenderingContext2D | null = null;
  private fogImage: ImageData | null = null;
  private fogVersion = -1;
  /** Fog level per cell as drawn, on its way to the real one, then blended with its neighbours. */
  private fogShown = new Float32Array(0);
  private fogSoft = new Float32Array(0);
  private fogSettled = false;
  private fogTime = 0;
  private lifted = false;
  /** Health bars are off while the world is only something to look at. */
  bars = true;
  private lost: LostSight | null = null;

  /** No fog for now. When it comes back in the same match, it closes in softly. */
  liftFog(): void {
    this.fogCanvas = null;
    this.lifted = true;
  }

  /** Soft fog overlay: unexplored is near black, explored but not visible is dimmed. */
  drawFog(cam: Camera, world: World, player: number): void {
    this.updateFogCanvas(world, player, this.time);
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.fogCanvas!, cam.sx(0), cam.sy(0), MAP.size * cam.zoom, MAP.size * cam.zoom);
  }

  /**
   * Moves the fog image toward what the player can see now. The fog itself changes a whole cell at a time, several
   * times a second; here each cell fades, and neighbours blend, so the edge of sight glides. Only the picture is
   * smoothed: what is visible is still decided by the simulation. Returns true if the image changed.
   */
  updateFogCanvas(world: World, player: number, time: number): boolean {
    const fog = world.fog;
    const w = fog.w;
    if (!this.fogCanvas) {
      this.fogCanvas = document.createElement('canvas');
      this.fogCanvas.width = w;
      this.fogCanvas.height = w;
      this.fogCtx = this.fogCanvas.getContext('2d')!;
      this.fogImage = this.fogCtx.createImageData(w, w);
      this.fogShown = new Float32Array(w * w);
      this.fogSoft = new Float32Array(w * w);
      this.fogVersion = -1;
      if (this.lifted) this.fogTime = time;
    }
    const first = this.fogVersion < 0 && !this.lifted;
    this.lifted = false;
    this.lost ??= new LostSight(w);
    const lost = this.lost;
    lost.update(world, player);
    if (this.fogVersion === fog.version && this.fogSettled) {
      this.fogTime = time;
      return false;
    }
    this.fogVersion = fog.version;
    const dt = Math.max(0, time - this.fogTime);
    this.fogTime = time;
    const open = first ? 1 : 1 - Math.exp(-dt / FOG_VIEW.openSeconds);
    const close = first ? 1 : 1 - Math.exp(-dt / FOG_VIEW.closeSeconds);
    const shut = first ? 1 : 1 - Math.exp(-dt / FOG_VIEW.lostSeconds);
    const vis = fog.visible[player];
    const exp = fog.explored[player];
    const shown = this.fogShown;
    let settled = true;
    for (let i = 0; i < shown.length; i++) {
      const target = vis[i] ? 0 : exp[i] ? FOG_VIEW.explored : FOG_VIEW.unexplored;
      const d = target - shown[i];
      if (d === 0) continue;
      if (Math.abs(d) < 1) {
        shown[i] = target;
        lost.cells[i] = 0;
      } else {
        shown[i] += d * (d < 0 ? open : lost.cells[i] ? shut : close);
        settled = false;
      }
    }
    this.fogSettled = settled;
    // blend with the neighbours (1 2 1, across and then down); cells past the edge count as the edge cell
    const soft = this.fogSoft;
    for (let y = 0, i = 0; y < w; y++) {
      for (let x = 0; x < w; x++, i++) soft[i] = (shown[x ? i - 1 : i] + shown[i] * 2 + shown[x < w - 1 ? i + 1 : i]) / 4;
    }
    const data = this.fogImage!.data;
    for (let y = 0, i = 0; y < w; y++) {
      for (let x = 0; x < w; x++, i++) {
        const o = i * 4;
        data[o] = FOG_VIEW.rgb[0];
        data[o + 1] = FOG_VIEW.rgb[1];
        data[o + 2] = FOG_VIEW.rgb[2];
        data[o + 3] = (soft[y ? i - w : i] + soft[i] * 2 + soft[y < w - 1 ? i + w : i]) / 4;
      }
    }
    this.fogCtx!.putImageData(this.fogImage!, 0, 0);
    return true;
  }

  /** How dark the drawn fog is at a spot: 0 clear, 1 never seen. */
  fogAt(x: number, y: number): number {
    if (!this.fogCanvas) return 0;
    const w = this.fogCanvas.width;
    const cell = (v: number) => Math.max(0, Math.min(w - 1, Math.floor(v / MAP.fogCell)));
    return this.fogShown[cell(y) * w + cell(x)] / FOG_VIEW.unexplored;
  }

  drawSelectionBox(box: { x0: number; y0: number; x1: number; y1: number }): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(125,255,154,0.08)';
    ctx.strokeStyle = 'rgba(125,255,154,0.85)';
    ctx.lineWidth = 1;
    const x = Math.min(box.x0, box.x1);
    const y = Math.min(box.y0, box.y1);
    ctx.fillRect(x, y, Math.abs(box.x1 - box.x0), Math.abs(box.y1 - box.y0));
    ctx.strokeRect(x + 0.5, y + 0.5, Math.abs(box.x1 - box.x0), Math.abs(box.y1 - box.y0));
  }

  /** Nuke warning markers are visible to everyone, through fog. */
  drawNukes(cam: Camera, world: World): void {
    const ctx = this.ctx;
    const z = cam.zoom;
    for (const n of world.nukes) {
      const sx = cam.sx(n.x);
      const sy = cam.sy(n.y);
      const r = NUKE.radius * z;
      const left = (n.detonateTick - world.tick) / SIM_HZ;
      const frac = NUKE.warning > 0 ? 1 - left / NUKE.warning : 1;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 16);
      ctx.save();
      ctx.fillStyle = `rgba(255,40,40,${0.08 + 0.12 * pulse + 0.15 * frac})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(255,80,80,${0.7 + 0.3 * pulse})`;
      ctx.lineWidth = Math.max(2, 0.2 * z);
      ctx.setLineDash([0.8 * z, 0.5 * z]);
      ctx.lineDashOffset = -this.time * 20;
      ctx.stroke();
      ctx.setLineDash([]);
      // shrinking ring shows the countdown
      ctx.strokeStyle = 'rgba(255,220,200,0.9)';
      ctx.lineWidth = Math.max(1.5, 0.12 * z);
      ctx.beginPath();
      ctx.arc(sx, sy, r * (1 - frac), 0, Math.PI * 2);
      ctx.stroke();
      // hazard symbol
      ctx.fillStyle = `rgba(255,90,90,${0.6 + 0.4 * pulse})`;
      for (let k = 0; k < 3; k++) {
        const a = -Math.PI / 2 + (k * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.arc(sx, sy, r * 0.28, a - 0.5, a + 0.5);
        ctx.closePath();
        ctx.fill();
      }
      ctx.font = `800 ${Math.max(16, Math.round(1.6 * z))}px Orbitron, Rajdhani, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText(left.toFixed(1), sx, sy + r * 0.45);
      ctx.restore();
    }
  }

  /** Mode overlays: placement ghost for buildings, nuke targeting reticle. */
  drawOverlay(cam: Camera, game: Game): void {
    const ctx = this.ctx;
    const mode = game.input.mode;
    const z = cam.zoom;
    const [mx, my] = game.input.mouseWorld();
    this.drawSiegeRange(cam, game);
    if (mode.kind === 'build') {
      const type = mode.struct as StructType;
      const [x, y] = World.snap(type, mx, my);
      const half = STRUCT_STATS[type].size / 2;
      const err = game.world.placementError(game.focus, type, x, y);
      const ok = !err;
      const col = ok ? FEEDBACK.go : FEEDBACK.attack;
      if (type !== ST.Turret && type !== ST.GunSite) this.drawKeptTile(cam, game, x, y);
      if (type === ST.Turret) {
        // a turret is dropped from a distance: show how far the Builder can throw it
        const b = game.world.units[game.selectedBuilders()[0]];
        if (b) this.castRing(cam, b.x, b.y, TURRET.castRange);
      }
      const reach = type === ST.Shield ? SHIELD.radius : type === ST.Sensor ? SENSOR.radius : type === ST.Turret ? TURRET.range : 0;
      if (reach) {
        const r = reach * z;
        ctx.strokeStyle = rgba(TEAM[game.focus], 0.4);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cam.sx(x), cam.sy(y), r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = rgba(col, 0.18);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.fillRect(cam.sx(x - half), cam.sy(y - half), 2 * half * z, 2 * half * z);
      ctx.strokeRect(cam.sx(x - half), cam.sy(y - half), 2 * half * z, 2 * half * z);
      // label
      const ring = ringAt(x, y);
      const label = !ok ? err : type === ST.Bunker
        ? `${RING_NAMES[ring]}: spawns ${UNIT_STATS[RING_SPAWN[ring]].plural}`
        : STRUCT_STATS[type].name;
      ctx.font = '700 15px Rajdhani, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const tx = cam.sx(x);
      const ty = cam.sy(y - half) - 8;
      const tw = ctx.measureText(label).width + 16;
      ctx.fillStyle = 'rgba(5,10,20,0.85)';
      ctx.fillRect(tx - tw / 2, ty - 20, tw, 22);
      ctx.fillStyle = ok ? '#e6fff0' : '#ffb3b3';
      ctx.fillText(label, tx, ty);
      if (type === ST.Bunker && ok) {
        ctx.save();
        ctx.translate(cam.sx(x), cam.sy(y));
        ctx.beginPath();
        traceUnitShape(ctx, RING_SPAWN[ring], 0, 0, half * z * 0.38, -Math.PI / 2);
        ctx.fillStyle = rgba(TEAM[game.focus], 0.7);
        ctx.fill();
        ctx.restore();
      }
    } else if (mode.kind === 'nuke') {
      const caller = game.world.units[game.nukeCaller(mx, my)];
      if (caller) this.castRing(cam, caller.x, caller.y, NUKE.castRange);
      const r = NUKE.radius * z;
      const sx = cam.sx(mx);
      const sy = cam.sy(my);
      ctx.strokeStyle = 'rgba(255,70,70,0.9)';
      ctx.fillStyle = 'rgba(255,40,40,0.12)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(sx - r * 0.3, sy);
      ctx.lineTo(sx + r * 0.3, sy);
      ctx.moveTo(sx, sy - r * 0.3);
      ctx.lineTo(sx, sy + r * 0.3);
      ctx.stroke();
    }
  }

  /** While placing a building: the tile next to home that is kept free for a Howitzer. */
  private drawKeptTile(cam: Camera, game: Game, x: number, y: number): void {
    const [hx, hy] = game.world.starts[game.focus];
    const cx = hx < MAP.size / 2 ? TILE * 1.5 : MAP.size - TILE * 1.5;
    const cy = hy < MAP.size / 2 ? TILE * 1.5 : MAP.size - TILE * 1.5;
    if (!game.world.keptForGun(game.focus, cx, cy)) return;
    const ctx = this.ctx;
    const z = cam.zoom;
    const half = TILE / 2 - 1;
    ctx.fillStyle = rgba(FEEDBACK.attack, 0.07);
    ctx.strokeStyle = rgba(FEEDBACK.attack, 0.45);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([0.8 * z, 0.8 * z]);
    ctx.fillRect(cam.sx(cx - half), cam.sy(cy - half), 2 * half * z, 2 * half * z);
    ctx.strokeRect(cam.sx(cx - half), cam.sy(cy - half), 2 * half * z, 2 * half * z);
    ctx.setLineDash([]);
    if (game.world.keptForGun(game.focus, x, y)) return; // the label under the mouse says it already
    ctx.font = '600 14px Rajdhani, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,200,200,0.75)';
    ctx.fillText('Kept free for a Howitzer', cam.sx(cx), cam.sy(cy));
  }

  private castRing(cam: Camera, x: number, y: number, range: number): void {
    const ctx = this.ctx;
    const z = cam.zoom;
    ctx.setLineDash([0.5 * z, 0.5 * z]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(223,234,255,0.45)';
    ctx.beginPath();
    ctx.arc(cam.sx(x), cam.sy(y), range * z, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  /** Steam around the center zone: nobody sees across it. */
  drawVents(cam: Camera): void {
    const ctx = this.ctx;
    const z = cam.zoom;
    for (const p of steamPuffs(this.time)) {
      ctx.fillStyle = `rgba(200,212,228,${p.alpha})`;
      ctx.beginPath();
      ctx.arc(cam.sx(p.x), cam.sy(p.y - p.up * 0.4), p.size * 0.5 * z, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Reach of the selected Howitzers: a solid ring for the gun as it stands now, and the area too close to hit. */
  private drawSiegeRange(cam: Camera, game: Game): void {
    const ids = game.selectedHowitzers();
    if (!ids.length || ids.length > 6) return; // more rings than that is noise, not help
    const ctx = this.ctx;
    const z = cam.zoom;
    const col = TEAM[game.focus];
    for (const id of ids) {
      const u = game.world.units[id];
      const sx = cam.sx(u.x);
      const sy = cam.sy(u.y);
      const packed = game.world.siegeRange(false);
      const far = game.world.siegeRange(true);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = rgba(col, 0.5);
      ctx.beginPath();
      ctx.arc(sx, sy, (packed + (far - packed) * u.siege) * z, 0, Math.PI * 2);
      ctx.stroke();
      if (u.siegeGoal === 1) {
        ctx.setLineDash([0.45 * z, 0.45 * z]);
        ctx.strokeStyle = `rgba(255,140,110,${0.55 * u.siege})`;
        ctx.beginPath();
        ctx.arc(sx, sy, SIEGE.deployed.minRange * z, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  healthBar(cx: number, y: number, w: number, h: number, frac: number, col: string): void {
    if (!this.bars) return;
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(cx - w / 2 - 1, y - 1, w + 2, h + 2);
    const f = Math.max(0, Math.min(1, frac));
    ctx.fillStyle = healthColor(f);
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
