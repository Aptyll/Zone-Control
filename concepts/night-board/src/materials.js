// Shaders for the Night Board look.
// Pieces are shaded in sRGB space so the art bible's rules apply literally:
// top faces stay within 85 to 100% of the flat team color, side faces sit near 42%.
// The result is converted to linear at the end so post-processing (bloom) works.
// Only effects write values above 1.0, so only effects cross the bloom threshold.

import * as THREE from 'three';
import { GROUND, TEAMS, hexToRgb } from './palette.js';

export const KEY_DIR = new THREE.Vector3(-0.62, 0.72, -0.32).normalize(); // light from the top left

const pieceVert = /* glsl */ `
  attribute float paint;
  attribute vec3 iColor;
  attribute float iFlash;
  varying vec3 vN;
  varying float vPaint;
  varying vec3 vCol;
  varying float vFlash;
  varying float vY;
  void main() {
    mat4 m = modelMatrix;
    #ifdef USE_INSTANCING
      m = modelMatrix * instanceMatrix;
    #endif
    vec4 wp = m * vec4(position, 1.0);
    vN = normalize(mat3(m) * normal);
    vPaint = paint;
    vCol = iColor;
    vFlash = iFlash;
    vY = position.y;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const pieceFrag = /* glsl */ `
  uniform vec3 uKey;
  varying vec3 vN;
  varying float vPaint;
  varying vec3 vCol;
  varying float vFlash;
  varying float vY;
  void main() {
    vec3 n = normalize(vN);
    float k = max(dot(n, uKey), 0.0);
    float up = n.y;
    int p = int(vPaint + 0.5);
    vec3 col;
    bool lit = false;
    if (p == 1) {
      col = vec3(0.075, 0.085, 0.11) * (0.75 + 0.7 * k);
    } else if (p == 2) {
      col = vec3(0.93, 0.95, 1.0) * (0.86 + 0.14 * k);
    } else if (p == 5) {
      vec3 s = vec3(0.36, 0.39, 0.46);
      col = up > 0.6 ? s * (0.86 + 0.24 * k) : s * clamp(0.36 + 0.6 * k, 0.36, 0.85);
      lit = up <= 0.6;
    } else {
      vec3 base = vCol;
      if (p == 3) base = mix(vCol, vec3(1.0), 0.42);
      if (p == 4) base = vCol * 0.6;
      if (p == 3) {
        col = base * clamp(0.62 + 0.5 * k, 0.55, 1.0);
      } else if (up > 0.6) {
        col = base * clamp(0.86 + 0.16 * k, 0.85, 1.0);
      } else {
        col = base * clamp(0.33 + 0.36 * k + 0.06 * up, 0.35, 0.62);
        lit = true;
      }
    }
    if (lit) col *= mix(vec3(0.86, 0.94, 1.12), vec3(1.06, 1.0, 0.92), k); // cool fill, warm key
    col *= mix(0.72, 1.0, smoothstep(0.0, 0.22, vY)); // contact darkening at the base
    col = mix(col, vec3(1.0), vFlash);
    gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)), 1.0);
  }
`;

export function pieceMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uKey: { value: KEY_DIR } },
    vertexShader: pieceVert,
    fragmentShader: pieceFrag,
  });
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

export function groundMaterial() {
  const v3 = (hex) => new THREE.Vector3(...hexToRgb(hex));
  const uniforms = {
    uRing: { value: GROUND.ring.map(v3) },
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
    uTint: { value: 0.13 },
  };
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute float facet;
      varying vec2 vXZ;
      varying float vFacet;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        vFacet = facet;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uRing[4];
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
      varying vec2 vXZ;
      varying float vFacet;
      void main() {
        vec2 p = vXZ;
        float d = max(abs(p.x), abs(p.y));
        vec3 col = d >= 70.0 ? uRing[0] : d >= 45.0 ? uRing[1] : d >= 20.0 ? uRing[2] : uRing[3];
        col *= 1.0 + vFacet;

        // Territory tint: a soft wash of the owner's color near each bunker (open decision V3).
        vec3 tc = vec3(0.0);
        float tw = 0.0, tmax = 0.0;
        for (int i = 0; i < ${MAX_BUNK}; i++) {
          if (i >= uBunkN) break;
          vec4 b = uBunk[i];
          float w = (1.0 - smoothstep(7.0, 17.0, length(p - b.xy))) * b.w;
          int ti = int(b.z + 0.5);
          vec3 c = ti == 0 ? uTeam[0] : ti == 1 ? uTeam[1] : ti == 2 ? uTeam[2] : uTeam[3];
          tc += c * w; tw += w; tmax = max(tmax, w);
        }
        if (tw > 0.0) col = mix(col, tc / tw, tmax * uTint);

        // Ring border strips light the ground next to them a little.
        col += uLine[0] * exp(-abs(d - 100.0) * 1.3) * 0.10;
        col += uLine[1] * exp(-abs(d - 70.0) * 1.3) * 0.10;
        col += uLine[2] * exp(-abs(d - 45.0) * 1.3) * 0.10;
        col += uLine[3] * exp(-abs(d - 20.0) * 1.3) * 0.12;

        // Broad key-light gradient: a touch brighter toward the top left.
        col *= 1.0 + 0.07 * (-p.x - p.y) / 140.0;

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

// Nuke warning disc: red, darkest (most opaque) in the middle, with a slow sweep.
export function nukeDiscMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uProgress: { value: 0 }, uAlpha: { value: 1 } },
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
      varying vec2 vP;
      void main() {
        float r = length(vP);
        if (r > 1.0) discard;
        float a = mix(0.17, 0.04, r);
        float ang = atan(vP.y, vP.x);
        float stripes = step(0.5, fract(ang * 24.0 / 6.2832 + uTime * 0.6)) * smoothstep(0.86, 0.9, r) * (1.0 - smoothstep(0.97, 1.0, r));
        a += stripes * 0.3;
        float inner = 1.0 - uProgress;
        a += (1.0 - smoothstep(0.0, 0.04, abs(r - inner))) * 0.8;
        vec3 c = vec3(1.0, 0.13, 0.13);
        gl_FragColor = vec4(c * a * uAlpha * 1.4, 1.0);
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
