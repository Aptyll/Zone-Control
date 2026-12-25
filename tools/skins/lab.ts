import { ACESFilmicToneMapping, Mesh, MeshStandardMaterial, OrthographicCamera, PlaneGeometry, Scene, Vector3, WebGLRenderer } from 'three';
import type { SkinUnit } from '../../src/collection/catalog';
import { MODES, SIEGE, UT } from '../../src/config';
import { Camera } from '../../src/render/camera';
import { studioLight } from '../../src/render/three/arena';
import { ARENA } from '../../src/render/three/arena/style';
import { createForgeLighting } from '../../src/render/three/forge/lighting';
import { loadHowitzer } from '../../src/render/three/forge/siege/asset';
import { TankLayer } from '../../src/render/three/forge/siege/tankLayer';
import { loadPatterns } from '../../src/render/three/forge/skins/dress';
import { FINISH_ROWS } from '../../src/render/three/forge/skins/finishes';
import { SPECIALS, SPECIAL_NAMES, skinNumber } from '../../src/render/three/forge/skins/specials';
import { UNIT_OF } from '../../src/render/three/forge/skins/wardrobe';
import { ForgeUnits } from '../../src/render/three/forge/units/forgeUnits';
import { SpriteLayer, rgb } from '../../src/render/three/layers';
import { STYLE3D } from '../../src/render/three/style';
import { compare, standards, type Cell, type Report } from './readable';

declare global {
  interface Window {
    report?: Report[];
  }
}

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => Number(q.get(k) ?? d);
const ALL = Object.keys(UNIT_OF) as SkinUnit[];
const FACING = Math.PI / 2 - 0.55;
const only = q.get('finish')?.split(',');
/** What a unit can wear: the standard look, every finish, and the special skins made for it. */
const looksOf = (unit: SkinUnit): string[] => ['', ...FINISH_ROWS, ...SPECIAL_NAMES.filter((name) => SPECIALS[name] === unit)].filter((look) => !look || !only || only.includes(look));

const gl = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
gl.setPixelRatio(devicePixelRatio);
gl.toneMapping = ACESFilmicToneMapping;
document.body.append(gl.domElement);
const scene = new Scene();
const light = createForgeLighting(gl, scene, ARENA, studioLight(gl));
const floor = new Mesh(new PlaneGeometry(400, 400), new MeshStandardMaterial({ color: '#2a2f36', roughness: 0.7 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const forge = new ForgeUnits();
const [howitzer] = await Promise.all([loadHowitzer(SIEGE.turretX), forge.load(), loadPatterns()]);
if (!q.has('check')) await forge.loadDetail();
const specials = SPECIAL_NAMES.map((name) => skinNumber(SPECIALS[name], name));
while (!specials.map((skin) => forge.hasSkin(skin)).every(Boolean)) await new Promise((r) => setTimeout(r, 50));
const tanks = new TankLayer(howitzer, 256, SIEGE.turretX);
scene.add(forge.group, ...tanks.meshes, tanks.shadow);
const sprites = new SpriteLayer(16, true);
const cam = new OrthographicCamera();

/** Points the camera at the middle of the picture, `zoom` pixels per world unit. */
function look(at: Vector3, pitch: number, zoom: number, w: number, h: number): void {
  gl.setSize(w, h);
  Object.assign(cam, { left: -w / 2 / zoom, right: w / 2 / zoom, top: h / 2 / zoom, bottom: -h / 2 / zoom, near: 1, far: 900 });
  cam.position.copy(at).add(new Vector3(0, Math.sin(pitch), Math.cos(pitch)).multiplyScalar(300));
  cam.lookAt(at);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  const view = new Camera();
  Object.assign(view, { x: at.x, y: at.z, zoom: Math.min(zoom, 40), w, h });
  light.update(view);
}

interface Figure {
  unit: SkinUnit;
  finish: string;
  x: number;
  z: number;
  yaw: number;
}

function draw(figures: Figure[], team: readonly number[], zoom: number): void {
  forge.begin(1, zoom, devicePixelRatio, sprites);
  tanks.begin();
  for (const { unit, finish, x, z, yaw } of figures) {
    const type = UNIT_OF[unit];
    const skin = skinNumber(unit, finish);
    if (type !== UT.Howitzer) forge.statue(type, x, 0, z, forge.size(type), yaw, team, 1, skin);
    else {
      tanks.add({
        x, z, heave: 0, hull: yaw, turret: 0, siege: num('siege', 0), lift: 0, recoil: 0, drum: 0, wheelL: 0, wheelR: 0, pitch: 0, roll: 0,
        color: team, shade: 1, burn: 0, skin,
      });
    }
  }
  forge.end();
  tanks.end(zoom * devicePixelRatio, zoom);
  gl.render(scene, cam);
}

/** A labeled picture of some units in some finishes. */
function show(): void {
  const units = q.get('unit') === 'all' ? ALL : ((q.get('unit') ?? 'trooper').split(',') as SkinUnit[]);
  const looks = units.map((unit) => q.get('finish')?.split(',') ?? looksOf(unit));
  const most = Math.max(...looks.map((l) => l.length));
  const list = units.flatMap((unit, u) => looks[u].map((finish, k) => ({ unit, finish, spot: u * most + k })));
  const cols = num('cols', units.length > 1 && most > 1 ? most : Math.min(units.length * most, 7));
  const rows = Math.ceil((units.length * most) / cols);
  const pitch = (num('elevation', 24) * Math.PI) / 180;
  const [wide, tall] = units.includes('howitzer') ? [5.2, 3.6] : units.includes('brute') ? [2.3, 2.6] : [1.75, 2.35];
  const gap = num('gap', wide);
  const deep = num('rise', tall) / Math.sin(pitch);
  const zoom = num('zoom', Math.min(innerWidth / (cols * gap + 0.2), innerHeight / (rows * tall + 0.35)));
  look(new Vector3(((cols - 1) * gap) / 2, num('up', 0.72), ((rows - 1) * deep) / 2), pitch, zoom, innerWidth, innerHeight);
  const m = MODES[q.get('mode') === 'teams' ? 'teams' : 'ffa'];
  const figures = list.map((f) => ({ ...f, x: (f.spot % cols) * gap, z: Math.floor(f.spot / cols) * deep, yaw: FACING + (num('turn', 0) * Math.PI) / 180 }));
  draw(figures, rgb((q.has('safe') ? m.safeColors : m.colors)[num('team', 0)]), num('px', zoom));
  if (q.has('bare')) return;
  for (const f of figures) {
    const p = new Vector3(f.x, 0, f.z).project(cam);
    const b = document.createElement('b');
    b.textContent = `${units.length > 1 ? `${f.unit} ` : ''}${f.finish || 'standard'}`;
    b.style.left = `${((p.x + 1) / 2) * innerWidth}px`;
    b.style.top = `${((1 - p.y) / 2) * innerHeight + 0.24 * zoom}px`;
    document.body.append(b);
  }
}

/** Draws every skin at the size and angle of a match and compares it with the standard looks. */
function check(): Report[] {
  const STEP = 5;
  const YAWS = [0.4, 2.2];
  const pitch = (STYLE3D.pitchDeg * Math.PI) / 180;
  const across = ALL.length * YAWS.length;
  const down = Math.max(...ALL.map((unit) => looksOf(unit).length));
  const reports: Report[] = [];
  light.setShadows(0);
  for (const zoom of (q.get('zooms') ?? '14,20').split(',').map(Number)) {
    // whole pixels between the rows, so that every figure falls on the pixels in the same way: a shift by half a pixel changes a small picture a lot
    const tall = Math.round(STEP * Math.sin(pitch) * zoom);
    const deep = tall / (Math.sin(pitch) * zoom);
    const w = Math.ceil(across * STEP * zoom);
    const h = down * tall;
    look(new Vector3(((across - 1) * STEP) / 2, 0.5, ((down - 1) * deep) / 2), pitch, zoom, w, h);
    const g = gl.getContext();
    const read = (figures: Figure[], team: readonly number[]) => {
      draw(figures, team, zoom);
      const px = new Uint8Array(w * h * 4);
      g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, px);
      return px;
    };
    const figures = ALL.flatMap((unit, u) => looksOf(unit).flatMap((finish, r) => YAWS.map((yaw, k) => ({ unit, finish, yaw, x: (u * YAWS.length + k) * STEP, z: r * deep }))));
    const empty = read([], [0, 0, 0]);
    const side = Math.floor(STEP * zoom * 0.84);
    for (const [name, colors, names] of [
      ['teams', MODES.teams.colors, MODES.teams.names], ['teams, color-blind', MODES.teams.safeColors, MODES.teams.safeNames],
      ['free for all', MODES.ffa.colors, MODES.ffa.names], ['free for all, color-blind', MODES.ffa.safeColors, MODES.ffa.safeNames],
    ] as const) {
      const cells: Cell[] = [];
      colors.forEach((c, team) => {
        const px = read(figures, rgb(c));
        for (const f of figures) {
          const p = new Vector3(f.x, 0.6, f.z).project(cam);
          const x0 = Math.round(((p.x + 1) / 2) * w - side / 2);
          const y0 = Math.round(((p.y + 1) / 2) * h - side / 2);
          const cell: Cell = { ...f, team, side, px: new Uint8Array(side * side * 3), floor: new Uint8Array(side * side * 3) };
          for (let y = 0; y < side; y++) {
            for (let x = 0; x < side; x++) {
              for (let k = 0; k < 3; k++) {
                const o = ((y0 + y) * w + x0 + x) * 4 + k;
                cell.px[(y * side + x) * 3 + k] = px[o];
                cell.floor[(y * side + x) * 3 + k] = empty[o];
              }
            }
          }
          cells.push(cell);
        }
      });
      const mates = name.startsWith('teams') ? 2 : 1;
      reports.push({ zoom, colors: name, rows: compare(cells, names, mates), standard: standards(cells, names, mates) });
    }
  }
  return reports;
}

if (q.has('check')) window.report = check();
else show();
document.title = 'ready';
