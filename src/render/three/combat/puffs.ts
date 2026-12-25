import { FX } from './style';
import {
  BufferAttribute, Color, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor,
  OneMinusSrcAlphaFactor, ShaderMaterial, type Texture,
} from 'three';

/** Which simulated flipbook a puff plays. */
export const SHEET = { Blast: 0, Puff: 1, Flash: 2 } as const;

export interface PuffSpec {
  sheet: number;
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  drag?: number; // share of speed lost per second, as an exponential rate
  lift?: number; // upward acceleration
  life: number;
  delay?: number;
  size: number; // diameter at birth
  grow?: number; // diameter added over the whole life, fastest at the start
  turn?: number; // screen rotation, radians
  spin?: number;
  from?: number; // first and last flipbook frame as a share of the sheet
  to?: number;
  alpha?: number;
  fadeIn?: number; // share of life
  color: readonly [number, number, number];
  /** Color at the end of its life, for smoke that starts as soot and thins to grey. */
  fadeTo?: readonly [number, number, number];
  heat?: number;
  /** Length along its own axis, 0 to 1: shortens a flash that points toward the camera. */
  stretch?: number;
  /** A point it stays attached to while it lives, such as a recoiling muzzle. */
  anchor?: { x: number; y: number; z: number } | null;
}

interface Puff extends Required<PuffSpec> {
  age: number;
  live: boolean;
}

const MAX = 900;

/**
 * Lit smoke and fire. Every puff is a camera-facing quad playing one of three fluid-simulated flipbooks,
 * blended between frames. Fire adds light and smoke covers, both in the same draw call.
 */
export class PuffLayer {
  readonly mesh: Mesh;
  private pool: Puff[] = [];
  private order: Puff[] = [];
  private pos = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private anim = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private shape = new InstancedBufferAttribute(new Float32Array(MAX), 1).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private col = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  readonly wind = { x: 0.32, z: -0.16 };

  constructor(sheets: { blast: Texture; puff: Texture; flash: Texture }) {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    g.setAttribute('iPos', this.pos);
    g.setAttribute('iAnim', this.anim);
    g.setAttribute('iCol', this.col);
    g.setAttribute('iStretch', this.shape);
    g.instanceCount = 0;
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      uniforms: {
        uBlast: { value: sheets.blast },
        uPuff: { value: sheets.puff },
        uFlash: { value: sheets.flash },
        uSmooth: { value: 1 },
        uKey: { value: new Color(FX.smokeLight.key).multiplyScalar(FX.smokeLight.keyPower) },
        uSky: { value: new Color(FX.smokeLight.sky).multiplyScalar(FX.smokeLight.skyPower) },
      },
      vertexShader: /* glsl */ `
        attribute vec4 iPos;
        attribute vec4 iAnim; // frame, rotation, sheet, alpha
        attribute vec4 iCol;
        attribute float iStretch;
        varying vec2 vUv;
        varying vec3 vAnim;
        varying vec4 vCol;
        varying float vLit;
        void main() {
          float c = cos(iAnim.y), s = sin(iAnim.y);
          vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
          mv.xy += mat2(c, s, -s, c) * (position.xy * vec2(iStretch, 1.0)) * iPos.w * 0.5;
          mv.z += iPos.w * 0.30;
          gl_Position = projectionMatrix * mv;
          vUv = vec2(position.x, -position.y) * 0.5 + 0.5;
          vAnim = vec3(iAnim.x, iAnim.z, iAnim.w);
          vCol = iCol;
          vLit = 1.0 + ${FX.smokeLight.side.toFixed(3)} * dot(mat2(c, s, -s, c) * position.xy, vec2(${FX.smokeLight.from.map((v) => v.toFixed(3)).join(', ')}));
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uBlast;
        uniform sampler2D uPuff;
        uniform sampler2D uFlash;
        uniform float uSmooth;
        uniform vec3 uKey;
        uniform vec3 uSky;
        varying vec2 vUv;
        varying vec3 vAnim;
        varying vec4 vCol;
        varying float vLit;
        vec4 frame(float f) {
          vec2 cell = vec2(mod(f, 8.0), floor(f / 8.0));
          vec2 uv = (cell + clamp(vUv, 0.01, 0.99)) / 8.0;
          vec2 dx = dFdx(vUv) / 8.0, dy = dFdy(vUv) / 8.0;
          return vAnim.y < 0.5 ? textureGrad(uBlast, uv, dx, dy) : vAnim.y < 1.5 ? textureGrad(uPuff, uv, dx, dy) : textureGrad(uFlash, uv, dx, dy);
        }
        vec3 fire(float h) {
          // from dull red through orange to a pale yellow core
          return vec3(0.62, 0.055, 0.006) * smoothstep(0.03, 0.30, h)
               + vec3(1.0, 0.27, 0.025) * smoothstep(0.28, 0.66, h) * 1.35
               + vec3(1.0, 0.62, 0.22) * smoothstep(0.68, 1.02, h) * 2.6;
        }
        void main() {
          float f = clamp(vAnim.x, 0.0, 63.0);
          float a = floor(f);
          vec4 t;
          if (uSmooth > 0.5) t = mix(frame(a), frame(min(a + 1.0, 63.0)), f - a);
          else t = frame(floor(f + 0.5));
          float cover = t.a * vAnim.z;
          if (cover < 0.004) discard;
          vec3 smoke = vCol.rgb * (uKey * t.r * max(vLit, 0.0) + uSky * t.b);
          // the outside of a fireball cools first: lit faces turn to soot while the folds still glow
          float h = t.g * vCol.a;
          if (vAnim.y < 0.5) h *= mix(1.22, 0.62, smoothstep(0.35, 0.95, t.r)) * mix(0.35, 1.0, smoothstep(0.15, 0.8, t.a));
          vec3 hot = fire(h);
          gl_FragColor = vec4(smoke * (1.0 - 0.75 * smoothstep(0.08, 0.5, h)) + hot, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * cover, cover);
        }`,
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false;
  }

  /** Off, it shows one picture of the animation at a time, for half the texture reads. */
  set smooth(on: boolean) {
    (this.mesh.material as ShaderMaterial).uniforms.uSmooth.value = on ? 1 : 0;
  }

  spawn(s: PuffSpec): void {
    let p = this.pool.pop();
    if (!p) {
      if (this.order.length >= MAX) return;
      p = {} as Puff;
    }
    p.sheet = s.sheet; p.x = s.x; p.y = s.y; p.z = s.z;
    p.vx = s.vx ?? 0; p.vy = s.vy ?? 0; p.vz = s.vz ?? 0;
    p.drag = s.drag ?? 1.5; p.lift = s.lift ?? 0;
    p.life = s.life; p.delay = s.delay ?? 0;
    p.size = s.size; p.grow = s.grow ?? 0;
    p.turn = s.turn ?? 0; p.spin = s.spin ?? 0;
    p.from = s.from ?? 0; p.to = s.to ?? 1;
    p.alpha = s.alpha ?? 1; p.fadeIn = s.fadeIn ?? 0;
    p.color = s.color; p.fadeTo = s.fadeTo ?? s.color; p.heat = s.heat ?? 0;
    p.stretch = s.stretch ?? 1; p.anchor = s.anchor ?? null;
    p.age = -p.delay;
    p.live = true;
    this.order.push(p);
  }

  clear(): void {
    this.pool.push(...this.order);
    this.order.length = 0;
  }

  get count(): number {
    return this.order.length;
  }

  update(dt: number): void {
    let w = 0;
    for (const p of this.order) {
      p.age += dt;
      if (p.age >= p.life) {
        this.pool.push(p);
        continue;
      }
      this.order[w++] = p;
      if (p.age <= 0) continue;
      if (p.anchor) {
        p.x = p.anchor.x; p.y = p.anchor.y; p.z = p.anchor.z;
        continue;
      }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vz *= k;
      p.vy = p.vy * k + p.lift * dt;
      const drift = Math.min(1, p.age) * Math.min(1, p.y * 0.6 + 0.2);
      p.x += (p.vx + this.wind.x * drift) * dt;
      p.y = Math.max(0.02, p.y + p.vy * dt);
      p.z += (p.vz + this.wind.z * drift) * dt;
      p.turn += p.spin * dt;
    }
    this.order.length = w;
  }

  upload(visible: (x: number, z: number) => boolean): void {
    // far puffs first: nearer the bottom of the screen and higher up is closer to the camera
    this.order.sort((a, b) => a.z * 0.5 + a.y * 0.87 - (b.z * 0.5 + b.y * 0.87));
    const P = this.pos.array as Float32Array;
    const A = this.anim.array as Float32Array;
    const C = this.col.array as Float32Array;
    const T = this.shape.array as Float32Array;
    let n = 0;
    for (const p of this.order) {
      if (p.age < 0 || n >= MAX || !visible(p.x, p.z)) continue;
      const k = p.age / p.life;
      const o = n * 4;
      P[o] = p.x; P[o + 1] = p.y; P[o + 2] = p.z;
      P[o + 3] = p.size + p.grow * (1 - (1 - k) ** 2.4);
      A[o] = (p.from + (p.to - p.from) * k) * 63;
      A[o + 1] = p.turn; A[o + 2] = p.sheet;
      A[o + 3] = p.alpha * (p.fadeIn > 0 ? Math.min(1, k / p.fadeIn) : 1) * Math.min(1, (1 - k) / 0.35);
      for (let i = 0; i < 3; i++) C[o + i] = p.color[i] + (p.fadeTo[i] - p.color[i]) * k;
      C[o + 3] = p.heat;
      T[n] = p.stretch;
      n++;
    }
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = n;
    this.mesh.visible = n > 0;
    for (const a of [this.pos, this.anim, this.col, this.shape]) {
      a.clearUpdateRanges();
      if (n) {
        a.addUpdateRange(0, n * a.itemSize);
        a.needsUpdate = true;
      }
    }
  }
}
