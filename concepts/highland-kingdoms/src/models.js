// Every shape in the concept, built in code from primitives. Each model is one merged
// BufferGeometry with three extra vertex attributes:
//   color     the part's own color
//   teamMask  1 where the instance's team color replaces the part color (cloth, roofs, rims)
//   glow      emissive strength for arcane magic (0 almost everywhere)
// Units face +X in model space.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE as P } from './data.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

export class Builder {
  constructor() { this.parts = []; }
  add(geom, color, { pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], team = 0, glow = 0, jitter = 0 } = {}) {
    let g = geom.index ? geom.toNonIndexed() : geom.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    _m.compose(_p.set(...pos), _q.setFromEuler(_e.set(...rot)), _s.set(...scale));
    g.applyMatrix4(_m);
    const n = g.attributes.position.count;
    const c = new THREE.Color(color);
    const col = new Float32Array(n * 3), tm = new Float32Array(n), gl = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const j = jitter ? 1 + (Math.sin(i * 12.9898) * 43758.5453 % 1) * jitter : 1;
      col[i * 3] = c.r * j; col[i * 3 + 1] = c.g * j; col[i * 3 + 2] = c.b * j;
      tm[i] = team; gl[i] = glow;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('teamMask', new THREE.BufferAttribute(tm, 1));
    g.setAttribute('glow', new THREE.BufferAttribute(gl, 1));
    this.parts.push(g);
    return this;
  }
  /** Add another builder's parts transformed by a matrix. */
  addBuilder(b, matrix) {
    for (const g of b.parts) this.parts.push(g.clone().applyMatrix4(matrix));
    return this;
  }
  build() {
    const g = mergeGeometries(this.parts, false);
    g.computeBoundingSphere();
    return g;
  }
}

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, s = 8) => new THREE.CylinderGeometry(rt, rb, h, s);
const cone = (r, h, s = 8) => new THREE.ConeGeometry(r, h, s);
const sph = (r, d = 1) => new THREE.IcosahedronGeometry(r, d);

// ---- miniature base shared by every unit: dark wood disc with a team-colored rim ----
function base(b, r = 0.56) {
  b.add(cyl(r, r + 0.04, 0.14, 14), P.woodDark, { pos: [0, 0.07, 0] });
  b.add(cyl(r + 0.07, r + 0.09, 0.08, 14), 0xffffff, { pos: [0, 0.04, 0], team: 1 });
}

// A bow: an arc of a torus in the XY plane bulging toward +X, with a string.
function bow(b, { radius, arc, tube = 0.06, color = 0x9a7650, glow = 0, pos = [0, 0, 0], yaw = 0 }) {
  const t = new THREE.TorusGeometry(radius, tube, 4, 14, arc);
  t.rotateZ(-arc / 2);
  t.translate(-radius * Math.cos(arc / 2), 0, 0);
  t.rotateY(yaw);
  b.add(t, color, { pos, glow });
  const half = radius * Math.sin(arc / 2);
  b.add(cyl(0.018, 0.018, half * 2, 3), glow ? 0xe8fff6 : 0xd8d0bc, { pos: [pos[0] - 0.02, pos[1], pos[2]], glow: glow * 0.6 });
}

function body(b, { h = 1.0, r = 0.3, tunic = true, hood = 'hood', skin = P.skin, scale = 1, robe = false }) {
  const y0 = 0.14;
  // legs
  if (!robe) {
    b.add(box(0.14, 0.5, 0.14), P.leatherDark, { pos: [0, y0 + 0.25, 0.12] });
    b.add(box(0.14, 0.5, 0.14), P.leatherDark, { pos: [0, y0 + 0.25, -0.12] });
  }
  const ty = robe ? y0 + 0.55 : y0 + 0.5 + h * 0.35;
  if (robe) b.add(cyl(r * 0.75, r * 1.45, 1.1, 8), 0xffffff, { pos: [0, ty, 0], team: 1 });
  else b.add(cyl(r * 0.8, r * 1.05, h * 0.7, 8), 0xffffff, { pos: [0, ty, 0], team: 1 });
  // belt
  b.add(cyl(r * 0.95, r * 0.95, 0.08, 8), P.leather, { pos: [0, robe ? y0 + 0.62 : ty - h * 0.18, 0] });
  // shoulders / cloak in dark linen so the team color reads as a tabard
  const sy = robe ? y0 + 1.12 : ty + h * 0.33;
  b.add(cyl(r * 0.7, r * 0.95, 0.22, 8), P.leatherDark, { pos: [0, sy, 0] });
  b.add(sph(0.2, 1), skin, { pos: [0.02, sy + 0.27, 0] });
  if (hood === 'hood') b.add(cone(0.26, 0.5, 7), P.leatherDark, { pos: [-0.04, sy + 0.38, 0], rot: [0, 0, 0.25] });
  if (hood === 'cap') b.add(sph(0.22, 1), P.leather, { pos: [-0.01, sy + 0.34, 0], scale: [1, 0.55, 1] });
  if (hood === 'kettle') {
    b.add(cyl(0.36, 0.38, 0.05, 10), P.iron, { pos: [0, sy + 0.37, 0] });
    b.add(sph(0.2, 1), P.iron, { pos: [0, sy + 0.4, 0], scale: [1, 0.7, 1] });
  }
  if (hood === 'arcane') {
    b.add(cone(0.27, 0.75, 7), 0xffffff, { pos: [-0.06, sy + 0.5, 0], rot: [0, 0, 0.3], team: 1 });
    b.add(cyl(0.3, 0.3, 0.06, 8), P.leatherDark, { pos: [0, sy + 0.22, 0] });
  }
  return sy;
}

export function slinger() {
  const b = new Builder();
  base(b, 0.5);
  const sy = body(b, { h: 0.85, r: 0.27, hood: 'cap' });
  // sling arm raised behind the head, strap and stone
  b.add(box(0.1, 0.5, 0.1), P.skin, { pos: [-0.05, sy + 0.25, -0.26], rot: [0.5, 0, 0.6] });
  b.add(cyl(0.012, 0.012, 0.55, 3), P.linen, { pos: [-0.3, sy + 0.55, -0.32], rot: [0, 0, 1.0] });
  b.add(sph(0.07, 0), P.stoneLight, { pos: [-0.5, sy + 0.42, -0.32] });
  // stone pouch
  b.add(sph(0.13, 0), P.leather, { pos: [0.05, sy - 0.45, 0.28] });
  return b.build();
}

export function shortbow() {
  const b = new Builder();
  base(b);
  const sy = body(b, { h: 1.0, r: 0.29, hood: 'hood' });
  bow(b, { radius: 0.5, arc: 2.1, pos: [0.42, sy - 0.05, 0.22] });
  b.add(box(0.1, 0.4, 0.1), P.skin, { pos: [0.24, sy - 0.05, 0.22], rot: [0, 0, 1.3] });
  // quiver on the back with fletchings
  b.add(cyl(0.09, 0.08, 0.6, 6), P.leather, { pos: [-0.27, sy - 0.05, -0.05], rot: [0.25, 0, -0.3] });
  b.add(cone(0.1, 0.16, 5), P.linen, { pos: [-0.36, sy + 0.3, -0.12], rot: [0.25, 0, -0.3] });
  return b.build();
}

export function longbow() {
  const b = new Builder();
  base(b, 0.6);
  const sy = body(b, { h: 1.25, r: 0.31, hood: 'kettle' });
  // the bow is taller than the archer: the tier reads from the silhouette
  bow(b, { radius: 1.4, arc: 1.25, tube: 0.07, color: 0x8a6440, pos: [0.4, sy - 0.15, 0.24] });
  b.add(box(0.1, 0.42, 0.1), P.skin, { pos: [0.22, sy - 0.12, 0.24], rot: [0, 0, 1.3] });
  b.add(cyl(0.1, 0.09, 0.75, 6), P.leather, { pos: [-0.29, sy - 0.05, -0.05], rot: [0.25, 0, -0.3] });
  b.add(cone(0.11, 0.18, 5), P.linen, { pos: [-0.4, sy + 0.38, -0.13], rot: [0.25, 0, -0.3] });
  return b.build();
}

export function arcane() {
  const b = new Builder();
  base(b, 0.6);
  const sy = body(b, { h: 1.1, r: 0.32, hood: 'arcane', robe: true });
  // a bow of pale wood whose limbs carry glowing runes, with a floating crystal
  bow(b, { radius: 0.75, arc: 1.9, tube: 0.05, color: 0x4f5a58, glow: 0.9, pos: [0.44, sy - 0.1, 0.24] });
  b.add(box(0.1, 0.4, 0.1), P.skin, { pos: [0.24, sy - 0.1, 0.24], rot: [0, 0, 1.3] });
  b.add(new THREE.OctahedronGeometry(0.13, 0), 0xc8fff0, { pos: [0.1, sy + 0.95, 0.0], scale: [0.7, 1.3, 0.7], glow: 1.4 });
  return b.build();
}

export function ballista() {
  const b = new Builder();
  // wide wooden base so it reads as a different class from above
  b.add(new THREE.CylinderGeometry(1.45, 1.5, 0.14, 18), P.woodDark, { pos: [0, 0.07, 0] });
  b.add(new THREE.CylinderGeometry(1.55, 1.58, 0.08, 18), 0xffffff, { pos: [0, 0.04, 0], team: 1 });
  // chassis and wheels
  b.add(box(2.4, 0.28, 1.0), P.wood, { pos: [0, 0.62, 0] });
  for (const [x, z] of [[-0.8, 0.62], [0.8, 0.62], [-0.8, -0.62], [0.8, -0.62]]) {
    b.add(cyl(0.38, 0.38, 0.14, 10), P.woodDark, { pos: [x, 0.52, z], rot: [Math.PI / 2, 0, 0] });
    b.add(cyl(0.12, 0.12, 0.18, 6), P.iron, { pos: [x, 0.52, z], rot: [Math.PI / 2, 0, 0] });
  }
  // stock, bolt rail and the horizontal bow
  b.add(box(2.1, 0.16, 0.22), P.woodLight, { pos: [0.1, 1.0, 0], rot: [0, 0, 0.08] });
  b.add(box(0.3, 0.42, 0.3), P.wood, { pos: [-0.2, 0.86, 0] });
  const arms = new THREE.TorusGeometry(1.2, 0.07, 4, 16, 1.7);
  arms.rotateZ(-0.85); arms.translate(-1.2 * Math.cos(0.85), 0, 0); arms.rotateX(Math.PI / 2);
  b.add(arms, 0x6b4a2e, { pos: [0.9, 1.08, 0] });
  b.add(cyl(0.015, 0.015, 2.0, 3), 0xd8d0bc, { pos: [0.35, 1.08, 0], rot: [Math.PI / 2, 0, 0] });
  b.add(box(1.7, 0.06, 0.06), P.woodLight, { pos: [0.5, 1.13, 0] });
  b.add(cone(0.08, 0.25, 4), P.iron, { pos: [1.45, 1.13, 0], rot: [0, 0, -Math.PI / 2] });
  // team-colored mantlet shield and a pennant
  b.add(box(0.12, 0.7, 1.15), 0xffffff, { pos: [-1.0, 1.05, 0], team: 1 });
  b.add(box(0.14, 0.12, 1.2), P.woodDark, { pos: [-1.0, 1.43, 0] });
  b.add(cyl(0.03, 0.03, 1.5, 4), P.woodDark, { pos: [-1.1, 1.75, 0.5] });
  b.add(box(0.5, 0.3, 0.02), 0xffffff, { pos: [-0.85, 2.3, 0.5], team: 1 });
  return b.build();
}

export function keep() {
  const b = new Builder();
  // team-colored plinth ring, stone footing
  b.add(cyl(3.2, 3.3, 0.18, 20), 0xffffff, { pos: [0, 0.09, 0], team: 1 });
  b.add(cyl(2.95, 3.1, 0.6, 10), P.stoneDark, { pos: [0, 0.4, 0] });
  // round tower with a slight taper, a ring course and crenellations
  b.add(cyl(1.75, 2.05, 5.0, 10), P.stone, { pos: [0, 3.1, 0], jitter: 0.08 });
  b.add(cyl(2.12, 2.12, 0.25, 10), P.stoneDark, { pos: [0, 2.0, 0] });
  b.add(cyl(2.05, 1.8, 0.5, 10), P.stoneDark, { pos: [0, 5.75, 0] });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    b.add(box(0.55, 0.55, 0.4), P.stone, { pos: [Math.cos(a) * 1.85, 6.25, Math.sin(a) * 1.85], rot: [0, -a, 0] });
  }
  // team-colored conical roof: the strongest owner cue from above
  b.add(cone(2.0, 2.6, 10), 0xffffff, { pos: [0, 7.5, 0], team: 1 });
  b.add(cyl(0.06, 0.06, 1.6, 4), P.woodDark, { pos: [0, 9.3, 0] });
  b.add(box(1.0, 0.55, 0.03), 0xffffff, { pos: [0.52, 9.75, 0], team: 1 });
  // door and arrow slits
  b.add(box(0.2, 1.2, 0.8), P.woodDark, { pos: [1.98, 1.25, 0] });
  for (const a of [0.8, 2.4, 4.0, 5.4]) b.add(box(0.12, 0.55, 0.14), 0x1d1712, { pos: [Math.cos(a) * 1.86, 3.8, Math.sin(a) * 1.86], rot: [0, -a, 0] });
  // a banner hanging on the wall
  b.add(box(0.06, 1.5, 0.75), 0xffffff, { pos: [-1.92, 3.6, 0], team: 1 });
  return b.build();
}

// ---- static scenery (no team color) ----
export function conifer(b, x, y, z, h, rng) {
  const c = P.conifer[Math.floor(rng() * P.conifer.length)];
  b.add(cyl(0.18, 0.25, h * 0.3, 5), P.trunk, { pos: [x, y + h * 0.15, z] });
  for (let i = 0; i < 3; i++) {
    const r = h * (0.32 - i * 0.07), hh = h * (0.42 - i * 0.06);
    b.add(cone(r, hh, 7), c, { pos: [x, y + h * (0.3 + i * 0.22) + hh / 2, z], rot: [0, rng() * 3, 0], jitter: 0.1 });
  }
}
export function roundTree(b, x, y, z, h, rng) {
  const c = P.foliage[Math.floor(rng() * P.foliage.length)];
  b.add(cyl(0.18, 0.28, h * 0.5, 5), P.trunk, { pos: [x, y + h * 0.25, z] });
  b.add(sph(h * 0.32, 0), c, { pos: [x, y + h * 0.68, z], rot: [rng() * 3, rng() * 3, 0], scale: [1, 0.85, 1], jitter: 0.12 });
  b.add(sph(h * 0.22, 0), c, { pos: [x + h * 0.18, y + h * 0.55, z + h * 0.1], rot: [rng() * 3, rng() * 3, 0], jitter: 0.12 });
}
export function bush(b, x, y, z, s, rng) {
  const c = P.foliage[Math.floor(rng() * P.foliage.length)];
  b.add(sph(s, 0), c, { pos: [x, y + s * 0.5, z], rot: [rng() * 3, rng() * 3, 0], scale: [1.2, 0.7, 1], jitter: 0.12 });
}
export function rock(b, x, y, z, s, rng, color = P.stoneDark) {
  b.add(new THREE.DodecahedronGeometry(s, 0), color, { pos: [x, y + s * 0.3, z], rot: [rng() * 3, rng() * 3, rng() * 3], scale: [1.2, 0.6, 1], jitter: 0.1 });
}
export function column(b, x, y, z, h, rng, fallen = false) {
  if (fallen) {
    const a = rng() * 3;
    b.add(cyl(0.55, 0.55, h, 8), P.stoneLight, { pos: [x, y + 0.5, z], rot: [Math.PI / 2, a, 0], jitter: 0.06 });
    return;
  }
  b.add(box(1.5, 0.35, 1.5), P.stoneDark, { pos: [x, y + 0.17, z] });
  b.add(cyl(0.55, 0.6, h, 8), P.stoneLight, { pos: [x, y + 0.35 + h / 2, z], jitter: 0.06 });
  b.add(cyl(0.5, 0.55, 0.2, 8), P.stone, { pos: [x, y + 0.35 + h + 0.05, z], rot: [0.12, 0, 0.1] });
}
export function wall(b, x, y, z, len, h, rot, rng) {
  // a broken low wall made of irregular blocks
  const n = Math.max(2, Math.round(len / 1.1));
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1) - 0.5) * len;
    const hh = h * (0.4 + rng() * 0.6) * (1 - Math.abs(t / len) * 0.6);
    const cx = x + Math.cos(rot) * t, cz = z - Math.sin(rot) * t;
    b.add(box(1.1, hh, 0.8), rng() < 0.5 ? P.stone : P.stoneLight, { pos: [cx, y + hh / 2, cz], rot: [0, rot + (rng() - 0.5) * 0.1, 0], jitter: 0.08 });
  }
}
export function menhir(b, x, y, z, h, a, rng) {
  // a rough, slightly tapered standing stone
  const g = new THREE.CylinderGeometry(0.55, 0.8, h, 5, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { p.setX(i, p.getX(i) * (0.9 + rng() * 0.25)); p.setZ(i, p.getZ(i) * (0.9 + rng() * 0.25)); }
  b.add(g, rng() < 0.5 ? P.stone : P.stoneLight, { pos: [x, y + h / 2 - 0.2, z], rot: [(rng() - 0.5) * 0.1, -a + rng(), (rng() - 0.5) * 0.08], scale: [1.35, 1, 0.85], jitter: 0.1 });
  b.add(new THREE.DodecahedronGeometry(0.55, 0), P.moss, { pos: [x, y + 0.15, z], scale: [1.6, 0.4, 1.3] });
}
export function crate(b, x, y, z, s, rot) {
  b.add(box(s, s, s), P.woodLight, { pos: [x, y + s / 2, z], rot: [0, rot, 0] });
  b.add(box(s * 1.02, s * 0.12, s * 1.02), P.woodDark, { pos: [x, y + s * 0.9, z], rot: [0, rot, 0] });
  b.add(box(s * 1.02, s * 0.12, s * 1.02), P.woodDark, { pos: [x, y + s * 0.1, z], rot: [0, rot, 0] });
}
export function barrel(b, x, y, z, s) {
  b.add(cyl(s * 0.42, s * 0.42, s, 9), P.wood, { pos: [x, y + s / 2, z] });
  b.add(cyl(s * 0.47, s * 0.47, s * 0.08, 9), P.iron, { pos: [x, y + s * 0.25, z] });
  b.add(cyl(s * 0.47, s * 0.47, s * 0.08, 9), P.iron, { pos: [x, y + s * 0.75, z] });
}
export function logPile(b, x, y, z, rot) {
  for (let r = 0; r < 3; r++) for (let i = 0; i < 3 - r; i++) {
    const off = (i - (2 - r) / 2) * 0.62;
    b.add(cyl(0.3, 0.3, 3, 7), P.trunk, { pos: [x + Math.sin(rot) * off, y + 0.3 + r * 0.52, z + Math.cos(rot) * off], rot: [Math.PI / 2, rot, 0] });
  }
}
export function target(b, x, y, z, rot) {
  // archery butt on a wooden stand: says "archers train here"
  b.add(box(0.15, 1.6, 0.15), P.woodDark, { pos: [x - Math.sin(rot) * 0.6, y + 0.8, z - Math.cos(rot) * 0.6], rot: [0, rot, 0] });
  b.add(box(0.15, 1.6, 0.15), P.woodDark, { pos: [x + Math.sin(rot) * 0.6, y + 0.8, z + Math.cos(rot) * 0.6], rot: [0, rot, 0] });
  b.add(cyl(0.8, 0.8, 0.3, 14), 0xb9a77a, { pos: [x, y + 1.4, z], rot: [0, rot, Math.PI / 2] });
  b.add(cyl(0.45, 0.45, 0.32, 14), 0x7b4a3a, { pos: [x, y + 1.4, z], rot: [0, rot, Math.PI / 2] });
  b.add(cyl(0.16, 0.16, 0.34, 10), 0xd8cfb4, { pos: [x, y + 1.4, z], rot: [0, rot, Math.PI / 2] });
}
export function workbench(b, x, y, z, rot) {
  b.add(box(3, 0.2, 1.2), P.woodLight, { pos: [x, y + 1.0, z], rot: [0, rot, 0] });
  for (const [dx, dz] of [[-1.3, -0.45], [1.3, -0.45], [-1.3, 0.45], [1.3, 0.45]]) {
    const c = Math.cos(rot), s = Math.sin(rot);
    b.add(box(0.16, 1.0, 0.16), P.woodDark, { pos: [x + dx * c + dz * s, y + 0.5, z - dx * s + dz * c] });
  }
  b.add(box(1.4, 0.06, 0.06), 0x6b4a2e, { pos: [x, y + 1.15, z], rot: [0, rot + 0.2, 0] });
}
export function fencePost(b, x, y, z, rng) {
  b.add(box(0.22, 1.1 + rng() * 0.2, 0.22), P.woodDark, { pos: [x, y + 0.55, z], rot: [0, rng(), (rng() - 0.5) * 0.1] });
}
export function rail(b, x0, z0, x1, z1, y) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  b.add(box(len, 0.12, 0.1), P.wood, { pos: [(x0 + x1) / 2, y, (z0 + z1) / 2], rot: [0, -Math.atan2(z1 - z0, x1 - x0), 0] });
}
export function frame(b, x, y, z, rot) {
  // A-frame hoist for the workshop
  const c = Math.cos(rot), s = Math.sin(rot);
  for (const side of [-1, 1]) {
    b.add(box(0.18, 3.6, 0.18), P.wood, { pos: [x + side * 1.2 * c, y + 1.7, z - side * 1.2 * s], rot: [0, rot, side * 0.18] });
  }
  b.add(box(2.8, 0.18, 0.18), P.wood, { pos: [x, y + 3.45, z], rot: [0, rot, 0] });
  b.add(cyl(0.02, 0.02, 1.4, 3), P.linen, { pos: [x, y + 2.7, z] });
  b.add(box(0.5, 0.5, 0.5), P.woodLight, { pos: [x, y + 1.8, z], rot: [0, rot + 0.4, 0] });
}
export function banner(b, x, y, z, color, h = 3.2, torn = false) {
  b.add(cyl(0.06, 0.07, h, 5), P.woodDark, { pos: [x, y + h / 2, z] });
  if (torn) b.add(box(0.75, 0.9, 0.03), color, { pos: [x + 0.4, y + h - 0.9, z], rot: [0, 0, 0.5] });
  else b.add(box(0.95, 1.3, 0.03), color, { pos: [x + 0.5, y + h - 0.75, z] });
}
export function rubbleKeep(b, x, y, z, rng, teamColor) {
  b.add(cyl(2.95, 3.1, 0.6, 10), P.stoneDark, { pos: [x, y + 0.3, z] });
  b.add(cyl(1.9, 2.05, 1.6, 10, 1, true), P.stone, { pos: [x, y + 1.3, z] });
  for (let i = 0; i < 14; i++) {
    const a = rng() * 6.28, r = 2 + rng() * 2.5;
    b.add(box(0.5 + rng() * 0.6, 0.4 + rng() * 0.4, 0.5 + rng() * 0.5), rng() < 0.5 ? P.stone : P.stoneDark,
      { pos: [x + Math.cos(a) * r, y + 0.2, z + Math.sin(a) * r], rot: [rng(), rng() * 3, rng()] });
  }
  // the fallen roof, faded from weather
  b.add(cone(2.0, 2.6, 10), new THREE.Color(teamColor).lerp(new THREE.Color(P.stoneDark), 0.55), { pos: [x + 2.6, y + 0.9, z + 1.2], rot: [1.25, 0.6, 0.3] });
}
