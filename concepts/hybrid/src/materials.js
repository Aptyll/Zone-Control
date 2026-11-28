// Shaders for the hybrid look (Night Board base, neon rims, diorama depth, holo overlays).
// Pieces are shaded in sRGB space so the art bible's rules apply literally:
// top faces stay within 85 to 100% of the flat team color, side faces sit near 42%.
// The result is converted to linear at the end so post-processing (bloom) works.
// Only effects write values above 1.0, so only effects cross the bloom threshold.

import * as THREE from 'three';
import { GROUND, TEAMS, hexToRgb } from './palette.js';

export const KEY_DIR = new THREE.Vector3(-0.66, 0.52, -0.4).normalize(); // light from the top left, low enough for long shadows

// Static shadow map shared by the ground and the pieces (structures cast it once, at build time).
export const SHADOW_GLSL = /* glsl */ `
  uniform sampler2D uShadowMap;
  uniform mat4 uShadowMat;
  uniform float uShadowTexel;
  uniform float uShadowOn;
  float staticShadow(vec3 wp) {
    if (uShadowOn < 0.5) return 1.0;
    vec4 sc = uShadowMat * vec4(wp, 1.0);
    vec3 s = sc.xyz / sc.w * 0.5 + 0.5;
    if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) return 1.0;
    float lit = 0.0;
    for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
      float d = texture2D(uShadowMap, s.xy + vec2(float(x), float(y)) * uShadowTexel).r;
      lit += (s.z - 0.0012 > d) ? 0.0 : 1.0;
    }
    return lit / 25.0;
  }
`;

export function shadowUniforms() {
  return {
    uShadowMap: { value: null },
    uShadowMat: { value: new THREE.Matrix4() },
    uShadowTexel: { value: 1 / 4096 },
    uShadowOn: { value: 0 },
  };
}

// Pieces carry three parts in one draw call (see shapes.js): 0 body, 1 outline shell, 2 ground shadow.
const pieceVert = /* glsl */ `
  attribute float paint;
  attribute float part;
  attribute float oy;
  attribute vec3 iColor;
  attribute float iFlash;
  uniform vec3 uKey;
  uniform vec2 uRes;
  uniform float uOutlinePx;
  varying vec3 vN;
  varying float vPaint;
  varying vec3 vCol;
  varying float vFlash;
  varying float vY;
  varying float vPart;
  varying vec3 vWP;
  void main() {
    mat4 m = modelMatrix;
    #ifdef USE_INSTANCING
      m = modelMatrix * instanceMatrix;
    #endif
    vec4 wp = m * vec4(position, 1.0);
    if (part > 1.5) {
      // Flatten onto the board along the key light: a real-shaped, crisp shadow.
      float h = max(wp.y, 0.0);
      wp.xyz -= uKey * (h / uKey.y);
      wp.y = 0.014;
    }
    vec4 clip = projectionMatrix * viewMatrix * wp;
    if (part > 0.5 && part < 1.5) {
      // Push the inverted shell out a fixed number of pixels from the piece's centre: a rim that
      // stays the same thickness at every zoom, so small units still separate from each other.
      vec4 cc = projectionMatrix * viewMatrix * (m * vec4(0.0, oy, 0.0, 1.0));
      vec2 d = (clip.xy / clip.w - cc.xy / cc.w) * uRes;
      float l = length(d);
      vec2 dir = l > 1e-4 ? d / l : vec2(0.0);
      clip.xy += dir * uOutlinePx * 2.0 / uRes * clip.w;
    }
    vN = normalize(mat3(m) * normal);
    vPaint = paint;
    vCol = iColor;
    vFlash = iFlash;
    vY = position.y;
    vPart = part;
    vWP = wp.xyz;
    gl_Position = clip;
  }
`;

const pieceFrag = /* glsl */ `
  uniform vec3 uKey;
  uniform float uRecv;
  uniform float uRimGain;
  uniform float uShadowA;
  uniform float uDirect;
  varying vec3 vN;
  varying float vPaint;
  varying vec3 vCol;
  varying float vFlash;
  varying float vY;
  varying float vPart;
  varying vec3 vWP;
  ${SHADOW_GLSL}
  vec4 outCol(vec3 c) { return vec4(uDirect > 0.5 ? c : pow(max(c, 0.0), vec3(2.2)), 1.0); }
  void main() {
    if (vPart > 1.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, uShadowA); return; }
    if (vPart > 0.5) {
      // Rim: a lighter tint of the team color. Kept under 1.0 so it never blooms.
      vec3 rim = mix(vCol, vec3(1.0), 0.38) * uRimGain;
      gl_FragColor = outCol(mix(rim, vec3(1.0), vFlash));
      return;
    }
    vec3 n = normalize(vN);
    float k = max(dot(n, uKey), 0.0);
    float up = n.y;
    int p = int(vPaint + 0.5);
    vec3 col;
    bool lit = false;
    if (p == 1) {
      col = vec3(0.07, 0.08, 0.10) * (0.75 + 0.7 * k);
    } else if (p == 2) {
      col = vec3(0.88, 0.9, 0.95) * (0.86 + 0.14 * k);
    } else if (p == 5) {
      vec3 s = vec3(0.33, 0.36, 0.42);
      col = up > 0.6 ? s * (0.86 + 0.24 * k) : s * clamp(0.36 + 0.6 * k, 0.36, 0.85);
      lit = up <= 0.6;
    } else {
      vec3 base = vCol;
      if (p == 3) base = mix(vCol, vec3(1.0), 0.35);
      if (p == 4) base = vCol * 0.55;
      if (p == 3) {
        col = base * clamp(0.6 + 0.5 * k, 0.55, 1.0);
      } else if (up > 0.6) {
        col = base * clamp(0.84 + 0.16 * k, 0.84, 1.0);
      } else {
        col = base * clamp(0.3 + 0.38 * k + 0.06 * up, 0.32, 0.6);
        lit = true;
      }
    }
    if (lit) col *= mix(vec3(0.86, 0.94, 1.12), vec3(1.06, 1.0, 0.92), k); // cool fill, warm key
    col *= mix(0.68, 1.0, smoothstep(0.0, 0.25, vY)); // contact darkening at the base
    if (uRecv > 0.5) col *= mix(0.55, 1.0, staticShadow(vWP));
    col = mix(col, vec3(1.0), vFlash);
    gl_FragColor = outCol(col);
  }
`;

export function pieceMaterial({ recv = true, direct = false } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uKey: { value: KEY_DIR }, uRes: { value: new THREE.Vector2(1600, 900) }, uOutlinePx: { value: 1.3 },
      uRecv: { value: recv ? 1 : 0 }, uRimGain: { value: 0.92 }, uShadowA: { value: 0.42 }, uDirect: { value: direct ? 1 : 0 },
      ...shadowUniforms(),
    },
    vertexShader: pieceVert,
    fragmentShader: pieceFrag,
    transparent: true, // only the shadow part uses alpha; body and rim write alpha 1
    depthFunc: THREE.LessDepth, // overlapping shadows on the same plane do not stack
  });
  return m;
}

// Faceted, self-lit gem for crystals. Writes above 1.0 so it blooms.
export function gemMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uKey: { value: KEY_DIR }, uGain: { value: 2.2 } },
    vertexShader: pieceVert,
    fragmentShader: /* glsl */ `
      uniform vec3 uKey;
      uniform float uGain;
      varying vec3 vN;
      varying vec3 vCol;
      varying float vFlash;
      void main() {
        vec3 n = normalize(vN);
        float k = max(dot(n, uKey), 0.0);
        vec3 c = vCol * (0.45 + 0.75 * k) + vec3(0.35) * pow(k, 6.0);
        gl_FragColor = vec4(pow(c, vec3(2.2)) * uGain, 1.0);
      }
    `,
  });
}

// Soft blob shadow on the ground.
export function shadowMaterial(alpha = 0.45) {
  return new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: alpha } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
        #endif
        gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uAlpha;
      varying vec2 vUv;
      void main() {
        float d = length(vUv * 2.0 - 1.0);
        float a = uAlpha * (1.0 - smoothstep(0.25, 1.0, d));
        gl_FragColor = vec4(0.0, 0.0, 0.0, a);
      }
    `,
  });
}

export const MAX_BUNK = 32, MAX_GLOW = 64, MAX_SCORCH = 120;

// The board: 60 separate tile pieces, each a slightly raised slab with a bevel, sitting in dark grooves.
// Tile type reads through surface material and tone (Noah: "subtle, like Catan"):
//   outer ring  slate stone grain      second ring  brushed steel plates
//   third ring  riveted plum plating   center       bronze tread plate
// Every tile also gets its own small tone shift, so the board looks assembled from pieces.
export function groundMaterial() {
  const v3 = (hex) => new THREE.Vector3(...hexToRgb(hex));
  const uniforms = {
    uKey: { value: KEY_DIR },
    uRing: { value: [...GROUND.ring, GROUND.bay, GROUND.frame].map(v3) },
    uLine: { value: GROUND.ringLine.map(v3) },
    uTeam: { value: TEAMS.map((t) => v3(t.top)) },
    uScorchCol: { value: v3(GROUND.scorch) },
    uBunk: { value: Array.from({ length: MAX_BUNK }, () => new THREE.Vector4()) },
    uBunkN: { value: 0 },
    uGlow: { value: Array.from({ length: MAX_GLOW }, () => new THREE.Vector4()) },
    uGlowC: { value: Array.from({ length: MAX_GLOW }, () => new THREE.Vector3()) },
    uGlowN: { value: 0 },
    uScorch: { value: Array.from({ length: MAX_SCORCH }, () => new THREE.Vector4()) },
    uScorchN: { value: 0 },
    uTint: { value: 0.1 },
    ...shadowUniforms(),
  };
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute float ring;
      attribute float tile;
      attribute float kind;
      attribute float owner;
      attribute vec2 tc;
      varying vec3 vWP;
      varying vec3 vN;
      varying float vRing;
      varying float vTile;
      varying float vKind;
      varying float vOwner;
      varying vec2 vTC;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWP = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vRing = ring; vTile = tile; vKind = kind; vOwner = owner; vTC = tc;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uKey;
      uniform vec3 uRing[6];
      uniform vec3 uLine[4];
      uniform vec3 uTeam[4];
      uniform vec3 uScorchCol;
      uniform vec4 uBunk[${MAX_BUNK}];
      uniform int uBunkN;
      uniform vec4 uGlow[${MAX_GLOW}];
      uniform vec3 uGlowC[${MAX_GLOW}];
      uniform int uGlowN;
      uniform vec4 uScorch[${MAX_SCORCH}];
      uniform int uScorchN;
      uniform float uTint;
      varying vec3 vWP;
      varying vec3 vN;
      varying float vRing;
      varying float vTile;
      varying float vKind;
      varying float vOwner;
      varying vec2 vTC;
      ${SHADOW_GLSL}
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      float fbm(vec2 p) { return 0.5 * noise(p) + 0.25 * noise(p * 2.03) + 0.125 * noise(p * 4.01) + 0.0625 * noise(p * 8.07); }
      // Surface material per ring: returns a small brightness offset (about +-6%).
      float surface(int r, vec2 p, vec2 tc) {
        if (r == 0) { // slate: stone grain and faint veins
          float g = fbm(p * 0.55) - 0.5;
          float vein = 1.0 - smoothstep(0.0, 0.06, abs(fbm(p * 0.12 + 7.0) - 0.5));
          return g * 0.1 - vein * 0.035;
        }
        if (r == 1) { // brushed steel, in four plates per tile
          float brush = noise(vec2(p.x * 0.08, p.y * 5.0)) - 0.5;
          vec2 q = abs(fract(tc * 2.0) - 0.5);
          float seam = 1.0 - smoothstep(0.485, 0.495, max(q.x, q.y));
          return brush * 0.05 - (1.0 - seam) * 0.06 + (fbm(p * 0.3) - 0.5) * 0.03;
        }
        if (r == 2) { // plated: large panels with rivets along the seams
          vec2 cell = tc * 3.0;
          vec2 q = abs(fract(cell) - 0.5);
          float seam = smoothstep(0.47, 0.49, max(q.x, q.y));
          vec2 rq = fract(cell * 4.0) - 0.5;
          float rivet = (1.0 - smoothstep(0.08, 0.14, length(rq))) * step(0.40, max(q.x, q.y));
          return -seam * 0.07 + rivet * 0.06 + (fbm(p * 0.4) - 0.5) * 0.05;
        }
        if (r == 3) { // bronze tread plate: short diagonal bars in alternating directions
          vec2 c = p * 0.85;
          vec2 id = floor(c);
          vec2 f = fract(c) - 0.5;
          float s = mod(id.x + id.y, 2.0) < 1.0 ? 1.0 : -1.0;
          vec2 rr = vec2(f.x + s * f.y, f.x - s * f.y) * 0.7071;
          float bar = 1.0 - smoothstep(0.07, 0.12, abs(rr.y)) ;
          bar *= 1.0 - smoothstep(0.24, 0.3, abs(rr.x));
          return bar * 0.07 + (fbm(p * 0.35) - 0.5) * 0.06;
        }
        if (r == 5) return (fbm(p * 0.5) - 0.5) * 0.06;
        // Bay floor: dark plate with a fine grid.
        vec2 q = abs(fract(tc * 6.0) - 0.5);
        return -smoothstep(0.46, 0.49, max(q.x, q.y)) * 0.08 + (fbm(p * 0.6) - 0.5) * 0.05;
      }
      void main() {
        vec2 p = vWP.xz;
        int r = int(vRing + 0.5);
        vec3 base = r == 0 ? uRing[0] : r == 1 ? uRing[1] : r == 2 ? uRing[2] : r == 3 ? uRing[3] : r == 4 ? uRing[4] : uRing[5];
        base *= 1.0 + (hash(vec2(vTile, 3.7)) - 0.5) * 0.09; // each tile is its own piece
        vec3 n = normalize(vN);
        float k = max(dot(n, uKey), 0.0);
        int kind = int(vKind + 0.5);
        vec3 col;
        if (kind == 0 && r == 5) {
          col = base * (1.0 + surface(r, p, vTC));
        } else if (kind == 0) {
          col = base * (1.0 + surface(r, p, vTC));
          // A soft inner shade toward the tile edge and an engraved border line: reads as a piece.
          vec2 e = abs(vTC - 0.5);
          float edge = max(e.x, e.y);
          col *= 1.0 - smoothstep(0.38, 0.5, edge) * 0.10;
          float line = 1.0 - smoothstep(0.0, 0.0035, abs(edge - 0.455));
          if (r < 4) col = mix(col, uLine[r] * 0.55, line * 0.22);
          if (r == 4) {
            // Owner-colored hazard stripes around the bay floor.
            int o = int(vOwner + 0.5);
            vec3 tcol = o == 0 ? uTeam[0] : o == 1 ? uTeam[1] : o == 2 ? uTeam[2] : uTeam[3];
            float band = step(0.39, edge) * step(edge, 0.47);
            float stripe = step(0.5, fract((p.x + p.y) * 0.35));
            col = mix(col, tcol * 0.42, band * stripe * 0.8);
          }
          col *= 1.0 + 0.06 * (-p.x - p.y) / 140.0; // broad key-light falloff across the board
        } else if (kind == 1) {
          // Bevel: catches the key light on the top-left edges, falls into shade bottom-right.
          col = base * (0.55 + 0.85 * k) * (1.0 + surface(r, p, vTC) * 0.5);
          col += vec3(0.02, 0.025, 0.03) * pow(k, 4.0);
        } else {
          col = base * (0.22 + 0.25 * k); // tile walls down into the groove
          col *= mix(0.45, 1.0, smoothstep(-0.7, -0.05, vWP.y));
        }

        if (kind == 0 && r < 4) {
          // Territory: a quiet wash of the owner's color near each bunker (open decision V3).
          vec3 tcol = vec3(0.0);
          float tw = 0.0, tmax = 0.0;
          for (int i = 0; i < ${MAX_BUNK}; i++) {
            if (i >= uBunkN) break;
            vec4 b = uBunk[i];
            float w = (1.0 - smoothstep(6.0, 15.0, length(p - b.xy))) * b.w;
            int ti = int(b.z + 0.5);
            vec3 c = ti == 0 ? uTeam[0] : ti == 1 ? uTeam[1] : ti == 2 ? uTeam[2] : uTeam[3];
            tcol += c * w; tw += w; tmax = max(tmax, w);
          }
          if (tw > 0.0) col = mix(col, tcol / tw * 0.5, tmax * uTint);
        }

        col *= mix(0.42, 1.0, staticShadow(vWP));

        for (int i = 0; i < ${MAX_SCORCH}; i++) {
          if (i >= uScorchN) break;
          vec4 s = uScorch[i];
          float dd = length(p - s.xy) / s.z;
          float an = atan(p.y - s.y, p.x - s.x);
          float wob = 0.05 * sin(an * 5.0 + s.x) + 0.04 * sin(an * 11.0 + s.y);
          col = mix(col, uScorchCol, (1.0 - smoothstep(0.35 + wob, 1.0 + wob, dd)) * s.w);
        }
        for (int i = 0; i < ${MAX_GLOW}; i++) {
          if (i >= uGlowN) break;
          vec4 g = uGlow[i];
          float dd = length(p - g.xy) / g.z;
          col += uGlowC[i] * g.w * exp(-dd * dd * 2.5);
        }
        gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)), 1.0);
      }
    `,
  });
}

// Holo overlay: one textured plane over the whole board (ring labels, tile marks, rally line).
// Additive and dim, so it reads as projected light that never competes with the pieces.
export function holoMaterial(tex, opacity = 1) {
  return new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
}

// Camera-facing soft glow points. One draw call for every flash, ember and spark.
export function pointsMaterial(additive, scale) {
  return new THREE.ShaderMaterial({
    uniforms: { uScale: { value: scale } },
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: /* glsl */ `
      attribute vec4 pcolor;
      attribute float psize;
      uniform float uScale;
      varying vec4 vC;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = psize * uScale / -mv.z;
        vC = pcolor;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: additive ? /* glsl */ `
      varying vec4 vC;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = exp(-d * d * 3.5) * (1.0 - smoothstep(0.85, 1.0, d));
        gl_FragColor = vec4(vC.rgb * a * vC.a, 1.0);
      }
    ` : /* glsl */ `
      varying vec4 vC;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = (1.0 - smoothstep(0.2, 1.0, d)) * vC.a;
        gl_FragColor = vec4(vC.rgb, a);
      }
    `,
  });
}

export function glowBasic(opacity = 1) {
  return new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false,
  });
}

// Nuke warning: a holo target projected on the board. Dim fill, a crisp ring, tick marks,
// a crosshair and a contracting ring that shows the 3 second countdown.
export function nukeDiscMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uProgress: { value: 0 }, uAlpha: { value: 1 }, uPulse: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uProgress;
      uniform float uAlpha;
      uniform float uPulse;
      varying vec2 vP;
      float band(float x, float c, float w) { return 1.0 - smoothstep(w * 0.5, w * 0.5 + 0.006, abs(x - c)); }
      void main() {
        float r = length(vP);
        if (r > 1.0) discard;
        float ang = atan(vP.y, vP.x);
        float a = mix(0.10, 0.03, r);                                   // fill, strongest in the middle
        a += band(r, 0.985, 0.022) * (0.9 + 0.6 * uPulse);               // outer ring
        float ticks = step(0.55, fract(ang * 36.0 / 6.2832)) * band(r, 0.93, 0.05);
        a += ticks * 0.45;                                              // tick ring
        float dash = step(0.5, fract(ang * 12.0 / 6.2832 - uTime * 0.25)) * band(r, 0.6, 0.012);
        a += dash * 0.5;                                                // slow dashed inner ring
        float cross = (band(vP.x, 0.0, 0.012) + band(vP.y, 0.0, 0.012)) * step(0.12, r) * step(r, 0.45);
        a += cross * 0.55;                                              // crosshair
        a += band(r, 0.05, 0.02) * 0.8;
        a += band(r, max(0.0, 1.0 - uProgress), 0.02) * 0.9;            // countdown ring closing in
        vec3 c = vec3(1.0, 0.16, 0.14);
        gl_FragColor = vec4(c * a * uAlpha, 1.0);
      }
    `,
  });
}

export function beamMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uAlpha: { value: 1 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uAlpha;
      varying vec2 vUv;
      void main() {
        float a = pow(1.0 - vUv.y, 1.6) * uAlpha;
        gl_FragColor = vec4(uColor * a * 2.0, 1.0);
      }
    `,
  });
}

// Faceted nuke fireball: hot core facing the camera, fire color at the rim, cooling over time.
export function fireballMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uK: { value: 1 }, uF: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uK; uniform float uF;
      varying vec3 vN; varying vec3 vV;
      void main() {
        float facing = max(dot(normalize(vN), vV), 0.0);
        vec3 core = vec3(1.0, 0.9, 0.62);
        vec3 fire = vec3(1.0, 0.2, 0.03);
        vec3 c = mix(fire, core, pow(facing, 2.5) * (1.0 - uF * 0.8));
        gl_FragColor = vec4(c * (0.35 + 1.25 * facing) * 0.75 * uK, 1.0);
      }
    `,
  });
}
