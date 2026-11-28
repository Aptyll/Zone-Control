// Starforged concept renderer. three.js, everything instanced: one draw per unit type, one for
// bunkers, hangars, props, shadows, health bars, tracers and sprites. The look comes from
// custom shaders that paint the light in (soft two-tone key light, cool shadows, a height
// gradient on every piece, a thin team-color rim) instead of physically based materials.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { MAP, STYLE, TEAMS, UT, STATS, tileRing, isBay, bayOwner, tileCenter } from './data.js';
import * as M from './models.js';
import { buildTileGeometry, buildFrameGeometry, paintBoard, heightAt, tileTop } from './board.js';
import { mulberry32 } from './rng.js';
import { RELIC_R } from './sim.js';

const col = (h) => new THREE.Color(h);
const v3 = (h) => { const c = new THREE.Color(h); return new THREE.Vector3(c.r, c.g, c.b); };

// ---------------- shaders ----------------

const PIECE_VS = /* glsl */ `
  attribute float part;
  attribute vec4 iData; // team, hit flash, unused, unused
  varying vec3 vN; varying vec3 vW; varying float vPart; varying float vY; varying vec2 vData;
  void main() {
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    vPart = part; vY = position.y; vData = iData.xy;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const LIGHT_GLSL = /* glsl */ `
  uniform vec3 uKey; uniform vec3 uKeyCol; uniform vec3 uSky; uniform vec3 uGround;
  uniform vec3 uRelicCol; uniform vec3 uPool;
  // Board-scale light: a soft pool that falls off toward the board edge, plus relic spill.
  vec3 worldLight(vec3 c, vec3 w) {
    float d2 = dot(w.xz, w.xz);
    c *= mix(uPool.y, uPool.z, exp(-d2 / (2.0 * uPool.x * uPool.x)));
    return c + uRelicCol * 0.2 * exp(-d2 / 160.0) * smoothstep(9.0, 0.0, w.y);
  }
  // Painted light: a soft two-tone split between a warm lit side and a cool shadow side.
  vec3 paintLight(vec3 base, vec3 N, vec3 V, float spec) {
    float ndl = dot(N, uKey);
    float lit = smoothstep(-0.12, 0.5, ndl);
    vec3 shadow = base * vec3(0.36, 0.40, 0.52);
    vec3 lightC = base * uKeyCol * 1.06;
    vec3 c = mix(shadow, lightC, lit);
    c += base * mix(uGround, uSky, N.y * 0.5 + 0.5) * 0.18;
    vec3 H = normalize(uKey + V);
    c += uKeyCol * pow(max(dot(N, H), 0.0), 18.0) * spec * lit;
    return c;
  }`;

const PIECE_FS = /* glsl */ `
  uniform vec3 uArmor; uniform vec3 uSuit; uniform vec3 uMetal; uniform vec3 uDark; uniform vec3 uRock;
  uniform vec3 uTeam[5]; uniform vec3 uTeamDark[5]; uniform vec3 uRim[5];
  uniform float uHeight; uniform float uRimAmt; uniform float uLightAmt;
  varying vec3 vN; varying vec3 vW; varying float vPart; varying float vY; varying vec2 vData;
  ${LIGHT_GLSL}
  void main() {
    int team = int(vData.x + 0.5);
    int p = int(vPart + 0.5);
    vec3 base; float spec = 0.15;
    if (p == 0) { base = uArmor; spec = 0.35; }
    else if (p == 1) { base = uTeam[team]; spec = 0.3; }
    else if (p == 2) base = uSuit;
    else if (p == 3) { base = uMetal; spec = 0.7; }
    else if (p == 5) base = uTeamDark[team];
    else if (p == 6) base = uDark;
    else base = uRock;
    vec3 N = normalize(vN);
    vec3 V = normalize(cameraPosition - vW);
    vec3 c;
    if (p == 4) {
      c = mix(uRim[team], vec3(0.9, 0.97, 1.0), 0.35) * uLightAmt; // small lights: unlit, under bloom
    } else {
      c = paintLight(base, N, V, spec);
      // the gradient painted onto every piece: dark at the feet, bright at the shoulders
      float h = clamp(vY / uHeight, 0.0, 1.0);
      c *= mix(0.55, 1.1, smoothstep(0.0, 1.0, h));
      float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
      c += uRim[team] * fres * uRimAmt;
    }
    if (p != 4) c = worldLight(c, vW);
    c = mix(c, vec3(1.0, 0.86, 0.7), vData.y * 0.3);
    gl_FragColor = vec4(c, 1.0);
  }`;

const TILE_VS = /* glsl */ `
  attribute float tint;
  varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying float vTint;
  void main() {
    vUv = uv; vTint = tint; vN = normal;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const TILE_FS = /* glsl */ `
  uniform sampler2D uAtlas; uniform sampler2D uGlow; uniform float uTime; uniform float uGlowAmt;
  varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying float vTint;
  ${LIGHT_GLSL}
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    vec3 N = normalize(vN);
    vec3 alb = texture2D(uAtlas, vUv).rgb;
    // fine world-space grain keeps closeups from looking blurry
    float g = noise(vW.xz * 3.1) * 0.6 + noise(vW.xz * 9.0) * 0.4;
    alb *= 0.93 + g * 0.12;
    vec3 c;
    if (vTint > 0.99) {
      // tops: the light is painted into the atlas; only a gentle lift from the key
      c = alb * (0.92 + 0.12 * max(dot(N, uKey), 0.0)) * uKeyCol;
    } else {
      // bevels and sides: real light, so the lit and shadowed edges outline every piece
      vec3 V = normalize(cameraPosition - vW);
      c = paintLight(alb * 1.05, N, V, 0.25) * vTint;
      if (vTint < 0.6) c *= 0.55;
    }
    vec3 glow = texture2D(uGlow, vUv).rgb;
    float pulse = 0.82 + 0.18 * sin(uTime * 1.7 + length(vW.xz) * 0.35);
    c = worldLight(c, vW);
    c += glow * glow * uGlowAmt * pulse;
    gl_FragColor = vec4(c, 1.0);
  }`;

const FRAME_FS = /* glsl */ `
  uniform vec3 uFloor; uniform vec3 uFrame; uniform vec3 uTrim;
  varying vec3 vN; varying vec3 vW; varying float vPart;
  ${LIGHT_GLSL}
  void main() {
    int p = int(vPart + 0.5);
    vec3 base = p == 0 ? uFloor : p == 1 ? uFrame : uTrim;
    vec3 V = normalize(cameraPosition - vW);
    vec3 c = worldLight(paintLight(base, normalize(vN), V, p == 2 ? 0.8 : 0.25), vW);
    gl_FragColor = vec4(c, 1.0);
  }`;
const FRAME_VS = /* glsl */ `
  attribute float part;
  varying vec3 vN; varying vec3 vW; varying float vPart;
  void main() {
    vN = normal; vPart = part;
    vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

// Camera-facing quads. Sprites: soft glows, rings and smoke. Segments: tracers and beams.
const SPRITE_VS = /* glsl */ `
  attribute vec4 iPos;   // xyz, size
  attribute vec4 iCol;   // rgb, alpha
  attribute float iKind;
  varying vec2 vUv; varying vec4 vCol; varying float vKind;
  void main() {
    vUv = uv; vCol = iCol; vKind = iKind;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 p = iPos.xyz + (right * position.x + up * position.y) * iPos.w;
    if (iKind > 2.5) p = iPos.xyz + vec3(position.x, 0.0, -position.y) * iPos.w; // flat on the ground
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`;
const SPRITE_FS = /* glsl */ `
  varying vec2 vUv; varying vec4 vCol; varying float vKind;
  void main() {
    vec2 d = vUv - 0.5; float r = length(d) * 2.0;
    float a;
    if (vKind < 0.5) a = pow(max(0.0, 1.0 - r), 2.2);                 // soft glow
    else if (vKind < 1.5) a = smoothstep(0.7, 0.88, r) * smoothstep(1.0, 0.9, r); // ring
    else if (vKind < 2.5) a = smoothstep(1.0, 0.2, r) * 0.9;         // smoke puff
    else if (vKind < 3.5) a = smoothstep(1.0, 0.25, r);              // ground glow
    else a = smoothstep(0.8, 0.86, r) * smoothstep(1.0, 0.94, r);    // ground ring
    if (a < 0.003) discard;
    gl_FragColor = vec4(vCol.rgb * a * vCol.a, vKind > 1.5 && vKind < 2.5 ? a * vCol.a : 0.0);
  }`;

const SEG_VS = /* glsl */ `
  attribute vec3 iA; attribute vec3 iB; attribute vec4 iCol; attribute float iW;
  varying vec2 vUv; varying vec4 vCol;
  void main() {
    vUv = uv; vCol = iCol;
    vec3 p = mix(iA, iB, position.x);
    vec3 dir = normalize(iB - iA);
    vec3 toCam = normalize(cameraPosition - p);
    vec3 side = normalize(cross(dir, toCam));
    p += side * position.y * iW;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`;
const SEG_FS = /* glsl */ `
  varying vec2 vUv; varying vec4 vCol;
  void main() {
    float across = 1.0 - abs(vUv.y - 0.5) * 2.0;
    float along = smoothstep(0.0, 0.25, vUv.x);
    float a = pow(across, 1.5) * along;
    gl_FragColor = vec4(vCol.rgb * a * vCol.a, 0.0);
  }`;

const SHADOW_FS = /* glsl */ `
  varying vec2 vUv; varying vec4 vCol; varying float vKind;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float a = smoothstep(1.0, 0.15, r) * vCol.a;
    gl_FragColor = vec4(vCol.rgb, a);
  }`;

// Health bars: tiny clean pills over damaged units, always over bunkers.
const BAR_VS = /* glsl */ `
  attribute vec4 iPos;  // xyz, width
  attribute vec2 iFill; // fill 0..1, height
  uniform float uScale;
  varying vec2 vUv; varying vec2 vFill;
  void main() {
    vUv = uv; vFill = iFill;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 p = iPos.xyz + right * position.x * iPos.w * uScale + up * position.y * iFill.y * uScale;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`;
const BAR_FS = /* glsl */ `
  uniform vec2 uPx; // border size in uv per unit width
  varying vec2 vUv; varying vec2 vFill;
  void main() {
    vec2 b = vec2(0.035, 0.22);
    bool inside = vUv.x > b.x && vUv.x < 1.0 - b.x && vUv.y > b.y && vUv.y < 1.0 - b.y;
    vec3 c = vec3(0.04, 0.045, 0.06);
    float alpha = 0.85;
    if (inside) {
      float x = (vUv.x - b.x) / (1.0 - 2.0 * b.x);
      float f = vFill.x;
      vec3 good = vec3(0.47, 0.80, 0.42), mid = vec3(0.90, 0.76, 0.30), low = vec3(0.88, 0.33, 0.27);
      vec3 fc = f > 0.55 ? good : f > 0.28 ? mid : low;
      float shade = 0.82 + 0.3 * smoothstep(b.y, 1.0 - b.y, vUv.y);
      c = x < f ? fc * shade : vec3(0.12, 0.13, 0.16);
      alpha = 1.0;
    }
    gl_FragColor = vec4(c, alpha);
  }`;

const GRADE_FS = /* glsl */ `
  uniform sampler2D tDiffuse; uniform vec2 uRes;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tDiffuse, vUv).rgb;
    // gentle filmic shoulder so the glow never clips to flat white
    c = c / (1.0 + max(vec3(0.0), c - 0.8) * 0.9);
    // split toning: cool shadows, warm highlights
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    c += mix(vec3(-0.008, 0.0, 0.025), vec3(0.025, 0.012, -0.015), smoothstep(0.1, 0.7, l));
    c = mix(vec3(l), c, 1.04);
    // vignette
    vec2 d = vUv - 0.5; d.x *= uRes.x / uRes.y;
    c *= 1.0 - smoothstep(0.45, 1.25, length(d)) * 0.55;
    gl_FragColor = vec4(pow(max(c, 0.0), vec3(1.0 / 1.03)), 1.0);
  }`;

// ---------------- scene ----------------

function quadGeo() {
  const g = new THREE.PlaneGeometry(1, 1);
  return g;
}
function segGeo() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0, 0, 0.5, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

function instAttr(geo, name, size, count) {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
  a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute(name, a);
  return a;
}

export class StarScene {
  constructor(canvas, w, h, sc, opts = {}) {
    this.sc = sc;
    this.w = w; this.h = h;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.setPixelRatio(opts.pixelRatio || 1);
    r.setSize(w, h, false);
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    r.setClearColor(col(STYLE.background));

    const scene = (this.scene = new THREE.Scene());
    this.camera = new THREE.PerspectiveCamera(30, w / h, 1, 1500);

    const key = new THREE.Vector3(...STYLE.keyDir).normalize();
    this.lightU = {
      uKey: { value: key }, uKeyCol: { value: v3(STYLE.keyColor) },
      uSky: { value: v3(STYLE.skyColor) }, uGround: { value: v3(STYLE.groundColor) },
      uRelicCol: { value: v3(STYLE.relicGlow) },
      uPool: { value: new THREE.Vector3(STYLE.pool.radius, STYLE.pool.edge, STYLE.pool.center) },
    };
    this.time = { value: 0 };

    this.buildGround();
    this.buildBoard();
    this.buildPieces();
    this.buildProps();
    this.buildRelic();
    this.buildFx();

    // post
    const comp = (this.composer = new EffectComposer(r));
    comp.setPixelRatio(opts.pixelRatio || 1);
    comp.setSize(w, h);
    comp.addPass(new RenderPass(scene, this.camera));
    const B = STYLE.bloom;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), B.strength, B.radius, B.threshold);
    comp.addPass(this.bloom);
    this.grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(w, h) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: GRADE_FS,
    });
    comp.addPass(this.grade);
  }

  pieceMaterial(height, extra = {}) {
    const teams = [...TEAMS, { paint: '#8a8f99', rim: '#b9c4d6', dark: '#3c4048' }];
    return new THREE.ShaderMaterial({
      vertexShader: PIECE_VS, fragmentShader: PIECE_FS,
      uniforms: {
        ...this.lightU,
        uArmor: { value: v3(extra.armor || STYLE.armor) }, uSuit: { value: v3(STYLE.suit) },
        uMetal: { value: v3(STYLE.metal) }, uDark: { value: v3('#15171c') }, uRock: { value: v3(extra.rock || '#6b6455') },
        uTeam: { value: teams.map((t) => v3(t.paint)) }, uTeamDark: { value: teams.map((t) => v3(t.dark)) },
        uRim: { value: teams.map((t) => v3(t.rim)) },
        uHeight: { value: height }, uRimAmt: { value: extra.rim ?? 0.5 }, uLightAmt: { value: extra.light ?? 0.95 },
      },
    });
  }

  instanced(geo, mat, count) {
    const g = geo.clone();
    const data = instAttr(g, 'iData', 4, count);
    const mesh = new THREE.InstancedMesh(g, mat, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.userData.data = data;
    this.scene.add(mesh);
    return mesh;
  }

  buildGround() {
    // dark table below the board, lighter right under it so the board floats in a soft pool
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(256, 256, 30, 256, 256, 256);
    g.addColorStop(0, '#232833'); g.addColorStop(0.45, '#151921'); g.addColorStop(1, STYLE.background);
    x.fillStyle = g; x.fillRect(0, 0, 512, 512);
    const tex = new THREE.CanvasTexture(c);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshBasicMaterial({ map: tex }));
    m.rotation.x = -Math.PI / 2; m.position.y = -3.3;
    this.scene.add(m);
  }

  buildBoard() {
    const { canvas, glow } = paintBoard();
    const atlas = new THREE.CanvasTexture(canvas);
    atlas.flipY = false; atlas.anisotropy = 8; atlas.colorSpace = THREE.NoColorSpace;
    atlas.generateMipmaps = true; atlas.minFilter = THREE.LinearMipmapLinearFilter;
    const glowTex = new THREE.CanvasTexture(glow);
    glowTex.flipY = false; glowTex.colorSpace = THREE.NoColorSpace;
    this.tileMat = new THREE.ShaderMaterial({
      vertexShader: TILE_VS, fragmentShader: TILE_FS,
      uniforms: { ...this.lightU, uAtlas: { value: atlas }, uGlow: { value: glowTex }, uTime: this.time, uGlowAmt: { value: 1.5 } },
    });
    this.scene.add(new THREE.Mesh(buildTileGeometry(), this.tileMat));
    const frameMat = new THREE.ShaderMaterial({
      vertexShader: FRAME_VS, fragmentShader: FRAME_FS,
      uniforms: { ...this.lightU, uFloor: { value: v3('#0b0d11') }, uFrame: { value: v3(STYLE.boardFrame) }, uTrim: { value: v3(STYLE.boardTrim) } },
    });
    this.scene.add(new THREE.Mesh(buildFrameGeometry(), frameMat));
  }

  buildPieces() {
    const max = 1400;
    this.unitMeshes = [
      this.instanced(M.trooper(), this.pieceMaterial(1.5), max),
      this.instanced(M.raider(), this.pieceMaterial(1.45), max),
      this.instanced(M.brute(), this.pieceMaterial(1.7), max),
      this.instanced(M.sniper(), this.pieceMaterial(1.75), max),
      this.instanced(M.howitzer(), this.pieceMaterial(1.8), 200),
      this.instanced(M.builderDrone(), this.pieceMaterial(1.3), 8),
    ];
    this.bunkerMesh = this.instanced(M.bunker(), this.pieceMaterial(3.2, { rim: 0.35 }), 32);
    this.hangarMesh = this.instanced(M.bayHangar(), this.pieceMaterial(3.4, { rim: 0.25 }), 4);
    // hangars: in each bay, door facing the board center
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    let i = 0;
    for (const [c, r] of [[0, 7], [0, 0], [7, 0], [7, 7]]) {
      const x = tileCenter(c), z = tileCenter(r);
      const owner = bayOwner(c, r);
      // door is at local -z; point it at the board center
      const ang = Math.atan2(-x, -z); // direction to center
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang + Math.PI);
      const ox = Math.sign(x) * 5.5, oz = Math.sign(z) * 5.5;
      m4.compose(new THREE.Vector3(x + ox, tileTop(c, r), z + oz), q, new THREE.Vector3(1, 1, 1));
      this.hangarMesh.setMatrixAt(i, m4);
      this.hangarMesh.userData.data.setX(i, owner);
      i++;
    }
    this.hangarMesh.count = 4;
    this.hangarMesh.instanceMatrix.needsUpdate = true;
    this.hangarMesh.userData.data.needsUpdate = true;
    // shards from destroyed units: small team-painted plates
    const shard = new THREE.BoxGeometry(0.28, 0.08, 0.2).toNonIndexed();
    shard.setAttribute('part', new THREE.BufferAttribute(new Float32Array(shard.attributes.position.count).fill(1), 1));
    this.shardMesh = this.instanced(shard, this.pieceMaterial(0.2, { rim: 0.2 }), 1500);
  }

  buildProps() {
    // Scenery that tells you which ring you are in, kept small so it never hides a unit:
    // rocks and scrub posts outside, crates and fuel drums on the plating, pylons on the deck.
    const rng = mulberry32(77);
    const rock = new THREE.DodecahedronGeometry(1, 0);
    rock.scale(1, 0.6, 1);
    const rockGeo = M_tag(rock, 7);
    const crate = M.crateGeo();
    const pylon = M.pylonGeo();
    const sets = [[], [], []];
    const avoid = this.sc.bunkers.map((b) => [b.x, b.z]);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      if (isBay(c, r)) continue;
      const ring = tileRing(c, r);
      if (ring === 3) continue;
      const n = ring === 0 ? 5 : 3;
      for (let k = 0; k < n; k++) {
        const x = tileCenter(c) + (rng() - 0.5) * 18, z = tileCenter(r) + (rng() - 0.5) * 18;
        if (avoid.some(([ax, az]) => Math.hypot(ax - x, az - z) < 7)) continue;
        sets[ring].push({ x, z, y: tileTop(c, r), rot: rng() * 6.28, s: 0.6 + rng() * 0.9 });
      }
    }
    const place = (geo, list, mat, scale) => {
      const mesh = this.instanced(geo, mat, list.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
      list.forEach((p, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rot);
        const s = p.s * scale;
        m4.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(s, s, s));
        mesh.setMatrixAt(i, m4);
        mesh.userData.data.setX(i, 4);
      });
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true; mesh.userData.data.needsUpdate = true;
      return mesh;
    };
    place(rockGeo, sets[0], this.pieceMaterial(0.8, { rim: 0.1, rock: '#7a6f58' }), 1.1);
    place(crate, sets[1], this.pieceMaterial(1.2, { rim: 0.1, armor: '#8a8070' }), 1);
    place(pylon, sets[2], this.pieceMaterial(2.0, { rim: 0.1, armor: '#9aa4a8' }), 1);
    this.propCount = sets[0].length + sets[1].length + sets[2].length;
  }

  buildRelic() {
    const g = new THREE.Group();
    const stone = this.instanced(M.relicStone(), this.pieceMaterial(3, { rim: 0.15 }), 1);
    const m4 = new THREE.Matrix4().makeTranslation(0, tileTop(3, 3), 0);
    stone.setMatrixAt(0, m4); stone.userData.data.setX(0, 4); stone.count = 1;
    stone.instanceMatrix.needsUpdate = true; stone.userData.data.needsUpdate = true;
    // obsidian spire with energy in its edges
    const spireMat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.time, uA: { value: v3(STYLE.relicGlow) }, uB: { value: v3(STYLE.relicGlow2) }, ...this.lightU },
      vertexShader: `varying vec3 vN; varying vec3 vW; varying vec3 vL;
        void main(){ vL = position; vN = normalize(mat3(modelMatrix)*normal); vec4 w = modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `uniform float uTime; uniform vec3 uA; uniform vec3 uB; varying vec3 vN; varying vec3 vW; varying vec3 vL;
        ${LIGHT_GLSL}
        void main(){
          vec3 N = normalize(vN); vec3 V = normalize(cameraPosition - vW);
          vec3 c = paintLight(vec3(0.16, 0.13, 0.22), N, V, 1.2);
          float fres = pow(1.0 - max(dot(N, V), 0.0), 2.5);
          float band = smoothstep(0.85, 1.0, sin(vL.y * 3.0 - uTime * 2.2) * 0.5 + 0.5);
          c += mix(uB, uA, fres) * (fres * 1.1 + band * 0.9);
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.spire = new THREE.Mesh(M.relicSpire(), spireMat);
    this.relicY = tileTop(3, 3);
    this.scene.add(this.spire);
    // floating halo ring and orbiting shards, energy colored
    const glowMat = new THREE.MeshBasicMaterial({ color: col(STYLE.relicGlow).multiplyScalar(1.5) });
    this.halo = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.07, 6, 48), glowMat);
    this.scene.add(this.halo);
    this.orbit = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.35, 0), new THREE.MeshBasicMaterial({ color: col(STYLE.relicGlow2).multiplyScalar(1.3) }), 6);
    this.scene.add(this.orbit);
    this.scene.add(g);
  }

  buildFx() {
    const maxS = 4000;
    // ground decals (scorch) and blob shadows: normal blending, under everything
    const mkSprite = (fs, blending, count, depthWrite = false, order = 0) => {
      const geo = quadGeo();
      const pos = instAttr(geo, 'iPos', 4, count);
      const c = instAttr(geo, 'iCol', 4, count);
      const kind = instAttr(geo, 'iKind', 1, count);
      const mat = new THREE.ShaderMaterial({
        vertexShader: SPRITE_VS, fragmentShader: fs, transparent: true, depthWrite,
        blending, premultipliedAlpha: blending === THREE.AdditiveBlending,
      });
      if (blending === THREE.AdditiveBlending) { mat.blending = THREE.CustomBlending; mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.OneMinusSrcAlphaFactor; }
      const mesh = new THREE.InstancedMesh(geo, mat, count);
      mesh.frustumCulled = false; mesh.count = 0; mesh.renderOrder = order;
      this.scene.add(mesh);
      return { mesh, pos, c, kind, n: 0, max: count };
    };
    this.shadows = mkSprite(SHADOW_FS, THREE.NormalBlending, maxS, false, 1);
    this.decals = mkSprite(SHADOW_FS, THREE.NormalBlending, 1200, false, 2);
    this.sprites = mkSprite(SPRITE_FS, THREE.AdditiveBlending, 3000, false, 10);
    // segments: tracers and sniper beams
    const sg = segGeo();
    this.segA = instAttr(sg, 'iA', 3, 2000); this.segB = instAttr(sg, 'iB', 3, 2000);
    this.segC = instAttr(sg, 'iCol', 4, 2000); this.segW = instAttr(sg, 'iW', 1, 2000);
    const segMat = new THREE.ShaderMaterial({ vertexShader: SEG_VS, fragmentShader: SEG_FS, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.segs = new THREE.InstancedMesh(sg, segMat, 2000);
    this.segs.frustumCulled = false; this.segs.count = 0; this.segs.renderOrder = 11;
    this.scene.add(this.segs);
    // health bars
    const bg = quadGeo();
    this.barPos = instAttr(bg, 'iPos', 4, 2500);
    this.barFill = instAttr(bg, 'iFill', 2, 2500);
    this.barMat = new THREE.ShaderMaterial({ vertexShader: BAR_VS, fragmentShader: BAR_FS, transparent: true, depthTest: false, depthWrite: false, uniforms: { uScale: { value: 1 }, uPx: { value: new THREE.Vector2() } } });
    this.bars = new THREE.InstancedMesh(bg, this.barMat, 2500);
    this.bars.frustumCulled = false; this.bars.count = 0; this.bars.renderOrder = 20;
    this.scene.add(this.bars);
  }

  setCamera({ target, dist, elev, az, fov = 30, bars = 1 }) {
    const e = THREE.MathUtils.degToRad(elev), a = THREE.MathUtils.degToRad(az);
    const t = new THREE.Vector3(...target);
    this.camera.fov = fov;
    this.camera.position.set(t.x + Math.sin(a) * Math.cos(e) * dist, t.y + Math.sin(e) * dist, t.z + Math.cos(a) * Math.cos(e) * dist);
    this.camera.lookAt(t);
    this.camera.updateProjectionMatrix();
    this.barMat.uniforms.uScale.value = bars;
  }

  // ---- per-frame instance updates ----
  update() {
    const sc = this.sc;
    this.time.value = sc.time;
    const counts = [0, 0, 0, 0, 0, 0];
    const sh = this.shadows; sh.n = 0;
    const bars = { n: 0 };
    const te = new Float32Array(16);
    const pushShadow = (x, y, z, s, a = 0.5) => {
      if (sh.n >= sh.max) return;
      const i = sh.n++;
      sh.pos.setXYZW(i, x + 0.18 * s, y + 0.03, z + 0.12 * s, s);
      sh.c.setXYZW(i, 0.02, 0.02, 0.04, a);
      sh.kind.setX(i, 3);
    };
    const pushBar = (x, y, z, w, fill, h) => {
      if (bars.n >= 2500) return;
      const i = bars.n++;
      this.barPos.setXYZW(i, x, y, z, w);
      this.barFill.setXY(i, fill, h);
    };
    for (const u of sc.units) {
      if (!u.alive) continue;
      const mesh = this.unitMeshes[u.type];
      const i = counts[u.type]++;
      if (i >= mesh.instanceMatrix.count) continue;
      const g = heightAt(u.x, u.z);
      const moving = Math.hypot(u.vx, u.vz) > 0.2;
      const bob = u.type === UT.Howitzer ? 0 : moving ? Math.abs(Math.sin(u.walk)) * 0.07 : 0;
      const hover = u.type === UT.Builder ? 0.25 + Math.sin(sc.time * 2 + u.x) * 0.08 : 0;
      const th = -u.rot, c = Math.cos(th), s = Math.sin(th);
      const back = u.recoil * (u.type === UT.Howitzer ? 0.25 : 0.06);
      const x = u.x - Math.cos(u.rot) * back, z = u.z - Math.sin(u.rot) * back;
      te[0] = c; te[1] = 0; te[2] = -s; te[3] = 0;
      te[4] = 0; te[5] = 1; te[6] = 0; te[7] = 0;
      te[8] = s; te[9] = 0; te[10] = c; te[11] = 0;
      te[12] = x; te[13] = g + bob + hover; te[14] = z; te[15] = 1;
      mesh.instanceMatrix.array.set(te, i * 16);
      mesh.userData.data.setXY(i, u.team, u.flash);
      const r = STATS[u.type].r;
      pushShadow(x, g, z, u.type === UT.Howitzer ? 3.4 : r * 2.4, u.type === UT.Builder ? 0.3 : 0.55);
      if (u.hp < u.maxHp * 0.999) {
        const top = [1.75, 1.7, 2.0, 2.0, 2.15, 1.6][u.type];
        pushBar(u.x, g + top, u.z, u.type === UT.Howitzer ? 2.2 : u.type === UT.Brute ? 1.4 : 1.1, Math.max(0, u.hp / u.maxHp), 0.2);
      }
    }
    this.unitMeshes.forEach((m, t) => {
      m.count = Math.min(counts[t], m.instanceMatrix.count);
      m.instanceMatrix.needsUpdate = true;
      m.userData.data.needsUpdate = true;
    });

    // bunkers
    const bm = this.bunkerMesh;
    sc.bunkers.forEach((b, i) => {
      const g = heightAt(b.x, b.z);
      const m4 = new THREE.Matrix4().makeRotationY((b.team * Math.PI) / 2 + 0.2);
      m4.setPosition(b.x, g, b.z);
      bm.setMatrixAt(i, m4);
      bm.userData.data.setXY(i, b.team, 0);
      pushShadow(b.x, g, b.z, 9.5, 0.5);
      pushBar(b.x, g + 5.6, b.z, 5.2, b.hp, 0.42);
    });
    bm.count = sc.bunkers.length;
    bm.instanceMatrix.needsUpdate = true; bm.userData.data.needsUpdate = true;
    sh.mesh.count = sh.n;
    for (const a of [sh.pos, sh.c, sh.kind]) a.needsUpdate = true;
    this.bars.count = bars.n;
    this.barPos.needsUpdate = true; this.barFill.needsUpdate = true;

    // shards
    const sm = this.shardMesh; let ns = 0;
    for (const s of sc.shards) {
      if (ns >= 1500) break;
      const g = heightAt(s.x, s.z);
      const m4 = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(s.spin, s.spin * 0.7, s.spin * 0.3));
      m4.setPosition(s.x, g + s.y, s.z);
      sm.setMatrixAt(ns, m4);
      sm.userData.data.setXY(ns, s.team, 0);
      ns++;
    }
    sm.count = ns; sm.instanceMatrix.needsUpdate = true; sm.userData.data.needsUpdate = true;

    this.updateFx();
    this.updateRelic();
  }

  updateFx() {
    const sc = this.sc;
    // decals
    const d = this.decals; d.n = 0;
    for (const k of sc.decals) {
      if (d.n >= d.max) break;
      const i = d.n++;
      const fade = k.age < 0 ? 1 : Math.max(0, 1 - k.age / 20);
      d.pos.setXYZW(i, k.x, heightAt(k.x, k.z) + 0.02, k.z, k.r * 2);
      d.c.setXYZW(i, 0.04, 0.03, 0.03, 0.55 * fade);
      d.kind.setX(i, 3);
    }
    d.mesh.count = d.n; for (const a of [d.pos, d.c, d.kind]) a.needsUpdate = true;

    // sprites (additive)
    const S = this.sprites; S.n = 0;
    const add = (x, y, z, size, rgb, a, kind = 0) => {
      if (S.n >= S.max) return;
      const i = S.n++;
      S.pos.setXYZW(i, x, y, z, size);
      S.c.setXYZW(i, rgb.r, rgb.g, rgb.b, a);
      S.kind.setX(i, kind);
    };
    const rims = TEAMS.map((t) => col(t.rim));
    const warm = col('#ffd9a0');
    for (const f of sc.flashes) {
      const g = heightAt(f.x, f.z);
      add(f.x, g + f.y, f.z, f.size * 1.3, warm, 1.8 * (f.life / f.max));
    }
    for (const b of sc.bursts) {
      const g = heightAt(b.x, b.z);
      const k = b.age / b.dur;
      const rim = rims[b.team];
      if (b.kind === 'hit') add(b.x, g + 0.7, b.z, 0.7, rim, 1.2 * (1 - k));
      else if (b.kind === 'spawn') { add(b.x, g + 0.05, b.z, 2.5 + k * 2, rim, 0.8 * (1 - k), 4); }
      else if (b.kind === 'kill' || b.kind === 'bigkill') {
        const big = b.kind === 'bigkill' ? 1.5 : 1;
        add(b.x, g + 0.8, b.z, (1.2 + k * 1.6) * big, warm, 1.4 * (1 - k) ** 2);
        add(b.x, g + 0.08, b.z, (1 + k * 3.5) * big, rim, 0.9 * (1 - k), 4);
      } else if (b.kind === 'shell') {
        add(b.x, g + 0.9, b.z, 2.5 + k * 2.5, col('#ffb070'), 1.8 * (1 - k) ** 1.5);
        add(b.x, g + 0.1, b.z, 2 + k * 6, col('#ffcf9a'), 0.9 * (1 - k), 4);
        add(b.x, g + 1.2 + k * 1.5, b.z, 2.5 + k * 3, col('#2a2622'), 0.5 * (1 - k), 2);
      }
    }
    // howitzer shells in flight: bright core on an arc
    const segs = { n: 0 };
    const seg = (a, b, c, alpha, w) => {
      if (segs.n >= 2000) return;
      const i = segs.n++;
      this.segA.setXYZ(i, a[0], a[1], a[2]); this.segB.setXYZ(i, b[0], b[1], b[2]);
      this.segC.setXYZW(i, c.r, c.g, c.b, alpha); this.segW.setX(i, w);
    };
    for (const p of sc.projectiles) {
      const ga = heightAt(p.from[0], p.from[2]), gb = heightAt(p.to[0], p.to[2]);
      const at = (t) => {
        const x = p.from[0] + (p.to[0] - p.from[0]) * t, z = p.from[2] + (p.to[2] - p.from[2]) * t;
        let y = p.from[1] + ga + (p.to[1] + gb - p.from[1] - ga) * t;
        if (p.type === UT.Howitzer) y += Math.sin(Math.PI * t) * 6;
        return [x, y, z];
      };
      const t1 = Math.min(1, p.t), t0 = Math.max(0, t1 - (p.type === UT.Howitzer ? 0.12 : 0.35));
      const rim = rims[p.team];
      if (p.type === UT.Howitzer) {
        const h = at(t1);
        add(h[0], h[1], h[2], 1.1, col('#ffc890'), 1.6);
        seg(at(t0), h, col('#ff9a50'), 0.6, 0.25);
      } else {
        const tc = rim.clone().lerp(col('#ffffff'), 0.35);
        seg(at(t0), at(t1), tc, 1.5, p.type === UT.Brute ? 0.26 : 0.18);
      }
    }
    for (const b of sc.beams) {
      const k = b.life / b.max;
      const ga = heightAt(b.from[0], b.from[2]), gb = heightAt(b.to[0], b.to[2]);
      const tc = rims[b.team].clone().lerp(col('#ffffff'), 0.5);
      seg([b.from[0], b.from[1] + ga, b.from[2]], [b.to[0], b.to[1] + gb, b.to[2]], tc, 1.6 * k, 0.12);
      add(b.to[0], b.to[1] + gb, b.to[2], 0.9, tc, 1.0 * k);
    }
    // bunker beacons: a faint team glow at the top of the mast (small, not a light show)
    for (const b of sc.bunkers) {
      const g = heightAt(b.x, b.z);
      const a = (b.team * Math.PI) / 2 + 0.2;
      const lx = -0.6, lz = -0.6;
      const x = b.x + lx * Math.cos(a) + lz * Math.sin(a), z = b.z - lx * Math.sin(a) + lz * Math.cos(a);
      add(x, g + 4.85, z, 1.1, rims[b.team], 0.55 + 0.25 * Math.sin(sc.time * 3 + b.x));
    }
    S.mesh.count = S.n; for (const a of [S.pos, S.c, S.kind]) a.needsUpdate = true;
    this.segs.count = segs.n;
    for (const a of [this.segA, this.segB, this.segC, this.segW]) a.needsUpdate = true;
  }

  updateRelic() {
    const t = this.sc.time, y = this.relicY;
    this.spire.position.set(0, y + 5.4 + Math.sin(t * 1.2) * 0.25, 0);
    this.spire.rotation.y = t * 0.3;
    this.halo.position.set(0, y + 5.4, 0);
    this.halo.rotation.set(Math.PI / 2 + Math.sin(t * 0.7) * 0.15, 0, t * 0.4);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 6; i++) {
      const a = t * 0.6 + (i / 6) * Math.PI * 2;
      m4.makeRotationY(a * 2).setPosition(Math.cos(a) * 3.6, y + 4.2 + Math.sin(a * 2 + i) * 0.6, Math.sin(a) * 3.6);
      this.orbit.setMatrixAt(i, m4);
    }
    this.orbit.instanceMatrix.needsUpdate = true;
    // soft ground glow under the spire (the only standing light on the board)
    const S = this.sprites;
    const add = (x, yy, z, size, c, a, kind) => {
      const i = S.n++;
      S.pos.setXYZW(i, x, yy, z, size); S.c.setXYZW(i, c.r, c.g, c.b, a); S.kind.setX(i, kind);
    };
    add(0, y + 0.06, 0, 15, col(STYLE.relicGlow), 0.3 + 0.08 * Math.sin(t * 1.7), 3);
    add(0, y + 5.4, 0, 6, col(STYLE.relicGlow2), 0.3, 0);
    S.mesh.count = S.n; for (const a of [S.pos, S.c, S.kind]) a.needsUpdate = true;
  }

  render() {
    this.update();
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    this.composer.render();
  }

  stats() {
    const i = this.renderer.info;
    return { calls: i.render.calls, triangles: i.render.triangles, props: this.propCount };
  }
}

function M_tag(g, part) {
  const out = g.index ? g.toNonIndexed() : g;
  out.setAttribute('part', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count).fill(part), 1));
  return out;
}
