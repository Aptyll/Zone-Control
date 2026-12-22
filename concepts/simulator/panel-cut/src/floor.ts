import { Color, Mesh, MeshStandardMaterial, PlaneGeometry, Vector4 } from 'three';
import { MAP, TILE } from '../../../../src/config';
import { LOOK } from './style';

/**
 * The whole arena floor in one draw call. Every panel cut is a small height profile evaluated in the
 * shader, so seams stay crisp at any zoom and need no textures.
 */
const MAX_BOXES = 32;

export interface Floor {
  mesh: Mesh;
  /** Team color per tile (row * 8 + col), black for nobody. */
  owner: Color[];
  /** Soft contact shade under structures: x, z, half size, strength. */
  boxes: Vector4[];
}

const v3 = (hex: string) => {
  const c = new Color(hex);
  return `vec3(${c.r.toFixed(5)}, ${c.g.toFixed(5)}, ${c.b.toFixed(5)})`;
};

const FLOOR = /* glsl */ `
  uniform vec3 uOwner[64];
  uniform vec3 uBay[4];
  uniform vec4 uBoxes[${MAX_BOXES}];
  varying vec3 vP;
  const float T = ${TILE.toFixed(1)};
  const float N = ${MAP.tiles.toFixed(1)};
  const float SIZE = ${MAP.size.toFixed(1)};

  float rbox(vec2 p, float h, float r) { vec2 q = abs(p) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
  float seg(vec2 p, vec2 a, vec2 b) { vec2 e = b - a, w = p - a; return length(w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0)); }
  /** Groove cross-section: 1 at the bottom, 0 on the surface. w is the flat half width, b the bevel. */
  float cut(float d, float w, float b) { return 1.0 - smoothstep(w, w + b, d); }

  float tileRing(vec2 c) { vec2 m = min(c, N - 1.0 - c); return min(m.x, m.y); }

  /** Signed distance to each unit's mark: circle, chevron, square, diamond. */
  float mark(vec2 p, float ring) {
    float r = 2.5;
    if (ring < 0.5) return length(p) - r;
    if (ring < 1.5) {
      p.x = abs(p.x);
      vec2 tip = vec2(0.0, -1.25 * r), wing = vec2(0.95 * r, 0.85 * r), notch = vec2(0.0, 0.4 * r);
      float d = min(seg(p, tip, wing), seg(p, wing, notch));
      vec2 a = wing - tip, b = wing - notch;
      bool inside = a.x * (p.y - tip.y) - a.y * (p.x - tip.x) > 0.0 && b.x * (p.y - notch.y) - b.y * (p.x - notch.x) < 0.0;
      return inside ? -d : d;
    }
    if (ring < 2.5) { vec2 q = abs(p) - 0.9 * r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
    vec2 q = abs(p);
    return (q.x * 1.3 + q.y * 0.82 - 1.3 * 0.82 * r) / 1.537;
  }

  /** Depth of the panel cut at q (tile space, center 0). */
  float depthAt(vec2 q, float ring) {
    float edge = -rbox(q, 0.5 * T, 0.7);
    float h = cut(edge, 0.1, 0.42);
    if (ring < 0.5) return h;
    float inner = -rbox(q, 0.5 * T - 1.9, 0.4);
    if (ring < 1.5) {
      // slim diagonal grooves on both sides of the mark, all running the same way
      float u = abs(q.x + q.y) * 0.70711;
      float g = min(min(abs(u - 6.0), abs(u - 7.7)), abs(u - 9.4));
      return max(h, 0.75 * cut(max(g, -inner), 0.03, 0.26));
    }
    if (ring < 2.5) {
      // four thick plates around a square hub, with wide deep seams
      float cross = min(abs(q.x), abs(q.y));
      float hub = abs(rbox(q, 4.3, 0.3));
      float in4 = rbox(q, 4.3, 0.3);
      float s = in4 > 0.0 ? cut(cross, 0.12, 0.62) : 0.0;
      return max(max(h, cut(edge, 0.12, 0.8)), max(s, cut(hub, 0.1, 0.5)));
    }
    float g = min(abs(rbox(q, 9.9, 0.5)), min(abs(rbox(q, 7.5, 0.5)), abs(rbox(q, 5.1, 0.5))));
    return max(h, 0.8 * cut(g, 0.03, 0.28));
  }

  float bayDepth(vec2 q) { return max(cut(-rbox(q, 0.5 * T - 0.6, 1.2), 0.3, 0.9), 0.6 * cut(abs(rbox(q, 8.6, 0.8)), 0.07, 0.3)); }

  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }`;

const SURFACE = /* glsl */ `
  vec2 w = vP.xz;
  vec2 cell = floor(w / T);
  vec2 q = w - (cell + 0.5) * T;
  float out0 = max(max(-w.x, w.x - SIZE), max(-w.y, w.y - SIZE));
  float ring = tileRing(cell);
  bool corner = (cell.x < 0.5 || cell.x > N - 1.5) && (cell.y < 0.5 || cell.y > N - 1.5);
  vec3 alb; vec3 emit = vec3(0.0); float dep = 0.0; vec2 slope = vec2(0.0); float rough = ${LOOK.roughness.toFixed(3)};
  const float E = 0.05;
  float px = max(fwidth(w.x), 1e-4);
  if (out0 > 0.0) {
    // narrow frame, then a plain fade to near black
    float f = smoothstep(3.4 + px, 3.4 - px, out0);
    dep = max(cut(abs(out0), 0.2, 0.5), cut(abs(out0 - 3.4), 0.1, 0.4)) * smoothstep(4.4, 3.8, out0);
    alb = mix(${v3(LOOK.outside)} * mix(1.0, 0.0, smoothstep(3.0, 26.0, out0)), ${v3(LOOK.frame)}, f);
    rough = 0.85;
  } else if (corner) {
    dep = bayDepth(q);
    slope = vec2(bayDepth(q + vec2(E, 0)) - bayDepth(q - vec2(E, 0)), bayDepth(q + vec2(0, E)) - bayDepth(q - vec2(0, E)));
    alb = ${v3(LOOK.bay)};
    int b = w.x < 0.5 * SIZE ? (w.y > 0.5 * SIZE ? 0 : 1) : (w.y < 0.5 * SIZE ? 2 : 3);
    // corner brackets in the owner's color and two upward chevrons: this is where you upgrade
    vec2 a = abs(q);
    float line = smoothstep(0.13 + px, 0.13, abs(rbox(q, 9.6, 0.8))) * step(6.6, min(a.x, a.y));
    float ch = min(seg(vec2(a.x, q.y), vec2(0, -2.6), vec2(3.2, 0.4)), seg(vec2(a.x, q.y), vec2(0, 0.2), vec2(3.2, 3.2)));
    float cm = smoothstep(0.42 + px, 0.42, ch);
    emit = uBay[b] * (line * 0.5 + cm * 0.16);
  } else {
    dep = depthAt(q, ring);
    slope = vec2(depthAt(q + vec2(E, 0), ring) - depthAt(q - vec2(E, 0), ring), depthAt(q + vec2(0, E), ring) - depthAt(q - vec2(0, E), ring));
    alb = ring < 0.5 ? ${v3(LOOK.tiles[0])} : ring < 1.5 ? ${v3(LOOK.tiles[1])} : ring < 2.5 ? ${v3(LOOK.tiles[2])} : ${v3(LOOK.tiles[3])};
    if (ring > 2.5) alb *= 1.0 + 0.05 * (step(rbox(q, 9.9, 0.5), 0.0) + step(rbox(q, 7.5, 0.5), 0.0) + step(rbox(q, 5.1, 0.5), 0.0));
    // the mark is a flush inlay: a touch lighter and smoother, with a hairline joint
    float m = mark(q, ring);
    float inlay = smoothstep(px * 0.7, -px * 0.7, m);
    alb *= 1.0 + inlay * ${LOOK.symbol.toFixed(3)};
    rough -= inlay * 0.12;
    dep = max(dep, 0.4 * cut(abs(m), 0.02, 0.12));
    // the owner's line sits just inside the bevel
    vec3 own = uOwner[int(cell.y * N + cell.x + 0.5)];
    float e = -rbox(q, 0.5 * T, 0.7);
    float ownLine = smoothstep(0.08 + px, 0.08, abs(e - 1.0));
    emit = own * ownLine * ${LOOK.teamLine.toFixed(3)};
    alb *= 1.0 - 0.8 * ownLine * step(0.001, dot(own, vec3(1.0)));
  }
  // only a trace of surface: broad tone drift and a very fine grain
  float grain = noise(w * 9.0) * 0.5 + noise(w * 23.0) * 0.5;
  alb *= 0.97 + 0.06 * noise(w * 0.35);
  rough += (grain - 0.5) * 0.14;
  alb *= mix(1.0, 0.3, dep * dep);
  float shade = 1.0;
  for (int i = 0; i < ${MAX_BOXES}; i++) {
    vec4 b = uBoxes[i];
    if (b.w <= 0.0) continue;
    float d = max(rbox(w - b.xy, b.z, 0.4), 0.0);
    shade *= 1.0 - b.w * exp(-d * 1.1);
  }
  diffuseColor.rgb = alb * shade;`;

export function createFloor(): Floor {
  const owner = Array.from({ length: 64 }, () => new Color(0, 0, 0));
  const boxes = Array.from({ length: MAX_BOXES }, () => new Vector4());
  const bay = Array.from({ length: 4 }, () => new Color(0, 0, 0));
  const mat = new MeshStandardMaterial({ roughness: LOOK.roughness, metalness: 0 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uOwner: { value: owner }, uBay: { value: bay }, uBoxes: { value: boxes } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FLOOR}`)
      .replace('#include <map_fragment>', SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough, 0.3, 1.0);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(mat3(viewMatrix) * normalize(vec3(slope.x * 4.5, 1.0, slope.y * 4.5)));')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += emit;')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= mix(1.0, 0.5, dep) * shade; reflectedLight.indirectSpecular *= (1.0 - dep) * shade * (1.0 - smoothstep(3.3, 3.6, out0));');
  };
  const mesh = new Mesh(new PlaneGeometry(MAP.size + 400, MAP.size + 400), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(MAP.size / 2, 0, MAP.size / 2);
  mesh.receiveShadow = true;
  mesh.userData.bay = bay;
  return { mesh, owner, boxes };
}
