import {
  BufferAttribute, BufferGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3,
} from 'three';

interface Info { n: number; t: number; s: number; i32: boolean; p: number; nn: number; c: number; m: number; i: number }

/** Reads the pieces written by bunker.py. */
export async function loadKit(): Promise<Map<string, BufferGeometry>> {
  const url = (f: string) => new URL(`../assets/${f}`, import.meta.url).href;
  const [meta, bin] = await Promise.all([
    fetch(url('kit.json')).then((r) => r.json() as Promise<Record<string, Info>>),
    fetch(url('kit.bin')).then((r) => r.arrayBuffer()),
  ]);
  const out = new Map<string, BufferGeometry>();
  for (const [key, m] of Object.entries(meta)) {
    const g = new BufferGeometry();
    const q = new Int16Array(bin, m.p, m.n * 4);
    const nq = new Int8Array(bin, m.nn, m.n * 4);
    const pos = new Float32Array(m.n * 3);
    const nor = new Float32Array(m.n * 3);
    for (let i = 0; i < m.n; i++) {
      for (let k = 0; k < 3; k++) {
        pos[i * 3 + k] = (q[i * 4 + k] / 32767) * m.s;
        nor[i * 3 + k] = nq[i * 4 + k] / 127;
      }
    }
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('normal', new BufferAttribute(nor, 3));
    g.setAttribute('aTint', new BufferAttribute(new Uint8Array(bin, m.c, m.n * 4), 4, true));
    g.setAttribute('aMat', new BufferAttribute(new Uint8Array(bin, m.m, m.n * 4), 4, true));
    g.setIndex(new BufferAttribute(m.i32 ? new Uint32Array(bin, m.i, m.t) : new Uint16Array(bin, m.i, m.t), 1));
    out.set(key, g);
  }
  return out;
}

export function kitMaterial(): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ roughness: 0.55, metalness: 0.15 });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aTint; attribute vec4 aMat; attribute vec3 iCol; varying vec4 vTint; varying vec4 vMat; varying vec3 vCol;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint = aTint; vMat = aMat; vCol = iCol;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vTint; varying vec4 vMat; varying vec3 vCol;')
      .replace('#include <map_fragment>', `
        vec3 paint = vTint.rgb * vTint.rgb;
        paint = mix(paint, vCol * (0.22 + 0.38 * paint), vMat.y);
        float ao = vTint.a;
        diffuseColor.rgb = paint * mix(0.45, 1.0, ao);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += mix(vTint.rgb * vTint.rgb, vCol, vMat.y) * vMat.z * 0.9;')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao;');
  };
  return mat;
}

const UP = new Vector3(0, 1, 0);

/** Copies of one piece in one draw call. */
export class Pieces {
  readonly mesh: InstancedMesh;
  private col: InstancedBufferAttribute;
  private n = 0;
  constructor(g: BufferGeometry, mat: MeshStandardMaterial, cap: number) {
    this.mesh = new InstancedMesh(g, mat, cap);
    this.col = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    g.setAttribute('iCol', this.col);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  clear(): void {
    this.n = this.mesh.count = 0;
  }

  /** yaw 0 leaves the front facing south (+z); positive turns it toward west, like a compass. */
  add(x: number, y: number, z: number, yaw: number, s: number, col: readonly number[]): void {
    this.mesh.setMatrixAt(this.n, new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, -yaw), new Vector3(s, s, s)));
    this.col.setXYZ(this.n, col[0], col[1], col[2]);
    this.n++;
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = this.col.needsUpdate = true;
  }
}
