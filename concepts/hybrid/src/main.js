import { World } from './world.js';
import { Hud } from './hud.js';
import { createSim } from './sim.js';
import { SCENARIOS } from './scenario.js';

const params = new URLSearchParams(location.search);
const capture = params.has('capture');
if (capture) document.body.classList.add('capture');
if (params.get('hud') === '0') document.body.classList.add('hidden-hud');

// Camera: fixed tilt (art bible V2 proposal), 30 degree field of view, no rotation.
export const SHOTS = {
  overview: { scn: 'clash', t: 7.4, cam: { x: 0, z: 12, dist: 470, pitch: 62 }, hud: { group: 1, focus: 'howitzer' } },
  battle: { scn: 'clash', t: 5.8, cam: { x: -36, z: -8, dist: 74, pitch: 54 }, hud: { group: 1, focus: 'howitzer' } },
  nuke: { scn: 'clash', t: 8.35, cam: { x: -42, z: -18, dist: 96, pitch: 55 }, hud: { group: 3 } },
  impact: { scn: 'clash', t: 9.4, cam: { x: -42, z: -18, dist: 96, pitch: 55 }, hud: { group: 1, focus: 'sniper' } },
  stress: { scn: 'stress', t: 5.2, cam: { x: 0, z: 2, dist: 150, pitch: 57 }, hud: { group: 1, focus: 'trooper' } },
  hud: { scn: 'clash', t: 5.4, cam: { x: -42, z: -2, dist: 84, pitch: 55 }, hud: { group: 4, scoreboard: true } },
  base: { scn: 'clash', t: 3.0, cam: { x: -66, z: 58, dist: 60, pitch: 52 }, hud: { group: 2 } },
  video: { scn: 'clash', t: 2.0, cam: { x: -38, z: -2, dist: 112, pitch: 56 }, hud: { group: 1, focus: 'howitzer' } },
  live: { scn: 'clash', t: 1.0, cam: { x: -38, z: -4, dist: 110, pitch: 56 }, hud: { group: 1, focus: 'howitzer' } },
};

// Camera path for the recorded clip: push in on the front, drift to the nuke, pull back on impact.
function videoCam(t) {
  const k = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  const ease = (x) => x * x * (3 - 2 * x);
  const a = ease(k(2, 7.5, t));
  const b = ease(k(8.8, 13, t));
  return {
    x: -38 + (-4) * a + 2 * b,
    z: -2 + (-14) * a + 6 * b,
    dist: 112 - 26 * a + 30 * b,
    pitch: 56,
  };
}

const canvas = document.getElementById('view');
const dpr = Number(params.get('dpr') || window.devicePixelRatio || 1);
let shotName = params.get('shot') || 'live';
let world, sim, hud;
const DT = 1 / 30;

function setup(name) {
  shotName = name;
  const shot = SHOTS[name];
  if (world) world.renderer.dispose();
  world = new World(canvas, { dpr, nopost: params.has('nopost') });
  world.resize(window.innerWidth, window.innerHeight);
  world.setCamera({ ...shot.cam });
  sim = createSim(SCENARIOS[shot.scn], 7);
  const sel = SCENARIOS[shot.scn].select;
  if (sel) for (const u of sim.units) if (u.team === sel.team && u.x > sel.x0 && u.x < sel.x1 && u.z > sel.z0 && u.z < sel.z1 && u.type !== 'builder') u.selected = true;
  hud = new Hud(document.getElementById('hud'), world, { hud: shot.hud });
  while (sim.time < shot.t - 1e-6) step();
  world.update(sim, 0);
}

function step() {
  sim.step(DT);
  world.update(sim, DT);
}

function frame() {
  if (shotName === 'video') world.setCamera(videoCam(sim.time));
  hud.update(sim, 18 * 60 + 12 + sim.time);
  world.render(hud.preview(sim));
}

window.addEventListener('resize', () => world && world.resize(window.innerWidth, window.innerHeight));

// Hooks for the headless capture script.
window.NB = {
  setup: (name) => { setup(name); frame(); return true; },
  advance: (n = 1) => { for (let i = 0; i < n; i++) step(); frame(); return sim.time; },
  stats: () => {
    const info = world.renderer.info;
    return { units: sim.aliveCount(), calls: info.render.calls, worldPlusPost: world.callsWorld, triangles: info.render.triangles, time: sim.time };
  },
  // Draw calls of the 3D scene alone (no post-processing, no HUD preview).
  sceneCalls: () => {
    world.opts.nopost = true; world.render(); const c = world.renderer.info.render.calls; world.opts.nopost = false; world.render(hud.preview(sim));
    return c;
  },
  timeFrames: (n) => {
    const t0 = performance.now();
    for (let i = 0; i < n; i++) { step(); frame(); }
    world.renderer.getContext().finish();
    return (performance.now() - t0) / n;
  },
};

if (!capture) {
  setup(shotName);
  let acc = 0, last = performance.now();
  const loop = (now) => {
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    while (acc >= DT) { step(); acc -= DT; }
    frame();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; });
  window.addEventListener('pointerup', () => { drag = null; });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const c = world.camState, s = c.dist / window.innerHeight * 0.55;
    world.setCamera({ x: c.x - (e.clientX - drag.x) * s, z: c.z - (e.clientY - drag.y) * s });
    drag = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('wheel', (e) => {
    const c = world.camState;
    world.setCamera({ dist: Math.min(480, Math.max(30, c.dist * (e.deltaY > 0 ? 1.1 : 0.9))) });
    e.preventDefault();
  }, { passive: false });
  window.addEventListener('keydown', (e) => {
    const map = { 1: 'overview', 2: 'battle', 3: 'nuke', 4: 'impact', 5: 'stress', 6: 'hud' };
    if (map[e.key]) setup(map[e.key]);
    if (e.key === 'r') setup('live');
  });
}
