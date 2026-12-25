import { CRYSTALS, MAP, NUKE, SIM_HZ, ST, TILE, UT } from '../config';
import { bayRect, tileIndex, tileRing } from '../sim/map';
import type { Structure } from '../sim/entities';
import type { World } from '../sim/world';
import { drawSignalsOnMinimap } from '../team/draw';
import type { SignalMark } from '../team/signals';
import type { Camera } from './camera';
import { FEEDBACK, drawMarker, type Marker } from './feedback';
import { GROUND, TEAM, TEAM_LIGHT, cornerColor, rgba } from './palette';
import { STAR, symbolCanvas, tracePath } from './symbols';

/** What the player whose map it is may see. */
export interface MinimapView {
  viewer: number;
  /** 0 hidden, 1 visible, 2 remembered from an earlier look. */
  structVisible: (sid: number) => 0 | 1 | 2;
  unitVisible: (uid: number) => boolean;
  groundVisible: (x: number, y: number) => boolean;
  fogCanvas: HTMLCanvasElement | null;
  nukes: Array<{ x: number; y: number }>;
  /** Of the selected bunkers only. */
  rallies: Array<{ fromX: number; fromY: number; x: number; y: number }>;
  pings: Array<{ x: number; y: number; age: number; color: string }>;
  signals: readonly SignalMark[];
  orders: readonly Marker[];
}

/** The look. Sizes are HUD pixels, times are seconds. Guide: docs/visuals/hud.md. */
const S = {
  /** The board's colors one step lighter, because fog and the small size swallow the difference between the rings. */
  ground: ['#343b42', '#3f464f', '#4c545e', '#5b6571'],
  seam: '#0b0d10',
  symbol: { size: 13, color: 'rgba(8, 10, 13, 0.3)' },
  bay: '#121519',
  /** Lighter than on the board: here the shape of the map matters more. */
  fog: 0.62,
  /** The tile of a bunker takes its owner's color. `memory` is for what was only seen earlier. */
  held: { fill: 0.34, line: 0.9, memory: 0.55 },
  bunker: 5.2, // half its width
  building: { min: 2, max: 3.4 },
  unit: 1.35,
  gun: 2.3,
  outline: '#07090c',
  /** A soldier flashes this long after a hit, so fights sparkle. */
  hit: 0.15,
  /** The tile of a bunker of your side blinks this long after a hit. */
  alarm: { seconds: 2, color: '#ff4a4a', speed: 9 },
  tower: { reach: 9.5, free: '#c3ccd6', shade: 'rgba(6, 8, 11, 0.34)' },
  crystal: { size: 3.2, shine: 'rgba(255, 255, 255, 0.6)' },
  ping: { from: 24, to: 5, seconds: 0.6, count: 2, gap: 0.35 },
  frame: { corner: 8 },
  cut: 8,
};

/** Buildings, units and fog are redrawn this many times a second. A unit crosses one dot in about half a second. */
const LIVE_HZ = 15;

const DIAMOND = [[0, -1.25], [1, 0], [0, 1.25], [-1, 0]] as const;

export class Minimap {
  readonly canvas: HTMLCanvasElement;
  readonly size: number;
  private ctx: CanvasRenderingContext2D;
  private bg = document.createElement('canvas');
  private live = document.createElement('canvas');
  private liveAt = -1;
  private dpr = 1;
  /** Visible units by owner, to draw one color at a time. */
  private seen: number[][] = [];

  constructor(canvas: HTMLCanvasElement, size = 220) {
    this.canvas = canvas;
    this.size = size;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    this.ctx = canvas.getContext('2d')!;
    this.setScale(1);
  }

  /** Keeps the picture sharp when the HUD is enlarged. */
  setScale(scale: number): void {
    this.dpr = Math.min(3, (window.devicePixelRatio || 1) * scale);
    for (const c of [this.canvas, this.bg, this.live]) c.width = c.height = Math.round(this.size * this.dpr);
    this.redraw();
  }

  /** Repaints the board, for a new match or new colors. */
  redraw(): void {
    this.liveAt = -1;
    this.drawBoard();
  }

  /** Canvas pixels per world unit. */
  private get k(): number {
    return (this.size * this.dpr) / MAP.size;
  }

  /** Whole canvas pixels of one tile, without the seam around it: x, y, width, height. */
  private tile(col: number, row: number): [number, number, number, number] {
    const at = (i: number) => Math.round(i * TILE * this.k);
    const gap = Math.max(1, Math.round(this.dpr));
    const [x, y] = [at(col), at(row)];
    return [x, y, at(col + 1) - x - (col < MAP.tiles - 1 ? gap : 0), at(row + 1) - y - (row < MAP.tiles - 1 ? gap : 0)];
  }

  /** What never changes: the tiles, each with the sign of the soldiers that are made there. */
  private drawBoard(): void {
    const g = this.bg.getContext('2d')!;
    const d = this.dpr;
    g.fillStyle = S.seam;
    g.fillRect(0, 0, this.bg.width, this.bg.height);
    for (let ring = 0; ring < 4; ring++) {
      // a canvas of its own for every sign: Safari's engine may draw it only later, and would then use the last one everywhere
      const sign = symbolCanvas(ring, Math.round(S.symbol.size * d), S.symbol.color);
      for (let row = 0; row < MAP.tiles; row++) {
        for (let col = 0; col < MAP.tiles; col++) {
          if (tileRing(col, row) !== ring) continue;
          const [x, y, w, h] = this.tile(col, row);
          g.fillStyle = S.ground[ring];
          g.fillRect(x, y, w, h);
          g.drawImage(sign, Math.round(x + (w - sign.width) / 2), Math.round(y + (h - sign.height) / 2));
        }
      }
    }
  }

  /** Converts a minimap pixel (CSS px relative to canvas) to world coords. */
  toWorld(px: number, py: number): [number, number] {
    const k = MAP.size / this.size;
    return [Math.max(0, Math.min(MAP.size, px * k)), Math.max(0, Math.min(MAP.size, py * k))];
  }

  /** Everything that moves slowly at this size. */
  private drawLive(world: World, view: MinimapView): void {
    const g = this.live.getContext('2d')!;
    const d = this.dpr;
    const { k } = this;
    g.drawImage(this.bg, 0, 0);
    if (view.fogCanvas) {
      g.imageSmoothingEnabled = true;
      g.globalAlpha = S.fog;
      g.drawImage(view.fogCanvas, 0, 0, this.live.width, this.live.height);
      g.globalAlpha = 1;
    }
    this.drawCorners(g, world);
    this.drawTower(g, world);
    this.drawCrystals(g, world, view);

    const known: Array<[Structure, number]> = [];
    for (const s of world.structures) {
      const vis = s.alive ? view.structVisible(s.id) : 0;
      if (vis) known.push([s, vis === 2 ? S.held.memory : 1]);
    }
    for (const [s, strength] of known) {
      if (s.type !== ST.Bunker) continue;
      const [x, y, w, h] = this.tile(tileIndex(s.x), tileIndex(s.y));
      const line = Math.max(1, Math.round(d));
      g.fillStyle = rgba(TEAM[s.owner], S.held.fill * strength);
      g.fillRect(x, y, w, h);
      g.strokeStyle = rgba(TEAM[s.owner], S.held.line * strength);
      g.lineWidth = line;
      g.strokeRect(x + line / 2, y + line / 2, w - line, h - line);
    }
    for (const [s, strength] of known) {
      const bunker = s.type === ST.Bunker;
      const r = (bunker ? S.bunker : Math.max(S.building.min, Math.min(S.building.max, (s.look * k) / d))) * d;
      const shape = (size: number) => (bunker ? octagon(g, s.x * k, s.y * k, size) : square(g, s.x * k, s.y * k, size));
      shape(r + d);
      g.fillStyle = S.outline;
      g.fill();
      shape(r);
      g.globalAlpha = strength;
      g.fillStyle = s.built ? TEAM[s.owner] : rgba(TEAM[s.owner], 0.4);
      g.fill();
      g.globalAlpha = 1;
    }
    this.drawUnits(g, world, view);
  }

  /** Whose corner is whose. It goes gray when that team is out. */
  private drawCorners(g: CanvasRenderingContext2D, world: World): void {
    const d = this.dpr;
    for (let corner = 0; corner < 4; corner++) {
      const [x0, y0, x1] = bayRect(corner);
      if (x1 <= x0) continue;
      const [x, y, w, h] = this.tile(tileIndex(x0), tileIndex(y0));
      const alive = world.players.some((p) => p.alive && p.team === world.corners[corner]);
      const color = alive ? cornerColor(corner) : GROUND.ringLine[3];
      g.fillStyle = S.bay;
      g.fillRect(x, y, w, h);
      g.fillStyle = rgba(color, alive ? 0.2 : 0.1);
      g.fillRect(x, y, w, h);
      brackets(g, x + 3 * d, y + 3 * d, w - 6 * d, h - 6 * d, 6 * d, 1.5 * d, rgba(color, alive ? 0.9 : 0.4));
    }
  }

  /** The watchtower in the middle: the star from its roof, in the color of whoever holds it. */
  private drawTower(g: CanvasRenderingContext2D, world: World): void {
    const holder = world.watchtowerController();
    const d = this.dpr;
    const c = (MAP.size / 2) * this.k;
    const r = S.tower.reach * d;
    tracePath(g, STAR, c, c, r);
    g.lineJoin = 'round';
    g.lineWidth = 3 * d;
    g.strokeStyle = S.outline;
    g.stroke();
    g.fillStyle = holder < 0 ? S.tower.free : TEAM[holder];
    g.fill();
    // the dark side of every point
    g.fillStyle = S.tower.shade;
    for (let i = 0; i < STAR.length; i += 2) {
      tracePath(g, [[0, 0], STAR[i], STAR[i + 1]], c, c, r);
      g.fill();
    }
  }

  /** Crystals that lie where your side can see the ground: small diamonds, so nobody takes them for soldiers. */
  private drawCrystals(g: CanvasRenderingContext2D, world: World, view: MinimapView): void {
    const { k, dpr: d } = this;
    for (const c of world.crystals) {
      if (!view.groundVisible(c.x, c.y)) continue;
      tracePath(g, DIAMOND, c.x * k, c.y * k, (S.crystal.size + 1.2) * d);
      g.fillStyle = S.outline;
      g.fill();
      tracePath(g, DIAMOND, c.x * k, c.y * k, S.crystal.size * d);
      g.fillStyle = CRYSTALS[c.kind].color;
      g.fill();
      // the lit side
      tracePath(g, [DIAMOND[0], [0, 0], DIAMOND[3]], c.x * k, c.y * k, S.crystal.size * d);
      g.fillStyle = S.crystal.shine;
      g.fill();
    }
  }

  /** All dark edges first, so an army becomes one shape with a clear outline. Your own soldiers come last, on top. */
  private drawUnits(g: CanvasRenderingContext2D, world: World, view: MinimapView): void {
    const d = this.dpr;
    const { k, seen } = this;
    while (seen.length < world.players.length) seen.push([]);
    for (const list of seen) list.length = 0;
    for (let i = 0; i < world.unitHigh; i++) if (world.units[i].alive && view.unitVisible(i)) seen[world.units[i].owner].push(i);
    const dot = (i: number, grow: number) => {
      const u = world.units[i];
      const size = Math.max(2, Math.round((u.type === UT.Howitzer ? S.gun : S.unit) * 2 * d)) + 2 * grow;
      g.fillRect(Math.round(u.x * k - size / 2), Math.round(u.y * k - size / 2), size, size);
    };
    const edge = Math.max(1, Math.round(d * 0.8));
    g.fillStyle = S.outline;
    for (const list of seen) for (const i of list) dot(i, edge);
    const order = world.players.map((p) => p.id).sort((a, b) => Number(a === view.viewer) - Number(b === view.viewer));
    for (const p of order) {
      g.fillStyle = TEAM[p];
      for (const i of seen[p]) dot(i, 0);
      g.fillStyle = TEAM_LIGHT[p];
      for (const i of seen[p]) if (world.tick - world.units[i].lastHitTick < S.hit * SIM_HZ) dot(i, 0);
    }
  }

  draw(world: World, cam: Camera, view: MinimapView, time: number): void {
    if (this.liveAt < 0 || time < this.liveAt || time - this.liveAt >= 1 / LIVE_HZ) {
      this.liveAt = time;
      this.drawLive(world, view);
    }
    const g = this.ctx;
    const d = this.dpr;
    const { k } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.live, 0, 0);

    // a bunker of your side is under fire
    for (const s of world.structures) {
      if (!s.alive || s.type !== ST.Bunker || !world.allied(s.owner, view.viewer) || world.tick - s.lastHitTick > S.alarm.seconds * SIM_HZ) continue;
      const [x, y, w, h] = this.tile(tileIndex(s.x), tileIndex(s.y));
      g.strokeStyle = rgba(S.alarm.color, 0.55 + 0.45 * Math.sin(time * S.alarm.speed));
      g.lineWidth = 2.5 * d;
      g.strokeRect(x, y, w, h);
    }

    for (const r of view.rallies) {
      g.strokeStyle = g.fillStyle = FEEDBACK.go;
      g.lineWidth = 1.2 * d;
      g.beginPath();
      g.moveTo(r.fromX * k, r.fromY * k);
      g.lineTo(r.x * k, r.y * k);
      g.stroke();
      square(g, r.x * k, r.y * k, 2.2 * d);
      g.fill();
    }

    for (const n of view.nukes) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 14);
      g.strokeStyle = `rgba(255,60,60,${0.6 + 0.4 * pulse})`;
      g.fillStyle = `rgba(255,40,40,${0.15 + 0.2 * pulse})`;
      g.lineWidth = 2 * d;
      g.beginPath();
      g.arc(n.x * k, n.y * k, NUKE.radius * k, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }

    // rings that close in on the spot
    g.lineWidth = 1.8 * d;
    for (const p of view.pings) {
      for (let i = 0; i < S.ping.count; i++) {
        const t = (p.age - i * S.ping.gap) / S.ping.seconds;
        if (t <= 0 || t >= 1) continue;
        g.strokeStyle = rgba(p.color, Math.min(1, t * 3));
        g.beginPath();
        g.arc(p.x * k, p.y * k, (S.ping.from + (S.ping.to - S.ping.from) * t) * d, 0, Math.PI * 2);
        g.stroke();
      }
    }

    this.drawFrame(cam);
    g.save();
    g.scale(d, d);
    const small = { sx: (x: number) => (x * k) / d, sy: (y: number) => (y * k) / d, zoom: k / d };
    for (const m of view.orders) if (m.onMap) drawMarker(g, small, m, FEEDBACK.marker.mapPx);
    g.restore();
    drawSignalsOnMinimap(g, d, k, view.signals);
    this.cutCorners(g);
  }

  /** The frame around the map has cut corners, all but the one below the clock. */
  private cutCorners(g: CanvasRenderingContext2D): void {
    const c = S.cut * this.dpr;
    const { width: w } = this.canvas;
    g.fillStyle = S.seam;
    for (const [x, y, sx, sy] of [[w, 0, -1, 1], [w, w, -1, -1], [0, w, 1, -1]]) {
      tracePath(g, [[0, 0], [sx, 0], [0, sy]], x, y, c);
      g.fill();
    }
  }

  /** What the player sees on the screen. Where the view goes past the board, the frame stays at its edge. */
  private drawFrame(cam: Camera): void {
    const g = this.ctx;
    const d = this.dpr;
    const v = cam.visible();
    const max = this.canvas.width - d;
    const on = (w: number) => Math.round(Math.max(d, Math.min(max, w * this.k))) + 0.5;
    const [x, y, w, h] = [on(v.x0), on(v.y0), on(v.x1) - on(v.x0), on(v.y1) - on(v.y0)];
    g.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    g.lineWidth = 3 * d;
    g.strokeRect(x, y, w, h);
    g.strokeStyle = 'rgba(255, 255, 255, 0.6)';
    g.lineWidth = d;
    g.strokeRect(x, y, w, h);
    brackets(g, x, y, w, h, Math.min(S.frame.corner * d, w / 3, h / 3), 2 * d, '#fff');
  }
}

function octagon(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  const c = r * 0.41;
  g.beginPath();
  for (const [dx, dy] of [[-c, -r], [c, -r], [r, -c], [r, c], [c, r], [-c, r], [-r, c], [-r, -c]]) g.lineTo(x + dx, y + dy);
  g.closePath();
}

function square(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  g.rect(x - r, y - r, 2 * r, 2 * r);
}

/** The four corners of a rectangle, `arm` long. */
function brackets(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, arm: number, width: number, color: string): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineJoin = 'miter';
  g.beginPath();
  for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x + w, y + h, -1, -1], [x, y + h, 1, -1]]) {
    g.moveTo(cx + sx * arm, cy);
    g.lineTo(cx, cy);
    g.lineTo(cx, cy + sy * arm);
  }
  g.stroke();
}
