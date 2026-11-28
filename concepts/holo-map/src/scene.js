// Assembles the holo-map concept scene and draws one frame from the simulation state.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MAP, PALETTE, TEAMS, STATS, UT } from './data.js';
import { unitGeometries, bunkerGeometry, watchtowerGeometry, crystalGeometry, shardGeometry, emblemGeometry } from './geom.js';
import { buildTerrain } from './terrain.js';
import {
  rimMaterial, Billboards, stripMaterial, stripGeometry, nukeMaterial, beamMesh, wallMaterial, sweepMaterial, GradeShader,
} from './fx.js';

const teamColor = TEAMS.map((t) => new THREE.Color(t.hex));
const teamLight = TEAMS.map((t) => new THREE.Color(t.light));
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class HoloScene {
  constructor(canvas, width, height, sc, opts = {}) {
    this.sc = sc;
    this.opts = opts;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    renderer.setPixelRatio(opts.pixelRatio || 1);
    renderer.setSize(width, height, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.info.autoReset = false;
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(PALETTE.background);
    scene.fog = new THREE.Fog(PALETTE.background, 300, 900);
    this.scene = scene;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.35;

    this.camera = new THREE.PerspectiveCamera(30, width / height, 1, 2000);

    // Lights: a cool-white key from the top left, a strong cyan rim from behind, cool fill.
    scene.add(new THREE.HemisphereLight(0x8fb6ff, 0x120e0a, 0.55));
    const key = new THREE.DirectionalLight(0xf4f1ff, 2.1);
    key.position.set(-60, 110, 40);
    key.castShadow = true;
    key.shadow.mapSize.set(4096, 4096);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    key.shadow.radius = 3;
    scene.add(key, key.target);
    this.key = key;
    const rim = new THREE.DirectionalLight(0x56c8ff, 2.6);
    rim.position.set(30, 25, -120);
    scene.add(rim);
    const warm = new THREE.DirectionalLight(0xffb070, 0.35);
    warm.position.set(80, 40, 60);
    scene.add(warm);

    // Terrain and table
    this.terrain = buildTerrain(sc, renderer.capabilities.getMaxAnisotropy());
    scene.add(this.terrain);

    this.time = 0;
    this.strips = [];
    this.buildRings();
    this.buildUnits();
    this.buildStructures();
    this.buildEffects();
    this.buildComposer(width, height);
  }

  buildRings() {
    const sq = (h) => [[-h, -h], [h, -h], [h, h], [-h, h]];
    MAP.rings.forEach((h, i) => {
      const mat = stripMaterial(PALETTE.ringLine[i], i === 0 ? 1.3 : 1.6, 0, 5);
      const m = new THREE.Mesh(stripGeometry(sq(h - (i === 0 ? 0.6 : 0)), i === 0 ? 1.6 : 1.3, 0.05, true), mat);
      m.renderOrder = 6;
      this.scene.add(m);
      this.strips.push(mat);
    });
    // holo projection wall at the table edge
    const wall = wallMaterial(0x4fc8ff);
    for (let i = 0; i < 4; i++) {
      const g = new THREE.PlaneGeometry(MAP.size, 5);
      g.translate(0, 2.5, 0);
      const m = new THREE.Mesh(g, wall);
      m.rotation.y = (i * Math.PI) / 2;
      const a = (i * Math.PI) / 2;
      m.position.set(Math.sin(a) * MAP.half, 0, Math.cos(a) * MAP.half);
      m.renderOrder = 7;
      this.scene.add(m);
    }
    this.wall = wall;
    // radar sweep
    this.sweep = sweepMaterial();
    const sw = new THREE.Mesh(new THREE.PlaneGeometry(MAP.size, MAP.size), this.sweep);
    sw.rotation.x = -Math.PI / 2;
    sw.position.y = 0.04;
    sw.renderOrder = 4;
    this.scene.add(sw);
    // rally lines (player only)
    for (const r of this.sc.rally) {
      const mat = stripMaterial(0x7fd6ff, 0.9, 1);
      const m = new THREE.Mesh(stripGeometry([r.from, r.to], 1.0, 0.08), mat);
      m.renderOrder = 8;
      this.scene.add(m);
      this.strips.push(mat);
    }
  }

  buildUnits() {
    const geoms = unitGeometries();
    const hullMat = rimMaterial({ color: PALETTE.hull, metalness: 0.85, roughness: 0.34, rim: 0.28, envMapIntensity: 1.4 });
    const paintMat = rimMaterial({ color: 0xffffff, metalness: 0.25, roughness: 0.38, rim: 0.18, teamEmissive: 0.14 });
    this.unitMeshes = geoms.map((g) => {
      const max = 2600;
      const hull = new THREE.InstancedMesh(g.hull, hullMat, max);
      const paint = new THREE.InstancedMesh(g.paint, paintMat, max);
      paint.setColorAt(0, new THREE.Color());
      for (const m of [hull, paint]) {
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
        m.count = 0;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.scene.add(m);
      }
      return { hull, paint };
    });
    this.shardMesh = new THREE.InstancedMesh(shardGeometry(), paintMat, 3000);
    this.shardMesh.setColorAt(0, new THREE.Color());
    this.shardMesh.count = 0;
    this.shardMesh.frustumCulled = false;
    this.scene.add(this.shardMesh);
  }

  buildStructures() {
    const sc = this.sc;
    const bg = bunkerGeometry();
    const hullMat = rimMaterial({ color: 0x59636f, metalness: 0.8, roughness: 0.4, rim: 0.45, envMapIntensity: 1.2 });
    const insetMat = new THREE.MeshStandardMaterial({ color: 0x14181e, metalness: 0.6, roughness: 0.5, flatShading: true });
    this.bunkerMeshes = [];
    for (const b of sc.bunkers) {
      const g = new THREE.Group();
      const paint = rimMaterial({ color: TEAMS[b.team].hex, metalness: 0.3, roughness: 0.4, rim: 0.3 });
      paint.emissive = teamColor[b.team].clone().multiplyScalar(0.12);
      const glow = new THREE.MeshBasicMaterial({ color: teamLight[b.team].clone().multiplyScalar(2.0) });
      const parts = [new THREE.Mesh(bg.hull, hullMat), new THREE.Mesh(bg.paint, paint), new THREE.Mesh(bg.glow, glow), new THREE.Mesh(bg.inset, insetMat)];
      for (const p of parts) { p.castShadow = true; p.receiveShadow = true; g.add(p); }
      const emblemType = [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper][b.ring];
      const em = new THREE.Mesh(emblemGeometry(emblemType, 1.25), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.05, 1.1, 1.15) }));
      em.position.y = 1.735;
      em.rotation.y = Math.PI / 2;
      g.add(em);
      // beacon on the mast
      g.position.set(b.x, 0, b.z);
      g.rotation.y = Math.atan2(b.x, b.z) + Math.PI;
      this.scene.add(g);
      this.bunkerMeshes.push(g);
    }
    // watchtower
    const wt = watchtowerGeometry();
    const tower = new THREE.Mesh(wt.hull, rimMaterial({ color: 0x7a8592, metalness: 0.85, roughness: 0.3, rim: 0.6 }));
    tower.castShadow = true;
    tower.receiveShadow = true;
    this.scene.add(tower);
    this.beaconY = wt.beaconY;
    this.towerRing = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.05, 4, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 1.3, 1.6) }));
    this.towerRing.position.y = this.beaconY + 0.8;
    this.towerRing.rotation.x = Math.PI / 2;
    this.scene.add(this.towerRing);
    this.towerRing2 = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.04, 4, 48), this.towerRing.material);
    this.towerRing2.position.y = this.beaconY + 1.4;
    this.scene.add(this.towerRing2);

    // crystals
    const cg = crystalGeometry();
    this.crystalMeshes = PALETTE.crystal.map((hex) => {
      const c = new THREE.Color(hex);
      const mat = new THREE.MeshStandardMaterial({
        color: c, emissive: c.clone().multiplyScalar(1.1), metalness: 0.1, roughness: 0.15, flatShading: true, transparent: true, opacity: 0.95,
      });
      const m = new THREE.InstancedMesh(cg, mat, 64);
      m.count = 0;
      m.castShadow = false;
      this.scene.add(m);
      return m;
    });

    // nuke marker, beam, countdown and targeting laser
    if (sc.nuke) {
      this.nukeMat = nukeMaterial();
      const r = sc.nuke.r;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2.4, r * 2.4), this.nukeMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(sc.nuke.x, 0.12, sc.nuke.z);
      m.renderOrder = 20;
      this.nukeMarker = m;
      this.scene.add(m);
      this.nukeBeam = beamMesh(0xff3030, 46, 1.4, 2.6);
      this.nukeBeam.position.set(sc.nuke.x, 0, sc.nuke.z);
      this.scene.add(this.nukeBeam);
      this.countCanvas = document.createElement('canvas');
      this.countCanvas.width = 256; this.countCanvas.height = 256;
      this.countTex = new THREE.CanvasTexture(this.countCanvas);
      this.countTex.colorSpace = THREE.SRGBColorSpace;
      this.countSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.countTex, color: new THREE.Color(1.6, 1.6, 1.6), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
      this.countSprite.scale.set(9, 9, 1);
      this.countSprite.position.set(sc.nuke.x, 9, sc.nuke.z);
      this.countSprite.renderOrder = 30;
      this.scene.add(this.countSprite);
      this.lastCount = -1;
      if (sc.builder) {
        this.laserMat = stripMaterial(0xff3a3a, 1.4, 0, 1.2);
        const lm = new THREE.Mesh(stripGeometry([[sc.builder.x, sc.builder.z], [sc.nuke.x, sc.nuke.z]], 0.5, 0.1), this.laserMat);
        lm.renderOrder = 19;
        this.laser = lm;
        this.scene.add(lm);
        this.strips.push(this.laserMat);
      }
    }
  }

  buildEffects() {
    this.glow = new Billboards({ max: 6000, shape: 0 });
    this.flare = new Billboards({ max: 400, shape: 4 });
    this.flatRings = new Billboards({ max: 3000, shape: 3, flat: true, renderOrder: 9 });
    this.flatGlow = new Billboards({ max: 600, shape: 0, flat: true, renderOrder: 3 });
    this.dark = new Billboards({ max: 600, shape: 2, flat: true, additive: false, renderOrder: 2 });
    this.smoke = new Billboards({ max: 300, shape: 2, additive: false, renderOrder: 15 });
    this.bars = new Billboards({ max: 3000, shape: 1, additive: false, renderOrder: 25 });
    this.bars.material.depthTest = false;
    for (const b of [this.dark, this.flatGlow, this.flatRings, this.glow, this.flare, this.smoke, this.bars]) this.scene.add(b.mesh);
    const streakMat = new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    this.streaks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), streakMat, 4000);
    this.streaks.setColorAt(0, new THREE.Color());
    this.streaks.count = 0;
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 11;
    this.scene.add(this.streaks);
  }

  buildComposer(w, h) {
    const pr = this.renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: 4 });
    const composer = new EffectComposer(this.renderer, rt);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.6, 0.45, 1.0);
    composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.grade.uniforms.uRes.value.set(w * pr, h * pr);
    composer.addPass(this.grade);
    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  setCamera({ target, dist, elev, az = 0, fov = 30, shadow = 60 }) {
    const c = this.camera;
    c.fov = fov;
    const e = THREE.MathUtils.degToRad(elev), a = THREE.MathUtils.degToRad(az);
    c.position.set(target[0] + Math.sin(a) * Math.cos(e) * dist, target[1] + Math.sin(e) * dist, target[2] + Math.cos(a) * Math.cos(e) * dist);
    c.lookAt(target[0], target[1], target[2]);
    c.near = Math.max(1, dist * 0.2);
    c.far = dist * 4 + 400;
    c.updateProjectionMatrix();
    const k = this.key;
    k.target.position.set(target[0], 0, target[2]);
    k.position.set(target[0] - 60, 110, target[2] + 40);
    const s = k.shadow.camera;
    s.left = -shadow; s.right = shadow; s.top = shadow; s.bottom = -shadow;
    s.near = 1; s.far = 400;
    s.updateProjectionMatrix();
    this.zoomDist = dist;
  }

  // Draw the current simulation state.
  render() {
    const sc = this.sc;
    const t = sc.time;
    for (const m of this.strips) m.uniforms.uTime.value = t;
    this.wall.uniforms.uTime.value = t;
    this.sweep.uniforms.uSweep.value = ((t * 0.08 + 0.35) % 1.3) - 0.15;
    this.grade.uniforms.uTime.value = t;
    const far = this.zoomDist > 250;

    // ---- units ----
    const counts = this.unitMeshes.map(() => 0);
    const bars = this.bars; bars.clear();
    const flatRings = this.flatRings; flatRings.clear();
    const glow = this.glow; glow.clear();
    const flare = this.flare; flare.clear();
    const dark = this.dark; dark.clear();
    const flatGlow = this.flatGlow; flatGlow.clear();
    const smoke = this.smoke; smoke.clear();
    const col = new THREE.Color();
    for (const u of sc.units) {
      if (!u.alive) continue;
      const ty = u.type;
      const i = counts[ty]++;
      const mesh = this.unitMeshes[ty];
      const hover = ty === UT.Builder ? 0.35 + Math.sin(t * 3) * 0.08 : 0;
      const rec = u.recoil * 0.12;
      let sScale = 1;
      if (u.spawnAge !== undefined && u.spawnAge < 0.3) { u.spawnAge += 1 / 60; sScale = 0.4 + u.spawnAge * 2; }
      tmpP.set(u.x - Math.cos(u.rot) * rec, hover, u.z - Math.sin(u.rot) * rec);
      tmpQ.setFromAxisAngle(UP, -u.rot);
      const sq = 1 - u.recoil * 0.08;
      tmpS.set(sq * sScale, sScale, sScale);
      tmpM.compose(tmpP, tmpQ, tmpS);
      mesh.hull.setMatrixAt(i, tmpM);
      mesh.paint.setMatrixAt(i, tmpM);
      col.copy(teamColor[u.team]);
      if (u.flash > 0) col.lerp(new THREE.Color(3, 3, 3), u.flash * 0.7);
      mesh.paint.setColorAt(i, col);
      if (!far) {
        if (u.selected) flatRings.add(u.x, 0.07, u.z, STATS[ty].r * 2.7, STATS[ty].r * 2.7, 0.25, 0.5, 0.62, 0.7);
        if (u.hp < u.maxHp && u.type !== UT.Builder) {
          const w = Math.max(0.9, STATS[ty].r * 2), f = Math.max(0, u.hp / u.maxHp);
          const y = ty === UT.Sniper ? 1.6 : ty === UT.Howitzer ? 1.7 : 1.2;
          bars.add(u.x, y, u.z, w + 0.12, 0.2, 0.02, 0.03, 0.05, 0.85);
          const tl = teamLight[u.team];
          bars.add(u.x - (w * (1 - f)) / 2, y, u.z, w * f, 0.12, tl.r, tl.g, tl.b, 1);
        }
      }
      if (ty === UT.Builder) {
        flatRings.add(u.x, 0.08, u.z, 2.2, 2.2, 1.6, 1.6, 1.6, 1);
        glow.add(u.x, 0.85 + hover, u.z, 1.2, 1.2, 2.5, 2.5, 2.5, 0.8);
      }
      if (u.recoil > 0.75 && ty !== UT.Builder) {
        const reach = ty === UT.Sniper ? 1.6 : ty === UT.Howitzer ? 2.2 : 0.75;
        const y = ty === UT.Sniper ? 0.55 : ty === UT.Howitzer ? 0.86 : 0.3;
        const tl = teamLight[u.team];
        const s = ty === UT.Howitzer ? 2.6 : 1.1;
        glow.add(u.x + Math.cos(u.rot) * reach, y, u.z + Math.sin(u.rot) * reach, s, s, tl.r * 3, tl.g * 3, tl.b * 3, 1);
      }
    }
    this.unitMeshes.forEach((m, ty) => {
      for (const k of [m.hull, m.paint]) {
        k.count = counts[ty];
        k.instanceMatrix.needsUpdate = true;
      }
      if (m.paint.instanceColor) m.paint.instanceColor.needsUpdate = true;
    });

    // ---- shards ----
    let si = 0;
    for (const s of sc.shards) {
      tmpP.set(s.x, s.y, s.z);
      tmpQ.setFromEuler(new THREE.Euler(s.spin, s.spin * 0.7, s.spin * 0.3));
      const k = 1 - Math.max(0, (s.age - s.life * 0.6) / (s.life * 0.4));
      tmpS.set(k, k, k);
      tmpM.compose(tmpP, tmpQ, tmpS);
      this.shardMesh.setMatrixAt(si, tmpM);
      this.shardMesh.setColorAt(si, col.copy(teamLight[s.team]).multiplyScalar(1.4));
      si++;
    }
    this.shardMesh.count = si;
    this.shardMesh.instanceMatrix.needsUpdate = true;
    if (this.shardMesh.instanceColor) this.shardMesh.instanceColor.needsUpdate = true;

    // ---- projectiles ----
    let pi = 0;
    const streak = (x0, y0, z0, x1, y1, z1, th, c, k) => {
      const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
      const len = Math.hypot(dx, dy, dz) || 0.001;
      tmpP.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      tmpQ.setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
      tmpS.set(len, th, th);
      tmpM.compose(tmpP, tmpQ, tmpS);
      this.streaks.setMatrixAt(pi, tmpM);
      this.streaks.setColorAt(pi, col.copy(c).multiplyScalar(k));
      pi++;
    };
    for (const p of sc.projectiles) {
      const tl = teamLight[p.team];
      const [x0, y0, z0] = p.from, [x1, y1, z1] = p.to;
      const f = Math.min(1, p.t);
      const x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f;
      if (p.type === UT.Howitzer) {
        const y = y0 + (y1 - y0) * f + Math.sin(f * Math.PI) * 7;
        glow.add(x, y, z, 1.6, 1.6, 4, 3, 2, 1);
        // trail
        for (let k = 1; k < 7; k++) {
          const g = Math.max(0, f - k * 0.03);
          const tx = x0 + (x1 - x0) * g, tz = z0 + (z1 - z0) * g, ty = y0 + (y1 - y0) * g + Math.sin(g * Math.PI) * 7;
          glow.add(tx, ty, tz, 0.9 - k * 0.08, 0.9 - k * 0.08, 1.5, 1.0, 0.6, 0.6 - k * 0.08);
        }
        flatRings.add(x1, 0.09, z1, 5, 5, 2.4, 0.9, 0.4, 0.55 + f * 0.5); // target circle: learn to dodge
        dark.add(x, 0.06, z, 1.2, 1.2, 0, 0, 0, 0.35);
      } else if (p.type === UT.Brute) {
        const y = y0 + (y1 - y0) * f;
        glow.add(x, y, z, 0.9, 0.9, 1.4, 2.6, 3.2, 1);
        const g = Math.max(0, f - 0.15);
        streak(x0 + (x1 - x0) * g, y, z0 + (z1 - z0) * g, x, y, z, 0.16, new THREE.Color(0.6, 1.0, 1.2), 1.5);
      } else {
        const len = p.type === UT.Raider ? 0.45 : 0.7;
        const dx = x1 - x0, dz = z1 - z0, d = Math.hypot(dx, dz) || 1;
        const y = y0 + (y1 - y0) * f;
        const offs = p.type === UT.Raider ? [-0.14, 0.14] : [0];
        for (const o of offs) {
          const ox = (-dz / d) * o, oz = (dx / d) * o;
          streak(x - (dx / d) * len + ox, y, z - (dz / d) * len + oz, x + ox, y, z + oz, 0.06, tl, 3.2);
        }
      }
    }
    for (const b of sc.beams) {
      const k = b.life / b.max;
      const tl = teamLight[b.team];
      streak(b.from[0], b.from[1], b.from[2], b.to[0], b.to[1], b.to[2], 0.05 + 0.05 * k, tl, 5 * k);
      glow.add(b.from[0], b.from[1], b.from[2], 1.5 * k, 1.5 * k, tl.r * 4, tl.g * 4, tl.b * 4, 1);
      glow.add(b.to[0], b.to[1], b.to[2], 1.0 * k, 1.0 * k, 4, 4, 4, 1);
    }
    this.streaks.count = pi;
    this.streaks.instanceMatrix.needsUpdate = true;
    if (this.streaks.instanceColor) this.streaks.instanceColor.needsUpdate = true;

    // ---- bursts ----
    let flash = 0;
    for (const b of sc.bursts) {
      const f = b.age / b.dur;
      const tc = teamLight[b.team];
      if (b.kind === 'kill' || b.kind === 'bigkill') {
        const s = b.kind === 'bigkill' ? 1.6 : 1;
        flare.add(b.x, 0.6, b.z, 4.5 * s * (1 - f * 0.5), 4.5 * s * (1 - f * 0.5), 3 + tc.r * 2, 3 + tc.g * 2, 3 + tc.b * 2, (1 - f) ** 2);
        glow.add(b.x, 0.5, b.z, 3 * s, 3 * s, tc.r * 3, tc.g * 3, tc.b * 3, (1 - f));
        flatRings.add(b.x, 0.1, b.z, (1 + f * 5) * s, (1 + f * 5) * s, tc.r * 2, tc.g * 2, tc.b * 2, 1 - f);
      } else if (b.kind === 'shell') {
        flare.add(b.x, 0.8, b.z, 7 * (1 - f * 0.4), 7 * (1 - f * 0.4), 5, 3.5, 2, (1 - f) ** 1.5);
        glow.add(b.x, 0.6, b.z, 5, 5, 3, 1.6, 0.6, 1 - f);
        flatRings.add(b.x, 0.1, b.z, 1 + f * 6, 1 + f * 6, 3, 1.8, 0.9, 1 - f);
      } else if (b.kind === 'spawn') {
        flatRings.add(b.x, 0.1, b.z, 1 + f * 4, 1 + f * 4, tc.r * 2.5, tc.g * 2.5, tc.b * 2.5, 1 - f);
      } else if (b.kind === 'nuke') {
        const R = b.r, a = b.age;
        if (a < 0.1) flash = Math.max(flash, 0.12 * (1 - a / 0.1));
        const fb = Math.min(1, a / 0.15) * 0.45 * R;
        const fade = Math.max(0, 1 - a / 1.6);
        flare.add(b.x, 2, b.z, R * 1.5 * fade, R * 1.5 * fade, 4, 3, 2, fade);
        glow.add(b.x, 2.5, b.z, fb * 2.2, fb * 2.2, 4.5, 1.9, 0.6, Math.max(0, 1 - a / 1.4));
        glow.add(b.x, 1.5, b.z, fb * 1.1, fb * 1.1, 6, 5, 3.5, Math.max(0, 1 - a / 0.5));
        const sr = R * (1 - Math.pow(1 - Math.min(1, a / 0.45), 3));
        flatRings.add(b.x, 0.15, b.z, sr * 2.3, sr * 2.3, 3, 1.6, 0.7, Math.max(0, 1 - a / 0.9));
        flatRings.add(b.x, 0.15, b.z, sr * 1.8, sr * 1.8, 1.6, 0.8, 0.4, Math.max(0, 1 - a / 0.7));
        flatGlow.add(b.x, 0.14, b.z, R * 2.2, R * 2.2, 1.3, 0.45, 0.12, Math.max(0, 1 - a / 2.5) * 0.8);
        // embers rising
        const rng = mulberryLite(77);
        for (let k = 0; k < 90; k++) {
          const ang = rng() * 6.28, rr = rng() * R * 0.8, sp = 1 + rng() * 4;
          const y = 0.5 + a * sp * (0.6 + rng());
          const life = 1.5 + rng() * 2.5;
          if (a > life) continue;
          glow.add(b.x + Math.cos(ang) * rr * (1 + a * 0.15), y, b.z + Math.sin(ang) * rr * (1 + a * 0.15), 0.5, 0.5, 4, 1.8, 0.5, 1 - a / life);
        }
        for (let k = 0; k < 26; k++) {
          const ang = rng() * 6.28, rr = rng() * R * 0.5;
          const y = 1 + a * (2 + rng() * 3);
          if (a < 0.2) continue;
          const s = 4 + a * 3 + rng() * 3;
          smoke.add(b.x + Math.cos(ang) * rr, y, b.z + Math.sin(ang) * rr, s, s, 0.05, 0.05, 0.06, Math.min(0.45, (a - 0.2) * 0.8) * Math.max(0, 1 - a / 4));
        }
      }
    }
    this.grade.uniforms.uFlash.value = flash;
    for (const d of sc.decals) {
      const a = d.age < 0 ? 0.85 : Math.max(0, 1 - d.age / 14) * 0.7;
      dark.add(d.x, 0.03, d.z, d.r * 2.4, d.r * 2.4, 0.0, 0.0, 0.0, a);
      if (d.age < 0) flatGlow.add(d.x, 0.05, d.z, d.r * 1.6, d.r * 1.6, 1.5, 0.45, 0.12, 0.35);
    }

    // ---- structures: bunker holo rings, health bars, smoke ----
    sc.bunkers.forEach((b, i) => {
      const tc = teamLight[b.team];
      flatRings.add(b.x, 0.06, b.z, 9.5, 9.5, tc.r * 0.6, tc.g * 0.6, tc.b * 0.6, 0.8);
      flatGlow.add(b.x, 0.05, b.z, 10, 10, tc.r * 0.16, tc.g * 0.16, tc.b * 0.16, 1);
      const w = 6;
      bars.add(b.x, 4.3, b.z, w + 0.25, 0.45, 0.02, 0.03, 0.05, 0.85);
      bars.add(b.x - (w * (1 - b.hp)) / 2, 4.3, b.z, w * b.hp, 0.28, tc.r, tc.g, tc.b, 1);
      // mast beacon blink
      const bm = this.bunkerMeshes[i];
      const local = new THREE.Vector3(1.3, 3.25, -1.3).applyEuler(bm.rotation);
      const on = (Math.sin(t * 4 + i) > 0.2) ? 1 : 0.25;
      glow.add(b.x + local.x, local.y, b.z + local.z, 1.0, 1.0, tc.r * 3 * on, tc.g * 3 * on, tc.b * 3 * on, 1);
      if (b.hp < 0.7) {
        for (let k = 0; k < 6; k++) {
          const ph = (t * 0.35 + k / 6) % 1;
          smoke.add(b.x + 0.6 + ph * 1.5, 1.8 + ph * 6, b.z - 0.4 - ph, 1.2 + ph * 3, 1.2 + ph * 3, 0.06, 0.06, 0.07, 0.4 * (1 - ph));
        }
        if (b.hp < 0.5) glow.add(b.x + 0.8, 1.8, b.z - 0.5, 1.6, 1.6, 3, 1.4, 0.4, 0.6 + 0.3 * Math.sin(t * 13));
      }
    });
    // watchtower
    glow.add(0, this.beaconY, 0, 2.6, 2.6, 1.6, 2.0, 2.4, 0.7 + 0.3 * Math.sin(t * 2));
    flatRings.add(0, 0.06, 0, 13, 13, 0.45, 0.55, 0.65, 0.8);
    this.towerRing.rotation.z = t * 0.6;
    this.towerRing2.rotation.y = t * 1.1;
    this.towerRing2.rotation.x = 1.2;

    // crystals
    const ccount = [0, 0, 0];
    for (const c of sc.crystals) {
      const m = this.crystalMeshes[c.kind];
      const i = ccount[c.kind]++;
      const s = c.kind === 2 ? 1.5 : 1;
      tmpP.set(c.x, 1.2 + Math.sin(t * 1.5 + c.phase) * 0.15, c.z);
      tmpQ.setFromAxisAngle(UP, t * 0.8 + c.phase);
      tmpS.set(s, s, s);
      tmpM.compose(tmpP, tmpQ, tmpS);
      m.setMatrixAt(i, tmpM);
      const cc = new THREE.Color(PALETTE.crystal[c.kind]);
      glow.add(c.x, 1.2, c.z, 3.2 * s, 3.2 * s, cc.r * 1.1, cc.g * 1.1, cc.b * 1.1, 0.7);
      flatGlow.add(c.x, 0.05, c.z, 5 * s, 5 * s, cc.r * 0.5, cc.g * 0.5, cc.b * 0.5, 1);
    }
    this.crystalMeshes.forEach((m, k) => { m.count = ccount[k]; m.instanceMatrix.needsUpdate = true; });

    // nuke warning
    const n = sc.nuke;
    if (n && this.nukeMarker) {
      const nt = t - n.launch;
      const active = nt >= 0 && nt < 3;
      this.nukeMarker.visible = active;
      this.nukeBeam.visible = active;
      this.countSprite.visible = active;
      if (this.laser) this.laser.visible = active;
      if (active) {
        const pulse = 0.75 + 0.25 * Math.sin(nt * Math.PI * 2 * (1 + nt));
        this.nukeMat.uniforms.uTime.value = t;
        this.nukeMat.uniforms.uShrink.value = 1 - nt / 3;
        this.nukeMat.uniforms.uColor.value.setRGB(1.0 * pulse * 1.3, 0.14 * pulse, 0.12 * pulse);
        this.nukeBeam.userData.material.uniforms.uIntensity.value = 2.2 * pulse;
        glow.add(n.x, 0.5, n.z, 6, 6, 4, 0.5, 0.4, pulse);
        const count = Math.ceil(3 - nt);
        if (count !== this.lastCount) this.drawCount(count);
        this.countSprite.position.y = 9 + Math.sin(t * 3) * 0.2;
      }
    }

    for (const b of [this.glow, this.flare, this.flatRings, this.flatGlow, this.dark, this.smoke, this.bars]) b.commit();
    this.renderer.info.reset();
    this.composer.render();
  }

  drawCount(n) {
    this.lastCount = n;
    const c = this.countCanvas.getContext('2d');
    c.clearRect(0, 0, 256, 256);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '700 190px Rajdhani';
    c.shadowColor = 'rgba(255,40,40,0.9)';
    c.shadowBlur = 22;
    c.fillStyle = '#ff4a42';
    c.fillText(String(n), 128, 136);
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(255,120,110,0.9)';
    c.lineWidth = 3;
    c.beginPath(); c.arc(128, 128, 116, 0, 6.3); c.stroke();
    this.countTex.needsUpdate = true;
  }

  stats() {
    const i = this.renderer.info;
    return { calls: i.render.calls, triangles: i.render.triangles };
  }

  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2, vis: v.z < 1 };
  }

  // Ground footprint of the camera view, for the minimap frame.
  footprint() {
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => {
      ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
      const p = new THREE.Vector3();
      ray.ray.intersectPlane(plane, p);
      return p ? [p.x, p.z] : [0, 0];
    });
  }
}

function mulberryLite(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
