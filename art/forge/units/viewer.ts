import { Color, Mesh, MeshStandardMaterial, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from 'three';
import { TEAM } from '../../../src/render/palette';
import { Camera } from '../../../src/render/camera';
import { createForgeLighting } from '../../../src/render/three/forge/lighting';
import { loadUnit } from '../../../src/render/three/forge/units/assets';
import { restPose, TypeLayer } from '../../../src/render/three/forge/units/forgeUnits';
import { FORGE_UNITS } from '../../../src/render/three/forge/units/style';

const q = new URLSearchParams(location.search);
const st = {
  unit: +(q.get('unit') ?? 0), clip: (q.get('clip') ?? 'idle') as 'idle' | 'run' | 'fire' | 'death', t: q.has('t') ? +q.get('t')! : -1,
  az: +(q.get('az') ?? 40), el: +(q.get('el') ?? 20), w: +(q.get('w') ?? 2.6), lod: +(q.get('lod') ?? 0), team: +(q.get('team') ?? 0), ortho: q.has('ortho'),
};
const gl = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
gl.setPixelRatio(devicePixelRatio);
gl.setSize(innerWidth, innerHeight);
document.body.append(gl.domElement);
const scene = new Scene();
scene.background = new Color('#15171b');
const light = createForgeLighting(gl, scene);
const lc = new Camera();
lc.zoom = 90;
light.update(lc);
scene.background = new Color('#15171b');
const floor = new Mesh(new PlaneGeometry(60, 60), new MeshStandardMaterial({ color: '#3b3a38', roughness: 0.9 }));
floor.rotation.x = -Math.PI / 2;
floor.position.set(100, 0, 100);
scene.add(floor);
const layers: TypeLayer[] = [];
for (const t of FORGE_UNITS.types) {
  const l = new TypeLayer(t, await loadUnit(t));
  layers[t] = l;
  scene.add(...l.meshes);
}
function render(): void {
  const l = layers[st.unit];
  const { clips, fps, height } = l.asset.meta;
  const c = clips[st.clip];
  const sec = st.t >= 0 ? st.t : (performance.now() / 1000) % (c.loop ? 1e9 : c.frames / fps + 1);
  const f = c.start + (c.loop ? (sec * fps) % c.frames : Math.min(sec * fps, c.frames - 0.001));
  for (const x of layers) if (x) x.n = 0;
  l.add(100, 0, 100, 1, 0, { ...restPose(), idle: f }, new Color(TEAM[st.team]).toArray(), 1);
  for (const x of layers) x?.flush(st.lod, FORGE_UNITS.teamGain);
  const a = (st.az * Math.PI) / 180;
  const e = (st.el * Math.PI) / 180;
  const asp = innerWidth / innerHeight;
  const cam = st.ortho ? new OrthographicCamera((-st.w * asp) / 2, (st.w * asp) / 2, st.w / 2, -st.w / 2, 0.1, 100) : new PerspectiveCamera(24, asp, 0.1, 100);
  const d = st.ortho ? 30 : st.w / 2 / Math.tan((12 * Math.PI) / 180);
  const y = st.clip === 'death' ? 0.4 : height * 0.48;
  cam.position.set(100 + Math.cos(a) * Math.cos(e) * d, y + Math.sin(e) * d, 100 + Math.sin(a) * Math.cos(e) * d);
  cam.lookAt(100, y, 100);
  gl.render(scene, cam);
}
Object.assign(window, { viewer: { st, render, layers } });
if (st.t < 0) gl.setAnimationLoop(render);
else render();
addEventListener('pointermove', (ev) => {
  if (!ev.buttons) return;
  st.az -= ev.movementX * 0.5;
  st.el = Math.max(-5, Math.min(89, st.el + ev.movementY * 0.4));
});
addEventListener('wheel', (ev) => (st.w *= Math.exp(ev.deltaY * 0.001)));
addEventListener('keydown', (ev) => {
  const k = ev.key;
  if ('123'.includes(k)) st.unit = +k - 1;
  const c = { i: 'idle', r: 'run', f: 'fire', d: 'death' }[k];
  if (c) st.clip = c as typeof st.clip;
  if (k === 'l') st.lod = (st.lod + 1) % 3;
  if (k === 't') st.team = (st.team + 1) % 4;
});
