import {
  DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, ClampToEdgeWrapping,
  SRGBColorSpace, Texture, TextureLoader, UnsignedByteType, RGBAFormat, type ColorSpace,
} from 'three';

const base = `${import.meta.env.BASE_URL}forge/map/`;

export const assetUrl = (name: string) => base + name;

/** Loads a vertical strip of square images as a texture array, one layer per square. */
export async function loadLayers(name: string, srgb: boolean, repeat: boolean, anisotropy: number): Promise<DataArrayTexture> {
  const img = new Image();
  img.src = assetUrl(name);
  await img.decode();
  const n = img.width;
  const layers = Math.round(img.height / n);
  const data = new Uint8Array(n * n * 4 * layers);
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  for (let i = 0; i < layers; i++) {
    ctx.drawImage(img, 0, i * n, n, n, 0, 0, n, n);
    data.set(ctx.getImageData(0, 0, n, n).data, i * n * n * 4);
  }
  const t = new DataArrayTexture(data, n, n, layers);
  t.format = RGBAFormat;
  t.type = UnsignedByteType;
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.wrapS = t.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

export async function loadMap(name: string, space: ColorSpace, repeat: boolean): Promise<Texture> {
  const t = await new TextureLoader().loadAsync(assetUrl(name));
  t.colorSpace = space;
  t.flipY = false; // row 0 stays at v = 0, which is north
  t.wrapS = t.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  t.anisotropy = 4;
  return t;
}

/** One placed thing: x, y, z, scale, yaw, variant, random 0..1. */
export type Spot = [number, number, number, number, number, number, number];

export interface Layout {
  origin: number;
  span: number;
  /** Terrain grid line positions, the same for x and z. */
  lines: number[];
  water: number;
  trees: Spot[];
  boulders: Spot[];
  cliffs: Spot[];
  tufts: Spot[];
}
