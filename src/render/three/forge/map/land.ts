import { BufferAttribute, BufferGeometry, Color, Mesh, PlaneGeometry, type Texture } from 'three';
import { MAP } from '../../../../config';
import type { Layout } from './assets';
import { forgeMaterial } from './shading';
import { MAP_STYLE as S } from './style';

const f = (n: number) => n.toFixed(5);

/** The quarry heightfield, blended from rock, scree, soil and turf. */
export function createTerrain(layout: Layout, heights: Int16Array, light: Texture): Mesh {
  const L = layout.lines;
  const n = L.length;
  const at = (i: number) => L[Math.max(0, Math.min(n - 1, i))];
  const pos = new Float32Array(n * n * 3);
  const h = (i: number, j: number) => heights[Math.max(0, Math.min(n - 1, j)) * n + Math.max(0, Math.min(n - 1, i))] / 100;
  const nor = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const o = (j * n + i) * 3;
      pos[o] = L[i];
      pos[o + 1] = h(i, j);
      pos[o + 2] = L[j];
      const dx = (h(i + 1, j) - h(i - 1, j)) / (at(i + 1) - at(i - 1));
      const dz = (h(i, j + 1) - h(i, j - 1)) / (at(j + 1) - at(j - 1));
      const l = Math.hypot(dx, 1, dz);
      nor[o] = -dx / l;
      nor[o + 1] = 1 / l;
      nor[o + 2] = -dz / l;
    }
  }
  const idx = new Uint32Array((n - 1) * (n - 1) * 6);
  let k = 0;
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      // split along the flatter diagonal so ridges stay crisp
      if (Math.abs(h(i, j) - h(i + 1, j + 1)) < Math.abs(h(i + 1, j) - h(i, j + 1))) idx.set([a, a + n, a + n + 1, a, a + n + 1, a + 1], k);
      else idx.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], k);
      k += 6;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setIndex(new BufferAttribute(idx, 1));
  const mat = forgeMaterial({
    key: 'terrain',
    uniforms: { uLight: { value: light } },
    fragmentHead: 'uniform sampler2D uLight;',
    surface: /* glsl */ `
      vec2 uv = (vForgeW.xz - ${f(layout.origin)}) / ${f(layout.span)};
      vec3 w = texture2D(uWeights, uv).rgb;
      vec3 li = texture2D(uLight, uv).rgb;
      vec3 n = normalize(vForgeN);
      float wr = clamp(1.0 - w.r - w.g - w.b, 0.0, 1.0);
      wr = max(wr, smoothstep(0.80, 0.62, n.y) * (1.0 - smoothstep(0.3, 0.7, w.r)));      // steep loose slate stays loose
      vec2 p = vForgeW.xz;
      vec3 c1 = groundScree(p), c2 = groundSoil(p), c3 = groundTurf(p);
      vec3 d1 = texture(uKitData, vec3(p * ${f(1 / 4.6)}, 1.0)).rgb;
      vec3 d2 = texture(uKitData, vec3(p * ${f(1 / 9)}, 2.0)).rgb;
      vec3 d3 = texture(uKitData, vec3(p * ${f(1 / 6)}, 3.0)).rgb;
      vec3 rn; float rr;
      vec3 c0 = kitTriplanar(0.0, vForgeW, n, 1.0, rn, rr);
      // lighter, rougher layers win at the borders, so edges look scattered instead of airbrushed
      vec4 k = vec4(wr, w.r, w.g, w.b) * (vec4(c0.g, c1.g * 2.4, c2.g * 1.6, c3.g * 2.3) + 0.12);
      float top = max(max(k.x, k.y), max(k.z, k.w));
      k = max(k - top * 0.55, 0.0);
      k /= k.x + k.y + k.z + k.w;
      vec3 alb = c0 * 0.62 * k.x + c1 * k.y + c2 * k.z + c3 * k.w;
      vec2 nx = ((d1.xy * k.y + d2.xy * k.z + d3.xy * k.w) * 2.0 - (k.y + k.z + k.w));
      sNormal = normalize(mix(n, rn, k.x) + vec3(nx.x, 0.0, -nx.y));
      sRough = rr * k.x + d1.z * k.y + d2.z * k.z + d3.z * k.w;
      alb *= 0.50 + 0.95 * li.b;
      // wet band at the waterline
      float wetness = smoothstep(${f(layout.water + 0.9)}, ${f(layout.water + 0.1)}, vForgeW.y);
      alb *= mix(1.0, 0.58, wetness);
      sRough = mix(sRough, 0.35, wetness);
      sAO = li.r;
      alb *= mix(0.5, 1.0, li.r);
      diffuseColor.rgb = alb;`,
  });
  const m = new Mesh(g, mat);
  m.castShadow = m.receiveShadow = true;
  m.frustumCulled = false;
  return m;
}

/**
 * Still quarry water. The camera never turns, so the mirror direction is fixed and a few steps through
 * a coarse height map are enough to reflect the shore, the trees and the board's own wall.
 */
export function createWater(layout: Layout, light: Texture, waves: Texture, tall: Texture, pitchDeg: number): Mesh {
  const g = new PlaneGeometry(layout.span, layout.span, 1, 1);
  g.rotateX(-Math.PI / 2);
  const w = S.water;
  const rise = Math.tan((pitchDeg * Math.PI) / 180);
  const mat = forgeMaterial({
    key: 'water',
    uniforms: {
      uLight: { value: light },
      uWaves: { value: waves },
      uTall: { value: tall },
      uDeep: { value: new Color(w.deep) },
      uShallow: { value: new Color(w.shallow) },
      uFoam: { value: new Color(w.foam) },
      uSkyA: { value: new Color(w.skyDark) },
      uSkyB: { value: new Color(w.skyLight) },
      uShore: { value: new Color(w.shore) },
    },
    fragmentHead: /* glsl */ `
      uniform sampler2D uLight; uniform sampler2D uWaves; uniform sampler2D uTall;
      uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uFoam; uniform vec3 uSkyA; uniform vec3 uSkyB; uniform vec3 uShore;
      float tallAt(vec2 p) { return texture2D(uTall, (p - ${f(layout.origin)}) / ${f(layout.span)}).r * 80.0 - 20.0; }`,
    surface: /* glsl */ `
      vec2 p = vForgeW.xz;
      vec2 uv = (p - ${f(layout.origin)}) / ${f(layout.span)};
      float depth = clamp((0.857 - texture2D(uLight, uv).g) * 14.0, 0.0, 12.0);
      float t = uTime * ${f(w.speed)};
      vec3 a = texture2D(uWaves, p * ${f(w.scale)} + vec2(t, t * 0.6)).rgb;
      vec3 b = texture2D(uWaves, mat2(0.87, 0.49, -0.49, 0.87) * p * ${f(w.scale * 1.73)} + vec2(-t * 0.5, t * 1.3)).rgb;
      vec3 c = texture2D(uWaves, p * ${f(1 / 170)} + vec2(t * 0.1, -t * 0.07)).rgb;
      // wind patches: near mirror in places, ruffled in others
      float gust = smoothstep(0.30, 0.75, c.b);
      vec2 n = ((a.xy + b.xy) - 1.0) * mix(0.06, 0.20, gust);
      sNormal = normalize(vec3(n.x, 1.0, -n.y));
      vec3 col = mix(uShallow, uDeep, 1.0 - exp(-depth * 0.5));
      // mirror: walk away from the viewer and up; the first thing taller than the ray is what we see
      float hit = 0.0;
      vec2 wob = n * 4.0;
      for (int i = 1; i <= 12; i++) {
        float d = float(i * i) * 0.09 + 0.3;
        float over = tallAt(p + vec2(wob.x * d * 0.45, -d + wob.y * (0.4 + d * 0.35))) - (vForgeW.y + d * ${f(rise)});
        hit = max(hit, smoothstep(-0.8, 1.2, over));
      }
      float cloud = smoothstep(0.25, 0.75, texture2D(uWaves, p * ${f(1 / 260)} + n * 0.2 + vec2(uTime * 0.0012, 0.0)).b);
      vec3 sky = mix(uSkyA, uSkyB, cloud) * (1.0 + (n.x * -1.2 + n.y * 0.9) * 2.6);
      vec3 mirror = mix(sky, uShore, hit);
      // a thin broken line where the ripples touch the bank
      float lap = depth + (a.x + b.y - 1.0) * 0.5 + 0.06 * sin(uTime * 0.7 + p.x * 0.3 + p.y * 0.2);
      // the same line where the water meets the board's own walls
      vec2 bo = max(max(-p, p - ${f(MAP.size)}), 0.0);
      float quay = length(bo) + (a.x + b.y - 1.0) * 0.22;
      float edge = max(smoothstep(0.0, 0.10, lap) * smoothstep(0.42, 0.14, lap), smoothstep(1.35, 1.0, quay) * smoothstep(0.6, 0.9, quay) * 0.32 * smoothstep(0.35, 0.65, c.b + (a.b - 0.5) * 0.5));
      sEmit = mirror * ${f(w.mirror)} * (1.0 - edge * 0.7) * (1.0 - 0.35 * exp(-depth * 0.9));
      diffuseColor.rgb = mix(col, uFoam, edge * 0.5);
      diffuseColor.a = clamp(max(1.0 - exp(-max(lap, 0.0) * ${f(w.murk)}), edge * 0.35) + hit * 0.25 * smoothstep(0.1, 0.8, depth), 0.0, 1.0);
      sRough = mix(${f(w.roughness)}, 0.3, gust) + edge * 0.4;`,
  });
  const m = new Mesh(g, mat);
  mat.transparent = true;
  m.renderOrder = -5;
  m.position.set(layout.origin + layout.span / 2, layout.water, layout.origin + layout.span / 2);
  m.receiveShadow = true;
  m.frustumCulled = false;
  return m;
}
