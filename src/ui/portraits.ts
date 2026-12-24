import { UT, type UnitType } from '../config';
import { forgeUrl } from '../render/three/forge/files';

/** Rendered from our own models by art/forge/units/portrait.py. Units without a picture keep their symbol. */
const FILES: Partial<Record<UnitType, string>> = {
  [UT.Trooper]: 'trooper', [UT.Raider]: 'raider', [UT.Brute]: 'brute', [UT.Sniper]: 'sniper', [UT.Builder]: 'builder',
};
const sheets = new Map<string, Promise<HTMLImageElement>>();
const painted = new Map<string, HTMLCanvasElement>();

export const hasPortrait = (type: UnitType): boolean => type in FILES;

function sheet(file: string): Promise<HTMLImageElement> {
  let p = sheets.get(file);
  if (!p) {
    const img = new Image();
    img.src = forgeUrl(`units/portraits/${file}.webp`);
    p = img.decode().then(() => img);
    sheets.set(file, p);
    p.catch(() => sheets.delete(file)); // try again next time it is needed
  }
  return p;
}

/** The sheet holds the unit in neutral paint on the left and, on the right, how much each pixel takes the player color. */
function paint(img: HTMLImageElement, color: string): HTMLCanvasElement {
  const s = img.height;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = color;
  g.fillRect(0, 0, 1, 1);
  const tint = g.getImageData(0, 0, 1, 1).data;
  g.clearRect(0, 0, s, s);
  g.drawImage(img, s, 0, s, s, 0, 0, s, s);
  const mask = g.getImageData(0, 0, s, s).data;
  g.clearRect(0, 0, s, s);
  g.drawImage(img, 0, 0, s, s, 0, 0, s, s);
  const look = g.getImageData(0, 0, s, s);
  for (let i = 0; i < mask.length; i += 4) {
    const k = mask[i] / 255;
    for (let n = 0; n < 3; n++) look.data[i + n] *= 1 - k + (k * tint[n]) / 255;
  }
  g.putImageData(look, 0, 0);
  return c;
}

/** Loads every sheet ahead of time, so the first selection already shows its picture. */
export function preloadPortraits(): void {
  for (const f of Object.values(FILES)) void sheet(f).catch(() => {});
}

/** A unit's picture in a player color, `size` CSS pixels square. It is empty until its file has loaded. */
export function portrait(type: UnitType, color: string, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = Math.round(size * Math.min(3, window.devicePixelRatio || 1));
  c.style.width = c.style.height = `${size}px`;
  const file = FILES[type];
  if (!file) return c;
  const draw = (src: HTMLCanvasElement) => {
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, c.width, c.height);
  };
  const key = `${file}${color}`;
  const ready = painted.get(key);
  if (ready) draw(ready);
  else {
    void sheet(file).then((img) => {
      const p = painted.get(key) ?? paint(img, color);
      painted.set(key, p);
      draw(p);
    }, () => {});
  }
  return c;
}
