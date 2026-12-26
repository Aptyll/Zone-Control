import {
  BufferAttribute, BufferGeometry, DataTexture, FloatType, NearestFilter, NoColorSpace, Quaternion, RGBAFormat, SRGBColorSpace,
  Texture, TextureLoader, Vector3, type Mesh, type Object3D,
} from 'three';
import { forgeUrl, modelLoader } from '../files';
import type { SpecialName } from '../skins/specials';

/** How a part is driven on top of the deploy animation. Matches `kind` in art/forge/siege-tank/model.py. */
const KIND: Record<string, number> = { hull: 0, turret: 1, elev: 2, barrel: 3, wheel: 4, drum: 5 };

export interface HowitzerAsset {
  /** One merged mesh per detail level. `aPart` holds part index, kind and glow. */
  lods: BufferGeometry[];
  /** Two texels per part and frame: rotation, then position. */
  pose: DataTexture;
  frames: number;
  parts: number;
  cradle: number;
  color: Texture;
  orm: Texture;
  normal: Texture;
  /** Muzzle in turret space (pivot at the origin) at every frame, for effects: x forward, y up. */
  muzzle: Array<[number, number]>;
  trunnion: Array<[number, number]>;
  elevation: number[];
}

const url = (file: string) => forgeUrl(`siege-tank/${file}`);

function texture(loader: TextureLoader, name: string, srgb: boolean): Promise<Texture> {
  return loader.loadAsync(url(`${name}.webp`)).then((t) => {
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    t.flipY = false;
    t.anisotropy = 4;
    t.premultiplyAlpha = false;
    return t;
  });
}

/** Loads one of the simulated smoke flipbooks. */
export function loadFlipbook(name: 'blast' | 'puff' | 'flash'): Promise<Texture> {
  return texture(new TextureLoader(), name, false).then((t) => {
    t.generateMipmaps = true;
    return t;
  });
}

/** Scorch marks, tyre prints and cracks, see art/forge/siege-tank/ground.py. */
export function loadGroundMarks(): Promise<Texture> {
  return texture(new TextureLoader(), 'ground', false);
}

function merge(nodes: Object3D[], level: number, order: Map<string, number>): BufferGeometry {
  const meshes: Array<{ mesh: Mesh; part: number; kind: number }> = [];
  for (const n of nodes) {
    const mesh = level === 0 ? (n as Mesh) : (n.children.find((c) => c.name.endsWith(`__${level}`)) as Mesh | undefined);
    if (mesh?.geometry) meshes.push({ mesh, part: order.get(n.name)!, kind: KIND[String(n.userData.kind)] ?? 0 });
  }
  let nv = 0;
  let ni = 0;
  for (const { mesh } of meshes) {
    nv += mesh.geometry.getAttribute('position').count;
    ni += mesh.geometry.index!.count;
  }
  const pos = new Float32Array(nv * 3);
  const nor = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2);
  const part = new Float32Array(nv * 3);
  const idx = new Uint32Array(ni);
  let v = 0;
  let i = 0;
  for (const { mesh, part: p, kind } of meshes) {
    const g = mesh.geometry;
    const count = g.getAttribute('position').count;
    pos.set(g.getAttribute('position').array as Float32Array, v * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, v * 3);
    uv.set(g.getAttribute('uv').array as Float32Array, v * 2);
    const glow = g.getAttribute('uv1');
    for (let k = 0; k < count; k++) {
      part[(v + k) * 3] = p;
      part[(v + k) * 3 + 1] = kind;
      part[(v + k) * 3 + 2] = glow ? glow.getX(k) : 0;
    }
    const src = g.index!.array;
    for (let k = 0; k < src.length; k++) idx[i + k] = src[k] + v;
    v += count;
    i += src.length;
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(pos, 3));
  out.setAttribute('normal', new BufferAttribute(nor, 3));
  out.setAttribute('uv', new BufferAttribute(uv, 2));
  out.setAttribute('aPart', new BufferAttribute(part, 3));
  out.setIndex(new BufferAttribute(idx, 1));
  return out;
}

/** Loads the Howitzer, or that of a special skin, and flattens it so any number of them, each in its own pose, is one draw call. */
export async function loadHowitzer(turretX: number, special?: SpecialName): Promise<HowitzerAsset> {
  const tex = new TextureLoader();
  const maps = special ? `${special}_` : '';
  const [gltf, color, orm, normal] = await Promise.all([
    modelLoader().loadAsync(url(`${special ?? 'howitzer'}.glb`)), texture(tex, `${maps}color`, true), texture(tex, `${maps}orm`, false), texture(tex, `${maps}normal`, false),
  ]);
  const nodes: Object3D[] = [];
  gltf.scene.traverse((o) => {
    if (o.userData.kind !== undefined && !o.name.includes('__')) nodes.push(o);
  });
  const order = new Map(nodes.map((n, i) => [n.name, i]));
  // Blender writes one clip per part; together they are the deploy animation
  const tracks = gltf.animations.flatMap((c) => c.tracks);
  let frames = 0;
  for (const t of tracks) frames = Math.max(frames, t.times.length);
  const data = new Float32Array(frames * nodes.length * 2 * 4);
  const put = (name: string, slot: number, values: ArrayLike<number>, size: number, count: number) => {
    const p = order.get(name);
    if (p === undefined) return;
    for (let f = 0; f < frames; f++) {
      const s = Math.min(f, count - 1) * size;
      const o = (p * 2 + slot) * frames * 4 + f * 4;
      for (let k = 0; k < size; k++) data[o + k] = values[s + k];
    }
  };
  for (const n of nodes) {
    put(n.name, 0, n.quaternion.toArray(), 4, 1);
    put(n.name, 1, n.position.toArray(), 3, 1);
  }
  for (const t of tracks) {
    const dot = t.name.lastIndexOf('.');
    const name = t.name.slice(0, dot);
    if (t.name.endsWith('quaternion')) put(name, 0, t.values, 4, t.times.length);
    else if (t.name.endsWith('position')) put(name, 1, t.values, 3, t.times.length);
  }
  const pose = new DataTexture(data, frames, nodes.length * 2, RGBAFormat, FloatType);
  pose.minFilter = pose.magFilter = NearestFilter;
  pose.needsUpdate = true;

  const lods = [0, 1, 2].map((l) => merge(nodes, l, order));

  // where the barrel ends, from the model itself, so flashes and shells always leave the real muzzle
  const inner = nodes.find((n) => n.name === 'inner') as Mesh;
  const cradle = order.get('cradle')!;
  let tip = 0;
  const p0 = inner.geometry.getAttribute('position');
  for (let k = 0; k < p0.count; k++) tip = Math.max(tip, p0.getX(k));
  const at = (part: number, f: number, v: Vector3) => {
    const q = new Quaternion().fromArray(data, part * 2 * frames * 4 + f * 4);
    const o = (part * 2 + 1) * frames * 4 + f * 4;
    return v.applyQuaternion(q).add(new Vector3(data[o], data[o + 1], data[o + 2]));
  };
  const muzzle: Array<[number, number]> = [];
  const trunnion: Array<[number, number]> = [];
  const elevation: number[] = [];
  for (let f = 0; f < frames; f++) {
    const m = at(order.get('inner')!, f, new Vector3(tip, 0, 0));
    const t = at(cradle, f, new Vector3());
    muzzle.push([m.x - turretX, m.y]);
    trunnion.push([t.x - turretX, t.y]);
    elevation.push(Math.atan2(m.y - t.y, m.x - t.x));
  }
  return { lods, pose, frames, parts: nodes.length, cradle, color, orm, normal, muzzle, trunnion, elevation };
}
