// Zone Control environment concept: fantasy grass board.
// Standalone scene, not game code. The board follows the real map: 8x8 tiles, ring = distance
// from the map edge (0 outer .. 3 center 2x2), and the four corner tiles are cut out as upgrade bays.
// Every repeated thing is one InstancedMesh (or one merged mesh), never one object per item.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const Q = new URLSearchParams(location.search);
const SHOT = Q.get('shot') || 'overview';
const W = +(Q.get('w') || innerWidth);
const H = +(Q.get('h') || innerHeight);
const DPR = +(Q.get('dpr') || Math.min(devicePixelRatio, 2));
const DENSITY = +(Q.get('density') || 1); // grass density multiplier, for perf testing
const LIVE = Q.has('live');

// ---------------------------------------------------------------------------------------------
// Style numbers for this concept (kept together so the look can be tuned in one place)
// ---------------------------------------------------------------------------------------------
const T = 4; // tile size in world units
const N = 8; // tiles per side
const HALF = (T * N) / 2;
const GAP = 0.16; // groove between tile pieces
const RING_TOP = [0.0, 0.07, 0.14, 0.24]; // terraces rise gently toward the center
const SLAB_DEPTH = 0.55;

const STYLE = {
  background: '#1a1f1b',
  fog: '#3a4038',
  sky: { zenith: '#1f2a2e', horizon: '#6a6b5b' },
  sun: { color: '#ffe6c4', intensity: 3.4, dir: [-0.55, 0.62, 0.42] },
  hemi: { sky: '#aebcc0', ground: '#3b3322', intensity: 1.5 },
  exposure: 1.25,
  groove: '#211e1a',
  table: '#141614',
  frame: '#2f241b',
  soil: ['#2e241b', '#3a2e22', '#241d16'],
  // Per ring: ground under the grass, grass blade colors (base mix), blade height range, blades per tile.
  ring: [
    { name: 'Meadow', ground: ['#55543a', '#64603f', '#46492f'], blades: ['#7a7f48', '#868552', '#6b7543', '#958f64'], h: [0.1, 0.24], perTile: 5200 },
    { name: 'Deep grass', ground: ['#34482a', '#3e5530', '#2c3d23'], blades: ['#4a7230', '#3d662b', '#56783a', '#355a27'], h: [0.08, 0.17], perTile: 6400 },
    { name: 'Moss glade', ground: ['#3a4a38', '#44553f', '#33402f'], blades: ['#557055', '#5f7656', '#4b6650', '#6a8058'], h: [0.045, 0.095], perTile: 7000 },
    { name: 'Ancient stones', ground: ['#3c4530', '#4a5236', '#353d2b'], blades: ['#66783f', '#5d7040', '#718246'], h: [0.05, 0.11], perTile: 2600 },
  ],
  windStrength: 1.0,
  rune: '#5fae9f', // muted teal, the only glow on the board
  teams: ['#3d5f92', '#93413a', '#b18f48', '#65558a'],
};

// ---------------------------------------------------------------------------------------------
// Small deterministic noise helpers
// ---------------------------------------------------------------------------------------------
let seed = 20261128;
function rand() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}
const rr = (a, b) => a + (b - a) * rand();
function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 4) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; }
  return s / (1 - Math.pow(0.5, oct));
}
const hex = (h) => new THREE.Color(h);
function mixHex(a, b, t) { return hex(a).lerp(hex(b), t); }

// ---------------------------------------------------------------------------------------------
// Map helpers (mirror src/sim/map.ts: ring = distance in tiles from the nearest edge)
// ---------------------------------------------------------------------------------------------
const ringOf = (c, r) => Math.min(c, r, N - 1 - c, N - 1 - r);
const isBay = (c, r) => (c === 0 || c === N - 1) && (r === 0 || r === N - 1);
const tileCenter = (c, r) => [(c - (N - 1) / 2) * T, (r - (N - 1) / 2) * T];
const tiles = [];
for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
  const ring = ringOf(c, r);
  tiles.push({ c, r, ring, bay: isBay(c, r), center: ring === 3 });
}
function topAt(x, z) {
  const c = Math.max(0, Math.min(N - 1, Math.floor((x + HALF) / T)));
  const r = Math.max(0, Math.min(N - 1, Math.floor((z + HALF) / T)));
  return isBay(c, r) ? 0.12 : RING_TOP[ringOf(c, r)];
}

// ---------------------------------------------------------------------------------------------
// Renderer, scene, lights
// ---------------------------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(DPR);
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = STYLE.exposure;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.info.autoReset = false;
document.getElementById('view').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = hex(STYLE.background);
scene.fog = new THREE.Fog(STYLE.fog, 40, 95);

const hemi = new THREE.HemisphereLight(STYLE.hemi.sky, STYLE.hemi.ground, STYLE.hemi.intensity);
scene.add(hemi);
const sun = new THREE.DirectionalLight(STYLE.sun.color, STYLE.sun.intensity);
sun.position.set(...STYLE.sun.dir).multiplyScalar(40);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -21, right: 21, top: 21, bottom: -21, near: 1, far: 90 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
sun.shadow.radius = 3;
scene.add(sun);

const camera = new THREE.PerspectiveCamera(35, W / H, 0.05, 200);
const uTime = { value: 0 };
const counts = {};

function finish(mesh, { cast = true, receive = true } = {}) {
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  if (mesh.isInstancedMesh) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
  }
  scene.add(mesh);
  return mesh;
}
function paint(geo, color) {
  const c = hex(color);
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
function strip(geo) { // keep position/normal/color only so geometries can merge
  for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'color'].includes(k)) geo.deleteAttribute(k);
  return geo.index ? geo.toNonIndexed() : geo;
}
function merged(parts) { return mergeGeometries(parts.map(strip)); }
const M4 = new THREE.Matrix4(), Qt = new THREE.Quaternion(), V3 = new THREE.Vector3(), S3 = new THREE.Vector3(), E = new THREE.Euler();
function place(mesh, i, x, y, z, ry = 0, s = 1, rx = 0, rz = 0, sy = s) {
  E.set(rx, ry, rz);
  Qt.setFromEuler(E);
  M4.compose(V3.set(x, y, z), Qt, S3.set(s, sy, s));
  mesh.setMatrixAt(i, M4);
}

// ---------------------------------------------------------------------------------------------
// Table, frame and groove plate under the pieces
// ---------------------------------------------------------------------------------------------
function canvasTex(size, fn, srgb = true) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  fn(ctx, size);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function noiseFill(ctx, size, cols, scale, oct = 4) {
  const img = ctx.createImageData(size, size);
  const A = cols.map(hex);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const n = fbm(x / size * scale, y / size * scale, oct);
    const m = fbm(x / size * scale * 3 + 7, y / size * scale * 3 + 3, 3);
    const c = A[0].clone().lerp(A[1], Math.min(1, n * 1.3)).lerp(A[2], Math.max(0, m - 0.55) * 1.6);
    const i = (y * size + x) * 4;
    img.data[i] = c.r * 255; img.data[i + 1] = c.g * 255; img.data[i + 2] = c.b * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

{
  const tableTex = canvasTex(512, (ctx, s) => noiseFill(ctx, s, ['#121412', '#1b1e1a', '#0d0f0d'], 6));
  tableTex.repeat.set(6, 6);
  const table = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), new THREE.MeshStandardMaterial({ map: tableTex, roughness: 1 }));
  table.rotation.x = -Math.PI / 2;
  table.position.y = -0.72;
  finish(table, { cast: false });

  const groove = new THREE.Mesh(new THREE.BoxGeometry(T * N + 0.2, 0.4, T * N + 0.2), new THREE.MeshStandardMaterial({ color: STYLE.groove, roughness: 0.95 }));
  groove.position.y = -0.42;
  finish(groove, { cast: false });

  // Carved wooden frame around the board, the "box" every piece sits in.
  const woodTex = canvasTex(512, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    const a = hex('#2a2018'), b = hex('#3d2e21');
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const g = 0.5 + 0.5 * Math.sin(y / s * 90 + fbm(x / s * 3, y / s * 20, 3) * 9);
      const c = a.clone().lerp(b, g * 0.8 + fbm(x / s * 40, y / s * 4, 2) * 0.2);
      const i = (y * s + x) * 4;
      img.data[i] = c.r * 255; img.data[i + 1] = c.g * 255; img.data[i + 2] = c.b * 255; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  });
  const fw = 0.9, fh = 0.95, L = T * N + fw * 2 + 0.2;
  const frameGeo = new RoundedBoxGeometry(L, fh, fw, 3, 0.12);
  const frame = new THREE.InstancedMesh(frameGeo, new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.75, color: '#b9a58a' }), 4);
  const off = HALF + 0.1 + fw / 2, fy = -0.72 + fh / 2 + 0.02;
  place(frame, 0, 0, fy, off);
  place(frame, 1, 0, fy, -off);
  place(frame, 2, off, fy, 0, Math.PI / 2);
  place(frame, 3, -off, fy, 0, Math.PI / 2);
  finish(frame);
  // Brass-free, quiet corner studs: dark stone caps where the frame meets.
  const cap = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.62, 0.7, 1.08, 8), new THREE.MeshStandardMaterial({ color: '#3a3833', roughness: 0.9, flatShading: true }), 4);
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sz], i) => place(cap, i, sx * off, -0.72 + 0.56, sz * off, Math.PI / 8));
  finish(cap);
}

{
  // Sky dome: a quiet dusk gradient so low shots have a horizon instead of a void.
  const dome = new THREE.Mesh(new THREE.SphereGeometry(160, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { zen: { value: hex(STYLE.sky.zenith) }, hor: { value: hex(STYLE.sky.horizon) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 zen; uniform vec3 hor; varying vec3 vP;
      void main(){ float h = normalize(vP).y; float t = pow(clamp(h * 2.2, 0.0, 1.0), 0.6);
        vec3 c = mix(hor, zen, t); c = mix(c, hor * 0.55, clamp(-h * 6.0, 0.0, 1.0));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  dome.renderOrder = -1;
  finish(dome, { cast: false, receive: false });
  // A ring of dark low-poly trees around the table: the board sits in a forest clearing.
  const treeGeo = merged([
    paint(new THREE.CylinderGeometry(0.18, 0.25, 1.4, 5).translate(0, 0.7, 0), '#2b2219'),
    paint(new THREE.ConeGeometry(1.5, 2.6, 7).translate(0, 2.3, 0), '#26361f'),
    paint(new THREE.ConeGeometry(1.2, 2.2, 7).translate(0, 3.4, 0), '#2a3b22'),
    paint(new THREE.ConeGeometry(0.85, 1.8, 7).translate(0, 4.4, 0), '#2e4026'),
  ]);
  const nT = 140;
  const trees = new THREE.InstancedMesh(treeGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }), nT);
  seed = 8080;
  for (let i = 0; i < nT; i++) {
    const a = rand() * Math.PI * 2, r = 38 + rand() * 34;
    place(trees, i, Math.cos(a) * r, -0.72, Math.sin(a) * r, rand() * 6, 1.4 + rand() * 1.6);
    trees.setColorAt(i, hex('#ffffff').multiplyScalar(0.7 + rand() * 0.4));
  }
  finish(trees, { cast: false });
}

// ---------------------------------------------------------------------------------------------
// Tile pieces: soil slabs with strata, one instanced draw
// ---------------------------------------------------------------------------------------------
{
  const geo = new RoundedBoxGeometry(T - GAP, SLAB_DEPTH, T - GAP, 3, 0.1);
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * instanceMatrix * vec4(transformed,1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWP;
float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float n1(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h1(i),h1(i+vec2(1,0)),f.x), mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x), f.y); }`)
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `
  float along = vWP.x * 0.9 + vWP.z * 0.9;
  float band = vWP.y * 16.0 + n1(vec2(along * 1.3, vWP.y * 3.0)) * 2.2;
  float st = fract(band / 3.0);
  vec3 soilA = vec3(${hex(STYLE.soil[0]).toArray().map((v) => v.toFixed(4)).join(',')});
  vec3 soilB = vec3(${hex(STYLE.soil[1]).toArray().map((v) => v.toFixed(4)).join(',')});
  vec3 soilC = vec3(${hex(STYLE.soil[2]).toArray().map((v) => v.toFixed(4)).join(',')});
  vec3 soil = st < 0.45 ? soilA : (st < 0.8 ? soilB : soilC);
  soil *= 0.8 + 0.4 * n1(vWP.xz * 9.0 + vWP.y * 20.0);
  float pebble = step(0.86, n1(vec2(along * 14.0, vWP.y * 30.0)));
  soil = mix(soil, vec3(0.16, 0.15, 0.13), pebble * 0.6);
  vec4 diffuseColor = vec4( soil, opacity );`);
  };
  const playTiles = tiles.filter((t) => !t.bay && !t.center);
  const slabs = new THREE.InstancedMesh(geo, mat, playTiles.length + 1 + 4);
  let i = 0;
  for (const t of playTiles) {
    const [x, z] = tileCenter(t.c, t.r);
    place(slabs, i++, x, RING_TOP[t.ring] - SLAB_DEPTH / 2, z);
  }
  // the center 2x2 is one larger piece
  M4.compose(V3.set(0, RING_TOP[3] - SLAB_DEPTH / 2, 0), Qt.identity(), S3.set((2 * T - GAP) / (T - GAP), 1, (2 * T - GAP) / (T - GAP)));
  slabs.setMatrixAt(i++, M4);
  // bay foundations, lower and stone-capped (the deck sits on top)
  for (const t of tiles.filter((t) => t.bay)) {
    const [x, z] = tileCenter(t.c, t.r);
    place(slabs, i++, x, 0.02 - SLAB_DEPTH / 2, z);
  }
  finish(slabs);
  counts.tilePieces = i;
}

// ---------------------------------------------------------------------------------------------
// Turf tops: one merged mesh with a painted board texture (world-space UVs)
// ---------------------------------------------------------------------------------------------
function tileLocal(x, z) {
  const c = Math.floor((x + HALF) / T), r = Math.floor((z + HALF) / T);
  const u = (x + HALF) / T - c, v = (z + HALF) / T - r;
  return { c, r, u, v, edge: Math.min(u, v, 1 - u, 1 - v) * T };
}
{
  const S = 2048;
  const tex = canvasTex(S, (ctx) => {
    const img = ctx.createImageData(S, S);
    const cols = STYLE.ring.map((r) => r.ground.map(hex));
    const dirt = hex('#3b2f22');
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
      const x = (px / S) * T * N - HALF, z = (py / S) * T * N - HALF;
      const L = tileLocal(x, z);
      const ring = ringOf(Math.min(N - 1, L.c), Math.min(N - 1, L.r));
      const C = cols[ring];
      const n = fbm(x * 0.55, z * 0.55, 4), m = fbm(x * 2.1 + 9, z * 2.1, 3);
      const c = C[0].clone().lerp(C[1], Math.min(1, n * 1.25)).lerp(C[2], Math.max(0, m - 0.5) * 1.5);
      // worn earth near piece edges and in a few patches: reads as a contained, handmade piece
      const worn = Math.max(0, 1 - L.edge / 0.3) * 0.55 + Math.max(0, fbm(x * 0.9 + 31, z * 0.9 - 5, 3) - 0.68) * 2.2;
      c.lerp(dirt, Math.min(0.8, worn));
      c.multiplyScalar(1.02 + 0.3 * fbm(x * 9, z * 9, 2));
      const i = (py * S + px) * 4;
      img.data[i] = c.r * 255; img.data[i + 1] = c.g * 255; img.data[i + 2] = c.b * 255; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const parts = [];
  for (const t of tiles) {
    if (t.bay || t.center) continue;
    const [x, z] = tileCenter(t.c, t.r);
    const g = new THREE.PlaneGeometry(T - GAP - 0.06, T - GAP - 0.06, 1, 1);
    g.rotateX(-Math.PI / 2);
    g.translate(x, RING_TOP[t.ring] + 0.003, z);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let k = 0; k < p.count; k++) uv.setXY(k, (p.getX(k) + HALF) / (T * N), 1 - (p.getZ(k) + HALF) / (T * N));
    parts.push(g);
  }
  const top = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
  finish(top, { cast: false });
}

// ---------------------------------------------------------------------------------------------
// The center piece: worn flagstones, a carved rune ring, four standing stones and an altar
// ---------------------------------------------------------------------------------------------
const CENTER_HALF = T - GAP / 2;
function drawRunes(ctx, S, color, width, alpha, circles = true) {
  ctx.save();
  ctx.translate(S / 2, S / 2);
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineWidth = width;
  const R0 = S * 0.305, R1 = S * 0.355;
  if (circles) {
    ctx.beginPath(); ctx.arc(0, 0, R0 - S * 0.012, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, R1 + S * 0.012, 0, Math.PI * 2); ctx.stroke();
  }
  seed = 777;
  const n = 28;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a);
    ctx.translate(0, -(R0 + R1) / 2);
    const g = S * 0.016;
    ctx.beginPath();
    const strokes = 2 + Math.floor(rand() * 3);
    for (let j = 0; j < strokes; j++) {
      const x0 = (rand() - 0.5) * 2 * g, y0 = (rand() - 0.5) * 2 * g;
      const x1 = (rand() - 0.5) * 2 * g, y1 = (rand() - 0.5) * 2 * g;
      ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    }
    ctx.moveTo(0, -g * 1.2); ctx.lineTo(0, g * 1.2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}
{
  const S = 1024;
  const tex = canvasTex(S, (ctx) => {
    const img = ctx.createImageData(S, S);
    // jittered grid of flagstone seeds
    const G = 11, pts = [];
    seed = 4242;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) pts.push([(i + 0.15 + rand() * 0.7) / G, (j + 0.15 + rand() * 0.7) / G, rand()]);
    const ground = STYLE.ring[3].ground.map(hex);
    const stoneA = hex('#8c887c'), stoneB = hex('#76736a'), moss = hex('#46542f'), mortar = hex('#2e3326');
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
      const u = px / S, v = py / S;
      const dx = u - 0.5, dy = v - 0.5, rad = Math.hypot(dx, dy);
      const gi = Math.floor(u * G), gj = Math.floor(v * G);
      let d1 = 9, d2 = 9, id = 0;
      for (let oj = -1; oj <= 1; oj++) for (let oi = -1; oi <= 1; oi++) {
        const ii = gi + oi, jj = gj + oj;
        if (ii < 0 || jj < 0 || ii >= G || jj >= G) continue;
        const p = pts[jj * G + ii];
        const d = Math.hypot(u - p[0], v - p[1]);
        if (d < d1) { d2 = d1; d1 = d; id = p[2]; } else if (d < d2) d2 = d;
      }
      const wx = u * 8, wy = v * 8;
      const grassN = fbm(wx * 2, wy * 2, 3);
      let c = ground[0].clone().lerp(ground[1], grassN).lerp(ground[2], Math.max(0, fbm(wx * 5, wy * 5, 2) - 0.5));
      const edgeR = 0.43 + (fbm(u * 9, v * 9, 3) - 0.5) * 0.08;
      if (rad < edgeR) {
        const crack = d2 - d1;
        const st = stoneA.clone().lerp(stoneB, id).multiplyScalar(0.82 + 0.3 * fbm(wx * 6, wy * 6, 3));
        // stones fade into turf at the rim, moss grows in the cracks
        const mortarW = 0.006 + Math.max(0, rad - 0.33) * 0.05;
        if (crack < mortarW) c = mortar.clone().lerp(moss, fbm(wx * 10, wy * 10, 2));
        else {
          c = st;
          const mossy = Math.max(0, fbm(wx * 3 + 4, wy * 3, 3) - 0.55) * 2.5 + Math.max(0, 1 - crack / 0.02) * 0.35;
          c.lerp(moss, Math.min(0.85, mossy));
        }
        const rim = Math.max(0, (rad - (edgeR - 0.04)) / 0.04);
        c.lerp(ground[0], Math.min(1, rim));
      }
      // soft worn edge on the piece itself
      const edge = Math.min(u, v, 1 - u, 1 - v) * 8;
      c.lerp(hex('#3b2f22'), Math.max(0, 1 - edge / 0.3) * 0.5);
      const i = (py * S + px) * 4;
      img.data[i] = c.r * 255; img.data[i + 1] = c.g * 255; img.data[i + 2] = c.b * 255; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    drawRunes(ctx, S, '#22251e', S * 0.006, 0.85);
  });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const g = new THREE.PlaneGeometry(2 * CENTER_HALF - 0.06, 2 * CENTER_HALF - 0.06);
  g.rotateX(-Math.PI / 2);
  const plate = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 }));
  plate.position.y = RING_TOP[3] + 0.003;
  finish(plate, { cast: false });

  // faint glow in the carved runes: the one light-emitting thing on the board, kept dim
  const glowTex = canvasTex(1024, (ctx, s) => drawRunes(ctx, s, '#ffffff', s * 0.004, 1, false));
  const glow = new THREE.Mesh(g.clone(), new THREE.MeshBasicMaterial({ map: glowTex, color: STYLE.rune, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.position.y = RING_TOP[3] + 0.006;
  finish(glow, { cast: false, receive: false });

  // standing stones
  const stoneGeo = new THREE.CylinderGeometry(0.2, 0.3, 1, 6, 4);
  {
    const p = stoneGeo.attributes.position;
    seed = 99;
    for (let k = 0; k < p.count; k++) {
      const y = p.getY(k);
      const j = 1 + (vnoise(p.getX(k) * 7 + 3, p.getZ(k) * 7 + y * 5) - 0.5) * 0.35;
      p.setXYZ(k, p.getX(k) * j, y + (y > 0.49 ? (vnoise(p.getX(k) * 9, p.getZ(k) * 9) - 0.3) * 0.25 : 0), p.getZ(k) * j * 0.8);
    }
    stoneGeo.computeVertexNormals();
    const cols = new Float32Array(p.count * 3);
    const base = hex('#6b685f'), mossC = hex('#4d5d33');
    for (let k = 0; k < p.count; k++) {
      const t = Math.max(0, p.getY(k) + 0.1) * 0.8 * vnoise(p.getX(k) * 11, p.getY(k) * 6);
      const c = base.clone().lerp(mossC, Math.min(0.9, t + (p.getY(k) < -0.4 ? 0.5 : 0)));
      cols.set([c.r, c.g, c.b], k * 3);
    }
    stoneGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }
  const stones = new THREE.InstancedMesh(stoneGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }), 4);
  const sr = 2.45;
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sz], i) => {
    const h = [1.05, 0.85, 0.95, 0.75][i];
    place(stones, i, sx * sr, RING_TOP[3] + h / 2 - 0.05, sz * sr, i * 1.3, 1, (i % 2 ? 0.06 : -0.05), (i === 3 ? 0.12 : 0.03), h);
  });
  finish(stones);

  // altar with a small dim crystal
  const altarGeo = merged([
    paint(new THREE.CylinderGeometry(0.55, 0.65, 0.18, 8).translate(0, 0.09, 0), '#5d5a52'),
    paint(new THREE.CylinderGeometry(0.36, 0.44, 0.26, 8).translate(0, 0.31, 0), '#67645b'),
    paint(new THREE.CylinderGeometry(0.42, 0.36, 0.06, 8).translate(0, 0.47, 0), '#5a574f'),
  ]);
  const altar = new THREE.Mesh(altarGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }));
  altar.position.y = RING_TOP[3];
  finish(altar);
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), new THREE.MeshStandardMaterial({ color: '#9fd3c8', emissive: STYLE.rune, emissiveIntensity: 0.55, roughness: 0.3, flatShading: true }));
  crystal.scale.set(1, 1.7, 1);
  crystal.position.y = RING_TOP[3] + 0.8;
  finish(crystal, { receive: false });
  const altarLight = new THREE.PointLight(STYLE.rune, 0.9, 3.2, 2);
  altarLight.position.set(0, RING_TOP[3] + 0.85, 0);
  scene.add(altarLight);
}

// ---------------------------------------------------------------------------------------------
// Grass: one InstancedMesh per ring, wind in the vertex shader
// ---------------------------------------------------------------------------------------------
function bladeGeometry() {
  // 4 segments, tapering, slight forward curve. Height 1, width 1 at the base (scaled per instance).
  const segs = 4, pos = [], col = [], nor = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const w = (1 - Math.pow(t, 1.4)) * 0.5;
    const z = 0.32 * t * t;
    const shade = 0.42 + 0.7 * Math.pow(t, 0.85); // dark at the root, lit at the tip
    if (i < segs) {
      pos.push(-w, t, z, w, t, z);
      col.push(shade, shade, shade * 0.95, shade, shade, shade * 0.95);
      nor.push(-0.25, 1, -0.35, 0.25, 1, -0.35);
    } else {
      pos.push(0, t, z);
      col.push(shade * 1.05, shade * 1.05, shade);
      nor.push(0, 1, -0.35);
    }
  }
  for (let i = 0; i < segs - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const a = (segs - 1) * 2; idx.push(a, a + 1, a + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const nn = [];
  for (let i = 0; i < nor.length; i += 3) { const v = new THREE.Vector3(nor[i], nor[i + 1], nor[i + 2]).normalize(); nn.push(v.x, v.y, v.z); }
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3));
  g.setIndex(idx);
  return g;
}
const WIND_GLSL = `
uniform float uTime;
vec2 windAt(vec2 p, float t) {
  vec2 d = normalize(vec2(1.0, 0.38));
  float gust = smoothstep(0.15, 1.0, 0.5 + 0.5 * sin(dot(p, d) * 0.22 - t * 0.55));
  float w = sin(dot(p, d) * 0.85 - t * 1.7) * 0.5
          + sin(dot(p, vec2(-0.35, 1.0)) * 2.3 - t * 2.4) * 0.22
          + sin(p.x * 6.1 + p.y * 4.7 - t * 4.2) * 0.07;
  float amt = (0.18 + 0.82 * gust) * (0.6 + w);
  return d * amt;
}`;
function grassMaterial(strength) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\n' + WIND_GLSL + '\nvarying float vGust;')
      .replace('#include <project_vertex>', `
  vec4 mvPosition = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  float bladeH = length(instanceMatrix[1].xyz);
  #else
  float bladeH = 0.15;
  #endif
  float hh = position.y * position.y;
  vec2 wv = windAt(mvPosition.xz, uTime) * ${strength.toFixed(3)};
  vGust = length(wv);
  mvPosition.xz += wv * hh * bladeH * 0.55;
  mvPosition.y -= dot(wv, wv) * hh * bladeH * 0.14;
  mvPosition = modelViewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;`)
      .replace('#include <worldpos_vertex>', `
  vec4 worldPosition = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  worldPosition = instanceMatrix * worldPosition;
  #endif
  worldPosition = modelMatrix * worldPosition;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGust;')
      // keep the up-facing normals on both sides of the blade, so back faces are not dark
      .replace('#include <normal_fragment_begin>', `
  vec3 normal = normalize( vNormal );
  vec3 nonPerturbedNormal = normal;`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= 1.0 + vGust * 0.10;');
  };
  return m;
}
{
  const blade = bladeGeometry();
  let total = 0;
  counts.grassPerRing = [];
  for (let ring = 0; ring < 4; ring++) {
    const R = STYLE.ring[ring];
    const list = tiles.filter((t) => t.ring === ring && !t.bay);
    const perTile = Math.round(R.perTile * DENSITY);
    const cap = perTile * list.length;
    const mesh = new THREE.InstancedMesh(blade, grassMaterial(STYLE.windStrength * (ring === 2 ? 0.45 : 1)), cap);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    const palette = R.blades.map(hex);
    const C = new THREE.Color();
    let k = 0;
    seed = 1000 + ring;
    for (const t of list) {
      const [cx, cz] = tileCenter(t.c, t.r);
      const top = RING_TOP[ring];
      for (let b = 0; b < perTile; b++) {
        const x = cx + (rand() - 0.5) * (T - GAP - 0.12);
        const z = cz + (rand() - 0.5) * (T - GAP - 0.12);
        const L = tileLocal(x, z);
        const edgeF = Math.min(1, Math.max(0, (t.center ? Math.min(Math.abs(x), Math.abs(z)) < 99 && Math.max(Math.abs(x), Math.abs(z)) > CENTER_HALF - 0.12 ? 0 : 1 : 1)) * Math.min(1, L.edge / 0.32 + 0.15));
        if (t.center) {
          // grass only around the flagstones, plus a little in the cracks
          const rad = Math.hypot(x, z) / (2 * CENTER_HALF);
          const edgeR = 0.43 + (fbm((x / (2 * CENTER_HALF) + 0.5) * 9, (z / (2 * CENTER_HALF) + 0.5) * 9, 3) - 0.5) * 0.08;
          if (rad < edgeR - 0.01 && rand() > 0.012) continue;
          if (Math.hypot(x - 2.45 * Math.sign(x), z - 2.45 * Math.sign(z)) < 0.28) continue;
          const edge = Math.min(CENTER_HALF - Math.abs(x), CENTER_HALF - Math.abs(z));
          if (edge < 0.08) continue;
        }
        if (rand() > Math.min(1, (t.center ? 1 : L.edge / 0.22))) continue; // thin at the piece lip
        const clump = fbm(x * 0.8 + ring * 13, z * 0.8, 3);
        const patch = fbm(x * 0.35 - 20, z * 0.35 + ring * 7, 3);
        let h = R.h[0] + (R.h[1] - R.h[0]) * Math.min(1, clump * 1.25) * (0.7 + rand() * 0.5);
        h *= (t.center ? 1 : Math.min(1, 0.35 + L.edge / 0.35)) * edgeF + (1 - edgeF) * 0.3;
        if (fbm(x * 0.9 + 31, z * 0.9 - 5, 3) > 0.7 && !t.center) h *= 0.45; // worn patches
        const w = ring === 2 ? 0.012 + rand() * 0.008 : 0.022 + rand() * 0.014;
        place(mesh, k, x, top, z, rand() * Math.PI * 2, w, (rand() - 0.5) * 0.35, (rand() - 0.5) * 0.35, h);
        C.copy(palette[Math.floor(rand() * palette.length)]);
        C.lerp(palette[palette.length - 1], Math.max(0, patch - 0.55) * 1.6);
        C.multiplyScalar(0.85 + rand() * 0.25);
        mesh.setColorAt(k, C);
        k++;
      }
    }
    mesh.count = k;
    counts.grassPerRing.push(k);
    total += k;
    finish(mesh, { cast: false });
  }
  counts.grassBlades = total;
  counts.grassTriangles = total * 7;
}

// ---------------------------------------------------------------------------------------------
// Ground details: rocks, flowers, bushes, ferns, mushrooms (one instanced draw each)
// ---------------------------------------------------------------------------------------------
function rockGeometry() {
  const g = new THREE.DodecahedronGeometry(1, 1);
  const p = g.attributes.position;
  for (let k = 0; k < p.count; k++) {
    const j = 0.75 + vnoise(p.getX(k) * 2.3 + 5, p.getY(k) * 2.3 + p.getZ(k) * 1.7) * 0.5;
    p.setXYZ(k, p.getX(k) * j, Math.max(-0.2, p.getY(k)) * j * 0.65, p.getZ(k) * j);
  }
  g.computeVertexNormals();
  return g;
}
{
  const spots = { rocks: [], flowers: [], bushes: [], ferns: [], mush: [] };
  seed = 31337;
  for (const t of tiles) {
    if (t.bay || t.center) continue;
    const [cx, cz] = tileCenter(t.c, t.r);
    const top = RING_TOP[t.ring];
    const rp = () => [cx + (rand() - 0.5) * (T - 0.7), cz + (rand() - 0.5) * (T - 0.7)];
    const nRocks = [1, 1, 3][t.ring] + Math.floor(rand() * 2);
    for (let i = 0; i < nRocks; i++) { const [x, z] = rp(); spots.rocks.push([x, top, z, rr(0.07, t.ring === 2 ? 0.2 : 0.14), t.ring]); }
    const nFl = [70, 45, 40][t.ring];
    const flCols = [['#d8cf9e', '#c9b45d', '#e2ddc9'], ['#ddd9c6', '#b7a8c6'], ['#a796b8', '#8f86a8', '#cfc7b0']][t.ring];
    for (let i = 0; i < nFl; i++) {
      let [x, z] = rp();
      if (fbm(x * 0.7 + 3, z * 0.7, 3) < 0.48) continue; // flowers grow in drifts, not evenly
      const R = STYLE.ring[t.ring];
      spots.flowers.push([x, top + R.h[0] + rand() * (R.h[1] - R.h[0]) * 0.7, z, flCols[Math.floor(rand() * flCols.length)]]);
    }
    if (t.ring === 1) for (let i = 0; i < 1 + Math.floor(rand() * 2); i++) { const [x, z] = rp(); spots.bushes.push([x, top, z, rr(0.22, 0.36)]); }
    if (t.ring === 2) {
      for (let i = 0; i < 4 + Math.floor(rand() * 4); i++) { const [x, z] = rp(); spots.ferns.push([x, top, z, rr(0.7, 1.15)]); }
      for (let i = 0; i < 3; i++) {
        const [x, z] = rp();
        for (let j = 0; j < 3 + Math.floor(rand() * 4); j++) spots.mush.push([x + rr(-0.12, 0.12), top, z + rr(-0.12, 0.12), rr(0.7, 1.3)]);
      }
    }
  }
  // a few stones around the center piece too
  for (let i = 0; i < 6; i++) { const a = rand() * Math.PI * 2, r = rr(3.0, 3.6); spots.rocks.push([Math.cos(a) * r, RING_TOP[3], Math.sin(a) * r, rr(0.08, 0.16), 3]); }

  const rockCols = [hex('#5e5b52'), hex('#57574d'), hex('#4f5546'), hex('#55594a')];
  const rocks = new THREE.InstancedMesh(rockGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true }), spots.rocks.length);
  spots.rocks.forEach(([x, y, z, s, ring], i) => {
    place(rocks, i, x, y - s * 0.12, z, rand() * 6.28, s);
    rocks.setColorAt(i, rockCols[ring].clone().multiplyScalar(0.85 + rand() * 0.3));
  });
  finish(rocks);

  const flowerGeo = new THREE.IcosahedronGeometry(0.022, 0);
  flowerGeo.scale(1, 0.55, 1);
  const flowers = new THREE.InstancedMesh(flowerGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), spots.flowers.length);
  spots.flowers.forEach(([x, y, z, c], i) => { place(flowers, i, x, y, z, rand() * 6, 0.8 + rand() * 0.6); flowers.setColorAt(i, hex(c)); });
  finish(flowers, { cast: false });

  // bushes: three lumpy blobs merged
  const bushGeo = merged([0, 1, 2, 3].map((i) => {
    const g = new THREE.IcosahedronGeometry(i === 0 ? 0.62 : 0.45, 1);
    const a = i * 2.1;
    return paint(g.translate(i ? Math.cos(a) * 0.45 : 0, i ? 0.32 : 0.5, i ? Math.sin(a) * 0.45 : 0), i === 0 ? '#3c5a2a' : '#34502a');
  }));
  const bushes = new THREE.InstancedMesh(bushGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }), spots.bushes.length);
  spots.bushes.forEach(([x, y, z, s], i) => { place(bushes, i, x, y, z, rand() * 6, s, 0, 0, s * 0.85); bushes.setColorAt(i, hex('#ffffff').multiplyScalar(0.8 + rand() * 0.35)); });
  finish(bushes);

  // ferns: a fan of drooping fronds
  const fronds = [];
  for (let i = 0; i < 7; i++) {
    const g = new THREE.PlaneGeometry(0.05, 0.26, 1, 3);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const t = (p.getY(k) + 0.13) / 0.26;
      p.setX(k, p.getX(k) * (1 - t * 0.7) * (0.6 + Math.sin(t * Math.PI) * 0.8));
      p.setZ(k, -t * t * 0.08);
    }
    g.translate(0, 0.13, 0);
    g.rotateX(-0.95);
    g.rotateY((i / 7) * Math.PI * 2);
    paint(g, i % 2 ? '#47643a' : '#3e5934');
    fronds.push(g);
  }
  const ferns = new THREE.InstancedMesh(merged(fronds), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), spots.ferns.length);
  spots.ferns.forEach(([x, y, z, s], i) => { place(ferns, i, x, y, z, rand() * 6, s); ferns.setColorAt(i, hex('#ffffff').multiplyScalar(0.85 + rand() * 0.3)); });
  finish(ferns);

  const mushGeo = merged([
    paint(new THREE.CylinderGeometry(0.008, 0.011, 0.045, 5).translate(0, 0.0225, 0), '#cfc4a8'),
    paint(new THREE.SphereGeometry(0.026, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.7, 1).translate(0, 0.043, 0), '#ffffff'),
  ]);
  const mush = new THREE.InstancedMesh(mushGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), spots.mush.length);
  const capCols = ['#8a5a3c', '#a2794e', '#7a4a36', '#b9a98a'];
  spots.mush.forEach(([x, y, z, s], i) => { place(mush, i, x, y, z, rand() * 6, s, rr(-0.15, 0.15), rr(-0.15, 0.15)); mush.setColorAt(i, hex(capCols[Math.floor(rand() * capCols.length)])); });
  finish(mush, { cast: false });
  counts.details = Object.fromEntries(Object.entries(spots).map(([k, v]) => [k, v.length]));
}

// ---------------------------------------------------------------------------------------------
// Corner upgrade bays: fletcher's workshops on plank decks
// ---------------------------------------------------------------------------------------------
{
  const bays = tiles.filter((t) => t.bay);
  const deckY = 0.02;
  const P = (T - GAP - 0.3);
  // planks
  const plankN = 11;
  const plankGeo = new RoundedBoxGeometry(P / plankN - 0.025, 0.07, P, 1, 0.012);
  const planks = new THREE.InstancedMesh(plankGeo, new THREE.MeshStandardMaterial({ roughness: 0.85 }), bays.length * plankN);
  // props, each one instanced draw
  const hutGeo = merged([
    paint(new THREE.BoxGeometry(1.25, 0.8, 1.0).translate(0, 0.4, 0), '#8a7b62'),
    paint(new THREE.BoxGeometry(1.31, 0.08, 1.06).translate(0, 0.04, 0), '#4a3a2a'),
    paint(new THREE.BoxGeometry(0.07, 0.8, 0.07).translate(0.62, 0.4, 0.5), '#4a3524'),
    paint(new THREE.BoxGeometry(0.07, 0.8, 0.07).translate(-0.62, 0.4, 0.5), '#4a3524'),
    paint(new THREE.BoxGeometry(0.07, 0.8, 0.07).translate(0.62, 0.4, -0.5), '#4a3524'),
    paint(new THREE.BoxGeometry(0.07, 0.8, 0.07).translate(-0.62, 0.4, -0.5), '#4a3524'),
    paint(new THREE.BoxGeometry(1.3, 0.06, 0.06).translate(0, 0.78, 0.51), '#4a3524'),
    paint(new THREE.BoxGeometry(0.3, 0.5, 0.04).translate(0.2, 0.25, 0.51), '#3a2a1d'), // door
    paint(new THREE.BoxGeometry(0.22, 0.18, 0.03).translate(-0.33, 0.5, 0.51), '#24231f'), // window
    paint(new THREE.CylinderGeometry(0.01, 0.82, 0.55, 4, 1).rotateY(Math.PI / 4).scale(1.1, 1, 0.9).translate(0, 1.07, 0), '#4b4a47'), // roof
    paint(new THREE.BoxGeometry(0.16, 0.42, 0.16).translate(0.36, 1.2, -0.22), '#5a5650'), // chimney
  ]);
  const hut = new THREE.InstancedMesh(hutGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }), bays.length);
  const barrelGeo = merged([
    paint(new THREE.CylinderGeometry(0.12, 0.12, 0.3, 10, 1).translate(0, 0.15, 0), '#6b4c30'),
    paint(new THREE.CylinderGeometry(0.135, 0.135, 0.03, 10).translate(0, 0.07, 0), '#3b3a36'),
    paint(new THREE.CylinderGeometry(0.135, 0.135, 0.03, 10).translate(0, 0.23, 0), '#3b3a36'),
  ]);
  const barrels = new THREE.InstancedMesh(barrelGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), bays.length * 3);
  // practice target on a stand: straw boss with painted rings
  const targetTex = canvasTex(256, (ctx, s) => {
    ctx.fillStyle = '#b8a473'; ctx.fillRect(0, 0, s, s);
    const rings = ['#d9cfb0', '#7d3a30', '#d9cfb0', '#3e5a7a', '#c7a650'];
    rings.forEach((c, i) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.48 * (1 - i / rings.length), 0, Math.PI * 2); ctx.fill(); });
  });
  const targetFace = new THREE.CylinderGeometry(0.3, 0.3, 0.12, 20).rotateX(Math.PI / 2);
  // map the cap UVs only (cylinder caps use a radial UV), good enough for a disc face
  const target = new THREE.InstancedMesh(targetFace, [new THREE.MeshStandardMaterial({ color: '#a8935f', roughness: 1 }), new THREE.MeshStandardMaterial({ map: targetTex, roughness: 1 }), new THREE.MeshStandardMaterial({ map: targetTex, roughness: 1 })], bays.length);
  const standGeo = merged([
    paint(new THREE.BoxGeometry(0.05, 0.75, 0.05).rotateX(0.2).translate(-0.22, 0.36, 0.03), '#4a3524'),
    paint(new THREE.BoxGeometry(0.05, 0.75, 0.05).rotateX(0.2).translate(0.22, 0.36, 0.03), '#4a3524'),
    paint(new THREE.BoxGeometry(0.05, 0.7, 0.05).rotateX(-0.45).translate(0, 0.33, -0.18), '#4a3524'),
  ]);
  const stands = new THREE.InstancedMesh(standGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), bays.length);
  const benchGeo = merged([
    paint(new THREE.BoxGeometry(0.75, 0.05, 0.3).translate(0, 0.3, 0), '#6e5236'),
    paint(new THREE.BoxGeometry(0.05, 0.3, 0.05).translate(0.32, 0.15, 0.1), '#4a3524'),
    paint(new THREE.BoxGeometry(0.05, 0.3, 0.05).translate(-0.32, 0.15, 0.1), '#4a3524'),
    paint(new THREE.BoxGeometry(0.05, 0.3, 0.05).translate(0.32, 0.15, -0.1), '#4a3524'),
    paint(new THREE.BoxGeometry(0.05, 0.3, 0.05).translate(-0.32, 0.15, -0.1), '#4a3524'),
    paint(new THREE.BoxGeometry(0.5, 0.012, 0.012).translate(0, 0.335, 0.05), '#cfc4a8'), // arrow shafts
    paint(new THREE.BoxGeometry(0.5, 0.012, 0.012).translate(0.02, 0.335, -0.02), '#cfc4a8'),
    paint(new THREE.BoxGeometry(0.06, 0.03, 0.03).translate(0.24, 0.338, 0.05), '#ece4d0'), // fletching
  ]);
  const benches = new THREE.InstancedMesh(benchGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), bays.length);
  const hayGeo = new RoundedBoxGeometry(0.45, 0.24, 0.28, 2, 0.05);
  const hay = new THREE.InstancedMesh(hayGeo, new THREE.MeshStandardMaterial({ color: '#a38f58', roughness: 1 }), bays.length * 2);
  const postGeo = new THREE.CylinderGeometry(0.035, 0.04, 0.42, 6).translate(0, 0.21, 0);
  const postsPer = 14;
  const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ color: '#4d3a28', roughness: 0.9, flatShading: true }), bays.length * postsPer);
  const railGeo = new THREE.BoxGeometry(1, 0.035, 0.03);
  const rails = new THREE.InstancedMesh(railGeo, new THREE.MeshStandardMaterial({ color: '#5a4430', roughness: 0.9 }), bays.length * 4);
  // owner banner: the only team color in the bay
  const poleGeo = new THREE.CylinderGeometry(0.025, 0.03, 1.5, 6).translate(0, 0.75, 0);
  const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: '#3f3022', roughness: 0.8 }), bays.length);
  const bannerGeo = new THREE.PlaneGeometry(0.34, 0.55, 1, 4);
  {
    const p = bannerGeo.attributes.position;
    for (let k = 0; k < p.count; k++) { const y = p.getY(k); p.setZ(k, Math.sin(y * 6) * 0.025); if (y < -0.2) p.setX(k, p.getX(k) * (1 - (-0.2 - y) * 0.8)); }
    bannerGeo.computeVertexNormals();
    bannerGeo.translate(0.19, 1.15, 0);
  }
  const banners = new THREE.InstancedMesh(bannerGeo, new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }), bays.length);

  let pk = 0;
  bays.forEach((t, b) => {
    const [cx, cz] = tileCenter(t.c, t.r);
    // inward direction: toward the board center
    const ix = -Math.sign(cx), iz = -Math.sign(cz);
    const yaw = Math.atan2(ix, iz); // hut door faces the board
    for (let i = 0; i < plankN; i++) {
      const off = (i - (plankN - 1) / 2) * (P / plankN);
      place(planks, pk, cx + off, deckY + 0.035, cz, 0, 1, 0, 0);
      planks.setColorAt(pk, mixHex('#5f5040', '#4b3f33', rand()).multiplyScalar(0.9 + rand() * 0.2));
      pk++;
    }
    // outer corner = -inward
    const ox = cx - ix * 0.85, oz = cz - iz * 0.85;
    place(hut, b, ox, deckY + 0.07, oz, yaw);
    place(benches, b, cx + ix * 0.2 - iz * 0.9 * (ix * iz), deckY + 0.07, cz + iz * 0.55, yaw + Math.PI / 2);
    place(barrels, b * 3, ox + ix * 0.95, deckY + 0.07, oz - iz * 0.2, 0);
    place(barrels, b * 3 + 1, ox + ix * 1.1, deckY + 0.07, oz + iz * 0.12, 1);
    place(barrels, b * 3 + 2, ox + ix * 0.85, deckY + 0.07, oz + iz * 0.1, 2, 0.9, 1.57, 0, 0.9);
    place(stands, b, cx + ix * 1.05, deckY + 0.07, cz + iz * 0.95, yaw + Math.PI);
    place(target, b, cx + ix * 1.05, deckY + 0.07 + 0.56, cz + iz * 0.95, yaw + Math.PI, 1, -0.2);
    place(hay, b * 2, cx - ix * 0.15, deckY + 0.19, cz + iz * 1.2, yaw + 0.3);
    place(hay, b * 2 + 1, cx - ix * 0.1, deckY + 0.43, cz + iz * 1.15, yaw - 0.2);
    // fence along the two inner edges, with a gap as a gate
    const e = P / 2 - 0.05;
    let q = 0;
    for (let i = 0; i < postsPer / 2; i++) {
      const s = -e + (i / (postsPer / 2 - 1)) * 2 * e;
      if (i === 3) continue;
      place(posts, b * postsPer + q++, cx + ix * e, deckY + 0.07, cz + s, rand());
      place(posts, b * postsPer + q++, cx + s, deckY + 0.07, cz + iz * e, rand());
    }
    while (q < postsPer) place(posts, b * postsPer + q++, 0, -50, 0); // unused slots hidden under the table
    // two rails per fenced edge
    M4.compose(V3.set(cx + ix * e, deckY + 0.37, cz), Qt.setFromEuler(E.set(0, Math.PI / 2, 0)), S3.set(e * 2 - 0.1, 1, 1));
    rails.setMatrixAt(b * 4, M4);
    M4.compose(V3.set(cx + ix * e, deckY + 0.22, cz), Qt, S3.set(e * 2 - 0.1, 1, 1));
    rails.setMatrixAt(b * 4 + 1, M4);
    M4.compose(V3.set(cx, deckY + 0.37, cz + iz * e), Qt.identity(), S3.set(e * 2 - 0.1, 1, 1));
    rails.setMatrixAt(b * 4 + 2, M4);
    M4.compose(V3.set(cx, deckY + 0.22, cz + iz * e), Qt, S3.set(e * 2 - 0.1, 1, 1));
    rails.setMatrixAt(b * 4 + 3, M4);
    place(poles, b, cx - ix * 1.55, deckY + 0.07, cz + iz * 1.0, 0);
    place(banners, b, cx - ix * 1.55, deckY + 0.07, cz + iz * 1.0, yaw + Math.PI / 2);
    banners.setColorAt(b, hex(STYLE.teams[b]).multiplyScalar(0.9));
  });
  [planks, hut, barrels, target, stands, benches, hay, posts, rails, poles, banners].forEach((m) => finish(m));
  // stone curb around each bay deck so it reads as a different kind of piece
  const curbGeo = new RoundedBoxGeometry(T - GAP - 0.04, 0.12, 0.16, 1, 0.03);
  const curb = new THREE.InstancedMesh(curbGeo, new THREE.MeshStandardMaterial({ color: '#5b5850', roughness: 0.95 }), bays.length * 4);
  bays.forEach((t, b) => {
    const [cx, cz] = tileCenter(t.c, t.r);
    const o = (T - GAP) / 2 - 0.1;
    place(curb, b * 4, cx, deckY + 0.06, cz + o);
    place(curb, b * 4 + 1, cx, deckY + 0.06, cz - o);
    place(curb, b * 4 + 2, cx + o, deckY + 0.06, cz, Math.PI / 2);
    place(curb, b * 4 + 3, cx - o, deckY + 0.06, cz, Math.PI / 2);
  });
  finish(curb);
}

// ---------------------------------------------------------------------------------------------
// Archers for scale: one cluster per ring, each ring with its own bow
// ---------------------------------------------------------------------------------------------
const ARCHERS = [];
{
  // marching from the outer ring toward the center along one column
  const groups = [
    { ring: 0, tile: [2, 7], team: 0, bow: 'short' },
    { ring: 1, tile: [2, 6], team: 0, bow: 'long' },
    { ring: 2, tile: [2, 5], team: 0, bow: 'cross' },
    { ring: 3, at: [-1.6, 1.9], team: 1, bow: 'magic' },
  ];
  const formation = [[0, 0], [-0.32, 0.28], [0.32, 0.28], [-0.16, 0.6], [0.2, 0.62]];
  seed = 555;
  for (const g of groups) {
    const [gx, gz] = g.at || tileCenter(...g.tile);
    for (const [fx, fz] of formation) {
      const x = gx + fx + rr(-0.05, 0.05), z = gz + fz + rr(-0.05, 0.05);
      const tx = g.ring === 3 ? -6 : 0, tz = g.ring === 3 ? 8 : 0; // face the center (defenders face outward)
      const yaw = Math.atan2(tx - x, tz - z);
      ARCHERS.push({ x, y: topAt(x, z), z, yaw, team: g.team, bow: g.bow });
    }
  }
  const S = 1.0;
  const cloakGeo = merged([
    new THREE.CylinderGeometry(0.06, 0.1, 0.24, 8).translate(0, 0.2, 0),
    new THREE.ConeGeometry(0.068, 0.1, 8).translate(0, 0.415, -0.008),
    new THREE.SphereGeometry(0.068, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.31, 0),
  ]);
  const bodyGeo = merged([
    paint(new THREE.BoxGeometry(0.04, 0.12, 0.05).translate(0.032, 0.06, 0), '#2e2720'),
    paint(new THREE.BoxGeometry(0.04, 0.12, 0.05).translate(-0.032, 0.06, 0), '#2e2720'),
    paint(new THREE.SphereGeometry(0.04, 8, 6).translate(0, 0.37, 0.012), '#c9a383'),
    paint(new THREE.BoxGeometry(0.13, 0.035, 0.11).translate(0, 0.18, 0), '#3d2f22'), // belt
    paint(new THREE.CylinderGeometry(0.02, 0.018, 0.15, 6).rotateX(0.3).rotateZ(0.35).translate(-0.04, 0.3, -0.075), '#5a3e27'), // quiver
    paint(new THREE.ConeGeometry(0.012, 0.03, 4).translate(-0.065, 0.39, -0.1), '#ddd5c2'),
    paint(new THREE.BoxGeometry(0.03, 0.03, 0.12).translate(0.06, 0.27, 0.06), '#4a3a2c'), // bow arm
  ]);
  const cloaks = new THREE.InstancedMesh(cloakGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), ARCHERS.length);
  const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), ARCHERS.length);
  ARCHERS.forEach((a, i) => {
    place(cloaks, i, a.x, a.y, a.z, a.yaw, S);
    place(bodies, i, a.x, a.y, a.z, a.yaw, S);
    cloaks.setColorAt(i, hex(STYLE.teams[a.team]));
  });
  finish(cloaks); finish(bodies);

  // Bow builders. Each bow is centered on the hand at local (0.075, 0.27, 0.12), drawn in the y-z plane.
  function arc(radius, span, tube, color) {
    const g = new THREE.TorusGeometry(radius, tube, 4, 20, span);
    g.rotateZ(-span / 2); // symmetric around +x
    g.translate(-radius, 0, 0); // arc apex at the origin
    g.rotateY(-Math.PI / 2); // apex now points to +z (away from the archer)
    return paint(g, color);
  }
  function stringFor(radius, span) {
    const h = 2 * radius * Math.sin(span / 2);
    const back = radius * (1 - Math.cos(span / 2));
    return paint(new THREE.CylinderGeometry(0.0025, 0.0025, h, 3).translate(0, 0, -back), '#d8d0bc');
  }
  const hand = (g) => g.translate(0.075, 0.27, 0.13);
  const bowDefs = {
    short: merged([arc(0.12, 1.7, 0.009, '#6b4a2a'), stringFor(0.12, 1.7)]),
    long: merged([arc(0.34, 1.15, 0.009, '#7d5a36'), stringFor(0.34, 1.15),
      paint(new THREE.CylinderGeometry(0.013, 0.013, 0.05, 6), '#3d2f22')]),
    cross: merged([
      paint(new THREE.BoxGeometry(0.026, 0.03, 0.2).translate(0, 0, -0.02), '#4a3524'),
      (() => { const g = arc(0.1, 1.9, 0.01, '#5b5a55'); g.rotateZ(Math.PI / 2); return g.translate(0, 0, 0.06); })(),
      (() => { const r = 0.1, s = 1.9, h = 2 * r * Math.sin(s / 2); return paint(new THREE.CylinderGeometry(0.0025, 0.0025, h, 3).rotateZ(Math.PI / 2).translate(0, 0, 0.06 - r * (1 - Math.cos(s / 2))), '#d8d0bc'); })(),
    ]),
    magic: merged([arc(0.17, 2.1, 0.01, '#c4bca6'), stringFor(0.17, 2.1),
      paint(new THREE.SphereGeometry(0.016, 6, 4).translate(0, 0.16, -0.06), '#c4bca6'),
      paint(new THREE.SphereGeometry(0.016, 6, 4).translate(0, -0.16, -0.06), '#c4bca6')]),
  };
  for (const [k, geo] of Object.entries(bowDefs)) {
    hand(geo);
    const list = ARCHERS.filter((a) => a.bow === k);
    const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: k === 'cross' ? 0.2 : 0 }), list.length);
    list.forEach((a, i) => {
      // crossbows are held level at the chest, the rest upright
      place(m, i, a.x, a.y + (k === 'cross' ? -0.03 : 0), a.z, a.yaw, S);
    });
    finish(m);
  }
  // the magic bow's floating gem, the only emissive bit on a unit
  const mag = ARCHERS.filter((a) => a.bow === 'magic');
  const gem = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.022, 0).scale(1, 1.6, 1).translate(0.075, 0.27, 0.15), new THREE.MeshStandardMaterial({ color: '#b6e2d8', emissive: STYLE.rune, emissiveIntensity: 0.9, flatShading: true }), mag.length);
  mag.forEach((a, i) => place(gem, i, a.x, a.y, a.z, a.yaw, S));
  finish(gem, { receive: false });
  counts.archers = ARCHERS.length;
}

// ---------------------------------------------------------------------------------------------
// Shots
// ---------------------------------------------------------------------------------------------
const SHOTS = {
  overview: { name: 'Full board overview', note: '8x8 tiles, four rings, corner workshop bays', pos: [0, 44, 31], look: [0, 0, 1.2], fov: 35, t: 2.0 },
  layers: { name: 'Where two layers meet', note: 'Deep grass (longbows) into moss glade (crossbows)', pos: [-2.2, 2.4, 11.6], look: [-6.4, 0.05, 7.6], fov: 38, t: 5.5 },
  center: { name: 'Center tile', note: 'Ancient stones: the 2x2 center piece', pos: [4.6, 6.2, 8.6], look: [0, 0.2, 0], fov: 38, t: 3.1 },
  bay: { name: 'Corner bay', note: "Fletcher's workshop on a plank deck", pos: [-8.2, 4.6, 19.4], look: [-13.6, 0.2, 13.6], fov: 38, t: 1.4 },
  beauty: { name: 'Low-angle beauty shot', note: 'Through the meadow toward the stones', pos: [3.4, 0.95, 13.9], look: [0.4, 0.2, 1.0], fov: 40, t: 7.2 },
  video: { name: 'Slow pan with wind', note: '10 seconds', pos: [0, 20, 26], look: [0, 0, 0], fov: 36, t: 0 },
};
const shot = SHOTS[SHOT] || SHOTS.overview;
document.getElementById('shotName').textContent = shot.name;
document.getElementById('shotNote').textContent = shot.note;
if (Q.has('nolabel')) document.body.classList.add('nolabel');

function setCam(pos, look, fov) {
  camera.position.set(...pos);
  camera.fov = fov;
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
  camera.lookAt(...look);
}
setCam(shot.pos, shot.look, shot.fov);
if (SHOT === 'overview') scene.fog.near = 60;
if (SHOT === 'beauty') { scene.fog.near = 16; scene.fog.far = 70; }

function render() {
  renderer.info.reset();
  renderer.render(scene, camera);
}
function videoCam(i, n) {
  // 10 s: a slow quarter orbit that drifts down and in, ending low over the second ring
  const t = i / (n - 1);
  const e = t * t * (3 - 2 * t);
  const a = -0.55 + e * 1.05;
  const r = 27 - e * 9;
  const y = 19 - e * 10;
  setCam([Math.sin(a) * r, y, Math.cos(a) * r], [Math.sin(a) * 2.5, 0, Math.cos(a) * 2.5 * 0.4], 36);
}

uTime.value = shot.t;
if (SHOT === 'video') videoCam(0, 300);
const t0 = performance.now();
render();
const firstMs = performance.now() - t0;
render();
const stats = () => ({
  calls: renderer.info.render.calls,
  triangles: renderer.info.render.triangles,
  geometries: renderer.info.memory.geometries,
  textures: renderer.info.memory.textures,
  sceneObjects: scene.children.length,
  ...counts,
});
window.ZC = {
  ready: true,
  stats: { ...stats(), firstRenderMs: Math.round(firstMs) },
  info: stats,
  videoFrame(i, n) { uTime.value = (i / n) * 10; videoCam(i, n); render(); },
};
console.log('ZC stats', JSON.stringify(window.ZC.stats));

if (LIVE) {
  const clock = new THREE.Clock();
  const loop = () => { uTime.value = clock.getElapsedTime(); render(); requestAnimationFrame(loop); };
  loop();
}
