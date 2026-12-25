/** Symbol ids. 0 to 3 match the unit types Trooper, Raider, Brute and Sniper. */
export const SYMBOL = { Trooper: 0, Raider: 1, Brute: 2, Sniper: 3, Upgrade: 4 } as const;
export const SYMBOLS = 5;

/**
 * Draws one symbol centered in an s by s box with the current fill and stroke. It cuts holes with
 * destination-out, so draw it on a clear canvas of its own. Floor tiles, bunker roofs and the 2D map share it.
 */
export function drawSymbol(g: CanvasRenderingContext2D, kind: number, s: number): void {
  g.save();
  g.scale(s / 100, s / 100);
  g.translate(50, 50);
  g.lineJoin = 'round';
  const poly = (...p: number[]) => {
    g.beginPath();
    for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.closePath();
    g.fill();
  };
  const cut = (f: () => void) => {
    g.globalCompositeOperation = 'destination-out';
    f();
    g.globalCompositeOperation = 'source-over';
  };
  if (kind === 0) {
    // helmet with a visor above square shoulders
    g.beginPath();
    g.arc(0, -12, 23, Math.PI, 0);
    g.lineTo(23, 6); g.lineTo(14, 14); g.lineTo(-14, 14); g.lineTo(-23, 6);
    g.fill();
    cut(() => poly(-16, -10, 16, -10, 13, 0, -13, 0));
    poly(-38, 42, -33, 25, -17, 20, 17, 20, 33, 25, 38, 42);
  } else if (kind === 1) {
    // swept delta wings, the Raider's outline from above
    poly(0, -36, 42, 18, 40, 32, 8, 10, 0, 16, -8, 10, -40, 32, -42, 18);
    poly(0, 22, 13, 15, 9, 38, 0, 30, -9, 38, -13, 15);
  } else if (kind === 2) {
    // heavy shield
    poly(-34, -32, 0, -42, 34, -32, 32, 8, 20, 28, 0, 42, -20, 28, -32, 8);
    cut(() => { poly(-4, -34, 4, -34, 4, 34, -4, 34); poly(-34, -8, 34, -8, 34, 0, -34, 0); });
  } else if (kind === 3) {
    // crosshair
    g.lineWidth = 7;
    g.beginPath(); g.arc(0, 0, 27, 0, 7); g.stroke();
    for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); g.fillRect(-3.5, -44, 7, 27); }
    g.beginPath(); g.arc(0, 0, 6, 0, 7); g.fill();
  } else {
    poly(0, -34, 34, 0, 20, 0, 0, -18, -20, 0, -34, 0);
    poly(0, -4, 34, 30, 20, 30, 0, 12, -20, 30, -34, 30);
  }
  g.restore();
}

/**
 * The sign of the watchtower in the middle: a star whose four points follow the seams between the tiles. Its points
 * lie 1 from its center, starting at the top. The tower's roof, the 2D map and the minimap share it.
 */
export const STAR: ReadonlyArray<readonly [number, number]> = Array.from({ length: 8 }, (_, i) => {
  const a = (i / 8) * Math.PI * 2;
  const r = i % 2 ? 0.32 : 1;
  return [Math.sin(a) * r, -Math.cos(a) * r] as const;
});

/** Starts a closed path along these points, `r` times their size, around x, y. */
export function tracePath(g: CanvasRenderingContext2D, points: ReadonlyArray<readonly [number, number]>, x: number, y: number, r: number): void {
  g.beginPath();
  for (const [dx, dy] of points) g.lineTo(x + dx * r, y + dy * r);
  g.closePath();
}

/** One white symbol on a clear canvas. */
export function symbolCanvas(kind: number, size: number, color = '#ffffff'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = g.strokeStyle = color;
  drawSymbol(g, kind, size);
  return c;
}
