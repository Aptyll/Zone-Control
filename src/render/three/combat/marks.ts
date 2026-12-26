import {
  BufferAttribute, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, type Texture,
} from 'three';
import { FX } from './style';

const M = FX.marks;

export const MARK = { ScorchA: 0, ScorchB: 1, Track: 2, Crack: 3, ScorchC: 4, ScorchD: 5 } as const;

export interface Mark {
  kind: number;
  x: number;
  z: number;
  hx: number; // half length along its own axis
  hz: number;
  rot: number;
  born: number;
  seconds: number;
  fade: number;
  alpha: number;
  heat: number; // seconds the embers glow
  rise?: number; // seconds to appear
}

/** Scorch marks, spade cracks and tyre tracks painted on the ground. A ring buffer: old marks make room for new ones. */
export class MarkLayer {
  readonly mesh: Mesh;
  private marks: Mark[] = [];
  private next = 0;
  private a: InstancedBufferAttribute;
  private b: InstancedBufferAttribute;

  constructor(atlas: Texture, private readonly capacity: number) {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, -1, 1, 0, -1, -1, 0, 1, 1, 0, 1]), 3));
    g.setIndex([0, 2, 1, 1, 2, 3]);
    this.a = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.b = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('iPlace', this.a);
    g.setAttribute('iMark', this.b);
    g.instanceCount = 0;
    const mat = new ShaderMaterial({
      transparent: true,
      side: DoubleSide, // mirrored marks have a negative width, which turns the quad over
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      uniforms: { uAtlas: { value: atlas } },
      vertexShader: /* glsl */ `
        attribute vec4 iPlace; // x, z, half length, half width
        attribute vec4 iMark;  // kind, rotation, alpha, heat
        varying vec2 vUv;
        varying vec4 vMark;
        void main() {
          float c = cos(iMark.y), s = sin(iMark.y);
          vec2 q = position.xz * iPlace.zw;
          vec3 p = vec3(iPlace.x + c * q.x - s * q.y, 0.03, iPlace.y + s * q.x + c * q.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          vUv = position.xz * 0.496 + 0.5;
          vMark = iMark;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uAtlas;
        varying vec2 vUv;
        varying vec4 vMark;
        void main() {
          vec2 cell = vec2(mod(vMark.x, 2.0), floor(vMark.x / 2.0));
          vec3 t = texture2D(uAtlas, (cell + vUv) / vec2(2.0, 3.0)).rgb;
          float a = max(t.r * ${M.cover[0].toFixed(3)}, t.b * ${M.cover[1].toFixed(3)}) * vMark.z;
          vec3 c = mix(vec3(${M.soot.join()}), vec3(${M.ash.join()}), t.b);
          float hot = t.g * vMark.w;
          c += vec3(1.0, 0.22, 0.03) * hot * 2.4 + vec3(1.0, 0.6, 0.2) * hot * hot * 1.4;
          a = max(a, hot * 0.9);
          if (a < 0.004) discard;
          gl_FragColor = vec4(c, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false;
  }

  add(m: Mark): void {
    if (this.marks.length < this.capacity) this.marks.push(m);
    else {
      this.marks[this.next] = m;
      this.next = (this.next + 1) % this.capacity;
    }
  }

  clear(): void {
    this.marks.length = 0;
    this.next = 0;
  }

  upload(now: number, visible: (x: number, z: number) => boolean): void {
    const A = this.a.array as Float32Array;
    const B = this.b.array as Float32Array;
    let n = 0;
    for (const m of this.marks) {
      const age = now - m.born;
      if (age < 0 || age > m.seconds || !visible(m.x, m.z)) continue;
      const o = n * 4;
      A[o] = m.x; A[o + 1] = m.z; A[o + 2] = m.hx; A[o + 3] = m.hz;
      B[o] = m.kind; B[o + 1] = m.rot;
      B[o + 2] = m.alpha * Math.min(1, age / (m.rise ?? 0.05)) * Math.min(1, (m.seconds - age) / m.fade);
      B[o + 3] = m.heat > 0 ? Math.max(0, 1 - age / m.heat) ** 1.6 : 0;
      n++;
    }
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = n;
    this.mesh.visible = n > 0;
    for (const a of [this.a, this.b]) {
      a.clearUpdateRanges();
      if (n) {
        a.addUpdateRange(0, n * 4);
        a.needsUpdate = true;
      }
    }
  }
}
