// Renders a scenario: board, keeps, units, projectiles, effects and health bars.
import * as THREE from 'three';
import { buildBoard, groundY, unitMaterial } from './board.js';
import * as M from './models.js';
import { SpriteLayer, StreakLayer, BarLayer } from './fx.js';
import { TEAMS, UT, PALETTE as P } from './data.js';

const UNIT_CAP = 1400;

export class HighlandScene {
  constructor(canvas, w, h, sc, { pixelRatio = 1 } = {}) {
    this.sc = sc;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(pixelRatio);
    r.setSize(w, h, false);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.12;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.info.autoReset = false;

    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color(P.background);
    scene.fog = new THREE.Fog(P.background, 300, 900);
    this.camera = new THREE.PerspectiveCamera(30, w / h, 1, 3000);

    // Light: a warm, low afternoon sun and a cool sky fill. No point lights anywhere.
    scene.add(new THREE.HemisphereLight(P.sky, P.ground, 1.4));
    const sun = (this.sun = new THREE.DirectionalLight(P.sun, 2.7));
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    scene.add(sun, sun.target);
    this.sunDir = new THREE.Vector3(-0.55, 0.78, -0.32).normalize();

    this.board = buildBoard(scene, sc);

    // units: one instanced mesh per type
    const umat = (this.unitMat = unitMaterial({ flat: true, rim: 0.3 }));
    const geos = [M.slinger(), M.shortbow(), M.longbow(), M.arcane(), M.ballista()];
    this.unitMeshes = geos.map((g) => {
      const m = new THREE.InstancedMesh(g, umat, UNIT_CAP);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, new THREE.Color());
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      scene.add(m);
      return m;
    });
    this.unitTris = geos.map((g) => g.attributes.position.count / 3);

    const kmat = unitMaterial({ flat: true, rim: 0.12 });
    this.keepMesh = new THREE.InstancedMesh(M.keep(), kmat, 32);
    this.keepMesh.castShadow = true; this.keepMesh.receiveShadow = true;
    const km = new THREE.Matrix4();
    sc.keeps.forEach((k, i) => {
      km.makeRotationY(Math.atan2(k.x, k.z) + Math.PI / 2);
      km.setPosition(k.x, groundY(k.x, k.z), k.z);
      this.keepMesh.setMatrixAt(i, km);
      this.keepMesh.setColorAt(i, new THREE.Color(TEAMS[k.team].hex));
    });
    this.keepMesh.count = sc.keeps.length;
    scene.add(this.keepMesh);

    // arrows (in flight and stuck in the turf), sling stones, ballista bolts
    const arrowGeo = (() => {
      const b = new M.Builder();
      b.add(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 4), 0x8a6a48, { pos: [0, 0, 0], rot: [0, 0, Math.PI / 2] });
      b.add(new THREE.ConeGeometry(0.06, 0.16, 4), P.iron, { pos: [0.6, 0, 0], rot: [0, 0, -Math.PI / 2] });
      b.add(new THREE.BoxGeometry(0.22, 0.12, 0.01), 0xd8d0bc, { pos: [-0.48, 0, 0] });
      b.add(new THREE.BoxGeometry(0.22, 0.01, 0.12), 0xd8d0bc, { pos: [-0.48, 0, 0] });
      return b.build();
    })();
    const amat = unitMaterial({ flat: true, rim: 0 });
    this.arrows = new THREE.InstancedMesh(arrowGeo, amat, 4000);
    this.arrows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.arrows.frustumCulled = false; this.arrows.castShadow = true;
    scene.add(this.arrows);
    this.stones = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.1, 0), new THREE.MeshStandardMaterial({ color: P.stoneLight, roughness: 0.9 }), 1000);
    this.stones.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.stones.frustumCulled = false;
    scene.add(this.stones);

    this.streaks = new StreakLayer(3000);
    this.glow = new SpriteLayer(3000, true);
    this.dust = new SpriteLayer(1500, false);
    this.bars = new BarLayer(2000);
    scene.add(this.streaks.mesh, this.glow.mesh, this.dust.mesh, this.bars.mesh);

    this.teamCol = TEAMS.map((t) => new THREE.Color(t.hex));
    // bars draw straight to the screen (no tone mapping), so give them sRGB values
    this.barCol = TEAMS.map((t) => new THREE.Color(t.hex).convertLinearToSRGB().lerp(new THREE.Color(1, 1, 1), 0.1));
    this.camState = null;
  }

  setCamera({ target, dist, elev, az, shadow = 80, fov = 30 }) {
    const e = THREE.MathUtils.degToRad(elev), a = THREE.MathUtils.degToRad(az);
    const t = new THREE.Vector3(...target);
    const c = this.camera;
    c.fov = fov;
    c.position.set(t.x + Math.sin(a) * Math.cos(e) * dist, t.y + Math.sin(e) * dist, t.z + Math.cos(a) * Math.cos(e) * dist);
    c.lookAt(t);
    c.near = dist * 0.2; c.far = dist * 6;
    c.updateProjectionMatrix();
    this.scene.fog.near = dist * 1.25; this.scene.fog.far = dist * 3.4;
    const s = this.sun;
    s.position.copy(t).addScaledVector(this.sunDir, 300);
    s.target.position.copy(t);
    const sc = s.shadow.camera;
    sc.left = -shadow; sc.right = shadow; sc.top = shadow; sc.bottom = -shadow;
    sc.near = 100; sc.far = 520;
    sc.updateProjectionMatrix();
    this.camState = { dist };
  }

  update() {
    const sc = this.sc, t = sc.time;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion();
    const v = new THREE.Vector3(), s1 = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0), ax = new THREE.Vector3();
    const counts = [0, 0, 0, 0, 0];
    this.bars.begin(); this.glow.begin(); this.dust.begin(); this.streaks.begin();

    for (const u of sc.units) {
      const mesh = this.unitMeshes[u.type];
      const i = counts[u.type]++;
      if (i >= UNIT_CAP) continue;
      const gy = groundY(u.x, u.z);
      q.setFromAxisAngle(Y, -u.rot);
      let y = gy, ox = 0, oz = 0;
      if (u.alive) {
        const moving = Math.hypot(u.vx, u.vz) > 0.3;
        if (moving && u.type !== UT.Ballista) y += Math.abs(Math.sin(u.walk)) * 0.1;
        // recoil: lean back a little as the shot leaves
        ox = -Math.cos(u.rot) * u.recoil * 0.08; oz = -Math.sin(u.rot) * u.recoil * 0.08;
        if (u.type !== UT.Ballista && moving) { q2.setFromAxisAngle(ax.set(Math.cos(u.rot), 0, Math.sin(u.rot)), Math.sin(u.walk) * 0.06); q.premultiply(q2); }
      } else {
        // fall over away from the shot, lie still, then sink into the turf
        const k = Math.min(1, u.deadAge * 2.6);
        const fall = (u.type === UT.Ballista ? 0.35 : 1.45) * (k * k * (3 - 2 * k));
        ax.set(-Math.sin(u.fallDir), 0, Math.cos(u.fallDir));
        q2.setFromAxisAngle(ax, -fall);
        q.premultiply(q2);
        y -= Math.max(0, u.deadAge - 4) * 0.7;
      }
      m.compose(v.set(u.x + ox, y, u.z + oz), q, s1);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, u.alive ? this.teamCol[u.team] : this._deadCol(u.team));
      if (u.alive && u.hp < u.maxHp) {
        const big = u.type === UT.Ballista;
        this.bars.push(u.x, gy + (big ? 3.0 : [2.35, 2.6, 2.85, 2.95][u.type]), u.z, big ? 2.2 : 1.25, big ? 0.3 : 0.22, Math.max(0, u.hp / u.maxHp), this.barCol[u.team]);
      }
      // arcane archers: a faint glow at the bow, the only light a unit carries
      if (u.alive && u.type === UT.Arcane) {
        const c = Math.cos(u.rot), s = Math.sin(u.rot);
        this.glow.push(u.x + c * 0.45 - s * 0.24, gy + 1.45, u.z + s * 0.45 + c * 0.24, 0.55, 0.16, 0.42, 0.34, 0.6 + 0.4 * u.recoil, 0);
      }
    }
    this.unitMeshes.forEach((mesh, k) => {
      mesh.count = Math.min(UNIT_CAP, counts[k]);
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });

    // keeps always show a bar
    for (const k of sc.keeps) this.bars.push(k.x, groundY(k.x, k.z) + 11.6, k.z, 4.6, 0.5, k.hp, this.barCol[k.team]);

    // projectiles
    let na = 0, ns = 0;
    const pos = (p, tt, out) => {
      const a = p.arc * 4 * tt * (1 - tt);
      return out.set(p.from[0] + (p.to[0] - p.from[0]) * tt, p.from[1] + (p.to[1] - p.from[1]) * tt + a, p.from[2] + (p.to[2] - p.from[2]) * tt);
    };
    const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), dir = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0);
    for (const p of sc.projectiles) {
      const tt = Math.min(1, p.t);
      pos(p, tt, p1);
      pos(p, Math.max(0, tt - 0.03), p0);
      dir.subVectors(p1, p0);
      if (dir.lengthSq() < 1e-8) dir.set(p.to[0] - p.from[0], 0, p.to[2] - p.from[2]);
      dir.normalize();
      if (p.type === UT.Shortbow || p.type === UT.Longbow || p.type === UT.Ballista) {
        q.setFromUnitVectors(X, dir);
        const big = p.type === UT.Ballista ? 2.6 : 1.5;
        m.compose(p1, q, v.set(big, big, big));
        this.arrows.setMatrixAt(na++, m);
        // a short warm streak behind each arrow: arrows in flight are allowed to glow a little
        const tail = pos(p, Math.max(0, tt - (p.type === UT.Longbow ? 0.16 : 0.12)), new THREE.Vector3());
        this.streaks.push([tail.x, tail.y, tail.z], [p1.x, p1.y, p1.z], 0.11 * big, 1.0, 0.85, 0.58, 0.75);
      } else if (p.type === UT.Slinger) {
        m.makeTranslation(p1.x, p1.y, p1.z);
        this.stones.setMatrixAt(ns++, m);
      } else if (p.type === UT.Arcane) {
        const tail = pos(p, Math.max(0, tt - 0.22), new THREE.Vector3());
        this.streaks.push([tail.x, tail.y, tail.z], [p1.x, p1.y, p1.z], 0.22, 0.35, 1.0, 0.8, 0.9);
        this.glow.push(p1.x, p1.y, p1.z, 0.75, 0.3, 0.95, 0.78, 0.85, 0);
        this.glow.push(p1.x, p1.y, p1.z, 0.22, 0.9, 1.0, 0.95, 1, 0);
      }
    }
    for (const s of sc.stuck) {
      if (na >= 4000) break;
      const tilt = s.tilt;
      dir.set(Math.cos(s.rot) * Math.cos(tilt), -Math.sin(tilt), Math.sin(s.rot) * Math.cos(tilt));
      q.setFromUnitVectors(X, dir);
      const big = s.type === UT.Ballista ? 2.6 : 1.4;
      const sink = s.age > 6 ? (s.age - 6) * 0.8 : 0;
      m.compose(v.set(s.x - dir.x * 0.35 * big, groundY(s.x, s.z) + Math.sin(tilt) * 0.35 * big - sink, s.z - dir.z * 0.35 * big), q, v2.set(big, big, big));
      this.arrows.setMatrixAt(na++, m);
    }
    this.arrows.count = na; this.arrows.instanceMatrix.needsUpdate = true;
    this.stones.count = ns; this.stones.instanceMatrix.needsUpdate = true;

    // puffs and sparks
    for (const p of sc.puffs) {
      const k = p.age / p.dur;
      if (p.kind === 'dust') {
        const a = (1 - k) * (1 - k) * 0.5;
        this.dust.push(p.x, p.y + k * 0.8 + groundY(p.x, p.z), p.z, p.size * (0.5 + k * 0.8), 0.55, 0.49, 0.4, a, 2);
      } else if (p.kind === 'arcane') {
        this.glow.push(p.x, p.y + groundY(p.x, p.z), p.z, p.size * (0.4 + k * 0.9), 0.3, 0.95, 0.78, (1 - k) * 0.9, 1);
        this.glow.push(p.x, p.y + groundY(p.x, p.z), p.z, p.size * 0.6 * (1 - k), 0.5, 1.0, 0.85, (1 - k) * 0.7, 0);
      }
    }
    for (const s of sc.sparks) {
      const k = s.age / s.life;
      this.glow.push(s.x, s.y + groundY(s.x, s.z), s.z, 0.14, 0.5, 1.0, 0.85, 1 - k, 0);
    }
    this.bars.end(); this.glow.end(); this.dust.end(); this.streaks.end();
    this.board.grass.uniforms.uTime.value = t;
    this.board.rune.uniforms.uTime.value = t;
  }

  _deadCol(team) {
    // fallen units keep their colors but lose some saturation
    this._dc = this._dc || TEAMS.map((x) => new THREE.Color(x.hex).lerp(new THREE.Color(P.stoneDark), 0.45));
    return this._dc[team];
  }

  render() {
    this.update();
    this.renderer.info.reset();
    this.renderer.render(this.scene, this.camera);
  }

  stats() {
    const i = this.renderer.info;
    const units = this.unitMeshes.reduce((a, m) => a + m.count, 0);
    return {
      drawCalls: i.render.calls,
      triangles: i.render.triangles,
      unitInstances: units,
      unitsAlive: this.sc.units.filter((u) => u.alive).length,
      arrows: this.arrows.count,
      effects: this.glow.n + this.dust.n + this.streaks.n,
      healthBars: this.bars.n,
      grassTufts: this.board.counts.grassTufts,
      flowers: this.board.counts.flowers,
      sceneryTris: this.board.counts.sceneryTris,
      programs: i.programs?.length,
    };
  }
}
const v2 = new THREE.Vector3();
