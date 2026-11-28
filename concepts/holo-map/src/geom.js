// Low-poly geometry for units and structures, built in code (no model files).
// Every piece is split into a "hull" part (gunmetal) and a "paint" part (team color),
// so each unit type renders as two instanced meshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function prep(g) {
  let out = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(out.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') out.deleteAttribute(name);
  }
  if (!out.attributes.uv) {
    out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
  }
  out.computeVertexNormals();
  return out;
}

function merge(list) {
  return mergeGeometries(list.map(prep), false);
}

// Polygon (in a plane, +x forward) extruded upward with a small chamfer that catches rim light.
function prism(points, height, y0 = 0, bevel = 0.05) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, height - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 1,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0 + bevel, 0);
  return g;
}

function ngon(n, r, rot = 0, sx = 1, sy = 1) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    pts.push([Math.cos(a) * r * sx, Math.sin(a) * r * sy]);
  }
  return pts;
}

function box(w, h, d, x, y, z) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

function barrel(len, rad, x, y, z, seg = 6) {
  const g = new THREE.CylinderGeometry(rad, rad, len, seg);
  g.rotateZ(-Math.PI / 2);
  g.translate(x + len / 2, y, z);
  return g;
}

export function unitGeometries() {
  const T = [];

  // Trooper: short faceted puck, domed team cap, stub barrel.
  T.push({
    hull: merge([
      prism(ngon(8, 0.5, Math.PI / 8), 0.32, 0, 0.05),
      barrel(0.42, 0.07, 0.25, 0.28, 0.12),
      box(0.22, 0.18, 0.4, -0.38, 0.22, 0),
    ]),
    paint: merge([prism(ngon(8, 0.36, Math.PI / 8), 0.14, 0.32, 0.04), (() => {
      const g = new THREE.ConeGeometry(0.26, 0.12, 8);
      g.rotateY(Math.PI / 8);
      g.translate(0, 0.52, 0);
      return g;
    })()]),
  });

  // Raider: low arrowhead wedge with a notched tail.
  const arrow = [[0.78, 0], [-0.55, 0.52], [-0.28, 0], [-0.55, -0.52]];
  const arrowTop = [[0.6, 0], [-0.42, 0.38], [-0.2, 0], [-0.42, -0.38]];
  T.push({
    hull: merge([
      prism(arrow, 0.24, 0, 0.04),
      barrel(0.35, 0.05, 0.1, 0.2, 0.16),
      barrel(0.35, 0.05, 0.1, 0.2, -0.16),
    ]),
    paint: merge([prism(arrowTop, 0.1, 0.24, 0.03)]),
  });

  // Brute: heavy block with cut corners and a dark square inset on top.
  const cut = (s, c) => [[s, s - c], [s - c, s], [-s + c, s], [-s, s - c], [-s, -s + c], [-s + c, -s], [s - c, -s], [s, -s + c]];
  T.push({
    hull: merge([
      prism(cut(0.75, 0.22), 0.5, 0, 0.06),
      prism(cut(0.26, 0.06), 0.1, 0.62, 0.02),
      barrel(0.6, 0.11, 0.35, 0.42, 0.42, 6),
      box(0.3, 0.3, 0.3, 0.3, 0.42, 0.42),
    ]),
    paint: merge([prism(cut(0.6, 0.18), 0.14, 0.5, 0.04)]),
  });

  // Sniper: tallest piece, a slim spike with a long thin barrel.
  T.push({
    hull: merge([
      prism([[0.55, 0], [0, 0.32], [-0.55, 0], [0, -0.32]], 0.35, 0, 0.04),
      barrel(1.5, 0.035, 0.1, 0.55, 0, 5),
      box(0.18, 0.08, 0.08, 1.45, 0.55, 0),
    ]),
    paint: merge([(() => {
      const g = new THREE.ConeGeometry(0.4, 0.8, 4);
      g.scale(1.35, 1, 0.8);
      g.translate(0, 0.35 + 0.4, 0);
      return g;
    })()]),
  });

  // Howitzer: wide hex hull with treads, separate hex turret and a thick barrel.
  T.push({
    hull: merge([
      prism(ngon(6, 1.1, 0, 1, 0.8), 0.42, 0.12, 0.06),
      box(2.0, 0.34, 0.36, 0, 0.17, 0.82),
      box(2.0, 0.34, 0.36, 0, 0.17, -0.82),
      barrel(1.8, 0.13, 0.25, 0.86, 0, 8),
      box(0.3, 0.3, 0.3, 2.0, 0.86, 0),
    ]),
    paint: merge([prism(ngon(6, 0.62, Math.PI / 6), 0.36, 0.54, 0.05)]),
  });

  // Builder: small pentagon that hovers, with a white ring on top.
  T.push({
    hull: merge([prism(ngon(5, 0.55), 0.22, 0.3, 0.04), (() => {
      const g = new THREE.ConeGeometry(0.35, 0.3, 5);
      g.rotateX(Math.PI);
      g.translate(0, 0.18, 0);
      return g;
    })()]),
    paint: merge([prism(ngon(5, 0.4), 0.1, 0.52, 0.03)]),
  });

  return T;
}

// Flat top silhouettes, used for the bunker roof emblems and the HUD icons.
export const SILHOUETTES = [
  ngon(8, 0.5, Math.PI / 8),
  [[0.78, 0], [-0.55, 0.52], [-0.28, 0], [-0.55, -0.52]],
  [[0.75, 0.53], [0.53, 0.75], [-0.53, 0.75], [-0.75, 0.53], [-0.75, -0.53], [-0.53, -0.75], [0.53, -0.75], [0.75, -0.53]],
  [[0.7, 0], [0, 0.32], [-0.7, 0], [0, -0.32]],
  ngon(6, 0.75, 0),
  ngon(5, 0.55, -Math.PI / 2),
];

export function emblemGeometry(type, scale) {
  const shape = new THREE.Shape(SILHOUETTES[type].map(([x, y]) => new THREE.Vector2(x * scale, y * scale)));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  return g;
}

// Bunker: octagonal low fort with sloped walls. Returns hull, paint, and glow parts.
export function bunkerGeometry() {
  const wall = new THREE.CylinderGeometry(2.25, 2.75, 1.3, 8, 1);
  wall.rotateY(Math.PI / 8);
  wall.translate(0, 0.65 + 0.2, 0);
  const base = new THREE.CylinderGeometry(3.2, 3.35, 0.2, 8, 1);
  base.rotateY(Math.PI / 8);
  base.translate(0, 0.1, 0);
  const parts = [wall, base];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const b = box(0.7, 1.6, 0.9, 0, 0.8, 0);
    b.rotateY(-a);
    b.translate(Math.cos(a) * 2.55, 0.1, Math.sin(a) * 2.55);
    parts.push(b);
  }
  const mast = box(0.12, 1.8, 0.12, 1.3, 2.3, -1.3);
  parts.push(mast);
  const roofInset = new THREE.CylinderGeometry(1.25, 1.25, 0.08, 8);
  roofInset.rotateY(Math.PI / 8);
  roofInset.translate(0, 1.66, 0);
  parts.push(roofInset);

  const roof = new THREE.CylinderGeometry(2.05, 2.25, 0.16, 8);
  roof.rotateY(Math.PI / 8);
  roof.translate(0, 1.58, 0);
  const roofInner = new THREE.CylinderGeometry(1.15, 1.15, 0.04, 8);
  roofInner.rotateY(Math.PI / 8);
  roofInner.translate(0, 1.7, 0);

  // Glowing gun slits around the walls.
  const slits = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const s = box(0.9, 0.09, 0.05, 0, 0, 0);
    s.rotateY(-a + Math.PI / 2);
    s.translate(Math.cos(a) * 2.5, 1.05, Math.sin(a) * 2.5);
    slits.push(s);
  }
  return { hull: merge(parts), paint: merge([roof]), glow: merge(slits), inset: prep(roofInner) };
}

// Center watchtower: a tapered four-legged mast with a beacon pod.
export function watchtowerGeometry() {
  const parts = [];
  const plat = new THREE.CylinderGeometry(3.4, 3.8, 0.5, 6);
  plat.translate(0, 0.25, 0);
  parts.push(plat);
  const plat2 = new THREE.CylinderGeometry(2.4, 2.8, 0.4, 6);
  plat2.translate(0, 0.7, 0);
  parts.push(plat2);
  const H = 8.5;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const x0 = Math.cos(a) * 2.0, z0 = Math.sin(a) * 2.0;
    const x1 = Math.cos(a) * 0.55, z1 = Math.sin(a) * 0.55;
    const len = Math.hypot(x1 - x0, H, z1 - z0);
    const leg = new THREE.BoxGeometry(0.22, len, 0.22);
    const dir = new THREE.Vector3(x1 - x0, H, z1 - z0).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    leg.applyQuaternion(q);
    leg.translate((x0 + x1) / 2, 0.9 + H / 2, (z0 + z1) / 2);
    parts.push(leg);
  }
  for (const h of [3.2, 6.0]) {
    const t = h / H;
    const r = 2.0 + (0.55 - 2.0) * t;
    const ring = new THREE.CylinderGeometry(r * 1.42, r * 1.42, 0.16, 4, 1, true);
    ring.rotateY(Math.PI / 4);
    ring.translate(0, 0.9 + h, 0);
    parts.push(ring);
  }
  const pod = new THREE.CylinderGeometry(0.9, 0.6, 0.9, 6);
  pod.translate(0, 0.9 + H + 0.3, 0);
  parts.push(pod);
  const spike = new THREE.ConeGeometry(0.15, 2.0, 4);
  spike.translate(0, 0.9 + H + 1.75, 0);
  parts.push(spike);
  return { hull: merge(parts), beaconY: 0.9 + H + 0.35 };
}

export function crystalGeometry() {
  const a = new THREE.OctahedronGeometry(0.55, 0);
  a.scale(0.8, 1.7, 0.8);
  const b = new THREE.OctahedronGeometry(0.35, 0);
  b.scale(0.8, 1.6, 0.8);
  b.rotateZ(0.5);
  b.translate(0.45, -0.25, 0.1);
  const c = new THREE.OctahedronGeometry(0.3, 0);
  c.scale(0.8, 1.5, 0.8);
  c.rotateZ(-0.6);
  c.translate(-0.4, -0.3, -0.15);
  return merge([a, b, c]);
}

export function shardGeometry() {
  const g = new THREE.TetrahedronGeometry(0.22, 0);
  g.scale(1, 0.6, 1.6);
  return prep(g);
}
