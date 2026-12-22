import {
  BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, MeshDepthMaterial,
  RGBADepthPacking, Sphere, Vector3, type Material, type MeshStandardMaterial, type Texture,
} from 'three';
import { assetUrl, type Layout, type Spot } from './assets';
import { forgeMaterial, shared } from './shading';
import { MAP_STYLE as S } from './style';

interface MeshInfo { n: number; t: number; s: number; i32: boolean; p: number; nn: number; c: number; m: number; i: number; top: number }

/** Geometries by name from one of the packed files written by art/forge/map/kitlib.py. */
export type KitSet = Map<string, BufferGeometry>;

export async function loadKit(name: string): Promise<KitSet> {
  const [meta, bin] = await Promise.all([
    fetch(assetUrl(`${name}.json`)).then((r) => r.json() as Promise<Record<string, MeshInfo>>),
    fetch(assetUrl(`${name}.bin`)).then((r) => r.arrayBuffer()),
  ]);
  const out: KitSet = new Map();
  for (const [key, m] of Object.entries(meta)) {
    const g = new BufferGeometry();
    const q = new Int16Array(bin, m.p, m.n * 4);
    const pos = new Float32Array(m.n * 3);
    for (let i = 0; i < m.n; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = (q[i * 4 + k] / 32767) * m.s;
    g.setAttribute('position', new BufferAttribute(pos, 3));
    const nor = new Int8Array(m.n * 3);
    const nq = new Int8Array(bin, m.nn, m.n * 4);
    for (let i = 0; i < m.n; i++) for (let k = 0; k < 3; k++) nor[i * 3 + k] = nq[i * 4 + k];
    g.setAttribute('normal', new BufferAttribute(nor, 3, true));
    g.setAttribute('aTint', new BufferAttribute(new Uint8Array(bin, m.c, m.n * 4), 4, true));
    g.setAttribute('aMat', new BufferAttribute(new Uint8Array(bin, m.m, m.n * 4), 4, true));
    g.setIndex(new BufferAttribute(m.i32 ? new Uint32Array(bin, m.i, m.t) : new Uint16Array(bin, m.i, m.t), 1));
    g.boundingSphere = new Sphere(new Vector3(), m.s * 1.8);
    g.userData.top = m.top;
    out.set(key, g);
  }
  return out;
}

/** One over the average brightness of each kit layer, so a vertex tint comes out as the color it says. */
const LAYER_GAIN = [3.9, 5.2, 5.6, 9.0, 1.95, 4.3, 2.6, 4.2];

/**
 * The one material for everything built or quarried: structures, machinery, rocks, crystals.
 * Surface detail is projected from the shared textures, so models need no UVs and stay sharp up close.
 */
export function kitMaterial(layout: Layout): MeshStandardMaterial {
  return forgeMaterial({
    key: 'kit',
    vertexHead: /* glsl */ `
      attribute vec4 aTint;
      attribute vec4 aMat;
      attribute vec4 iTeam;
      varying vec4 vTint;
      varying vec4 vMat;
      varying vec4 vTeam;
      varying float vUp;`,
    vertexEnd: 'vTint = aTint; vMat = aMat; vTeam = iTeam; vUp = position.y;',
    fragmentHead: /* glsl */ `
      varying vec4 vTint;
      varying vec4 vMat;
      varying vec4 vTeam;
      varying float vUp;
      float layerGain(float l) {
        ${LAYER_GAIN.map((g, i) => `if (l < ${i}.5) return ${g.toFixed(2)};`).join('\n        ')}
        return 1.0;
      }`,
    surface: /* glsl */ `
      float layer = floor(vMat.x * 255.0 + 0.5);
      vec3 n = normalize(vForgeN);
      vec3 wn; float rough;
      float glow = vMat.z;
      vec3 tex = kitTriplanar(layer, vForgeW, n, layer < 0.5 ? 1.1 : 0.7, wn, rough) * layerGain(layer);
      vec3 tint = vTint.rgb * vTint.rgb;
      if (layer < 0.5) {
        // ledges collect grit, and the top of a face carries the same ground as the hill behind it
        float crown = vMat.w;
        float patchy = smoothstep(0.30, 0.62, texture(uKitColor, vec3(vForgeW.xz * 0.043, 3.0)).g * 3.4);
        float lie = smoothstep(0.72, 0.93, n.y + (tex.g - 1.0) * 0.12) * max(patchy * 0.8, crown);
        vec3 w = texture2D(uWeights, (vForgeW.xz - ${layout.origin.toFixed(1)}) / ${layout.span.toFixed(1)}).rgb + vec3(0.12, 0.02, 0.0);
        w = mix(vec3(0.9, 0.1, 0.0), w / (w.x + w.y + w.z), crown);
        vec3 cover = groundScree(vForgeW.xz) * w.x + groundSoil(vForgeW.xz) * w.y + groundTurf(vForgeW.xz) * w.z;
        tex = mix(tex, cover / max(tint, vec3(0.02)), lie);
        rough = mix(rough, 0.95, lie);
      }
      vec3 paint = mix(tint, mix(vTeam.rgb, vec3(dot(vTeam.rgb, vec3(0.3, 0.55, 0.15))), ${S.structure.teamGrey.toFixed(3)}) * ${S.structure.teamGain.toFixed(3)} * (0.35 + 0.65 * tint), vMat.y);
      vec3 alb = tex * paint;
      sMetal = layer < 0.5 ? 0.0 : vMat.w * smoothstep(0.75, 0.5, rough);
      // dust settles low and in corners
      float ao = vTint.a;
      float dust = clamp((1.0 - ao) * 0.7 + smoothstep(0.7, 0.0, vUp) * step(-0.2, vUp) * 0.45, 0.0, 0.8) * smoothstep(0.35, 0.7, tex.g * 0.5 + 0.25);
      if (layer > 3.5) alb = mix(alb, vec3(0.075, 0.066, 0.054), dust * (1.0 - glow));
      alb *= mix(0.45, 1.0, ao);
      // everything standing in the pit has a damp, weedy band at the waterline
      float damp = smoothstep(${(layout.water + 1.3).toFixed(2)}, ${(layout.water + 0.2).toFixed(2)}, vForgeW.y + (tex.g - 1.0) * 0.5);
      alb = mix(alb, alb * vec3(0.36, 0.42, 0.34), damp);
      diffuseColor.rgb = alb * vTeam.a;
      sEmit = paint * glow * vTeam.a * mix(1.4, 1.1, vMat.y);
      sNormal = wn;
      sRough = mix(rough, 0.95, dust);
      sAO = ao;`,
  });
}

const FROND_VERT = 'attribute vec4 aTint;\nattribute vec4 aMat;\nattribute vec4 iTeam;\nvarying vec2 vFuv;\nvarying vec4 vTint;\nvarying float vRnd;';
const SWAY = /* glsl */ `
  float ph = iTeam.a * 40.0 + instanceMatrix[3].x * 0.07;
  float bend = aMat.z * ${S.foliage.sway.toFixed(3)};
  transformed.x += bend * (sin(uTime * 0.9 + ph) + 0.5 * sin(uTime * 2.3 + ph * 1.7 + position.z));
  transformed.z += bend * 0.6 * cos(uTime * 0.7 + ph * 1.3);
  vFuv = aMat.xy; vTint = aTint; vRnd = iTeam.a;`;

/** Pine boughs: alpha-cut cards with crown-shaped normals, so a tree shades as one soft mass. */
export function pineMaterials(frond: Texture): { main: MeshStandardMaterial; depth: Material } {
  const u = { uFrond: { value: frond } };
  const main = forgeMaterial({
    key: 'pine',
    uniforms: u,
    vertexHead: FROND_VERT,
    vertexMove: SWAY,
    fragmentHead: 'uniform sampler2D uFrond;\nvarying vec2 vFuv;\nvarying vec4 vTint;\nvarying float vRnd;',
    surface: /* glsl */ `
      vec4 t = texture2D(uFrond, vFuv);
      // keep coverage as the texture shrinks into its mip levels, so far trees do not go bald
      vec2 dx = dFdx(vFuv * vec2(256.0, 128.0)), dy = dFdy(vFuv * vec2(256.0, 128.0));
      float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
      float a = t.a * (1.0 + mip * 0.32);
      if (a < 0.42) discard;
      vec3 c = t.rgb * vTint.rgb * vTint.rgb * 1.75;
      c = mix(c, c * vec3(1.22, 1.02, 0.75), vRnd * 0.55);
      c *= vec3(${S.foliage.tint.map((v) => v.toFixed(3)).join(', ')}) * (0.8 + 0.4 * fract(vRnd * 7.31));
      sAO = vTint.a;
      diffuseColor.rgb = c * mix(0.35, 1.0, vTint.a);
      sEmit = diffuseColor.rgb * 0.05;
      sRough = 0.92;`,
  });
  main.side = DoubleSide;
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide });
  depth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uTime: shared.uTime });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\n${FROND_VERT}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uFrond;\nvarying vec2 vFuv;')
      .replace('#include <map_fragment>', 'if (texture2D(uFrond, vFuv).a < 0.4) discard;');
  };
  return { main, depth };
}

/** Grass clumps: tiny untextured blades, lit from above like the turf they stand in. */
export function tuftMaterial(): MeshStandardMaterial {
  const m = forgeMaterial({
    key: 'tuft',
    vertexHead: FROND_VERT,
    vertexMove: SWAY,
    fragmentHead: 'varying vec4 vTint;\nvarying float vRnd;',
    surface: /* glsl */ `
      sNormal = vec3(0.0, 1.0, 0.0);
      sAO = vTint.a;
      diffuseColor.rgb = vTint.rgb * vTint.rgb * mix(0.35, 1.0, vTint.a) * (0.75 + 0.5 * vRnd);
      sRough = 0.95;`,
  });
  m.side = DoubleSide;
  return m;
}

/**
 * Many copies of one kit model in one draw call. Each has a transform, a team color and a
 * brightness (or, for plants, a random number) in `iTeam.a`.
 */
export class KitLayer {
  readonly mesh: InstancedMesh;
  private team: InstancedBufferAttribute;
  private n = 0;

  constructor(geometry: BufferGeometry, material: Material, readonly capacity: number, depth?: Material) {
    const g = new BufferGeometry();
    for (const [k, a] of Object.entries(geometry.attributes)) g.setAttribute(k, a);
    g.setIndex(geometry.index);
    this.team = new InstancedBufferAttribute(new Float32Array(capacity * 4).fill(1), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('iTeam', this.team);
    this.mesh = new InstancedMesh(g, material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    if (depth) this.mesh.customDepthMaterial = depth;
    this.mesh.count = 0;
  }

  begin(): void {
    this.n = 0;
  }

  /** yaw follows ModelLayer: 0 keeps +x east, positive turns east toward south. */
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, col: readonly number[] = WHITE, tone = 1): void {
    if (this.n >= this.capacity) return;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const o = this.n * 16;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    m[o] = c * sx; m[o + 1] = 0; m[o + 2] = s * sx; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = -s * sz; m[o + 9] = 0; m[o + 10] = c * sz; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const t = this.team.array as Float32Array;
    const k = this.n * 4;
    t[k] = col[0]; t[k + 1] = col[1]; t[k + 2] = col[2]; t[k + 3] = tone;
    this.n++;
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    for (const a of [this.mesh.instanceMatrix, this.team]) {
      a.clearUpdateRanges();
      if (this.n) {
        a.addUpdateRange(0, this.n * a.itemSize);
        a.needsUpdate = true;
      }
    }
  }
}

const WHITE = [1, 1, 1] as const;

/** Fixed things placed over the land. Only what is near the view is sent to the GPU, and only when the view moves. */
export class Scatter {
  readonly layers: KitLayer[];
  private near: KitLayer[];
  /** Simpler models used when zoomed out past `farZoom`. */
  private far: KitLayer[];

  constructor(private spots: Spot[], geos: BufferGeometry[], material: Material, private reach: number, private opts: { depth?: Material; squash?: number; minZoom?: number; far?: BufferGeometry[] } = {}) {
    const make = (g: BufferGeometry, i: number) => new KitLayer(g, material, Math.max(1, spots.filter((s) => s[5] === i).length), opts.depth);
    this.near = geos.map(make);
    this.far = (opts.far ?? []).map(make);
    this.layers = [...this.near, ...this.far];
  }

  refill(b: { x0: number; y0: number; x1: number; y1: number }, zoom: number): void {
    for (const l of this.layers) l.begin();
    const set = this.far.length && zoom < S.farZoom ? this.far : this.near;
    if (zoom >= (this.opts.minZoom ?? 0)) {
      const r = this.reach;
      for (const [x, y, z, s, yaw, v, rnd] of this.spots) {
        if (x < b.x0 - r || x > b.x1 + r || z < b.y0 - r || z > b.y1 + r * 1.4) continue;
        const k = this.opts.squash ? 1 + (rnd - 0.5) * this.opts.squash : 1;
        set[v].add(x, y, z, s * k, s, s * k, yaw, WHITE, this.opts.depth || this.opts.minZoom ? rnd : 0.88 + rnd * 0.24);
      }
    }
    for (const l of this.layers) l.end();
  }
}
