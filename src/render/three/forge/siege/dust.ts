import {
  BufferAttribute, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial,
} from 'three';

export interface DustSpec {
  x: number;
  z: number;
  radius: number;
  life: number;
  alpha: number;
  color: readonly [number, number, number];
  /** Direction the blast pushed, and how one-sided the dust is (0 even, 1 all forward). */
  yaw?: number;
  bias?: number;
  delay?: number;
}

interface Dust extends DustSpec {
  age: number;
  seed: number;
}

const MAX = 160;

/**
 * Dust skimming outward along the ground: one flat quad per blast with streaming noise, thin at the front edge and
 * torn into streaks, so it never shows the separate puffs a particle ring would.
 */
export class DustLayer {
  readonly mesh: Mesh;
  private list: Dust[] = [];
  private a = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private b = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private c = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;

  constructor() {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, -1, 1, 0, -1, -1, 0, 1, 1, 0, 1]), 3));
    g.setIndex([0, 2, 1, 1, 2, 3]);
    g.setAttribute('iPlace', this.a);
    g.setAttribute('iTime', this.b);
    g.setAttribute('iTint', this.c);
    g.instanceCount = 0;
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 iPlace; // x, z, radius, seed
        attribute vec4 iTime;  // age 0..1, alpha, push x, push z
        attribute vec4 iTint;
        varying vec2 vP;
        varying vec4 vTime;
        varying vec4 vTint;
        varying float vSeed;
        void main() {
          vP = position.xz;
          vTime = iTime;
          vTint = iTint;
          vSeed = iPlace.w;
          gl_Position = projectionMatrix * viewMatrix * vec4(iPlace.x + position.x * iPlace.z, 0.07, iPlace.y + position.z * iPlace.z, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        varying vec4 vTime;
        varying vec4 vTint;
        varying float vSeed;
        float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
        float noise(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
                     mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }
        float fbm(vec3 p) { return noise(p) * 0.52 + noise(p * 2.1 + 7.0) * 0.28 + noise(p * 4.3 + 3.0) * 0.20; }
        float cloud(vec2 p, float k) {
          float r = length(p);
          vec2 d = p / max(r, 0.001);
          // coordinates that travel outward with the dust and stretch it into streaks
          vec3 q = vec3(d * 1.5 + p * 3.4 + vSeed, r * 2.0 - k * 1.7);
          return fbm(q);
        }
        void main() {
          float k = vTime.x;
          float r = length(vP);
          if (r > 1.0) discard;
          float n = cloud(vP, k);
          float front = 0.22 + 0.66 * (1.0 - pow(1.0 - k, 3.2)) + (n - 0.5) * 0.42;
          float a = 1.0 - smoothstep(front - 0.30, front, r);
          a *= mix(1.0, smoothstep(0.0, front * 0.85, r), smoothstep(0.05, 0.45, k)); // the middle clears first
          a *= smoothstep(0.26 + 0.30 * k, 0.56 + 0.26 * k, n);
          vec2 push = vTime.zw;
          float side = length(push);
          if (side > 0.01) a *= mix(1.0, smoothstep(-0.35, 0.85, dot(vP / max(r, 0.001), push / side)), side);
          a *= vTime.y * pow(1.0 - k, 1.25);
          if (a < 0.004) discard;
          float lit = clamp(0.80 + (n - cloud(vP + vec2(-0.05, 0.022), k)) * 3.4, 0.45, 1.35);
          gl_FragColor = vec4(vTint.rgb * lit, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
  }

  add(d: DustSpec): void {
    if (this.list.length >= MAX) this.list.shift();
    this.list.push({ ...d, age: -(d.delay ?? 0), seed: Math.random() * 40 });
  }

  clear(): void {
    this.list.length = 0;
  }

  update(dt: number, visible: (x: number, z: number) => boolean): void {
    const [A, B, C] = [this.a, this.b, this.c].map((q) => q.array as Float32Array);
    let w = 0;
    let n = 0;
    for (const d of this.list) {
      d.age += dt;
      if (d.age >= d.life) continue;
      this.list[w++] = d;
      if (d.age < 0 || !visible(d.x, d.z)) continue;
      const o = n++ * 4;
      A[o] = d.x; A[o + 1] = d.z; A[o + 2] = d.radius; A[o + 3] = d.seed;
      B[o] = d.age / d.life; B[o + 1] = d.alpha;
      B[o + 2] = Math.cos(d.yaw ?? 0) * (d.bias ?? 0); B[o + 3] = Math.sin(d.yaw ?? 0) * (d.bias ?? 0);
      C[o] = d.color[0]; C[o + 1] = d.color[1]; C[o + 2] = d.color[2];
    }
    this.list.length = w;
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = n;
    this.mesh.visible = n > 0;
    for (const q of [this.a, this.b, this.c]) {
      q.clearUpdateRanges();
      if (n) {
        q.addUpdateRange(0, n * 4);
        q.needsUpdate = true;
      }
    }
  }
}
