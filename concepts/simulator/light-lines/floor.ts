import { Color, DataTexture, FloatType, Matrix4, Mesh, MeshStandardMaterial, NearestFilter, PlaneGeometry, RGBAFormat, Vector2, type Texture } from 'three';
import { LOOK } from './style';

const col = (c: string) => new Color(c);

/** The whole board in one plane: panels, seams, inlaid line patterns, symbols, border and bays. */
export function createFloor(symbols: Texture) {
  const F = LOOK.floor;
  const held = new DataTexture(new Float32Array(64 * 4), 8, 8, RGBAFormat, FloatType);
  held.minFilter = held.magFilter = NearestFilter;
  const u = {
    uRing: { value: F.ring.map(col) },
    uBorder: { value: col(F.border) },
    uBay: { value: col(F.bay) },
    uHeld: { value: held },
    uSym: { value: symbols },
    uRefl: { value: null as Texture | null },
    uReflM: { value: new Matrix4() },
    uReflPx: { value: new Vector2() },
    uPx: { value: 0.1 },
    uBayCol: { value: [new Color(), new Color(), new Color(), new Color()] },
  };
  const mat = new MeshStandardMaterial({ roughness: 0.5, metalness: 0.1 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vW;
        uniform vec3 uRing[4], uBorder, uBay, uBayCol[4];
        uniform sampler2D uHeld, uSym, uRefl;
        uniform mat4 uReflM;
        uniform vec2 uReflPx;
        uniform float uPx;
        const float T = 25.0;
        // coverage of a line of half width w at distance d, correct even when thinner than a pixel
        float ln(float d, float w) {
          return clamp((w - abs(d)) / uPx + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / uPx);
        }
        float rep(float x, float p) { return (fract(x / p + 0.5) - 0.5) * p; }
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float sym(vec2 q, float k, float size) {
          vec2 t = q / size + 0.5;
          if (t.x < 0.0 || t.x > 1.0 || t.y < 0.0 || t.y > 1.0) return 0.0;
          return textureGrad(uSym, vec2((t.x + k) / 5.0, t.y), vec2(uPx / size / 5.0, 0.0), vec2(0.0, uPx / size)).a;
        }
        float hexEdge(vec2 p) {
          const vec2 r = vec2(1.0, 1.7320508);
          vec2 a = mod(p, r) - r * 0.5;
          vec2 b = mod(p - r * 0.5, r) - r * 0.5;
          vec2 g = abs(dot(a, a) < dot(b, b) ? a : b);
          return 0.5 - max(g.x, dot(g, r * 0.5));
        }
        vec3 gGlow;
        float gKeep;`)
      .replace('#include <map_fragment>', /* glsl */ `
        gGlow = vec3(0.0);
        gKeep = 1.0; // 0 removes even the soft sheen, for seams and the void
        vec2 P = vW.xz;
        vec2 ti = floor(P / T);
        vec2 q = P - (ti + 0.5) * T;
        vec2 e = min(ti, 7.0 - ti);
        float ring = min(e.x, e.y);
        bool corner = e.x == 0.0 && e.y == 0.0;
        bool board = ring >= 0.0;
        float lw = ${F.lineWidth.toFixed(3)};
        float edge = 12.5 - max(abs(q.x), abs(q.y));
        vec3 c;
        // distance outside the cross-shaped playfield
        vec2 o = abs(P - 100.0);
        float outX = max(o.x - 100.0, o.y - 75.0), outY = max(o.x - 75.0, o.y - 100.0);
        float outside = min(outX, outY);
        if (board && !corner) {
          int r = int(ring);
          c = uRing[r] * (0.96 + 0.08 * hash(ti));
          vec3 base = c;
          float rr = length(q);
          float pat = 0.0;
          float inner = edge - 1.9;
          if (r == 0) {
            pat = max(ln(rep(q.x, 4.24) - 2.12, lw), ln(rep(q.x, 4.24) + 2.12, lw));
            pat = max(pat, max(ln(rep(q.y, 4.24) - 2.12, lw), ln(rep(q.y, 4.24) + 2.12, lw)));
          } else if (r == 1) {
            // swept lines that point at the middle of the board
            vec2 d = ti - 3.5;
            vec2 v = abs(d.x) > abs(d.y) ? vec2(q.y, q.x * sign(d.x)) : vec2(q.x, q.y * sign(d.y));
            pat = ln(rep((v.y - abs(v.x) * 0.75) * 0.8, 2.3), lw);
          } else if (r == 2) {
            pat = ln(hexEdge(q / 4.6) * 4.6, lw);
          } else {
            pat = ln(rep(rr, 2.1), lw) * step(rr, 10.8);
            float ray = min(abs(q.x), abs(q.y));
            pat = max(pat, ln(ray, lw));
          }
          pat *= clamp(inner / uPx, 0.0, 1.0);
          pat *= smoothstep(4.3, 5.0, rr);
          // every tile shares the same thin frame
          pat = max(pat, ln(inner, lw) * step(-0.2, inner));
          c += base * pat * ${F.lineLift.toFixed(3)};
          c += base * sym(q, ring, 7.0) * ${F.symbolLift.toFixed(3)};
          // soft bevel: north and west rims catch light, the others fall away
          float rim = smoothstep(0.75, 0.2, edge);
          vec2 n = abs(q.x) > abs(q.y) ? vec2(sign(q.x), 0.0) : vec2(0.0, sign(q.y));
          c *= 1.0 + rim * 0.38 * dot(n, vec2(-0.7, 0.5));
          float seam = clamp((${F.seam.toFixed(3)} - edge) / uPx + 0.5, 0.0, 1.0);
          gKeep = 1.0 - seam * 0.9;
          vec4 h = texelFetch(uHeld, ivec2(ti), 0);
          float hl = ln(edge - 0.8, 0.075) + 0.07 * smoothstep(1.3, 0.0, abs(edge - 0.8)) * step(0.2, edge);
          gGlow += h.rgb * h.a * hl * ${F.heldLine.toFixed(3)};
        } else {
          c = uBorder;
          float b = outside;
          float lim = ${F.borderWidth.toFixed(3)};
          if (corner) {
            int k = P.x < 100.0 ? (P.y > 100.0 ? 0 : 1) : (P.y < 100.0 ? 2 : 3);
            vec2 m = (vec2(P.x < 100.0 ? 1.0 : -1.0, P.y < 100.0 ? 1.0 : -1.0));
            float pe = 10.6 - max(abs(q.x), abs(q.y));
            // clipped outer corner, so a bay never reads as a playable tile
            pe = min(pe, (15.4 + dot(q, m)) * 0.7071);
            float inb = clamp(pe / uPx + 0.5, 0.0, 1.0);
            c = mix(c, uBay, inb);
            c += uBay * 1.1 * sym(q, 4.0, 8.0);
            float br = ln(pe - 0.7, 0.1) * smoothstep(5.0, 7.0, min(abs(q.x), abs(q.y)));
            gGlow += uBayCol[k] * br * 0.35;
            float cut = -(dot(q, m) + 19.2) * 0.7071;
            gKeep = 1.0 - 0.88 * clamp(cut / uPx + 0.5, 0.0, 1.0);
          } else {
            c += uBorder * 1.4 * ln(b - lim + 0.5, 0.07);
            gKeep = 1.0 - 0.88 * clamp((b - lim) / uPx + 0.5, 0.0, 1.0);
          }
        }
        diffuseColor.rgb = c;`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        totalEmissiveRadiance += gGlow;
        {
          vec4 rp = uReflM * vec4(vW, 1.0);
          vec2 uv = rp.xy / rp.w * 0.5 + 0.5;
          vec3 acc = vec3(0.0);
          for (int i = 0; i < 16; i++) {
            float a = float(i) * 2.39996, d = sqrt((float(i) + 0.5) / 16.0);
            acc += min(textureLod(uRefl, uv + vec2(cos(a), sin(a) * 1.5) * d * 0.17 * uReflPx, log2(max(1.0, 0.07 / (uPx * 2.0)))).rgb, vec3(1.5));
          }
          float on = board && !corner ? 1.0 : 0.25;
          totalEmissiveRadiance += acc / 16.0 * ${F.reflect.toFixed(3)} * on;
        }`)
      .replace('#include <opaque_fragment>', 'outgoingLight *= gKeep;\n#include <opaque_fragment>');
  };
  const mesh = new Mesh(new PlaneGeometry(700, 700), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(100, 0, 100);
  mesh.receiveShadow = true;
  return { mesh, u, held };
}
