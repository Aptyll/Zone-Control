import {
  BufferAttribute, Color, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, LinearMipmapLinearFilter, Mesh, OneFactor,
  OneMinusSrcAlphaFactor, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { NUKE } from '../../../config';
import { SPRITE } from '../layers';
import { PALE, SMOKE, SOOT, rnd, type FxKit } from './kit';
import { SHEET } from './puffs';
import { FX } from './style';

interface Burn { x: number; z: number; born: number; seed: number; col: readonly number[] }

const N = FX.nuke;
const REACH = 1.08;
const HOT = [1.0, 0.86, 0.62] as const;

/**
 * The nuke: a fireball that climbs into a mushroom of smoke, a shock front that races along the floor and stops at the
 * true edge of the blast, and a burn that cools and slowly fades. It starts with the simulation's blast, which has no
 * warning, and never changes what is hit.
 */
export class NukeArt {
  readonly mesh: Mesh;
  private burns: Burn[] = [];
  private place = new InstancedBufferAttribute(new Float32Array(N.max * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private tint = new InstancedBufferAttribute(new Float32Array(N.max * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;

  constructor(private kit: FxKit, gl: WebGLRenderer) {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, -1, 1, 0, -1, -1, 0, 1, 1, 0, 1]), 3));
    g.setIndex([0, 2, 1, 1, 2, 3]);
    g.setAttribute('iPlace', this.place); // x, z, turn, age in seconds
    g.setAttribute('iTint', this.tint);
    g.instanceCount = 0;
    const f = (n: number) => n.toFixed(4);
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      uniforms: { uBurn: { value: burnPicture(gl) }, uEmber: { value: new Color(N.ember) } },
      vertexShader: /* glsl */ `
        attribute vec4 iPlace;
        attribute vec4 iTint;
        varying vec2 vP;
        varying vec2 vUv;
        varying float vAge;
        varying vec3 vTeam;
        void main() {
          vP = position.xz * ${f(REACH)};
          float c = cos(iPlace.z), s = sin(iPlace.z);
          vUv = mat2(c, s, -s, c) * position.xz * 0.5 + 0.5;
          vAge = iPlace.w;
          vTeam = iTint.rgb;
          gl_Position = projectionMatrix * viewMatrix * vec4(iPlace.x + vP.x * ${f(NUKE.radius)}, 0.04, iPlace.y + vP.y * ${f(NUKE.radius)}, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uBurn;
        uniform vec3 uEmber;
        varying vec2 vP;
        varying vec2 vUv;
        varying float vAge;
        varying vec3 vTeam;
        void main() {
          float r = length(vP);
          vec3 t = texture2D(uBurn, clamp(vUv, 0.0, 1.0)).rgb; // darkness, cracks, unevenness
          float front = 1.0 - pow(1.0 - min(1.0, vAge / ${f(N.shock)}), 2.2);

          // the floor chars as the front passes over it
          float a = t.r * ${f(N.burn)} * smoothstep(0.0, 0.12, front - r + 0.06) * smoothstep(0.0, ${f(N.fade)}, ${f(N.seconds)} - vAge);
          vec3 c = vec3(0.011, 0.011, 0.013) * a;

          // cracks cool from the edge inward, unevenly
          float heat = max(0.0, 1.0 - vAge / ${f(N.emberSeconds)});
          float glow = t.g * smoothstep(0.0, 0.5, heat * 1.45 - r * 0.75 - t.b * 0.25);
          c += (uEmber * glow + vec3(1.0, 0.7, 0.3) * glow * glow * heat) * heat * 0.75 * step(r, front);

          // shock front: pressed air, not a drawn circle. Crisp outside, trailing off inside, uneven along its way
          float over = 1.0 - smoothstep(0.0, ${f(N.shockFade)}, vAge - ${f(N.shock)} * 0.8);
          float behind = front - r;
          float px = fwidth(r);
          float w = max(${f(N.shockWidth)}, px);
          vec2 way = vP / max(r, 0.001);
          float uneven = smoothstep(0.3, 0.7, texture2D(uBurn, way * 0.31 + 0.5).b * 0.6 + texture2D(uBurn, way.yx * 0.43 + 0.5).b * 0.4);
          float line = smoothstep(-px, 0.0, behind) * (1.0 - smoothstep(w, w * 2.0, behind));
          float tail = behind > 0.0 ? exp(-behind / ${f(N.shockTail)}) * ${f(N.shockTailAlpha)} : 0.0;
          float edge = max(line * mix(${f(N.shockLow)}, 1.0, uneven) * ${f(N.shockAlpha)}, tail * uneven) * over;
          vec3 hot = mix(vec3(1.0, 0.82, 0.58), vTeam, ${f(N.shockTeam)});
          // it covers the floor instead of adding to it, or it would burn out to white over the lit floor
          c = mix(c, hot, edge);
          a = max(a, edge);

          if (a + c.r + c.g + c.b < 0.004) discard;
          gl_FragColor = vec4(c, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 1.2;
  }

  reset(): void {
    this.burns.length = 0;
  }

  /** `col` is the color of whoever fired it. */
  blast(x: number, z: number, col: readonly number[]): void {
    const kit = this.kit;
    if (this.burns.length >= N.max) this.burns.shift();
    this.burns.push({ x, z, born: kit.clock, seed: Math.random() * 6.283, col });
    if (!kit.ready) return;
    const R = NUKE.radius;
    const S = N.smoke;
    const puffs = kit.puffs;
    const dust = kit.soil.dust;
    // everyone sees a nuke, so its smoke shows through the fog like the blast does
    kit.uncover(x, z, R * 1.25, 7);
    kit.flash(x, 3, z, N.glare.size, N.glare.seconds, 220);

    // the fireball: one body and uneven lobes round it
    kit.fireball(x, 4, z, 17, S.core, 0, 0, 0, 3, 1.35, S.burnTo);
    const a0 = rnd(0, 6.283);
    for (let i = 0; i < 6; i++) {
      const a = a0 + i * 1.047 + rnd(-0.3, 0.3);
      const v = rnd(2, 4.5);
      kit.fireball(x + Math.cos(a) * 5, rnd(1.6, 3), z + Math.sin(a) * 5, rnd(7.5, 11), rnd(...S.lobes), 0.02 + i * 0.025, Math.cos(a) * v, Math.sin(a) * v, rnd(1, 3), 1.2, S.burnTo);
    }
    // the cap: a ring of burning smoke that climbs and rolls outward
    for (let i = 0; i < 8; i++) {
      const a = a0 + i * 0.785 + rnd(-0.2, 0.2);
      puffs.spawn({
        sheet: SHEET.Blast, x: x + Math.cos(a) * 2.6, y: 6, z: z + Math.sin(a) * 2.6, vx: Math.cos(a) * 5.2, vz: Math.sin(a) * 5.2, vy: rnd(13, 16), drag: 1.25,
        delay: 0.22 + i * 0.015, life: rnd(...S.cap), size: 6, grow: 7, turn: rnd(-0.7, 0.7), spin: rnd(-0.2, 0.2), from: 0.04, to: 1, fadeIn: 0.05, color: SOOT, fadeTo: SMOKE, heat: 1.05,
      });
    }
    puffs.spawn({
      sheet: SHEET.Blast, x, y: 7, z, vy: 17, drag: 1.25, delay: 0.24, life: S.cap[1], size: 8, grow: 7.5, turn: rnd(-0.5, 0.5), from: 0.04, to: 1, fadeIn: 0.05, color: SOOT, fadeTo: SMOKE, heat: 1.1,
    });
    // the stem feeds it from below
    for (let i = 0; i < 9; i++) {
      puffs.spawn({
        sheet: SHEET.Puff, x: x + rnd(-0.8, 0.8), y: 0.8 + i * 0.5, z: z + rnd(-0.6, 0.6), vy: rnd(7, 11), drag: 1.0, delay: 0.3 + i * S.stemStep, life: rnd(...S.stem), size: 3.6, grow: 3.2,
        turn: rnd(-3, 3), spin: rnd(-0.3, 0.3), from: 0.06, to: 1, fadeIn: 0.12, alpha: S.stemAlpha, color: SOOT, fadeTo: SMOKE, heat: i < 4 ? 0.45 : 0,
      });
    }
    // dust rolls out behind the shock front and is gone quickly, so the survivors can be seen
    kit.dust.add({ x, z, radius: R * 1.1, life: 2.1, alpha: 0.6, color: dust, delay: 0.05 });
    for (let i = 0; i < 20; i++) {
      const a = a0 + (i / 20) * 6.283 + rnd(-0.12, 0.12);
      const v = rnd(19, 27);
      puffs.spawn({
        sheet: SHEET.Puff, x: x + Math.cos(a) * 3, y: 0.5, z: z + Math.sin(a) * 3, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: rnd(0.4, 1.4), drag: 1.7, delay: rnd(0.03, 0.09),
        life: rnd(1.1, 1.9), size: 2.4, grow: rnd(3.5, 6), turn: rnd(-3, 3), from: 0.06, to: 1, alpha: 0.36, color: dust, fadeTo: PALE,
      });
    }
    // rubble and sparks thrown clear
    for (let i = 0; i < 46; i++) {
      const a = rnd(0, 6.283);
      const v = rnd(5, 17);
      const s = rnd(0.1, 0.36);
      kit.rocks.add(x + Math.cos(a) * 2, 0.5, z + Math.sin(a) * 2, Math.cos(a) * v, rnd(6, 16), Math.sin(a) * v, [s, s * rnd(0.6, 1), s * rnd(0.7, 1.2)], rnd(2.5, 5));
    }
    for (let i = 0; i < 90; i++) {
      const a = rnd(0, 6.283);
      const v = rnd(8, 34);
      kit.spark(x, 1.5, z, Math.cos(a) * v, rnd(4, 20), Math.sin(a) * v, rnd(0.3, 1.3), 0.09);
    }
    for (const t of [0, 0.03]) kit.ring(x, z, R * (0.55 + t), 0.4, 0.25);
  }

  draw(): void {
    const kit = this.kit;
    const P = this.place.array as Float32Array;
    const T = this.tint.array as Float32Array;
    let n = 0;
    let keep = 0;
    for (const b of this.burns) {
      const age = kit.clock - b.born;
      if (age >= N.seconds) continue;
      this.burns[keep++] = b;
      const o = n++ * 4;
      P[o] = b.x; P[o + 1] = b.z; P[o + 2] = b.seed; P[o + 3] = age;
      T[o] = b.col[0]; T[o + 1] = b.col[1]; T[o + 2] = b.col[2];
      // the white-hot core of the first moment
      const k = 1 - age / 0.16;
      if (k > 0) kit.streaks.add(SPRITE.Soft, b.x, 2.5, b.z, b.x, 2.5, b.z, 13 * (1.2 - 0.4 * k), HOT, 0.9 * k);
    }
    this.burns.length = keep;
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = n;
    this.mesh.visible = n > 0;
    if (n) this.place.needsUpdate = this.tint.needsUpdate = true;
  }
}

/** Paints the burn once: red is how dark, green the glowing cracks, blue slow unevenness. */
function burnPicture(gl: WebGLRenderer): WebGLRenderTarget['texture'] {
  const target = new WebGLRenderTarget(1024, 1024, { depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  const scene = new Scene();
  const quad = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    depthTest: false,
    vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vP;
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.07 + 13.1; a *= 0.5; } return s; }
      void main() {
        vec2 p = vP * ${REACH.toFixed(3)};
        float r = length(p);
        vec2 d = p / max(r, 0.001);
        // streaks blown outward, longer in some directions
        float ray = fbm(d * 5.0 + 3.0) * 0.6 + fbm(d * 17.0 + r * 1.2) * 0.4;
        float n = fbm(p * 5.0 + 20.0);
        float e = r + (n - 0.48) * 0.42 + (ray - 0.48) * 0.62;
        // full damage inside half the radius, a quarter at the rim: the burn is as dark as the blast was strong
        float dark = max(1.0 - smoothstep(0.26, 0.62, e), 0.55 * (1.0 - smoothstep(0.5, 0.98, e)));
        dark *= 0.80 + 0.4 * fbm(p * 14.0) ;
        dark *= 1.0 - smoothstep(0.96, 1.06, r);
        vec2 q = p * 4.2 + vec2(fbm(p * 3.0 + 5.0), fbm(p * 3.0 + 9.0)) * 2.2;
        float crack = 0.7 * pow(1.0 - abs(noise(q) * 2.0 - 1.0), 26.0) + 0.5 * pow(1.0 - abs(noise(q * 2.3 + 7.0) * 2.0 - 1.0), 16.0);
        crack *= (1.0 - smoothstep(0.30, 0.66, e)) * smoothstep(0.25, 0.6, fbm(p * 6.0 + 40.0) * 1.3);
        gl_FragColor = vec4(clamp(dark, 0.0, 1.0), clamp(crack, 0.0, 1.0), fbm(p * 3.0 + 60.0), 1.0);
      }`,
  }));
  quad.frustumCulled = false;
  scene.add(quad);
  gl.setRenderTarget(target);
  gl.render(scene, new OrthographicCamera());
  gl.setRenderTarget(null);
  quad.geometry.dispose();
  (quad.material as ShaderMaterial).dispose();
  return target.texture;
}
