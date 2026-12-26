import { MeshoptEncoder } from 'meshoptimizer';

/**
 * Packs a .glb for download with EXT_meshopt_compression: about a third of the size, and three.js unpacks it
 * in milliseconds. Runs on the build's copy only, so the files in public/ stay as Blender wrote them.
 *
 * Node names, extras and transforms are kept, and every number stays a 32-bit float, because the unit and Howitzer
 * loaders read the raw arrays. Shape data is rounded to the bits below; animations are kept exactly.
 */
const BITS: Record<string, number> = { POSITION: 15, NORMAL: 10, TEXCOORD_0: 14 };

const MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const FLOAT = 5126;
const USHORT = 5123;
const UINT = 5125;
const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

interface Accessor { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string }
interface View { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number; extensions?: unknown }
interface Primitive { attributes: Record<string, number>; indices: number; mode?: number }
interface Gltf {
  accessors: Accessor[]; bufferViews: View[]; buffers: Array<{ byteLength: number; extensions?: unknown }>;
  meshes: Array<{ primitives: Primitive[] }>; extensionsUsed?: string[]; extensionsRequired?: string[];
}

const pad4 = (n: number) => (n + 3) & ~3;

export async function packModel(file: Uint8Array): Promise<Uint8Array> {
  await MeshoptEncoder.ready;
  const glb = new Uint8Array(file); // a real copy: slices of a Node Buffer would share its memory
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (dv.getUint32(0, true) !== MAGIC) throw new Error('not a .glb file');
  const jsonLength = dv.getUint32(12, true);
  const g = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength))) as Gltf;
  const bin = glb.subarray(28 + jsonLength);

  /** Bytes of an accessor, copied so they are aligned and tightly packed. */
  const read = (i: number): Uint8Array => {
    const a = g.accessors[i];
    const v = g.bufferViews[a.bufferView];
    const bytes = SIZE[a.type] * (a.componentType === USHORT ? 2 : 4);
    if (![FLOAT, USHORT, UINT].includes(a.componentType) || (v.byteStride && v.byteStride !== bytes)) throw new Error(`accessor ${i}: layout not supported`);
    const from = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return bin.slice(from, from + a.count * bytes);
  };

  const views: View[] = [];
  const chunks: Uint8Array[] = [];
  let packed = 0;
  let plain = 0;
  const done = new Set<number>();
  const put = (i: number, raw: Uint8Array, mode: 'ATTRIBUTES' | 'TRIANGLES', bits = 0) => {
    const a = g.accessors[i];
    const stride = raw.byteLength / a.count;
    const src = bits ? MeshoptEncoder.encodeFilterExp(new Float32Array(raw.buffer), a.count, stride, bits) : raw;
    const data = MeshoptEncoder.encodeGltfBuffer(src, a.count, stride, mode, 0);
    views.push({
      buffer: 1, byteOffset: plain, byteLength: raw.byteLength, ...(mode === 'ATTRIBUTES' ? { byteStride: stride } : {}),
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: packed, byteLength: data.byteLength, byteStride: stride, count: a.count, mode, ...(bits ? { filter: 'EXPONENTIAL' } : {}) } },
    });
    chunks.push(data);
    packed += pad4(data.byteLength);
    plain += pad4(raw.byteLength);
    a.bufferView = views.length - 1;
    delete a.byteOffset;
    done.add(i);
  };

  const given = g.accessors.map((a) => ({ ...a }));
  /** Blender writes data that two meshes have in common only once. Here each mesh gets a copy, because each is put in an order of its own. */
  const own = (i: number): number => (done.has(i) ? g.accessors.push({ ...given[i] }) - 1 : i);

  for (const p of g.meshes.flatMap((m) => m.primitives)) {
    if ((p.mode ?? 4) !== 4 || p.indices === undefined) throw new Error('only triangle meshes are supported');
    p.indices = own(p.indices);
    for (const name in p.attributes) p.attributes[name] = own(p.attributes[name]);
    const attributes = Object.entries(p.attributes);
    const ia = g.accessors[p.indices];
    const raw = read(p.indices);
    const wide = new Uint32Array(ia.componentType === USHORT ? new Uint16Array(raw.buffer) : new Uint32Array(raw.buffer));
    const count = g.accessors[attributes[0][1]].count;
    // puts neighbors next to each other, which packs better and draws faster; rewrites `wide` in place
    const [order, used] = MeshoptEncoder.reorderMesh(wide, true, true);
    const sources = attributes.map(([name, i]) => ({ name, i, raw: read(i) }));
    for (const { name, i, raw: from } of sources) {
      const stride = from.byteLength / count;
      const to = new Uint8Array(used * stride);
      for (let k = 0; k < order.length; k++) if (order[k] !== 0xffffffff) to.set(from.subarray(k * stride, (k + 1) * stride), order[k] * stride);
      g.accessors[i].count = used;
      put(i, to, 'ATTRIBUTES', BITS[name] ?? 0);
    }
    const index = ia.componentType === USHORT ? new Uint16Array(wide) : wide;
    put(p.indices, new Uint8Array(index.buffer, index.byteOffset, index.byteLength), 'TRIANGLES');
  }
  g.accessors.forEach((_, i) => {
    if (!done.has(i)) put(i, read(i), 'ATTRIBUTES');
  });

  g.bufferViews = views;
  g.buffers = [{ byteLength: packed }, { byteLength: plain, extensions: { EXT_meshopt_compression: { fallback: true } } }];
  for (const k of ['extensionsUsed', 'extensionsRequired'] as const) g[k] = [...(g[k] ?? []), 'EXT_meshopt_compression'];

  const text = new TextEncoder().encode(JSON.stringify(g));
  const textLength = pad4(text.byteLength);
  const out = new Uint8Array(28 + textLength + packed);
  const o = new DataView(out.buffer);
  o.setUint32(0, MAGIC, true);
  o.setUint32(4, 2, true);
  o.setUint32(8, out.byteLength, true);
  o.setUint32(12, textLength, true);
  o.setUint32(16, JSON_CHUNK, true);
  out.fill(0x20, 20, 20 + textLength);
  out.set(text, 20);
  o.setUint32(20 + textLength, packed, true);
  o.setUint32(24 + textLength, BIN_CHUNK, true);
  let at = 28 + textLength;
  for (const c of chunks) {
    out.set(c, at);
    at += pad4(c.byteLength);
  }
  return out;
}
