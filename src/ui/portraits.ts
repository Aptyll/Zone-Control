import type { Skins } from '../collection/catalog';
import { ST, UT, type StructType, type UnitType } from '../config';
import { calm } from '../render/palette';
import { symbolCanvas } from '../render/symbols';
import { forgeUrl } from '../render/three/forge/files';
import { SPECIALS } from '../render/three/forge/skins/specials';
import { sharpness } from '../settings/uiScale';

/** Rendered from our own models by the portrait.py in art/forge/units and in art/forge/buildings. */
const FOLDERS = {
  trooper: 'units', raider: 'units', brute: 'units', sniper: 'units', builder: 'units', howitzer: 'units',
  worker: 'buildings', // the Builder from head to foot, for a key among buildings
  bunker: 'buildings', elite: 'buildings', depot: 'buildings', sensor: 'buildings', shield: 'buildings', turret: 'buildings', nuke: 'buildings',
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
const times = new WeakMap<HTMLCanvasElement, number>();
/** How often something was painted into the canvas of a picture. As long as nothing has arrived there, it is 0. */
export const timesPainted = (c: HTMLCanvasElement): number => times.get(c) ?? 0;

/** Where the rendered picture is, in public/forge. `skin` is one of the collection, for units. */
export const portraitFile = (name: PictureName, skin = ''): string => `${FOLDERS[name]}/portraits/${skin ? `skins/${name}-${skin}` : name}.webp`;
/** Whether a skin has armor of its own, and not only paint. */
export const hasArmor = (skin: string): boolean => Object.hasOwn(SPECIALS, skin);
/** The map that lets a soldier turn their head, see living.ts. Only skins with armor of their own need another one. A Howitzer has none. */
export const turnFile = (name: PictureName, skin = ''): string | null =>
  name === 'howitzer' || !showsSoldier(name) ? null : `units/portraits/turn/${hasArmor(skin) ? `${name}-${skin}` : name}.webp`;

/**
 * The soldiers in the opening and at the end of a match have more pixels on a 4K screen or a MacBook than the picture for the
 * console. From `size` HUD pixels and `dots` pixels of the screen on, one that is twice as large takes its place as soon as it
 * has loaded. In the console every hit paints a picture again, so there it stays small.
 */
const LARGE = { size: 200, dots: 352 };
const isLarge = (name: PictureName, size: number): boolean => showsSoldier(name) && name !== 'builder' && size >= LARGE.size && size * sharpness() > LARGE.dots;
export const largeFile = (name: PictureName, skin = ''): string => `units/portraits/large/${hasArmor(skin) ? `${name}-${skin}` : name}.webp`;

/** What a battle leaves on a soldier or a building, see scars.ts. Again one file for each kind of armor. */
export const scarsFile = (name: PictureName, skin = ''): string => `${FOLDERS[name]}/portraits/scars/${hasArmor(skin) ? `${name}-${skin}` : name}.webp`;

/** A picture from public/forge, decoded. */
export function sheet(file: string): Promise<HTMLImageElement> {
  let p = sheets.get(file);
  if (!p) {
    const img = new Image();
    img.src = forgeUrl(file);
    p = img.decode().then(() => img);
    sheets.set(file, p);
    p.catch(() => sheets.delete(file)); // try again next time it is needed
  }
  return p;
}

const sharpened = new Map<string, Promise<ImageBitmap>>();
/** The large sheet of a unit. A skin that is only paint gets its edges and lines from that of the standard look, away from the game's own thread. */
function largeSheet(name: PictureName, skin: string): Promise<HTMLImageElement | ImageBitmap> {
  const large = largeFile(name, skin);
  if (!skin || hasArmor(skin)) return sheet(large);
  const small = portraitFile(name, skin);
  let p = sharpened.get(small);
  if (!p) {
    p = new Promise((done, fail) => {
      const worker = new Worker(new URL('./sharpenWorker.ts', import.meta.url), { type: 'module' });
      const end = (picture: ImageBitmap | null) => {
        worker.terminate();
        if (picture) done(picture);
        else fail(new Error(`${small} stays small`));
      };
      worker.onmessage = (e: MessageEvent<ImageBitmap | null>) => end(e.data);
      worker.onerror = () => end(null);
      worker.postMessage([small, large].map((file) => new URL(forgeUrl(file), location.href).href));
    });
    sharpened.set(small, p);
    p.catch(() => sharpened.delete(small));
  }
  return p;
}

/** The sheet holds the picture in neutral paint on the left and, on the right, how much each pixel takes the player color. */
function paint(img: HTMLImageElement | ImageBitmap, color: string): HTMLCanvasElement {
  const [w, h] = [img.width / 2, img.height];
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = color;
  g.fillRect(0, 0, 1, 1);
  const tint = g.getImageData(0, 0, 1, 1).data;
  g.clearRect(0, 0, w, h);
  g.drawImage(img, w, 0, w, h, 0, 0, w, h);
  const mask = g.getImageData(0, 0, w, h).data;
  g.clearRect(0, 0, w, h);
  g.drawImage(img, 0, 0, w, h, 0, 0, w, h);
  const look = g.getImageData(0, 0, w, h);
  const { data } = look;
  for (let i = 0; i < mask.length; i += 4) {
    const k = mask[i] / 255;
    if (k) for (let n = 0; n < 3; n++) data[i + n] *= 1 - k + (k * tint[n]) / 255;
  }
  g.putImageData(look, 0, 0);
  return c;
}

/** Loads every sheet ahead of time, so the first selection already shows its picture. `skins` are those the player's units wear. */
export function preloadPortraits(skins: Skins = {}): void {
  const files = [...Object.keys(FOLDERS).map((name) => portraitFile(name as PictureName)), ...Object.entries(skins).map(([unit, skin]) => portraitFile(unit as PictureName, skin))];
  for (const file of files) void sheet(file).catch(() => {});
}

/** The same for the large sheet of a soldier, if the screen has the pixels for it at this size. */
export function preloadLarge(type: UnitType, size: number): void {
  const name = unitPicture(type);
  if (isLarge(name, size)) void sheet(largeFile(name)).catch(() => {});
}

/** The roof in the pictures of a bunker: its middle and the size of the sign on it, as shares of the picture, and how flat it looks from there. */
const ROOF = { x: 0.498, y: 0.4, sign: 0.4, flat: 0.56, color: '#0b0e13' };

/** The sign of the soldiers a bunker makes, painted on its roof like on the board. The picture begins at x, y and is `s` pixels high. */
function paintSign(g: CanvasRenderingContext2D, ring: number, x: number, y: number, s: number): void {
  const px = Math.round(ROOF.sign * s);
  const sign = symbolCanvas(ring, px, ROOF.color);
  g.drawImage(sign, x + ROOF.x * s - px / 2, y + ROOF.y * s - (px * ROOF.flat) / 2, px, px * ROOF.flat);
}

type Part = [x: number, y: number, w: number, h: number];
const parts = new WeakMap<HTMLCanvasElement, Part>();
/** The part of a painted picture that is not empty, without the shadow of a building. */
function filledPart(src: HTMLCanvasElement): Part {
  let part = parts.get(src);
  if (part) return part;
  const { width: w, height: h } = src;
  const { data } = src.getContext('2d')!.getImageData(0, 0, w, h);
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = 4 * (y * w + x);
      const alpha = data[i + 3];
      if (alpha < 24 || (alpha < 250 && Math.max(data[i], data[i + 1], data[i + 2]) < 12)) continue; // only a shadow is black and clear at once
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x + 1), Math.max(y1, y + 1)];
    }
  }
  part = [x0, y0, x1 - x0, y1 - y0];
  parts.set(src, part);
  return part;
}

/** How wide the pictures of units are, as a share of their height. */
export const WIDE = 1.5;
/** The least of a picture that is shown: a head is still a face without its shoulders, but a Howitzer without its ends is nothing. */
const WHOLE: Partial<Record<PictureName, number>> = { howitzer: 1.2 };

/** A sheet with the sign of a tile on it, by its name and that tile, for what lies over both. */
const signed = new Map<string, HTMLCanvasElement>();
function withSign(src: HTMLCanvasElement, key: string, ring: number): HTMLCanvasElement {
  if (ring < 0) return src;
  let c = signed.get(`${key}${ring}`);
  if (!c) {
    c = Object.assign(document.createElement('canvas'), { width: src.width, height: src.height });
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(src, 0, 0);
    paintSign(g, ring, 0, 0, src.height);
    signed.set(`${key}${ring}`, c);
  }
  return c;
}

/** Something that is painted on the armor of a soldier (decals.ts). Two with the same `id` look the same. */
export interface Decal { id: string; paint: (g: CanvasRenderingContext2D) => void }
/** The last decal of each sheet, and the sheet with it. */
const decorated = new Map<string, { id: string; sheet: HTMLCanvasElement }>();
function withDecal(src: HTMLCanvasElement, key: string, decal: Decal | null): HTMLCanvasElement {
  if (!decal) return src;
  const last = decorated.get(key);
  if (last?.id === decal.id) return last.sheet;
  const c = last?.sheet ?? Object.assign(document.createElement('canvas'), { width: src.width, height: src.height });
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.clearRect(0, 0, c.width, c.height);
  g.drawImage(src, 0, 0);
  decal.paint(g);
  decorated.set(key, { id: decal.id, sheet: c });
  return c;
}

/** What somebody makes of a painted sheet before it is drawn. */
type Change = (sheet: HTMLCanvasElement) => HTMLCanvasElement;
interface Drawn {
  /** Its painted sheet, by the name in `painted`, and whether that is the large one. */
  key: string;
  large: boolean;
  /** The tile whose sign it has. */
  ring: number;
  decal: Decal | null;
  change: Change | null;
  draw: (src: HTMLCanvasElement, sign: boolean) => void;
}
const drawn = new WeakMap<HTMLCanvasElement, Drawn>();

/** Draws a picture as it is now. False as long as its sheet has not arrived. */
function show(d: Drawn): boolean {
  const src = painted.get(d.key);
  if (!src) return false;
  const all = withDecal(src, d.key, d.decal);
  if (d.change) d.draw(d.change(withSign(all, d.key, d.ring)), false);
  else d.draw(all, true);
  return true;
}

/** From now on a picture is drawn with what `change` makes of its painted sheet, or without a change. False as long as that sheet has not arrived. */
export function repaint(c: HTMLCanvasElement, change: Change | null): boolean {
  const d = drawn.get(c);
  if (!d) return false;
  d.change = change;
  return show(d);
}

/** Paints something else on the armor in a picture. */
export function redecorate(c: HTMLCanvasElement, decal: Decal | null): void {
  const d = drawn.get(c);
  if (!d || d.decal?.id === decal?.id) return;
  d.decal = decal;
  show(d);
}

interface PictureOptions { ring?: number; skin?: string; wide?: number; trim?: boolean; decal?: Decal | null }

/**
 * A picture in a player color, `size` HUD pixels high and as wide, or `wide` times that: then a soldier shows both shoulders.
 * A bunker has the sign of its tile `ring` on the roof, and a unit may wear a `skin` and have a `decal` on it. With `trim`, the air around
 * it is left out and all of it is as large as fits: a mast and a nuke stand higher in their pictures than a bunker. The canvas is empty
 * until its file has loaded.
 */
export function picture(name: PictureName, color: string, size: number, { ring = -1, skin = '', wide = 1, trim = false, decal = null }: PictureOptions = {}): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(size * wide * sharpness());
  c.height = Math.round(size * sharpness());
  // so that none of its pixels is spread over two
  c.style.width = `${c.width / sharpness()}px`;
  c.style.height = `${c.height / sharpness()}px`;
  const draw = (src: HTMLCanvasElement, sign = true) => {
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    const middle = src.height * Math.max(wide, WHOLE[name] ?? 0);
    const [sx, sy, w, h] = trim ? filledPart(src) : [(src.width - middle) / 2, 0, middle, src.height];
    const k = Math.min(c.width / w, c.height / h);
    const [x, y] = [(c.width - w * k) / 2, (c.height - h * k) / 2];
    g.drawImage(src, sx, sy, w, h, x, y, w * k, h * k);
    if (sign && d.ring >= 0) paintSign(g, d.ring, x - sx * k, y - sy * k, src.height * k);
    times.set(c, timesPainted(c) + 1);
  };
  const d: Drawn = { key: '', large: false, ring, decal, change: null, draw };
  drawn.set(c, d);
  /** Draws it with this sheet, now or once it has arrived, but not with the small one if the large one was faster. */
  const use = (large: boolean, sheetName: string, load: () => Promise<HTMLImageElement | ImageBitmap>) => {
    const key = `${sheetName}${color}`;
    const here = () => {
      Object.assign(d, { key, large });
      show(d);
    };
    if (painted.has(key)) return here();
    void load().then((img) => {
      if (d.large && !large) return;
      if (!painted.has(key)) painted.set(key, paint(img, color));
      here();
    }, () => {});
  };
  const file = portraitFile(name, skin);
  if (isLarge(name, size)) use(true, `large ${file}`, () => largeSheet(name, skin));
  if (!d.large) use(false, file, () => sheet(file));
  return c;
}

/** A soldier in the menus, painted in a quieter shade of this player color, as in the HUD. */
export const portrait = (type: UnitType, color: string, size: number): HTMLCanvasElement => picture(UNITS[type], calm(color), size);
