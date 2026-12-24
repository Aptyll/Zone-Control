import {
  AdditiveBlending, BufferAttribute, Color, DynamicDrawUsage, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh,
  OrthographicCamera, RGBAFormat, Scene, ShaderMaterial, Vector4, WebGLRenderTarget, type Material, type MeshStandardMaterial, type WebGLRenderer,
} from 'three';
import type { Camera } from '../camera';

const MAX = 1024;

interface Burst { x: number; z: number; radius: number; col: readonly number[]; strength: number; seconds: number; age: number }

/**
 * Light that events throw on the world: muzzle flashes, blasts, fires.
 *
 * Every light is drawn as one soft spot into a small picture of the visible ground. Materials that called `receive`
 * look that picture up and add the light to their own color, so a flash shows the floor's tiles and lines instead of
 * painting over them. One extra draw call however many lights there are, and none at all when nothing is lit.
 *
 * `strength` is relative to the sun: 1 adds about as much light as the sun already gives. `col` is linear (see `rgb`).
 * The caller checks that the player can see the spot.
 */
export class FlashLight {
  private target = new WebGLRenderTarget(384, 216, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  private scene = new Scene();
  private camera = new OrthographicCamera();
  private geometry = new InstancedBufferGeometry();
  private spot = new InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private col = new InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private n = 0;
  private bursts: Burst[] = [];
  private uniforms = {
    uFlashMap: { value: this.target.texture },
    /** World x and z of the picture's corner, then 1 / its size. */
    uFlashRect: { value: new Vector4(0, 0, 1, 1) },
    uFlashOn: { value: 0 },
  };

  constructor() {
    const g = this.geometry;
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    g.setAttribute('iSpot', this.spot);
    g.setAttribute('iCol', this.col);
    const mesh = new Mesh(g, new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: AdditiveBlending,
      uniforms: { uFlashRect: this.uniforms.uFlashRect },
      vertexShader: /* glsl */ `
        attribute vec3 iSpot;
        attribute vec3 iCol;
        uniform vec4 uFlashRect;
        varying vec2 vAt;
        varying vec3 vCol;
        void main() {
          vAt = position.xy;
          vCol = iCol;
          gl_Position = vec4(((iSpot.xy + position.xy * iSpot.z - uFlashRect.xy) * uFlashRect.zw) * 2.0 - 1.0, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vAt;
        varying vec3 vCol;
        void main() {
          float k = max(0.0, 1.0 - dot(vAt, vAt));
          gl_FragColor = vec4(vCol * k * k, 1.0);
        }`,
    }));
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  /** Lights a spot for this frame only. For things that glow for as long as they last, such as a fire. */
  add(x: number, z: number, radius: number, col: readonly number[], strength: number): void {
    if (this.n >= MAX || strength <= 0) return;
    this.spot.setXYZ(this.n, x, z, radius);
    this.col.setXYZ(this.n, col[0] * strength, col[1] * strength, col[2] * strength);
    this.n++;
  }

  /** A light that starts at full strength and dies away within `seconds`. */
  burst(x: number, z: number, radius: number, col: readonly number[], strength: number, seconds: number): void {
    if (this.bursts.length < MAX) this.bursts.push({ x, z, radius, col, strength, seconds, age: 0 });
  }

  reset(): void {
    this.bursts.length = 0;
    this.n = 0;
  }

  /** Draws the frame's lights. Call once per frame, before the main scene. */
  render(gl: WebGLRenderer, cam: Camera, dt: number): void {
    let keep = 0;
    for (const b of this.bursts) {
      const k = 1 - b.age / b.seconds;
      if (k <= 0) continue;
      this.add(b.x, b.z, b.radius, b.col, b.strength * k * k);
      b.age += dt;
      this.bursts[keep++] = b;
    }
    this.bursts.length = keep;
    this.uniforms.uFlashOn.value = this.n > 0 ? 1 : 0;
    if (!this.n) return;
    const v = cam.bounds(4);
    this.uniforms.uFlashRect.value.set(v.x0, v.y0, 1 / (v.x1 - v.x0), 1 / (v.y1 - v.y0));
    this.geometry.instanceCount = this.n;
    for (const a of [this.spot, this.col]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * 3);
      a.needsUpdate = true;
    }
    gl.getClearColor(clear);
    const alpha = gl.getClearAlpha();
    gl.setRenderTarget(this.target);
    gl.setClearColor(0x000000, 0);
    gl.clear();
    gl.render(this.scene, this.camera);
    gl.setRenderTarget(null);
    gl.setClearColor(clear, alpha);
    this.n = 0;
  }

  /**
   * Makes a standard material take this light. Call after the material's own `onBeforeCompile` is set.
   * `flat` is for level ground, which skips working out which side of a shape the light is on.
   */
  receive(material: MeshStandardMaterial, flat = false): void {
    const own = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = (s, gl) => {
      own.call(material, s, gl);
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vFlashAt;')
        .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
          vec4 flashAt = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            flashAt = instanceMatrix * flashAt;
          #endif
          vFlashAt = (modelMatrix * flashAt).xz;`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', /* glsl */ `#include <common>
          varying vec2 vFlashAt;
          uniform sampler2D uFlashMap;
          uniform vec4 uFlashRect;
          uniform float uFlashOn;
          vec3 flashLight(vec3 n) {
            if (uFlashOn < 0.5) return vec3(0.0);
            vec2 uv = (vFlashAt - uFlashRect.xy) * uFlashRect.zw;
            vec3 c = texture2D(uFlashMap, uv).rgb;
            ${flat ? '' : /* glsl */ `
            // the light lies where the picture gets brighter; sides facing it catch more
            vec2 e = uFlashRect.zw * 0.8;
            vec2 g = vec2(
              dot(texture2D(uFlashMap, uv + vec2(e.x, 0.0)).rgb - texture2D(uFlashMap, uv - vec2(e.x, 0.0)).rgb, vec3(1.0)),
              dot(texture2D(uFlashMap, uv + vec2(0.0, e.y)).rgb - texture2D(uFlashMap, uv - vec2(0.0, e.y)).rgb, vec3(1.0)));
            vec2 d = g / max(length(g), 1e-4);
            c *= clamp(0.35 + 0.35 * n.y + 0.75 * dot(n.xz, d), 0.0, 1.3);`}
            return c;
          }`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse += diffuseColor.rgb * flashLight(inverseTransformDirection(normal, viewMatrix));');
    };
    material.customProgramCacheKey = () => `${key}|flash${flat ? '-flat' : ''}`;
    (material as Material).needsUpdate = true;
  }
}

const clear = new Color();
