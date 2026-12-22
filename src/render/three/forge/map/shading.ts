import { Color, MeshStandardMaterial, type DataArrayTexture, type IUniform, type Texture } from 'three';
import { MAP } from '../../../../config';
import { MAP_STYLE as S } from './style';

export type Uniforms = Record<string, IUniform>;

/** Uniform objects shared by every forge map material, so one write reaches all of them. */
export const shared: Uniforms = {
  uTime: { value: 0 },
  uKitColor: { value: null as DataArrayTexture | null },
  uKitData: { value: null as DataArrayTexture | null },
  uWeights: { value: null as Texture | null },
  uMacro: { value: null as Texture | null },
  uHaze: { value: new Color(S.haze.color) },
  uMist: { value: new Color(S.haze.mist) },
};

const f = (n: number) => n.toFixed(5);

/** Distance haze and valley mist, applied to lit color before tone mapping. */
export const HAZE_GLSL = /* glsl */ `
  uniform vec3 uHaze;
  uniform vec3 uMist;
  vec3 forgeHaze(vec3 col, vec3 w) {
    vec2 o = max(max(-w.xz, w.xz - ${f(MAP.size)}), 0.0);
    float d = length(o);
    float low = (1.0 - smoothstep(-8.0, 7.0, w.y)) * smoothstep(4.0, 80.0, d);
    col = mix(col, uMist * 0.35, low * ${f(S.haze.mistAmount)});
    float far = smoothstep(${f(S.haze.near)}, ${f(S.haze.far)}, d);
    return mix(col, uHaze, far * ${f(S.haze.strength)});
  }
`;

/** Repeats per world unit for each kit layer: rock, scree, soil, grass, paint, iron, concrete, timber. */
const KIT_SCALE = [1 / 9, 1 / 6.5, 1 / 9, 1 / 6, 1 / 2.6, 1 / 4, 1 / 7, 1 / 4.5];

export const KIT_GLSL = /* glsl */ `
  precision highp sampler2DArray;
  uniform sampler2DArray uKitColor;
  uniform sampler2DArray uKitData;
  float kitScale(float layer) {
    ${KIT_SCALE.map((s, i) => `if (layer < ${i}.5) return ${f(s)};`).join('\n    ')}
    return 0.2;
  }
  /** Samples a kit layer from three sides. Returns albedo, writes the world normal and roughness. */
  vec3 kitTriplanar(float layer, vec3 p, vec3 n, float bump, out vec3 wn, out float rough) {
    vec3 b = pow(abs(n), vec3(5.0));
    b /= b.x + b.y + b.z;
    p *= kitScale(layer);
    vec3 c = vec3(0.0);
    vec3 dn = vec3(0.0);
    rough = 0.0;
    vec2 ux = vec2(p.z, -p.y), uy = p.xz, uz = vec2(p.x, -p.y);
    if (b.x > 0.02) {
      c += b.x * texture(uKitColor, vec3(ux, layer)).rgb;
      vec3 d = texture(uKitData, vec3(ux, layer)).rgb;
      rough += b.x * d.z;
      vec2 t = (d.xy * 2.0 - 1.0) * bump;
      dn += b.x * vec3(0.0, t.y, t.x);
    }
    if (b.y > 0.02) {
      c += b.y * texture(uKitColor, vec3(uy, layer)).rgb;
      vec3 d = texture(uKitData, vec3(uy, layer)).rgb;
      rough += b.y * d.z;
      vec2 t = (d.xy * 2.0 - 1.0) * bump;
      dn += b.y * vec3(t.x, 0.0, -t.y);
    }
    if (b.z > 0.02) {
      c += b.z * texture(uKitColor, vec3(uz, layer)).rgb;
      vec3 d = texture(uKitData, vec3(uz, layer)).rgb;
      rough += b.z * d.z;
      vec2 t = (d.xy * 2.0 - 1.0) * bump;
      dn += b.z * vec3(t.x, t.y, 0.0);
    }
    float w = max(b.x * step(0.02, b.x) + b.y * step(0.02, b.y) + b.z * step(0.02, b.z), 0.001);
    wn = normalize(n + dn / w);
    rough /= w;
    return c / w;
  }
`;

/** The loose ground covers, shared by the terrain and by the tops of the cliffs that stand in it. */
export const GROUND_GLSL = /* glsl */ `
  uniform sampler2D uWeights;
  /** Two turned, unevenly scaled samples hide the repeat; the pull toward the average keeps it from reading as a mosaic. */
  vec3 groundScree(vec2 p) {
    vec3 a = texture(uKitColor, vec3(p * ${f(1 / 4.6)}, 1.0)).rgb;
    vec3 b = texture(uKitColor, vec3(mat2(0.8, 0.6, -0.6, 0.8) * p * ${f(1 / 7.3)}, 1.0)).rgb;
    float k = smoothstep(0.35, 0.65, texture(uKitColor, vec3(p * ${f(1 / 37)}, 2.0)).g * 2.2);
    vec3 avg = textureLod(uKitColor, vec3(0.5, 0.5, 1.0), 9.0).rgb;
    return mix(mix(a, b, k), avg, ${f(S.ground.screeCalm)}) * ${f(S.ground.scree)};
  }
  vec3 groundSoil(vec2 p) {
    vec3 c = texture(uKitColor, vec3(p * ${f(1 / 9)}, 2.0)).rgb * (0.6 + 0.9 * texture(uKitColor, vec3(p.yx * ${f(1 / 53)}, 2.0)).g);
    return mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))), ${f(S.ground.soilGrey)}) * ${f(S.ground.soil)};
  }
  vec3 groundTurf(vec2 p) {
    vec3 avg = textureLod(uKitColor, vec3(0.5, 0.5, 3.0), 9.0).rgb;
    vec3 c = mix(texture(uKitColor, vec3(p * ${f(1 / 6)}, 3.0)).rgb, avg, ${f(S.ground.turfCalm)}) * (0.55 + 1.6 * texture(uKitColor, vec3(p.yx * ${f(1 / 41)}, 3.0)).g);
    return mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))), ${f(S.ground.turfGrey)}) * ${f(S.ground.turf)};
  }
`;

export interface PatchOptions {
  uniforms?: Uniforms;
  /** Declarations for the vertex stage. */
  vertexHead?: string;
  /** Runs after `transformed` exists; may move it (object space). */
  vertexMove?: string;
  /** Runs after the world position is known (`forgeW`). */
  vertexEnd?: string;
  fragmentHead?: string;
  /**
   * Computes the surface. In scope: `vForgeW` world position, `vForgeN` world normal.
   * Must write `diffuseColor`, `sRough`, `sMetal`, `sAO`, `sNormal` (world) and may write `sEmit`.
   */
  surface: string;
  key: string;
}

/**
 * A MeshStandardMaterial whose surface comes from our own code. Keeping three's lighting means
 * shadows, the environment map and tone mapping stay the same as for the units.
 */
export function forgeMaterial(o: PatchOptions): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0 });
  m.customProgramCacheKey = () => `forge-${o.key}`;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, o.uniforms ?? {});
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vForgeW;\nvarying vec3 vForgeN;\nuniform float uTime;\n${o.vertexHead ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vertexMove ?? ''}`)
      .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
        vec4 forgeW = vec4(transformed, 1.0);
        vec3 forgeN = objectNormal;
        #ifdef USE_INSTANCING
          forgeW = instanceMatrix * forgeW;
          mat3 fim = mat3(instanceMatrix);
          forgeN /= vec3(dot(fim[0], fim[0]), dot(fim[1], fim[1]), dot(fim[2], fim[2]));
          forgeN = fim * forgeN;
        #endif
        forgeW = modelMatrix * forgeW;
        vForgeW = forgeW.xyz;
        vForgeN = normalize(mat3(modelMatrix) * forgeN);
        ${o.vertexEnd ?? ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vForgeW;\nvarying vec3 vForgeN;\nuniform float uTime;\n${HAZE_GLSL}\n${KIT_GLSL}\n${GROUND_GLSL}\n${o.fragmentHead ?? ''}`)
      .replace('#include <map_fragment>', /* glsl */ `
        float sRough = 0.9;
        float sMetal = 0.0;
        float sAO = 1.0;
        vec3 sEmit = vec3(0.0);
        vec3 sNormal = normalize(vForgeN);
        { ${o.surface} }`)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(sRough, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = sMetal;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(sNormal, 0.0)).xyz);\nnonPerturbedNormal = normal;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += sEmit;')
      .replace('#include <aomap_fragment>', /* glsl */ `
        reflectedLight.indirectDiffuse *= sAO;
        reflectedLight.indirectSpecular *= sAO;
        reflectedLight.directSpecular *= mix(0.4, 1.0, sAO);`)
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = forgeHaze(gl_FragColor.rgb, vForgeW);\n#include <tonemapping_fragment>');
  };
  return m;
}
