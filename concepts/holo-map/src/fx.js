// Shaders and batched effects for the holo-map style.
import * as THREE from 'three';

// ---------- Metal material with a cool fresnel rim ----------
export function rimMaterial({ color, metalness, roughness, rim = 0.55, teamEmissive = 0, envMapIntensity = 1 }) {
  const m = new THREE.MeshStandardMaterial({ color, metalness, roughness, flatShading: true, envMapIntensity });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: new THREE.Color(0x7fd6ff) };
    shader.uniforms.uRim = { value: rim };
    shader.uniforms.uTeamEmissive = { value: teamEmissive };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform float uRim;\nuniform float uTeamEmissive;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          vec3 vdir = normalize(vViewPosition);
          float fr = pow(1.0 - clamp(abs(dot(normal, vdir)), 0.0, 1.0), 3.0);
          totalEmissiveRadiance += uRimColor * fr * uRim;
          #ifdef USE_INSTANCING_COLOR
          totalEmissiveRadiance += vColor * uTeamEmissive;
          #endif
        }`,
      );
  };
  return m;
}

// ---------- Billboard / ground-decal batch ----------
// shape: 0 radial glow, 1 solid rect, 2 soft dark disc, 3 thin ring, 4 star flare
const BB_VERT = /* glsl */ `
  attribute vec3 iPos; attribute vec3 iSize; attribute vec4 iColor;
  uniform float uFlat;
  varying vec2 vUv; varying vec4 vColor;
  void main() {
    vUv = uv; vColor = iColor;
    float c = cos(iSize.z), s = sin(iSize.z);
    vec2 p = vec2(c * position.x - s * position.y, s * position.x + c * position.y) * iSize.xy;
    if (uFlat > 0.5) {
      gl_Position = projectionMatrix * viewMatrix * vec4(iPos + vec3(p.x, 0.0, p.y), 1.0);
    } else {
      vec4 mv = viewMatrix * vec4(iPos, 1.0);
      mv.xy += p;
      gl_Position = projectionMatrix * mv;
    }
  }`;
const BB_FRAG = /* glsl */ `
  uniform int uShape;
  varying vec2 vUv; varying vec4 vColor;
  void main() {
    vec2 q = vUv - 0.5;
    float d = length(q) * 2.0;
    if (uShape == 0) {
      float a = pow(max(0.0, 1.0 - d), 2.4) + 0.8 * pow(max(0.0, 1.0 - d), 10.0);
      gl_FragColor = vec4(vColor.rgb * a * vColor.a, 1.0);
    } else if (uShape == 1) {
      gl_FragColor = vColor;
    } else if (uShape == 2) {
      float a = smoothstep(1.0, 0.2, d);
      gl_FragColor = vec4(vColor.rgb, a * vColor.a);
    } else if (uShape == 3) {
      float ring = (exp(-pow((d - 0.86) * 18.0, 2.0)) + 0.25 * exp(-pow((d - 0.86) * 5.0, 2.0))) * smoothstep(1.0, 0.94, d);
      gl_FragColor = vec4(vColor.rgb * ring * vColor.a, 1.0);
    } else {
      float a = pow(max(0.0, 1.0 - d), 3.0);
      float st = max(exp(-abs(q.x) * 60.0), exp(-abs(q.y) * 60.0)) * max(0.0, 1.0 - d);
      gl_FragColor = vec4(vColor.rgb * (a + st) * vColor.a, 1.0);
    }
  }`;

export class Billboards {
  constructor({ max = 2000, shape = 0, flat = false, additive = true, renderOrder = 10 }) {
    this.max = max;
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.attributes.position);
    g.setAttribute('uv', base.attributes.uv);
    this.pos = new Float32Array(max * 3);
    this.size = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iSize', new THREE.InstancedBufferAttribute(this.size, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iColor', new THREE.InstancedBufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    this.geometry = g;
    this.material = new THREE.ShaderMaterial({
      vertexShader: BB_VERT,
      fragmentShader: BB_FRAG,
      uniforms: { uShape: { value: shape }, uFlat: { value: flat ? 1 : 0 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    this.n = 0;
  }
  clear() { this.n = 0; }
  add(x, y, z, w, h, r, g, b, a = 1, rot = 0) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.size[i * 3] = w; this.size[i * 3 + 1] = h; this.size[i * 3 + 2] = rot;
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = a;
  }
  commit() {
    const g = this.geometry;
    g.instanceCount = this.n;
    for (const k of ['iPos', 'iSize', 'iColor']) g.attributes[k].needsUpdate = true;
  }
}

// ---------- Holographic strips (ring borders, rally lines) ----------
const STRIP_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const STRIP_FRAG = /* glsl */ `
  uniform vec3 uColor; uniform float uIntensity; uniform float uTime; uniform int uMode; uniform float uTick;
  varying vec2 vUv;
  void main() {
    float across = abs(vUv.y - 0.5) * 2.0;
    float v = 0.0;
    if (uMode == 0) {
      float core = exp(-pow(across * 7.0, 2.0));
      float glow = pow(1.0 - across, 3.0) * 0.32;
      float tick = step(fract(vUv.x / uTick), 0.05) * step(across, 0.75) * 0.55;
      float pulse = exp(-pow(fract(vUv.x / 60.0 - uTime * 0.25) * 6.0 - 3.0, 2.0)) * core * 0.9;
      v = core + glow + tick + pulse;
    } else {
      float ch = fract(vUv.x * 0.55 - across * 0.35 - uTime * 0.9);
      float chev = smoothstep(0.0, 0.08, ch) * smoothstep(0.42, 0.3, ch) * step(across, 0.9);
      float core = exp(-pow(across * 9.0, 2.0)) * 0.35;
      v = chev * 0.9 + core;
    }
    gl_FragColor = vec4(uColor * v * uIntensity, 1.0);
  }`;

export function stripMaterial(color, intensity, mode = 0, tick = 5) {
  return new THREE.ShaderMaterial({
    vertexShader: STRIP_VERT,
    fragmentShader: STRIP_FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uIntensity: { value: intensity },
      uTime: { value: 0 },
      uMode: { value: mode },
      uTick: { value: tick },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// Flat ribbon along a polyline on the ground. u runs in world units along the path.
export function stripGeometry(points, width, y = 0.06, closed = false) {
  const pts = closed ? [...points, points[0]] : points;
  const pos = [], uv = [], idx = [];
  let u = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    const nx = (-dz / len) * width * 0.5, nz = (dx / len) * width * 0.5;
    // extend by half width so corners overlap cleanly
    const ex = (dx / len) * width * 0.5, ez = (dz / len) * width * 0.5;
    const b = pos.length / 3;
    pos.push(x0 - ex + nx, y, z0 - ez + nz, x0 - ex - nx, y, z0 - ez - nz, x1 + ex + nx, y, z1 + ez + nz, x1 + ex - nx, y, z1 + ez - nz);
    uv.push(u, 0, u, 1, u + len, 0, u + len, 1);
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    u += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// ---------- Nuke warning marker ----------
const NUKE_FRAG = /* glsl */ `
  uniform float uTime; uniform float uShrink; uniform vec3 uColor;
  varying vec2 vUv;
  #define PI 3.14159265
  void main() {
    vec2 q = (vUv - 0.5) * 2.0 * 1.2;
    float r = length(q);
    float ang = atan(q.y, q.x);
    float v = 0.0;
    v += exp(-pow((r - 1.0) * 70.0, 2.0)) * 2.2 + exp(-pow((r - 1.0) * 14.0, 2.0)) * 0.5;
    float dash = step(0.5, fract(ang / (2.0 * PI) * 36.0 + uTime * 0.6));
    v += exp(-pow((r - 1.07) * 90.0, 2.0)) * dash * 1.6;
    float tick = step(0.82, fract(ang / (2.0 * PI) * 72.0)) * step(0.93, r) * step(r, 0.98);
    v += tick * 1.1;
    v += exp(-pow((r - uShrink) * 60.0, 2.0)) * 2.4 + exp(-pow((r - uShrink) * 12.0, 2.0)) * 0.35;
    float inside = step(r, 1.0);
    float hatch = step(0.75, fract((q.x + q.y) * 3.2 - uTime * 0.4));
    v += inside * (0.10 + 0.32 * (1.0 - r) * (1.0 - r)) ;
    v += inside * hatch * 0.06;
    v += inside * exp(-pow(fract(r * 4.0) - 0.5, 2.0) * 900.0) * 0.25;
    float cross = (exp(-abs(q.x) * 160.0) + exp(-abs(q.y) * 160.0)) * step(r, 0.22) * step(0.06, r);
    v += cross * 1.6;
    gl_FragColor = vec4(uColor * v, 1.0);
  }`;

export function nukeMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: STRIP_VERT,
    fragmentShader: NUKE_FRAG,
    uniforms: { uTime: { value: 0 }, uShrink: { value: 0.66 }, uColor: { value: new THREE.Color(1.0, 0.16, 0.14) } },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

// Vertical beam (two crossed planes) with an upward fade.
const BEAM_FRAG = /* glsl */ `
  uniform vec3 uColor; uniform float uIntensity;
  varying vec2 vUv;
  void main() {
    float across = abs(vUv.x - 0.5) * 2.0;
    float a = exp(-across * across * 10.0) * pow(1.0 - vUv.y, 1.6);
    gl_FragColor = vec4(uColor * a * uIntensity, 1.0);
  }`;
export function beamMesh(color, height, width, intensity) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: STRIP_VERT,
    fragmentShader: BEAM_FRAG,
    uniforms: { uColor: { value: new THREE.Color(color) }, uIntensity: { value: intensity } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const group = new THREE.Group();
  for (let i = 0; i < 2; i++) {
    const g = new THREE.PlaneGeometry(width, height);
    g.translate(0, height / 2, 0);
    const m = new THREE.Mesh(g, mat);
    m.rotation.y = i * Math.PI / 2;
    m.renderOrder = 12;
    group.add(m);
  }
  group.userData.material = mat;
  return group;
}

// Holo projection wall around the table edge, fading upward.
const WALL_FRAG = /* glsl */ `
  uniform vec3 uColor; uniform float uTime;
  varying vec2 vUv;
  void main() {
    float a = pow(1.0 - vUv.y, 2.5) * 0.35;
    float lines = 0.6 + 0.4 * step(0.5, fract(vUv.y * 24.0 - uTime * 0.5));
    gl_FragColor = vec4(uColor * a * lines, 1.0);
  }`;
export function wallMaterial(color) {
  return new THREE.ShaderMaterial({
    vertexShader: STRIP_VERT,
    fragmentShader: WALL_FRAG,
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// Radar sweep over the whole table.
const SWEEP_FRAG = /* glsl */ `
  uniform float uSweep; uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float d = vUv.y - uSweep;
    float band = exp(-d * d * 9000.0) * 0.12 + step(0.0, d) * exp(-d * 25.0) * 0.015;
    gl_FragColor = vec4(uColor * band, 1.0);
  }`;
export function sweepMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: STRIP_VERT,
    fragmentShader: SWEEP_FRAG,
    uniforms: { uSweep: { value: 0.3 }, uColor: { value: new THREE.Color(0.35, 0.8, 1.0) } },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

// Final grade: vignette, faint scanlines, edge chromatic aberration, grain.
export const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uFlash: { value: 0 }, uGrain: { value: 1 } },
  vertexShader: STRIP_VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; uniform float uFlash; uniform float uGrain;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      float e = dot(c, c);
      vec2 off = c * e * 0.006;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      float vig = smoothstep(0.85, 0.18, length(c * vec2(1.0, 0.85)));
      col *= mix(0.42, 1.0, vig);
      float scan = 0.985 + 0.015 * sin(vUv.y * uRes.y * 1.5708);
      col *= scan;
      col += (hash(vUv * uRes + uTime) - 0.5) * 0.012 * uGrain;
      col = mix(col, col * vec3(0.94, 1.0, 1.06), 0.5);
      col += uFlash * vec3(1.0, 0.95, 0.85);
      gl_FragColor = vec4(col, 1.0);
    }`,
};
