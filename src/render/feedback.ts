import type { Camera } from './camera';

/** Look of everything that answers the player: selection, orders and finished upgrades. Shared by both renderers. */
export const FEEDBACK = {
  /** Selection and friendly orders. */
  go: '#7dff9a',
  /** Orders to attack. They also have their own shape, so color is not the only sign. */
  attack: '#ff5a5a',
  /** Dark line around a mark, so it reads on any floor and over any team color. */
  outline: 'rgba(3, 6, 10, 0.6)',
  /** A new selection starts this much larger and settles within `popSeconds`. */
  pop: 0.55,
  popSeconds: 0.16,
  /** Gap between a figure or a wall and its selection mark, in world units. */
  unitGap: 0.3,
  buildingGap: 0.7,
  /** Share of a building's side that each corner mark covers. */
  corner: 0.24,
  marker: { seconds: 0.65, radius: 1.25, minPx: 13, linePx: 2.2 },
  upgrade: { seconds: 1.1, chevrons: 3, rise: 2.3, width: 3.4, minPx: 14, /** Upgrades can be bought many times a second; a bunker shows one at a time. */ everySeconds: 1.5 },
};

export type OrderKind = 'go' | 'attack';

export interface Marker { x: number; y: number; t: number; kind: OrderKind; /** Radius of what was clicked, or 0 for bare ground. */ size: number }
export interface Flourish { x: number; y: number; t: number; color: string }

/** Remembers when each thing was selected, so its mark can snap into place instead of just appearing. */
export class SelectionPop {
  private since = new Map<number, number>();

  /** Size of the mark on `id` right now, 1 once it has settled. Ask every frame for everything selected. */
  scale(id: number, time: number): number {
    let t = this.since.get(id);
    if (t === undefined) this.since.set(id, (t = time));
    const k = Math.min(1, Math.max(0, (time - t) / FEEDBACK.popSeconds));
    return 1 + FEEDBACK.pop * (1 - k) ** 3;
  }

  /** Forgets what is no longer selected. */
  keep(selected: ReadonlySet<number>): void {
    for (const id of this.since.keys()) if (!selected.has(id)) this.since.delete(id);
  }
}

/** Strokes the current path twice: a dark outline and then the line itself. */
function outlined(ctx: CanvasRenderingContext2D, color: string, width: number): void {
  ctx.strokeStyle = FEEDBACK.outline;
  ctx.lineWidth = width + 2;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

/** Corner marks around a square, as a path. `r` is half its side. */
export function traceCorners(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  const l = 2 * r * FEEDBACK.corner;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      ctx.moveTo(x + sx * (r - l), y + sy * r);
      ctx.lineTo(x + sx * r, y + sy * r);
      ctx.lineTo(x + sx * r, y + sy * (r - l));
    }
  }
}

export function strokeSelection(ctx: CanvasRenderingContext2D, width: number): void {
  outlined(ctx, FEEDBACK.go, width);
}

/**
 * Where an order landed. A move is a ring with four arrowheads closing in on the spot; an attack is a crosshair that
 * closes on the target.
 */
export function drawMarker(ctx: CanvasRenderingContext2D, cam: Camera, m: Marker): void {
  const M = FEEDBACK.marker;
  const k = m.t / M.seconds;
  const close = 1 - (1 - Math.min(1, k * 2.2)) ** 3; // arrives early, then holds
  const x = cam.sx(m.x);
  const y = cam.sy(m.y);
  const r = Math.max(M.minPx, Math.max(M.radius, m.size + FEEDBACK.unitGap) * cam.zoom);
  const out = r * (1.7 - 0.7 * close);
  ctx.save();
  ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (m.kind === 'attack') {
    for (let q = 0; q < 4; q++) {
      const a = (q * Math.PI) / 2;
      ctx.moveTo(x + Math.cos(a + 0.35) * out, y + Math.sin(a + 0.35) * out);
      ctx.arc(x, y, out, a + 0.35, a + Math.PI / 2 - 0.35);
      ctx.moveTo(x + Math.cos(a) * out * 1.25, y + Math.sin(a) * out * 1.25);
      ctx.lineTo(x + Math.cos(a) * out * 0.6, y + Math.sin(a) * out * 0.6);
    }
  } else {
    const ring = r * 0.42;
    ctx.moveTo(x + ring, y);
    ctx.arc(x, y, ring, 0, Math.PI * 2);
    const w = r * 0.3;
    for (let q = 0; q < 4; q++) {
      const a = (q * Math.PI) / 2;
      const c = Math.cos(a), s = Math.sin(a);
      ctx.moveTo(x + c * (out + w) - s * w, y + s * (out + w) + c * w);
      ctx.lineTo(x + c * out, y + s * out);
      ctx.lineTo(x + c * (out + w) + s * w, y + s * (out + w) - c * w);
    }
  }
  outlined(ctx, FEEDBACK[m.kind], M.linePx);
  ctx.restore();
}

/** Three arrowheads climbing off a building that was just improved. `yScale` undoes the board's tilt so they stand upright. */
export function drawFlourish(ctx: CanvasRenderingContext2D, cam: Camera, f: Flourish, yScale: number): void {
  const U = FEEDBACK.upgrade;
  const w = Math.max(U.minPx, U.width * cam.zoom);
  ctx.save();
  ctx.translate(cam.sx(f.x), cam.sy(f.y));
  ctx.scale(1, yScale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < U.chevrons; i++) {
    const k = (f.t / U.seconds) * 1.5 - i * 0.2;
    if (k <= 0 || k >= 1) continue;
    const y = (0.1 - (1 - (1 - k) ** 2) * U.rise) * w * 0.6;
    ctx.globalAlpha = Math.min(1, k * 6, (1 - k) * 3);
    ctx.beginPath();
    ctx.moveTo(-w / 2, y + w * 0.3);
    ctx.lineTo(0, y);
    ctx.lineTo(w / 2, y + w * 0.3);
    outlined(ctx, f.color, Math.max(2, w * 0.13));
  }
  ctx.restore();
}
