import { ST, UT, type StructType, type UnitType } from '../config';
import { calm } from '../render/palette';
import { symbolCanvas } from '../render/symbols';
import { forgeUrl } from '../render/three/forge/files';
import type { Structure } from '../sim/entities';

/** Rendered from our own models by the portrait.py in art/forge/units and in art/forge/buildings. */
const FOLDERS = {
  trooper: 'units', raider: 'units', brute: 'units', sniper: 'units', builder: 'units', howitzer: 'units',
  bunker: 'buildings', elite: 'buildings', depot: 'buildings', sensor: 'buildings', shield: 'buildings', turret: 'buildings',
} as const;
export type PictureName = keyof typeof FOLDERS;

const UNITS: Record<UnitType, PictureName> = {
  [UT.Trooper]: 'trooper', [UT.Raider]: 'raider', [UT.Brute]: 'brute', [UT.Sniper]: 'sniper', [UT.Builder]: 'builder', [UT.Howitzer]: 'howitzer',
};
const STRUCTS: Record<StructType, PictureName> = {
  [ST.Bunker]: 'bunker', [ST.Depot]: 'depot', [ST.Sensor]: 'sensor', [ST.Shield]: 'shield', [ST.Turret]: 'turret', [ST.GunSite]: 'howitzer',
};
/** Soldiers look out of the upper half of their pictures, buildings stand in the lower. */
export const showsSoldier = (name: PictureName): boolean => FOLDERS[name] === 'units';
export const unitPicture = (type: UnitType): PictureName => UNITS[type];
export const structPicture = (type: StructType, elite = false): PictureName => (elite && type === ST.Bunker ? 'elite' : STRUCTS[type]);

const sheets = new Map<string, Promise<HTMLImageElement>>();
const painted = new Map<string, HTMLCanvasElement>();

function sheet(name: PictureName): Promise<HTMLImageElement> {
  let p = sheets.get(name);
  if (!p) {
    const img = new Image();
    img.src = forgeUrl(`${FOLDERS[name]}/portraits/${name}.webp`);
    p = img.decode().then(() => img);
    sheets.set(name, p);
    p.catch(() => sheets.delete(name)); // try again next time it is needed
  }
  return p;
}

/** The sheet holds the picture in neutral paint on the left and, on the right, how much each pixel takes the player color. */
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
  for (const name of Object.keys(FOLDERS) as PictureName[]) void sheet(name).catch(() => {});
}

/** The roof in the pictures of a bunker: its middle and the size of the sign on it, as shares of the picture, and how flat it looks from there. */
const ROOF = { x: 0.498, y: 0.4, sign: 0.4, flat: 0.56, color: '#0b0e13' };

/** The sign of the soldiers a bunker makes, painted on its roof like on the board. */
function paintSign(g: CanvasRenderingContext2D, ring: number, s: number): void {
  const px = Math.round(ROOF.sign * s);
  const sign = symbolCanvas(ring, px, ROOF.color);
  g.drawImage(sign, ROOF.x * s - px / 2, ROOF.y * s - (px * ROOF.flat) / 2, px, px * ROOF.flat);
}

/** A picture in a player color, `size` CSS pixels square, with the sign of a tile ring on the roof of a bunker. It is empty until its file has loaded. */
export function picture(name: PictureName, color: string, size: number, ring = -1): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = Math.round(size * Math.min(3, window.devicePixelRatio || 1));
  c.style.width = c.style.height = `${size}px`;
  const draw = (src: HTMLCanvasElement) => {
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, c.width, c.height);
    if (ring >= 0) paintSign(g, ring, c.width);
  };
  const key = `${name}${color}`;
  const ready = painted.get(key);
  if (ready) draw(ready);
  else {
    void sheet(name).then((img) => {
      const p = painted.get(key) ?? paint(img, color);
      painted.set(key, p);
      draw(p);
    }, () => {});
  }
  return c;
}

/** A soldier in the menus, painted in a quieter shade of this player color, as in the HUD. */
export const portrait = (type: UnitType, color: string, size: number): HTMLCanvasElement => picture(UNITS[type], calm(color), size);
/** A building the way its owner sees it on the board. */
export const buildingPicture = (s: Structure, color: string, size: number): HTMLCanvasElement =>
  picture(structPicture(s.type, s.elite), color, size, s.type === ST.Bunker ? s.ring : -1);
