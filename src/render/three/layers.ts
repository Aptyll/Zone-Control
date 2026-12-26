import {
  AdditiveBlending, BufferAttribute, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedMesh, Mesh, NormalBlending, ShaderMaterial, type BufferGeometry, type Material,
} from 'three';

const colorCache = new Map<string, [number, number, number]>();
const scratch = new Color();

/** Parses any CSS color once and returns it in the renderer's working (linear) color space. */
export function rgb(css: string): [number, number, number] {
  let c = colorCache.get(css);
  if (!c) {
    scratch.set(css);
    c = [scratch.r, scratch.g, scratch.b];
    colorCache.set(css, c);
  }
  return c;
}

function upload(attr: BufferAttribute, items: number): void {
  attr.clearUpdateRanges();
  if (items > 0) {
    attr.addUpdateRange(0, items * attr.itemSize);
    attr.needsUpdate = true;
  }
}

/**
 * Many copies of one lit model in a single draw call. Positions, sizes, facing and color
 * are written straight into the instance buffers each frame; there is no object per unit.
 */
export class ModelLayer {
  readonly mesh: InstancedMesh;
  private m: Float32Array;
  private c: Float32Array;
  private n = 0;

  constructor(geometry: BufferGeometry, material: Material, readonly capacity: number) {
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.setColorAt(0, scratch.set('#ffffff'));
    this.mesh.instanceColor!.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.m = this.mesh.instanceMatrix.array as Float32Array;
    this.c = this.mesh.instanceColor!.array as Float32Array;
  }

  begin(): void {
    this.n = 0;
  }

  /** yaw is the 2D facing angle (0 = east, positive turns toward south). */
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, col: readonly number[], shade = 1): void {
    if (this.n >= this.capacity) return;
    const o = this.n * 16;
    const m = this.m;
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    m[o] = cs * sx; m[o + 1] = 0; m[o + 2] = sn * sx; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = -sn * sz; m[o + 9] = 0; m[o + 10] = cs * sz; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const k = this.n * 3;
    this.c[k] = col[0] * shade;
    this.c[k + 1] = col[1] * shade;
    this.c[k + 2] = col[2] * shade;
    this.n++;
  }

  end(): void {
    this.mesh.count = this.n;
    upload(this.mesh.instanceMatrix, this.n);
    upload(this.mesh.instanceColor!, this.n);
  }
}

function quad(): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, -1, 1, 0, -1, -1, 0, 1, 1, 0, 1]), 3));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  return g;
}

export const DECAL = { Disc: 0, Ring: 1, Square: 2, Wedge: 3, Shade: 4, Corners: 5, Band: 6, Dashes: 7, Ticks: 8 } as const;

/**
 * Flat marks lying on a horizontal plane: blob shadows, selection rings, glows, shock rings.
 * One draw call for all of them. `additive` layers add light and ignore depth.
 */
export class DecalLayer {
  readonly mesh: Mesh;
  private pos: InstancedBufferAttribute;
  private col: InstancedBufferAttribute;
  private par: InstancedBufferAttribute;
  private n = 0;

  constructor(readonly capacity: number, additive: boolean) {
    const g = quad();
    this.pos = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.col = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.par = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('iPosR', this.pos);
    g.setAttribute('iColor', this.col);
    g.setAttribute('iParam', this.par);
    g.instanceCount = 0;
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: !additive,
      blending: additive ? AdditiveBlending : NormalBlending,
      vertexShader: /* glsl */ `
        attribute vec4 iPosR;
        attribute vec4 iColor;
        attribute vec4 iParam;
        varying vec2 vUv;
        varying vec4 vColor;
        varying vec4 vParam;
        void main() {
          vUv = position.xz;
          vColor = iColor;
          vParam = iParam;
          vec3 p = vec3(position.x * iPosR.w + iPosR.x, iPosR.y, position.z * iPosR.w + iPosR.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec4 vColor;
        varying vec4 vParam;
        const float TAU = 6.2831853;
        void main() {
          float d = length(vUv);
          float aa = fwidth(d) * 1.5;
          float a = 0.0;
          if (vParam.x < 0.5) {
            // soft disc: fully on inside radius vParam.z, fading to the edge
            a = 1.0 - smoothstep(vParam.z, 1.0, d);
          } else if (vParam.x < 1.5) {
            // ring of relative width vParam.z, drawn clockwise from vParam.w of the way round, counted from north, for a share vParam.y
            float w = vParam.z;
            a = (1.0 - smoothstep(1.0 - aa, 1.0, d)) * smoothstep(1.0 - w - aa, 1.0 - w, d);
            float t = fract(atan(vUv.x, -vUv.y) / TAU + 1.0 - vParam.w);
            if (t > vParam.y) a = 0.0;
          } else if (vParam.x < 2.5) {
            float m = max(abs(vUv.x), abs(vUv.y));
            a = step(1.0 - vParam.z, m);
          } else if (vParam.x > 7.5) {
            // four marks from the rim of a circle inward: vParam.y long, vParam.z wide
            vec2 q = abs(vUv);
            float side = min(q.x, q.y);
            a = step(1.0 - vParam.y, max(q.x, q.y)) * step(d, 1.0) * (1.0 - smoothstep(0.5 * vParam.z, 0.5 * vParam.z + aa, side));
          } else if (vParam.x > 6.5) {
            // vParam.y dashes around a circle, each filling vParam.w of its place; line width vParam.z
            float t = fract(atan(vUv.x, -vUv.y) / TAU * vParam.y + 1.0);
            float end = aa * vParam.y / TAU;
            a = (1.0 - smoothstep(1.0 - aa, 1.0, d)) * smoothstep(1.0 - vParam.z - aa, 1.0 - vParam.z, d);
            a *= smoothstep(0.0, end, t) * (1.0 - smoothstep(vParam.w, vParam.w + end, t));
          } else if (vParam.x > 5.5) {
            // a band inside the rim, vParam.y wide, that fades toward the middle. Around a square if vParam.w is 1
            float e = vParam.w > 0.5 ? max(abs(vUv.x), abs(vUv.y)) : d;
            float k = clamp((e - 1.0 + vParam.y) / vParam.y, 0.0, 1.0);
            a = k * k * (1.0 - smoothstep(1.0 - aa, 1.0, e));
          } else if (vParam.x > 4.5) {
            // the four corners of a square: line width vParam.z, each side vParam.y long, both as shares of its half size
            vec2 q = abs(vUv);
            vec2 e = fwidth(q);
            float line = smoothstep(1.0 - vParam.z - max(e.x, e.y), 1.0 - vParam.z, max(q.x, q.y));
            a = line * step(1.0 - vParam.y, min(q.x, q.y));
          } else if (vParam.x > 3.5) {
            // soft shade around a square of relative half size vParam.y; 0 makes it round
            float s = 1.0 - min(1.0, length(max(abs(vUv) - vParam.y, 0.0)) / (1.0 - vParam.y));
            a = s * s * (3.0 - 2.0 * s);
          } else {
            // wedge starting at angle vParam.w, vParam.y radians wide, fading outward
            float t = mod(atan(vUv.y, vUv.x) - vParam.w, TAU);
            a = t < vParam.y ? (1.0 - smoothstep(0.6, 1.0, d)) : 0.0;
          }
          if (a * vColor.a < 0.003) discard;
          gl_FragColor = vec4(vColor.rgb, vColor.a * a);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false;
  }

  begin(): void {
    this.n = 0;
  }

  add(kind: number, x: number, y: number, z: number, radius: number, col: readonly number[], alpha: number, a = 1, b = 0, rot = 0): void {
    if (this.n >= this.capacity) return;
    const o = this.n * 4;
    const p = this.pos.array as Float32Array;
    const c = this.col.array as Float32Array;
    const q = this.par.array as Float32Array;
    p[o] = x; p[o + 1] = y; p[o + 2] = z; p[o + 3] = radius;
    c[o] = col[0]; c[o + 1] = col[1]; c[o + 2] = col[2]; c[o + 3] = alpha;
    q[o] = kind; q[o + 1] = a; q[o + 2] = b; q[o + 3] = rot;
    this.n++;
  }

  end(): void {
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    upload(this.pos, this.n);
    upload(this.col, this.n);
    upload(this.par, this.n);
  }
}

/** `Trail` fades along its way: add what is left of its strength at the first point, 0 to 1. */
export const SPRITE = { Solid: 0, Soft: 1, Bar: 2, Trail: 3 } as const;

/**
 * Screen-facing strips between two world points: particles (both points equal), tracer lines,
 * and health bars. One draw call for all of them.
 */
export class SpriteLayer {
  readonly mesh: Mesh;
  private a: InstancedBufferAttribute;
  private b: InstancedBufferAttribute;
  private col: InstancedBufferAttribute;
  private shape: InstancedBufferAttribute;
  private n = 0;

  constructor(readonly capacity: number, additive: boolean) {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([0, -0.5, 0, 1, -0.5, 0, 0, 0.5, 0, 1, 0.5, 0]), 3));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    this.a = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.b = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.col = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.shape = new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('iA', this.a);
    g.setAttribute('iB', this.b);
    g.setAttribute('iColor', this.col);
    g.setAttribute('iShape', this.shape);
    g.instanceCount = 0;
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: additive ? AdditiveBlending : NormalBlending,
      vertexShader: /* glsl */ `
        attribute vec3 iA;
        attribute vec4 iB;
        attribute vec4 iColor;
        attribute float iShape;
        varying vec2 vUv;
        varying vec4 vColor;
        varying float vShape;
        void main() {
          vec4 a = viewMatrix * vec4(iA, 1.0);
          vec4 b = viewMatrix * vec4(iB.xyz, 1.0);
          vec2 d = b.xy - a.xy;
          float len = length(d);
          vec2 dir = len > 1e-5 ? d / len : vec2(1.0, 0.0);
          vec2 perp = vec2(-dir.y, dir.x);
          float cap = iShape > 1.5 ? 0.0 : iB.w * 0.5;
          vec2 p = mix(a.xy, b.xy, position.x) + dir * (position.x * 2.0 - 1.0) * cap + perp * position.y * iB.w;
          gl_Position = projectionMatrix * vec4(p, mix(a.z, b.z, position.x), 1.0);
          vUv = vec2(position.x * 2.0 - 1.0, position.y * 2.0);
          vColor = iColor;
          vShape = iShape;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec4 vColor;
        varying float vShape;
        void main() {
          float a = 1.0;
          if (vShape > 2.5) a = mix(vShape - 3.0, 1.0, vUv.x * 0.5 + 0.5);
          else if (vShape > 0.5 && vShape < 1.5) a = 1.0 - smoothstep(0.35, 1.0, length(vUv));
          gl_FragColor = vec4(vColor.rgb, vColor.a * a);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false;
  }

  begin(): void {
    this.n = 0;
  }

  add(shape: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, width: number, col: readonly number[], alpha: number): void {
    if (this.n >= this.capacity) return;
    const n = this.n;
    const a = this.a.array as Float32Array;
    const b = this.b.array as Float32Array;
    const c = this.col.array as Float32Array;
    a[n * 3] = ax; a[n * 3 + 1] = ay; a[n * 3 + 2] = az;
    b[n * 4] = bx; b[n * 4 + 1] = by; b[n * 4 + 2] = bz; b[n * 4 + 3] = width;
    c[n * 4] = col[0]; c[n * 4 + 1] = col[1]; c[n * 4 + 2] = col[2]; c[n * 4 + 3] = alpha;
    (this.shape.array as Float32Array)[n] = shape;
    this.n++;
  }

  end(): void {
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    upload(this.a, this.n);
    upload(this.b, this.n);
    upload(this.col, this.n);
    upload(this.shape, this.n);
  }
}
