import { readFileSync, readdirSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { Mesh, Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { packModel } from '../tools/pack-models';

const open = async (b: Uint8Array) => (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(new Uint8Array(b).buffer, '')) as { scene: Object3D; animations: Array<{ tracks: Array<{ name: string; values: ArrayLike<number> }> }> };

/** Triangle corner count, and an average of one attribute weighted by where each corner is. Does not depend on vertex order. */
function summary(m: Mesh, name: string): [number, number] {
  const a = m.geometry.getAttribute(name);
  const p = m.geometry.getAttribute('position');
  const idx = m.geometry.index!.array;
  let sum = 0;
  for (const k of idx) for (let c = 0; c < a.itemSize; c++) sum += a.array[k * a.itemSize + c] * (1 + p.array[k * 3] + 2 * p.array[k * 3 + 1] + 3 * p.array[k * 3 + 2]);
  return [idx.length, sum / idx.length];
}

/** Every model there is, because one that cannot be packed stops the build. */
const models = (readdirSync('public/forge', { recursive: true }) as string[]).filter((file) => file.endsWith('.glb')).sort();

describe('packed models', () => {
  for (const file of models) {
    it(`${file} keeps its shape, names and animation at half the size or less`, async () => {
      const raw = readFileSync(`public/forge/${file}`);
      const packed = await packModel(raw);
      expect(packed.byteLength).toBeLessThan(raw.byteLength / 2);
      const [a, b] = await Promise.all([open(raw), open(packed)]);
      const list = (g: { scene: Object3D }) => {
        const out: Object3D[] = [];
        g.scene.traverse((o) => out.push(o));
        return out;
      };
      const [la, lb] = [list(a), list(b)];
      expect(lb.map((o) => [o.name, o.userData, o.position.toArray(), o.quaternion.toArray()])).toEqual(la.map((o) => [o.name, o.userData, o.position.toArray(), o.quaternion.toArray()]));
      la.forEach((o, i) => {
        const [ma, mb] = [o as Mesh, lb[i] as Mesh];
        if (!ma.isMesh) return;
        for (const name of Object.keys(ma.geometry.attributes)) {
          expect(mb.geometry.getAttribute(name).array).toBeInstanceOf(Float32Array); // the loaders read these directly
          const [ta, tb] = [summary(ma, name), summary(mb, name)];
          expect(tb[0]).toBe(ta[0]);
          expect(Math.abs(tb[1] - ta[1]), `${o.name} ${name}`).toBeLessThan(0.003);
        }
      });
      const tracks = (g: typeof a) => g.animations.flatMap((c) => c.tracks.map((t) => [t.name, Array.from(t.values)]));
      expect(tracks(b)).toEqual(tracks(a));
    });
  }
});
