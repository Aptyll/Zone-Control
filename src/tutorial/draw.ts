import type { Camera } from '../render/camera';
import { FEEDBACK } from '../render/feedback';
import type { Reach, Square } from '../render/reach';
import { uiScale } from '../settings/uiScale';
import { label, overBunker, pointer } from '../team/draw';
import type { Anchor } from './director';

/**
 * What a lesson points at on the board. The marks lie on the floor (render/reach.ts) and are drawn like everything the player
 * aims or places. Their names are on the same plates as the signals of a partner (team/draw.ts), which come later in the tutorial.
 */
const { lesson, pulse, danger } = FEEDBACK.reach;
const COLOR = { go: FEEDBACK.go, enemy: danger, danger };
const WHITE = '#eef2f6';
const LOOK = {
  /** The green square for a building breathes between these strengths, this many times a second. */
  square: { from: 1.3, to: 2.2, speed: 0.6 },
  /** An arrow under each name hops towards the spot: its half width and height, how far, and how often a second. In HUD pixels. */
  arrow: { half: 8, high: 9, gap: 4, hop: 5, speed: 1.2, outline: 1.5 },
  /** From the mark on the floor to the tip of the arrow. Over a bunker it starts above the health bar. */
  above: 8,
  /** A badge at the edge of the screen moves this far towards the spot and back. */
  sway: { by: 3, speed: 0.8 },
};

/** Screen margins kept clear of HUD panels (the card on top, the console below). */
export const SAFE = {
  left: 60,
  right: 60,
  get top() { return 172 * uiScale(); },
  get bottom() { return 250 * uiScale(); },
  /** A badge that points to something out of sight stays clear of the card with its tip, too, and of the clock and the signals, which stand on the minimap. */
  get pins() { return { top: 190 * uiScale(), bottom: 300 * uiScale() }; },
};

/** Circles on the floor around what a lesson is about, each with a fainter one that runs out from it. `time` is in seconds. */
export function circles(anchors: Anchor[], time: number): Reach[] {
  const k = (time / pulse.seconds) % 1;
  return anchors.flatMap((a): Reach[] => {
    if (a.kind !== 'point') return [];
    const spot = { x: a.x, y: a.y, color: COLOR[a.tone] };
    return [{ ...spot, look: { ...pulse, alpha: pulse.alpha * (1 - k) }, radius: a.r + k * pulse.grows }, { ...spot, look: lesson, radius: a.r }];
  });
}

/** Squares on the floor where a building goes. */
export function squares(anchors: Anchor[], time: number): Square[] {
  const { from, to, speed } = LOOK.square;
  const strength = from + (to - from) * (0.5 - 0.5 * Math.cos(time * speed * 2 * Math.PI));
  return anchors.flatMap((a) => (a.kind === 'zone' ? [{ x: a.x, y: a.y, half: a.half, color: FEEDBACK.go, strength }] : []));
}

/** The names of what a lesson is about, and where to look for it when it is out of sight. The context has to be upright, in window pixels. */
export function drawAnchors(ctx: CanvasRenderingContext2D, cam: Camera, anchors: Anchor[], time: number): void {
  const u = uiScale();
  ctx.save();
  ctx.scale(u, u);
  for (const a of anchors) {
    if (a.kind === 'hud') continue;
    const color = a.kind === 'zone' ? COLOR.go : COLOR[a.tone];
    const [x, y] = [cam.sx(a.x), cam.sy(a.y)];
    const [wide, high] = [1, cam.ky].map((k) => (a.kind === 'zone' ? a.half : a.r) * cam.zoom * k);
    if (x < SAFE.left - wide || x > cam.w - SAFE.right + wide || y < SAFE.top - high || y > cam.h - SAFE.bottom + high) {
      const at = edge(cam, x, y);
      const sway = LOOK.sway.by * Math.sin(time * LOOK.sway.speed * 2 * Math.PI);
      pointer(ctx, at.x / u + Math.cos(at.way) * sway, at.y / u + Math.sin(at.way) * sway, at.way, a.label, color);
      continue;
    }
    if (!a.label) continue;
    const { arrow, above } = LOOK;
    const bar = a.kind === 'point' && a.bunker ? overBunker(a.bunker, cam.zoom) : 0;
    const tip = y / u - Math.max(high / u + above, bar);
    const plate = tip - arrow.hop - arrow.high - arrow.gap;
    // behind the card nobody could read it, so there it stands below the mark
    if ((plate - 26) * u < SAFE.top || (a.kind === 'point' && a.below)) {
      label(ctx, x / u, (y + high) / u + 34, a.label, WHITE);
      continue;
    }
    label(ctx, x / u, plate, a.label, WHITE);
    drawArrow(ctx, x / u, tip - arrow.hop * Math.abs(Math.cos(time * arrow.speed * Math.PI)), color);
  }
  ctx.restore();
}

/** Points down at a spot. */
function drawArrow(ctx: CanvasRenderingContext2D, x: number, tip: number, color: string): void {
  const { half, high, outline } = LOOK.arrow;
  ctx.beginPath();
  ctx.moveTo(x - half, tip - high);
  ctx.lineTo(x + half, tip - high);
  ctx.lineTo(x, tip);
  ctx.closePath();
  ctx.lineJoin = 'miter';
  ctx.lineWidth = 2 * outline; // half of it goes under the arrow
  ctx.strokeStyle = 'rgba(3, 6, 10, 0.8)';
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
}

/** Where the way from the middle of what the panels leave free to a spot out of sight ends, and its direction. In window pixels. */
function edge(cam: Camera, x: number, y: number): { x: number; y: number; way: number } {
  const { top, bottom } = SAFE.pins;
  const [cx, cy] = [(SAFE.left + cam.w - SAFE.right) / 2, (top + cam.h - bottom) / 2];
  const [dx, dy] = [x - cx, y - cy];
  const k = Math.min(1, (cam.w - SAFE.left - SAFE.right) / 2 / Math.max(1, Math.abs(dx)), (cam.h - top - bottom) / 2 / Math.max(1, Math.abs(dy)));
  return { x: cx + dx * k, y: cy + dy * k, way: Math.atan2(dy, dx) };
}
