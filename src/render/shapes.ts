import { UT, type UnitType } from '../config';

/**
 * Adds the outline of a unit type's shape as a subpath (no beginPath / fill),
 * so many units can be batched into a single fill call.
 * size is the shape's radius in pixels, facing in radians.
 */
export function traceUnitShape(
  ctx: CanvasRenderingContext2D | Path2D,
  type: UnitType,
  x: number,
  y: number,
  size: number,
  facing: number,
): void {
  switch (type) {
    case UT.Trooper:
      ctx.moveTo(x + size, y);
      ctx.arc(x, y, size, 0, Math.PI * 2);
      break;
    case UT.Raider: {
      // forward-pointing chevron
      const c = Math.cos(facing);
      const s = Math.sin(facing);
      const p = (fx: number, fy: number): [number, number] => [x + fx * c - fy * s, y + fx * s + fy * c];
      const pts = [p(size * 1.25, 0), p(-size * 0.85, size * 0.95), p(-size * 0.4, 0), p(-size * 0.85, -size * 0.95)];
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      break;
    }
    case UT.Brute: {
      const c = Math.cos(facing);
      const s = Math.sin(facing);
      const k = size * 0.92;
      const p = (fx: number, fy: number): [number, number] => [x + fx * c - fy * s, y + fx * s + fy * c];
      const pts = [p(k, k), p(-k, k), p(-k, -k), p(k, -k)];
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      break;
    }
    case UT.Sniper: {
      const c = Math.cos(facing);
      const s = Math.sin(facing);
      const p = (fx: number, fy: number): [number, number] => [x + fx * c - fy * s, y + fx * s + fy * c];
      const pts = [p(size * 1.45, 0), p(0, size * 0.8), p(-size * 1.0, 0), p(0, -size * 0.8)];
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      break;
    }
    case UT.Howitzer: {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + facing + Math.PI / 6;
        const px = x + Math.cos(a) * size;
        const py = y + Math.sin(a) * size;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
      break;
    }
    case UT.Builder: {
      // plus shaped engineer
      const a = size * 0.38;
      const b = size;
      ctx.moveTo(x - a, y - b);
      ctx.lineTo(x + a, y - b);
      ctx.lineTo(x + a, y - a);
      ctx.lineTo(x + b, y - a);
      ctx.lineTo(x + b, y + a);
      ctx.lineTo(x + a, y + a);
      ctx.lineTo(x + a, y + b);
      ctx.lineTo(x - a, y + b);
      ctx.lineTo(x - a, y + a);
      ctx.lineTo(x - b, y + a);
      ctx.lineTo(x - b, y - a);
      ctx.lineTo(x - a, y - a);
      ctx.closePath();
      break;
    }
  }
}

/** Rings that close in on a spot: how wide they begin and end, in HUD pixels, how long each takes and how many seconds after the last one it comes. */
export interface Rings { from: number; to: number; seconds: number; count: number; gap: number }

/**
 * Rings that close in on a spot of the minimap, like StarCraft II's pings, `d` canvas pixels to one of the HUD. They begin
 * no wider than there is room up to the edge of the map: a ring that is cut there looks like a mistake.
 */
export function closeIn(g: CanvasRenderingContext2D, x: number, y: number, age: number, look: Rings, d: number): void {
  const { width: w, height: h } = g.canvas;
  const to = look.to * d;
  const from = Math.max(to * 1.6, Math.min(look.from * d, x - g.lineWidth, y - g.lineWidth, w - x - g.lineWidth, h - y - g.lineWidth));
  for (let i = 0; i < look.count; i++) {
    const t = (age - i * look.gap) / look.seconds;
    if (t <= 0 || t >= 1) continue;
    g.globalAlpha = Math.min(1, t * 3);
    g.beginPath();
    g.arc(x, y, from + (to - from) * t, 0, Math.PI * 2);
    g.stroke();
  }
  g.globalAlpha = 1;
}
