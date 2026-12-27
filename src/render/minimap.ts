import { CRYSTALS, MAP, NUKE, SIM_HZ, ST, TILE, UT } from '../config';
import { bayAt, bayRect, tileIndex, tileRing } from '../sim/map';
import type { Structure } from '../sim/entities';
import type { World } from '../sim/world';
import { drawSignalsOnMinimap } from '../team/draw';
import type { SignalMark } from '../team/signals';
import type { Camera } from './camera';
import { FEEDBACK, drawMarker, type Marker } from './feedback';
import { DANGER, GROUND, TEAM, TEAM_HUD, calm, cornerColor, rgba, shade } from './palette';
import { closeIn } from './shapes';
import { STAR, SYMBOL, symbolCanvas, tracePath } from './symbols';

/** A spot that lights up for a moment. With `of`, that bunker and its tile do, also where nobody has looked yet. */
export interface Ping {
  x: number;
  y: number;
  age: number;
  color: string;
  of?: Structure;
}

/** How bright a bunker is that lit up this long ago. It does not go out between two flashes, or it would come and go like a mistake. */
function glow(age: number): number {
  const { rise, seconds, rest, for: whole, ends } = S.flash;
  const falls = 1 - (1 - rest) * Math.max(0, Math.min(1, (age - rise) / (seconds - rise)));
  return Math.max(0, Math.min(falls, age / rise, (whole - age) / ends));
}

/** Whether nothing of it is left to see. */
export const isOver = (p: Ping): boolean => p.age >= (p.of ? S.flash.for : S.ping.seconds + S.ping.count * S.ping.gap);

/** What the player whose map it is may see. */
export interface MinimapView {
  viewer: number;
  /** Those in sight, and copies of the others as they were when they were last seen. */
  buildings: () => Iterable<Structure>;
  unitVisible: (uid: number) => boolean;
  groundVisible: (x: number, y: number) => boolean;
  fogCanvas: HTMLCanvasElement | null;
  nukes: Array<{ x: number; y: number }>;
  /** Where the player's own Builders are about to call one. */
  called: Array<{ x: number; y: number }>;
  /** Of the selected bunkers only. */
  rallies: Array<{ fromX: number; fromY: number; to: { x: number; y: number } }>;
  pings: readonly Ping[];
  signals: readonly SignalMark[];
  orders: readonly Marker[];
  /** The player may be choosing a tile for a bunker. */
  choosing: boolean;
  /** The bunkers that an order is for which waits for its target. */
  aimed: 'foes' | 'friends' | null;
}

/** The look. Sizes are HUD pixels, times are seconds. Guide: docs/visuals/hud.md. */
const S = {
  /** The four rings, from the outer one inward. The steps are wider than on the board, because fog and the small size swallow half of them. */
  ground: ['#282d33', '#363d45', '#475059', '#5f6974'],
  seam: '#08090b',
  /** The light of the arena: from the upper left over everything, and on the upper and left edge of every tile. */
  light: ['rgba(255, 255, 255, 0.05)', 'rgba(255, 255, 255, 0)', 'rgba(0, 0, 0, 0.12)'],
  edge: 'rgba(255, 255, 255, 0.075)',
  /** The soldiers a tile makes. They show only while the player may be choosing one, and take this many seconds to come and go. */
  symbol: { size: 13, color: '#dce7f4', strength: 0.62, seconds: 0.2 },
  /** The players' colors here: calmer than on the board, and lighter, so that any two of them are as easy to tell apart. */
  player: { gray: 0.34, light: 1.03 },
  /** The frame around the four tiles in the middle. */
  middle: 'rgba(196, 212, 232, 0.3)',
  /** The corners, where the upgrades are: a dark floor with a cut corner, thin lines and the sign of the upgrades. */
  bay: { floor: '#121519', cut: 7, inset: 3, arm: 5, sign: 12, line: 0.45, tint: 0.09, mark: 0.45, out: 0.5 },
  /** Lighter than on the board: here the shape of the map matters more. */
  fog: 0.62,
  /** The tile of a bunker takes its owner's color. `memory` is for what was only seen earlier. */
  held: { fill: 0.3, line: 0.95, memory: 0.55 },
  bunker: { size: 5, lit: 1.22, dark: 0.68, ring: 1.6 }, // half its width, its light and dark side, and the line of one under construction
  building: { min: 2, max: 3.4 },
  /** Half the width of a soldier and of a Howitzer, and the dark edge around an army. */
  unit: 1.25,
  gun: 2.5,
  rim: 0.8,
  outline: '#07090c',
  /** A soldier flashes this long after a hit, so fights sparkle. */
  hit: { seconds: 0.12, color: 'rgba(255, 255, 255, 0.75)' },
  /**
   * A bunker of your side is under fire: its tile flashes red, and then only its frame stays red, until nobody has hit it for
   * so many seconds. It flashes again when it had peace for a while.
   */
  alarm: { seconds: 2, color: DANGER, frame: 2, line: 0.85, flash: { count: 2, seconds: 0.55, fill: 0.75 }, peace: 8 },
  tower: { reach: 8.5, edge: 1, free: '#c3ccd6', shade: 'rgba(6, 8, 11, 0.34)' },
  /** The circle of a nuke that the player's own Builder is about to call. */
  called: { line: 1.4, alpha: 0.95, fill: 0.16 },
  crystal: { size: 3.2, shine: 'rgba(255, 255, 255, 0.6)' },
  ping: { from: 24, to: 5, seconds: 0.6, count: 2, gap: 0.35 },
  /**
   * A bunker that lights up: how fast it is there, how long it takes to go back to a part of that light, how long it stays
   * like this, and how much of its tile takes the color. `for` is longer than the pause between two flashes (TIPS.pingLater).
   */
  flash: { rise: 0.15, seconds: 1.1, rest: 0.4, for: 3.3, ends: 0.3, fill: 0.5 },
  /** While an attack waits for its target: how dark everything gets but the enemies' bunkers, and how much of their color those tiles take. */
  aimed: { dark: 0.45, fill: 0.55, seconds: 0.16 },
  frame: { line: 'rgba(255, 255, 255, 0.92)', shade: 'rgba(0, 0, 0, 0.5)', inside: 'rgba(255, 255, 255, 0.05)', cut: 3 },
};

/** Buildings, units and fog are redrawn this many times a second. A unit crosses one dot in about half a second. */
const LIVE_HZ = 15;

const DIAMOND = [[0, -1.25], [1, 0], [0, 1.25], [-1, 0]] as const;

export class Minimap {
  readonly canvas: HTMLCanvasElement;
  /** Its width in HUD pixels. */
  size = 224;
  private ctx: CanvasRenderingContext2D;
  private bg = document.createElement('canvas');
  private live = document.createElement('canvas');
  private liveAt = -1;
  private dpr = 1;
  /** Signs that were painted already, see `sign`. */
  private signs = new Map<string, HTMLCanvasElement>();
  /** How much of the tiles' signs shows, 0 to 1. */
  private symbols = 0;
  /** How far the bunkers stand out that an order is for, 0 to 1, and which ones they are. */
  private aims = 0;
  private aimed: MinimapView['aimed'] = null;
  /** The players' colors on this map. */
  private colors: string[] = [];
  /** Visible units by owner, to draw one color at a time. */
  private seen: number[][] = [];
  /** Bunkers of your side that are or were under fire: when it began, and when it was seen last. */
  private alarms = new Map<number, { since: number; last: number }>();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.setScale(1);
  }

  /** Fills its place in the console with whole pixels of the screen, now that the HUD has this scale. */
  setScale(scale: number): void {
    this.dpr = Math.min(3, (window.devicePixelRatio || 1) * scale);
    this.size = parseFloat(getComputedStyle(this.canvas).width) || this.size;
    for (const c of [this.canvas, this.bg, this.live]) c.width = c.height = Math.round(this.size * this.dpr);
    this.redraw();
  }

  /** Repaints the board, for a new match or new colors. */
  redraw(): void {
    this.liveAt = -1;
    this.signs.clear();
    this.alarms.clear();
    this.colors = TEAM.map((c) => calm(c, S.player.gray, S.player.light));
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

  /** What never changes: the tiles. */
  private drawBoard(): void {
    const g = this.bg.getContext('2d')!;
    const { px } = this;
    g.fillStyle = S.seam;
    g.fillRect(0, 0, this.bg.width, this.bg.height);
    for (let row = 0; row < MAP.tiles; row++) {
      for (let col = 0; col < MAP.tiles; col++) {
        const [x, y, w, h] = this.tile(col, row);
        g.fillStyle = S.ground[tileRing(col, row)];
        g.fillRect(x, y, w, h);
        g.fillStyle = S.edge;
        g.fillRect(x, y, w, px);
        g.fillRect(x, y + px, px, h - px);
      }
    }
    const all = this.bg.width;
    const light = g.createLinearGradient(0, 0, all, all);
    S.light.forEach((color, i) => light.addColorStop(i / (S.light.length - 1), color));
    g.fillStyle = light;
    g.fillRect(0, 0, all, all);
    const [x0, y0] = this.tile(MAP.tiles / 2 - 1, MAP.tiles / 2 - 1);
    const [x1, y1, w, h] = this.tile(MAP.tiles / 2, MAP.tiles / 2);
    outline(g, x0, y0, x1 + w - x0, y1 + h - y0, px, S.middle);
  }

  /** A sign in the middle of a tile. Each has a canvas of its own, because Safari's engine may draw it only later: with one for all, every tile had the last sign. */
  private sign(g: CanvasRenderingContext2D, tile: readonly number[], symbol: number, size: number, color: string): void {
    const key = `${symbol} ${color}`;
    const sign = this.signs.get(key) ?? symbolCanvas(symbol, Math.round(size * this.dpr), color);
    this.signs.set(key, sign);
    const [x, y, w, h] = tile;
    g.drawImage(sign, Math.round(x + (w - sign.width) / 2), Math.round(y + (h - sign.height) / 2));
  }

  /** What a bunker makes on each tile that has none yet. */
  private drawSymbols(g: CanvasRenderingContext2D, known: Array<[Structure, number]>): void {
    if (!this.symbols) return;
    const full = new Set(known.filter(([s]) => s.type === ST.Bunker).map(([s]) => tileIndex(s.y) * MAP.tiles + tileIndex(s.x)));
    g.globalAlpha = S.symbol.strength * this.symbols;
    for (let row = 0; row < MAP.tiles; row++) {
      for (let col = 0; col < MAP.tiles; col++) {
        if (full.has(row * MAP.tiles + col) || bayAt((col + 0.5) * TILE, (row + 0.5) * TILE) >= 0) continue;
        this.sign(g, this.tile(col, row), tileRing(col, row), S.symbol.size, S.symbol.color);
      }
    }
    g.globalAlpha = 1;
  }

  /** One HUD pixel in whole canvas pixels: a line this wide is sharp at every size. */
  private get px(): number {
    return Math.max(1, Math.round(this.dpr));
  }

  /** Converts a minimap pixel (CSS px relative to canvas) to world coords. */
  toWorld(px: number, py: number): [number, number] {
    const k = MAP.size / this.size;
    return [Math.max(0, Math.min(MAP.size, px * k)), Math.max(0, Math.min(MAP.size, py * k))];
  }

  /** Everything that moves slowly at this size. */
  private drawLive(world: World, view: MinimapView, time: number): void {
    const g = this.live.getContext('2d')!;
    g.drawImage(this.bg, 0, 0);
    if (view.fogCanvas) {
      g.imageSmoothingEnabled = true;
      g.globalAlpha = S.fog;
      g.drawImage(view.fogCanvas, 0, 0, this.live.width, this.live.height);
      g.globalAlpha = 1;
    }
    this.drawCorners(g, world);
    this.drawCrystals(g, world, view);

    const known = [...view.buildings()].map((s): [Structure, number] => [s, world.structures[s.id] === s ? 1 : S.held.memory]);
    this.drawSymbols(g, known);
    const bunkers = known.filter(([s]) => s.type === ST.Bunker);
    const isTarget = (s: Structure) => !!this.aims && world.allied(s.owner, view.viewer) === (this.aimed === 'friends');
    for (const [s, strength] of bunkers) this.drawHeld(g, s, strength, S.held.fill);
    if (this.aims) {
      g.fillStyle = `rgba(0, 0, 0, ${S.aimed.dark * this.aims})`;
      g.fillRect(0, 0, this.live.width, this.live.height);
      for (const [s] of bunkers) if (isTarget(s)) this.drawHeld(g, s, this.aims, S.aimed.fill);
    }
    for (const [s] of bunkers) if (world.allied(s.owner, view.viewer)) this.drawAlarm(g, s, world.tick, time);
    for (const [s, strength] of known) if (s.type !== ST.Bunker) this.drawBuilding(g, s, strength);
    this.drawUnits(g, world, view);
    // on top, because they decide who wins. The watchtower has soldiers around it for most of a match
    for (const [s, strength] of bunkers) this.drawBuilding(g, s, isTarget(s) ? Math.max(strength, this.aims) : strength);
    this.drawTower(g, world);
  }

  /** The tile of a bunker in its owner's color. */
  private drawHeld(g: CanvasRenderingContext2D, s: Structure, strength: number, fill: number): void {
    const { px } = this;
    const [x, y, w, h] = this.tile(tileIndex(s.x), tileIndex(s.y));
    g.fillStyle = rgba(TEAM_HUD[s.owner], fill * strength);
    g.fillRect(x, y, w, h);
    outline(g, x + px, y + px, w - 2 * px, h - 2 * px, px, rgba(TEAM_HUD[s.owner], S.held.line * strength));
  }

  /** Below the soldiers, because who fights whom there is what the player looks for next. */
  private drawAlarm(g: CanvasRenderingContext2D, s: Structure, tick: number, time: number): void {
    const { seconds, color, frame, line, flash, peace } = S.alarm;
    let alarm = this.alarms.get(s.id);
    const hit = tick - s.lastHitTick <= seconds * SIM_HZ;
    if (hit && (!alarm || time - alarm.last > peace)) this.alarms.set(s.id, (alarm = { since: time, last: time }));
    if (!hit || !alarm) return;
    alarm.last = time;
    const [x, y, w, h] = this.tile(tileIndex(s.x), tileIndex(s.y));
    const beat = (time - alarm.since) / flash.seconds;
    if (beat < flash.count) {
      g.fillStyle = rgba(color, flash.fill * Math.sin(beat * Math.PI) ** 2);
      g.fillRect(x, y, w, h);
    }
    outline(g, x, y, w, h, frame * this.px, rgba(color, line));
  }

  /** A roof with the light from the upper left, or only its edge while it is under construction. `edge` is how strong the dark line around it is. */
  private drawBuilding(g: CanvasRenderingContext2D, s: Structure, strength = 1, edge = 1): void {
    const { dpr: d, k } = this;
    const bunker = s.type === ST.Bunker;
    const [x, y] = [s.x * k, s.y * k];
    const r = (bunker ? S.bunker.size : Math.max(S.building.min, Math.min(S.building.max, (s.look * k) / d))) * d;
    const shape = (size: number) => (bunker ? octagon(g, x, y, size) : square(g, x, y, size));
    shape(r + d);
    g.globalAlpha = edge;
    g.fillStyle = S.outline;
    g.fill();
    g.globalAlpha = strength;
    if (s.built) {
      const roof = g.createLinearGradient(x - r * 0.7, y - r * 0.7, x + r * 0.7, y + r * 0.7);
      roof.addColorStop(0.35, shade(this.colors[s.owner], S.bunker.lit));
      roof.addColorStop(0.65, shade(this.colors[s.owner], S.bunker.dark));
      shape(r);
      g.fillStyle = bunker ? roof : this.colors[s.owner];
      g.fill();
    } else {
      shape(r - (S.bunker.ring * d) / 2);
      g.lineWidth = S.bunker.ring * d;
      g.strokeStyle = this.colors[s.owner];
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  /** Whose corner is whose. It goes gray when that team is out. */
  private drawCorners(g: CanvasRenderingContext2D, world: World): void {
    const { dpr: d, px } = this;
    const B = S.bay;
    for (let corner = 0; corner < 4; corner++) {
      const [x0, y0, x1] = bayRect(corner);
      if (x1 <= x0) continue;
      const [x, y, w, h] = this.tile(tileIndex(x0), tileIndex(y0));
      const alive = world.players.some((p) => p.alive && p.team === world.corners[corner]);
      const color = alive ? calm(cornerColor(corner)) : GROUND.ringLine[3];
      const strength = alive ? 1 : B.out;
      g.fillStyle = B.floor;
      g.fillRect(x, y, w, h);
      g.fillStyle = rgba(color, B.tint * strength);
      g.fillRect(x, y, w, h);
      this.sign(g, [x, y, w, h], SYMBOL.Upgrade, B.sign, rgba(color, B.mark * strength));
      // the outer corner is cut, like the board's
      const [ox, oy] = [x0 === 0 ? -1 : 1, y0 === 0 ? -1 : 1];
      tracePath(g, [[0, 0], [-ox, 0], [0, -oy]], ox < 0 ? x : x + w, oy < 0 ? y : y + h, B.cut * d);
      g.fillStyle = S.seam;
      g.fill();
      const half = (Math.floor(TILE * this.k) - 2 * px - 2 * Math.round(B.inset * d)) / 2; // some tiles are a little larger than others, and these four signs are one size
      const [cx, cy, arm, cut] = [x + w / 2, y + h / 2, B.arm * d, (B.cut - 1) * d];
      g.strokeStyle = rgba(color, B.line * strength);
      g.lineWidth = px;
      g.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const c = sx === ox && sy === oy ? cut : 0;
        const at = (dx: number, dy: number) => [Math.round(cx + sx * (half - dx) - px / 2) + px / 2, Math.round(cy + sy * (half - dy) - px / 2) + px / 2] as const;
        g.moveTo(...at(c + arm, 0));
        g.lineTo(...at(c, 0));
        g.lineTo(...at(0, c));
        g.lineTo(...at(0, c + arm));
      }
      g.stroke();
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
    g.lineWidth = 2 * S.tower.edge * d;
    g.strokeStyle = S.outline;
    g.stroke();
    g.fillStyle = holder < 0 ? S.tower.free : this.colors[holder];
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
    const dots = (list: number[], grow: number, color: string) => {
      g.beginPath();
      for (const i of list) {
        const u = world.units[i];
        const [x, y, r] = [u.x * k, u.y * k, (u.type === UT.Howitzer ? S.gun : S.unit) * d + grow];
        // eight corners look round at this size and cost half of a circle
        const c = r * 0.42;
        g.moveTo(x - c, y - r);
        g.lineTo(x + c, y - r);
        g.lineTo(x + r, y - c);
        g.lineTo(x + r, y + c);
        g.lineTo(x + c, y + r);
        g.lineTo(x - c, y + r);
        g.lineTo(x - r, y + c);
        g.lineTo(x - r, y - c);
      }
      g.fillStyle = color;
      g.fill();
    };
    for (const list of seen) dots(list, S.rim * d, S.outline);
    const order = world.players.map((p) => p.id).sort((a, b) => Number(a === view.viewer) - Number(b === view.viewer));
    for (const p of order) {
      dots(seen[p], 0, this.colors[p]);
      dots(seen[p].filter((i) => world.tick - world.units[i].lastHitTick < S.hit.seconds * SIM_HZ), 0, S.hit.color);
    }
  }

  draw(world: World, cam: Camera, view: MinimapView, time: number): void {
    const past = time - this.liveAt;
    const first = this.liveAt < 0 || past < 0;
    const [choosing, aiming] = [Number(view.choosing), Number(!!view.aimed)];
    // what answers a key begins at once, and moves in every frame
    if (first || past >= 1 / LIVE_HZ || this.symbols !== choosing || this.aims !== aiming) {
      const toward = (is: number, to: number, seconds: number) => (first ? 0 : is < to ? Math.min(to, is + past / seconds) : Math.max(to, is - past / seconds));
      this.symbols = toward(this.symbols, choosing, S.symbol.seconds);
      this.aims = toward(this.aims, aiming, S.aimed.seconds);
      this.aimed = view.aimed ?? this.aimed;
      this.liveAt = time;
      this.drawLive(world, view, time);
    }
    const g = this.ctx;
    const d = this.dpr;
    const { k } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.live, 0, 0);

    for (const r of view.rallies) {
      g.strokeStyle = g.fillStyle = FEEDBACK.go;
      g.lineWidth = 1.2 * d;
      g.beginPath();
      g.moveTo(r.fromX * k, r.fromY * k);
      g.lineTo(r.to.x * k, r.to.y * k);
      g.stroke();
      square(g, r.to.x * k, r.to.y * k, 2.2 * d);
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

    for (const n of view.called) {
      g.strokeStyle = rgba(DANGER, S.called.alpha);
      g.fillStyle = rgba(DANGER, S.called.fill);
      g.lineWidth = S.called.line * d;
      g.beginPath();
      g.arc(n.x * k, n.y * k, NUKE.radius * k, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }

    g.lineWidth = 1.8 * d;
    const lit = new Map<Structure, number>();
    for (const p of view.pings) {
      if (p.of) {
        lit.set(p.of, Math.max(lit.get(p.of) ?? 0, glow(p.age)));
        continue;
      }
      g.strokeStyle = p.color;
      closeIn(g, p.x * k, p.y * k, p.age, S.ping, d);
    }
    for (const [s, strength] of lit) {
      this.drawHeld(g, s, strength, S.flash.fill);
      this.drawBuilding(g, s, strength, strength);
    }

    this.drawFrame(cam);
    g.save();
    g.scale(d, d);
    const small = { sx: (x: number) => (x * k) / d, sy: (y: number) => (y * k) / d, zoom: k / d };
    for (const m of view.orders) if (m.onMap) drawMarker(g, small, m, FEEDBACK.marker.mapPx);
    g.restore();
    drawSignalsOnMinimap(g, d, k, view.signals);
  }

  /** What the player sees on the screen. Where the view goes past the board, the frame stays at its edge. */
  private drawFrame(cam: Camera): void {
    const { ctx: g, k, px } = this;
    const v = cam.visible();
    const max = this.canvas.width - px;
    const on = (w: number) => Math.round(Math.max(px, Math.min(max, w * k)));
    const [x, y] = [on(v.x0), on(v.y0)];
    const [w, h] = [on(v.x1) - x, on(v.y1) - y];
    g.fillStyle = S.frame.inside;
    g.fillRect(x, y, w, h);
    // cut corners, like everything in the HUD
    const c = Math.min(S.frame.cut * this.dpr, w / 3, h / 3);
    const [l, t, r, b] = [x + px / 2, y + px / 2, x + w - px / 2, y + h - px / 2];
    g.beginPath();
    for (const [i, j] of [[l + c, t], [r - c, t], [r, t + c], [r, b - c], [r - c, b], [l + c, b], [l, b - c], [l, t + c]]) g.lineTo(i, j);
    g.closePath();
    g.lineJoin = 'miter';
    for (const [width, color] of [[3 * px, S.frame.shade], [px, S.frame.line]] as const) {
      g.lineWidth = width;
      g.strokeStyle = color;
      g.stroke();
    }
  }
}

/** A frame inside a rectangle, `line` wide, on whole pixels. */
function outline(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, line: number, color: string): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, line);
  g.fillRect(x, y + h - line, w, line);
  g.fillRect(x, y + line, line, h - 2 * line);
  g.fillRect(x + w - line, y + line, line, h - 2 * line);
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
