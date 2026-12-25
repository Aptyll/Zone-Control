import type { Game } from '../game';
import { TEAM_HUD as TEAM, shade } from '../render/palette';
import { uiScale } from '../settings/uiScale';
import type { SignalKind } from '../sim/entities';
import { SIGNAL_WORDS, type SignalMark } from './signals';

/**
 * Look of the signals. A badge is a bunker roof: eight corners, the player's color, a dark symbol, lit from above like the
 * slabs of the console. Everything is in HUD pixels, so the interface size setting reaches it too, unless it says otherwise.
 */
export const SIGNAL_STYLE = {
  badge: 19, // half its width
  tip: 1.75, // from its middle to the tip that points at the spot, in half widths
  tipSpread: 0.46, // half the angle that the tip takes of the badge
  light: { top: 1.14, bottom: 0.8, edge: 'rgba(255, 255, 255, 0.38)' },
  rim: 0.14, // the dark line around it, in half widths
  /** Its tip stands this far above a building: a share of the building's size, and the health bar. */
  over: { size: 1.35, bar: 10 },
  ink: '#0b0f14',
  /** On the minimap: a dark badge with a pale sign. */
  dark: '#12161a',
  pale: '#eef2f6',
  ringRim: 0.24,
  outline: 'rgba(3, 6, 10, 0.8)',
  text: 17,
  line: 19, // from one line of words to the next
  drop: { height: 30, seconds: 0.18 },
  fadeSeconds: 0.5,
  /** Two rings run out from the spot, so the eye finds it. World units and seconds. */
  ring: { radius: 6, seconds: 0.9, count: 2 },
  /** Room kept for the panels: a spot below them, or off the screen, gets its badge at the edge of what is left. */
  clear: { left: 40, right: 40, board: 256, top: 44, bottom: 300 },
  /** Between the minimap and the orders the panels are lower, and a spot above them is in plain sight. */
  between: { map: 252, orders: 400, bottom: 206 },
  newsWidth: 720, // the news in the middle at the top. A badge at the edge stays below it
  clickReach: 32,
  minimap: 7.5,
  minimapRing: { from: 26, to: 6, seconds: 0.7, count: 3 },
};
const S = SIGNAL_STYLE;

/** What a badge with its words needs above its tip. */
const above = (lines: number): number => S.badge * (S.tip + 1.7) + lines * S.line;
/** How far a badge's tip stands above the middle of a building, at this many pixels per world unit. `size` is half its width. */
const over = (size: number, zoom: number): number => size * S.over.size * zoom + S.over.bar;
/** The window pixels a signal and the answer to it take above the middle of a building. */
export const signalHeight = (size: number, zoom: number): number => (over(size, zoom / uiScale()) + above(2)) * uiScale();

/** Symbols on a 24 x 24 grid, drawn as lines unless `solid`. The buttons in the HUD use the same ones. */
export const SIGNAL_ICONS: Record<SignalKind, { d: string; solid?: boolean }> = {
  look: { d: 'M12 4v9M12 19v.1' },
  attack: { d: 'M12 6.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11zM12 2.5v6M12 15.5v6M2.5 12h6M15.5 12h6' },
  defend: { d: 'M12 3l7.5 2.8v5.4c0 4.8-3 8-7.5 9.8-4.5-1.8-7.5-5-7.5-9.8V5.8z', solid: true },
  going: { d: 'M3.5 12h15M12.5 5.5L19 12l-6.5 6.5' },
  retreat: { d: 'M18.5 19v-6.5a5.5 5.5 0 0 0-11 0V18M3.5 14l4 4.5 4-4.5' },
};

const paths: Partial<Record<SignalKind, Path2D>> = {};

/** The outline of a badge: a bunker roof, and a tip in this direction if it points somewhere. One piece, whatever is drawn with it. */
function plate(x: number, y: number, r: number, tip?: number): Path2D {
  const c = r * 0.41;
  const p = new Path2D();
  for (const [dx, dy] of [[-c, -r], [c, -r], [r, -c], [r, c], [c, r], [-c, r], [-r, c], [-r, -c]]) p.lineTo(x + dx, y + dy);
  p.closePath();
  if (tip === undefined) return p;
  for (const [a, far] of [[-S.tipSpread, r], [0, r * S.tip], [S.tipSpread, r]]) p[a < 0 ? 'moveTo' : 'lineTo'](x + Math.cos(tip + a) * far, y + Math.sin(tip + a) * far);
  p.closePath();
  return p;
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

/** A badge on the battlefield. `tip` is the direction it points in. */
function drawBadge(ctx: CanvasRenderingContext2D, x: number, y: number, kind: SignalKind, player: number, tip?: number): void {
  const r = S.badge;
  const color = TEAM[player];
  const all = plate(x, y, r, tip);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2 * S.rim * r;
  ctx.strokeStyle = S.outline;
  ctx.stroke(all);
  const light = ctx.createLinearGradient(x, y - r, x, y + r);
  light.addColorStop(0, shade(color, S.light.top));
  light.addColorStop(1, shade(color, S.light.bottom));
  ctx.fillStyle = light;
  ctx.fill(all);
  const [e, c] = [r - 0.5, r * 0.41];
  ctx.beginPath();
  for (const [dx, dy] of [[-e, -c], [-c, -e], [c, -e], [e, -c]]) ctx.lineTo(x + dx, y + dy);
  ctx.lineWidth = 1;
  ctx.strokeStyle = S.light.edge;
  ctx.stroke();
  drawSign(ctx, x, y, r, kind, S.ink);
}

type Words = Array<[text: string, color: string]>;

/** One line of words with a dark edge, in HUD pixels. `side`: 1 starts at x, -1 ends there, 0 is centered on it. */
export function words(ctx: CanvasRenderingContext2D, x: number, y: number, side: number, parts: Words): void {
  ctx.font = `700 ${S.text}px Rajdhani, system-ui, sans-serif`;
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

/** What stands on a badge: who says what, and the answer to it. */
function linesOf(m: SignalMark, game: Game): Words[] {
  const what: [string, string] = [SIGNAL_WORDS[m.kind], S.pale];
  const lines: Words[] = [m.from === game.human ? [what] : [[`${game.playerName(m.from)}: `, TEAM[m.from]], what]];
  if (m.reply) lines.push([[m.reply.text, TEAM[m.reply.from]]]);
  return lines;
}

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
  for (const m of marks) {
    const x = cam.sx(m.x) / u;
    const y = cam.sy(m.y) / u;
    const lines = linesOf(m, game);
    ctx.globalAlpha = Math.min(1, (m.until - m.age) / S.fadeSeconds);
    m.edge = null;
    const room = above(lines.length);
    if (x < x0 || x > x1 || y < room || y > low(x)) {
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const k = Math.min((x1 - x0) / 2 / Math.max(1, Math.abs(x - cx)), (y1 - y0) / 2 / Math.max(1, Math.abs(y - cy)));
      const ex = cx + (x - cx) * k;
      let ey = cy + (y - cy) * k;
      const news = game.hud?.newsReach ?? 0;
      if (news && Math.abs(ex - cam.w / u / 2) < S.newsWidth / 2) ey = Math.max(ey, news + S.badge * 1.4);
      m.edge = { x: ex * u, y: ey * u };
      drawBadge(ctx, ex, ey, m.kind, m.from, Math.atan2(y - cy, x - cx));
      // the words go toward the middle of the screen
      const side = ex > x1 - C.right ? -1 : ex < x0 + C.left ? 1 : 0;
      const top = side ? ey - ((lines.length - 1) * S.line) / 2 : ey > cy ? ey - S.badge * 2 - (lines.length - 1) * S.line : ey + S.badge * 2;
      lines.forEach((l, i) => words(ctx, ex + side * S.badge * 1.6, top + i * S.line, side, l));
      continue;
    }
    drawRings(ctx, x, y, m.age, ((S.ring.radius + m.size) * cam.zoom) / u, cam.ky, TEAM[m.from]);
    const left = 1 - Math.min(1, m.age / S.drop.seconds);
    const by = Math.max(room, m.size ? y - over(m.size, cam.zoom / u) : y) - S.badge * S.tip - left * left * S.drop.height;
    drawBadge(ctx, x, by, m.kind, m.from, Math.PI / 2);
    lines.forEach((l, i) => words(ctx, x, by - S.badge * 1.7 - (lines.length - 1 - i) * S.line, 0, l));
  }
  // while a signal waits for its spot, its badge hangs on the mouse
  if (mode.kind === 'signal') {
    ctx.globalAlpha = 1;
    const kind = mode.signal === 'auto' ? game.signalFor(...game.input.mouseWorld()) : mode.signal;
    drawBadge(ctx, game.input.mouseX / u + S.badge * 1.7, game.input.mouseY / u + S.badge * 1.7, kind, game.human);
  }
  ctx.restore();
}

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

/** The same signals on the minimap. `d` is how many of its pixels make one HUD pixel, `k` how many one world unit. */
export function drawSignalsOnMinimap(ctx: CanvasRenderingContext2D, d: number, k: number, marks: readonly SignalMark[]): void {
  const R = S.minimapRing;
  const r = S.minimap * d;
  const edge = r * 1.2;
  const keep = (v: number, max: number) => Math.max(edge, Math.min(max - edge, v * k));
  for (const m of marks) {
    const x = keep(m.x, ctx.canvas.width);
    const y = keep(m.y, ctx.canvas.height);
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
    // the other way round than on the board: here a full octagon is a bunker
    const badge = plate(x, y, r);
    ctx.lineJoin = 'miter';
    ctx.lineWidth = 2 * S.ringRim * r;
    ctx.stroke(badge);
    ctx.fillStyle = S.dark;
    ctx.fill(badge);
    drawSign(ctx, x, y, r, m.kind, S.pale);
  }
  ctx.globalAlpha = 1;
}
