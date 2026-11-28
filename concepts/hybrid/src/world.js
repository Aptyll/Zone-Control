// Builds and draws the hybrid concept scene with three.js.
// Everything here is display only; the battle itself comes from sim.js.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import * as S from './shapes.js';
import * as M from './materials.js';
import { GROUND, TEAMS, ACCENT, CRYSTAL, hexToRgb } from './palette.js';
import { BUNKERS, WATCHTOWER, CRYSTALS, OLD_SCORCH, RING_UNIT, TILES, TILE, HALF, tileRing, isBay, bayOwner, ringAt, RALLY, UNIT_NAME } from './scenario.js';
import { makeHoloTexture } from './holo.js';
import { UNIT, rng } from './sim.js';

const TEAM_TOP = TEAMS.map((t) => hexToRgb(t.top));
const TEAM_LIGHT = TEAMS.map((t) => hexToRgb(t.light));
const lin = (c) => c.map((v) => Math.pow(v, 2.2));
const TEAM_LIGHT_LIN = TEAM_LIGHT.map(lin);
const TEAM_TOP_LIN = TEAM_TOP.map(lin);
const rgbLin = (hex) => lin(hexToRgb(hex));

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const UPY = new THREE.Vector3(0, 1, 0);

// Pool of instanced pieces with per-instance team color and flash.
class PiecePool {
  constructor(geo, mat, cap) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.flash = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iColor', this.color);
    geo.setAttribute('iFlash', this.flash);
    this.mesh.frustumCulled = false;
    this.cap = cap;
    this.n = 0;
  }
  begin() { this.n = 0; }
  push(x, y, z, yaw, sx, sy, sz, rgb, flash = 0, pitch = 0, roll = 0) {
    if (this.n >= this.cap) return;
    tmpE.set(roll, yaw, pitch, 'YZX');
    tmpQ.setFromEuler(tmpE);
    tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS.set(sx, sy, sz));
    this.mesh.setMatrixAt(this.n, tmpM);
    this.color.setXYZ(this.n, rgb[0], rgb[1], rgb[2]);
    this.flash.setX(this.n, flash);
    this.n++;
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.color.needsUpdate = true;
    this.flash.needsUpdate = true;
  }
}

// Instanced flat things (shadows, rings, streaks) with an optional instance color.
class FlatPool {
  constructor(geo, mat, cap, colored) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (colored) this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.cap = cap;
    this.n = 0;
    this.c = new THREE.Color();
  }
  begin() { this.n = 0; }
  pushM(m, rgb) {
    if (this.n >= this.cap) return;
    this.mesh.setMatrixAt(this.n, m);
    if (rgb) this.mesh.instanceColor.setXYZ(this.n, rgb[0], rgb[1], rgb[2]);
    this.n++;
  }
  pushFlat(x, y, z, sx, sz, yaw = 0, rgb) {
    tmpQ.setFromAxisAngle(UPY, yaw);
    tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS.set(sx, 1, sz));
    this.pushM(tmpM, rgb);
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

class PointPool {
  constructor(mat, cap) {
    this.cap = cap;
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 4);
    this.size = new Float32Array(cap);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('psize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.n = 0;
  }
  begin() { this.n = 0; }
  push(x, y, z, r, g, b, a, size) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = a;
    this.size[i] = size;
  }
  end() {
    this.geo.setDrawRange(0, this.n);
    for (const k of ['position', 'pcolor', 'psize']) this.geo.attributes[k].needsUpdate = true;
  }
}

export class World {
  constructor(canvas, opts = {}) {
    this.opts = opts;
    this.rand = rng(1234);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(opts.dpr ?? window.devicePixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color().setRGB(...rgbLin(GROUND.void));
    this.camera = new THREE.PerspectiveCamera(30, 16 / 9, 5, 2000);
    this.camState = { x: 0, z: 0, dist: 120, pitch: 57 };
    this.shake = 0;
    this.flash = 0;
    this.time = 0;
    this.effects = []; // short-lived visual effects
    this.scorches = OLD_SCORCH.map((s) => ({ ...s, life: Infinity }));
    this.glows = [];
    this.labels = []; // floating "+N" texts, read by the HUD
    this.selected = new Set();

    this.buildBoard();
    this.buildStructures();
    this.buildStaticShadow();
    this.buildPools();
    this.buildPost();
    this.buildPreview();
  }

  // ---------------------------------------------------------------- static scene
  buildBoard() {
    const scene = this.scene;
    // 60 tile pieces (plus 4 recessed bays), each a slab with a beveled top, separated by grooves.
    const GAP = 0.42, BEV = 0.55, BEVH = 0.22, FLOOR = -0.8, BAYDROP = -0.55;
    const pos = [], ring = [], tile = [], kind = [], owner = [], tc = [];
    const push = (tri, r, t, k, o, x0, z0) => {
      for (const v of tri) {
        pos.push(v[0], v[1], v[2]); ring.push(r); tile.push(t); kind.push(k); owner.push(o);
        tc.push((v[0] - x0) / TILE, (v[2] - z0) / TILE);
      }
    };
    // Emit a quad with the winding that faces `up` (or outward).
    const quad = (a, b, c, d, r, t, k, o, x0, z0, out) => {
      const n = new THREE.Vector3().crossVectors(new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), new THREE.Vector3(...c).sub(new THREE.Vector3(...a)));
      if (n.dot(new THREE.Vector3(...out)) < 0) { push([a, c, b], r, t, k, o, x0, z0); push([a, d, c], r, t, k, o, x0, z0); }
      else { push([a, b, c], r, t, k, o, x0, z0); push([a, c, d], r, t, k, o, x0, z0); }
    };
    const slab = (x0, z0, x1, z1, y, r, t, o, tx0, tz0, bev = BEV, bevh = BEVH) => {
      const ox0 = x0, ox1 = x1, oz0 = z0, oz1 = z1;
      const ix0 = x0 + bev, ix1 = x1 - bev, iz0 = z0 + bev, iz1 = z1 - bev;
      const top = [[ix0, y, iz0], [ix1, y, iz0], [ix1, y, iz1], [ix0, y, iz1]];
      const mid = [[ox0, y - bevh, oz0], [ox1, y - bevh, oz0], [ox1, y - bevh, oz1], [ox0, y - bevh, oz1]];
      const bot = mid.map((v) => [v[0], FLOOR, v[2]]);
      quad(...top, r, t, 0, o, tx0, tz0, [0, 1, 0]);
      const outs = [[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]];
      for (let e = 0; e < 4; e++) {
        const f = (e + 1) % 4;
        quad(mid[e], mid[f], top[f], top[e], r, t, 1, o, tx0, tz0, [outs[e][0], 0.7, outs[e][2]]);
        quad(bot[e], bot[f], mid[f], mid[e], r, t, 2, o, tx0, tz0, outs[e]);
      }
    };
    let t = 0;
    for (let j = 0; j < TILES; j++) for (let i = 0; i < TILES; i++, t++) {
      const x0 = -HALF + i * TILE, z0 = -HALF + j * TILE;
      if (isBay(i, j)) slab(x0 + GAP, z0 + GAP, x0 + TILE - GAP, z0 + TILE - GAP, BAYDROP, 4, t, bayOwner(i, j), x0, z0, 0.35, 0.18);
      else slab(x0 + GAP, z0 + GAP, x0 + TILE - GAP, z0 + TILE - GAP, 0, tileRing(i, j), t, 0, x0, z0);
    }
    // The frame: a raised beveled rim around the board, so the map reads as one assembled board.
    const F0 = HALF + 0.3, F1 = HALF + 5.5, FY = 0.45;
    for (const [x0, z0, x1, z1] of [[-F1, -F1, F1, -F0], [-F1, F0, F1, F1], [-F1, -F0, -F0, F0], [F0, -F0, F1, F0]]) {
      slab(x0, z0, x1, z1, FY, 5, 99, 0, x0, z0, 0.5, 0.25);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('ring', new THREE.Float32BufferAttribute(ring, 1));
    g.setAttribute('tile', new THREE.Float32BufferAttribute(tile, 1));
    g.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 1));
    g.setAttribute('owner', new THREE.Float32BufferAttribute(owner, 1));
    g.setAttribute('tc', new THREE.Float32BufferAttribute(tc, 2));
    g.computeVertexNormals();
    this.groundMat = M.groundMaterial();
    const ground = new THREE.Mesh(g, this.groundMat);
    ground.renderOrder = 0;
    scene.add(ground);

    // Groove floor and the board's body below it, plus ring-border light strips in the grooves.
    const under = [];
    const floor = new THREE.BoxGeometry(2 * F1, 6, 2 * F1).translate(0, FLOOR - 3, 0);
    under.push(floor);
    const strips = [];
    const stripCol = [];
    for (let k = 1; k <= 3; k++) {
      const h = HALF - k * TILE;
      const c = rgbLin(GROUND.ringLine[k]).map((v) => v * 0.55);
      for (const [x, z, sx, sz] of [[0, -h, 2 * h + 0.25, 0.22], [0, h, 2 * h + 0.25, 0.22], [-h, 0, 0.22, 2 * h + 0.25], [h, 0, 0.22, 2 * h + 0.25]]) {
        const b = new THREE.BoxGeometry(sx, 0.05, sz).translate(x, FLOOR + 0.03, z).toNonIndexed();
        b.deleteAttribute('uv'); b.deleteAttribute('normal');
        const cols = new Float32Array(b.attributes.position.count * 3);
        for (let q = 0; q < cols.length; q += 3) cols.set(c, q);
        b.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        strips.push(b);
      }
    }
    const floorMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...rgbLin(GROUND.groove)) });
    scene.add(new THREE.Mesh(mergeGeometries(under), floorMat));
    const stripMesh = new THREE.Mesh(mergeGeometries(strips), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    scene.add(stripMesh);
    // A soft dark pool under the board.
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), M.shadowMaterial(0.8));
    pool.scale.set(330, 1, 330);
    pool.position.set(6, -9.9, 8);
    scene.add(pool);

    // Holo layer: tile labels, tile corner marks, bay labels and your rally line, in one texture.
    const tex = makeHoloTexture();
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const holo = new THREE.Mesh(new THREE.PlaneGeometry(2 * (HALF + 2), 2 * (HALF + 2)).rotateX(-Math.PI / 2), M.holoMaterial(tex, 1));
    holo.position.y = 0.04;
    holo.renderOrder = 1;
    scene.add(holo);
  }

  buildStructures() {
    const scene = this.scene;
    this.pieceMat = M.pieceMaterial({ recv: true });
    this.staticMat = M.pieceMaterial({ recv: true });
    this.staticMat.transparent = false;

    // Bunkers and the watchtower are static, so they are baked into one mesh: one draw call.
    this.bunkers = BUNKERS.map((b) => ({ ...b, dip: 0 }));
    const parts = [];
    const bake = (geo, x, z, yaw, rgb) => {
      const g = geo.clone();
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(UPY, yaw), new THREE.Vector3(1, 1, 1)));
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set(rgb, i * 3);
      g.setAttribute('iColor', new THREE.BufferAttribute(col, 3));
      g.setAttribute('iFlash', new THREE.BufferAttribute(new Float32Array(n), 1));
      parts.push(g);
    };
    const bunkerGeos = {};
    for (const b of this.bunkers) {
      const geo = bunkerGeos[b.emblem] ??= S.bunkerGeo(b.emblem);
      bake(geo, b.x, b.z, 0, TEAM_TOP[b.team]);
    }
    bake(S.watchtowerGeo(), WATCHTOWER.x, WATCHTOWER.z, 0.2, [0.5, 0.5, 0.5]);
    this.staticMesh = new THREE.Mesh(mergeGeometries(parts), this.staticMat);
    this.staticMesh.renderOrder = 2;
    this.staticMesh.layers.enable(1);
    scene.add(this.staticMesh);

    // Damage: cracks on the roof, smoke and small fires (drawn in update).
    const crackMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...rgbLin('#07090C')) });
    const cracks = [];
    for (const b of this.bunkers.filter((b) => b.hp < 0.5)) {
      for (const [a, l, ox, oz] of [[0.6, 2.2, -0.2, 0.1], [-0.9, 1.6, 0.5, -0.4], [2.1, 1.2, -0.6, 0.6]]) {
        cracks.push(new THREE.BoxGeometry(l, 0.02, 0.09).rotateY(a).translate(b.x + ox, 1.68, b.z + oz));
      }
    }
    if (cracks.length) scene.add(new THREE.Mesh(mergeGeometries(cracks), crackMat));

    // Watchtower beacon in the holder's color: one of the few lit things on the board.
    const holder = TEAM_LIGHT_LIN[WATCHTOWER.holder];
    const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...holder.map((v) => v * 1.6)), toneMapped: false });
    this.beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), beaconMat);
    this.beacon.position.set(WATCHTOWER.x, 4.85, WATCHTOWER.z);
    this.beacon.scale.y = 1.4;
    scene.add(this.beacon);
    const capRing = new THREE.Mesh(new THREE.RingGeometry(5.8, 6.05, 96).rotateX(-Math.PI / 2), M.glowBasic(0.5));
    capRing.material.color.setRGB(...holder.map((v) => v * 0.6));
    capRing.position.set(WATCHTOWER.x, 0.05, WATCHTOWER.z);
    scene.add(capRing);

    // Crystals: faceted gems with a glow pool on the ground.
    this.crystals = CRYSTALS.map((c, i) => ({ ...c, phase: i * 1.7 }));
    this.gemPool = new PiecePool(S.gemGeo(), M.gemMaterial(), this.crystals.length);
    scene.add(this.gemPool.mesh);
    this.gemShadow = new FlatPool(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), M.shadowMaterial(0.5), 32, false);
    this.gemShadow.mesh.renderOrder = 2;
    this.gemShadow.begin();
    for (const c of this.crystals) this.gemShadow.pushFlat(c.x + 0.9, 0.02, c.z + 0.5, 1.8 * CRYSTAL[c.k].size, 1.8 * CRYSTAL[c.k].size);
    this.gemShadow.end();
    scene.add(this.gemShadow.mesh);
  }

  // Real shadows from the static structures, rendered once into a depth map from the key light.
  buildStaticShadow() {
    const size = 4096;
    const rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true });
    rt.depthTexture = new THREE.DepthTexture(size, size);
    rt.depthTexture.type = THREE.UnsignedIntType;
    const cam = new THREE.OrthographicCamera(-150, 150, 150, -150, 1, 460);
    cam.position.copy(M.KEY_DIR).multiplyScalar(230);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    cam.layers.set(1);
    const depthMat = new THREE.MeshBasicMaterial({ colorWrite: false });
    const prev = this.scene.overrideMaterial;
    this.scene.overrideMaterial = depthMat;
    this.renderer.setRenderTarget(rt);
    this.renderer.clear();
    this.renderer.render(this.scene, cam);
    this.renderer.setRenderTarget(null);
    this.scene.overrideMaterial = prev;
    const mat = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    for (const m of [this.groundMat, this.pieceMat, this.staticMat]) {
      m.uniforms.uShadowMap.value = rt.depthTexture;
      m.uniforms.uShadowMat.value.copy(mat);
      m.uniforms.uShadowTexel.value = 1 / size;
      m.uniforms.uShadowOn.value = 1;
    }
    this.shadowRT = rt;
  }

  buildPools() {
    const scene = this.scene;
    const pm = this.pieceMat;
    this.pools = {
      trooper: new PiecePool(S.trooperGeo(), pm, 1400),
      raider: new PiecePool(S.raiderGeo(), pm, 800),
      brute: new PiecePool(S.bruteGeo(), pm, 800),
      sniper: new PiecePool(S.sniperGeo(), pm, 600),
      hull: new PiecePool(S.howitzerHullGeo(), pm, 400),
      turret: new PiecePool(S.howitzerTurretGeo(), pm, 400),
      builder: new PiecePool(S.builderGeo(), pm, 32),
      shard: new PiecePool(S.shardGeo(), pm, 4000),
    };
    for (const p of Object.values(this.pools)) { p.mesh.renderOrder = 5; scene.add(p.mesh); }

    const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shadows = new FlatPool(flat, M.shadowMaterial(0.42), 400, false);
    this.shadows.mesh.renderOrder = 3;
    scene.add(this.shadows.mesh);

    this.selRings = new FlatPool(new THREE.RingGeometry(0.88, 1, 32).rotateX(-Math.PI / 2), M.glowBasic(0.22), 1200, true);
    this.selRings.mesh.renderOrder = 4;
    scene.add(this.selRings.mesh);
    this.thinRings = new FlatPool(new THREE.RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2), M.glowBasic(1), 600, true);
    this.thinRings.mesh.renderOrder = 6;
    scene.add(this.thinRings.mesh);
    this.thickRings = new FlatPool(new THREE.RingGeometry(0.84, 1, 96).rotateX(-Math.PI / 2), M.glowBasic(1), 200, true);
    this.thickRings.mesh.renderOrder = 6;
    scene.add(this.thickRings.mesh);
    this.streaks = new FlatPool(new THREE.BoxGeometry(1, 1, 1), M.glowBasic(1), 3000, true);
    this.streaks.mesh.renderOrder = 7;
    scene.add(this.streaks.mesh);

    const scale = 1;
    this.glowPts = new PointPool(M.pointsMaterial(true, scale), 12000);
    this.glowPts.points.renderOrder = 8;
    this.smokePts = new PointPool(M.pointsMaterial(false, scale), 3000);
    this.smokePts.points.renderOrder = 7;
    scene.add(this.smokePts.points);
    scene.add(this.glowPts.points);

    // Nuke pieces (created on demand).
    this.nukeFx = [];
  }

  buildPost() {
    const r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: Number(new URLSearchParams(location.search).get('msaa') ?? 0) });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // Bloom only catches values above 1.0, which only shots, sparks and the nuke write. Kept low.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.32, 0.3, 1.0);
    this.composer.addPass(this.bloom);
    this.finish = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uFlash: { value: 0 }, uAspect: { value: 16 / 9 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform float uFlash; uniform float uAspect; varying vec2 vUv;
        void main() {
          vec4 c = texture2D(tDiffuse, vUv);
          vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
          float v = 1.0 - smoothstep(0.55, 1.35, length(q));
          c.rgb *= mix(0.55, 1.0, v);
          c.rgb = mix(c.rgb, vec3(1.0, 0.97, 0.9), uFlash);
          gl_FragColor = c;
        }
      `,
    });
    this.composer.addPass(this.finish);
    this.composer.addPass(new OutputPass());
    this.composer.addPass(new SMAAPass());
  }

  resize(w, h) {
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    // The HUD console covers the bottom of the screen, so the camera's centre is lifted to the
    // middle of the open area above it.
    this.camera.setViewOffset(w, h, 0, Math.round(h * 0.1), w, h);
    this.camera.updateProjectionMatrix();
    this.finish.uniforms.uAspect.value = w / h;
    const px = this.renderer.getDrawingBufferSize(new THREE.Vector2()).y;
    const s = px / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.glowPts.points.material.uniforms.uScale.value = s;
    const buf = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const dpr = this.renderer.getPixelRatio();
    for (const m of [this.pieceMat, this.staticMat]) {
      m.uniforms.uRes.value.copy(buf);
      m.uniforms.uOutlinePx.value = 1.25 * dpr;
    }
    this.smokePts.points.material.uniforms.uScale.value = s;
  }

  setCamera(c) { Object.assign(this.camState, c); }

  applyCamera() {
    const c = this.camState;
    const pitch = (c.pitch * Math.PI) / 180;
    let sx = 0, sz = 0;
    if (this.shake > 0) {
      const k = this.shake;
      sx = Math.sin(this.time * 71) * k; sz = Math.cos(this.time * 53) * k;
    }
    const tx = c.x + sx, tz = c.z + sz;
    this.camera.position.set(tx, Math.sin(pitch) * c.dist, tz + Math.cos(pitch) * c.dist);
    this.camera.lookAt(tx, 0, tz);
    this.camera.updateMatrixWorld();
  }

  // ---------------------------------------------------------------- effects
  addEffect(e) { this.effects.push(e); }

  consume(sim) {
    const r = this.rand;
    for (const e of sim.fx) {
      if (e.type === 'muzzle') {
        const c = TEAM_LIGHT_LIN[e.team];
        const big = e.unit === 'howitzer' ? 1.8 : e.unit === 'sniper' ? 1.0 : 0.6;
        this.addEffect({ kind: 'flash', x: e.x, y: e.y + 0.3, z: e.z, c, size: big, life: 0.07, t: 0 });
      } else if (e.type === 'beam') {
        this.addEffect({ kind: 'beam', ...e, life: 0.2, t: 0 });
      } else if (e.type === 'death') {
        const c = TEAM_TOP[e.team];
        const n = e.unit === 'howitzer' ? 16 : e.unit === 'brute' ? 11 : 8;
        const nuke = e.cause === 'nuke';
        for (let i = 0; i < n; i++) {
          const a = (nuke ? e.angle : r() * 6.283) + (nuke ? (r() - 0.5) * 1.2 : 0);
          const sp = nuke ? 8 + r() * 10 : 2 + r() * 3.5;
          this.addEffect({
            kind: 'shard', x: e.x, y: 0.4, z: e.z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 2.5 + r() * 4,
            yaw: r() * 6, spin: (r() - 0.5) * 20, c, s: (e.unit === 'howitzer' ? 1.6 : 1.0) * (0.7 + r() * 0.6), life: nuke ? 1.4 : 0.75 + r() * 0.3, t: 0,
          });
        }
        this.addEffect({ kind: 'flash', x: e.x, y: 0.6, z: e.z, c: [2, 2, 2], size: e.unit === 'howitzer' ? 3.2 : 1.8, life: 0.12, t: 0 });
        this.addEffect({ kind: 'flash', x: e.x, y: 0.5, z: e.z, c: TEAM_LIGHT_LIN[e.team].map((v) => v * 1.0), size: 2.4, life: 0.3, t: 0 });
        this.scorches.push({ x: e.x, z: e.z, r: e.unit === 'howitzer' ? 2.2 : 1.3, a: 0.6, life: 10, t: 0 });
        if (e.byYou && !nuke) this.labels.push({ x: e.x, y: 1.2, z: e.z, text: `+${e.bounty}`, t: 0, life: 1.1 });
      } else if (e.type === 'shell') {
        const c = TEAM_LIGHT_LIN[e.team];
        this.addEffect({ kind: 'flash', x: e.x, y: 0.5, z: e.z, c: [4, 3.4, 2.6], size: 6, life: 0.16, t: 0 });
        this.addEffect({ kind: 'shock', x: e.x, z: e.z, r: 2.6, c: c.map((v) => v * 2.2), life: 0.28, t: 0, thick: true });
        this.addEffect({ kind: 'glow', x: e.x, z: e.z, r: 4, c: [1.0, 0.6, 0.3], w: 0.5, life: 0.35, t: 0 });
        for (let i = 0; i < 12; i++) {
          const a = r() * 6.283, sp = 3 + r() * 5;
          this.addEffect({ kind: 'ember', x: e.x, y: 0.3, z: e.z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 3 + r() * 5, c: [2.4, 1.3, 0.5], size: 0.5, life: 0.5 + r() * 0.3, t: 0, g: 14 });
        }
        for (let i = 0; i < 3; i++) this.addEffect({ kind: 'smoke', x: e.x + (r() - 0.5), y: 0.6, z: e.z + (r() - 0.5), vy: 0.8 + r(), size: 2 + r() * 1.5, grow: 2, life: 1.2 + r() * 0.6, t: 0, a: 0.32 });
        this.scorches.push({ x: e.x, z: e.z, r: 2.6, a: 0.55, life: 12, t: 0 });
      } else if (e.type === 'hit') {
        // Small team-colored sparks where a shot lands: the fights' "contact" moments.
        const c = TEAM_LIGHT_LIN[e.team];
        for (let i = 0; i < 3; i++) {
          const a = r() * 6.283, sp = 2 + r() * 3;
          this.addEffect({ kind: 'ember', x: e.x, y: 0.5, z: e.z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 1.5 + r() * 2.5, c: c.map((v) => v * 1.6), size: 0.28, life: 0.22 + r() * 0.12, t: 0, g: 12 });
        }
      } else if (e.type === 'frost') {
        const c = rgbLin(ACCENT.slow).map((v) => v * 1.8);
        for (let i = 0; i < 4; i++) {
          const a = r() * 6.283;
          this.addEffect({ kind: 'ember', x: e.x + Math.cos(a) * 0.5, y: 0.15, z: e.z + Math.sin(a) * 0.5, vx: 0, vz: 0, vy: 0.6, c, size: 0.35, life: 0.6, t: 0, g: 0 });
        }
      } else if (e.type === 'nukeLaunch') {
        this.startNuke(e);
      } else if (e.type === 'nukeImpact') {
        this.nukeImpact(e);
      }
    }
    sim.fx.length = 0;
  }

  startNuke(e) {
    const group = new THREE.Group();
    group.position.set(e.x, 0.06, e.z);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 96), M.nukeDiscMaterial());
    disc.rotation.x = -Math.PI / 2;
    disc.scale.setScalar(14);
    disc.renderOrder = 6;
    group.add(disc);
    const rim = new THREE.Mesh(new THREE.RingGeometry(0.965, 1.0, 128).rotateX(-Math.PI / 2), M.glowBasic(1));
    rim.scale.setScalar(14);
    rim.renderOrder = 6;
    group.add(rim);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 70, 12, 1, true).translate(0, 35, 0), M.beamMaterial('#ff6b5b'));
    const beamWide = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 70, 16, 1, true).translate(0, 35, 0), M.beamMaterial('#ff2a2a'));
    beamWide.material.uniforms.uAlpha.value = 0.08;
    group.add(beam, beamWide);
    this.scene.add(group);
    this.nukeFx.push({ ...e, group, disc, rim, beam, beamWide, t: 0, impacted: false });
  }

  nukeImpact(e) {
    const n = this.nukeFx.find((n) => n.x === e.x && n.z === e.z);
    const r = this.rand;
    if (n) { n.impacted = true; this.scene.remove(n.group); }
    this.flash = 0.35;
    this.flashT = 0.09;
    this.shake = 0.6;
    const core = rgbLin(ACCENT.nukeCore), fire = rgbLin(ACCENT.nukeFire);
    // Fireball: a faceted sphere.
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1).toNonIndexed(), M.fireballMaterial());
    ball.geometry.computeVertexNormals();
    ball.position.set(e.x, 0.5, e.z);
    this.scene.add(ball);
    this.addEffect({ kind: 'fireball', mesh: ball, r: e.r, life: 1.3, t: 0, core, fire });
    this.addEffect({ kind: 'shock', x: e.x, z: e.z, r: e.r * 1.05, c: [1.1, 0.85, 0.6], life: 0.5, t: 0, thick: true, ease: true });
    this.addEffect({ kind: 'shock', x: e.x, z: e.z, r: e.r * 1.5, c: fire.map((v) => v * 0.55), life: 0.9, t: 0, thick: true, ease: true });
    this.addEffect({ kind: 'glow', x: e.x, z: e.z, r: e.r * 1.4, c: [1.2, 0.6, 0.3], w: 0.45, life: 1.6, t: 0 });
    for (let i = 0; i < 160; i++) {
      const a = r() * 6.283, sp = 2 + r() * 9;
      this.addEffect({ kind: 'ember', x: e.x + Math.cos(a) * r() * 3, y: 0.5 + r() * 2, z: e.z + Math.sin(a) * r() * 3, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 4 + r() * 10, c: fire.map((v) => v * (1.2 + r() * 1.6)), size: 0.4 + r() * 0.5, life: 1.5 + r() * 2.5, t: 0, g: 3, drag: 1.2 });
    }
    for (let i = 0; i < 70; i++) {
      const a = r() * 6.283, rr = r() * e.r * 0.5;
      this.addEffect({ kind: 'smoke', x: e.x + Math.cos(a) * rr, y: 1 + r() * 4, z: e.z + Math.sin(a) * rr, vy: 1.5 + r() * 3, vx: Math.cos(a) * 1.5, vz: Math.sin(a) * 1.5, size: 5 + r() * 5, grow: 3, life: 3 + r() * 3, t: 0, a: 0.35, delay: 0.25 + r() * 0.5 });
    }
    // Crater with glowing cracks that cool.
    this.scorches.push({ x: e.x, z: e.z, r: e.r * 0.85, a: 0.92, life: Infinity, t: 0 });
    this.addEffect({ kind: 'glow', x: e.x, z: e.z, r: e.r * 0.55, c: [1.0, 0.35, 0.1], w: 0.6, life: 60, t: 0 });
    const crackMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...fire.map((v) => v * 1.4)), toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const parts = [];
    for (let i = 0; i < 11; i++) {
      let a = (i / 11) * 6.283 + r() * 0.4, x = 0, z = 0;
      for (let s = 0; s < 4; s++) {
        const len = 1.6 + r() * 2.2;
        a += (r() - 0.5) * 0.9;
        const nx = x + Math.cos(a) * len, nz = z + Math.sin(a) * len;
        parts.push(new THREE.BoxGeometry(len, 0.03, 0.18 - s * 0.03).rotateY(-a).translate((x + nx) / 2, 0.06, (z + nz) / 2));
        x = nx; z = nz;
      }
    }
    const cracks = new THREE.Mesh(mergeGeometries(parts), crackMat); // one draw call for all cracks
    cracks.position.set(e.x, 0, e.z);
    this.scene.add(cracks);
    this.addEffect({ kind: 'cracks', mat: crackMat, life: 60, t: 0, base: fire });
  }

  // ---------------------------------------------------------------- per frame
  update(sim, dt) {
    this.time += dt;
    this.consume(sim);
    this.shake = Math.max(0, this.shake - dt * 1.2);
    if (this.flashT > 0) { this.flashT -= dt; this.finish.uniforms.uFlash.value = this.flash; } else this.finish.uniforms.uFlash.value = 0;

    const P = this.pools;
    for (const p of Object.values(P)) p.begin();
    this.shadows.begin(); this.selRings.begin(); this.thinRings.begin(); this.thickRings.begin(); this.streaks.begin();
    this.glowPts.begin(); this.smokePts.begin();

    // Units.
    for (const u of sim.units) {
      if (!u.alive) continue;
      const s = UNIT[u.type];
      const px = u.x + Math.cos(u.pushA) * u.push * 0.8, pz = u.z + Math.sin(u.pushA) * u.push * 0.8;
      const yaw = -u.angle;
      const col = TEAM_TOP[u.team];
      const fl = u.flash > 0 ? 0.45 : 0;
      const squash = u.recoil > 0.04 ? 0.9 : 1;
      if (u.type === 'howitzer') {
        P.hull.push(px, 0, pz, yaw, 1, 1, 1, col, fl);
        const rk = u.recoil > 0 ? -0.18 * (u.recoil / 0.08) : 0;
        P.turret.push(px + Math.cos(u.turret) * rk, 0, pz + Math.sin(u.turret) * rk, -u.turret, 1, 1, 1, col, fl);
      } else if (u.type === 'builder') {
        const bob = Math.sin(this.time * 2.4 + u.idleJitter) * 0.1;
        P.builder.push(px, bob, pz, yaw, 1, 1, 1, col, fl);
      } else {
        P[u.type].push(px, 0, pz, yaw, squash, 1, 1, col, fl);
      }
      if (u.selected) this.selRings.pushFlat(px, 0.05, pz, s.radius + 0.28, s.radius + 0.28, 0, [0.8, 0.85, 0.9]);
      if (u.slow > 0) this.glowPts.push(px, 0.2, pz, 0.25, 0.7, 0.9, 0.6, s.radius * 2.2);
    }

    // Projectiles in flight.
    for (const p of sim.projectiles) {
      const f = Math.min(1, p.t / p.dur);
      const c = TEAM_LIGHT_LIN[p.team];
      const dx = p.tx - p.sx, dz = p.tz - p.sz;
      const len = Math.hypot(dx, dz) || 1;
      const yaw = -Math.atan2(dz, dx);
      const x = p.sx + dx * f, z = p.sz + dz * f;
      if (p.kind === 'howitzer') {
        const hgt = p.sy + (1 - f) * 0 + Math.sin(f * Math.PI) * 5.5;
        const vy = Math.cos(f * Math.PI) * 5.5 * Math.PI / len;
        tmpE.set(0, yaw, Math.atan(vy), 'YZX');
        tmpQ.setFromEuler(tmpE);
        tmpM.compose(tmpP.set(x, hgt, z), tmpQ, tmpS.set(0.9, 0.22, 0.22));
        this.streaks.pushM(tmpM, [3.2, 2.4, 1.6]);
        this.glowPts.push(x, hgt, z, 2.2, 1.5, 0.9, 1, 1.6);
        for (let k = 1; k <= 5; k++) {
          const ff = Math.max(0, f - k * 0.025);
          this.glowPts.push(p.sx + dx * ff, p.sy + Math.sin(ff * Math.PI) * 5.5, p.sz + dz * ff, 1.2, 0.8, 0.5, 0.5 * (1 - k / 6), 0.8);
        }
        this.shadows.pushFlat(x + hgt * 0.4, 0.013, z + hgt * 0.4, 0.9, 0.9);
        this.thinRings.pushFlat(p.tx, 0.05, p.tz, 2.5, 2.5, 0, c.map((v) => v * (0.35 + 0.5 * f)));
      } else if (p.kind === 'brute') {
        tmpE.set(0, yaw, 0, 'YZX');
        tmpQ.setFromEuler(tmpE);
        tmpM.compose(tmpP.set(x, p.sy, z), tmpQ, tmpS.set(0.38, 0.2, 0.2));
        this.streaks.pushM(tmpM, c.map((v) => v * 3));
        for (let k = 1; k <= 3; k++) this.glowPts.push(x - (dx / len) * k * 0.25, p.sy, z - (dz / len) * k * 0.25, c[0] * 1.5, c[1] * 1.5, c[2] * 1.5, 0.5 / k, 0.7);
      } else {
        const offs = p.kind === 'raider' ? [-0.13, 0.13] : [0];
        for (const o of offs) {
          const ox = (-dz / len) * o, oz = (dx / len) * o;
          tmpE.set(0, yaw, 0, 'YZX');
          tmpQ.setFromEuler(tmpE);
          tmpM.compose(tmpP.set(x + ox, p.sy, z + oz), tmpQ, tmpS.set(1.25, 0.06, 0.06));
          this.streaks.pushM(tmpM, c.map((v) => v * 2.2));
        }
      }
    }

    // Short-lived effects.
    const keep = [];
    for (const e of this.effects) {
      e.t += dt;
      if (e.delay && e.t < e.delay) { keep.push(e); continue; }
      const lt = e.t - (e.delay || 0);
      if (lt > e.life) {
        if (e.mesh) this.scene.remove(e.mesh);
        continue;
      }
      keep.push(e);
      const f = lt / e.life;
      if (e.kind === 'flash') {
        this.glowPts.push(e.x, e.y, e.z, e.c[0], e.c[1], e.c[2], 1 - f, e.size * (0.7 + 0.5 * f));
      } else if (e.kind === 'beam') {
        const dx = e.tx - e.sx, dz = e.tz - e.sz, len = Math.hypot(dx, dz);
        const c = TEAM_LIGHT_LIN[e.team].map((v) => v * 4 * (1 - f));
        tmpE.set(0, -Math.atan2(dz, dx), 0, 'YZX');
        tmpQ.setFromEuler(tmpE);
        tmpM.compose(tmpP.set((e.sx + e.tx) / 2, 0.8, (e.sz + e.tz) / 2), tmpQ, tmpS.set(len, 0.06, 0.06));
        this.streaks.pushM(tmpM, c);
        this.glowPts.push(e.tx, 0.6, e.tz, c[0], c[1], c[2], 1 - f, 1.4);
      } else if (e.kind === 'shard') {
        e.vy -= 18 * dt;
        e.x += e.vx * dt; e.z += e.vz * dt; e.y += e.vy * dt;
        if (e.y < 0.08) { e.y = 0.08; e.vy *= -0.3; e.vx *= 0.6; e.vz *= 0.6; e.spin *= 0.5; }
        e.yaw += e.spin * dt;
        const sc = e.s * (f < 0.6 ? 1 : 1 - (f - 0.6) / 0.4);
        P.shard.push(e.x, e.y, e.z, e.yaw, sc, sc, sc, e.c, f < 0.1 ? 0.6 : 0, e.yaw * 0.7, e.yaw * 0.3);
      } else if (e.kind === 'ember') {
        e.vy -= (e.g ?? 10) * dt;
        if (e.drag) { e.vx *= 1 - e.drag * dt; e.vz *= 1 - e.drag * dt; }
        e.x += e.vx * dt; e.z += e.vz * dt; e.y = Math.max(0.05, e.y + e.vy * dt);
        this.glowPts.push(e.x, e.y, e.z, e.c[0], e.c[1], e.c[2], 1 - f, e.size);
      } else if (e.kind === 'smoke') {
        e.y += e.vy * dt; e.x += (e.vx ?? 0) * dt; e.z += (e.vz ?? 0) * dt;
        const a = e.a * Math.sin(Math.PI * Math.min(1, f * 1.0)) ** 0.7;
        this.smokePts.push(e.x, e.y, e.z, 0.08, 0.085, 0.1, a, e.size + e.grow * f * 2);
      } else if (e.kind === 'shock') {
        const ff = e.ease ? 1 - Math.pow(1 - f, 3) : f;
        const rr = Math.max(0.01, e.r * ff);
        const pool = e.thick ? this.thickRings : this.thinRings;
        pool.pushFlat(e.x, 0.07, e.z, rr, rr, 0, e.c.map((v) => v * (1 - f)));
      } else if (e.kind === 'fireball') {
        const grow = Math.min(1, lt / 0.15);
        const s = e.r * 0.4 * (0.3 + 0.7 * grow) * (1 + f * 0.35);
        e.mesh.scale.set(s, s * 0.75, s);
        const k = Math.pow(1 - f, 1.5);
        e.mesh.material.uniforms.uK.value = k;
        e.mesh.material.uniforms.uF.value = f;
        e.mesh.position.y = 0.5 + f * 3;
      } else if (e.kind === 'cracks') {
        const k = 1 - f;
        e.mat.color.setRGB(...e.base.map((v) => v * 1.4 * k));
      }
    }
    this.effects = keep;

    // Damaged bunkers smoke and burn; crystals spin.
    for (const b of this.bunkers) {
      if (b.hp >= 0.5) continue;
      const r = this.rand;
      if (r() < dt * 6) this.addEffect({ kind: 'smoke', x: b.x + (r() - 0.5) * 2, y: 1.8, z: b.z + (r() - 0.5) * 2, vy: 1.2 + r(), vx: 0.6, vz: -0.2, size: 1.6 + r(), grow: 1.5, life: 2.5, t: 0, a: 0.3 });
      if (b.hp < 0.3) {
        for (let i = 0; i < 3; i++) {
          const fx = b.x - 1.2 + i * 1.1, fz = b.z + 0.6 - i * 0.7;
          const fl = 0.7 + 0.3 * Math.sin(this.time * 17 + i * 2);
          this.glowPts.push(fx, 1.75, fz, 2.4 * fl, 1.0 * fl, 0.3 * fl, 1, 1.0);
        }
      }
    }
    this.gemPool.begin();
    for (const c of this.crystals) {
      const k = CRYSTAL[c.k];
      const bob = 0.9 + Math.sin(this.time * 1.6 + c.phase) * 0.15;
      this.gemPool.push(c.x, bob, c.z, this.time * 0.8 + c.phase, k.size, k.size, k.size, hexToRgb(k.color));
    }
    this.gemPool.end();
    this.beacon.rotation.y = this.time * 1.2;

    // Nuke warnings.
    for (const n of this.nukeFx) {
      if (n.impacted) continue;
      const lt = sim.time - n.t0;
      const prog = Math.min(1, lt / 3);
      n.disc.material.uniforms.uTime.value = this.time;
      n.disc.material.uniforms.uProgress.value = prog;
      const sec = Math.floor(lt);
      const pulse = 0.5 + 0.5 * Math.cos((lt - sec) * Math.PI * 2 * (1 + sec));
      const red = rgbLin(ACCENT.danger);
      n.rim.material.color.setRGB(...red.map((v) => v * (0.9 + 0.5 * pulse)));
      n.disc.material.uniforms.uPulse.value = pulse;
      n.beam.material.uniforms.uAlpha.value = 0.3 + 0.15 * pulse;
      n.label = { x: n.x, z: n.z, text: String(Math.max(1, 3 - sec)) };
    }
    this.activeNukeLabels = this.nukeFx.filter((n) => !n.impacted && n.label).map((n) => n.label);

    // Labels age.
    this.labels = this.labels.filter((l) => (l.t += dt) < l.life);

    // Ground uniforms: territory, scorches, glows.
    const gu = this.groundMat.uniforms;
    let bi = 0;
    for (const b of this.bunkers) { if (bi < M.MAX_BUNK) gu.uBunk.value[bi++].set(b.x, b.z, b.team, 1); }
    gu.uBunkN.value = bi;
    this.scorches = this.scorches.filter((s) => (s.t = (s.t ?? 0) + dt) < s.life);
    const sc = this.scorches.slice(-M.MAX_SCORCH);
    sc.forEach((s, i) => {
      const fade = s.life === Infinity ? 1 : Math.min(1, (1 - s.t / s.life) * 2);
      gu.uScorch.value[i].set(s.x, s.z, s.r, s.a * fade);
    });
    gu.uScorchN.value = sc.length;
    let gi = 0;
    const pushGlow = (x, z, r, c, w) => { if (gi < M.MAX_GLOW) { gu.uGlow.value[gi].set(x, z, r, w); gu.uGlowC.value[gi].set(c[0], c[1], c[2]); gi++; } };
    for (const c of this.crystals) {
      const k = CRYSTAL[c.k];
      pushGlow(c.x, c.z, 3.2 * k.size, hexToRgb(k.color), 0.2 + 0.03 * Math.sin(this.time * 2 + c.phase));
    }
    const hc = TEAM_LIGHT[WATCHTOWER.holder];
    pushGlow(WATCHTOWER.x, WATCHTOWER.z, 7, hc, 0.12);
    for (const n of this.nukeFx) if (!n.impacted) pushGlow(n.x, n.z, n.r * 0.9, [1, 0.12, 0.1], 0.12);
    for (const e of this.effects) if (e.kind === 'glow' && !(e.delay && e.t < e.delay)) pushGlow(e.x, e.z, e.r, e.c, e.w * (1 - e.t / e.life));
    for (const b of this.bunkers) if (b.hp < 0.3) pushGlow(b.x, b.z, 4, [1, 0.45, 0.15], 0.12 + 0.03 * Math.sin(this.time * 13));
    gu.uGlowN.value = gi;

    for (const p of Object.values(P)) p.end();
    this.shadows.end(); this.selRings.end(); this.thinRings.end(); this.thickRings.end(); this.streaks.end();
    this.glowPts.end(); this.smokePts.end();
  }

  render(preview) {
    this.applyCamera();
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    if (this.opts.nopost) this.renderer.render(this.scene, this.camera);
    else this.composer.render();
    this.callsWorld = this.renderer.info.render.calls;
    if (preview) this.renderPreview(preview);
  }

  // ---------------------------------------------------------------- HUD model preview
  // The HUD shows the selected unit as a slowly turning piece on a small holo plinth, drawn by
  // this same renderer into the HUD's preview slot (an original stand-in for a unit portrait).
  buildPreview() {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(24, 1, 0.5, 100);
    const mat = M.pieceMaterial({ recv: false, direct: true });
    mat.uniforms.uShadowA.value = 0.5;
    const pools = {};
    for (const [k, geo] of Object.entries({ trooper: S.trooperGeo(), raider: S.raiderGeo(), brute: S.bruteGeo(), sniper: S.sniperGeo(), hull: S.howitzerHullGeo(), turret: S.howitzerTurretGeo(), builder: S.builderGeo() })) {
      pools[k] = new PiecePool(geo, mat, 1);
      pools[k].mesh.visible = false;
      scene.add(pools[k].mesh);
    }
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.75, 0.22, 6).translate(0, -0.12, 0), new THREE.MeshBasicMaterial({ color: '#141b24' }));
    const ringMat = new THREE.MeshBasicMaterial({ color: '#4fb8b0', transparent: true, opacity: 0.55 });
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.42, 1.5, 6).rotateX(-Math.PI / 2), ringMat);
    ring.position.y = 0.005;
    const ring2 = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.03, 48).rotateX(-Math.PI / 2), ringMat);
    ring2.position.y = 0.005;
    scene.add(plinth, ring, ring2);
    this.prev = { scene, cam, mat, pools };
  }

  renderPreview({ rect, type, team = 0, t = 0 }) {
    const { scene, cam, mat, pools } = this.prev;
    const r = this.renderer;
    const H = r.domElement.clientHeight;
    for (const p of Object.values(pools)) p.mesh.visible = false;
    const yaw = -t * 0.6 + 0.9;
    const col = TEAM_TOP[team];
    const show = (k, rot = yaw) => { const p = pools[k]; p.begin(); p.push(0, 0, 0, rot, 1, 1, 1, col, 0); p.end(); p.mesh.visible = true; };
    if (type === 'howitzer') { show('hull'); show('turret', yaw + 0.5); } else show(type);
    const big = type === 'howitzer' ? 1.55 : type === 'brute' ? 1.15 : 1;
    cam.aspect = rect.w / rect.h;
    cam.position.set(0, 2.6 * big, 5.6 * big);
    cam.lookAt(0, 0.45 * big, 0);
    cam.updateProjectionMatrix();
    const dpr = r.getPixelRatio();
    mat.uniforms.uRes.value.set(rect.w * dpr, rect.h * dpr);
    mat.uniforms.uOutlinePx.value = 1.4 * dpr;
    r.setScissorTest(true);
    r.setScissor(rect.x, H - rect.y - rect.h, rect.w, rect.h);
    r.setViewport(rect.x, H - rect.y - rect.h, rect.w, rect.h);
    r.setClearColor('#090d13', 1);
    r.clear(true, true, false);
    r.render(scene, cam);
    r.setScissorTest(false);
    r.setViewport(0, 0, r.domElement.clientWidth, H);
  }

  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2, visible: v.z < 1 };
  }

  // Where the screen corners hit the ground (for the minimap camera frame).
  groundFrustum() {
    const out = [];
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    for (const [sx, sy] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
      ray.setFromCamera(new THREE.Vector2(sx, sy), this.camera);
      const p = new THREE.Vector3();
      if (ray.ray.intersectPlane(plane, p)) out.push([p.x, p.z]);
    }
    return out;
  }
}
