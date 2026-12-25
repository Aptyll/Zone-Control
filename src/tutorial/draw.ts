import { uiScale } from '../settings/uiScale';
import type { Camera } from '../render/camera';
import type { Anchor } from './director';

/** Canvas colors for tutorial markers. Read from the CSS variables in tutorial.css so styling lives in one file. */
export interface TutorialTheme {
  go: string;
  enemy: string;
  danger: string;
  text: string;
  labelBg: string;
  font: string;
}

const FALLBACK: TutorialTheme = {
  go: '#7dffb0', enemy: '#ff6b6b', danger: '#ff3b3b', text: '#ffffff', labelBg: 'rgba(6, 12, 22, 0.85)',
  font: '700 14px Rajdhani, system-ui, sans-serif',
};

export function readTheme(): TutorialTheme {
  try {
    const cs = getComputedStyle(document.documentElement);
    const v = (name: string, fb: string) => cs.getPropertyValue(name).trim() || fb;
    return {
      go: v('--tut-go', FALLBACK.go),
      enemy: v('--tut-enemy', FALLBACK.enemy),
      danger: v('--tut-danger', FALLBACK.danger),
      text: v('--tut-text', FALLBACK.text),
      labelBg: v('--tut-label-bg', FALLBACK.labelBg),
      font: v('--tut-canvas-font', FALLBACK.font),
    };
  } catch {
    return FALLBACK;
  }
}

/** Screen margins kept clear of HUD panels (prompt card on top, selection and command panels below). */
export const SAFE = {
  left: 60,
  right: 60,
  get top() { return 185 * uiScale(); },
  get bottom() { return 250 * uiScale(); },
  /** An arrow to something out of sight stays above the clock and the signals too, which stand on the minimap. */
  get arrows() { return 300 * uiScale(); },
};

/** Draws world markers for the current step. `time` is seconds, used only for animation. */
export function drawAnchors(ctx: CanvasRenderingContext2D, cam: Camera, anchors: Anchor[], theme: TutorialTheme, time: number): void {
  ctx.save();
  for (const a of anchors) {
    if (a.kind === 'hud') continue;
    const col = a.kind === 'zone' ? theme.go : theme[a.tone];
    const sx = cam.sx(a.x);
    const sy = cam.sy(a.y);
    const reach = (a.kind === 'zone' ? a.half : a.r) * cam.zoom;
    const onScreen = sx > SAFE.left - reach && sx < cam.w - SAFE.right + reach && sy > SAFE.top - reach && sy < cam.h - SAFE.bottom + reach;
    if (!onScreen) {
      drawEdgeArrow(ctx, cam, sx, sy, col, a.label, theme, time);
      continue;
    }
    if (a.kind === 'zone') drawZone(ctx, sx, sy, reach, col, time);
    else drawRing(ctx, sx, sy, reach, col, time, a.tone === 'danger');
    const top = sy - reach - 10;
    if (top - 46 > SAFE.top && !(a.kind === 'point' && a.below)) {
      drawChevron(ctx, sx, top - 6 - Math.abs(Math.sin(time * 4)) * 8, col);
      if (a.label) drawLabel(ctx, sx, top - 34, a.label, col, theme);
    } else if (a.label) {
      // the prompt card would cover a label above the marker, so put it underneath
      drawLabel(ctx, sx, sy + reach + 22, a.label, col, theme);
    }
  }
  ctx.restore();
}

function drawRing(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, col: string, time: number, danger: boolean): void {
  const pulse = (time * 0.9) % 1;
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = col;
  ctx.globalAlpha = 0.9;
  ctx.setLineDash(danger ? [10, 8] : []);
  ctx.lineDashOffset = -time * 30;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(8, r), 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  if (!danger) {
    // a soft ring expanding outward draws the eye
    ctx.globalAlpha = 0.6 * (1 - pulse);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(8, r) + pulse * 26, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawZone(ctx: CanvasRenderingContext2D, x: number, y: number, half: number, col: string, time: number): void {
  const a = 0.12 + 0.08 * Math.sin(time * 3);
  ctx.fillStyle = col;
  ctx.globalAlpha = a;
  ctx.fillRect(x - half, y - half, half * 2, half * 2);
  ctx.globalAlpha = 0.95;
  ctx.strokeStyle = col;
  ctx.lineWidth = 2.5;
  // corner brackets read as "place here" better than a full box
  const k = Math.min(half * 0.45, 18);
  ctx.beginPath();
  for (const [cx, cy, dx, dy] of [[-1, -1, 1, 1], [1, -1, -1, 1], [1, 1, -1, -1], [-1, 1, 1, -1]]) {
    const px = x + cx * half;
    const py = y + cy * half;
    ctx.moveTo(px + dx * k, py);
    ctx.lineTo(px, py);
    ctx.lineTo(px, py + dy * k);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawChevron(ctx: CanvasRenderingContext2D, x: number, y: number, col: string): void {
  ctx.fillStyle = col;
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - 11, y - 12);
  ctx.lineTo(x + 11, y - 12);
  ctx.lineTo(x, y);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
}

function drawLabel(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, col: string, theme: TutorialTheme): void {
  ctx.font = theme.font;
  const w = ctx.measureText(text).width + 18;
  const h = 24;
  ctx.fillStyle = theme.labelBg;
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.5;
  roundRect(ctx, x - w / 2, y - h / 2, w, h, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = theme.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 1);
}

function drawEdgeArrow(ctx: CanvasRenderingContext2D, cam: Camera, tx: number, ty: number, col: string, label: string | undefined, theme: TutorialTheme, time: number): void {
  // aim from the middle of the HUD-free area and stop at its edge
  const cx = (SAFE.left + cam.w - SAFE.right) / 2;
  const cy = (SAFE.top + cam.h - SAFE.arrows) / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  const sx = ((cam.w - SAFE.left - SAFE.right) / 2) / Math.max(1e-6, Math.abs(dx));
  const sy = ((cam.h - SAFE.top - SAFE.arrows) / 2) / Math.max(1e-6, Math.abs(dy));
  const s = Math.min(sx, sy, 1);
  const bob = Math.sin(time * 5) * 4;
  const ang = Math.atan2(dy, dx);
  const x = cx + dx * s - Math.cos(ang) * bob;
  const y = cy + dy * s - Math.sin(ang) * bob;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = col;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(18, 0);
  ctx.lineTo(-10, -14);
  ctx.lineTo(-4, 0);
  ctx.lineTo(-10, 14);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
  ctx.restore();
  if (label) drawLabel(ctx, x - Math.cos(ang) * 56, y - Math.sin(ang) * 34, label, col, theme);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
