import type { Game } from '../game';
import { TEAM_HUD as TEAM, TEAM_INK } from '../render/palette';
import { closeIn } from '../render/shapes';
import { uiScale } from '../settings/uiScale';
import { STRUCT_STATS } from '../config';
import type { SignalKind } from '../sim/entities';
import { COMPUTER_WORDS, SIGNAL_AWAY, SIGNAL_WORDS, together, wayClear, type Block, type SignalMark } from './signals';

/**
 * Look of the signals. A badge is a small dark slab, lit from above like the console, with a line in the player's color around
 * it and a pale sign. A bunker's roof is the other way round, so nobody takes one for the other. It looks the same on the board,
 * the minimap and the buttons. Everything is in HUD pixels, so the interface size setting reaches it too, unless it says otherwise.
 */
export const SIGNAL_STYLE = {
  badge: 19, // half its width, with its line
  tip: 1.75, // from its middle to the tip that points at the spot, in half widths of its body
  tipSpread: 0.46, // half the angle that the tip takes of the badge
  away: { from: 1.24, to: 2.28, half: 0.42 }, // the arrow of a badge whose spot is out of sight, in half widths: how far from its middle, and how wide. It sits right on the badge, or it is a loose triangle, and it is longer than wide, or it says no direction
  body: { top: '#262d34', bottom: '#0e1216' },
  edge: 0.15, // the line in the player's color, in half widths
  rim: 1.5, // the dark line around that one
  /** Its tip stands this far above a building: from the roof to the top of the health bar in world units, and a gap. `bunker` is how far up a bunker's roof reaches, in half widths. */
  over: { bar: 0.78, gap: 6, bunker: 1.27 },
  pale: '#eef2f6',
  outline: 'rgba(3, 6, 10, 0.8)',
  text: 16,
  line: 19, // from one line of words to the next
  /** The words lie on a plate that grows out of the badge, so nothing on the battlefield runs into them. It is made like a tooltip (style.css): a black edge, a thin line of steel around it, and a soft shadow. */
  plate: {
    from: 1.4, end: 9, over: 3, low: 1, cut: 7, tuck: 10, top: '#22272c', bottom: '#16191d', light: 'rgba(255, 255, 255, 0.1)',
    edge: '#090b0d', edgeWidth: 1.5, steel: '#3b454e', steelWidth: 1, drop: { x: 9, y: 5, blur: 9, color: 'rgba(0, 0, 0, 0.6)' },
  },
  apart: 3, // half the room between two of them
  together: 2.4, // badges closer than this many half widths share one
  drop: { height: 30, seconds: 0.18 },
  fadeSeconds: 0.25, // half gone, a dark plate looks like dirt on the board
  /** Two rings run out from the spot, so the eye finds it. World units and seconds. */
  ring: { radius: 6, seconds: 0.9, count: 2 },
  /** A spot off the screen or behind the console gets its badge at the edge of what is left, this far from the sides and from the top. */
  clear: { sides: 40, top: 44 },
  newsWidth: 440, // the news in the middle at the top, at its widest
  clickReach: 32,
  minimap: { badge: 8, edge: 0.2, roof: 4 }, // `roof`: half the height of a building there
  minimapRing: { from: 26, to: 6, seconds: 0.7, count: 3, gap: 0.42 },
};
const S = SIGNAL_STYLE;

/** From the middle of a badge of this size to the end of its tip. The line around it runs out into a point, too. */
const reach = (size: number, edge: number): number => size * ((1 - edge) * S.tip + edge * Math.hypot(1, (S.tip - Math.cos(S.tipSpread)) / Math.sin(S.tipSpread)));
const REACH = reach(S.badge, S.edge);
/** From the middle of a badge at the edge to the end of its arrow. */
const AWAY = S.badge * (1 - S.edge) * S.away.to + S.rim;
/** What a badge needs above its tip, clear of the edge of the screen. */
const ABOVE = REACH + S.badge * 2;
/** How far a badge's tip stands above the middle of a building whose roof reaches `top` world units up the screen, at this many pixels per world unit. */
const over = (top: number, zoom: number): number => (top + S.over.bar) * zoom + S.over.gap;
/** The same for a bunker, in HUD pixels: whatever points at one from above starts here, so its health bar stays free. `half` is half its width, `zoom` in window pixels. */
export const overBunker = (half: number, zoom: number): number => over(half * S.over.bunker, zoom / uiScale());
/** The window pixels a signal takes above the middle of a bunker. */
export const signalHeight = (half: number, zoom: number): number => (overBunker(half, zoom) + ABOVE) * uiScale();

/**
 * Signs on a 24 x 24 grid, drawn as lines unless `solid`. Attack is a rifle like that of the player's own orders (ui/icons.ts), with a
 * longer barrel and fewer parts: here it is ten pixels high. Defend is the wall they hold a place with, but a castle's: with a helmet
 * behind it, it was a padlock at this size. Never the crosshair or a shield: those are the Snipers and the Brutes, on every tile and bunker.
 */
export const SIGNAL_ICONS: Record<SignalKind, { d: string; solid?: boolean }> = {
  look: { d: 'M12 4v9M12 19v.1' },
  attack: { d: 'M-0.5 16.9L4.1 13.3 3.7 12.7 10.2 7.6 11 8.6 20.1 1.5 21.9 3.8 12.8 10.9 13.5 11.8 12.7 12.4 17.1 16.2 13.9 18.7 9.6 14.8 6.9 16.9 4.3 23.1z', solid: true },
  defend: { d: 'M2 3.6H7V8.4H9.5V3.6H14.5V8.4H17V3.6H22V12.4H2zM2 13.9H11.25V20.4H2zM12.75 13.9H22V20.4H12.75z', solid: true },
  going: { d: 'M3.5 12h15M12.5 5.5L19 12l-6.5 6.5' },
  retreat: { d: 'M18.5 19v-6.5a5.5 5.5 0 0 0-11 0V18M3.5 14l4 4.5 4-4.5' },
};

const paths: Partial<Record<SignalKind, Path2D>> = {};

/** Draws `d` with its middle at x and y, turned so that what points down in it points this way. */
function turned(d: Path2D, x: number, y: number, way: number): Path2D {
  const placed = new Path2D();
  placed.addPath(d, new DOMMatrix().translate(x, y).rotate((way * 180) / Math.PI - 90));
  return placed;
}

/** The outline of a badge: a bunker roof. Above its spot or below it, it runs out into a `tip` that points there. */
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
  return turned(p, x, y, tip ?? Math.PI / 2);
}

/** The arrow beside a badge that waits at the edge of the screen. */
function arrow(x: number, y: number, r: number, way: number): Path2D {
  const { from, to, half } = S.away;
  const p = new Path2D();
  for (const [dx, dy] of [[half, from], [0, to], [-half, from]]) p.lineTo(dx * r, dy * r);
  p.closePath();
  return turned(p, x, y, way);
}

/** The sign of what is asked for, on a badge of this size. Somebody on their way goes where the badge points. */
function drawSign(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, kind: SignalKind, ink: string, way = 0): void {
  const { d, solid } = SIGNAL_ICONS[kind];
  const path = (paths[kind] ??= new Path2D(d));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(r / 16, r / 16);
  if (kind === 'going') ctx.rotate(way);
  ctx.translate(-12, -12);
  ctx.fillStyle = ctx.strokeStyle = ink;
  ctx.lineWidth = kind === 'look' ? 4.4 : 2.7;
  ctx.lineCap = ctx.lineJoin = 'round';
  if (solid) ctx.fill(path);
  else ctx.stroke(path);
  ctx.restore();
}

/**
 * A badge of this size, with its line in this `color`. `way` is the direction it points in, `px` one HUD pixel. When its spot is
 * `away`, it keeps its upright shape and an arrow beside it points there. With a tip in any direction it looked like a pebble.
 */
function drawBadge(ctx: CanvasRenderingContext2D, x: number, y: number, kind: SignalKind, color: string, { way, away = false, size = S.badge, edge = S.edge, px = 1 }: { way?: number; away?: boolean; size?: number; edge?: number; px?: number } = {}): void {
  const r = size * (1 - edge);
  const all = plate(x, y, r, away ? undefined : way);
  ctx.lineJoin = 'miter';
  for (const [line, paint] of [[size - r + S.rim * px, S.outline], [size - r, color]] as const) {
    ctx.lineWidth = 2 * line; // half of it goes under the body
    ctx.strokeStyle = paint;
    ctx.stroke(all);
  }
  if (away) {
    const there = arrow(x, y, r, way!);
    ctx.lineWidth = 2 * S.rim * px;
    ctx.strokeStyle = S.outline;
    ctx.stroke(there);
    ctx.fillStyle = color;
    ctx.fill(there);
  }
  const light = ctx.createLinearGradient(x, y - r, x, y + r);
  light.addColorStop(0, S.body.top);
  light.addColorStop(1, S.body.bottom);
  ctx.fillStyle = light;
  ctx.fill(all);
  drawSign(ctx, x, y, r, kind, S.pale, way);
}

type Words = Array<[text: string, color: string]>;

const FONT = `600 ${S.text}px Rajdhani, system-ui, sans-serif`;

/** How wide the longest of these lines is. */
function widest(ctx: CanvasRenderingContext2D, lines: Words[]): number {
  ctx.font = FONT;
  return Math.max(...lines.map((l) => ctx.measureText(l.map(([t]) => t).join('')).width));
}

/** One line of words, in HUD pixels. `side`: 1 starts at x, -1 ends there. */
function words(ctx: CanvasRenderingContext2D, x: number, y: number, side: 1 | -1, parts: Words): void {
  ctx.font = FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const widths = parts.map(([t]) => ctx.measureText(t).width);
  const all = widths.reduce((a, b) => a + b, 0);
  let at = x + ((side - 1) / 2) * all;
  parts.forEach(([text, color], i) => {
    ctx.fillStyle = color;
    ctx.fillText(text, at, y + S.plate.low);
    at += widths[i];
  });
}

/** A plate for words: from x to `end`, around y. All its corners are cut, those at x by `tuck`: more, where they have to stay behind a badge. `glow` is a color on its face. */
function drawPlate(ctx: CanvasRenderingContext2D, x: number, end: number, y: number, tall: number, tuck: number = S.plate.cut, glow = ''): void {
  const { cut, light, edge, edgeWidth, steel, steelWidth, drop } = S.plate;
  const way = Math.sign(end - x);
  const [top, bottom] = [y - tall / 2, y + tall / 2];
  const [near, far] = [x + way * tuck, end - way * cut];
  const upper = new Path2D();
  for (const [px, py] of [[x, top + tuck], [near, top], [far, top], [end, top + cut]]) upper.lineTo(px, py);
  const body = new Path2D(upper);
  for (const [px, py] of [[end, bottom - cut], [far, bottom], [near, bottom], [x, bottom - tuck]]) body.lineTo(px, py);
  body.closePath();
  ctx.save();
  ctx.lineJoin = 'miter';
  const k = ctx.getTransform().a; // a shadow is measured in the canvas' own pixels
  [ctx.shadowColor, ctx.shadowBlur, ctx.shadowOffsetX, ctx.shadowOffsetY] = [drop.color, drop.blur * k, drop.x * k, drop.y * k];
  ctx.fillStyle = edge;
  ctx.fill(body);
  ctx.shadowColor = 'transparent';
  for (const [line, color] of [[edgeWidth + steelWidth, steel], [edgeWidth, edge]] as const) {
    ctx.lineWidth = 2 * line; // half of it goes under the body
    ctx.strokeStyle = color;
    ctx.stroke(body);
  }
  const face = ctx.createLinearGradient(0, top, 0, bottom);
  face.addColorStop(0, S.plate.top);
  face.addColorStop(1, S.plate.bottom);
  for (const fill of [face, glow]) {
    if (!fill) continue;
    ctx.fillStyle = fill;
    ctx.fill(body);
  }
  ctx.clip(body);
  ctx.strokeStyle = light;
  ctx.lineWidth = 2;
  ctx.stroke(upper);
  ctx.restore();
}

/** Words on a plate of their own, centered above this place. It can be lit in a color. */
export function label(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, color: string, glow = ''): void {
  const line: Words = [[text, color]];
  const half = widest(ctx, [line]) / 2 + S.plate.end;
  const tall = S.line + 2 * S.plate.over;
  drawPlate(ctx, x - half, x + half, y - tall / 2, tall, S.plate.cut, glow);
  words(ctx, x - half + S.plate.end, y - tall / 2, 1, line);
}

/** A badge that points to something out of sight, in the direction `tip`, with its name beside it. In HUD pixels, like a label. */
export function pointer(ctx: CanvasRenderingContext2D, x: number, y: number, tip: number, name: string | undefined, color: string): void {
  const side = Math.cos(tip) > 0 ? -1 : 1;
  const from = x + side * S.badge * S.plate.from;
  const line: Words = [[name ?? '', S.pale]];
  if (name) drawPlate(ctx, x, from + side * (widest(ctx, [line]) + S.plate.end), y, S.line + 2 * S.plate.over, S.plate.tuck);
  drawBadge(ctx, x, y, 'look', color, { way: tip, away: true });
  if (name) words(ctx, from, y, side, line);
}

/** What stands on a badge: who asks for what at this place, and the answers. `marks` has the newest one last. */
function linesOf(marks: readonly SignalMark[], game: Game): Words[] {
  const named = (p: number): [string, string] => [p === game.human ? 'You' : game.playerName(p), TEAM_INK[p]];
  const kinds = [...new Set(marks.map((m) => m.kind))];
  const asked = (m: SignalMark, from: number[]): Words => {
    const away = m.edge && SIGNAL_AWAY[m.kind];
    if (!away) return [[(game.world.players[m.from].isAI && COMPUTER_WORDS[m.kind]) || SIGNAL_WORDS[m.kind], S.pale]];
    if (!m.on) return [[`${away[1]} there`, S.pale]];
    const what = STRUCT_STATS[m.on.type].name.toLowerCase();
    if (from.length === 1 && from[0] === m.on.owner) return [[`${away[0]} my ${what}`, S.pale]];
    if (m.on.owner === game.human) return [[`${away[0]} your ${what}`, S.pale]];
    return [[`${away[0]} `, S.pale], [game.playerName(m.on.owner), TEAM_INK[m.on.owner]], [`'s ${what}`, S.pale]];
  };
  const lines: Words[] = kinds.map((kind) => {
    const same = marks.filter((m) => m.kind === kind);
    const from = [...new Set(same.map((m) => m.from))].sort((a, b) => Number(b === game.human) - Number(a === game.human));
    const what = asked(same.at(-1)!, from);
    if (kinds.length === 1 && from.length === 1 && from[0] === game.human) return what; // nobody else said anything
    const who = from.flatMap((p, i): Words => (i ? [[' and ', S.pale], named(p)] : [named(p)]));
    who[who.length - 1][0] += ': ';
    return [...who, ...what];
  });
  const answers = new Map(marks.filter((m) => m.reply).map((m) => [m.reply!.from, m.reply!.text]));
  for (const [from, text] of answers) {
    const [name, color] = named(from);
    lines.push([[`${name}: `, color], [text, S.pale]]);
  }
  return lines;
}

/** Where the badge of a signal stands, which way its tip points, and on which side of it its words begin. They make way for others up the screen or down. */
interface Spot { mark: SignalMark; x: number; y: number; tip: number; side: 1 | -1; up: boolean }

/** What the HUD says at the upper edge of the screen, so no pin may stand there: the news, and words without a plate. */
function saidAbove(game: Game, u: number): Block[] {
  const { hud, cam } = game;
  if (!hud) return [];
  const middle = cam.w / u / 2;
  const news = { left: middle - S.newsWidth / 2, right: middle + S.newsWidth / 2, top: 0, bottom: hud.newsReach + S.apart };
  const bare = hud.words.map((b) => ({ left: b.left / u - S.apart, right: b.right / u + S.apart, top: b.top / u, bottom: b.bottom / u + S.apart }));
  return hud.newsReach ? [news, ...bare] : bare;
}

/** How far down the battlefield is in plain sight, for something as wide as a badge at this x: to the lower edge of the screen, or to the part of the console that stands there. */
function sightAt(game: Game, u: number): (x: number) => number {
  const aside = S.badge + S.apart;
  const parts = (game.hud?.consoles ?? []).map((b) => ({ from: b.left / u - aside, to: b.right / u + aside, top: b.top / u }));
  return (x) => Math.min(game.cam.h / u, ...parts.filter((b) => x > b.from && x < b.to).map((b) => b.top)) - S.apart;
}

/**
 * Signals on the battlefield: a badge over the spot, with its meaning in words beside it. While the spot is out of sight, the badge
 * waits at the edge of the screen and points there. The context has to be upright, in CSS pixels.
 */
export function drawSignals(ctx: CanvasRenderingContext2D, game: Game): void {
  const { mode } = game.input;
  const marks = game.signals.list;
  if ((!marks.length && mode.kind !== 'signal') || game.hud?.end.isOpen) return;
  const cam = game.cam;
  const u = uiScale();
  const { sides: x0, top: y0 } = S.clear;
  const x1 = cam.w / u - x0;
  const y1 = cam.h / u - AWAY;
  const sight = sightAt(game, u);
  const above = saidAbove(game, u);
  ctx.save();
  ctx.scale(u, u);
  const spots = marks.map((mark): Spot => {
    const m = mark;
    const x = cam.sx(m.x) / u;
    const y = cam.sy(m.y) / u;
    m.edge = null;
    if (x >= x0 && x <= x1 && y >= ABOVE && y <= sight(x)) {
      ctx.globalAlpha = alphaOf(m);
      drawRings(ctx, x, y, m.age, ((S.ring.radius + (m.on?.half ?? 0)) * cam.zoom) / u, cam.ky, TEAM[m.from]);
      const left = 1 - Math.min(1, m.age / S.drop.seconds);
      const lift = REACH + left * left * S.drop.height;
      const by = Math.max(ABOVE, m.on ? y - over(m.on.top, cam.zoom / u) : y) - lift;
      // where the news or other words are, it hangs below its spot instead, as on the minimap
      const covers = wayClear({ left: x - S.badge, right: x + S.badge, top: by - S.badge, bottom: by + S.badge }, above, 1);
      if (covers) return { mark, x, y: Math.max(by - S.badge + covers, y + ((m.on?.half ?? 0) * cam.zoom * cam.ky) / u) + lift, tip: -Math.PI / 2, side: 1, up: false };
      return { mark, x, y: by, tip: Math.PI / 2, side: 1, up: true };
    }
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const k = Math.min(1, (x1 - x0) / 2 / Math.max(1, Math.abs(x - cx)), (y1 - y0) / 2 / Math.max(1, Math.abs(y - cy)));
    const ex = cx + (x - cx) * k;
    const ey = Math.min(cy + (y - cy) * k, sight(ex) - AWAY);
    m.edge = { x: ex * u, y: ey * u };
    return { mark, x: ex, y: ey, tip: Math.atan2(y - ey, x - ex), side: ex > cx ? -1 : 1, up: ey > cy };
  });
  // one place has one badge, whoever asked for what there, and no words lie on others
  const pins = together(spots, S.badge * S.together).map((place) => {
    const spot = place.at(-1)!;
    const lines = linesOf(place.map((p) => p.mark), game);
    // once they were read the words go, so they do not cover the battlefield for longer than that. Their room stays theirs, or others would move
    const told = Math.min(1, Math.max(0, ...place.map(({ mark: m }) => (m.words - m.age) / S.fadeSeconds)));
    return { ...spot, lines, told, wide: widest(ctx, lines), tall: lines.length * S.line + 2 * S.plate.over };
  });
  // at the edge a pin goes below what is written there, badge and words together
  for (const p of pins) {
    if (!p.mark.edge) continue;
    const end = p.x + p.side * (S.badge * S.plate.from + p.wide + S.plate.end);
    p.y += wayClear({ left: Math.min(p.x - S.badge, end), right: Math.max(p.x + S.badge, end), top: p.y - REACH - S.rim, bottom: p.y + S.badge }, above, 1);
    p.mark.edge.y = p.y * u;
  }
  const taken: Block[] = [...above, ...pins.map(({ x, y }) => ({ left: x - S.badge, right: x + S.badge, top: y - S.badge, bottom: y + S.badge }))];
  for (const { mark, x, y, tip, side, up, lines, told, wide, tall } of pins) {
    const at = (way: 1 | -1) => {
      const from = x + way * S.badge * S.plate.from;
      const end = from + way * (wide + S.plate.end);
      const [near, far] = [x + way * (S.badge + S.apart), end + way * S.apart];
      return { from, end, way, left: Math.min(near, far), right: Math.max(near, far), top: y - tall / 2 - S.apart, bottom: y + tall / 2 + S.apart };
    };
    // where something stands beside it, they go to the other side, or else up or down
    const block = [at(side), at(side === 1 ? -1 : 1)].find((b) => b.left >= 0 && b.right <= x1 + S.badge && !wayClear(b, taken, -1)) ?? at(side);
    const rise = up ? wayClear(block, taken, -1) : 0;
    const by = up && block.top + rise >= 0 ? rise : wayClear(block, taken, 1);
    taken.push({ ...block, top: block.top + by, bottom: block.bottom + by });
    const seen = alphaOf(mark);
    ctx.globalAlpha = seen * told;
    if (told) drawPlate(ctx, x, block.end, y + by, tall, S.plate.tuck);
    ctx.globalAlpha = seen;
    drawBadge(ctx, x, y, mark.kind, TEAM[mark.from], { way: tip, away: !!mark.edge });
    ctx.globalAlpha = seen * told;
    if (told) lines.forEach((l, i) => words(ctx, block.from, y + by + (i - (lines.length - 1) / 2) * S.line, block.way, l));
  }
  // while a signal waits for its spot, its badge hangs on the mouse
  if (mode.kind === 'signal') {
    ctx.globalAlpha = 1;
    const kind = mode.signal === 'auto' ? game.signalFor(...game.input.mouseWorld()) : mode.signal;
    drawBadge(ctx, game.input.mouseX / u + S.badge * 1.7, game.input.mouseY / u + S.badge * 1.7, kind, TEAM[game.human]);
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
  const { badge, edge, roof } = S.minimap;
  const half = (badge + S.rim) * d;
  for (const m of marks) {
    const x = m.x * k;
    const y = m.y * k;
    ctx.lineWidth = 1.6 * d;
    ctx.strokeStyle = TEAM[m.from];
    closeIn(ctx, x, y, m.age, S.minimapRing, d);
    ctx.globalAlpha = Math.min(1, (m.until - m.age) / S.fadeSeconds);
    const far = (reach(badge, edge) + (m.on ? roof : 0)) * d;
    const by = y - far < half ? y + far : y - far;
    const bx = Math.max(half, Math.min(ctx.canvas.width - half, x));
    drawBadge(ctx, bx, by, m.kind, TEAM[m.from], { way: Math.atan2(y - by, x - bx), size: badge * d, edge, px: d });
  }
  ctx.globalAlpha = 1;
}
