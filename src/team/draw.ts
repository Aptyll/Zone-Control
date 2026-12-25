import type { Game } from '../game';
import { TEAM_HUD as TEAM, TEAM_INK } from '../render/palette';
import { uiScale } from '../settings/uiScale';
import type { SignalKind } from '../sim/entities';
import { SIGNAL_WORDS, together, wayClear, type Block, type SignalMark } from './signals';

/**
 * Look of the signals. A badge is a small dark slab, lit from above like the console, with a line in the player's color around
 * it and a pale sign. A bunker's roof is the other way round, so nobody takes one for the other. It looks the same on the board,
 * the minimap and the buttons. Everything is in HUD pixels, so the interface size setting reaches it too, unless it says otherwise.
 */
export const SIGNAL_STYLE = {
  badge: 19, // half its width, with its line
  tip: 1.75, // from its middle to the tip that points at the spot, in half widths of its body
  tipSpread: 0.46, // half the angle that the tip takes of the badge
  body: { top: '#262d34', bottom: '#0e1216' },
  edge: 0.15, // the line in the player's color, in half widths
  rim: 1.5, // the dark line around that one
  /** Its tip stands this far above a building: from the roof to the top of the health bar in world units, and a gap. `bunker` is how far up a bunker's roof reaches, in half widths. */
  over: { bar: 0.78, gap: 6, bunker: 1.27 },
  pale: '#eef2f6',
  outline: 'rgba(3, 6, 10, 0.8)',
  text: 16,
  line: 19, // from one line of words to the next
  apart: 5, // half the room between two of them side by side
  words: { beside: 1.6, over: 1.3 }, // from the middle of a badge to its words, in half widths
  together: 2.4, // badges closer than this many half widths share one
  drop: { height: 30, seconds: 0.18 },
  fadeSeconds: 0.5,
  /** Two rings run out from the spot, so the eye finds it. World units and seconds. */
  ring: { radius: 6, seconds: 0.9, count: 2 },
  /** Room kept for the panels: a spot below them, or off the screen, gets its badge at the edge of what is left. */
  clear: { left: 40, right: 40, board: 256, top: 44, bottom: 288 },
  /** Between the minimap and the orders the panels are lower, and a spot above them is in plain sight. */
  between: { map: 238, orders: 390, bottom: 194 },
  newsWidth: 720, // the news in the middle at the top. A badge at the edge stays below it
  clickReach: 32,
  minimap: { badge: 8, edge: 0.2, roof: 4 }, // `roof`: half the height of a building there
  minimapRing: { from: 26, to: 6, seconds: 0.7, count: 3 },
};
const S = SIGNAL_STYLE;

/** From the middle of a badge of this size to the end of its tip. The line around it runs out into a point, too. */
const reach = (size: number, edge: number): number => size * ((1 - edge) * S.tip + edge * Math.hypot(1, (S.tip - Math.cos(S.tipSpread)) / Math.sin(S.tipSpread)));
const REACH = reach(S.badge, S.edge);
/** What a badge with its words needs above its tip. */
const above = (lines: number): number => REACH + S.badge * 1.7 + lines * S.line;
/** How far a badge's tip stands above the middle of a building whose roof reaches `top` world units up the screen, at this many pixels per world unit. */
const over = (top: number, zoom: number): number => (top + S.over.bar) * zoom + S.over.gap;
/** The window pixels a signal and the answer to it take above the middle of a bunker. `half` is half its width. */
export const signalHeight = (half: number, zoom: number): number => (over(half * S.over.bunker, zoom / uiScale()) + above(2)) * uiScale();

/**
 * Signs on a 24 x 24 grid, drawn as lines unless `solid`. Attack is the rifle and defend the wall of the player's own orders
 * (ui/icons.ts) in one color. Never the crosshair or a shield: those are the Snipers and the Brutes, on every tile and bunker.
 */
export const SIGNAL_ICONS: Record<SignalKind, { d: string; solid?: boolean }> = {
  look: { d: 'M12 4v9M12 19v.1' },
  attack: { d: 'M1.24 18.37L5.27 13.45 4.53 12.51 6.1 11.28 4.5 9.23 9.7 5.16 11.31 7.21 12.25 6.47 12.74 7.1 18.73 2.43 20.33 4.47 14.34 9.15 15.58 10.73 14.63 11.47 17.3 17 14.15 19.46 11.48 13.93 7.85 16.76 7.98 16.92 8.25 20.52 4.94 23.1z', solid: true },
  defend: { d: 'M12 1.38L8.98 2.1 7.06 4.03 6.45 6.92 6.45 12.48 17.55 12.48 17.55 6.92 16.94 4.03 15.02 2.1zM1 13.2H5V15.6H19V13.2H23V21.8H1z', solid: true },
  going: { d: 'M3.5 12h15M12.5 5.5L19 12l-6.5 6.5' },
  retreat: { d: 'M18.5 19v-6.5a5.5 5.5 0 0 0-11 0V18M3.5 14l4 4.5 4-4.5' },
};

const paths: Partial<Record<SignalKind, Path2D>> = {};

/**
 * The outline of a badge: a bunker roof, and a tip in this direction if it points somewhere. The roof turns with it, so the
 * tip always grows out of the middle of a side and the pin has the same shape wherever it points.
 */
function plate(x: number, y: number, r: number, tip?: number): Path2D {
  const c = r * 0.41;
  const p = new Path2D();
  for (const [dx, dy] of [[-c, -r], [c, -r], [r, -c], [r, c], [c, r], [-c, r], [-r, c], [-r, -c]]) p.lineTo(dx, dy);
  p.closePath();
  if (tip !== undefined) {
    const [w, h] = [Math.sin(S.tipSpread) * r, Math.cos(S.tipSpread) * r];
    p.moveTo(w, h);
    p.lineTo(0, r * S.tip);
    p.lineTo(-w, h);
    p.closePath();
  }
  const placed = new Path2D();
  placed.addPath(p, new DOMMatrix().translate(x, y).rotate(tip === undefined ? 0 : (tip * 180) / Math.PI - 90));
  return placed;
}

/** The sign of what is asked for, on a badge of this size. */
function drawSign(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, kind: SignalKind, ink: string): void {
  const { d, solid } = SIGNAL_ICONS[kind];
  const path = (paths[kind] ??= new Path2D(d));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(r / 16, r / 16);
  ctx.translate(-12, -12);
  ctx.fillStyle = ctx.strokeStyle = ink;
  ctx.lineWidth = kind === 'look' ? 4.4 : 2.7;
  ctx.lineCap = ctx.lineJoin = 'round';
  if (solid) ctx.fill(path);
  else ctx.stroke(path);
  ctx.restore();
}

/** A badge of this size, with its line. `tip` is the direction it points in, `px` one HUD pixel. */
function drawBadge(ctx: CanvasRenderingContext2D, x: number, y: number, kind: SignalKind, player: number, tip?: number, size = S.badge, edge = S.edge, px = 1): void {
  const r = size * (1 - edge);
  const all = plate(x, y, r, tip);
  ctx.lineJoin = 'miter';
  for (const [line, color] of [[size - r + S.rim * px, S.outline], [size - r, TEAM[player]]] as const) {
    ctx.lineWidth = 2 * line; // half of it goes under the body
    ctx.strokeStyle = color;
    ctx.stroke(all);
  }
  const light = ctx.createLinearGradient(x, y - r, x, y + r);
  light.addColorStop(0, S.body.top);
  light.addColorStop(1, S.body.bottom);
  ctx.fillStyle = light;
  ctx.fill(all);
  drawSign(ctx, x, y, r, kind, S.pale);
}

type Words = Array<[text: string, color: string]>;

const FONT = `700 ${S.text}px Rajdhani, system-ui, sans-serif`;

/** How wide the longest of these lines is. */
function widest(ctx: CanvasRenderingContext2D, lines: Words[]): number {
  ctx.font = FONT;
  return Math.max(...lines.map((l) => ctx.measureText(l.map(([t]) => t).join('')).width));
}

/** One line of words with a dark edge, in HUD pixels. `side`: 1 starts at x, -1 ends there, 0 is centered on it. */
export function words(ctx: CanvasRenderingContext2D, x: number, y: number, side: number, parts: Words): void {
  ctx.font = FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = S.outline;
  const widths = parts.map(([t]) => ctx.measureText(t).width);
  const all = widths.reduce((a, b) => a + b, 0);
  let at = x + ((side - 1) / 2) * all;
  parts.forEach(([text, color], i) => {
    ctx.strokeText(text, at, y);
    ctx.fillStyle = color;
    ctx.fillText(text, at, y);
    at += widths[i];
  });
}

/** What stands on a badge: who asks for what at this place, and the answers. `marks` has the newest one last. */
function linesOf(marks: readonly SignalMark[], game: Game): Words[] {
  const named = (p: number): [string, string] => [p === game.human ? 'You' : game.playerName(p), TEAM_INK[p]];
  const kinds = [...new Set(marks.map((m) => m.kind))];
  const lines: Words[] = kinds.map((kind) => {
    const from = [...new Set(marks.filter((m) => m.kind === kind).map((m) => m.from))].sort((a, b) => Number(b === game.human) - Number(a === game.human));
    const what: Words = [[SIGNAL_WORDS[kind], S.pale]];
    if (kinds.length === 1 && from.length === 1 && from[0] === game.human) return what; // nobody else said anything
    const who = from.flatMap((p, i): Words => (i ? [[' and ', S.pale], named(p)] : [named(p)]));
    who[who.length - 1][0] += ': ';
    return [...who, ...what];
  });
  const answers = new Map(marks.filter((m) => m.reply).map((m) => [m.reply!.from, m.reply!.text]));
  for (const [from, text] of answers) {
    const [name, color] = named(from);
    lines.push(text.startsWith(name) ? [[name, color], [text.slice(name.length), S.pale]] : [[text, S.pale]]);
  }
  return lines;
}

/** Where the badge of a signal stands, which way its tip points, and where its words go: beside it (`side`) or above it. They make way for others up the screen or down. */
interface Spot { mark: SignalMark; x: number; y: number; tip: number; side: number; up: boolean }

/**
 * Signals on the battlefield: a badge over the spot, with its meaning in words. While the spot is out of sight, the badge
 * waits at the edge of the screen and points there. The context has to be upright, in CSS pixels.
 */
export function drawSignals(ctx: CanvasRenderingContext2D, game: Game): void {
  const { mode } = game.input;
  const marks = game.signals.list;
  if ((!marks.length && mode.kind !== 'signal') || game.hud?.end.isOpen) return;
  const cam = game.cam;
  const u = uiScale();
  const C = S.clear;
  const x0 = C.left;
  const y0 = C.top;
  const x1 = cam.w / u - (game.hud?.board.open ? C.board : C.right);
  const y1 = cam.h / u - C.bottom;
  const low = (x: number) => (x > S.between.map && x < cam.w / u - S.between.orders ? cam.h / u - S.between.bottom : y1);
  ctx.save();
  ctx.scale(u, u);
  const spots = marks.map((mark): Spot => {
    const m = mark;
    const x = cam.sx(m.x) / u;
    const y = cam.sy(m.y) / u;
    const room = above(m.reply ? 2 : 1);
    m.edge = null;
    if (x >= x0 && x <= x1 && y >= room && y <= low(x)) {
      ctx.globalAlpha = alphaOf(m);
      drawRings(ctx, x, y, m.age, ((S.ring.radius + m.size) * cam.zoom) / u, cam.ky, TEAM[m.from]);
      const left = 1 - Math.min(1, m.age / S.drop.seconds);
      const by = Math.max(room, m.size ? y - over(m.top, cam.zoom / u) : y) - REACH - left * left * S.drop.height;
      return { mark, x, y: by, tip: Math.PI / 2, side: 0, up: true };
    }
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const k = Math.min((x1 - x0) / 2 / Math.max(1, Math.abs(x - cx)), (y1 - y0) / 2 / Math.max(1, Math.abs(y - cy)));
    const ex = cx + (x - cx) * k;
    let ey = cy + (y - cy) * k;
    const news = game.hud?.newsReach ?? 0;
    if (news && Math.abs(ex - cam.w / u / 2) < S.newsWidth / 2) ey = Math.max(ey, news + S.badge * 1.4);
    m.edge = { x: ex * u, y: ey * u };
    // the words stand beside it, toward the middle of the screen. Above it they lay on the roof of a bunker near the lower edge
    return { mark, x: ex, y: ey, tip: Math.atan2(y - cy, x - cx), side: ex > cx ? -1 : 1, up: ey > cy };
  });
  // one place has one badge, whoever asked for what there, and no words lie on others
  const places = together(spots, S.badge * S.together);
  const taken: Block[] = places.map((p) => p.at(-1)!).map(({ x, y }) => ({ left: x - S.badge, right: x + S.badge, top: y - S.badge, bottom: y + S.badge }));
  for (const place of places) {
    const { mark, x, y, tip, side, up } = place.at(-1)!;
    const lines = linesOf(place.map((p) => p.mark), game);
    const wide = widest(ctx, lines);
    const tall = lines.length * S.line;
    const at = (way: number) => {
      const from = x + way * S.badge * S.words.beside;
      const left = from + ((way - 1) / 2) * wide;
      const top = way ? y - tall / 2 : y - S.badge * S.words.over - tall;
      return { from, way, left: left - S.apart, right: left + wide + S.apart, top, bottom: top + tall };
    };
    // where something stands beside it, they go to the other side, or else up or down
    const block = [at(side), at(-side)].find((b) => b.left >= 0 && b.right <= x1 + S.badge && !wayClear(b, taken, -1)) ?? at(side);
    const by = wayClear(block, taken, up ? -1 : 1);
    taken.push({ ...block, top: block.top + by, bottom: block.bottom + by });
    ctx.globalAlpha = alphaOf(mark);
    drawBadge(ctx, x, y, mark.kind, mark.from, tip);
    lines.forEach((l, i) => words(ctx, block.from, block.top + by + (i + 0.5) * S.line, block.way, l));
  }
  // while a signal waits for its spot, its badge hangs on the mouse
  if (mode.kind === 'signal') {
    ctx.globalAlpha = 1;
    const kind = mode.signal === 'auto' ? game.signalFor(...game.input.mouseWorld()) : mode.signal;
    drawBadge(ctx, game.input.mouseX / u + S.badge * 1.7, game.input.mouseY / u + S.badge * 1.7, kind, game.human);
  }
  ctx.restore();
}

const alphaOf = (m: SignalMark): number => Math.min(1, (m.until - m.age) / S.fadeSeconds);

function drawRings(ctx: CanvasRenderingContext2D, x: number, y: number, age: number, radius: number, ky: number, color: string): void {
  ctx.save();
  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  for (let i = 0; i < S.ring.count; i++) {
    const k = age / S.ring.seconds - i * 0.5;
    if (k <= 0 || k >= 1) continue;
    const r = radius * (1 - (1 - k) ** 2);
    ctx.globalAlpha = 1 - k;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * ky, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * The same signals on the minimap. `d` is how many of its pixels make one HUD pixel, `k` how many one world unit. A pin stands
 * above its spot, or hangs below it at the upper edge, so it never covers what it is about.
 */
export function drawSignalsOnMinimap(ctx: CanvasRenderingContext2D, d: number, k: number, marks: readonly SignalMark[]): void {
  const R = S.minimapRing;
  const { badge, edge, roof } = S.minimap;
  const half = (badge + S.rim) * d;
  for (const m of marks) {
    const x = m.x * k;
    const y = m.y * k;
    ctx.lineWidth = 1.6 * d;
    ctx.strokeStyle = TEAM[m.from];
    for (let i = 0; i < R.count; i++) {
      // rings close in on the spot, like StarCraft II's pings
      const t = m.age / R.seconds - i * 0.6;
      if (t <= 0 || t >= 1) continue;
      ctx.globalAlpha = Math.min(1, t * 2);
      ctx.beginPath();
      ctx.arc(x, y, (R.from + (R.to - R.from) * t) * d, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = Math.min(1, (m.until - m.age) / S.fadeSeconds);
    const far = (reach(badge, edge) + (m.size && roof)) * d;
    const by = y - far < half ? y + far : y - far;
    const bx = Math.max(half, Math.min(ctx.canvas.width - half, x));
    drawBadge(ctx, bx, by, m.kind, m.from, Math.atan2(y - by, x - bx), badge * d, edge, d);
  }
  ctx.globalAlpha = 1;
}
