import { CanvasTexture, LinearMipmapLinearFilter } from 'three';

/** Draws one unit symbol (0 Trooper, 1 Raider, 2 Brute, 3 Sniper, 4 upgrade) centered in an s by s box. */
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

/** Five symbols side by side, white on clear. Read the alpha channel. */
export function symbolAtlas(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512 * 5;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = g.strokeStyle = '#fff';
  for (let k = 0; k < 5; k++) {
    const one = document.createElement('canvas');
    one.width = one.height = 512;
    const h = one.getContext('2d')!;
    h.fillStyle = h.strokeStyle = '#fff';
    drawSymbol(h, k, 512);
    g.drawImage(one, k * 512, 0);
  }
  const t = new CanvasTexture(c);
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 8;
  t.flipY = false;
  return t;
}
