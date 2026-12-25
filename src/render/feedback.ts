import type { Camera } from './camera';

/** Look of everything that answers the player: selection, orders and finished upgrades. Shared by both renderers. */
export const FEEDBACK = {
  /** Selection and friendly orders. A calm green, away from every player color of both sets: a brighter one looked like Jade's. */
  go: '#8ccf9c',
  /** Orders to attack. They also have their own shape, so color is not the only sign. */
  attack: '#ff5a5a',
  /** Dark line around a mark, so it reads on any floor and over any team color. */
  outline: 'rgba(3, 6, 10, 0.6)',
  /** A new selection starts this much larger and settles within `popSeconds`. */
  pop: 0.55,
  popSeconds: 0.16,
  /** The ring under a selected unit: small and thin, so that a selected army is an army and not chain mail. `size` next to the unit's own circle, `line` in world units but never under `minPx`. */
  unit: { size: 0.86, line: 0.07, minPx: 1.3, alpha: 0.8 },
  /** Gap between a unit and the mark of an order given on it, and between a wall and its selection mark, in world units. */
  unitGap: 0.3,
  buildingGap: 0.7,
  /** Share of a building's side that each corner mark covers. */
  corner: 0.24,
  /** The mark on what the mouse points at, next to that of something selected. */
  pointed: { alpha: 0.75, line: 0.75 },
  /** The mouse while an order waits for its target, in CSS pixels. Browsers refuse more than 32. */
  cursor: { size: 32, radius: 10.5, linePx: 2 },
  marker: { seconds: 0.65, radius: 1.25, minPx: 13, linePx: 2.2, /** Its size on the minimap. */ mapPx: 8 },
  /**
   * Numbers that rise where minerals were earned: `soldier` for each kill of the player's, `nuke` for all soldiers one
   * nuke killed, and `team` for what the whole team sees, in the color of who earned it. A number starts `lift` world units
   * above the spot, so it never covers the fall it is about, and floats up by `rise`. It grows in for `pop` seconds.
   */
  reward: { color: '#6fd3ff', soldier: { size: 0.8, seconds: 1.1, lift: 1.9 }, nuke: { size: 2, seconds: 1.8, lift: 3 }, team: { size: 1.6, seconds: 2.4, lift: 3 }, rise: 1.7, pop: 0.09 },
  /**
   * The way of orders that wait their turn, in world units. Dashes run along it at `speed`. `dot` marks a stop, or where
   * they fight their way to it a cross that is `cross` times as wide, with a ring `stays` times as wide where somebody
   * stays. Soldiers within `together` share one line, stops within `same` one dot.
   */
  plan: { alpha: 0.75, line: 0.13, minPx: 1.3, dash: [0.7, 0.5], speed: 1.6, dot: 0.32, minDot: 3, cross: 1.8, stays: 3, together: 12, same: 2 },
  /** What stands over a building that is being placed: the colors of the words, and their distance to the roof in HUD pixels. */
  placing: { text: '#ffffff', no: '#ff9c9c', gap: 8 },
  upgrade: { seconds: 1.1, chevrons: 3, rise: 2.3, width: 3.4, minPx: 14, /** Upgrades can be bought many times a second; a bunker shows one at a time. */ everySeconds: 1.5 },
};

export type OrderKind = 'go' | 'attack';

/** The mark around something on the board. The soft one is on what the next click would hit. */
export interface Mark { kind: OrderKind; soft: boolean }
export const MARKS: Record<'firm' | 'soft', Record<OrderKind, Mark>> = {
  firm: { go: { kind: 'go', soft: false }, attack: { kind: 'attack', soft: false } },
  soft: { go: { kind: 'go', soft: true }, attack: { kind: 'attack', soft: true } },
};
export interface Spot { x: number; y: number }
export interface Marker { /** A place, or a unit that the mark follows. */ at: Readonly<Spot>; t: number; kind: OrderKind; /** Radius of what was clicked, or 0 for bare ground. */ size: number; /** The order was given on the minimap, so its mark shows there too. */ onMap?: boolean }
export interface Flourish { x: number; y: number; t: number; color: string }

/** Remembers when each thing got its mark, so that can snap into place instead of just appearing. */
export class SelectionPop {
  private since = new Map<number, number>();

  /** Size of the mark on `id` right now, 1 once it has settled. Ask every frame for everything with a firm mark. */
  scale(id: number, time: number): number {
    let t = this.since.get(id);
    if (t === undefined) this.since.set(id, (t = time));
    const k = Math.min(1, Math.max(0, (time - t) / FEEDBACK.popSeconds));
    return 1 + FEEDBACK.pop * (1 - k) ** 3;
  }

  /** Forgets what is no longer marked. */
  keep(marked: (id: number) => boolean): void {
    for (const id of this.since.keys()) if (!marked(id)) this.since.delete(id);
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

/** Strokes the current path as a mark around something. */
export function strokeMark(ctx: CanvasRenderingContext2D, width: number, { kind, soft }: Mark): void {
  if (!soft) return outlined(ctx, FEEDBACK[kind], width);
  const before = ctx.globalAlpha;
  ctx.globalAlpha = before * FEEDBACK.pointed.alpha;
  outlined(ctx, FEEDBACK[kind], width * FEEDBACK.pointed.line);
  ctx.globalAlpha = before;
}

/** A move is a ring with four arrowheads around the spot; an attack is a crosshair. `out` is how far the outer parts stand off. */
function traceOrder(ctx: CanvasRenderingContext2D, kind: OrderKind, x: number, y: number, r: number, out: number): void {
  if (kind === 'attack') {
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
}

/** Where an order landed: its mark closes in on the spot. */
export function drawMarker(ctx: CanvasRenderingContext2D, cam: Pick<Camera, 'sx' | 'sy' | 'zoom'>, m: Marker, minPx: number = FEEDBACK.marker.minPx): void {
  const M = FEEDBACK.marker;
  const k = m.t / M.seconds;
  const close = 1 - (1 - Math.min(1, k * 2.2)) ** 3; // arrives early, then holds
  const r = Math.max(minPx, Math.max(M.radius, m.size + FEEDBACK.unitGap) * cam.zoom);
  ctx.save();
  ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  traceOrder(ctx, m.kind, cam.sx(m.at.x), cam.sy(m.at.y), r, r * (1.7 - 0.7 * close));
  outlined(ctx, FEEDBACK[m.kind], M.linePx);
  ctx.restore();
}

const cursors = new Map<OrderKind, [plain: string, sharp: string]>();

/** The same mark as a mouse pointer, as values for CSS: one every browser knows, then one that is sharp on dense screens. */
export function orderCursor(kind: OrderKind): readonly string[] {
  let css = cursors.get(kind);
  if (!css) {
    const { size, radius, linePx } = FEEDBACK.cursor;
    const image = (scale: number): string => {
      const c = document.createElement('canvas');
      c.width = c.height = size * scale;
      const ctx = c.getContext('2d')!;
      ctx.scale(scale, scale);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      traceOrder(ctx, kind, size / 2, size / 2, radius, radius);
      outlined(ctx, FEEDBACK[kind], linePx);
      return `url(${c.toDataURL()})`;
    };
    const spot = `${size / 2} ${size / 2}, crosshair`;
    css = [`${image(1)} ${spot}`, `image-set(${image(1)} 1x, ${image(2)} 2x) ${spot}`];
    cursors.set(kind, css);
  }
  return css;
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
