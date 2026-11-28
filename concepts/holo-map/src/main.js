import '@fontsource/rajdhani/500.css';
import '@fontsource/rajdhani/600.css';
import '@fontsource/rajdhani/700.css';
import '@fontsource/share-tech-mono/400.css';
import './style.css';
import { createScenario, warmup, step } from './sim.js';
import { HoloScene } from './scene.js';
import { Hud } from './hud.js';

// Shot presets. Camera: target, distance, elevation (deg above ground), azimuth.
const SHOTS = {
  overview: { scenario: 'battle', warm: 5, nukeAt: 1.0, cam: { target: [0, 0, 10], dist: 375, elev: 60, az: 0, shadow: 125 } },
  battle: { scenario: 'battle', warm: 5, nukeAt: 1.0, cam: { target: [-16, 0, 10], dist: 62, elev: 50, az: -6, shadow: 50 } },
  nuke: { scenario: 'battle', warm: 6, nukeAt: 2.25, cam: { target: [-24, 0, -1], dist: 92, elev: 55, az: 8, shadow: 60 } },
  nukeimpact: { scenario: 'battle', warm: 6, nukeAt: 3.4, cam: { target: [-24, 0, -1], dist: 100, elev: 55, az: 8, shadow: 60 } },
  stress: { scenario: 'stress', warm: 4, nukeAt: 1.2, cam: { target: [0, 0, 4], dist: 175, elev: 58, az: 0, shadow: 80 } },
  video: { scenario: 'battle', warm: 3, nukeAt: -5.5, cam: { target: [-18, 0, 4], dist: 100, elev: 54, az: -6, shadow: 60 } },
};

async function start() {
  const params = new URLSearchParams(location.search);
  const shotName = params.get('shot') || 'battle';
  const shot = SHOTS[shotName];
  if (params.get('hud') === '0') document.body.classList.add('nohud');
  await document.fonts.load('600 30px Rajdhani');
  await document.fonts.load('700 30px Rajdhani');
  await document.fonts.load('400 20px "Share Tech Mono"');

  const sc = createScenario(shot.scenario);
  // nukeAt > 0: seconds since launch at capture. nukeAt < 0: launches that many seconds into playback.
  sc.nuke.launch = shot.warm - shot.nukeAt;
  warmup(sc, shot.warm);

  const canvas = document.getElementById('view');
  const w = window.innerWidth, h = window.innerHeight;
  const view = new HoloScene(canvas, w, h, sc, { pixelRatio: window.devicePixelRatio });
  const hud = new Hud(sc);
  if (shotName === 'video') view.grade.uniforms.uGrain.value = 0;
  for (const name of (params.get('hide') || '').split(',').filter(Boolean)) view[name].mesh.visible = false;
  const baseClock = 14 * 60 + 32 - shot.warm;
  let frame = 0;

  const camAt = (f) => {
    if (shotName !== 'video') return shot.cam;
    const k = Math.min(1, f / (30 * 14));
    const e = k * k * (3 - 2 * k);
    return { ...shot.cam, dist: 100 - 16 * e, az: -6 + 12 * e, target: [-18 - 4 * e, 0, 4 - 3 * e] };
  };

  const draw = () => {
    view.setCamera(camAt(frame));
    view.render();
    hud.update(view, baseClock + sc.time);
  };
  draw();

  window.zc = {
    ready: true,
    advance(dt, n = 1) {
      for (let i = 0; i < n; i++) step(sc, dt);
      frame += n;
      draw();
    },
    stats: () => ({ ...view.stats(), units: sc.units.filter((u) => u.alive).length }),
  };

  if (params.get('play') === '1') {
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      step(sc, dt);
      frame++;
      draw();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

start().catch((e) => {
  console.error(e);
  window.zc = { error: String(e && e.stack || e) };
});
