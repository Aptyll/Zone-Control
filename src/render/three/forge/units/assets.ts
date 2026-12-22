import {
  BufferGeometry, DataTexture, FloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, NoColorSpace,
  RGBAFormat, SRGBColorSpace, Texture, TextureLoader,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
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

const base = `${import.meta.env.BASE_URL}forge/units/`;

async function texture(loader: TextureLoader, file: string, srgb: boolean): Promise<Texture> {
  const t = await loader.loadAsync(base + file);
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.flipY = false; // glTF texture coordinates
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 4;
  return t;
}

async function get(file: string): Promise<Response> {
  const r = await fetch(base + file);
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  return r;
}

export async function loadUnit(type: number): Promise<UnitAsset> {
  const name = FORGE_UNITS.files[type];
  const tl = new TextureLoader();
  const maps = (lod: number) =>
    Promise.all([texture(tl, `${name}_${lod}_a.webp`, true), texture(tl, `${name}_${lod}_m.webp`, false), texture(tl, `${name}_${lod}_n.webp`, false)])
      .then(([albedo, mask, normal]): TextureSet => ({ albedo, mask, normal }));
  const [meta, bin, gltf, m0, m1] = await Promise.all([
    get(`${name}.json`).then((r) => r.json() as Promise<UnitMeta>),
    get(`${name}.bin`).then((r) => r.arrayBuffer()),
    new GLTFLoader().loadAsync(`${base}${name}.glb`),
    maps(0),
    maps(1),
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
  return { meta, lods, maps: [m0, m1, m1], bones };
}
