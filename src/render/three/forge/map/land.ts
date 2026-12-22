import { BufferAttribute, BufferGeometry, Color, Mesh, PlaneGeometry, type Texture } from 'three';
import type { Layout } from './assets';
import { forgeMaterial } from './shading';
import { MAP_STYLE as S } from './style';

const f = (n: number) => n.toFixed(5);

/** The quarry heightfield, blended from rock, scree, soil and turf. */
export function createTerrain(layout: Layout, heights: Int16Array, weights: Texture, light: Texture): Mesh {
  const n = layout.grid;
  const cell = layout.span / (n - 1);
  const pos = new Float32Array(n * n * 3);
  const h = (i: number, j: number) => heights[Math.max(0, Math.min(n - 1, j)) * n + Math.max(0, Math.min(n - 1, i))] / 100;
  const nor = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const o = (j * n + i) * 3;
      pos[o] = layout.origin + i * cell;
      pos[o + 1] = h(i, j);
      pos[o + 2] = layout.origin + j * cell;
      const dx = (h(i + 1, j) - h(i - 1, j)) / (2 * cell);
      const dz = (h(i, j + 1) - h(i, j - 1)) / (2 * cell);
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
    uniforms: { uWeights: { value: weights }, uLight: { value: light } },
    fragmentHead: 'uniform sampler2D uWeights;\nuniform sampler2D uLight;',
    surface: /* glsl */ `
      vec2 uv = (vForgeW.xz - ${f(layout.origin)}) / ${f(layout.span)};
      vec3 w = texture2D(uWeights, uv).rgb;
      vec3 li = texture2D(uLight, uv).rgb;
      vec3 n = normalize(vForgeN);
      float wr = clamp(1.0 - w.r - w.g - w.b, 0.0, 1.0);
      wr = max(wr, smoothstep(0.80, 0.62, n.y));
      vec2 p = vForgeW.xz;
      vec3 c1 = texture(uKitColor, vec3(p * ${f(1 / 6.5)}, 1.0)).rgb;
      vec3 c2 = texture(uKitColor, vec3(p * ${f(1 / 9)}, 2.0)).rgb;
      vec3 c3 = texture(uKitColor, vec3(p * ${f(1 / 6)}, 3.0)).rgb;
      // a second, larger sample breaks up the repeat
      c3 *= 0.55 + 1.6 * texture(uKitColor, vec3(p.yx * ${f(1 / 41)}, 3.0)).g;
      c2 *= 0.6 + 0.9 * texture(uKitColor, vec3(p.yx * ${f(1 / 53)}, 2.0)).g;
      vec3 d1 = texture(uKitData, vec3(p * ${f(1 / 6.5)}, 1.0)).rgb;
      vec3 d2 = texture(uKitData, vec3(p * ${f(1 / 9)}, 2.0)).rgb;
      vec3 d3 = texture(uKitData, vec3(p * ${f(1 / 6)}, 3.0)).rgb;
      vec3 rn; float rr;
      vec3 c0 = kitTriplanar(0.0, vForgeW, n, 1.0, rn, rr);
      // lighter, rougher layers win at the borders, so edges look scattered instead of airbrushed
      vec4 k = vec4(wr, w.r, w.g, w.b) * (vec4(c0.g, c1.g * 1.2, c2.g, c3.g * 1.7) + 0.12);
      float top = max(max(k.x, k.y), max(k.z, k.w));
      k = max(k - top * 0.55, 0.0);
      k /= k.x + k.y + k.z + k.w;
      vec3 alb = c0 * 0.62 * k.x + c1 * 0.55 * k.y + c2 * 0.62 * k.z + c3 * 0.8 * k.w;
      vec2 nx = ((d1.xy * k.y + d2.xy * k.z + d3.xy * k.w) * 2.0 - (k.y + k.z + k.w));
      sNormal = normalize(mix(n, rn, k.x) + vec3(nx.x, 0.0, -nx.y));
      sRough = rr * k.x + d1.z * k.y + d2.z * k.z + d3.z * k.w;
      alb *= 0.72 + 0.56 * li.b;
      // wet band at the waterline
      float wetness = smoothstep(${f(layout.water + 0.9)}, ${f(layout.water + 0.1)}, vForgeW.y);
      alb *= mix(1.0, 0.42, wetness);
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

/** Still quarry water: depth tint from the terrain, slow crossing ripples, drifting wind patches, a pale edge. */
export function createWater(layout: Layout, light: Texture, waves: Texture): Mesh {
  const g = new PlaneGeometry(layout.span, layout.span, 1, 1);
  g.rotateX(-Math.PI / 2);
  const w = S.water;
  const mat = forgeMaterial({
    key: 'water',
    uniforms: {
      uLight: { value: light },
      uWaves: { value: waves },
      uDeep: { value: new Color(w.deep) },
      uShallow: { value: new Color(w.shallow) },
      uFoam: { value: new Color(w.foam) },
    },
    fragmentHead: 'uniform sampler2D uLight;\nuniform sampler2D uWaves;\nuniform vec3 uDeep;\nuniform vec3 uShallow;\nuniform vec3 uFoam;',
    surface: /* glsl */ `
      vec2 p = vForgeW.xz;
      vec2 uv = (p - ${f(layout.origin)}) / ${f(layout.span)};
      float depth = clamp((0.857 - texture2D(uLight, uv).g) * 14.0, 0.0, 12.0);
      float t = uTime * ${f(w.speed)};
      vec3 a = texture2D(uWaves, p * ${f(w.scale)} + vec2(t, t * 0.6)).rgb;
      vec3 b = texture2D(uWaves, p.yx * ${f(w.scale * 1.7)} + vec2(-t * 0.8, t * 1.1)).rgb;
      vec3 c = texture2D(uWaves, p * ${f(w.scale * 0.23)} + vec2(t * 0.35, -t * 0.2)).rgb;
      // wind patches: calm mirror in places, ruffled in others
      float gust = smoothstep(0.35, 0.8, c.b);
      vec2 n = ((a.xy + b.yx) - 1.0) * mix(0.10, 0.34, gust) + (c.xy - 0.5) * 0.12;
      sNormal = normalize(vec3(n.x, 1.0, -n.y));
      vec3 col = mix(uShallow, uDeep, 1.0 - exp(-depth * 0.55));
      float edge = smoothstep(0.55, 0.05, depth + (a.b - 0.5) * 0.7);
      col = mix(col, uFoam, edge * 0.35);
      diffuseColor.rgb = col;
      sRough = mix(${f(w.roughness)}, 0.32, gust) + edge * 0.4;`,
  });
  const m = new Mesh(g, mat);
  m.position.set(layout.origin + layout.span / 2, layout.water, layout.origin + layout.span / 2);
  m.receiveShadow = true;
  m.frustumCulled = false;
  return m;
}
