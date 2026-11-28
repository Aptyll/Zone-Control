// Starforged unit, bunker and relic shapes, built in code (no model files, nothing copied).
// Every vertex carries a `part` id. The shader picks the paint for each part, so a whole unit
// type is one instanced draw: painted armor, team panels, under-suit, metal, small lights.
// Models face +x, stand on y = 0, and are sized a little larger than the sim radius so the
// silhouettes read when the camera pulls back ("heroic" proportions: big shoulders, big guns).
import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const P = { ARMOR: 0, TEAM: 1, SUIT: 2, METAL: 3, LIGHT: 4, TEAMDARK: 5, DARK: 6 };

// Chamfered box: 26 flat faces (44 triangles). The chamfer is what catches the painted
// highlight; a rounded box with smooth corners costs about 2.5 times the triangles.
const _cache = new Map();
function chamferBox(w, h, d, r) {
  const key = [w, h, d, r].join(',');
  if (_cache.has(key)) return _cache.get(key).clone();
  const pts = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    pts.push(new THREE.Vector3(sx * w / 2, sy * (h / 2 - r), sz * (d / 2 - r)));
    pts.push(new THREE.Vector3(sx * (w / 2 - r), sy * h / 2, sz * (d / 2 - r)));
    pts.push(new THREE.Vector3(sx * (w / 2 - r), sy * (h / 2 - r), sz * d / 2));
  }
  const g = new ConvexGeometry(pts);
  _cache.set(key, g);
  return g.clone();
}

function tag(g, part) {
  let out = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(out.attributes)) {
    if (name !== 'position' && name !== 'normal') out.deleteAttribute(name);
  }
  if (!out.attributes.normal) out.computeVertexNormals();
  const n = out.attributes.position.count;
  out.setAttribute('part', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  return out;
}

class Builder {
  constructor() { this.list = []; }
  add(g, part) { this.list.push(tag(g, part)); return this; }
  // Chamfered box: the small rounded edge is what catches the painted highlight.
  rbox(w, h, d, x, y, z, part, r = 0.05, rx = 0, ry = 0, rz = 0) {
    // Small parts get a plain box (12 triangles): the chamfer only matters on big plates.
    const rr = Math.min(r, w / 2.2, h / 2.2, d / 2.2);
    const g = rr < 0.06 || Math.min(w, h, d) < 0.16 ? new THREE.BoxGeometry(w, h, d) : chamferBox(w, h, d, rr);
    if (rx || ry || rz) g.rotateX(rx).rotateY(ry).rotateZ(rz);
    g.translate(x, y, z);
    return this.add(g, part);
  }
  box(w, h, d, x, y, z, part, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx || ry || rz) g.rotateX(rx).rotateY(ry).rotateZ(rz);
    g.translate(x, y, z);
    return this.add(g, part);
  }
  // Cylinder along an axis: 'x' (barrels), 'y' (posts), 'z' (wheels).
  cyl(r0, r1, len, x, y, z, part, axis = 'x', seg = 8) {
    const g = new THREE.CylinderGeometry(r1, r0, len, seg);
    if (axis === 'x') g.rotateZ(-Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    g.translate(x, y, z);
    return this.add(g, part);
  }
  sphere(r, x, y, z, part, sy = 1, seg = 8) {
    const g = new THREE.SphereGeometry(r, seg, Math.max(4, seg / 2 | 0));
    g.scale(1, sy, 1);
    g.translate(x, y, z);
    return this.add(g, part);
  }
  // A polygon in the x/z plane extruded upward, for plates, capes and fins.
  prism(points, h, y0, part, plane = 'xz') {
    const shape = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
    if (plane === 'xz') { g.rotateX(-Math.PI / 2); g.translate(0, y0, 0); }
    else { g.translate(0, 0, y0 - h / 2); } // 'xy': a side profile, extruded along z
    return this.add(g, part);
  }
  mirrorZ(fn) { fn(1); fn(-1); return this; }
  build() {
    const g = mergeGeometries(this.list, false);
    g.computeBoundingSphere();
    return g;
  }
}

// ---------------- infantry ----------------

function legs(b, { hip = 0.5, sep = 0.16, w = 0.22, lean = 0 }) {
  b.mirrorZ((s) => {
    b.rbox(w, hip * 0.55, w, -lean * 0.3, hip * 0.27 + 0.08, s * sep, P.SUIT, 0.04);
    b.rbox(w * 1.15, hip * 0.42, w * 1.1, 0.02, hip * 0.74 + 0.04, s * sep, P.SUIT, 0.05);
    b.rbox(w * 0.8, w * 0.75, w * 1.15, w * 0.35, hip * 0.55, s * sep, P.ARMOR, 0.05); // knee guard
    b.rbox(w * 1.5, 0.13, w * 1.15, 0.05, 0.065, s * sep, P.METAL, 0.04); // boot
  });
}

export function trooper() {
  const b = new Builder();
  legs(b, { hip: 0.56, sep: 0.15, w: 0.2 });
  b.rbox(0.34, 0.16, 0.48, 0, 0.62, 0, P.SUIT, 0.05); // hips
  b.rbox(0.44, 0.46, 0.58, 0, 0.88, 0, P.ARMOR, 0.09); // torso shell
  b.rbox(0.12, 0.3, 0.42, 0.2, 0.9, 0, P.TEAM, 0.05); // chest plate
  b.rbox(0.26, 0.38, 0.4, -0.3, 0.92, 0, P.METAL, 0.06); // backpack
  b.cyl(0.05, 0.05, 0.42, -0.42, 0.95, 0, P.DARK, 'z', 6);
  b.mirrorZ((s) => {
    b.rbox(0.34, 0.19, 0.28, -0.01, 1.1, s * 0.37, P.TEAM, 0.08); // pauldron
    b.rbox(0.15, 0.36, 0.15, 0.1, 0.88, s * 0.36, P.SUIT, 0.05, 0, 0, -0.6); // upper arm
  });
  b.rbox(0.33, 0.3, 0.31, 0.02, 1.3, 0, P.TEAM, 0.1); // helmet
  b.rbox(0.07, 0.08, 0.25, 0.17, 1.3, 0, P.LIGHT, 0.03); // visor
  b.rbox(0.12, 0.06, 0.06, -0.05, 1.47, 0, P.ARMOR, 0.02); // crest
  // rifle: chunky receiver, long barrel, under-slung magazine
  b.rbox(0.5, 0.13, 0.1, 0.36, 0.92, 0.2, P.METAL, 0.03);
  b.cyl(0.035, 0.035, 0.36, 0.6, 0.94, 0.2, P.DARK, 'x', 6);
  b.rbox(0.09, 0.16, 0.07, 0.32, 0.8, 0.2, P.DARK, 0.02);
  b.rbox(0.16, 0.05, 0.1, 0.3, 1.01, 0.2, P.TEAM, 0.02); // stripe on the gun
  return b.build();
}

export function raider() {
  const b = new Builder();
  legs(b, { hip: 0.6, sep: 0.17, w: 0.19, lean: 0.2 });
  b.rbox(0.3, 0.14, 0.44, 0, 0.66, 0, P.SUIT, 0.05);
  // leaner torso tipped forward
  b.rbox(0.4, 0.42, 0.5, 0.06, 0.9, 0, P.ARMOR, 0.08, 0, 0, -0.25);
  b.rbox(0.1, 0.28, 0.34, 0.25, 0.92, 0, P.TEAM, 0.04, 0, 0, -0.25);
  // jump jets: twin thrusters with a warm nozzle
  b.mirrorZ((s) => {
    b.cyl(0.11, 0.09, 0.5, -0.26, 0.92, s * 0.15, P.METAL, 'y', 8);
    b.cyl(0.075, 0.075, 0.06, -0.26, 0.64, s * 0.15, P.LIGHT, 'y', 8);
    b.rbox(0.14, 0.24, 0.05, -0.32, 1.12, s * 0.3, P.TEAM, 0.02, 0, 0, 0.5); // fin
    b.rbox(0.13, 0.3, 0.13, 0.15, 0.86, s * 0.31, P.SUIT, 0.04, 0, 0, -0.9);
    b.rbox(0.36, 0.1, 0.08, 0.38, 0.86, s * 0.33, P.METAL, 0.03); // twin pistols
    b.rbox(0.26, 0.14, 0.24, 0.02, 1.08, s * 0.3, P.TEAM, 0.06);
  });
  b.rbox(0.29, 0.26, 0.27, 0.13, 1.23, 0, P.ARMOR, 0.09);
  b.rbox(0.06, 0.06, 0.23, 0.27, 1.23, 0, P.LIGHT, 0.02);
  b.prism([[-0.3, 0], [0.05, 0], [-0.25, 0.14]], 0.05, 0, P.TEAM, 'xy'); // swept crest
  b.list[b.list.length - 1].translate(0.1, 1.35, 0);
  return b.build();
}

export function brute() {
  const b = new Builder();
  legs(b, { hip: 0.62, sep: 0.24, w: 0.3 });
  b.rbox(0.5, 0.2, 0.7, 0, 0.7, 0, P.SUIT, 0.06);
  b.rbox(0.7, 0.66, 0.96, 0, 1.08, 0, P.ARMOR, 0.14); // barrel chest
  b.rbox(0.16, 0.42, 0.62, 0.32, 1.06, 0, P.TEAM, 0.07);
  b.rbox(0.4, 0.5, 0.6, -0.42, 1.12, 0, P.METAL, 0.08); // power pack
  b.mirrorZ((s) => b.cyl(0.06, 0.04, 0.3, -0.5, 1.45, s * 0.18, P.DARK, 'y', 6));
  // huge pauldrons
  b.mirrorZ((s) => b.rbox(0.62, 0.34, 0.46, -0.02, 1.42, s * 0.66, P.TEAM, 0.14));
  b.mirrorZ((s) => b.rbox(0.5, 0.08, 0.4, -0.02, 1.62, s * 0.66, P.TEAMDARK, 0.03));
  // right arm: rotary cannon; left arm: fist with a shield plate
  b.rbox(0.3, 0.52, 0.3, 0.12, 1.02, 0.66, P.SUIT, 0.06);
  b.rbox(0.62, 0.3, 0.32, 0.42, 0.88, 0.66, P.METAL, 0.06);
  b.cyl(0.11, 0.11, 0.5, 0.72, 0.88, 0.66, P.DARK, 'x', 8);
  b.cyl(0.13, 0.13, 0.08, 0.98, 0.88, 0.66, P.METAL, 'x', 8);
  b.rbox(0.3, 0.5, 0.3, 0.12, 1.02, -0.66, P.SUIT, 0.06);
  b.rbox(0.12, 0.62, 0.5, 0.36, 0.94, -0.72, P.ARMOR, 0.05);
  b.rbox(0.05, 0.4, 0.3, 0.43, 0.94, -0.72, P.TEAM, 0.02);
  // small head sunk between the shoulders
  b.rbox(0.32, 0.26, 0.32, 0.18, 1.5, 0, P.ARMOR, 0.1);
  b.rbox(0.06, 0.07, 0.24, 0.34, 1.5, 0, P.LIGHT, 0.02);
  return b.build();
}

export function sniper() {
  const b = new Builder();
  legs(b, { hip: 0.66, sep: 0.13, w: 0.17 });
  b.rbox(0.28, 0.14, 0.4, 0, 0.72, 0, P.SUIT, 0.04);
  b.rbox(0.34, 0.48, 0.46, 0, 1.0, 0, P.ARMOR, 0.07);
  b.rbox(0.1, 0.34, 0.3, 0.16, 1.02, 0, P.TEAM, 0.03);
  // cloak falling down the back
  b.prism([[0, -0.26], [0, 0.26], [-0.55, 0.34], [-0.72, 0], [-0.55, -0.34]], 0.05, 0, P.TEAMDARK);
  b.list[b.list.length - 1].rotateZ(1.3);
  b.list[b.list.length - 1].translate(-0.2, 1.22, 0);
  b.mirrorZ((s) => {
    b.rbox(0.26, 0.14, 0.22, -0.02, 1.2, s * 0.27, P.TEAM, 0.05);
    b.rbox(0.12, 0.34, 0.12, 0.1, 1.0, s * 0.27, P.SUIT, 0.04, 0, 0, -0.9);
  });
  // tall helmet with a long sensor visor and an antenna
  b.rbox(0.28, 0.32, 0.26, 0.02, 1.42, 0, P.ARMOR, 0.08);
  b.rbox(0.07, 0.07, 0.22, 0.15, 1.44, 0, P.LIGHT, 0.02);
  b.cyl(0.015, 0.015, 0.4, -0.07, 1.72, 0.1, P.METAL, 'y', 4);
  b.rbox(0.18, 0.06, 0.05, -0.02, 1.6, -0.1, P.TEAM, 0.02);
  // long rifle with a scope and muzzle brake
  b.rbox(0.62, 0.12, 0.09, 0.28, 1.06, 0.16, P.METAL, 0.03);
  b.cyl(0.035, 0.035, 0.85, 0.98, 1.08, 0.16, P.DARK, 'x', 6);
  b.rbox(0.12, 0.07, 0.07, 1.42, 1.08, 0.16, P.METAL, 0.02);
  b.cyl(0.04, 0.04, 0.26, 0.3, 1.18, 0.16, P.DARK, 'x', 6);
  b.rbox(0.2, 0.05, 0.1, 0.12, 1.12, 0.16, P.TEAM, 0.02);
  return b.build();
}

export function howitzer() {
  const b = new Builder();
  // tracks with road wheels
  b.mirrorZ((s) => {
    b.rbox(3.3, 0.62, 0.62, 0, 0.34, s * 0.95, P.SUIT, 0.2);
    for (let i = 0; i < 4; i++) b.cyl(0.24, 0.24, 0.1, -1.05 + i * 0.7, 0.3, s * 1.27, P.METAL, 'z', 8);
    b.rbox(3.1, 0.12, 0.7, 0, 0.72, s * 0.95, P.ARMOR, 0.04); // track guard
    b.rbox(1.6, 0.1, 0.06, 0.1, 0.72, s * 1.31, P.TEAM, 0.02);
  });
  // hull: sloped front plate, team-painted side skirts
  b.rbox(3.0, 0.62, 1.5, -0.05, 0.86, 0, P.ARMOR, 0.16);
  b.box(0.7, 0.5, 1.46, 1.35, 0.84, 0, P.ARMOR, 0, 0, 0.75);
  b.rbox(0.9, 0.08, 1.2, -0.95, 1.2, 0, P.TEAMDARK, 0.03);
  b.rbox(0.5, 0.18, 0.4, -1.3, 1.24, 0.4, P.METAL, 0.04); // engine deck
  b.rbox(0.5, 0.18, 0.4, -1.3, 1.24, -0.4, P.METAL, 0.04);
  // turret
  b.rbox(1.45, 0.55, 1.2, -0.05, 1.42, 0, P.TEAM, 0.2);
  b.rbox(0.9, 0.12, 1.24, -0.05, 1.5, 0, P.TEAMDARK, 0.04);
  b.rbox(0.4, 0.18, 0.4, -0.35, 1.78, 0.25, P.METAL, 0.06); // hatch
  b.rbox(0.18, 0.12, 0.2, 0.42, 1.62, -0.36, P.LIGHT, 0.03); // sight
  // long barrel with a muzzle brake
  b.rbox(0.5, 0.36, 0.42, 0.85, 1.42, 0, P.METAL, 0.08);
  b.cyl(0.12, 0.1, 1.8, 1.05, 1.44, 0, P.METAL, 'x', 8);
  b.rbox(0.3, 0.22, 0.3, 2.95, 1.44, 0, P.DARK, 0.05);
  return b.build();
}

export function builderDrone() {
  const b = new Builder();
  b.cyl(0.5, 0.36, 0.3, 0, 0.9, 0, P.ARMOR, 'y', 10);
  b.cyl(0.52, 0.52, 0.08, 0, 0.8, 0, P.TEAM, 'y', 10);
  b.sphere(0.24, 0.05, 1.12, 0, P.METAL, 0.7);
  b.rbox(0.1, 0.08, 0.22, 0.24, 1.12, 0, P.LIGHT, 0.02);
  b.cyl(0.18, 0.18, 0.04, 0, 0.72, 0, P.LIGHT, 'y', 10);
  b.mirrorZ((s) => b.rbox(0.5, 0.08, 0.08, 0.35, 0.86, s * 0.42, P.METAL, 0.02));
  return b.build();
}

// ---------------- structures ----------------

// Forward base: an armored octagonal blockhouse on a pad, with team banners, a comms mast,
// firing slits and barricades. About 7 units across.
export function bunker() {
  const b = new Builder();
  const oct = (r, rot = Math.PI / 8) => Array.from({ length: 8 }, (_, i) => {
    const a = rot + (i / 8) * Math.PI * 2;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  b.prism(oct(3.7), 0.3, 0, P.METAL);
  b.prism(oct(3.45), 0.06, 0.3, P.SUIT);
  // main walls: chamfered block with sloped armor skirt
  b.prism(oct(2.7), 0.5, 0.36, P.ARMOR);
  b.prism(oct(2.45), 1.1, 0.86, P.ARMOR);
  b.prism(oct(2.5), 0.18, 1.96, P.TEAM); // team band around the top
  b.prism(oct(2.15), 0.3, 2.14, P.TEAMDARK);
  // firing slits on four faces
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const g = chamferBox(0.14, 0.18, 1.1, 0.04);
    g.translate(2.3, 1.45, 0).rotateY(a);
    b.add(g, P.DARK);
    const plate = chamferBox(0.12, 0.9, 1.3, 0.04);
    plate.translate(2.62, 0.82, 0).rotateY(a + Math.PI / 4);
    b.add(plate, P.TEAM);
  }
  // command dome and mast with a small beacon
  b.cyl(1.2, 1.0, 0.5, 0, 2.66, 0, P.METAL, 'y', 8);
  b.sphere(0.95, 0, 2.9, 0, P.ARMOR, 0.55, 10);
  b.rbox(0.5, 0.14, 0.9, 0.7, 3.0, 0, P.LIGHT, 0.05);
  b.cyl(0.07, 0.05, 2.0, -0.6, 3.8, -0.6, P.METAL, 'y', 6);
  b.sphere(0.14, -0.6, 4.85, -0.6, P.LIGHT, 1, 8);
  b.rbox(0.05, 0.7, 0.55, -0.6, 4.2, -0.32, P.TEAM, 0.02); // pennant
  // barricades around the pad
  for (let i = 0; i < 6; i++) {
    const a = 0.4 + i * 1.05;
    const g = chamferBox(0.5, 0.42, 1.0, 0.12);
    g.translate(3.15, 0.5, 0).rotateY(a);
    b.add(g, P.SUIT);
  }
  return b.build();
}

// The center relic: a floating obsidian spire over a ring plinth. Its glow is a separate mesh
// (see scene.js) so only the energy blooms.
export function relicStone() {
  const b = new Builder();
  const oct = (r) => Array.from({ length: 8 }, (_, i) => {
    const a = Math.PI / 8 + (i / 8) * Math.PI * 2;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  b.prism(oct(4.6), 0.35, 0, P.SUIT);
  b.prism(oct(4.0), 0.4, 0.35, P.METAL);
  b.prism(oct(3.0), 0.35, 0.75, P.SUIT);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i / 4) * Math.PI * 2;
    const g = new THREE.CylinderGeometry(0.25, 0.55, 3.2, 4);
    g.rotateZ(0.32);
    g.translate(3.2, 1.6, 0).rotateY(a);
    b.add(g, P.METAL); // four leaning claws
  }
  return b.build();
}

// Upgrade bay hangar: an arched hangar with a team stripe, a control hut and two lamp posts.
export function bayHangar() {
  // Arched hangar lying along z, door at -z. Rotated in the scene so the door faces the board.
  const b = new Builder();
  const half = (r, len, z, part) => {
    const g = new THREE.CylinderGeometry(r, r, len, 12, 1, false, 0, Math.PI);
    g.rotateX(Math.PI / 2).rotateZ(Math.PI / 2);
    g.translate(0, 0.2, z);
    b.add(g, part);
  };
  half(3.2, 7.5, 0, P.ARMOR);
  half(3.25, 0.3, 3.75, P.METAL); // closed back
  half(3.3, 0.35, -3.75, P.TEAM); // painted door frame
  half(2.5, 0.4, -3.8, P.DARK); // open door
  for (const z of [-2.2, -0.7, 0.8, 2.3]) {
    const r = new THREE.TorusGeometry(3.24, 0.1, 4, 12, Math.PI);
    r.translate(0, 0.2, z);
    b.add(r, P.METAL);
  }
  b.box(0.5, 0.14, 7.6, 0, 3.4, 0, P.TEAM); // roof stripe
  b.rbox(2.0, 1.6, 2.0, 4.6, 0.8, -1.6, P.ARMOR, 0.15); // control hut
  b.rbox(2.1, 0.2, 2.1, 4.6, 1.7, -1.6, P.TEAM, 0.05);
  b.rbox(1.3, 0.4, 0.1, 4.6, 1.0, -2.62, P.LIGHT, 0.03);
  for (const [x, z] of [[-4.2, -5.6], [4.2, -5.6]]) {
    b.cyl(0.08, 0.06, 3.2, x, 1.6, z, P.METAL, 'y', 6);
    b.rbox(0.4, 0.15, 0.3, x, 3.2, z + 0.1, P.LIGHT, 0.04);
  }
  return b.build();
}

export function relicSpire() {
  const g = new THREE.OctahedronGeometry(1, 0);
  g.scale(1.25, 3.4, 1.25);
  return g;
}

// ---------------- scenery ----------------

export function crateGeo() {
  const b = new Builder();
  b.rbox(1.1, 0.8, 0.8, 0, 0.4, 0, P.ARMOR, 0.06);
  b.rbox(1.14, 0.12, 0.84, 0, 0.62, 0, P.METAL, 0.03);
  b.rbox(0.8, 0.6, 0.6, 0.15, 1.1, 0.05, P.ARMOR, 0.06, 0, 0.3, 0);
  b.cyl(0.32, 0.32, 0.9, -1.0, 0.45, 0.6, P.SUIT, 'y', 10); // fuel drum
  b.cyl(0.33, 0.33, 0.08, -1.0, 0.7, 0.6, P.METAL, 'y', 10);
  return b.build();
}

export function pylonGeo() {
  const b = new Builder();
  b.rbox(0.9, 0.3, 0.9, 0, 0.15, 0, P.METAL, 0.06);
  b.rbox(0.36, 1.6, 0.36, 0, 1.0, 0, P.ARMOR, 0.06);
  b.rbox(0.42, 0.14, 0.42, 0, 1.55, 0, P.SUIT, 0.03);
  b.rbox(0.08, 0.5, 0.2, 0.2, 1.1, 0, P.DARK, 0.02);
  return b.build();
}
