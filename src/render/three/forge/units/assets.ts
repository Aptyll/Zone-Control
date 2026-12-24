import {
  BufferGeometry, DataTexture, FloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, NoColorSpace,
  RGBAFormat, SRGBColorSpace, Texture, TextureLoader,
} from 'three';
import { forgeUrl, modelLoader } from '../files';
import { FORGE_UNITS } from './style';

export interface Clip {
  start: number;
  frames: number;
  loop: boolean;
}

export interface UnitMeta {
  bones: number;
  frames: number;
  fps: number;
  clips: Record<'idle' | 'run' | 'fire' | 'death', Clip>;
  /** Positions of named points (muzzle, thrusters) for every frame, in model space. */
  sockets: Record<string, Array<[number, number, number]>>;
  stride: number;
  height: number;
  tris: number[];
}

export interface TextureSet {
  albedo: Texture;
  mask: Texture;
  normal: Texture;
}

export interface UnitAsset {
  meta: UnitMeta;
  lods: BufferGeometry[];
  /** Texture set per level of detail. Levels 1 and 2 share one. */
  maps: TextureSet[];
  bones: DataTexture;
}

const url = (file: string) => forgeUrl(`units/${file}`);

/** Files a match waits for: how many were asked for and how many are here. */
export const waitingFor = { asked: 0, here: 0 };

function essential<T>(file: Promise<T>): Promise<T> {
  waitingFor.asked++;
  return file.then((v) => {
    waitingFor.here++;
    return v;
  });
}

async function texture(loader: TextureLoader, file: string, srgb: boolean): Promise<Texture> {
  const t = await loader.loadAsync(url(file));
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.flipY = false; // glTF texture coordinates
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 4;
  return t;
}

async function get(file: string): Promise<Response> {
  const r = await fetch(url(file));
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  return r;
}

function loadMaps(name: string, lod: number): Promise<TextureSet> {
  const tl = new TextureLoader();
  return Promise.all([texture(tl, `${name}_${lod}_a.webp`, true), texture(tl, `${name}_${lod}_m.webp`, false), texture(tl, `${name}_${lod}_n.webp`, false)])
    .then(([albedo, mask, normal]) => ({ albedo, mask, normal }));
}

/** Swaps the close-up textures in. Until then the close-up model wears the smaller ones from `loadUnit`. */
export async function loadDetail(type: number, asset: UnitAsset): Promise<void> {
  const sharp = await loadMaps(FORGE_UNITS.files[type], 0);
  for (const k of ['albedo', 'mask', 'normal'] as const) {
    const t = asset.maps[0][k];
    t.dispose(); // the size changes, so the old copy on the graphics card has to go
    t.source = sharp[k].source;
    t.needsUpdate = true;
  }
}

/** Loads what a unit needs to be drawn well at play zoom. */
export async function loadUnit(type: number): Promise<UnitAsset> {
  const name = FORGE_UNITS.files[type];
  const [meta, bin, gltf, m1] = await Promise.all([
    essential(get(`${name}.json`).then((r) => r.json() as Promise<UnitMeta>)),
    essential(get(`${name}.bin`).then((r) => r.arrayBuffer())),
    essential(modelLoader().loadAsync(url(`${name}.glb`))),
    essential(loadMaps(name, 1)),
  ]);
  const lods: BufferGeometry[] = [];
  gltf.scene.traverse((o) => {
    if (o instanceof Mesh) lods[Number(o.name.slice(3))] = o.geometry;
  });
  if (lods.length !== 3) throw new Error(`${name}: expected 3 levels of detail, got ${lods.length}`);
  // one row per frame, three texels (matrix rows) per bone
  const bones = new DataTexture(new Float32Array(bin), meta.bones * 3, meta.frames, RGBAFormat, FloatType);
  bones.minFilter = bones.magFilter = NearestFilter;
  bones.generateMipmaps = false;
  bones.needsUpdate = true;
  const m0 = { albedo: m1.albedo.clone(), mask: m1.mask.clone(), normal: m1.normal.clone() };
  return { meta, lods, maps: [m0, m1, m1], bones };
}
