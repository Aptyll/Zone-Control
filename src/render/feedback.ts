import type { Camera } from './camera';

/** How a circle looks that shows a reach: a `line`, never thinner than `minPx`, and inside it a `band` that is `shade` strong at the line and fades toward the middle. `ticks` is how long four marks are that point inward. All in world units. */
export interface ReachLook { line: number; minPx: number; alpha: number; band?: number; shade?: number; dashed?: boolean; ticks?: number }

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
  marker: { seconds: 0.65, radius: 1.25, minPx: 13, linePx: 2.2, /** Its size on the minimap. */ mapPx: 8 },
  /**
   * Numbers that rise where minerals were earned: `soldier` for each kill of the player's, `nuke` for all soldiers one
   * nuke killed, and `team` for what the whole team sees, in the color of who earned it. The partner's is `partner` times
   * as large and has their name in front, `name` times as large as the number. A number starts `lift` world units above the
   * spot, so it never covers the fall it is about, and floats up by `rise`. It grows in for `pop` seconds.
   */
  reward: { color: '#6fd3ff', soldier: { size: 0.8, seconds: 1.1, lift: 1.9 }, nuke: { size: 2, seconds: 1.8, lift: 3 }, team: { size: 1.6, seconds: 2.4, lift: 3 }, partner: 0.7, name: 0.78, rise: 1.7, pop: 0.09 },
  /**
   * The way of orders that wait their turn, in world units. Dashes run along it at `speed`. `dot` marks a stop, or where
   * they fight their way to it a cross that is `cross` times as wide, with a ring `stays` times as wide where somebody
   * stays. Soldiers within `together` share one line, stops within `same` one dot.
   */
  plan: { alpha: 0.75, line: 0.13, minPx: 1.3, dash: [0.7, 0.5], speed: 1.6, dot: 0.32, minDot: 3, cross: 1.8, stays: 3, together: 12, same: 2 },
  /**
   * Circles on the floor. `own`: how far a building or a Howitzer reaches. `cast`: from how far away the Builder can do it.
   * `blast`: what a nuke hits, and `called` the same once it was ordered, while the Builder walks there. `close`: too close for a deployed Howitzer. `dome`: a shield that stands. `tower`: who is in
   * here holds the watchtower. More than `guns` Howitzers show none, that would be noise. `cross` marks the spot of a nuke
   * over everything else: where its four lines begin and end, and how far below it a warning stands. `lesson`: what the tutorial points at. Every `seconds` a fainter
   * one, `pulse`, runs out from there, `grows` world units far.
   */
  reach: {
    own: { line: 0.09, minPx: 1.6, alpha: 0.75, band: 5, shade: 0.1 },
    cast: { line: 0.08, minPx: 1.4, alpha: 0.55, dashed: true },
    blast: { line: 0.11, minPx: 2.2, alpha: 0.9, band: 8, shade: 0.2, ticks: 1.7 },
    called: { line: 0.09, minPx: 1.8, alpha: 0.7, band: 8, shade: 0.12, ticks: 1.7 },
    close: { line: 0.08, minPx: 1.4, alpha: 0.7, dashed: true },
    dome: { line: 0.05, minPx: 1, alpha: 0.4, band: 7, shade: 0.08 },
    tower: { line: 0.09, minPx: 1.2, alpha: 0.4, dashed: true },
    lesson: { line: 0.11, minPx: 2.2, alpha: 0.95 },
    pulse: { line: 0.08, minPx: 1.6, alpha: 0.7, seconds: 1.3, grows: 2.6 },
    dash: { every: 1.2, share: 0.55 },
    pale: '#cfd8e6', danger: '#f0635c', guns: 6,
    cross: { from: 0.45, to: 1.3, line: 2, words: 2.2 },
  } satisfies Record<string, unknown>,
  /** A marked square, like the tile on which nothing can be built now: its line, and the shade inside it, like a reach. That tile's line is `inset` from its edge. */
  square: { inset: 1, line: 0.09, minPx: 1.4, alpha: 0.55, band: 4, shade: 0.12 },
  /**
   * What stands over a building that is being placed: the colors of the words, and their distance to the roof in HUD pixels. A
   * click where it cannot stand lights the plate red and shakes it, like an order that was refused (`flashBad` in style.css): this many pixels at first.
   */
  placing: { text: '#ffffff', no: '#ff9c9c', warn: '#f0ce84', kept: '#c6cfda', gap: 8, refused: { seconds: 0.36, by: 3.5, red: '#d63e36', strength: 0.5 } },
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

/** The sign of an order, as a path. `more` makes every line longer by this much at its ends. */
function traceOrder(ctx: CanvasRenderingContext2D, kind: OrderKind, x: number, y: number, r: number, out: number, more: number): void {
  const ring = r * 0.42, wing = r * 0.33 + more * Math.SQRT1_2, gap = 0.35 - more / out;
  ctx.beginPath();
  if (kind === 'go') ctx.arc(x, y, ring, 0, Math.PI * 2);
  for (let q = 0; q < 4; q++) {
    const a = (q * Math.PI) / 2;
    const c = Math.cos(a), s = Math.sin(a);
    if (kind === 'attack') {
      ctx.moveTo(x + Math.cos(a + gap) * out, y + Math.sin(a + gap) * out);
      ctx.arc(x, y, out, a + gap, a + Math.PI / 2 - gap);
      ctx.moveTo(x + c * (out * 1.3 + more), y + s * (out * 1.3 + more));
      ctx.lineTo(x + c * (out * 0.55 - more), y + s * (out * 0.55 - more));
    } else {
      ctx.moveTo(x + c * (out + wing) - s * wing, y + s * (out + wing) + c * wing);
      ctx.lineTo(x + c * out, y + s * out);
      ctx.lineTo(x + c * (out + wing) + s * wing, y + s * (out + wing) - c * wing);
    }
  }
}

/** The sign of an order: a move is a ring with four arrowheads around the spot, an attack is a crosshair. `out` is how far the outer parts stand off. */
export function strokeOrder(ctx: CanvasRenderingContext2D, kind: OrderKind, x: number, y: number, r: number, out: number, width: number, outline = FEEDBACK.outline): void {
  const edge = 1.3;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  traceOrder(ctx, kind, x, y, r, out, edge);
  ctx.strokeStyle = outline;
  ctx.lineWidth = width + 2 * edge;
  ctx.stroke();
  traceOrder(ctx, kind, x, y, r, out, 0);
  ctx.strokeStyle = FEEDBACK[kind];
  ctx.lineWidth = width;
  ctx.stroke();
}

/** Where an order landed: its mark closes in on the spot. */
export function drawMarker(ctx: CanvasRenderingContext2D, cam: Pick<Camera, 'sx' | 'sy' | 'zoom'>, m: Marker, minPx: number = FEEDBACK.marker.minPx): void {
  const M = FEEDBACK.marker;
  const k = m.t / M.seconds;
  const close = 1 - (1 - Math.min(1, k * 2.2)) ** 3; // arrives early, then holds
  const r = Math.max(minPx, Math.max(M.radius, m.size + FEEDBACK.unitGap) * cam.zoom);
  ctx.save();
  ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4;
  strokeOrder(ctx, m.kind, cam.sx(m.at.x), cam.sy(m.at.y), r, r * (1.7 - 0.7 * close), M.linePx);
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
