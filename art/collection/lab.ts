import { ACESFilmicToneMapping, Mesh, MeshStandardMaterial, OrthographicCamera, PlaneGeometry, Scene, Vector3, WebGLRenderer } from 'three';
import { MODES } from '../../src/config';
import { Camera } from '../../src/render/camera';
import { studioLight } from '../../src/render/three/arena';
import { ARENA } from '../../src/render/three/arena/style';
import { createForgeLighting } from '../../src/render/three/forge/lighting';
import { loadPatterns } from '../../src/render/three/forge/skins/dress';
import { FINISH_ROWS, rowOf } from '../../src/render/three/forge/skins/finishes';
import { UNIT_OF } from '../../src/render/three/forge/skins/wardrobe';
import { ForgeUnits } from '../../src/render/three/forge/units/forgeUnits';
import { SpriteLayer, rgb } from '../../src/render/three/layers';
import type { SkinUnit } from '../../src/collection/catalog';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => Number(q.get(k) ?? d);
const all = Object.keys(UNIT_OF).filter((u) => u !== 'howitzer') as SkinUnit[];
const units = q.get('unit') === 'all' ? all : ((q.get('unit') ?? 'trooper').split(',') as SkinUnit[]);
const finishes = q.get('finish')?.split(',') ?? ['', ...FINISH_ROWS];
const list = units.flatMap((u) => finishes.map((f) => ({ u, f })));
const cols = num('cols', units.length > 1 && finishes.length > 1 ? finishes.length : Math.min(list.length, 7));
const rows = Math.ceil(list.length / cols);

const gl = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
gl.setPixelRatio(devicePixelRatio);
gl.setSize(innerWidth, innerHeight);
gl.toneMapping = ACESFilmicToneMapping;
document.body.append(gl.domElement);
const scene = new Scene();
const light = createForgeLighting(gl, scene, ARENA, studioLight(gl));
const floor = new Mesh(new PlaneGeometry(400, 400), new MeshStandardMaterial({ color: '#2a2f36', roughness: 0.7 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const pitch = (num('elevation', 24) * Math.PI) / 180;
const turn = (num('turn', 0) * Math.PI) / 180;
const gap = num('gap', units.includes('brute') ? 2.3 : 1.75);
const deep = (num('rise', units.includes('brute') ? 2.6 : 2.35) / Math.sin(pitch)) * (q.has('flat') ? 0.55 : 1);
const cam = new OrthographicCamera();
const zoom = num('zoom', Math.min(innerWidth / (cols * gap + 0.2), innerHeight / (rows * deep * Math.sin(pitch) + 0.35)));
Object.assign(cam, { left: -innerWidth / 2 / zoom, right: innerWidth / 2 / zoom, top: innerHeight / 2 / zoom, bottom: -innerHeight / 2 / zoom, near: 1, far: 900 });
const at = new Vector3(((cols - 1) * gap) / 2, num('up', 0.72), ((rows - 1) * deep) / 2);
cam.position.copy(at).add(new Vector3(0, Math.sin(pitch), Math.cos(pitch)).multiplyScalar(300));
cam.lookAt(at);
cam.updateProjectionMatrix();

const forge = new ForgeUnits();
await Promise.all([forge.load(), loadPatterns()]);
if (!q.has('small')) await forge.loadDetail();
scene.add(forge.group);
const sprites = new SpriteLayer(16, true);
const m = MODES[q.get('mode') === 'teams' ? 'teams' : 'ffa'];
const team = rgb((q.has('safe') ? m.safeColors : m.colors)[num('team', 0)]);
const view = new Camera();
Object.assign(view, { x: at.x, y: at.z, zoom: Math.min(zoom, 40), w: innerWidth, h: innerHeight });

function frame(): void {
  forge.begin(1, num('px', zoom), devicePixelRatio, sprites);
  list.forEach(({ u, f }, i) => {
    const x = (i % cols) * gap;
    const z = Math.floor(i / cols) * deep;
    forge.statue(UNIT_OF[u], x, 0, z, forge.size(UNIT_OF[u]), Math.PI / 2 - 0.55 + turn, team, 1, rowOf(f));
    if (q.has('bare')) return;
    const p = new Vector3(x, 0, z).project(cam);
    const b = document.createElement('b');
    b.textContent = units.length > 1 ? `${u} ${f || 'standard'}` : f || 'standard';
    b.style.left = `${((p.x + 1) / 2) * innerWidth}px`;
    b.style.top = `${((1 - p.y) / 2) * innerHeight + 0.24 * zoom}px`;
    document.body.append(b);
  });
  forge.end();
  light.update(view);
  gl.render(scene, cam);
}
frame();
document.title = 'ready';
