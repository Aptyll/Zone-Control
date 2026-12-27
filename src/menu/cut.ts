import { sharpness } from '../settings/uiScale';
import { HIGH, lineOf, piecesOf, RIDGE, steelAt } from './letters';

/**
 * Letters cut from steel, like the signs on the order keys: every stroke has a ridge along its middle, and the side of it
 * that looks to the upper left is light. They are brushed along their strokes like the console, and the ridge is polished.
 * After a defeat they are battered. Lights are 0 to 255.
 */
const CUT = {
  /** The light comes from the left more than elsewhere in the HUD. From further above, both sides of a slanted stroke would be equally light, and a V would have no ridge. */
  from: [-0.79, -0.61],
  /** How light a side is that looks there, to neither, and away from it. */
  steel: { lit: 250, face: 200, dark: 96 },
  battered: { lit: 208, face: 154, dark: 66 },
  /** How much red, green and blue there is in the light and in the dark sides. */
  warm: [0.99, 0.996, 1], cold: [0.87, 0.95, 1.05],
  /** The light runs out along the words: by this share at their end. */
  run: 0.1,
  /** How strong the brushed lines are. */
  brush: 0.2,
  /** How much lighter the ridge is, and how much darker the edges that look away from the light. Both are one pixel of the HUD wide. */
  ridge: 26, edge: 40,
  /** Letters that are not so many pixels of the HUD high have less of these three, or they are only busy. */
  large: 75,
  /**
   * What a battle leaves. Edges are chipped where the noise is above `from`, up to `deep` in, `long` from one chip to the next, all in units
   * of the letters. Soot takes so much of the light where it is thickest. One blow goes across for every so many units of the line.
   */
  chips: { from: 0.63, deep: 46, long: 13, dark: 74 },
  soot: { strong: 0.34, wide: 58 },
  blows: { every: 82, wide: 1.5, long: [34, 88], light: 80, dark: 58 },
  /** The dark line around every letter, in pixels of the HUD. */
  seam: 1.5, black: 6,
  /** How high a letter is, for a font size of 1. The words stand where a font would put them. */
  high: 0.72,
  /** Worked out in at least so many pixels for one of the HUD and then made smaller, so every edge is smooth. */
  fine: 2,
};
/** Room around the letters for that line, in pixels of the HUD. */
const MARGIN = 3;

/** Writes `words` into `title` as letters cut from steel, as large as its font. Words with a letter that is not drawn yet stay in the font. */
export function cutWord(title: HTMLElement, words: string, battered = false): void {
  title.textContent = words;
  title.style.width = '';
  if (!lineOf(words, 0)) return;
  const c = document.createElement('canvas');
  c.className = 'cut';
  let drawn = '';
  const draw = () => {
    const { fontSize, letterSpacing } = getComputedStyle(title);
    const [size, k] = [parseFloat(fontSize), sharpness()];
    const key = `${size} ${k}`;
    if (!title.isConnected || !size || key === drawn) return;
    drawn = key;
    const high = Math.max(8, Math.round(size * CUT.high * k)) / k; // whole pixels of the screen, so that level strokes are sharp
    const line = lineOf(words, ((parseFloat(letterSpacing) || 0) / high) * HIGH)!;
    title.style.width = `${((line.wide / HIGH) * high) / size}em`;
    const times = k >= CUT.fine ? 1 : CUT.fine;
    const big = steel(words, line, (high * k * times) / HIGH, k * times, battered);
    c.width = big.width / times;
    c.height = big.height / times;
    Object.assign(c.style, { left: `${-MARGIN}px`, top: `${(size - high) / 2 - MARGIN}px`, width: `${c.width / k}px`, height: `${c.height / k}px` });
    const out = c.getContext('2d')!;
    out.imageSmoothingQuality = 'high';
    out.drawImage(big, 0, 0, c.width, c.height);
    title.append(c);
  };
  draw(); // before anybody sees the plain letters
  // when its size changes, one frame later: drawing changes that size again, and then the browser reports an error
  new ResizeObserver(() => requestAnimationFrame(draw)).observe(title);
}

/** `unit` pixels for one unit of the letters, `dot` for one pixel of the HUD. */
function steel(words: string, line: { at: number[]; wide: number }, unit: number, dot: number, battered: boolean): HTMLCanvasElement {
  const { lit, face, dark } = battered ? CUT.battered : CUT.steel;
  const { from, warm, cold, chips, soot } = CUT;
  const blows = battered ? blowsAcross(line.wide) : [];
  const margin = 2 * Math.round((MARGIN * dot) / 2);
  const canvas = document.createElement('canvas');
  canvas.width = 2 * Math.ceil((line.wide * unit) / 2) + 2 * margin;
  canvas.height = 2 * Math.round((HIGH * unit) / 2) + 2 * margin;
  const { width, height } = canvas;
  const g = canvas.getContext('2d')!;
  const image = g.createImageData(width, height);
  const { data } = image;
  const seam = CUT.seam * dot;
  const much = Math.min(1, (HIGH * unit) / dot / CUT.large);
  [...words].forEach((c, i) => {
    if (c === ' ') return;
    const pieces = piecesOf(c);
    const left = Math.round(line.at[i] * unit) + margin; // upright strokes begin on a whole pixel too
    const right = i + 1 < words.length ? Math.min(width, Math.round(line.at[i + 1] * unit) + margin) : width;
    for (let py = 0; py < height; py++) {
      for (let px = Math.max(0, left - margin); px < right; px++) {
        const [x, y] = [(px + 0.5 - left) / unit, (py + 0.5 - margin) / unit];
        const spot = steelAt(pieces, x, y);
        const depth = spot.high * unit; // in pixels
        const cover = Math.min(1, depth + seam + 0.5);
        if (!(cover > 0)) continue;
        const at = 4 * (py * width + px);
        if (data[at + 3] / 255 >= cover) continue; // the letter before it reaches further here
        const sun = spot.x * from[0] + spot.y * from[1];
        let light = (face + sun * (sun > 0 ? lit - face : face - dark)) * (1 - (CUT.run * (px - margin)) / width);
        // lines along the stroke: close together across it, and long
        const [over, long] = Math.abs(spot.x) > Math.abs(spot.y) ? [px / dot, py / dot] : [py / dot, px / dot];
        light *= 1 + much * CUT.brush * (noise(over * 0.9 + 31 * i, long * 0.012 + i) - 0.5 + 0.7 * (noise(over * 0.42 + 77, long * 0.03 + 7 * i) - 0.5));
        const top = (RIDGE - spot.high) * unit;
        if (top < dot) light += much * CUT.ridge * (sun > 0 ? 1 : 0.55);
        if (depth < dot) light += much * CUT.edge * (sun > 0 ? 0.4 : -1);
        if (battered) {
          const [ux, uy] = [(px - margin) / unit, (py - margin) / unit];
          light *= 1 - soot.strong * Math.min(1, Math.max(0, 3 * noise(ux / soot.wide + 5, uy / soot.wide + 3) - 1.2));
          const n = 0.72 * noise(ux / chips.long, uy / chips.long + 9) + 0.28 * noise((3.7 * ux) / chips.long + 40, (3.7 * uy) / chips.long);
          const deep = (n - chips.from) * chips.deep - spot.high;
          if (deep > 0) light -= chips.dark * Math.min(1, deep * unit);
          for (const b of blows) {
            const along = (ux - b.x) * b.dx + (uy - b.y) * b.dy;
            if (along < 0 || along > b.long) continue;
            const wide = b.wide * Math.sqrt(Math.sin((along / b.long) * Math.PI));
            const off = ((uy - b.y) * b.dx - (ux - b.x) * b.dy) / wide;
            if (Math.abs(off) < 1) light += off > 0 ? CUT.blows.light * (1 - off) : -CUT.blows.dark; // its lower side looks up into the light
          }
        }
        const steelHere = Math.max(0, Math.min(1, depth + 0.5)) / cover; // the rest is the dark line around it
        const shade = Math.max(0, Math.min(1, (lit - light) / (lit - dark)));
        for (let j = 0; j < 3; j++) data[at + j] = CUT.black + steelHere * (light * (warm[j] + (cold[j] - warm[j]) * shade) - CUT.black);
        data[at + 3] = 255 * cover;
      }
    }
  });
  g.putImageData(image, 0, 0);
  return canvas;
}

/** The marks of blows on a line that is so wide: where each begins, its direction, how long and how wide it is. They are always the same. */
function blowsAcross(wide: number) {
  const { every, long } = CUT.blows;
  return Array.from({ length: Math.ceil(wide / every) }, (_, i) => {
    const r = (k: number) => noise(3.31 * i + 17 * k, 5 * k + 0.37 * i);
    const turn = -0.35 - 0.75 * r(1);
    return {
      x: (i + 0.8 * r(2)) * every, y: HIGH * (0.35 + 0.7 * r(3)), dx: Math.cos(turn), dy: Math.sin(turn),
      long: long[0] + (long[1] - long[0]) * r(4), wide: CUT.blows.wide * (0.6 + 0.9 * r(5)),
    };
  });
}

const SIDE = 256;
let grains: Float32Array | null = null;
/** Soft noise from 0 to 1. It is always the same. */
function noise(x: number, y: number): number {
  if (!grains) {
    let seed = 11;
    grains = Float32Array.from({ length: SIDE * SIDE }, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  }
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [x - i, y - j];
  const [a, b] = [u * u * (3 - 2 * u), v * v * (3 - 2 * v)];
  const [i0, i1, j0, j1] = [i & (SIDE - 1), (i + 1) & (SIDE - 1), (j & (SIDE - 1)) * SIDE, ((j + 1) & (SIDE - 1)) * SIDE];
  return (grains[j0 + i0] * (1 - a) + grains[j0 + i1] * a) * (1 - b) + (grains[j1 + i0] * (1 - a) + grains[j1 + i1] * a) * b;
}
