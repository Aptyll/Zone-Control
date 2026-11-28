// The board: 60 carved wooden tile pieces with painted tops, a walnut frame, felt in the
// gaps, instanced grass, flowers and all static scenery. Draw calls: tiles + frame share
// one material (2 calls), grass 1, flowers 1, scenery 1, felt 1, table 1, altar glow 1.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { MAP, RING_TOP, BAY_TOP, tileRing, isBay, tileCenter, TEAMS, PALETTE as P } from './data.js';
import { mulberry32 } from './rng.js';
import * as M from './models.js';
import { circleStones, STONE_CIRCLE } from './sim.js';

export const TILE_HALF = 12.3; // half the visible piece; the rest of the 25-unit cell is a gap
const SLAB_H = 2.6;

export function groundY(x, z) {
  const c = Math.floor((x + MAP.half) / MAP.tile), r = Math.floor((z + MAP.half) / MAP.tile);
  if (c < 0 || r < 0 || c >= MAP.tiles || r >= MAP.tiles) return 0;
  return isBay(c, r) ? BAY_TOP : RING_TOP[tileRing(c, r)];
}

// Shared GLSL: hash, value noise, fbm, voronoi, sRGB to linear.
const NOISE = /* glsl */ `
float hz(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hz(i), hz(i + vec2(1., 0.)), u.x), mix(hz(i + vec2(0., 1.)), hz(i + vec2(1., 1.)), u.x), u.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a * vn(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
vec3 voro(vec2 p){ vec2 n = floor(p), f = fract(p); float d1 = 8., d2 = 8., id = 0.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){ vec2 g = vec2(float(i), float(j));
    vec2 o = vec2(hz(n + g), hz(n + g + 19.7)) * .85 + .075; vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1){ d2 = d1; d1 = d; id = hz(n + g + 3.1); } else if (d < d2){ d2 = d; } }
  return vec3(sqrt(d1), sqrt(d2) - sqrt(d1), id); }
vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
`;

// Painted tile tops by ring, and carved wood on the sides.
const TILE_FRAG = /* glsl */ `
vec3 grassMeadow(vec2 w, float th){
  float n = fbm(w * .09 + th * 7.);
  vec3 c = mix(lin(vec3(.29,.36,.2)), lin(vec3(.41,.46,.27)), n);
  float dry = smoothstep(.58, .72, fbm(w * .045 + 5. + th));
  c = mix(c, lin(vec3(.5,.48,.31)), dry * .5);
  c *= .9 + .2 * vn(w * 2.6);
  float clover = smoothstep(.62, .7, vn(w * .7 + 3.)) * .12;
  return c * (1. - clover);
}
vec3 grassForest(vec2 w, float th){
  float n = fbm(w * .1 + th * 5.);
  vec3 c = mix(lin(vec3(.17,.25,.15)), lin(vec3(.26,.35,.2)), n);
  float litter = smoothstep(.55, .75, fbm(w * .06 + 11. + th));
  c = mix(c, lin(vec3(.33,.27,.18)), litter * .55);
  float moss = smoothstep(.6, .8, vn(w * .5 + 7.));
  c = mix(c, lin(vec3(.34,.42,.22)), moss * .3);
  return c * (.88 + .22 * vn(w * 3.1));
}
vec3 grassRuins(vec2 w, float th){
  float n = fbm(w * .1 + th * 3.);
  vec3 c = mix(lin(vec3(.28,.33,.2)), lin(vec3(.39,.42,.27)), n) * (.9 + .2 * vn(w * 2.8));
  float patchy = fbm(w * .05 + th * 9.);
  if (patchy > .6){
    vec3 v = voro(w * .8);
    float keep = step(.3, v.z) * smoothstep(.6, .66, patchy);
    vec3 st = lin(vec3(.5,.49,.44)) * (.75 + .3 * v.z) * (.85 + .25 * fbm(w * 1.3));
    float grout = 1. - smoothstep(.04, .12, v.y);
    st = mix(st, lin(vec3(.2,.24,.15)), grout);
    c = mix(c, st, keep);
  }
  return c;
}
vec3 stoneCircle(vec2 w, float th){
  float r = length(w), a = atan(w.y, w.x);
  float band = floor(r / 2.4);
  float segs = max(6., floor(band * 6.28 * 2.4 / 2.6));
  float sa = (a / 6.2832 + .5) * segs;
  float id = hz(vec2(band, floor(sa + band * .37)));
  vec3 st = lin(vec3(.52,.5,.45)) * (.8 + .26 * id) * (.86 + .22 * fbm(w * .9));
  float gr = 1. - smoothstep(.03, .09, min(fract(r / 2.4), 1. - fract(r / 2.4)) * 2.4);
  float ga = 1. - smoothstep(.03, .1, min(fract(sa + band * .37), 1. - fract(sa + band * .37)) * 2.6);
  float grout = max(gr, ga);
  st = mix(st, lin(vec3(.22,.26,.16)), grout * .85);
  // carved double ring and the worn altar floor
  float carve = 1. - smoothstep(.12, .3, abs(r - 10.5)) + 1. - smoothstep(.1, .25, abs(r - 11.6));
  st *= 1. - carve * .35;
  st *= mix(.8, 1., smoothstep(2.5, 5., r));
  // the meadow takes back the corners of the center
  float reclaim = smoothstep(21., 27., r + fbm(w * .2) * 6.);
  vec3 g = grassRuins(w, th);
  return mix(st, g, reclaim);
}
vec3 bayFloor(vec2 w, vec2 lp, float th){
  vec3 dirt = mix(lin(vec3(.30,.25,.18)), lin(vec3(.44,.37,.27)), fbm(w * .12 + 2.)) * (.9 + .2 * vn(w * 3.));
  // plank deck in a square on the inner part of the plot
  float deck = step(abs(lp.x - 1.5), 7.5) * step(abs(lp.y - 1.5), 7.5);
  float pl = floor(lp.y / 1.15);
  float seam = 1. - smoothstep(.03, .08, min(fract(lp.y / 1.15), 1. - fract(lp.y / 1.15)));
  float endj = 1. - smoothstep(.02, .06, abs(fract(lp.x / 6. + hz(vec2(pl, 3.)) ) - .5) - .47);
  vec3 wood = lin(vec3(.47,.35,.23)) * (.8 + .3 * hz(vec2(pl, 1.))) * (.85 + .2 * vn(vec2(lp.x * .6, lp.y * 6.)));
  wood *= 1. - max(seam, endj * 0.) * .55;
  return mix(dirt, wood, deck);
}
vec3 carvedWood(vec3 wp, vec3 n, float dark){
  float u = abs(n.x) > abs(n.z) ? wp.z : wp.x;
  float g = sin(wp.y * 7. + fbm(vec2(u * .25, wp.y * .8)) * 6.) * .5 + .5;
  vec3 c = mix(lin(vec3(.2,.15,.11)), lin(vec3(.31,.24,.17)), g * .6 + .4 * vn(vec2(u * 2., wp.y * 12.)));
  return c * dark;
}
`;

function tileMaterial() {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aInfo; varying vec3 vInfo; varying vec3 vLocal; varying vec3 vWPos; varying vec3 vWN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vInfo = aInfo; vLocal = position;
        vec4 wpp = modelMatrix * instanceMatrix * vec4(position, 1.); vWPos = wpp.xyz;
        vWN = normalize(mat3(modelMatrix * instanceMatrix) * normal);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vInfo; varying vec3 vLocal; varying vec3 vWPos; varying vec3 vWN;
        ${NOISE}
        ${TILE_FRAG}
        float gRough;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 w = vWPos.xz; float ring = vInfo.x, th = vInfo.y, kind = vInfo.z;
          vec3 c; gRough = .92;
          float edge = ${TILE_HALF.toFixed(2)} - max(abs(vLocal.x), abs(vLocal.z));
          if (kind > 1.5) {
            c = carvedWood(vWPos, vWN, .62); gRough = .62;
            if (vWN.y > .9) c *= 1.08;
          } else if (vWN.y > .97 && vLocal.y > 0.) {
            if (kind > .5) { vec2 lp = vLocal.xz * vec2(sign(-vWPos.x), sign(-vWPos.z)); c = bayFloor(w, lp, th); gRough = .85; }
            else if (ring < .5) c = grassMeadow(w, th);
            else if (ring < 1.5) c = grassForest(w, th);
            else if (ring < 2.5) c = grassRuins(w, th);
            else { c = stoneCircle(w, th); gRough = .8; }
            c *= .93 + .14 * th;
            // painterly relief: shade the paint by the slope of a soft height noise toward the sun
            float h0 = fbm(w * .35), h1 = fbm(w * .35 + vec2(-.25, -.15));
            c *= clamp(1. + (h1 - h0) * 2.2, .75, 1.25);
            // each piece darkens a touch toward its edge so it reads as its own tile
            c *= mix(.72, 1., smoothstep(.2, 2.6, edge));
          } else if (vWN.y > .25) {
            // the rounded top edge: worn, lighter wood
            c = carvedWood(vWPos, vWN, 1.12); gRough = .6;
          } else {
            c = carvedWood(vWPos, vWN, 1.0 - smoothstep(-.5, -2.4, vLocal.y) * .45); gRough = .66;
          }
          diffuseColor.rgb = c;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = gRough;`);
  };
  return mat;
}

export function buildBoard(scene, sc) {
  const rng = mulberry32(99);
  const out = { meshes: [], counts: {} };
  const mat = tileMaterial();

  // ---- the 60 tile pieces ----
  const tiles = [];
  for (let r = 0; r < MAP.tiles; r++) for (let c = 0; c < MAP.tiles; c++) {
    const bay = isBay(c, r);
    tiles.push({ c, r, ring: tileRing(c, r), bay, top: bay ? BAY_TOP : RING_TOP[tileRing(c, r)], h: rng() });
  }
  const tileGeo = new RoundedBoxGeometry(TILE_HALF * 2, SLAB_H, TILE_HALF * 2, 3, 0.4);
  const tileMesh = new THREE.InstancedMesh(tileGeo, mat, tiles.length);
  const info = new Float32Array(tiles.length * 3);
  const m = new THREE.Matrix4();
  tiles.forEach((t, i) => {
    m.makeTranslation(tileCenter(t.c), t.top - SLAB_H / 2, tileCenter(t.r));
    tileMesh.setMatrixAt(i, m);
    info.set([t.ring, t.h, t.bay ? 1 : 0], i * 3);
  });
  tileGeo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 3));
  tileMesh.receiveShadow = true;
  tileMesh.castShadow = true;
  scene.add(tileMesh);
  out.meshes.push(tileMesh);
  out.counts.tiles = tiles.length;

  // ---- walnut frame around the board (same material, wood everywhere) ----
  const F = 6, inner = MAP.half + 0.6, fy = 0.35;
  const frameGeo = new RoundedBoxGeometry(1, 1, 1, 2, 0.08);
  const frameMesh = new THREE.InstancedMesh(frameGeo, mat, 4);
  const fInfo = new Float32Array(12);
  const pieces = [
    [0, inner + F / 2, inner * 2 + F * 2, F], [0, -inner - F / 2, inner * 2 + F * 2, F],
    [inner + F / 2, 0, F, inner * 2], [-inner - F / 2, 0, F, inner * 2],
  ];
  pieces.forEach(([x, z, w, d], i) => {
    m.compose(new THREE.Vector3(x, fy - 2.2, z), new THREE.Quaternion(), new THREE.Vector3(w, 4.4, d));
    frameMesh.setMatrixAt(i, m);
    fInfo.set([0, 0.5, 2], i * 3);
  });
  frameGeo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(fInfo, 3));
  frameMesh.receiveShadow = true; frameMesh.castShadow = true;
  scene.add(frameMesh);

  // ---- dark felt in the gaps between pieces, and the table under the board ----
  const felt = new THREE.Mesh(new THREE.PlaneGeometry(MAP.size + 2, MAP.size + 2), new THREE.MeshStandardMaterial({ color: 0x1b1712, roughness: 1 }));
  felt.rotation.x = -Math.PI / 2; felt.position.y = -1.1; felt.receiveShadow = true;
  scene.add(felt);
  const table = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), new THREE.MeshStandardMaterial({ color: P.table, roughness: 0.85 }));
  table.rotation.x = -Math.PI / 2; table.position.y = -3.9; table.receiveShadow = true;
  scene.add(table);

  // ---- static scenery, merged into one mesh ----
  const b = new M.Builder();
  const keeps = sc.keeps.concat(sc.rubble);
  const clear = (x, z, r) => keeps.every((k) => Math.hypot(k.x - x, k.z - z) > r + 5) && sc.units.every((u) => !u.alive || Math.hypot(u.x - x, u.z - z) > r + 0.8);
  const addObs = (x, z, r) => sc.obstacles.push({ x, z, r });
  const inTile = (t, lim) => [tileCenter(t.c) + (rng() * 2 - 1) * lim, tileCenter(t.r) + (rng() * 2 - 1) * lim];
  // point near a random corner or edge of the tile, so the middle of every tile stays open
  const nearEdge = (t) => {
    const side = Math.floor(rng() * 4), along = (rng() * 2 - 1) * 10, inset = 9 + rng() * 2.4;
    const dx = side === 0 ? inset : side === 1 ? -inset : along;
    const dz = side === 2 ? inset : side === 3 ? -inset : along;
    return [tileCenter(t.c) + dx, tileCenter(t.r) + dz];
  };

  for (const t of tiles) {
    const y = t.top;
    if (t.bay) continue;
    if (t.ring === 0) {
      for (let i = 0; i < 4 + rng() * 4; i++) { const [x, z] = inTile(t, 10.5); if (clear(x, z, 0.6)) M.rock(b, x, y, z, 0.25 + rng() * 0.4, rng, rng() < 0.5 ? P.stone : P.stoneDark); }
      for (let i = 0; i < 2; i++) { const [x, z] = nearEdge(t); if (clear(x, z, 1)) M.bush(b, x, y, z, 0.6 + rng() * 0.5, rng); }
      if (rng() < 0.35) { const [x, z] = nearEdge(t); if (clear(x, z, 2)) { M.roundTree(b, x, y, z, 4.5 + rng() * 2, rng); addObs(x, z, 0.6); } }
    } else if (t.ring === 1) {
      const clusters = 3 + (rng() < 0.5 ? 1 : 0);
      for (let k = 0; k < clusters; k++) {
        const cx = tileCenter(t.c) + (rng() < 0.5 ? -1 : 1) * (7.5 + rng() * 2.5);
        const cz = tileCenter(t.r) + (rng() < 0.5 ? -1 : 1) * (7.5 + rng() * 2.5);
        for (let i = 0; i < 4 + rng() * 4; i++) {
          const x = cx + (rng() - 0.5) * 6.5, z = cz + (rng() - 0.5) * 6.5;
          if (Math.abs(x - tileCenter(t.c)) > 11.2 || Math.abs(z - tileCenter(t.r)) > 11.2 || !clear(x, z, 1.2)) continue;
          if (rng() < 0.55) M.conifer(b, x, y, z, 5 + rng() * 3.5, rng); else M.roundTree(b, x, y, z, 4.5 + rng() * 2.5, rng);
          addObs(x, z, 0.7);
        }
        for (let i = 0; i < 3; i++) { const x = cx + (rng() - 0.5) * 9, z = cz + (rng() - 0.5) * 9; if (Math.abs(x - tileCenter(t.c)) < 11 && Math.abs(z - tileCenter(t.r)) < 11 && clear(x, z, 0.8)) M.bush(b, x, y, z, 0.5 + rng() * 0.6, rng); }
      }
      for (let i = 0; i < 3; i++) { const [x, z] = inTile(t, 10); if (clear(x, z, 0.5)) M.rock(b, x, y, z, 0.3 + rng() * 0.3, rng); }
    } else if (t.ring === 2) {
      const feats = 2 + Math.floor(rng() * 2);
      for (let i = 0; i < feats; i++) {
        const [x, z] = nearEdge(t);
        if (!clear(x, z, 2.5)) continue;
        const k = rng();
        if (k < 0.4) { M.column(b, x, y, z, 1.5 + rng() * 3, rng); addObs(x, z, 0.9); }
        else if (k < 0.62) M.column(b, x, y, z, 3 + rng() * 2, rng, true);
        else {
          const rot = Math.abs(x - tileCenter(t.c)) > Math.abs(z - tileCenter(t.r)) ? Math.PI / 2 : 0;
          M.wall(b, x, y, z, 4 + rng() * 4, 1.4 + rng(), rot, rng);
        }
      }
      for (let i = 0; i < 4; i++) { const [x, z] = inTile(t, 10.5); if (clear(x, z, 0.5)) M.rock(b, x, y, z, 0.2 + rng() * 0.35, rng, P.stone); }
      if (rng() < 0.5) { const [x, z] = nearEdge(t); if (clear(x, z, 1)) M.bush(b, x, y, z, 0.5 + rng() * 0.4, rng); }
    }
  }

  // ---- the stone circle ----
  const stones = circleStones();
  const yC = RING_TOP[3];
  for (const s of stones) M.menhir(b, s.x, yC, s.z, 3.8 + rng() * 1.6, s.a + Math.PI / 2, rng);
  // lintels on three pairs, like a ruined henge
  for (const i of [1, 6, 10]) {
    const a0 = stones[i], a1 = stones[(i + 1) % stones.length];
    const mx = (a0.x + a1.x) / 2, mz = (a0.z + a1.z) / 2;
    b.add(new THREE.BoxGeometry(Math.hypot(a1.x - a0.x, a1.z - a0.z) + 1.4, 0.7, 1.0), P.stone,
      { pos: [mx, yC + 5.0, mz], rot: [0, -Math.atan2(a1.z - a0.z, a1.x - a0.x), 0.03], jitter: 0.08 });
  }
  // altar
  b.add(new THREE.CylinderGeometry(3.0, 3.2, 0.4, 12), P.stoneDark, { pos: [0, yC + 0.2, 0] });
  b.add(new THREE.BoxGeometry(3.6, 0.9, 2.0), P.stoneLight, { pos: [0, yC + 0.85, 0], rot: [0, 0.4, 0], jitter: 0.06 });
  b.add(new THREE.OctahedronGeometry(0.45, 0), 0xbff7e6, { pos: [0, yC + 2.1, 0], scale: [0.7, 1.4, 0.7], glow: 1.2 });

  // ---- workshop bays: fenced plots with benches, crates, a hoist, an archery butt ----
  const bayOwner = [[0, 7, 0], [0, 0, 1], [7, 0, 2], [7, 7, 3]];
  for (const [c, r, team] of bayOwner) {
    const cx = tileCenter(c), cz = tileCenter(r), y = BAY_TOP;
    const sx = c === 0 ? 1 : -1, sz = r === 0 ? 1 : -1; // toward the board
    const lim = 11.2;
    // fence along the two inner sides
    for (let i = 0; i <= 8; i++) {
      const t = -lim + (i / 8) * lim * 2;
      M.fencePost(b, cx + sx * lim, y, cz + t, rng);
      M.fencePost(b, cx + t, y, cz + sz * lim, rng);
      if (i < 8) {
        const t2 = -lim + ((i + 1) / 8) * lim * 2;
        if (!(i === 4)) M.rail(b, cx + sx * lim, cz + t, cx + sx * lim, cz + t2, y + 0.75);
        if (!(i === 3)) M.rail(b, cx + t, cz + sz * lim, cx + t2, cz + sz * lim, y + 0.75);
      }
    }
    M.workbench(b, cx - sx * 4, y, cz + sz * 3, 0);
    M.crate(b, cx - sx * 7.5, y, cz - sz * 7, 1.3, 0.3); M.crate(b, cx - sx * 6, y, cz - sz * 7.6, 1.0, 0.9); M.crate(b, cx - sx * 7.0, y + 1.3, cz - sz * 7.1, 0.9, 0.1);
    M.barrel(b, cx - sx * 8.5, y, cz - sz * 4, 1.3); M.barrel(b, cx - sx * 8.3, y, cz - sz * 2.4, 1.2);
    M.logPile(b, cx + sx * 2, y, cz - sz * 8, Math.PI / 2);
    M.frame(b, cx + sx * 4, y, cz - sz * 2, 0.6);
    M.target(b, cx + sx * 6.5, y, cz + sz * 6.5, Math.PI / 4);
    M.target(b, cx + sx * 2.5, y, cz + sz * 8, Math.PI / 4);
    if (team === 3) M.banner(b, cx - sx * 2, y, cz - sz * 3, new THREE.Color(TEAMS[3].hex).lerp(new THREE.Color(P.stoneDark), 0.5), 3.0, true);
    else M.banner(b, cx - sx * 2, y, cz - sz * 3, TEAMS[team].hex, 3.6);
  }

  // ---- rubble of the knocked-out yellow keeps ----
  for (const k of sc.rubble) M.rubbleKeep(b, k.x, groundY(k.x, k.z), k.z, rng, TEAMS[3].hex);

  const sceneryGeo = b.build();
  const sceneryMat = unitMaterial({ flat: true, rim: 0 });
  const scenery = new THREE.Mesh(sceneryGeo, sceneryMat);
  scenery.castShadow = true; scenery.receiveShadow = true;
  scene.add(scenery);
  out.counts.sceneryTris = sceneryGeo.attributes.position.count / 3;

  // ---- instanced grass tufts ----
  const grass = buildGrass(tiles, rng, sc);
  scene.add(grass.mesh);
  out.grass = grass;
  out.counts.grassTufts = grass.count;
  const flowers = buildFlowers(tiles, rng);
  scene.add(flowers);
  out.counts.flowers = flowers.count;

  // ---- faint rune glow at the altar: the only standing light on the board ----
  const runeMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(P.arcane) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 vUv; uniform float uTime; uniform vec3 uColor;
      void main(){ float r = length(vUv); float a = atan(vUv.y, vUv.x);
        float ring = smoothstep(.03, 0., abs(r - .82)) + smoothstep(.02, 0., abs(r - .93)) * .7;
        float ticks = step(.6, fract(a * 24. / 6.2832)) * smoothstep(.02, 0., abs(r - .875)) * 1.6;
        float core = exp(-r * r * 9.) * .35;
        float pulse = .7 + .3 * sin(uTime * 1.7);
        gl_FragColor = vec4(uColor * (ring * .45 + ticks * .35 + core) * pulse, 1.); }`,
  });
  const rune = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), runeMat);
  rune.rotation.x = -Math.PI / 2; rune.position.y = yC + 0.42;
  scene.add(rune);
  out.rune = runeMat;
  return out;
}

function buildGrass(tiles, rng, sc) {
  // One tuft: 7 blades, each a triangle. aH runs 0 at the root to 1 at the tip.
  const pos = [], hgt = [];
  for (let i = 0; i < 7; i++) {
    const a = rng() * Math.PI * 2, r = rng() * 0.28, w = 0.05 + rng() * 0.035, h = 0.42 + rng() * 0.4, lean = (rng() - 0.3) * 0.35;
    const x = Math.cos(a) * r, z = Math.sin(a) * r, ca = Math.cos(a + 1.57), sa = Math.sin(a + 1.57);
    pos.push(x - ca * w, 0, z - sa * w, x + ca * w, 0, z + sa * w, x + Math.cos(a) * lean, h, z + Math.sin(a) * lean);
    hgt.push(0, 0, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hgt, 1));
  const dens = [520, 560, 300, 60];
  const tint = [[0.45, 0.5, 0.29], [0.3, 0.4, 0.23], [0.42, 0.45, 0.28], [0.4, 0.44, 0.27]];
  const list = [];
  for (const t of tiles) {
    const n = t.bay ? 30 : dens[t.ring];
    for (let i = 0; i < n; i++) {
      // clumped placement: bias toward noise blobs so grass is not an even carpet
      let x = tileCenter(t.c) + (rng() * 2 - 1) * 11.3, z = tileCenter(t.r) + (rng() * 2 - 1) * 11.3;
      if (t.bay) { const sx = t.c === 0 ? -1 : 1, sz = t.r === 0 ? -1 : 1; x = tileCenter(t.c) + sx * (8 + rng() * 3.2); z = tileCenter(t.r) + (rng() * 2 - 1) * 11; }
      if (!t.bay && t.ring === 3 && Math.hypot(x, z) < 21) continue;
      const s = 0.6 + rng() * 0.5;
      const base = t.bay ? [0.4, 0.42, 0.25] : tint[t.ring];
      const v = 0.85 + rng() * 0.3;
      list.push({ x, z, y: t.top, s, rot: rng() * 6.28, c: base.map((q) => q * v) });
    }
  }
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide });
  const uniforms = { uTime: { value: 0 } };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aH; uniform float uTime; varying float vH;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vH = aH;
        vec2 ip = instanceMatrix[3].xz;
        float wv = sin(uTime * 1.6 + ip.x * .21 + ip.y * .17) + .5 * sin(uTime * 2.7 + ip.x * .5);
        transformed.x += wv * aH * .07; transformed.z += wv * aH * .04;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vH;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(.62, 1.1, vH);')
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  const mesh = new THREE.InstancedMesh(g, mat, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
  list.forEach((p, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rot);
    m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, col.setRGB(p.c[0], p.c[1], p.c[2], THREE.SRGBColorSpace));
  });
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return { mesh, uniforms, count: list.length };
}

function buildFlowers(tiles, rng) {
  const g = new THREE.IcosahedronGeometry(0.11, 0);
  const list = [];
  for (const t of tiles) {
    if (t.bay || t.ring > 1) continue;
    const n = t.ring === 0 ? 70 : 20;
    for (let i = 0; i < n; i++) {
      // flowers grow in small drifts
      const cx = tileCenter(t.c) + (rng() * 2 - 1) * 10, cz = tileCenter(t.r) + (rng() * 2 - 1) * 10;
      const c = P.flowers[Math.floor(rng() * (t.ring === 0 ? 4 : 2))];
      for (let k = 0; k < 4; k++) list.push({ x: cx + (rng() - 0.5) * 2.4, z: cz + (rng() - 0.5) * 2.4, y: t.top + 0.35 + rng() * 0.25, c });
    }
  }
  const mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.8 }), list.length);
  const m = new THREE.Matrix4(), col = new THREE.Color();
  list.forEach((p, i) => {
    m.makeTranslation(p.x, p.y, p.z);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, col.set(p.c));
  });
  mesh.receiveShadow = true;
  return mesh;
}

// Material for everything built with models.Builder: vertex colors, team color through
// instanceColor where teamMask = 1, emissive where glow > 0, and an optional team rim light.
export function unitMaterial({ flat = true, rim = 0.35 } = {}) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, flatShading: flat });
  const uniforms = { uGlow: { value: new THREE.Color(P.arcane) }, uRim: { value: rim }, uGlowMul: { value: 1 } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float teamMask; attribute float glow; varying float vGlow; varying vec3 vTeam;`)
      .replace('#include <color_vertex>', `
        vColor = vec3(1.0);
        vColor.xyz = color.xyz;
        vTeam = vec3(0.);
        #ifdef USE_INSTANCING_COLOR
          vColor.xyz = mix(color.xyz, instanceColor.xyz, teamMask);
          vTeam = instanceColor.xyz;
        #endif
        vGlow = glow;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vGlow; varying vec3 vTeam; uniform vec3 uGlow; uniform float uRim; uniform float uGlowMul;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += uGlow * vGlow * uGlowMul;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { float fr = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 3.);
          totalEmissiveRadiance += vTeam * fr * uRim; }`);
  };
  mat.userData.uniforms = uniforms;
  return mat;
}
