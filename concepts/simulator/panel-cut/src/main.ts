import {
  ACESFilmicToneMapping, BackSide, Color, DirectionalLight, Mesh, OrthographicCamera, PCFShadowMap, PMREMGenerator, Scene,
  ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer,
} from 'three';
import { MAP, PLAYER_COLORS, SIM_HZ, ST, TILE, UNIT_STATS, UT } from '../../../../src/config';
import { tileIndex } from '../../../../src/sim/map';
import { World } from '../../../../src/sim/world';
import { ForgeUnits } from '../../../../src/render/three/forge/units/forgeUnits';
import { DECAL, DecalLayer, SPRITE, SpriteLayer, rgb } from '../../../../src/render/three/layers';
import { createFloor } from './floor';
import { Pieces, kitMaterial, loadKit } from './kit';
import { LOOK } from './style';
import { SHOTS } from './shots';

/** Draws the real simulation (`World`) in the Panel Cut look. Shots are staged in shots.ts and stepped by render.mjs. */
const PITCH = Math.PI / 3; // the game's camera
const W = 1920;
const H = 1080;
const team = PLAYER_COLORS.map((c) => rgb(c));

const gl = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
gl.setPixelRatio(Number(new URLSearchParams(location.search).get('dpr') ?? 1));
gl.setSize(W, H);
gl.toneMapping = ACESFilmicToneMapping;
gl.toneMappingExposure = LOOK.exposure;
gl.shadowMap.enabled = true;
gl.shadowMap.type = PCFShadowMap;
gl.setClearColor(new Color(LOOK.background));
document.body.append(gl.domElement);

const scene = new Scene();
scene.environment = room();
scene.environmentIntensity = LOOK.sky.intensity;
const sun = new DirectionalLight(LOOK.key.color, LOOK.key.intensity);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
sun.shadow.radius = 3;
scene.add(sun, sun.target);

/** A dark training hall with one large soft ceiling panel, as the environment light. */
function room() {
  const s = new Scene();
  const u = (c: string) => ({ value: new Color(c) });
  s.add(new Mesh(new SphereGeometry(10, 48, 24), new ShaderMaterial({
    side: BackSide,
    uniforms: { t: u(LOOK.sky.top), h: u(LOOK.sky.side), g: u(LOOK.sky.ground) },
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 t, h, g; varying vec3 d;
      void main() { vec3 n = normalize(d); vec3 c = mix(h, t, smoothstep(0.1, 0.9, n.y)); c = mix(c, g, smoothstep(0.05, -0.1, n.y));
      vec2 p = abs(n.xz / max(n.y, 0.01)); c += t * ${LOOK.sky.panel.toFixed(2)} * smoothstep(0.75, 0.5, max(p.x, p.y)) * step(0.0, n.y); gl_FragColor = vec4(c, 1.0); }`,
  })));
  const pm = new PMREMGenerator(gl);
  return pm.fromScene(s, 0.02).texture;
}

const floor = createFloor();
(floor.mesh.userData.bay as Color[]).forEach((c, i) => c.setRGB(...team[i]));
const decals = new DecalLayer(4096, false);
const glow = new DecalLayer(512, true);
const sprites = new SpriteLayer(8192, true);
decals.mesh.renderOrder = 1;
glow.mesh.renderOrder = 6;
sprites.mesh.renderOrder = 7;
scene.add(floor.mesh, decals.mesh, glow.mesh, sprites.mesh);
const units = new ForgeUnits();
const cam = new OrthographicCamera();
cam.up.set(0, 0, -1);

export interface View { x: number; y: number; zoom: number }

/** Stage given to a shot: the live world plus what only the drawing knows. */
export interface Stage {
  w: World;
  view: View;
  /** Bunker id to door opening (0 closed, 1 open) and door heading. */
  door: Map<number, { open: number; yaw: number }>;
  bunker(owner: number, col: number, row: number, yaw?: number, open?: number): void;
  put(owner: number, type: number, x: number, y: number, facing: number): number;
  go(owner: number, ids: number[], x: number, y: number, attack?: boolean): void;
}

async function start() {
  const [kit] = await Promise.all([loadKit(), units.load()]);
  scene.add(units.group);
  const mat = kitMaterial();
  const piece = (name: string, cap = 40) => {
    const p = new Pieces(kit.get(name)!, mat, cap);
    scene.add(p.mesh);
    return p;
  };
  const body = piece('bunker'), doorL = piece('doorL'), doorR = piece('doorR'), tower = piece('tower', 1), crystal = piece('crystal', 80);
  const marks = [0, 1, 2, 3].map((i) => piece(`mark${i}`));
  const all = [body, doorL, doorR, tower, crystal, ...marks];

  let stage!: Stage;
  let time = 0;
  let impacts: Array<{ x: number; y: number; t: number; c: readonly number[] }> = [];

  function load(name: string) {
    const w = new World({ seed: 5 });
    for (const u of w.units) u.alive = false;
    for (const s of w.structures) s.alive = false;
    units.reset();
    impacts = [];
    const door: Stage['door'] = new Map();
    stage = {
      w,
      view: { x: MAP.size / 2, y: MAP.size / 2, zoom: 5 },
      door,
      bunker(owner, col, row, yaw = 0, open = 0) {
        const s = w.addStructure(owner, ST.Bunker, (col + 0.5) * TILE, (row + 0.5) * TILE, true);
        s.spawnTimer = 1e9; // the shots place their own units
        door.set(s.id, { open, yaw });
      },
      put(owner, type, x, y, facing) {
        w.players[owner].supplyCap = 1e6;
        const u = w.spawnUnit(owner, type as 0, x, y)!;
        u.facing = facing;
        return u.id;
      },
      go(owner, ids, x, y, attack = false) {
        w.issue({ t: 'move', player: owner, units: ids, x, y, attack } as never);
      },
    };
    SHOTS[name](stage);
  }

  function drawWorld(dt: number) {
    const { w, view, door } = stage;
    time += dt;
    for (const p of all) p.clear();
    decals.begin();
    glow.begin();
    sprites.begin();
    units.begin(time, view.zoom, gl.getPixelRatio(), sprites);
    floor.owner.forEach((c) => c.setRGB(0, 0, 0));
    floor.boxes.forEach((b) => b.set(0, 0, 0, 0));
    let k = 0;
    const c = MAP.size / 2;
    tower.add(c, 0, c, 0, 1, team[0]);
    floor.boxes[k++].set(c, c, 1.5, 0.6);
    for (const s of w.structures) {
      if (!s.alive) continue;
      const col = team[s.owner];
      const d = door.get(s.id) ?? { open: 0, yaw: 0 };
      body.add(s.x, 0, s.y, d.yaw, 1, col);
      const slide = d.open * 1.0;
      doorL.add(s.x - Math.cos(d.yaw) * slide, 0, s.y - Math.sin(d.yaw) * slide, d.yaw, 1, col);
      doorR.add(s.x + Math.cos(d.yaw) * slide, 0, s.y + Math.sin(d.yaw) * slide, d.yaw, 1, col);
      marks[s.ring].add(s.x - Math.sin(d.yaw) * -0.98, 0, s.y - Math.cos(d.yaw) * 0.98, 0, 1, col);
      floor.boxes[k++].set(s.x, s.y, 2.9, 0.62);
      floor.owner[tileIndex(s.y) * MAP.tiles + tileIndex(s.x)].setRGB(col[0], col[1], col[2]);
    }
    for (const cr of w.map.crystalSites) {
      if (w.structures.some((s) => s.alive && Math.max(Math.abs(s.x - cr.x), Math.abs(s.y - cr.y)) < 5)) continue;
      crystal.add(cr.x, 0, cr.y, cr.x * 0.7 + cr.y, 0.8, rgb(['#6fa8cf', '#c96a6a', '#9a7bd0'][cr.kind]));
    }
    w.units.forEach((u, i) => {
      if (!u.alive) {
        units.gone(i, () => true);
        return;
      }
      units.track(i, u, u.x, u.y);
      units.draw(i, u.x, u.y, team[u.owner], 1);
      // from far away a dim team-color pad keeps small dark figures readable
      const far = Math.max(0, Math.min(1, (12 - view.zoom) / 6));
      if (far > 0) decals.add(DECAL.Disc, u.x, 0.025, u.y, 1.25, team[u.owner], 0.5 * far, 1, 0.55);
      else decals.add(DECAL.Disc, u.x, 0.03, u.y, u.radius * 1.5, [0, 0, 0], 0.4, 1, 0.1);
    });
    units.drawCorpses(team, () => true);
    for (const p of w.projectiles) {
      if (!p.alive) continue;
      const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy) || 1;
      const len = Math.min(UNIT_STATS[p.srcType].projectileSpeed * 0.03, Math.max(0, Math.hypot(p.x - p.sx, p.y - p.sy) - 0.35));
      const col = p.srcType === UT.Brute ? rgb('#b8dcff') : rgb('#ffd9a0');
      sprites.add(SPRITE.Soft, p.x - (dx / d) * len, 0.95, p.y - (dy / d) * len, p.x, 0.95, p.y, 0.16, col, 1);
      if (d < p.speed / SIM_HZ) impacts.push({ x: p.tx, y: p.ty, t: time, c: col });
    }
    impacts = impacts.filter((h) => time - h.t < 0.12);
    for (const h of impacts) {
      const f = 1 - (time - h.t) / 0.12;
      sprites.add(SPRITE.Soft, h.x, 0.9, h.y, h.x, 0.9, h.y, 0.9 * f + 0.2, h.c, 0.7 * f);
    }
    units.end();
    decals.end();
    glow.end();
    sprites.end();

    const hw = W / 2 / view.zoom, hh = H / 2 / view.zoom;
    cam.left = -hw; cam.right = hw; cam.top = hh; cam.bottom = -hh;
    cam.near = 1; cam.far = 3000;
    cam.position.set(view.x, 1500 * Math.sin(PITCH), view.y + 1500 * Math.cos(PITCH));
    cam.lookAt(view.x, 0, view.y);
    cam.updateProjectionMatrix();
    const reach = Math.hypot(hw, hh / Math.sin(PITCH)) + 8;
    sun.target.position.set(view.x, 0, view.y);
    sun.position.copy(sun.target.position).addScaledVector(new Vector3(...LOOK.key.from).normalize(), reach * 2);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -reach; sc.right = sc.top = reach; sc.near = 1; sc.far = reach * 4;
    sc.updateProjectionMatrix();
  }

  Object.assign(window, {
    concept: {
      shots: Object.keys(SHOTS),
      /** Stages a shot, runs the simulation for its lead-in and draws one frame. */
      shoot(name: string, ticks: number) {
        load(name);
        for (let i = 0; i < ticks; i++) {
          stage.w.step();
          stage.w.events.length = 0;
          drawWorld(1 / SIM_HZ);
        }
        drawWorld(0.001);
        gl.render(scene, cam);
        return { calls: gl.info.render.calls, tris: gl.info.render.triangles, alive: stage.w.units.filter((u) => u.alive).length };
      },
    },
  });
}

void start();
