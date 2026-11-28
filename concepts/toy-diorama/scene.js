// Zone Control concept scene: "bright toy diorama".
// Standalone pitch piece, not game code. Everything is generated in code: no model or texture files.
// URL params: ?shot=overview|battle|nuke|stress|video  &hud=0  &w= &h=
// Exposes window.ZC for the headless capture script (tools/capture.mjs).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || 'battle';
if (params.get('hud') === '0') document.body.classList.add('nohud');

// ---------------------------------------------------------------------------
// Look: every tunable for this concept lives in this block.
// ---------------------------------------------------------------------------
const LOOK = {
  teams: [
    { name: 'You', color: '#2e86ff' },
    { name: 'Tangerine', color: '#ff6a1a' },
    { name: 'Magenta', color: '#e8379a' },
    { name: 'Sunflower', color: '#ffc21a' },
  ],
  // ring tops, outer to center: meadow, sea green, periwinkle, sandstone plaza
  ringTop: ['#8dbb62', '#5fae9b', '#8193c8', '#e2c899'],
  ringHalf: [100, 75, 50, 25], // tile rings on the 8 x 8 grid of 25-unit tiles (D29)
  tierHeight: [0, 0.8, 1.6, 2.4], // terraces: each inner ring is one step up
  curb: '#f6efe2',
  marginGrass: '#5f9650',
  wood: '#a0693f',
  table: '#d9b48a',
  sky: '#efe3cf',
  sun: { color: '#fff0d6', intensity: 3.5 },
  hemi: { sky: '#d3e8ff', ground: '#b4926e', intensity: 0.85 },
  unitScale: 1.15,
  crystal: ['#58c7ff', '#ff4f6d', '#b57bff'],
  danger: '#ff3b3b',
};
const RING_UNIT = [0, 1, 2, 3]; // outer Trooper, second Striker, third Warden, center Marksman
const UNIT_NAMES = ['Trooper', 'Striker', 'Warden', 'Marksman', 'Howitzer'];

// Combat stats from the spec, used only to drive the show sim.
const STATS = [
  { hp: 50, dmg: 6, range: 5, cd: 0.6, speed: 3, r: 0.55, proj: 42, bounty: 2 },
  { hp: 60, dmg: 8, range: 4, cd: 0.75, speed: 5, r: 0.6, proj: 36, bounty: 3 },
  { hp: 125, dmg: 12, range: 6, cd: 1.0, speed: 3, r: 0.8, proj: 30, bounty: 5 },
  { hp: 100, dmg: 25, range: 9, cd: 1.5, speed: 3, r: 0.5, proj: 0, bounty: 7 },
  { hp: 200, dmg: 40, range: 12, cd: 2.6, speed: 2, r: 1.3, proj: 20, bounty: 10, splash: 2.5 },
];
const SHOW_DAMAGE = 0.32; // slows the fight so a 13 s clip has a fight to film
const COUNTER = (a, b) => (a === 3 && b === 2) || (a === 2 && b === 1) || (a === 1 && b === 0) ? 1.5 : 1;

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rand = mulberry32(20261128);
const rr = (a, b) => a + (b - a) * rand();
const V3 = THREE.Vector3;
const col = (h) => new THREE.Color(h);
const cheb = (x, z) => Math.max(Math.abs(x), Math.abs(z));
function ringOf(x, z) {
  const d = cheb(x, z);
  return d < 25 ? 3 : d < 50 ? 2 : d < 75 ? 1 : 0;
}
const groundY = (x, z) => (cheb(x, z) > 100 ? -0.15 : LOOK.tierHeight[ringOf(x, z)]);

function part(g, shade, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  g.clearGroups();
  const m = new THREE.Matrix4().compose(new V3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new V3(...s));
  g.applyMatrix4(m);
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3);
  const rgb = Array.isArray(shade) ? shade : [shade, shade, shade];
  for (let i = 0; i < n; i++) c.set(rgb, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
const merge = (parts) => {
  const g = mergeGeometries(parts, false);
  g.computeVertexNormals();
  return g;
};

// ---------------------------------------------------------------------------
// Renderer, scene, camera
// ---------------------------------------------------------------------------
const W = +(params.get('w') || innerWidth);
const H = +(params.get('h') || innerHeight);
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(+(params.get('dpr') || devicePixelRatio || 1));
renderer.setSize(W, H);
renderer.shadowMap.enabled = true;
renderer.info.autoReset = false;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.getElementById('view').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = col(LOOK.sky);
scene.fog = new THREE.Fog(LOOK.sky, 380, 900);

const camera = new THREE.PerspectiveCamera(28, W / H, 1, 2000);

const hemi = new THREE.HemisphereLight(LOOK.hemi.sky, LOOK.hemi.ground, LOOK.hemi.intensity);
scene.add(hemi);
const sun = new THREE.DirectionalLight(LOOK.sun.color, LOOK.sun.intensity);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
sun.shadow.radius = 3;
scene.add(sun, sun.target);
function setSunArea(cx, cz, extent) {
  sun.target.position.set(cx, 0, cz);
  sun.position.set(cx - 90, 150, cz - 75);
  const c = sun.shadow.camera;
  c.left = -extent; c.right = extent; c.top = extent; c.bottom = -extent;
  c.near = 10; c.far = 420;
  c.updateProjectionMatrix();
}

// ---------------------------------------------------------------------------
// Board: terraced rings on a wooden tray, sitting on a table
// ---------------------------------------------------------------------------
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
}

const BUNKERS = [
  // team, x, z, hp fraction
  [0, -62, 87, 1], [0, -56, 61, 1], [0, -28, 42, 0.9],
  [1, 87, 62, 1], [1, 61, 53, 1], [1, 31, 38, 0.38],
  [2, 62, -87, 1], [2, 57, -60, 1], [2, 35, 12, 0.8], [2, 12, -13, 0.95],
  [3, -87, -62, 1], [3, -59, -57, 0.7],
];

function unitIconPath(type) {
  // top silhouettes, unit-sized box -1..1, forward is up
  switch (type) {
    case 0: return (g) => { g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; g.lineTo(Math.cos(a), Math.sin(a)); } g.closePath(); };
    case 1: return (g) => { g.beginPath(); g.moveTo(0, -1.1); g.lineTo(0.85, 0.85); g.lineTo(0, 0.4); g.lineTo(-0.85, 0.85); g.closePath(); };
    case 2: return (g) => { g.beginPath(); const k = 0.4; g.moveTo(-1 + k, -1); g.lineTo(1 - k, -1); g.lineTo(1, -1 + k); g.lineTo(1, 1 - k); g.lineTo(1 - k, 1); g.lineTo(-1 + k, 1); g.lineTo(-1, 1 - k); g.lineTo(-1, -1 + k); g.closePath(); };
    default: return (g) => { g.beginPath(); g.moveTo(0, -1.2); g.lineTo(0.55, 0); g.lineTo(0, 1.2); g.lineTo(-0.55, 0); g.closePath(); };
  }
}

function tierTexture(i) {
  const half = LOOK.ringHalf[i];
  const size = Math.min(2048, Math.round(half * 2 * 10.24));
  const base = col(LOOK.ringTop[i]);
  const tr = mulberry32(99 + i);
  return canvasTex(size, size, (g, w) => {
    const px = w / (half * 2); // pixels per world unit
    const X = (x) => (x + half) * px;
    g.fillStyle = LOOK.ringTop[i];
    g.fillRect(0, 0, w, w);
    // tiles, 4 units, with a gentle checker
    const tile = 4;
    for (let a = 0; a < (half * 2) / tile; a++) {
      for (let b = 0; b < (half * 2) / tile; b++) {
        const k = ((a + b) % 2 === 0 ? 0.022 : -0.012) + (tr() - 0.5) * 0.02;
        const c = base.clone().offsetHSL(0, 0, k);
        g.fillStyle = '#' + c.getHexString();
        g.fillRect(a * tile * px, b * tile * px, tile * px, tile * px);
      }
    }
    // grout
    g.strokeStyle = 'rgba(40, 50, 40, 0.07)';
    g.lineWidth = Math.max(1, px * 0.12);
    for (let a = 0; a <= (half * 2) / tile; a++) {
      g.beginPath(); g.moveTo(a * tile * px, 0); g.lineTo(a * tile * px, w); g.stroke();
      g.beginPath(); g.moveTo(0, a * tile * px); g.lineTo(w, a * tile * px); g.stroke();
    }
    // speckle: grass flecks outside, stone flecks inside
    for (let n = 0; n < half * half * 0.9; n++) {
      const light = tr() < 0.5;
      g.fillStyle = light ? 'rgba(255,255,240,0.10)' : 'rgba(20,40,20,0.10)';
      g.fillRect(tr() * w, tr() * w, px * 0.35, px * 0.35);
    }
    // watermark: the unit this ring spawns, faint, sparse (teaches ring to unit without text)
    const icon = unitIconPath(RING_UNIT[i]);
    g.fillStyle = 'rgba(255,255,255,0.13)';
    for (let x = -half + 8; x < half; x += 16) {
      for (let z = -half + 8; z < half; z += 16) {
        if (cheb(x, z) < (LOOK.ringHalf[i + 1] || 0) + 3) continue;
        if (cheb(x, z) > half - 3) continue;
        if (i === 0 && Math.abs(x) > 72 && Math.abs(z) > 72) continue;
        g.save(); g.translate(X(x), X(z)); g.scale(px * 1.6, px * 1.6); icon(g); g.fill(); g.restore();
      }
    }
    // territory wash around bunkers
    for (const [t, bx, bz] of BUNKERS) {
      const grd = g.createRadialGradient(X(bx), X(bz), 0, X(bx), X(bz), 22 * px);
      const c = col(LOOK.teams[t].color);
      const rgb = `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`;
      grd.addColorStop(0, `rgba(${rgb},0.2)`);
      grd.addColorStop(0.6, `rgba(${rgb},0.08)`);
      grd.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = grd;
      g.fillRect(X(bx) - 22 * px, X(bz) - 22 * px, 44 * px, 44 * px);
    }
  });
}

function buildBoard() {
  const group = new THREE.Group();
  // table
  const tableTex = canvasTex(1024, 1024, (g, w) => {
    g.fillStyle = LOOK.table; g.fillRect(0, 0, w, w);
    const r = mulberry32(5);
    for (let p = 0; p < 8; p++) {
      g.fillStyle = `rgba(120,70,30,${0.04 + r() * 0.05})`;
      g.fillRect(0, p * 128, w, 128);
      g.fillStyle = 'rgba(90,50,20,0.25)'; g.fillRect(0, p * 128, w, 3);
      for (let k = 0; k < 40; k++) {
        g.strokeStyle = `rgba(110,60,25,${0.05 + r() * 0.08})`; g.lineWidth = 1 + r() * 2;
        const y = p * 128 + r() * 128;
        g.beginPath(); g.moveTo(0, y);
        for (let x = 0; x <= w; x += 64) g.lineTo(x, y + Math.sin(x * 0.01 + k) * 4);
        g.stroke();
      }
    }
  }, 6);
  const table = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), new THREE.MeshStandardMaterial({ map: tableTex, roughness: 0.8 }));
  table.rotation.x = -Math.PI / 2; table.position.y = -6; table.receiveShadow = true;
  group.add(table);

  const woodTex = canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = LOOK.wood; g.fillRect(0, 0, w, h);
    const r = mulberry32(8);
    for (let k = 0; k < 30; k++) { g.strokeStyle = `rgba(70,35,15,${0.08 + r() * 0.1})`; g.beginPath(); const y = r() * h; g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + 4, w * 0.6, y - 4, w, y + 2); g.stroke(); }
  });
  const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.65, flatShading: true });
  const base = new THREE.Mesh(new THREE.BoxGeometry(224, 4.8, 224), new THREE.MeshStandardMaterial({ color: '#7a4c2e', roughness: 0.7 }));
  base.position.y = -3.6; base.castShadow = base.receiveShadow = true; group.add(base);
  for (const [x, z, w, d] of [[0, 110, 224, 4], [0, -110, 224, 4], [110, 0, 4, 216], [-110, 0, 4, 216]]) {
    const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 2.6, d), woodMat);
    rim.position.set(x, -0.1, z); rim.castShadow = rim.receiveShadow = true; group.add(rim);
  }
  // grass margin outside the playfield
  const margin = new THREE.Mesh(new THREE.BoxGeometry(216, 1.2, 216), new THREE.MeshStandardMaterial({ color: LOOK.marginGrass, roughness: 0.9 }));
  margin.position.y = -0.75; margin.receiveShadow = true; group.add(margin);

  // terraces
  for (let i = 0; i < 4; i++) {
    const half = LOOK.ringHalf[i];
    const top = LOOK.tierHeight[i];
    const h = top + 1.2;
    const wall = col(LOOK.ringTop[i]).offsetHSL(0.02, -0.12, -0.16);
    const sideMat = new THREE.MeshStandardMaterial({ color: wall, roughness: 0.85, flatShading: true });
    const topMat = new THREE.MeshStandardMaterial({ map: tierTexture(i), roughness: 0.92 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(half * 2, h, half * 2), [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
    box.position.y = top - h / 2;
    box.receiveShadow = true; box.castShadow = i > 0;
    group.add(box);
    // curb along the step edge
    const curbMat = new THREE.MeshStandardMaterial({ color: LOOK.curb, roughness: 0.6, flatShading: true });
    for (const [x, z, w, d] of [[0, half - 0.3, half * 2, 0.6], [0, -half + 0.3, half * 2, 0.6], [half - 0.3, 0, 0.6, half * 2 - 1.2], [-half + 0.3, 0, 0.6, half * 2 - 1.2]]) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, d), curbMat);
      c.position.set(x, top + 0.11, z); c.receiveShadow = true; c.castShadow = true; group.add(c);
    }
  }

  // trees and rocks on the margin band
  const treeGeo = merge([
    part(new THREE.CylinderGeometry(0.25, 0.35, 1.2, 5), [0.45, 0.3, 0.2], [0, 0.6, 0]),
    part(new THREE.ConeGeometry(1.5, 2.4, 6), 1, [0, 2.0, 0]),
    part(new THREE.ConeGeometry(1.1, 2.0, 6), 1.08, [0, 3.2, 0]),
  ]);
  const trees = new THREE.InstancedMesh(treeGeo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8 }), 260);
  const rockGeo = merge([part(new THREE.DodecahedronGeometry(1, 0), 1)]);
  const rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 }), 120);
  const m = new THREE.Matrix4(); const q = new THREE.Quaternion();
  const tr = mulberry32(42);
  let nt = 0, nr = 0;
  const greens = ['#4f8f45', '#5fa04a', '#3f7d47', '#6aa84f'];
  for (let k = 0; k < 900 && (nt < 260 || nr < 120); k++) {
    const side = Math.floor(tr() * 4); const along = (tr() * 2 - 1) * 104; const out = 101.5 + tr() * 5.5;
    const x = side === 0 ? along : side === 1 ? along : side === 2 ? out : -out;
    const z = side === 0 ? out : side === 1 ? -out : along;
    if (tr() < 0.7 && nt < 260) {
      const s = 0.7 + tr() * 0.6;
      m.compose(new V3(x, -0.15, z), q.setFromEuler(new THREE.Euler(0, tr() * 6, 0)), new V3(s, s * (0.8 + tr() * 0.5), s));
      trees.setMatrixAt(nt, m); trees.setColorAt(nt, col(greens[Math.floor(tr() * 4)])); nt++;
    } else if (nr < 120) {
      const s = 0.4 + tr() * 0.8;
      m.compose(new V3(x, -0.1, z), q.setFromEuler(new THREE.Euler(tr() * 3, tr() * 3, 0)), new V3(s * 1.3, s * 0.8, s));
      rocks.setMatrixAt(nr, m); rocks.setColorAt(nr, col('#b9b2a6').offsetHSL(0, 0, (tr() - 0.5) * 0.1)); nr++;
    }
  }
  trees.count = nt; rocks.count = nr;
  for (const im of [trees, rocks]) { im.castShadow = true; im.receiveShadow = true; group.add(im); }

  // grass tufts on the outer meadow
  const tuftGeo = merge([
    part(new THREE.ConeGeometry(0.1, 0.6, 3), 1, [0, 0.3, 0], [0, 0, 0.3]),
    part(new THREE.ConeGeometry(0.1, 0.5, 3), 0.9, [0.15, 0.25, 0.05], [0, 0, -0.4]),
    part(new THREE.ConeGeometry(0.1, 0.45, 3), 1.1, [-0.1, 0.22, -0.1], [0.3, 0, 0]),
  ]);
  const tufts = new THREE.InstancedMesh(tuftGeo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 }), 1400);
  let nf = 0;
  for (let k = 0; k < 6000 && nf < 1400; k++) {
    const x = (tr() * 2 - 1) * 99, z = (tr() * 2 - 1) * 99;
    if (cheb(x, z) < 76.5 || (Math.abs(x) > 74 && Math.abs(z) > 74)) continue;
    if (BUNKERS.some(([, bx, bz]) => Math.hypot(bx - x, bz - z) < 5)) continue;
    const s = 0.8 + tr() * 0.8;
    m.compose(new V3(x, 0, z), q.setFromEuler(new THREE.Euler(0, tr() * 6, 0)), new V3(s, s, s));
    tufts.setMatrixAt(nf, m); tufts.setColorAt(nf, col('#6f9f4c').offsetHSL(0, 0, (tr() - 0.5) * 0.12)); nf++;
  }
  tufts.count = nf; tufts.receiveShadow = true;
  group.add(tufts);
  return group;
}
scene.add(buildBoard());

// corner upgrade bays (D29): each corner tile is cut out of the playfield and belongs to one player
const BAYS = [[0, -1, 1], [1, 1, 1], [2, 1, -1], [3, -1, -1]]; // team, sign x, sign z
function buildBays() {
  const g = new THREE.Group();
  const deckTex = canvasTex(512, 512, (c, w) => {
    c.fillStyle = '#c99a68'; c.fillRect(0, 0, w, w);
    const r = mulberry32(77);
    for (let k = 0; k < 10; k++) {
      c.fillStyle = `rgba(110,60,25,${0.05 + r() * 0.1})`; c.fillRect(0, k * 51.2, w, 51.2);
      c.fillStyle = 'rgba(80,40,15,0.35)'; c.fillRect(0, k * 51.2, w, 3);
      c.fillRect(r() * w, k * 51.2, 3, 51.2);
    }
  });
  const deck = new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.7 });
  const post = new THREE.MeshStandardMaterial({ color: '#f6efe2', flatShading: true });
  for (const [team, sx, sz] of BAYS) {
    const cx = sx * 87.5, cz = sz * 87.5;
    const tc = col(LOOK.teams[team].color);
    const d = new THREE.Mesh(new THREE.BoxGeometry(25, 0.5, 25), deck);
    d.position.set(cx, 0.1, cz); d.receiveShadow = true; d.castShadow = true; g.add(d);
    // low fence on the two sides that face the playfield
    for (const [fx, fz, w, dd] of [[cx - sx * 12.2, cz, 0.4, 25], [cx, cz - sz * 12.2, 25, 0.4]]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(w, 0.7, dd), post);
      f.position.set(fx, 0.7, fz); f.castShadow = true; g.add(f);
    }
    // workshop: a team roofed hut, an anvil, crates
    const hut = new THREE.Mesh(new THREE.BoxGeometry(7, 3, 6), new THREE.MeshStandardMaterial({ color: '#f1e6d2', flatShading: true }));
    hut.position.set(cx + sx * 4, 1.85, cz + sz * 4); g.add(hut);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 5.4, 2.6, 4), new THREE.MeshPhysicalMaterial({ color: tc, flatShading: true, clearcoat: 0.5 }));
    roof.position.set(cx + sx * 4, 4.6, cz + sz * 4); roof.rotation.y = Math.PI / 4; roof.scale.set(1.0, 1, 0.85); g.add(roof);
    const anvil = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.2, 1.2), new THREE.MeshStandardMaterial({ color: '#4a5266', flatShading: true }));
    anvil.position.set(cx - sx * 3, 0.95, cz - sz * 2); g.add(anvil);
    const crateMat = new THREE.MeshPhysicalMaterial({ color: tc.clone().lerp(col('#ffffff'), 0.25), flatShading: true, clearcoat: 0.4 });
    for (const [ox, oz, oy] of [[-6, 4, 0.95], [-4.6, 5.6, 0.95], [-5.3, 4.8, 2.25]]) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.3, 1.4), crateMat);
      c.position.set(cx + sx * ox, oy, cz + sz * oz); c.rotation.y = ox; g.add(c);
    }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 6, 6), post);
    pole.position.set(cx - sx * 6, 3.3, cz - sz * 6); g.add(pole);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.5, 0.08), new THREE.MeshPhysicalMaterial({ color: tc, flatShading: true, clearcoat: 0.4 }));
    flag.position.set(cx - sx * 6 + 1.2, 5.4, cz - sz * 6); g.add(flag);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
scene.add(buildBays());

// ---------------------------------------------------------------------------
// Unit geometry (shapes from docs/visuals/art-direction.md, adapted to a toy look)
// vertex color 1 = team color, lower values = darker team tint (bases, barrels)
// ---------------------------------------------------------------------------
const DARK = 0.16, BARREL = 0.1;
function toyBase(r) { return part(new THREE.CylinderGeometry(r, r * 1.04, 0.12, 14), DARK, [0, 0.06, 0]); }
function extrudeXZ(shapePts, depth, y0, bevel = 0.04) {
  const s = new THREE.Shape(shapePts.map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1 });
  g.rotateX(Math.PI / 2); // shape y -> world z, extrusion goes down
  g.translate(0, y0 + depth, 0);
  return g;
}
const UNIT_GEOS = [
  // Trooper: domed octagonal puck with a rifle stub
  merge([
    toyBase(0.5),
    part(new THREE.CylinderGeometry(0.36, 0.42, 0.42, 8), 1, [0, 0.33, 0], [0, Math.PI / 8, 0]),
    part(new THREE.CylinderGeometry(0.16, 0.36, 0.16, 8), 1, [0, 0.62, 0], [0, Math.PI / 8, 0]),
    part(new THREE.CylinderGeometry(0.15, 0.17, 0.08, 8), 0.82, [0, 0.74, 0]),
    part(new THREE.BoxGeometry(0.1, 0.1, 0.55), BARREL, [0.2, 0.44, 0.4]),
  ]),
  // Striker: low notched arrowhead, nose down
  (() => {
    const body = extrudeXZ([[0, 0.78], [0.56, -0.5], [0, -0.2], [-0.56, -0.5]], 0.26, 0.14);
    body.translate(0, 0, 0);
    const p = body.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y > 0.3) p.setY(i, y + Math.max(0, -p.getZ(i)) * 0.25); }
    return merge([
      toyBase(0.55),
      part(body, 1),
      part(new THREE.BoxGeometry(0.14, 0.14, 0.3), BARREL, [0.24, 0.42, -0.42]),
      part(new THREE.BoxGeometry(0.14, 0.14, 0.3), BARREL, [-0.24, 0.42, -0.42]),
    ]);
  })(),
  // Warden: chunky chamfered block with a shield plate and a dark roof inset
  (() => {
    const k = 0.28, a = 0.68;
    const body = extrudeXZ([[-a + k, -a], [a - k, -a], [a, -a + k], [a, a - k], [a - k, a], [-a + k, a], [-a, a - k], [-a, -a + k]], 0.66, 0.12, 0.05);
    return merge([
      toyBase(0.82),
      part(body, 1),
      part(new THREE.BoxGeometry(0.6, 0.08, 0.6), DARK + 0.1, [0, 0.9, 0]),
      part(new THREE.BoxGeometry(1.25, 0.56, 0.16), 0.78, [0, 0.46, 0.74]),
      part(new THREE.BoxGeometry(0.16, 0.16, 0.5), BARREL, [0, 0.62, 0.95]),
    ]);
  })(),
  // Marksman: tall slim diamond spike with a long barrel
  merge([
    toyBase(0.46),
    part(new THREE.CylinderGeometry(0.06, 0.34, 1.05, 4), 1, [0, 0.64, 0], [0, Math.PI / 4, 0], [1, 1, 1.55]),
    part(new THREE.OctahedronGeometry(0.17, 0), 0.85, [0, 1.2, 0]),
    part(new THREE.BoxGeometry(0.07, 0.07, 1.65), BARREL, [0, 0.78, 0.62]),
  ]),
  // Howitzer: hex hull on treads, hex turret, thick barrel
  merge([
    part(new THREE.BoxGeometry(0.42, 0.46, 2.3), DARK, [0.95, 0.24, 0]),
    part(new THREE.BoxGeometry(0.42, 0.46, 2.3), DARK, [-0.95, 0.24, 0]),
    part(new THREE.CylinderGeometry(0.98, 1.12, 0.44, 6), 0.68, [0, 0.62, 0], [0, Math.PI / 6, 0]),
    part(new THREE.CylinderGeometry(0.88, 0.98, 0.12, 6), 1, [0, 0.9, 0], [0, Math.PI / 6, 0]),
    part(new THREE.CylinderGeometry(0.5, 0.6, 0.4, 6), 1, [0, 1.16, -0.1], [0, Math.PI / 6, 0]),
    part(new THREE.BoxGeometry(0.22, 0.22, 1.9), BARREL, [0, 1.18, 1.0]),
    part(new THREE.BoxGeometry(0.32, 0.32, 0.26), BARREL, [0, 1.18, 1.95]),
  ]),
];
const MUZZLE = [[0.2, 0.44, 0.7], [0, 0.42, 0.8], [0, 0.62, 1.2], [0, 0.78, 1.45], [0, 1.18, 2.1]];
const plastic = new THREE.MeshPhysicalMaterial({ vertexColors: true, flatShading: true, roughness: 0.38, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.3 });

// ---------------------------------------------------------------------------
// Structures
// ---------------------------------------------------------------------------
function makeBunker(team, x, z, hpFrac) {
  const g = new THREE.Group();
  const tc = col(LOOK.teams[team].color);
  const wallC = tc.clone().lerp(col('#f6efe2'), 0.55);
  const wall = new THREE.MeshPhysicalMaterial({ color: wallC, flatShading: true, roughness: 0.5, clearcoat: 0.4 });
  const roof = new THREE.MeshPhysicalMaterial({ color: tc, flatShading: true, roughness: 0.4, clearcoat: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: tc.clone().multiplyScalar(0.35), flatShading: true, roughness: 0.6 });
  const white = new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: true, roughness: 0.5 });
  const add = (geo, mat, p, r = [0, 0, 0]) => { const m = new THREE.Mesh(geo, mat); m.position.set(...p); m.rotation.set(...r); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  add(new THREE.CylinderGeometry(3.0, 3.25, 0.3, 8), dark, [0, 0.15, 0], [0, Math.PI / 8, 0]);
  add(new THREE.CylinderGeometry(2.45, 2.85, 1.35, 8), wall, [0, 0.95, 0], [0, Math.PI / 8, 0]);
  add(new THREE.CylinderGeometry(2.3, 2.45, 0.32, 8), roof, [0, 1.78, 0], [0, Math.PI / 8, 0]);
  add(new THREE.CylinderGeometry(1.5, 1.6, 0.1, 8), dark, [0, 1.95, 0], [0, Math.PI / 8, 0]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    add(new THREE.BoxGeometry(0.62, 0.42, 0.42), roof, [Math.cos(a) * 2.2, 2.08, Math.sin(a) * 2.2], [0, -a, 0]);
  }
  add(new THREE.BoxGeometry(1.1, 0.95, 0.4), dark, [0, 0.75, 2.62]);
  // emblem: the unit this bunker spawns
  const ut = RING_UNIT[ringOf(x, z)];
  const sh = new THREE.Shape();
  const path = unitIconPath(ut);
  const fake = { beginPath() {}, moveTo: (a, b) => sh.moveTo(a, -b), lineTo: (a, b) => (sh.curves.length || sh.currentPoint.x || sh.currentPoint.y ? sh.lineTo(a, -b) : sh.moveTo(a, -b)), closePath() { sh.closePath(); } };
  path(fake);
  const eg = new THREE.ExtrudeGeometry(sh, { depth: 0.12, bevelEnabled: false });
  eg.rotateX(-Math.PI / 2);
  const em = add(eg, white, [0, 2.0, 0]);
  em.scale.setScalar(1.0);
  if (hpFrac < 0.5) {
    for (const [cx, cz, a] of [[-0.5, 0.3, 0.6], [0.6, -0.4, -0.9]]) add(new THREE.BoxGeometry(1.6, 0.06, 0.12), dark, [cx, 1.96, cz], [0, a, 0]);
  }
  g.position.set(x, groundY(x, z), z);
  g.rotation.y = Math.atan2(-x, -z); // door faces the center
  g.userData = { team, hpFrac, x, z };
  scene.add(g);
  return g;
}
const bunkers = BUNKERS.map(([t, x, z, hp]) => makeBunker(t, x, z, hp));

function makeDepot(team, x, z) {
  const tc = col(LOOK.teams[team].color);
  const g = new THREE.Group();
  const pad = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.2, 2.8), new THREE.MeshStandardMaterial({ color: '#d9d2c4', flatShading: true }));
  pad.position.y = 0.1; g.add(pad);
  const crate = new THREE.MeshPhysicalMaterial({ color: tc.clone().lerp(col('#ffffff'), 0.2), flatShading: true, roughness: 0.45, clearcoat: 0.4 });
  for (const [cx, cy, cz] of [[-0.6, 0.6, -0.5], [0.6, 0.6, -0.5], [0, 0.6, 0.6], [0, 1.4, -0.1]]) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.8, 1.0), crate);
    c.position.set(cx, cy, cz); c.rotation.y = cx * 0.3; g.add(c);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
  g.position.set(x, groundY(x, z), z);
  scene.add(g);
}
[[0, -70, 93], [0, -52, 93], [1, 93, 70], [2, 70, -93], [3, -93, -70]].forEach((a) => makeDepot(...a));

function makeSensor(team, x, z) {
  const tc = col(LOOK.teams[team].color);
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: '#e9e3d8', flatShading: true });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.3, 3.2, 6), mat); mast.position.y = 1.6; g.add(mast);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.3, 6), new THREE.MeshStandardMaterial({ color: tc.clone().multiplyScalar(0.5), flatShading: true })); foot.position.y = 0.15; g.add(foot);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2.6), new THREE.MeshPhysicalMaterial({ color: tc, flatShading: true, side: THREE.DoubleSide, clearcoat: 0.5 }));
  dish.position.y = 3.2; dish.rotation.x = -1.0; g.add(dish);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.position.set(x, groundY(x, z), z);
  scene.add(g);
}
makeSensor(0, -38, 48); makeSensor(1, 66, 64);

// shield tower with dome near the damaged Tangerine bunker
(() => {
  const x = 38, z = 33, y = groundY(x, z);
  const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.7, 2.0, 6), new THREE.MeshStandardMaterial({ color: '#e9e3d8', flatShading: true }));
  pylon.position.set(x, y + 1, z); pylon.castShadow = true; scene.add(pylon);
  const ringM = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.12, 6, 16), new THREE.MeshBasicMaterial({ color: col('#7cf5d0').multiplyScalar(2.2), toneMapped: false }));
  ringM.position.set(x, y + 2.5, z); ringM.rotation.x = Math.PI / 2; scene.add(ringM);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(9, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#7cf5d0', transparent: true, opacity: 0.1, depthWrite: false }));
  dome.position.set(x, y, z); scene.add(dome);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(9, 0.08, 4, 64), new THREE.MeshBasicMaterial({ color: col('#7cf5d0').multiplyScalar(1.6), toneMapped: false }));
  rim.rotation.x = Math.PI / 2; rim.position.set(x, y + 0.08, z); scene.add(rim);
})();

// watchtower, held by Magenta
const tower = (() => {
  const g = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial({ color: '#efe6d6', flatShading: true, roughness: 0.7 });
  const trim = new THREE.MeshStandardMaterial({ color: '#c7b79c', flatShading: true, roughness: 0.7 });
  const add = (geo, mat, p, r = [0, 0, 0]) => { const m = new THREE.Mesh(geo, mat); m.position.set(...p); m.rotation.set(...r); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  add(new THREE.CylinderGeometry(4.2, 4.6, 0.6, 8), trim, [0, 0.3, 0], [0, Math.PI / 8, 0]);
  add(new THREE.CylinderGeometry(2.2, 3.2, 1.2, 8), stone, [0, 1.2, 0], [0, Math.PI / 8, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    add(new THREE.BoxGeometry(0.5, 7.5, 0.5), stone, [Math.cos(a) * 1.5, 5.4, Math.sin(a) * 1.5], [Math.sin(a) * 0.08, 0, -Math.cos(a) * 0.08]);
  }
  for (const hy of [3.6, 6.4]) add(new THREE.CylinderGeometry(1.55, 1.75, 0.25, 4), trim, [0, hy, 0], [0, Math.PI / 4, 0]);
  add(new THREE.CylinderGeometry(2.4, 2.0, 0.45, 8), trim, [0, 9.2, 0], [0, Math.PI / 8, 0]);
  add(new THREE.ConeGeometry(2.6, 2.2, 8), new THREE.MeshPhysicalMaterial({ color: LOOK.teams[2].color, flatShading: true, clearcoat: 0.6, roughness: 0.4 }), [0, 11.9, 0], [0, Math.PI / 8, 0]);
  const beacon = add(new THREE.OctahedronGeometry(0.8, 0), new THREE.MeshBasicMaterial({ color: col(LOOK.teams[2].color).multiplyScalar(3), toneMapped: false }), [0, 10.25, 0]);
  beacon.castShadow = false;
  g.position.set(0, groundY(0, 0), 0);
  scene.add(g);
  const capRing = new THREE.Mesh(new THREE.RingGeometry(5.6, 6.2, 64), new THREE.MeshBasicMaterial({ color: col(LOOK.teams[2].color).multiplyScalar(1.3), transparent: true, opacity: 0.8, toneMapped: false }));
  capRing.rotation.x = -Math.PI / 2; capRing.position.y = groundY(0, 0) + 0.05; scene.add(capRing);
  return { beacon };
})();

// crystals
const crystals = [];
(() => {
  const spots = [
    [0, -82, 0], [0, 82, -10], [0, -40, 86], [0, 40, -86], [0, -82, 30], [0, 82, 40], [0, 15, 88], [0, -15, -88],
    [1, -60, 2], [1, 60, -4], [1, 4, -58], [1, -30, 60], [1, 34, -62],
    [2, -34, -2], [2, 2, 34], [2, 30, -28], [2, -36, 18],
  ];
  for (const [t, x, z] of spots) {
    const g = new THREE.Group();
    const c = col(LOOK.crystal[t]);
    const mat = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.9, flatShading: true, roughness: 0.2 });
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.9, 0), new THREE.MeshStandardMaterial({ color: '#a59d92', flatShading: true }));
    rock.scale.set(1.3, 0.45, 1.1); rock.position.y = 0.2; rock.castShadow = rock.receiveShadow = true; g.add(rock);
    const n = t === 2 ? 4 : 3;
    for (let i = 0; i < n; i++) {
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), mat);
      const a = (i / n) * Math.PI * 2;
      const big = i === 0 ? 1.5 : 1;
      gem.scale.set(0.8 * big, 2.0 * big, 0.8 * big);
      gem.position.set(i === 0 ? 0 : Math.cos(a) * 0.55, 0.9 * big, i === 0 ? 0 : Math.sin(a) * 0.55);
      gem.rotation.set(i === 0 ? 0 : Math.cos(a) * 0.35, a, i === 0 ? 0 : -Math.sin(a) * 0.35);
      gem.castShadow = true; g.add(gem);
    }
    g.position.set(x, groundY(x, z), z);
    g.scale.setScalar(t === 2 ? 1.25 : 1.05);
    scene.add(g);
    crystals.push({ g, t, x, z });
  }
})();

// ---------------------------------------------------------------------------
// Particles and projectiles: pooled instanced meshes
// ---------------------------------------------------------------------------
class Pool {
  constructor(geo, mat, cap, { shadow = false } = {}) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.setColorAt(0, col('#fff'));
    this.items = [];
    this.cap = cap;
    scene.add(this.mesh);
  }
  add(o) { if (this.items.length < this.cap) this.items.push(o); }
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new V3(), _p = new V3(), _c = new THREE.Color();
const glowMat = new THREE.MeshBasicMaterial({ toneMapped: false });
const pools = {
  confetti: new Pool(new THREE.BoxGeometry(0.28, 0.12, 0.28), new THREE.MeshStandardMaterial({ roughness: 0.5, flatShading: true }), 3000, { shadow: true }),
  puff: new Pool(new THREE.IcosahedronGeometry(0.5, 0), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), 1600, { shadow: true }),
  glow: new Pool(new THREE.IcosahedronGeometry(0.5, 0), glowMat, 1500),
  tracer: new Pool(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), 1500),
  ring: new Pool(new THREE.TorusGeometry(1, 0.06, 3, 32), new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true }), 300),
};

function burst(x, y, z, teamColor, big = 1) {
  const tc = col(teamColor);
  for (let i = 0; i < 12 * big; i++) {
    const a = rand() * Math.PI * 2, sp = rr(3, 8) * Math.sqrt(big);
    pools.confetti.add({ x, y: y + 0.5, z, vx: Math.cos(a) * sp, vy: rr(5, 10) * Math.sqrt(big), vz: Math.sin(a) * sp, rx: rand() * 6, ry: rand() * 6, wx: rr(-12, 12), wy: rr(-12, 12), t: 0, life: rr(1.3, 2.0), c: i % 3 === 0 ? col('#ffffff') : tc, s: rr(0.8, 1.3) });
  }
  for (let i = 0; i < 4 * big; i++) {
    pools.puff.add({ x: x + rr(-0.6, 0.6) * big, y: y + 0.6, z: z + rr(-0.6, 0.6) * big, vx: rr(-1, 1), vy: rr(1.5, 3), vz: rr(-1, 1), t: 0, life: rr(0.6, 1.0), s: rr(0.9, 1.5) * big, c: col('#ffffff').lerp(col('#d8d2c8'), rand()) });
  }
  pools.glow.add({ x, y: y + 0.7, z, t: 0, life: 0.16, s: 2.4 * big, c: col('#fff4c0').multiplyScalar(4) });
  pools.ring.add({ x, y: y + 0.15, z, t: 0, life: 0.35, s0: 0.4, s1: 3.2 * big, c: col('#ffffff').multiplyScalar(1.6) });
}
function muzzleFlash(x, y, z, type) {
  const s = [0.55, 0.6, 0.8, 0.7, 1.4][type];
  pools.glow.add({ x, y, z, t: 0, life: 0.07, s, c: col('#fff1a8').multiplyScalar(5) });
}
function dirtImpact(x, y, z) {
  for (let i = 0; i < 10; i++) {
    const a = rand() * Math.PI * 2, sp = rr(2, 6);
    pools.confetti.add({ x, y: y + 0.2, z, vx: Math.cos(a) * sp, vy: rr(4, 9), vz: Math.sin(a) * sp, rx: rand() * 6, ry: rand() * 6, wx: rr(-10, 10), wy: rr(-10, 10), t: 0, life: rr(0.9, 1.4), c: col('#8a6a48').offsetHSL(0, 0, rr(-0.08, 0.08)), s: rr(0.8, 1.4) });
  }
  for (let i = 0; i < 4; i++) pools.puff.add({ x: x + rr(-1, 1), y: y + 0.5, z: z + rr(-1, 1), vx: rr(-0.8, 0.8), vy: rr(1, 2.5), vz: rr(-0.8, 0.8), t: 0, life: rr(0.8, 1.3), s: rr(1.2, 2), c: col('#e6dccb') });
  pools.glow.add({ x, y: y + 0.5, z, t: 0, life: 0.14, s: 3.2, c: col('#ffc46b').multiplyScalar(4) });
  pools.ring.add({ x, y: y + 0.15, z, t: 0, life: 0.3, s0: 0.5, s1: 2.8, c: col('#fff0c8').multiplyScalar(1.5) });
}

function updatePools(dt) {
  // confetti: gravity, bounce, tumble
  let p = pools.confetti, n = 0;
  p.items = p.items.filter((o) => (o.t += dt) < o.life);
  for (const o of p.items) {
    o.vy -= 22 * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
    const gy = groundY(o.x, o.z) + 0.06;
    if (o.y < gy) { o.y = gy; o.vy *= -0.35; o.vx *= 0.6; o.vz *= 0.6; o.wx *= 0.5; o.wy *= 0.5; }
    o.rx += o.wx * dt; o.ry += o.wy * dt;
    const k = Math.min(1, (o.life - o.t) / 0.3) * o.s;
    _m.compose(_p.set(o.x, o.y, o.z), _q.setFromEuler(_e.set(o.rx, o.ry, 0)), _s.set(k, k, k));
    p.mesh.setMatrixAt(n, _m); p.mesh.setColorAt(n, o.c); n++;
  }
  p.mesh.count = n;
  // puffs: rise, swell, shrink
  p = pools.puff; n = 0;
  p.items = p.items.filter((o) => (o.t += dt) < o.life);
  for (const o of p.items) {
    o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; o.vy *= 0.97;
    const u = o.t / o.life;
    const k = o.s * Math.sin(Math.min(1, u * 1.15) * Math.PI) * (0.6 + u * 0.6);
    _m.compose(_p.set(o.x, o.y, o.z), _q.setFromEuler(_e.set(o.t * 2, o.t * 3, 0)), _s.set(k, k, k));
    p.mesh.setMatrixAt(n, _m); p.mesh.setColorAt(n, o.c); n++;
  }
  p.mesh.count = n;
  // glows: flash in and out
  p = pools.glow; n = 0;
  p.items = p.items.filter((o) => (o.t += dt) < o.life);
  for (const o of p.items) {
    if (o.vx !== undefined) { o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; o.vy -= (o.g || 0) * dt; }
    const u = o.t / o.life;
    const k = o.s * (o.steady ? 1 - u * 0.5 : Math.sin(Math.min(1, u * 1.4 + 0.15) * Math.PI));
    _m.compose(_p.set(o.x, o.y, o.z), _q.identity(), _s.set(k, k, k));
    p.mesh.setMatrixAt(n, _m); p.mesh.setColorAt(n, o.c); n++;
  }
  p.mesh.count = n;
  // rings: expand flat
  p = pools.ring; n = 0;
  p.items = p.items.filter((o) => (o.t += dt) < o.life);
  for (const o of p.items) {
    const u = o.t / o.life;
    const k = o.s0 + (o.s1 - o.s0) * (1 - (1 - u) * (1 - u));
    _m.compose(_p.set(o.x, o.y, o.z), _q.setFromEuler(_e.set(Math.PI / 2, 0, 0)), _s.set(k, k, (o.th || 1) * (1 - u) * 4 + 0.5));
    p.mesh.setMatrixAt(n, _m); _c.copy(o.c).multiplyScalar(1 - u * 0.7); p.mesh.setColorAt(n, _c); n++;
  }
  p.mesh.count = n;
  for (const k in pools) { pools[k].mesh.instanceMatrix.needsUpdate = true; if (pools[k].mesh.instanceColor) pools[k].mesh.instanceColor.needsUpdate = true; }
}

// ---------------------------------------------------------------------------
// Show sim: a tiny deterministic battle, enough to film. Not the game's sim.
// ---------------------------------------------------------------------------
const units = [];
const projectiles = [];
let simTime = 0;
let minerals = 1240;
const floats = []; // world anchored "+N" texts

function spawnUnit(team, type, x, z, facing) {
  const u = { team, type, x, z, f: facing, hp: STATS[type].hp, cd: rand() * STATS[type].cd, target: null, retarget: rand() * 0.3, alive: true,
    hop: rand() * 10, moving: false, recoil: 0, dead: null, slow: 0 };
  units.push(u);
  return u;
}

function makeArmy(team, cx, cz, n, towardX, towardZ, opts = {}) {
  const face = Math.atan2(towardX - cx, towardZ - cz);
  const fx = Math.sin(face), fz = Math.cos(face); // forward
  const lx = fz, lz = -fx; // lateral
  const rv = Math.sqrt((n * 2.3 * 1.6) / Math.PI) * (opts.spread || 1);
  const ru = rv / 1.6;
  const pts = [];
  let guard = 0;
  while (pts.length < n && guard++ < n * 400) {
    const u = rr(-1, 1), v = rr(-1, 1);
    if (u * u + v * v > 1) continue;
    const x = cx + fx * u * ru + lx * v * rv, z = cz + fz * u * ru + lz * v * rv;
    if (pts.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 1.3 * 1.3)) continue;
    pts.push({ x, z, u, v });
  }
  pts.sort((a, b) => b.u - a.u);
  const out = [];
  pts.forEach((p, i) => {
    const f = 1 - i / pts.length;
    let type;
    if (f > 0.82) type = rand() < 0.55 ? 2 : 0;
    else if (f > 0.32) type = Math.abs(p.v) > 0.5 && rand() < 0.6 ? 1 : 0;
    else if (f > 0.07) type = rand() < 0.55 ? 3 : 0;
    else type = 4;
    if (type === 4) { // keep tanks apart
      if (out.some((o) => o.type === 4 && (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < 9)) type = 3;
    }
    out.push(spawnUnit(team, type, p.x, p.z, face + rr(-0.2, 0.2)));
  });
  return out;
}

const ARMY_GOALS = {}; // team -> [x,z] fallback goal
const REINFORCE = []; // {team, x, z, every, next, toward}
let nuke = null; // {x, z, t0, owner, detonated}
let nukeScorch = null;

function setupBattle(kind) {
  if (kind === 'stress') {
    makeArmy(0, -21, 23, 200, 0, 0);
    makeArmy(1, 23, 21, 200, 0, 0);
    makeArmy(2, 21, -23, 200, 0, 0);
    makeArmy(3, -23, -21, 200, 0, 0);
    for (let t = 0; t < 4; t++) ARMY_GOALS[t] = [0, 0];
    return;
  }
  makeArmy(0, -3, 55, 92, 15, 48);
  makeArmy(1, 15, 47, 74, -3, 55);
  makeArmy(2, 25, 31, 44, 12, 46);
  ARMY_GOALS[0] = [12, 48]; ARMY_GOALS[1] = [-2, 54]; ARMY_GOALS[2] = [12, 46];
  REINFORCE.push({ team: 0, x: -24, z: 60, every: 0.32, next: 0.2, toward: [6, 52], types: [0, 0, 0, 1, 1, 2, 3] });
  REINFORCE.push({ team: 1, x: 36, z: 50, every: 0.36, next: 0.1, toward: [4, 52], types: [0, 0, 1, 2, 2, 3] });
  REINFORCE.push({ team: 2, x: 34, z: 18, every: 0.5, next: 0.3, toward: [14, 44], types: [0, 3, 3, 2] });
}

// spatial hash
const CELL = 4;
let grid = new Map();
function rebuildGrid() {
  grid = new Map();
  for (const u of units) {
    if (!u.alive) continue;
    const k = Math.floor(u.x / CELL) * 1000 + Math.floor(u.z / CELL);
    let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(u);
  }
}
function neighbors(x, z, r, fn) {
  const c0 = Math.floor((x - r) / CELL), c1 = Math.floor((x + r) / CELL), d0 = Math.floor((z - r) / CELL), d1 = Math.floor((z + r) / CELL);
  for (let a = c0; a <= c1; a++) for (let b = d0; b <= d1; b++) { const arr = grid.get(a * 1000 + b); if (arr) for (const u of arr) fn(u); }
}

function kill(u, killer, impulse = null) {
  u.alive = false;
  const y = groundY(u.x, u.z);
  const a = rand() * Math.PI * 2;
  const iv = impulse || { x: Math.cos(a) * 2, y: rr(5, 8), z: Math.sin(a) * 2 };
  u.dead = { t: 0, vx: iv.x, vy: iv.y, vz: iv.z, rx: 0, rz: 0, wx: rr(-9, 9), wz: rr(-9, 9), y: y, life: impulse ? rr(2.2, 3.0) : 1.1 };
  if (!impulse) burst(u.x, y, u.z, LOOK.teams[u.team].color, u.type === 4 ? 2 : 1);
  if (killer && killer.team === 0) {
    minerals += STATS[u.type].bounty;
    floats.push({ x: u.x, y: y + 2.2, z: u.z, t: 0, text: '+' + STATS[u.type].bounty, el: null });
  }
}

function damage(u, amount, src) {
  if (!u.alive) return;
  u.hp -= amount;
  if (u.hp <= 0) kill(u, src);
}

function stepSim(dt) {
  simTime += dt;
  rebuildGrid();
  // reinforcements stream in from the bunkers behind each army
  for (const r of REINFORCE) {
    r.next -= dt;
    while (r.next <= 0) {
      r.next += r.every;
      const type = r.types[Math.floor(rand() * r.types.length)];
      spawnUnit(r.team, type, r.x + rr(-4, 4), r.z + rr(-4, 4), Math.atan2(r.toward[0] - r.x, r.toward[1] - r.z));
    }
  }
  for (const u of units) {
    if (!u.alive) continue;
    const S = STATS[u.type];
    u.cd -= dt; u.recoil = Math.max(0, u.recoil - dt * 6); u.slow = Math.max(0, u.slow - dt);
    u.retarget -= dt;
    if (u.retarget <= 0 || (u.target && !u.target.alive)) {
      u.retarget = 0.3;
      let best = null, bd = 1e9;
      neighbors(u.x, u.z, 16, (o) => { if (o.team !== u.team && o.alive) { const d = (o.x - u.x) ** 2 + (o.z - u.z) ** 2; if (d < bd) { bd = d; best = o; } } });
      u.target = best;
    }
    let mx = 0, mz = 0;
    const t = u.target;
    const inRange = t && t.alive && Math.hypot(t.x - u.x, t.z - u.z) <= S.range + STATS[t.type].r;
    if (inRange) {
      u.f = Math.atan2(t.x - u.x, t.z - u.z);
      u.moving = false;
      if (u.cd <= 0) {
        u.cd = S.cd * rr(0.9, 1.15);
        u.recoil = 1;
        fire(u, t);
      }
    } else {
      const g = t ? [t.x, t.z] : ARMY_GOALS[u.team];
      const dx = g[0] - u.x, dz = g[1] - u.z, d = Math.hypot(dx, dz) || 1;
      if (d > 1.5) { mx = dx / d; mz = dz / d; u.f = Math.atan2(mx, mz); }
      u.moving = d > 1.5;
    }
    // soft separation
    let sx = 0, sz = 0;
    neighbors(u.x, u.z, 2.6, (o) => {
      if (o === u) return;
      const dx = u.x - o.x, dz = u.z - o.z, d2 = dx * dx + dz * dz;
      const minD = (S.r + STATS[o.type].r) * 1.15;
      if (d2 < minD * minD && d2 > 1e-6) { const d = Math.sqrt(d2); const k = (minD - d) / minD; sx += (dx / d) * k; sz += (dz / d) * k; }
    });
    const sp = S.speed * (u.slow > 0 ? 0.6 : 1);
    u.x += (mx * sp + sx * 4) * dt;
    u.z += (mz * sp + sz * 4) * dt;
    u.hop += dt * (u.moving ? 11 : 0);
  }
  // nuke
  if (nuke && !nuke.detonated && simTime >= nuke.t0 + 3) detonate();
  // projectiles
  for (const p of projectiles) {
    p.t += dt;
    if (p.t >= p.dur && !p.done) {
      p.done = true;
      if (p.kind === 'shell') {
        dirtImpact(p.x1, p.y1, p.z1);
        rebuildGrid();
        neighbors(p.x1, p.z1, STATS[4].splash + 1, (o) => { if (o.team !== p.team && Math.hypot(o.x - p.x1, o.z - p.z1) < STATS[4].splash + STATS[o.type].r) damage(o, p.dmg, p.src); });
      } else if (p.target && p.target.alive) {
        damage(p.target, p.dmg, p.src);
        pools.glow.add({ x: p.x1, y: p.y1, z: p.z1, t: 0, life: 0.08, s: 0.6, c: col('#ffffff').multiplyScalar(3) });
        if (p.kind === 'slug') { p.target.slow = 1.5; pools.ring.add({ x: p.target.x, y: groundY(p.target.x, p.target.z) + 0.2, z: p.target.z, t: 0, life: 0.5, s0: 0.6, s1: 1.4, c: col('#9be8ff').multiplyScalar(1.8) }); }
      }
    }
    if (p.kind === 'shell' && !p.done && Math.floor(p.t * 30) !== Math.floor((p.t - dt) * 30)) {
      const k = p.t / p.dur; const pos = shellPos(p, k);
      pools.puff.add({ x: pos.x, y: pos.y, z: pos.z, vx: 0, vy: 0.4, vz: 0, t: 0, life: 0.7, s: 0.55, c: col('#f2ece2') });
    }
  }
  for (let i = projectiles.length - 1; i >= 0; i--) if (projectiles[i].done && projectiles[i].t > projectiles[i].dur + 0.12) projectiles.splice(i, 1);
  // dead toys tumble and fade
  for (const u of units) {
    if (u.alive || !u.dead) continue;
    const d = u.dead;
    d.t += dt;
    d.vy -= 22 * dt; u.x += d.vx * dt; d.y += d.vy * dt; u.z += d.vz * dt;
    const gy = groundY(u.x, u.z);
    if (d.y < gy) { d.y = gy; d.vy *= -0.3; d.vx *= 0.5; d.vz *= 0.5; d.wx *= 0.4; d.wz *= 0.4; }
    d.rx += d.wx * dt; d.rz += d.wz * dt;
  }
  for (let i = units.length - 1; i >= 0; i--) if (!units[i].alive && units[i].dead.t > units[i].dead.life) units.splice(i, 1);
  for (const f of floats) f.t += dt;
  for (let i = floats.length - 1; i >= 0; i--) if (floats[i].t > 1.1) { floats[i].el?.remove(); floats.splice(i, 1); }
  // smoke from damaged bunkers
  for (const b of bunkers) {
    if (b.userData.hpFrac < 0.5 && rand() < dt * 6) {
      pools.puff.add({ x: b.position.x + rr(-1, 1), y: b.position.y + 2.3, z: b.position.z + rr(-1, 1), vx: rr(0.2, 0.8), vy: rr(1.5, 2.5), vz: rr(0.2, 0.8), t: 0, life: rr(1.6, 2.4), s: rr(0.9, 1.4), c: col('#7b7470') });
    }
  }
  updatePools(dt);
}

function muzzleWorld(u) {
  const [mx, my, mz] = MUZZLE[u.type];
  const s = LOOK.unitScale;
  const c = Math.cos(u.f), si = Math.sin(u.f);
  return { x: u.x + (mx * c + mz * si) * s, y: groundY(u.x, u.z) + my * s, z: u.z + (-mx * si + mz * c) * s };
}
function shellPos(p, k) {
  return { x: p.x0 + (p.x1 - p.x0) * k, y: p.y0 + (p.y1 - p.y0) * k + Math.sin(k * Math.PI) * p.arc, z: p.z0 + (p.z1 - p.z0) * k };
}
function fire(u, t) {
  const m = muzzleWorld(u);
  const S = STATS[u.type];
  const ty = groundY(t.x, t.z) + 0.5 * LOOK.unitScale;
  const dmg = S.dmg * COUNTER(u.type, t.type) * SHOW_DAMAGE;
  muzzleFlash(m.x, m.y, m.z, u.type);
  const dist = Math.hypot(t.x - m.x, t.z - m.z);
  if (u.type === 3) {
    projectiles.push({ kind: 'beam', x0: m.x, y0: m.y, z0: m.z, x1: t.x, y1: ty, z1: t.z, t: 0, dur: 0.02, target: t, dmg, src: u, team: u.team });
  } else if (u.type === 4) {
    const jx = rr(-1, 1), jz = rr(-1, 1);
    projectiles.push({ kind: 'shell', x0: m.x, y0: m.y, z0: m.z, x1: t.x + jx, y1: groundY(t.x + jx, t.z + jz), z1: t.z + jz, t: 0, dur: dist / S.proj + 0.3, arc: 2 + dist * 0.35, dmg, src: u, team: u.team });
  } else {
    projectiles.push({ kind: u.type === 2 ? 'slug' : u.type === 1 ? 'pellet' : 'tracer', x0: m.x, y0: m.y, z0: m.z, x1: t.x, y1: ty, z1: t.z, t: 0, dur: dist / S.proj, target: t, dmg, src: u, team: u.team });
  }
}

// projectile visuals into the tracer and glow pools
const TRACER_COL = { tracer: col('#ffe27a').multiplyScalar(4), pellet: col('#ffb36b').multiplyScalar(4), slug: col('#9be8ff').multiplyScalar(3.5), beam: col('#e9fbff').multiplyScalar(4) };
function drawProjectiles() {
  const pm = pools.tracer.mesh;
  let n = 0;
  const shells = [];
  for (const p of projectiles) {
    if (p.kind === 'shell') { if (!p.done) shells.push(p); continue; }
    let ax, ay, az, bx, by, bz, th;
    if (p.kind === 'beam') {
      ax = p.x0; ay = p.y0; az = p.z0; bx = p.x1; by = p.y1; bz = p.z1;
      th = 0.07 * Math.max(0, 1 - (p.t - p.dur) / 0.12);
    } else {
      if (p.done) continue;
      const len = p.kind === 'slug' ? 0.7 : p.kind === 'pellet' ? 0.5 : 1.0;
      const k = Math.min(1, p.t / p.dur);
      const dx = p.x1 - p.x0, dy = p.y1 - p.y0, dz = p.z1 - p.z0, D = Math.hypot(dx, dy, dz) || 1;
      bx = p.x0 + dx * k; by = p.y0 + dy * k; bz = p.z0 + dz * k;
      const l = Math.min(len, D * k);
      ax = bx - (dx / D) * l; ay = by - (dy / D) * l; az = bz - (dz / D) * l;
      th = p.kind === 'slug' ? 0.2 : p.kind === 'pellet' ? 0.14 : 0.09;
    }
    if (th <= 0) continue;
    const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dy, dz) || 0.001;
    _p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    _q.setFromUnitVectors(new V3(0, 0, 1), new V3(dx / L, dy / L, dz / L));
    _m.compose(_p, _q, _s.set(th, th, L));
    pm.setMatrixAt(n, _m); pm.setColorAt(n, TRACER_COL[p.kind]); n++;
  }
  pm.count = n;
  pm.instanceMatrix.needsUpdate = true; if (pm.instanceColor) pm.instanceColor.needsUpdate = true;
  // shells: glowing balls drawn through the glow pool for this frame only
  for (const p of shells) {
    const pos = shellPos(p, p.t / p.dur);
    pools.glow.add({ x: pos.x, y: pos.y, z: pos.z, t: 0, life: 1 / 30 + 0.001, s: 0.75, steady: true, c: col('#ffb347').multiplyScalar(4) });
  }
}

// ---------------------------------------------------------------------------
// Nuke: warning marker draped over the terraces, then detonation
// ---------------------------------------------------------------------------
function drapedRing(cx, cz, r0, r1, mat, lift = 0.07, seg = 128, rings = 24) {
  const g = new THREE.RingGeometry(r0, r1, seg, rings);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) + cx, z = p.getZ(i) + cz; p.setY(i, groundY(x, z) + lift); }
  const m = new THREE.Mesh(g, mat);
  m.position.set(cx, 0, cz);
  m.renderOrder = 2;
  scene.add(m);
  return m;
}
function hazardTexture() {
  return canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = '#ff3b3b'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff3f0';
    for (let x = -h; x < w + h; x += 48) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 24, h); g.lineTo(x + 24 + h, 0); g.lineTo(x + h, 0); g.closePath(); g.fill(); }
  });
}
function placeNuke(x, z, t0) {
  const R = 14;
  const fill = new THREE.MeshBasicMaterial({ color: LOOK.danger, transparent: true, opacity: 0.18, depthWrite: false, toneMapped: false });
  const tex = hazardTexture(); tex.wrapS = THREE.RepeatWrapping; tex.repeat.set(10, 1);
  const band = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.95, depthWrite: false });
  const inner = new THREE.MeshBasicMaterial({ color: col(LOOK.danger).multiplyScalar(1.6), transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false });
  const parts = [
    drapedRing(x, z, 0, R, fill, 0.06),
    drapedRing(x, z, R - 0.9, R, band, 0.1, 160, 2),
    drapedRing(x, z, 1.4, 2.0, inner, 0.11, 48, 2),
  ];
  // band uv: RingGeometry uv is planar; remap to angle so stripes run around the edge
  const bg = parts[1].geometry, bp = bg.attributes.position, buv = bg.attributes.uv;
  for (let i = 0; i < bp.count; i++) { const a = Math.atan2(bp.getZ(i), bp.getX(i)); const rad = Math.hypot(bp.getX(i), bp.getZ(i)); buv.setXY(i, (a / (Math.PI * 2) + 0.5) * 1, (rad - (R - 0.9)) / 0.9); }
  buv.needsUpdate = true;
  // crosshair ticks
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const tick = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.06, 4), inner);
    const px = x + Math.sin(a) * (R - 3.4), pz = z + Math.cos(a) * (R - 3.4);
    tick.position.set(px, groundY(px, pz) + 0.12, pz); tick.rotation.y = a; tick.renderOrder = 2;
    scene.add(tick); parts.push(tick);
  }
  // incoming warhead, a chunky toy rocket high above
  const rocket = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 3.2, 8), new THREE.MeshPhysicalMaterial({ color: '#f4efe6', flatShading: true, clearcoat: 0.6 }));
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.4, 8), new THREE.MeshPhysicalMaterial({ color: LOOK.danger, flatShading: true, clearcoat: 0.6 }));
  nose.position.y = -2.3; nose.rotation.x = Math.PI;
  const fins = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.9, 0.18), nose.material); fins.position.y = 1.4;
  const fins2 = fins.clone(); fins2.rotation.y = Math.PI / 2;
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.2, 8), new THREE.MeshBasicMaterial({ color: col('#ffb347').multiplyScalar(4), toneMapped: false }));
  flame.position.y = 2.9;
  rocket.add(body, nose, fins, fins2, flame);
  rocket.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(rocket);
  nuke = { x, z, t0, R, parts, fill, inner, rocket, detonated: false, flash: null, fireball: null, light: null };
}

function detonate() {
  nuke.detonated = true;
  const { x, z, R } = nuke;
  const y = groundY(x, z);
  nuke.parts.forEach((p) => (p.visible = false));
  nuke.rocket.visible = false;
  nuke.tDet = simTime;
  // fireball, light, shockwave
  const fb = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: col('#fff3c4').multiplyScalar(1.7), toneMapped: false, transparent: true }));
  fb.position.set(x, y, z); scene.add(fb);
  const fb2 = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: col('#ff7a2e').multiplyScalar(1.4), toneMapped: false, transparent: true, opacity: 0.85 }));
  fb2.position.set(x, y, z); scene.add(fb2);
  const light = new THREE.PointLight('#ffb36b', 0, 70, 1.6);
  light.position.set(x, y + 6, z); scene.add(light);
  nuke.fireball = fb; nuke.fireball2 = fb2; nuke.light = light;
  pools.ring.add({ x, y: y + 0.3, z, t: 0, life: 0.7, s0: 1, s1: R * 1.25, th: 3, c: col('#fff3c4').multiplyScalar(2.5) });
  pools.ring.add({ x, y: y + 0.6, z, t: 0, life: 1.0, s0: 1, s1: R * 1.6, th: 2, c: col('#ff7a2e').multiplyScalar(2) });
  // mushroom of cotton puffs
  for (let i = 0; i < 70; i++) {
    const a = rand() * Math.PI * 2, r = rand() * R * 0.75;
    pools.puff.add({ x: x + Math.cos(a) * r, y: y + 0.5, z: z + Math.sin(a) * r, vx: Math.cos(a) * rr(1, 6), vy: rr(1, 4), vz: Math.sin(a) * rr(1, 6), t: 0, life: rr(1.8, 3.2), s: rr(2, 3.6), c: col('#fff6e8').lerp(col('#c9bfb2'), rand()) });
  }
  for (let i = 0; i < 40; i++) {
    pools.puff.add({ x: x + rr(-2, 2), y: y + rr(2, 6), z: z + rr(-2, 2), vx: rr(-1.5, 1.5), vy: rr(6, 10), vz: rr(-1.5, 1.5), t: 0, life: rr(2.2, 3.2), s: rr(2.4, 4), c: col('#ffe2b8').lerp(col('#a89e94'), rand()) });
  }
  for (let i = 0; i < 70; i++) {
    const a = rand() * Math.PI * 2, sp = rr(6, 18);
    pools.glow.add({ x, y: y + 1, z, vx: Math.cos(a) * sp, vy: rr(6, 16), vz: Math.sin(a) * sp, g: 20, t: 0, life: rr(0.7, 1.4), s: rr(0.3, 0.6), steady: true, c: col('#ff9a3c').multiplyScalar(4) });
  }
  // everything in the radius takes falloff damage; killed toys get thrown outward
  for (const u of units) {
    if (!u.alive) continue;
    const d = Math.hypot(u.x - x, u.z - z);
    if (d > R) continue;
    const dmg = 7500 * (1 - d / R);
    if (dmg >= u.hp) {
      const k = 1 - d / R;
      const dx = (u.x - x) / (d || 1), dz = (u.z - z) / (d || 1);
      kill(u, null, { x: dx * (6 + 16 * k), y: 8 + 16 * k + rand() * 4, z: dz * (6 + 16 * k) });
      u.dead.wx *= 1.8; u.dead.wz *= 1.8;
      if (rand() < 0.35) burst(u.x, groundY(u.x, u.z), u.z, LOOK.teams[u.team].color, 0.6);
    } else u.hp -= dmg;
  }
  // scorch
  const scorchMat = new THREE.MeshBasicMaterial({ color: '#2a2018', transparent: true, opacity: 0.0, depthWrite: false });
  nukeScorch = drapedRing(x, z, 0, R * 0.8, scorchMat, 0.05);
}

function updateNuke() {
  if (!nuke) return;
  const T = simTime - nuke.t0;
  if (!nuke.detonated) {
    const vis = T >= 0;
    nuke.parts.forEach((p) => (p.visible = vis));
    nuke.rocket.visible = vis;
    if (!vis) return;
    const pulse = 0.5 + 0.5 * Math.sin(T * 12);
    nuke.fill.opacity = 0.12 + 0.14 * pulse + 0.08 * (T / 3);
    nuke.inner.opacity = 0.6 + 0.4 * pulse;
    const k = Math.min(1, T / 3);
    const y = groundY(nuke.x, nuke.z);
    nuke.rocket.position.set(nuke.x + 18 * (1 - k), y + 4 + 70 * (1 - k) ** 1.4, nuke.z - 10 * (1 - k));
    nuke.rocket.lookAt(nuke.x, y, nuke.z); nuke.rocket.rotateX(-Math.PI / 2);
  } else {
    const t = simTime - nuke.tDet;
    const y = groundY(nuke.x, nuke.z);
    const g = Math.min(1, t / 0.35);
    const s = nuke.R * 0.42 * (1 - (1 - g) ** 3);
    nuke.fireball.scale.set(s * 0.8, s * 0.65, s * 0.8);
    nuke.fireball.position.y = y + s * 0.25 + t * 3;
    nuke.fireball.material.opacity = Math.max(0, 1 - Math.max(0, t - 0.45) / 0.6);
    nuke.fireball2.scale.set(s, s * 0.8, s);
    nuke.fireball2.position.y = y + s * 0.2 + t * 2;
    nuke.fireball2.material.opacity = Math.max(0, 0.85 - Math.max(0, t - 0.6) / 0.9);
    nuke.fireball.visible = nuke.fireball.material.opacity > 0.01;
    nuke.fireball2.visible = nuke.fireball2.material.opacity > 0.01;
    nuke.light.intensity = 900 * Math.max(0, 1 - t / 1.0);
    if (nukeScorch) nukeScorch.material.opacity = Math.min(0.55, t * 2);
  }
}

// ---------------------------------------------------------------------------
// Unit rendering
// ---------------------------------------------------------------------------
const unitMeshes = UNIT_GEOS.map((g) => {
  const m = new THREE.InstancedMesh(g, plastic, 1200);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  m.setColorAt(0, col('#fff'));
  scene.add(m);
  return m;
});
const selMesh = new THREE.InstancedMesh(new THREE.RingGeometry(0.85, 1.0, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false }), 1200);
selMesh.frustumCulled = false; scene.add(selMesh);
let showSelection = false;
const TEAM_COLORS = LOOK.teams.map((t) => col(t.color));
function drawUnits() {
  const counts = [0, 0, 0, 0, 0];
  let ns = 0;
  const S = LOOK.unitScale;
  for (const u of units) {
    const m = unitMeshes[u.type];
    let y = groundY(u.x, u.z), rx = 0, rz = 0, sc = S;
    if (u.alive) {
      y += u.moving ? Math.abs(Math.sin(u.hop)) * 0.22 : 0;
      rx = -u.recoil * 0.18;
      if (showSelection && u.team === 0) {
        const r = STATS[u.type].r * 1.25 * S;
        _m.compose(_p.set(u.x, groundY(u.x, u.z) + 0.04, u.z), _q.identity(), _s.set(r, 1, r));
        selMesh.setMatrixAt(ns++, _m);
      }
    } else {
      const d = u.dead;
      y = d.y; rx = d.rx; rz = d.rz;
      sc = S * Math.min(1, (d.life - d.t) / 0.35);
    }
    _q.setFromEuler(_e.set(rx, u.f, rz, 'YXZ'));
    _m.compose(_p.set(u.x, y, u.z), _q, _s.set(sc, sc, sc));
    m.setMatrixAt(counts[u.type], _m);
    m.setColorAt(counts[u.type], TEAM_COLORS[u.team]);
    counts[u.type]++;
  }
  unitMeshes.forEach((m, i) => { m.count = counts[i]; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; });
  selMesh.count = ns; selMesh.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Post: bloom on emissive effects, then a tilt-shift miniature blur and vignette
// ---------------------------------------------------------------------------
const rt = new THREE.WebGLRenderTarget(W * renderer.getPixelRatio(), H * renderer.getPixelRatio(), { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.55, 0.5, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const TiltShift = {
  uniforms: { tDiffuse: { value: null }, delta: { value: new THREE.Vector2() }, focus: { value: 0.5 }, band: { value: 0.18 }, amount: { value: 3.0 }, vignette: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 delta; uniform float focus, band, amount, vignette; varying vec2 vUv;
    void main(){
      float d = max(0.0, abs(vUv.y - focus) - band);
      float r = clamp(d * amount, 0.0, 1.0);
      vec4 sum = vec4(0.0); float tot = 0.0;
      for (int i = -7; i <= 7; i++) { float w = 1.0 - abs(float(i)) / 8.0; sum += texture2D(tDiffuse, vUv + delta * float(i) * r) * w; tot += w; }
      vec4 c = sum / tot;
      vec2 q = vUv - 0.5; float v = 1.0 - dot(q, q) * vignette;
      c.rgb *= v;
      gl_FragColor = c;
    }`,
};
const tiltH = new ShaderPass(TiltShift);
const tiltV = new ShaderPass(TiltShift);
composer.addPass(tiltH); composer.addPass(tiltV);
function setTilt(focus, band, amount, px) {
  for (const p of [tiltH, tiltV]) { p.uniforms.focus.value = focus; p.uniforms.band.value = band; p.uniforms.amount.value = amount; }
  tiltH.uniforms.delta.value.set(px / W, 0);
  tiltV.uniforms.delta.value.set(0, px / H);
  tiltV.uniforms.vignette.value = 0.55;
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
function iconSVG(type, color) {
  const paths = {
    0: '<polygon points="23,6 35,11 40,23 35,35 23,40 11,35 6,23 11,11" /><rect x="25" y="2" width="5" height="14" rx="1" fill="#24314a"/>',
    1: '<polygon points="23,3 40,40 23,30 6,40" />',
    2: '<polygon points="13,6 33,6 40,13 40,33 33,40 13,40 6,33 6,13" /><rect x="16" y="16" width="14" height="14" rx="2" fill="rgba(0,0,0,0.3)"/>',
    3: '<polygon points="23,2 33,23 23,44 13,23" /><rect x="21.5" y="0" width="3" height="20" fill="#24314a"/>',
    4: '<polygon points="23,8 37,15 37,31 23,38 9,31 9,15" fill-opacity="0.8"/><circle cx="23" cy="23" r="8"/><rect x="20" y="0" width="6" height="18" rx="1" fill="#24314a"/>',
  };
  return `<svg viewBox="0 0 46 46"><g fill="${color}" stroke="rgba(0,0,0,0.25)" stroke-width="1.5" stroke-linejoin="round">${paths[type]}</g></svg>`;
}
const hudEls = { anchors: document.getElementById('anchors'), minerals: document.getElementById('minerals'), supply: document.getElementById('supply'), nuke: document.getElementById('nuke'), nukeCount: document.getElementById('nukeCount'), clock: document.getElementById('clock') };
(function buildPlayers() {
  const el = document.getElementById('players');
  el.innerHTML = LOOK.teams.map((t, i) => {
    const n = BUNKERS.filter((b) => b[0] === i).length;
    return `<div class="pl" style="color:${t.color}"><span class="chip" style="background:${t.color}"></span><span style="color:var(--ink)">${t.name}</span><span class="forts">${'<i class="fort"></i>'.repeat(n)}</span></div>`;
  }).join('');
})();
const selEl = document.getElementById('sel');
function updateSelectionPanel() {
  const c = [0, 0, 0, 0, 0];
  for (const u of units) if (u.alive && u.team === 0) c[u.type]++;
  const total = c.reduce((a, b) => a + b, 0);
  selEl.innerHTML = `<div class="selhead"><b>${total}</b>army<br>selected</div>` + c.map((n, i) => `<div class="ut">${iconSVG(i, LOOK.teams[0].color)}<span class="n">${n}</span><span class="lab">${UNIT_NAMES[i]}</span></div>`).join('');
  hudEls.supply.textContent = String(Math.min(200, total + c[4] * 3));
}
const mini = document.getElementById('miniCanvas').getContext('2d');
function drawMinimap() {
  const g = mini, S = 420, k = S / 200;
  const X = (x) => (x + 100) * k;
  g.clearRect(0, 0, S, S);
  for (let i = 0; i < 4; i++) { const h = LOOK.ringHalf[i]; g.fillStyle = LOOK.ringTop[i]; g.fillRect(X(-h), X(-h), h * 2 * k, h * 2 * k); }
  for (const [team, sx, sz] of BAYS) { g.fillStyle = '#c99a68'; g.fillRect(X(sx * 87.5 - 12.5), X(sz * 87.5 - 12.5), 25 * k, 25 * k); g.fillStyle = LOOK.teams[team].color; g.fillRect(X(sx * 87.5) - 6, X(sz * 87.5) - 6, 12, 12); }
  g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 2;
  for (let i = 1; i < 4; i++) { const h = LOOK.ringHalf[i]; g.strokeRect(X(-h), X(-h), h * 2 * k, h * 2 * k); }
  for (const c of crystals) { g.fillStyle = LOOK.crystal[c.t]; g.beginPath(); g.arc(X(c.x), X(c.z), 4, 0, 7); g.fill(); }
  for (const u of units) { if (!u.alive) continue; g.fillStyle = LOOK.teams[u.team].color; g.fillRect(X(u.x) - 2, X(u.z) - 2, 4, 4); }
  for (const b of bunkers) {
    const { team, x, z } = b.userData;
    g.fillStyle = '#ffffff'; g.fillRect(X(x) - 9, X(z) - 9, 18, 18);
    g.fillStyle = LOOK.teams[team].color; g.fillRect(X(x) - 7, X(z) - 7, 14, 14);
  }
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(X(0), X(0), 7, 0, 7); g.fill();
  g.fillStyle = LOOK.teams[2].color; g.beginPath(); g.arc(X(0), X(0), 4.5, 0, 7); g.fill();
  if (nuke && !nuke.detonated && simTime >= nuke.t0) {
    g.strokeStyle = LOOK.danger; g.lineWidth = 4; g.fillStyle = 'rgba(255,59,59,0.3)';
    g.beginPath(); g.arc(X(nuke.x), X(nuke.z), nuke.R * k, 0, 7); g.fill(); g.stroke();
  }
  // camera footprint
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
    const v = new V3(a, b, 0.5).unproject(camera); const dir = v.sub(camera.position).normalize();
    const t = (1 - camera.position.y) / dir.y; return [camera.position.x + dir.x * t, camera.position.z + dir.z * t];
  });
  g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.beginPath();
  corners.forEach(([x, z], i) => { const cx = Math.max(-100, Math.min(100, x)), cz = Math.max(-100, Math.min(100, z)); i ? g.lineTo(X(cx), X(cz)) : g.moveTo(X(cx), X(cz)); });
  g.closePath(); g.stroke();
}
const hpEls = bunkers.map((b) => {
  const el = document.createElement('div');
  el.className = 'hp';
  const f = b.userData.hpFrac;
  el.innerHTML = `<i style="width:${f * 100}%;background:${f < 0.5 ? '#ff7a2e' : '#7ee07a'}"></i>`;
  hudEls.anchors.appendChild(el);
  return el;
});
function project(x, y, z) {
  const v = new V3(x, y, z).project(camera);
  return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, ok: v.z < 1 && v.x > -1.1 && v.x < 1.1 && v.y > -1.1 && v.y < 1.1 };
}
function updateHUD() {
  bunkers.forEach((b, i) => {
    const p = project(b.position.x, b.position.y + 3.4, b.position.z);
    hpEls[i].style.display = p.ok ? 'block' : 'none';
    hpEls[i].style.left = p.x + 'px'; hpEls[i].style.top = p.y + 'px';
    const scale = Math.max(0.45, Math.min(1.1, 60 / camera.position.distanceTo(b.position)));
    hpEls[i].style.transform = `translate(-50%,-50%) scale(${scale})`;
  });
  for (const f of floats) {
    if (!f.el) { f.el = document.createElement('div'); f.el.className = 'float'; f.el.textContent = f.text; hudEls.anchors.appendChild(f.el); }
    const p = project(f.x, f.y + f.t * 2.2, f.z);
    f.el.style.left = p.x + 'px'; f.el.style.top = p.y + 'px';
    f.el.style.opacity = String(Math.min(1, (1.1 - f.t) / 0.3));
    const scale = Math.max(0.5, Math.min(1.2, 70 / camera.position.distanceTo(new V3(f.x, f.y, f.z))));
    f.el.style.transform = `translate(-50%,-50%) scale(${scale * (f.t < 0.12 ? 0.6 + f.t * 3.3 : 1)})`;
  }
  hudEls.minerals.textContent = minerals.toLocaleString('en-US');
  const warn = nuke && !nuke.detonated && simTime >= nuke.t0;
  hudEls.nuke.classList.toggle('on', !!warn);
  if (warn) hudEls.nukeCount.textContent = String(Math.max(1, Math.ceil(nuke.t0 + 3 - simTime)));
  const secs = 768 + Math.floor(simTime);
  hudEls.clock.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  updateSelectionPanel();
  drawMinimap();
}

// ---------------------------------------------------------------------------
// Shots
// ---------------------------------------------------------------------------
const SHOTS = {
  overview: { kind: 'battle', t: 6.4, target: [0, 0, 4], dist: 318, pitch: 58, yaw: 0, fov: 30, sun: [0, 0, 128], tilt: [0.5, 0.26, 2.2, 2.0], sel: false },
  battle: { kind: 'battle', t: 4.6, target: [5, 1, 51], dist: 70, pitch: 50, yaw: -8, fov: 30, sun: [5, 51, 40], tilt: [0.52, 0.2, 2.6, 2.6], sel: true },
  nuke: { kind: 'battle', t: 8.9, target: [0, 1, 53], dist: 92, pitch: 46, yaw: 10, fov: 30, sun: [0, 52, 55], tilt: [0.5, 0.22, 2.4, 2.4], sel: false },
  stress: { kind: 'stress', t: 4.2, target: [0, 1, 4], dist: 165, pitch: 55, yaw: 0, fov: 30, sun: [0, 0, 70], tilt: [0.5, 0.24, 2.2, 2.0], sel: false },
  video: { kind: 'battle', t: 0, target: [4, 1, 51], dist: 78, pitch: 50, yaw: -16, fov: 30, sun: [4, 51, 46], tilt: [0.52, 0.22, 2.4, 2.4], sel: true },
};
const shot = SHOTS[SHOT] || SHOTS.battle;
let camState = { ...shot };
function placeCamera(c, shake = 0) {
  const p = THREE.MathUtils.degToRad(c.pitch), y = THREE.MathUtils.degToRad(c.yaw);
  const [tx, ty, tz] = c.target;
  camera.fov = c.fov; camera.aspect = W / H;
  camera.position.set(tx + Math.sin(y) * Math.cos(p) * c.dist + rr(-1, 1) * shake, ty + Math.sin(p) * c.dist + rr(-1, 1) * shake, tz + Math.cos(y) * Math.cos(p) * c.dist);
  camera.lookAt(tx, ty, tz);
  camera.updateProjectionMatrix();
}
setupBattle(shot.kind);
if (shot.kind === 'battle') placeNuke(-3, 55, 5.6);
showSelection = shot.sel;
setSunArea(shot.sun[0], shot.sun[1], shot.sun[2]);
setTilt(...shot.tilt);
placeCamera(shot);

function animateScene() {
  tower.beacon.rotation.y = simTime * 1.5;
  tower.beacon.position.y = 10.25 + Math.sin(simTime * 2) * 0.2;
  for (const c of crystals) c.g.rotation.y = simTime * 0.4 + c.x;
}
function frame() {
  drawProjectiles();
  updateNuke();
  drawUnits();
  animateScene();
  updatePools(0); // flush pools after this frame's additions
  renderer.info.reset();
  composer.render();
  updateHUD();
}
const DT = 1 / 30;
function advance(seconds) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) stepSim(DT);
}

window.ZC = {
  ready: false,
  stats: null,
  // video: advance one frame and move the camera along a slow dolly
  videoFrame(i, total) {
    advance(DT);
    const k = i / total;
    const c = { ...shot, yaw: -16 + 30 * k, dist: 78 - 10 * k, target: [4 + 3 * k, 1, 51] };
    let shake = 0;
    if (nuke && nuke.detonated) { const t = simTime - nuke.tDet; shake = Math.max(0, 0.9 - t) * 1.4; }
    placeCamera(c, shake);
    frame();
  },
  info() {
    const r = renderer.info.render;
    return { calls: r.calls, triangles: r.triangles, units: units.filter((u) => u.alive).length, time: simTime };
  },
};

advance(shot.t);
frame();
frame();
window.ZC.stats = window.ZC.info();
window.ZC.ready = true;
console.log('ZC ready', JSON.stringify(window.ZC.stats));
