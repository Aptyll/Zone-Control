import { type Decal, redecorate, repaint, sheet } from './portraits';

/**
 * Soldiers and buildings in the unit display show what a battle has done to them: scratches first, then gouges, soot and
 * dents, and at last the glass in front of a face breaks. What lies over the clean picture was rendered for every kind of
 * armor and every building (scars.py in art/forge/units and in art/forge/buildings), and the file says for each spot how
 * badly somebody has to be hurt until it shows.
 */
export const SCARS = {
  /** The share of health, on average, at which those in a picture get their first mark, and at which they have all of them. */
  first: 0.95,
  all: 0.12,
  /** The way from none to all of them in so many steps, because a picture is painted anew for each, in a millisecond or two. */
  steps: 16,
  /** Seconds between two steps. Somebody who was just selected shows their marks at once. */
  pace: 0.1,
  /** How softly a mark comes up, as a share of that way. */
  soft: 0.2,
} as const;

const share = (v: number) => Math.max(0, Math.min(1, v));

/** How much of what a file holds somebody shows who has this share of their health left. */
export const battered = (health: number): number => share((SCARS.first - health) / (SCARS.first - SCARS.all));

/** How much of a mark is there that shows from `late` on, as in the files, when somebody is `hurt` this badly. */
export function visible(hurt: number, late: number): number {
  const t = share((hurt * (1 + SCARS.soft) - late) / SCARS.soft);
  return t * t * (3 - 2 * t);
}

const marks = new Map<string, ImageData>();
/** The marks in a file, as high as the picture below them. Side by side: what lies over that picture, darker where it shines through, how much it covers, and how late it shows. */
function marksFor(img: HTMLImageElement, high: number): ImageData {
  const key = `${img.src} ${high}`;
  let m = marks.get(key);
  if (!m) {
    const wide = (img.width * high) / img.height;
    const g = new OffscreenCanvas(wide, high).getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, wide, high);
    marks.set(key, (m = g.getImageData(0, 0, wide, high)));
  }
  return m;
}

/** The clean picture with its marks on it, this `clear`. It is painted on `easel`, one for each picture: Safari may draw from there only after the next one was painted. */
function paintOver(clean: HTMLCanvasElement, file: HTMLImageElement, hurt: number, clear: number, easel: HTMLCanvasElement): HTMLCanvasElement {
  const { width, height } = clean;
  const { data: over, width: wide } = marksFor(file, height);
  const look = clean.getContext('2d')!.getImageData(0, 0, width, height);
  const { data } = look;
  const strength = Array.from({ length: 256 }, (_, late) => clear * visible(hurt, late / 255));
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0, j = 4 * y * wide; x < width; x++, i += 4, j += 4) {
      const k = strength[over[j + 8 * width]];
      const covers = over[j + 4 * width] / 255;
      if (k && covers) for (let n = 0; n < 3; n++) data[i + n] += (over[j + n] - data[i + n] * covers) * k;
    }
  }
  if (easel.width !== width) easel.width = width;
  if (easel.height !== height) easel.height = height;
  easel.getContext('2d')!.putImageData(look, 0, 0);
  return easel;
}

interface Hurt {
  still: HTMLCanvasElement;
  easel: HTMLCanvasElement;
  /** The file with their marks, once it has arrived. */
  marks: HTMLImageElement | null;
  /** How clear the marks are. */
  clear: number;
  /** Where they are on the way from no mark to all of them, in steps: what they should show, and what is in the picture. */
  to: number;
  shown: number | null;
}

/** Everybody in the unit display. */
export class Scars {
  private all = new Map<number, Hurt>();
  private wait = 0;

  clear(): void {
    this.all.clear();
  }

  /** `clear`: how clear the marks are, from 0 to 1. */
  add(who: number, still: HTMLCanvasElement, file: string, clear: number): void {
    const h: Hurt = { still, easel: document.createElement('canvas'), marks: null, clear, to: 0, shown: null };
    this.all.set(who, h);
    sheet(file).then((img) => (h.marks = img), () => {});
  }

  /** `health` is the share of it that those in the picture have left, on average. `worn`: they have at least this share of all marks, see wear.ts. */
  set(who: number, health: number, worn: number): void {
    const h = this.all.get(who);
    if (!h) return;
    h.to = Math.max(battered(health), worn) * SCARS.steps;
    if (h.shown === null) this.paint(h, Math.round(h.to));
  }

  /** Paints something else on somebody's armor, below the marks. */
  decorate(who: number, decal: Decal | null): void {
    const h = this.all.get(who);
    if (h) redecorate(h.still, decal);
  }

  /** Call every frame. One picture at a time comes closer to what it should show. */
  step(dt: number): void {
    this.wait -= dt;
    if (this.wait > 0) return;
    for (const h of this.all.values()) {
      const left = h.shown === null ? 0 : h.to - h.shown;
      if (h.shown !== null && Math.abs(left) < 0.75) continue; // or a squad between two steps would go back and forth
      if (!this.paint(h, h.shown === null ? Math.round(h.to) : h.shown + Math.sign(left) * Math.ceil(Math.abs(left) / 4))) continue;
      this.wait = SCARS.pace;
      return;
    }
  }

  /** False as long as the files have not arrived. */
  private paint(h: Hurt, step: number): boolean {
    const { marks: m } = h;
    if (!m || !repaint(h.still, step ? (clean) => paintOver(clean, m, step / SCARS.steps, h.clear, h.easel) : null)) return false;
    h.shown = step;
    return true;
  }
}
