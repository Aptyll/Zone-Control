// Low-poly pieces generated in code. No model files.
// Local space: +x is the facing direction, +y is up, the footprint lies on the XZ plane.
// Every vertex carries a "paint" value that the piece shader turns into a color:
//   0 team color (top faces stay at 85 to 100% of the flat team color, sides fall to ~42%)
//   1 black marking   2 white emblem   3 light team edge (bevel)   4 dark team inset
//   5 neutral stone (watchtower, rocks)

import * as THREE from 'three';

export const PAINT = { TEAM: 0, MARK: 1, WHITE: 2, EDGE: 3, INSET: 4, STONE: 5 };

class Builder {
  constructor() {
    this.pos = [];
    this.paint = [];
  }
  // Emit one triangle and orient it so its normal points along `out`.
  tri(a, b, c, paint, out) {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) [b, c] = [c, b];
    this.pos.push(...a, ...b, ...c);
    this.paint.push(paint, paint, paint);
  }
  quad(a, b, c, d, paint, out) {
    this.tri(a, b, c, paint, out);
    this.tri(a, c, d, paint, out);
  }
  // opts.outline: add an inverted shell (part 1) that the piece shader pushes out a fixed number of
  //   pixels on screen, giving every piece a crisp team-color rim (the neon concept's silhouettes,
  //   kept thin). opts.shadow: add a copy (part 2) that the shader flattens onto the ground along the
  //   key light, so units cast real-shaped shadows in the same draw call.
  // opts.ymid: height of the point the outline is pushed away from.
  geometry(opts = {}) {
    const pos = this.pos.slice(), paint = this.paint.slice();
    const part = new Array(pos.length / 3).fill(0);
    const ntri = this.pos.length / 9;
    const v = (t, k) => [this.pos[t * 9 + k * 3], this.pos[t * 9 + k * 3 + 1], this.pos[t * 9 + k * 3 + 2]];
    if (opts.outline) {
      for (let t = 0; t < ntri; t++) {
        pos.push(...v(t, 0), ...v(t, 2), ...v(t, 1));
        paint.push(0, 0, 0); part.push(1, 1, 1);
      }
      if (opts.cap !== false) {
        // Bottom cap of the convex hull, facing up, so the rim also closes along the piece's base.
        const hull = convexHull(this.pos.reduce((a, _, i) => (i % 3 === 0 ? (a.push([this.pos[i], this.pos[i + 2]]), a) : a), []));
        const y = 0.03;
        for (let i = 1; i + 1 < hull.length; i++) {
          const a = [hull[0][0], y, hull[0][1]], b = [hull[i][0], y, hull[i][1]], c = [hull[i + 1][0], y, hull[i + 1][1]];
          const before = pos.length;
          this.triInto(pos, a, b, c, [0, 1, 0]);
          for (let k = before; k < pos.length; k += 3) { paint.push(0); part.push(1); }
        }
      }
    }
    if (opts.shadow) {
      for (let t = 0; t < ntri; t++) {
        pos.push(...v(t, 0), ...v(t, 1), ...v(t, 2), ...v(t, 0), ...v(t, 2), ...v(t, 1));
        paint.push(0, 0, 0, 0, 0, 0); part.push(2, 2, 2, 2, 2, 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('paint', new THREE.Float32BufferAttribute(paint, 1));
    g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
    g.setAttribute('oy', new THREE.Float32BufferAttribute(new Array(part.length).fill(opts.ymid ?? 0.4), 1));
    g.computeVertexNormals(); // non-indexed, so these are flat face normals
    g.computeBoundingSphere();
    return g;
  }
  triInto(arr, a, b, c, out) {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) [b, c] = [c, b];
    arr.push(...a, ...b, ...c);
  }
}

function convexHull(pts) {
  const p = pts.map(([x, z]) => [Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function centroid(poly) {
  let x = 0, z = 0;
  for (const p of poly) { x += p[0]; z += p[1]; }
  return [x / poly.length, z / poly.length];
}

// Extrude a footprint into a faceted solid with an optional bevel and dome.
// opts: y0, h, bevel (height of the sloped rim), inset (how far the top shrinks, 0..1),
//       hf(x,z) height multiplier, dome (extra height at the top centre, convex only),
//       paintTop, paintSide, paintBevel
function prism(b, poly, o) {
  const y0 = o.y0 ?? 0;
  const h = o.h;
  const bevel = o.bevel ?? 0;
  const inset = o.inset ?? 0;
  const hf = o.hf ?? (() => 1);
  const [cx, cz] = centroid(poly);
  const pt = o.paintTop ?? PAINT.TEAM;
  const ps = o.paintSide ?? PAINT.TEAM;
  const pb = o.paintBevel ?? PAINT.EDGE;
  const bot = poly.map(([x, z]) => [x, y0, z]);
  const mid = poly.map(([x, z]) => [x, y0 + (h - bevel) * hf(x, z), z]);
  const top = poly.map(([x, z]) => {
    const tx = cx + (x - cx) * (1 - inset);
    const tz = cz + (z - cz) * (1 - inset);
    return [tx, y0 + h * hf(x, z), tz];
  });
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ex = (poly[i][0] + poly[j][0]) / 2 - cx;
    const ez = (poly[i][1] + poly[j][1]) / 2 - cz;
    const out = [ex, 0, ez];
    if (o.sides !== false) b.quad(bot[i], bot[j], mid[j], mid[i], ps, out);
    if (bevel > 0) b.quad(mid[i], mid[j], top[j], top[i], pb, [ex, 0.6, ez]);
  }
  if (o.dome) {
    const apex = [cx, y0 + h + o.dome, cz];
    for (let i = 0; i < n; i++) b.tri(top[i], top[(i + 1) % n], apex, pt, [0, 1, 0]);
  } else {
    const shape = poly.map(([x, z]) => new THREE.Vector2(x, z));
    const faces = THREE.ShapeUtils.triangulateShape(shape, []);
    for (const [i, j, k] of faces) b.tri(top[i], top[j], top[k], pt, [0, 1, 0]);
  }
}

// A thin flat polygon laid on top of something (markings, emblems).
function decal(b, poly, y, paint, thick = 0.03) {
  prism(b, poly, { y0: y, h: thick, paintTop: paint, paintSide: paint });
}

function box(b, x0, x1, y0, y1, z0, z1, paint) {
  const poly = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  prism(b, poly, { y0, h: y1 - y0, paintTop: paint, paintSide: paint });
}

export function regular(n, r, rot = 0, sx = 1, sz = 1) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    out.push([Math.cos(a) * r * sx, Math.sin(a) * r * sz]);
  }
  return out;
}

// ---------- Footprints (also used for HUD icons, emblems and ground watermarks) ----------

export const FOOTPRINT = {
  trooper: regular(8, 0.5, Math.PI / 8),
  raider: [[0.68, 0], [-0.62, 0.5], [-0.32, 0], [-0.62, -0.5]],
  brute: (() => {
    const s = 0.75, c = 0.25;
    return [[s, s - c], [s - c, s], [-s + c, s], [-s, s - c], [-s, -s + c], [-s + c, -s], [s - c, -s], [s, -s + c]];
  })(),
  sniper: [[0.7, 0], [0, 0.4], [-0.7, 0], [0, -0.4]],
  howitzer: regular(6, 1.1, 0),
  builder: regular(5, 0.6, 0),
};

export const UNIT_KEYS = ['trooper', 'raider', 'brute', 'sniper', 'howitzer'];

// ---------- Unit pieces ----------

const UNIT_OPTS = { outline: true, shadow: true };

export function trooperGeo() {
  const b = new Builder();
  prism(b, FOOTPRINT.trooper, { h: 0.5, bevel: 0.1, inset: 0.16, dome: 0.1 });
  box(b, 0.3, 0.8, 0.36, 0.5, -0.07, 0.07, PAINT.MARK); // rifle
  box(b, -0.52, -0.3, 0.16, 0.44, -0.2, 0.2, PAINT.MARK); // backpack
  decal(b, [[0.08, -0.12], [0.24, 0], [0.08, 0.12]], 0.6, PAINT.EDGE, 0.02); // visor chevron
  return b.geometry({ ...UNIT_OPTS, ymid: 0.3 });
}

export function raiderGeo() {
  const b = new Builder();
  // Low wedge: nose down, tail high, with two jet pods at the tail.
  prism(b, FOOTPRINT.raider, { h: 0.42, bevel: 0.08, inset: 0.14, hf: (x) => 0.45 + 0.55 * (0.68 - x) / 1.3 });
  box(b, -0.7, -0.42, 0.18, 0.4, 0.3, 0.46, PAINT.MARK);
  box(b, -0.7, -0.42, 0.18, 0.4, -0.46, -0.3, PAINT.MARK);
  box(b, 0.2, 0.62, 0.2, 0.3, -0.05, 0.05, PAINT.MARK); // pistol
  return b.geometry({ ...UNIT_OPTS, ymid: 0.25 });
}

export function bruteGeo() {
  const b = new Builder();
  prism(b, FOOTPRINT.brute, { h: 0.8, bevel: 0.14, inset: 0.14 });
  decal(b, regular(4, 0.3, Math.PI / 4), 0.8, PAINT.MARK);
  // Shoulder plates in the light team edge color.
  prism(b, [[0.35, 0.62], [-0.35, 0.62], [-0.3, 0.86], [0.3, 0.86]], { y0: 0.45, h: 0.3, bevel: 0.08, inset: 0.2 });
  prism(b, [[0.35, -0.62], [-0.35, -0.62], [-0.3, -0.86], [0.3, -0.86]], { y0: 0.45, h: 0.3, bevel: 0.08, inset: 0.2 });
  box(b, 0.45, 1.0, 0.5, 0.68, -0.11, 0.11, PAINT.MARK); // launcher
  box(b, 0.9, 1.06, 0.46, 0.72, -0.15, 0.15, PAINT.MARK);
  return b.geometry({ ...UNIT_OPTS, ymid: 0.45 });
}

export function sniperGeo() {
  const b = new Builder();
  prism(b, FOOTPRINT.sniper, { h: 1.0, bevel: 0.28, inset: 0.45 });
  box(b, 0.1, 1.6, 0.78, 0.86, -0.04, 0.04, PAINT.MARK); // long thin barrel
  box(b, 0.35, 0.75, 0.86, 0.98, -0.06, 0.06, PAINT.MARK); // scope
  decal(b, [[-0.1, -0.06], [0.2, -0.06], [0.2, 0.06], [-0.1, 0.06]], 1.0, PAINT.WHITE, 0.02); // cloak stripe
  return b.geometry({ ...UNIT_OPTS, ymid: 0.5 });
}

export function howitzerHullGeo() {
  const b = new Builder();
  prism(b, FOOTPRINT.howitzer, { h: 0.55, bevel: 0.16, inset: 0.12 });
  // Treads as dark slabs on both sides, with wheel hubs.
  box(b, -0.95, 0.95, 0, 0.32, 0.78, 1.08, PAINT.MARK);
  box(b, -0.95, 0.95, 0, 0.32, -1.08, -0.78, PAINT.MARK);
  for (const x of [-0.6, 0, 0.6]) for (const z of [1.08, -1.08]) box(b, x - 0.12, x + 0.12, 0.08, 0.24, z - 0.02, z + 0.02, PAINT.INSET);
  box(b, -0.85, -0.45, 0.55, 0.62, -0.25, 0.25, PAINT.MARK); // engine deck
  return b.geometry({ ...UNIT_OPTS, ymid: 0.4 });
}

export function howitzerTurretGeo() {
  const b = new Builder();
  prism(b, regular(6, 0.62, Math.PI / 6), { y0: 0.55, h: 0.5, bevel: 0.14, inset: 0.18 });
  box(b, 0.3, 1.85, 0.72, 0.92, -0.12, 0.12, PAINT.MARK); // thick barrel
  box(b, 1.6, 1.9, 0.68, 0.96, -0.16, 0.16, PAINT.MARK); // muzzle brake
  decal(b, regular(8, 0.16, 0), 1.05, PAINT.INSET, 0.03); // hatch
  return b.geometry({ ...UNIT_OPTS, cap: false, ymid: 0.8 });
}

export function builderGeo() {
  const b = new Builder();
  prism(b, FOOTPRINT.builder, { y0: 0.3, h: 0.4, bevel: 0.1, inset: 0.18 });
  const outer = regular(16, 0.3), inner = regular(16, 0.2);
  for (let i = 0; i < 16; i++) {
    const j = (i + 1) % 16;
    decal(b, [outer[i], outer[j], inner[j], inner[i]], 0.7, PAINT.WHITE);
  }
  box(b, 0.3, 0.75, 0.42, 0.52, -0.05, 0.05, PAINT.MARK); // tool arm
  return b.geometry({ ...UNIT_OPTS, ymid: 0.5 });
}

// ---------- Structures ----------

// Octagonal low fort, 5 wide, 1.6 high, sloped walls, team roof with a darker inset and a white emblem.
export function bunkerGeo(emblemKey) {
  const b = new Builder();
  const base = regular(8, 2.7, Math.PI / 8);
  const wallTop = regular(8, 2.3, Math.PI / 8);
  // Plinth.
  prism(b, regular(8, 2.95, Math.PI / 8), { h: 0.18, paintTop: PAINT.MARK, paintSide: PAINT.MARK });
  // Sloped walls built as a frustum.
  const y0 = 0.18, y1 = 1.4;
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const out = [(base[i][0] + base[j][0]) / 2, 0.35, (base[i][1] + base[j][1]) / 2];
    b.quad([base[i][0], y0, base[i][1]], [base[j][0], y0, base[j][1]], [wallTop[j][0], y1, wallTop[j][1]], [wallTop[i][0], y1, wallTop[i][1]], PAINT.TEAM, out);
  }
  // Roof rim with a bevel, then the inset.
  prism(b, wallTop, { y0: y1, h: 0.2, bevel: 0.12, inset: 0.08 });
  prism(b, regular(8, 1.75, Math.PI / 8), { y0: y1 + 0.2, h: 0.04, paintTop: PAINT.INSET, paintSide: PAINT.INSET });
  // Gun slits on each wall.
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i + 0.5) * (Math.PI / 4);
    const r = 2.52;
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
    const tx = -Math.sin(a) * 0.38, tz = Math.cos(a) * 0.38;
    const nx = Math.cos(a) * 0.06, nz = Math.sin(a) * 0.06;
    b.quad([cx - tx + nx, 0.9, cz - tz + nz], [cx + tx + nx, 0.9, cz + tz + nz], [cx + tx + nx, 1.02, cz + tz + nz], [cx - tx + nx, 1.02, cz - tz + nz], PAINT.MARK, [Math.cos(a), 0, Math.sin(a)]);
  }
  // White emblem: the shape of the unit this bunker spawns.
  const s = emblemKey === 'brute' ? 1.0 : 1.25;
  const fp = FOOTPRINT[emblemKey].map(([x, z]) => [x * s, z * s]);
  decal(b, fp, y1 + 0.24, PAINT.WHITE, 0.03);
  return b.geometry({ outline: true, ymid: 0.8 });
}

export function watchtowerGeo() {
  const b = new Builder();
  prism(b, regular(6, 2.6, 0), { h: 0.35, bevel: 0.1, inset: 0.05, paintTop: PAINT.STONE, paintSide: PAINT.STONE, paintBevel: PAINT.STONE });
  prism(b, regular(6, 1.9, 0), { y0: 0.35, h: 0.3, paintTop: PAINT.MARK, paintSide: PAINT.MARK });
  // Tapered shaft.
  const lo = regular(6, 1.25, Math.PI / 6), hi = regular(6, 0.8, Math.PI / 6);
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    const out = [(lo[i][0] + lo[j][0]) / 2, 0.2, (lo[i][1] + lo[j][1]) / 2];
    b.quad([lo[i][0], 0.65, lo[i][1]], [lo[j][0], 0.65, lo[j][1]], [hi[j][0], 3.3, hi[j][1]], [hi[i][0], 3.3, hi[i][1]], PAINT.STONE, out);
  }
  // Crown platform.
  prism(b, regular(6, 1.25, 0), { y0: 3.3, h: 0.3, bevel: 0.1, inset: 0.1, paintTop: PAINT.STONE, paintSide: PAINT.MARK, paintBevel: PAINT.STONE });
  // Four posts holding the beacon.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.3;
    const x = Math.cos(a) * 0.75, z = Math.sin(a) * 0.75;
    box(b, x - 0.08, x + 0.08, 3.6, 4.25, z - 0.08, z + 0.08, PAINT.MARK);
  }
  prism(b, regular(6, 0.95, 0), { y0: 4.25, h: 0.12, paintTop: PAINT.MARK, paintSide: PAINT.MARK });
  return b.geometry();
}

export function rockGeo(seed) {
  const b = new Builder();
  const r = (k) => { const x = Math.sin(seed * 91.7 + k * 13.1) * 43758.5453; return x - Math.floor(x); };
  const poly = [];
  const n = 6 + Math.floor(r(1) * 3);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = 0.7 + r(i + 2) * 0.35;
    poly.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  prism(b, poly, { h: 0.7 + r(20) * 0.5, bevel: 0.35, inset: 0.4, dome: 0.15, paintTop: PAINT.STONE, paintSide: PAINT.STONE, paintBevel: PAINT.STONE });
  return b.geometry();
}

// A small faceted shard for death bursts.
export function shardGeo() {
  const b = new Builder();
  const p = [[0.22, 0, 0], [-0.12, 0, 0.14], [-0.1, 0, -0.16], [0, 0.18, 0]];
  const c = [0, 0.05, 0];
  const faces = [[0, 1, 2], [0, 1, 3], [1, 2, 3], [2, 0, 3]];
  for (const [i, j, k] of faces) {
    const out = [(p[i][0] + p[j][0] + p[k][0]) / 3 - c[0], (p[i][1] + p[j][1] + p[k][1]) / 3 - c[1], (p[i][2] + p[j][2] + p[k][2]) / 3 - c[2]];
    b.tri(p[i], p[j], p[k], PAINT.TEAM, out);
  }
  return b.geometry();
}

// Faceted gem (crystal), stretched octahedron with a girdle.
export function gemGeo() {
  const b = new Builder();
  const g = regular(6, 0.5, 0);
  const top = [0, 1.0, 0], bot = [0, -0.55, 0];
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    const a = [g[i][0], 0.2, g[i][1]], c = [g[j][0], 0.2, g[j][1]];
    const mx = (g[i][0] + g[j][0]) / 2, mz = (g[i][1] + g[j][1]) / 2;
    b.tri(a, c, top, 0, [mx, 0.4, mz]);
    b.tri(a, c, bot, 0, [mx, -0.6, mz]);
  }
  return b.geometry();
}

export function polygonToSvgPath(poly, scale, cx, cy, rotate = -Math.PI / 2) {
  const cs = Math.cos(rotate), sn = Math.sin(rotate);
  return poly.map(([x, z], i) => {
    const rx = x * cs - z * sn, rz = x * sn + z * cs;
    return `${i ? 'L' : 'M'}${(cx + rx * scale).toFixed(2)} ${(cy + rz * scale).toFixed(2)}`;
  }).join(' ') + 'Z';
}
