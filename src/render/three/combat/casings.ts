import {
  Color, CylinderGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial,
} from 'three';
import { FX } from './style';

/**
 * Spent shell casings. Each is written once when it leaves the gun; the graphics card works out its flight, its one
 * bounce and where it lies, so hundreds on the floor cost nothing per frame.
 */
export class Casings {
  readonly mesh: Mesh;
  private start = new InstancedBufferAttribute(new Float32Array(FX.casings.max * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private toss = new InstancedBufferAttribute(new Float32Array(FX.casings.max * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private shape = new InstancedBufferAttribute(new Float32Array(FX.casings.max * 2), 2).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private uniforms = { uNow: { value: 0 }, uLife: { value: FX.casings.seconds }, uShrink: { value: FX.casings.shrink }, uColor: { value: new Color(FX.casings.color) } };
  private next = 0;
  private used = 0;
  private from = 0;
  private wrote = 0;

  constructor() {
    const tube = new CylinderGeometry(1, 1, 1, 7, 1);
    tube.rotateZ(Math.PI / 2);
    const g = new InstancedBufferGeometry();
    g.index = tube.index;
    g.setAttribute('position', tube.getAttribute('position'));
    g.setAttribute('normal', tube.getAttribute('normal'));
    g.setAttribute('iStart', this.start); // place, time it was fired
    g.setAttribute('iToss', this.toss); // speed, resting angle
    g.setAttribute('iShape', this.shape); // length, radius
    g.instanceCount = 0;
    this.mesh = new Mesh(g, new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 iStart;
        attribute vec4 iToss;
        attribute vec2 iShape;
        uniform float uNow;
        uniform float uLife;
        uniform float uShrink;
        varying vec3 vN;
        const float G = 13.0;
        void main() {
          float t = uNow - iStart.w;
          float land = (iToss.y + sqrt(iToss.y * iToss.y + 2.0 * G * iStart.y)) / G;
          float hopV = iToss.y * 0.35 + 0.7;
          float hop = 2.0 * hopV / G;
          float a = min(t, land);
          float b = clamp(t - land, 0.0, hop);
          vec3 at = vec3(iStart.x, iShape.y, iStart.z);
          at.xz += iToss.xz * (a + b * 0.45);
          at.y += t < land ? iStart.y + iToss.y * a - 0.5 * G * a * a : hopV * b - 0.5 * G * b * b;
          float air = 1.0 - clamp(t / (land + hop), 0.0, 1.0);
          float yaw = iToss.w + air * 9.0;
          float tip = air * 14.0;
          float size = t < 0.0 ? 0.0 : clamp((uLife - t) / uShrink, 0.0, 1.0);
          vec3 p = position * vec3(iShape.x, iShape.y, iShape.y) * size;
          vec3 n = normal;
          mat2 T = mat2(cos(tip), sin(tip), -sin(tip), cos(tip));
          mat2 Y = mat2(cos(yaw), sin(yaw), -sin(yaw), cos(yaw));
          p.xy = T * p.xy; n.xy = T * n.xy;
          p.xz = Y * p.xz; n.xz = Y * n.xz;
          vN = n;
          gl_Position = projectionMatrix * viewMatrix * vec4(at + p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying vec3 vN;
        void main() {
          vec3 n = normalize(vN);
          float d = max(dot(n, normalize(vec3(-0.62, 1.0, 0.42))), 0.0);
          gl_FragColor = vec4(uColor * (0.22 + 0.9 * d + 1.3 * pow(d, 18.0)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Throws one out to the right of a shooter that faces `yaw`. */
  eject(type: number, x: number, z: number, yaw: number, now: number): void {
    const C = FX.casings;
    const by = C.by[type];
    if (!by) return;
    const i = this.next;
    const o = i * 4;
    const S = this.start.array as Float32Array;
    // in a long battle the floor is full: take a place only as its casing nears its end, so none blink out young
    if (this.used === C.max && Math.random() > Math.max(0, (now - S[o + 3]) / C.seconds) ** 2) return;
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const [f, r, h] = by.from;
    const out = 1.6 + Math.random() * 1.5;
    const back = -0.3 - Math.random() * 0.9;
    S[o] = x + cs * f - sn * r; S[o + 1] = h; S[o + 2] = z + sn * f + cs * r; S[o + 3] = now;
    const T = this.toss.array as Float32Array;
    T[o] = cs * back - sn * out; T[o + 1] = 1.6 + Math.random() * 1.4; T[o + 2] = sn * back + cs * out; T[o + 3] = Math.random() * 6.283;
    const P = this.shape.array as Float32Array;
    P[i * 2] = by.length; P[i * 2 + 1] = by.radius;
    if (!this.wrote) this.from = i;
    this.wrote++;
    this.next = (i + 1) % C.max;
    this.used = Math.max(this.used, i + 1);
  }

  reset(): void {
    this.next = this.used = this.wrote = 0;
  }

  /** `pixels` is device pixels per world unit. */
  update(now: number, pixels: number): void {
    this.uniforms.uNow.value = now;
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = this.used;
    this.mesh.visible = this.used > 0 && pixels >= FX.casings.minPixels;
    if (!this.wrote) return;
    const n = Math.min(this.wrote, FX.casings.max);
    const first = Math.min(n, FX.casings.max - this.from);
    for (const a of [this.start, this.toss, this.shape]) {
      // ranges from frames that were not drawn are still waiting, so add to them, but not without end
      if (a.updateRanges.length > 40) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, a.array.length);
      }
      a.addUpdateRange(this.from * a.itemSize, first * a.itemSize);
      if (first < n) a.addUpdateRange(0, (n - first) * a.itemSize);
      a.needsUpdate = true;
    }
    this.wrote = 0;
  }
}
