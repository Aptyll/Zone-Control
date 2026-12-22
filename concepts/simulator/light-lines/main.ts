import { ACESFilmicToneMapping, Color, DirectionalLight, HalfFloatType, LinearMipmapLinearFilter, Matrix4, OrthographicCamera, PCFShadowMap, PMREMGenerator, Scene, Vector3, WebGLRenderTarget, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PLAYER_COLORS, SIM_HZ, ST, TILE, type UnitType } from '../../../src/config';
import { DECAL, DecalLayer, SPRITE, SpriteLayer } from '../../../src/render/three/layers';
import { ForgeUnits, type TypeLayer } from '../../../src/render/three/forge/units/forgeUnits';
import { tileRing } from '../../../src/sim/map';
import { World } from '../../../src/sim/world';
import { createBunker } from './bunker';
import { createFloor } from './floor';
import { LOOK } from './style';
import { symbolAtlas } from './symbols';

const q = new URLSearchParams(location.search);
const shot = q.get('shot') ?? 'board';
const W = innerWidth;
const H = innerHeight;
const SS = +(q.get('ss') ?? 2);
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const gl = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
gl.setPixelRatio(SS);
gl.setSize(W, H);
gl.toneMapping = ACESFilmicToneMapping;
gl.toneMappingExposure = LOOK.exposure;
gl.shadowMap.enabled = true;
gl.shadowMap.type = PCFShadowMap;
gl.setClearColor(new Color(LOOK.background), 1);
document.body.append(gl.domElement);

const scene = new Scene();
scene.environment = new PMREMGenerator(gl).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = LOOK.ambient;
const sun = new DirectionalLight(LOOK.key.color, LOOK.key.intensity);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.05;
sun.shadow.radius = 2.5;
scene.add(sun, sun.target);

const floor = createFloor(symbolAtlas());
const team = PLAYER_COLORS.map((c) => new Color(c));
const rgb = team.map((c) => c.toArray() as number[]);
team.forEach((c, i) => floor.u.uBayCol.value[i].copy(c));
scene.add(floor.mesh);
const decals = new DecalLayer(2000, false);
const sprites = new SpriteLayer(6000, true);
sprites.mesh.renderOrder = 9;
const units = new ForgeUnits();
await units.load();
scene.add(units.group, decals.mesh, sprites.mesh);

/** A posed figure, for the shots that are not driven by the simulation. */
type ClipName = 'idle' | 'run' | 'fire' | 'death';
function pose(type: number, owner: number, x: number, z: number, yaw: number, clip: ClipName, t: number, y = 0): void {
  const l = (units as unknown as { layers: TypeLayer[] }).layers[type];
  const c = l.asset.meta.clips[clip];
  const f = c.start + (t % 1) * (c.frames - 0.001);
  l.add(x, y, z, 1, yaw, f, f, 0, 0, rgb[owner], 0.93 + rnd() * 0.07);
  decals.add(DECAL.Disc, x, y + 0.04, z, 1.0, [0, 0, 0], 0.5, 1, 0.2);
}
function bunker(col: number, row: number, owner: number, lit = false): void {
  const b = createBunker(tileRing(col, row), team[owner], lit);
  b.position.set((col + 0.5) * TILE, 0, (row + 0.5) * TILE);
  scene.add(b);
  const h = floor.held.image.data as Float32Array;
  h.set([...rgb[owner], 1], (row * 8 + col) * 4);
  floor.held.needsUpdate = true;
}

const pitch = (LOOK.pitchDeg * Math.PI) / 180;
const cam = new OrthographicCamera();
let view = { x: 100, z: 100, zoom: 5.75 };
function begin(): void {
  decals.begin();
  sprites.begin();
}
function render(): void {
  units.end();
  decals.end();
  sprites.end();
  const { x, z, zoom } = view;
  cam.left = -W / 2 / zoom; cam.right = -cam.left;
  cam.top = H / 2 / zoom; cam.bottom = -cam.top;
  cam.near = 1; cam.far = 900;
  const D = 400;
  cam.position.set(x, Math.sin(pitch) * D, z + Math.cos(pitch) * D);
  cam.up.set(0, 1, 0);
  cam.lookAt(x, 0, z);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();

  const half = Math.min(150, Math.hypot(W, H / Math.sin(pitch)) / 2 / zoom + 6);
  sun.target.position.set(x, 0, z);
  sun.target.updateMatrixWorld();
  sun.position.copy(sun.target.position).addScaledVector(new Vector3(...LOOK.key.from).normalize(), half * 2);
  Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: half * 4 });
  sun.shadow.camera.updateProjectionMatrix();

  // the satin floor: draw the scene from below the board, then let the floor sample it blurred
  const rt = new WebGLRenderTarget(W, H, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  const under = cam.clone();
  under.position.y = -cam.position.y;
  under.up.set(0, -1, 0);
  under.lookAt(x, 0, z);
  under.updateMatrixWorld();
  const only: Array<{ visible: boolean }> = [];
  scene.traverse((o) => { if (o.userData.floorOnly || o === floor.mesh || o === decals.mesh) only.push(o); });
  only.forEach((o) => (o.visible = false));
  gl.setClearColor(0x000000, 1);
  gl.setRenderTarget(rt);
  gl.clear();
  gl.render(scene, under);
  gl.setRenderTarget(null);
  gl.setClearColor(new Color(LOOK.background), 1);
  only.forEach((o) => (o.visible = true));
  floor.u.uRefl.value = rt.texture;
  floor.u.uReflM.value = new Matrix4().multiplyMatrices(under.projectionMatrix, under.matrixWorldInverse);
  floor.u.uReflPx.value.set(zoom / W, zoom / H);
  floor.u.uPx.value = 1 / zoom / SS;
  gl.render(scene, cam);
  rt.dispose();
}

const starts = [[1, 7], [0, 1], [6, 0], [7, 6]];

function squad(owner: number, x: number, z: number, yaw: number, n: number, kinds: number[]): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const wide = Math.ceil(Math.sqrt(n * 1.6));
  for (let i = 0; i < n; i++) {
    const a = -Math.floor(i / wide) * 2.3 + (rnd() - 0.5) * 0.7;
    const b = ((i % wide) - (wide - 1) / 2) * 2.0 + (rnd() - 0.5) * 0.7;
    pose(kinds[i % kinds.length], owner, x + a * c - b * s, z + a * s + b * c, yaw + (rnd() - 0.5) * 0.25, 'run', rnd());
  }
}

/** Units leaving a hangar: one on the deck, the rest walking off along the lane. */
function leaving(col: number, row: number, type: number, owner: number): void {
  const x = (col + 0.5) * TILE, z = (row + 0.5) * TILE;
  const S = Math.PI / 2;
  pose(type, owner, x - 0.75, z + 0.9, S, 'run', 0.1, 0.18);
  pose(type, owner, x + 0.9, z + 2.6, S, 'run', 0.6, 0.18);
}

function stage(): void {
  if (shot === 'board') {
    view = { x: 100, z: 100, zoom: 5.75 };
    const extra = [[[2, 6], [3, 7]], [[1, 2], [2, 3]], [[5, 1], [3, 0]], [[6, 4], [4, 4]]];
    starts.forEach((s, p) => {
      bunker(s[0], s[1], p);
      extra[p].forEach((e) => bunker(e[0], e[1], p));
    });
    units.begin(0, view.zoom, SS, sprites);
    begin();
    squad(0, 88, 142, -1.2, 34, [0, 0, 1, 2]);
    squad(0, 46, 178, -0.2, 9, [0]);
    squad(1, 78, 72, 0.75, 30, [1, 2, 2, 0]);
    squad(1, 30, 58, 0.5, 8, [1]);
    squad(2, 124, 62, 1.9, 26, [1, 1, 0, 2]);
    squad(2, 100, 24, 1.2, 8, [0]);
    squad(3, 136, 128, 3.5, 28, [2, 0, 1]);
    squad(3, 176, 128, 3.3, 8, [1, 0]);
  } else if (shot === 'tiles') {
    // row 3 of the real board runs outer, second, third, center from left to right
    view = { x: 50, z: 87.5, zoom: 19.2 };
    units.begin(0, view.zoom, SS, sprites);
    begin();
    [0, 1, 2].forEach((t) => {
      for (let i = 0; i < 3; i++) pose(t, 0, t * 25 + 6.4 + i * 2.5, 95.6 + (i % 2) * 0.9, 0.2, 'idle', rnd());
    });
  } else if (shot === 'bunker') {
    bunker(2, 7, 0, true);
    view = { x: 62.5, z: 190.4, zoom: 62 };
    units.begin(0, view.zoom, SS, sprites);
    begin();
    leaving(2, 7, 0, 0);
    const S = Math.PI / 2;
    pose(0, 0, 61.7, 191.9, S, 'run', 0.35);
    pose(0, 0, 63.5, 193.4, S + 0.1, 'run', 0.85);
    pose(0, 0, 65.6, 194.7, S - 0.6, 'run', 0.2);
    pose(0, 0, 68.1, 195.6, S - 1.1, 'run', 0.7);
    pose(0, 0, 70.9, 195.7, -0.1, 'run', 0.45);
    pose(0, 0, 73.4, 195.2, -0.2, 'run', 0.95);
  } else if (shot.startsWith('roster')) {
    const t = +shot.slice(6);
    const [c, r, o] = [[2, 0, 0], [2, 1, 1], [2, 2, 2], [3, 3, 3]][t];
    bunker(c, r, o, true);
    view = { x: (c + 0.5) * TILE, z: (r + 0.5) * TILE + 1.2, zoom: +(q.get('zoom') ?? 27) };
    units.begin(0, view.zoom, SS, sprites);
    begin();
    if (t < 3) {
      leaving(c, r, t, o);
      pose(t, o, view.x - 0.3, view.z + 5.0, Math.PI / 2, 'run', 0.4);
    }
  } else battle();
}

/** A real fight: the game's own simulation, with two armies ordered to attack each other. */
function battle(): void {
  const w = new World({ seed: 5, humanPlayer: false });
  for (const u of w.units) u.alive = false;
  const site = (c: number, r: number, o: number) => {
    bunker(c, r, o, true);
    w.addStructure(o, ST.Bunker, (c + 0.5) * TILE, (r + 0.5) * TILE, true).spawnTimer = 1e9;
  };
  site(2, 3, 1);
  site(1, 4, 0);
  const army = (o: number, x: number, z: number, dir: number, n: number, kinds: number[], gx: number, gz: number) => {
    const ids: number[] = [];
    for (let i = 0; i < n; i++) {
      const u = w.spawnUnit(o, kinds[i % kinds.length] as UnitType, x - dir * (Math.floor(i / 11) * 2.3 + Math.abs((i % 11) - 5) * 0.5) + rnd() * 1.4, z + ((i % 11) - 5) * 2.5 + rnd() * 1.4);
      if (u) { u.facing = dir > 0 ? 0 : Math.PI; ids.push(u.id); }
    }
    w.issue({ t: 'move', player: o, units: ids, x: gx, y: gz, attack: true });
  };
  army(0, 66, 107, 1, 54, [2, 0, 1, 0, 2, 1, 0], 90, 105);
  army(1, 87, 103, -1, 54, [0, 2, 1, 0, 1, 2, 0], 64, 107);
  view = { x: 64.5, z: 101, zoom: 29 };
  const steps = +(q.get('t') ?? 135);
  const was = new Uint8Array(w.projectiles.length);
  const hits: Array<{ x: number; y: number; t: number; o: number }> = [];
  for (let i = 1; i <= steps; i++) {
    w.step();
    w.events.length = 0;
    units.begin(i / SIM_HZ, view.zoom, SS, sprites);
    begin();
    for (let k = 0; k < w.unitHigh; k++) {
      const u = w.units[k];
      if (!u.alive) { units.gone(k, () => true); continue; }
      if (!units.has(u.type)) continue;
      units.track(k, u, u.x, u.y);
      units.draw(k, u.x, u.y, rgb[u.owner], 1);
      decals.add(DECAL.Disc, u.x, 0.04, u.y, u.radius * 1.8, [0, 0, 0], 0.5, 1, 0.2);
    }
    if (i === steps) { leaving(2, 3, 2, 1); leaving(1, 4, 1, 0); }
    units.drawCorpses(rgb, () => true);
    for (let k = 0; k < w.projHigh; k++) {
      const p = w.projectiles[k];
      if (was[k] && !p.alive) hits.push({ x: p.x, y: p.y, t: i, o: p.owner });
      was[k] = +p.alive;
      if (!p.alive) continue;
      const d = Math.hypot(p.tx - p.x, p.ty - p.y) || 1;
      const len = Math.min(1.5, Math.max(0, Math.hypot(p.x - p.sx, p.y - p.sy) - 0.35));
      const c = rgb[p.owner].map((v) => v * 0.7 + 0.3);
      sprites.add(SPRITE.Soft, p.x - ((p.tx - p.x) / d) * len, 0.9, p.y - ((p.ty - p.y) / d) * len, p.x, 0.9, p.y, 0.14, c, 1);
    }
    for (const h of hits) {
      const age = i - h.t;
      if (age > 4) continue;
      const k = 1 - age / 5;
      sprites.add(SPRITE.Soft, h.x, 0.9, h.y, h.x, 0.9, h.y, 0.75 * k, [1, 0.86, 0.6], 0.8 * k);
      for (let j = 0; j < 4; j++) {
        const a = j * 1.7 + h.x * 9, r = 0.25 + age * 0.2;
        const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
        sprites.add(SPRITE.Soft, h.x + cx * 0.6, 0.9, h.y + cz * 0.6, h.x + cx, 0.9, h.y + cz, 0.09, [1, 0.8, 0.5], k);
      }
    }
  }
}

stage();
render();
Object.assign(window, { done: true });
