import { sharpness } from '../settings/uiScale';

/**
 * Letters cut from steel, like the signs on the order keys: every stroke has a ridge along its middle, and the side of it
 * that looks to the upper left is light. Lights are 0 to 255.
 */
const CUT = {
  /** Where the light comes from, and how light a side is that looks there, to neither, and away from it. */
  from: [-0.5, -0.866], lit: 255, face: 220, dark: 138,
  /** How much red, green and blue there is in the light and in the dark sides. */
  warm: [0.98, 0.992, 1], cold: [0.9, 0.965, 1.04],
  /** Worked out in at least so many pixels for one of the HUD and then made smaller, so every edge is smooth. */
  fine: 2,
};
const FAR = 1e9;

/** Writes `words` into `title` as letters cut from steel, in its own font and size. Until that font is there they are plain. */
export function cutWord(title: HTMLElement, words: string): void {
  title.textContent = words;
  const c = document.createElement('canvas');
  c.className = 'cut';
  let drawn = '';
  const draw = () => {
    const { fontSize, fontWeight, fontFamily, letterSpacing } = getComputedStyle(title);
    const [size, k] = [parseFloat(fontSize), sharpness()];
    const key = `${size} ${k}`;
    if (!title.isConnected || !size || key === drawn) return;
    drawn = key;
    const times = k >= CUT.fine ? 1 : CUT.fine;
    const px = size * k * times;
    const font = `${fontWeight} ${px}px ${fontFamily}`;
    const big = document.createElement('canvas');
    const g = big.getContext('2d', { willReadFrequently: true })!;
    g.font = font;
    const space = (parseFloat(letterSpacing) / size) * px;
    // letter by letter, because not every browser can space them on a canvas
    const at = [...words].map((_, i) => g.measureText(words.slice(0, i)).width + i * space);
    big.width = Math.ceil(g.measureText(words).width + words.length * space);
    big.height = Math.ceil(px);
    g.font = font;
    // where the browser puts them in a line as high as the font is large
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = g.measureText(words);
    [...words].forEach((letter, i) => g.fillText(letter, at[i], (px - up - down) / 2 + up));
    const letters = g.getImageData(0, 0, big.width, big.height);
    ridge(letters);
    g.putImageData(letters, 0, 0);
    c.width = Math.round(big.width / times);
    c.height = Math.round(big.height / times);
    const out = c.getContext('2d')!;
    out.imageSmoothingQuality = 'high';
    out.drawImage(big, 0, 0, c.width, c.height);
    title.append(c);
  };
  void document.fonts.load(`${getComputedStyle(title).fontWeight} 20px Orbitron`, words).then(() => new ResizeObserver(draw).observe(title), () => {});
}

/** Gives flat letters a ridge: every spot looks to the edge that is nearest to it. */
function ridge({ data, width: w, height: h }: ImageData): void {
  const inside = (i: number) => data[4 * i + 3] > 100;
  // how far it is to the edge: first along the rows, then along the columns
  let far = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let d = FAR;
    for (let x = 0; x < w; x++) far[y * w + x] = d = inside(y * w + x) ? d + 1 : 0;
    d = FAR;
    for (let x = w - 1; x >= 0; x--) {
      d = inside(y * w + x) ? d + 1 : 0;
      far[y * w + x] = Math.min(far[y * w + x], d) ** 2;
    }
  }
  const column = new Float32Array(h);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) column[y] = far[y * w + x];
    for (let y = 0; y < h; y++) {
      let best = column[y];
      for (let d = 1; d * d < best; d++) {
        if (y >= d) best = Math.min(best, column[y - d] + d * d);
        if (y + d < h) best = Math.min(best, column[y + d] + d * d);
      }
      far[y * w + x] = Math.sqrt(best);
    }
  }
  const touching = far;
  // the steps of a slanted edge would be seen as scratches
  for (const step of [1, w, 1, w]) {
    const soft = new Float32Array(far.length);
    for (let i = step; i < far.length - step; i++) soft[i] = (far[i - step] + 2 * far[i] + far[i + step]) / 4;
    far = soft;
  }
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!data[4 * i + 3]) continue;
      const [dx, dy] = [far[i + 1] - far[i - 1], far[i + w] - far[i - w]]; // away from the edge
      const lit = -(dx * CUT.from[0] + dy * CUT.from[1]) / Math.max(1.4, Math.hypot(dx, dy));
      const light = CUT.face + lit * (lit > 0 ? CUT.lit - CUT.face : CUT.face - CUT.dark);
      const cold = (CUT.lit - light) / (CUT.lit - CUT.dark);
      for (let j = 0; j < 3; j++) data[4 * i + j] = light * (CUT.warm[j] + (CUT.cold[j] - CUT.warm[j]) * cold);
      if (touching[i] > 1.5) data[4 * i + 3] = 255; // two parts of a letter that only touch had a line in between
    }
  }
}
