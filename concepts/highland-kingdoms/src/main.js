import '@fontsource/cinzel/500.css';
import '@fontsource/cinzel/700.css';
import './style.css';
import { createScenario, warmup, step } from './sim.js';
import { HighlandScene } from './scene.js';

// Shot presets. Camera: target, distance, elevation (deg above ground), azimuth (deg).
const SHOTS = {
  overview: { title: 'Overview', scenario: 'battle', warm: 7, cam: { target: [0, 0, 6], dist: 340, elev: 58, az: 0, shadow: 125 } },
  battle: { title: 'Battle closeup', scenario: 'battle', warm: 8, cam: { target: [-7, 0, 5], dist: 50, elev: 44, az: -38, shadow: 40 } },
  center: { title: 'Stone circle fight', scenario: 'battle', warm: 8, cam: { target: [0, 0, 2], dist: 95, elev: 52, az: 8, shadow: 55 } },
  boundary: { title: 'Ring boundary detail', scenario: 'battle', warm: 7, cam: { target: [-50, 0, 0], dist: 62, elev: 44, az: -22, shadow: 45 } },
  stress: { title: '800 units', scenario: 'stress', warm: 8, cam: { target: [0, 0, 3], dist: 180, elev: 56, az: 0, shadow: 95 } },
  video: { title: 'Battle', scenario: 'battle', warm: 4, cam: { target: [-14, 0, 8], dist: 120, elev: 52, az: -10, shadow: 70 } },
};

async function start() {
  const params = new URLSearchParams(location.search);
  const shotName = params.get('shot') || 'battle';
  const shot = SHOTS[shotName];
  if (params.get('label') === '0') document.body.classList.add('nolabel');
  document.getElementById('shot').textContent = shot.title.toUpperCase();
  await document.fonts.load('700 20px Cinzel');
  await document.fonts.load('500 20px Cinzel');

  const sc = createScenario(shot.scenario);
  warmup(sc, shot.warm);
  const canvas = document.getElementById('view');
  const view = new HighlandScene(canvas, window.innerWidth, window.innerHeight, sc, { pixelRatio: window.devicePixelRatio });
  let frame = 0;
  const N = 30 * 14;
  const camAt = (f) => {
    if (shotName !== 'video') return shot.cam;
    // a slow push in from the western ruins toward the stone circle
    const k = Math.min(1, f / N), e = k * k * (3 - 2 * k);
    return { ...shot.cam, dist: 120 - 48 * e, az: -10 + 22 * e, elev: 52 - 4 * e, target: [-26 + 26 * e, 0, 4 - 2 * e] };
  };
  const draw = () => { view.setCamera(camAt(frame)); view.render(); };
  draw();
  window.zc = {
    ready: true,
    advance(dt, n = 1) { for (let i = 0; i < n; i++) step(sc, dt); frame += n; draw(); },
    stats: () => view.stats(),
  };
  if (params.get('play') === '1') {
    let last = performance.now();
    const loop = (now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; step(sc, dt); frame++; draw(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
}
start().catch((e) => { console.error(e); window.zc = { error: String((e && e.stack) || e) }; });
