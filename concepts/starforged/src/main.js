import { createScenario, warmup, step } from './sim.js';
import { StarScene } from './scene.js';

// Shot presets. Camera: target, distance, elevation (deg above ground), azimuth, health bar scale.
const SHOTS = {
  overview: { label: 'Overview: mid-game, three-way battle and a fight at the relic', scenario: 'battle', warm: 5, cam: { target: [0, 0, 9], dist: 352, elev: 64, az: 0, bars: 2.6 } },
  battle: { label: 'Battle closeup: about 200 units, three teams', scenario: 'battle', warm: 5, cam: { target: [-42, 0, 12], dist: 64, elev: 44, az: -10, bars: 1 } },
  relic: { label: 'Center relic fight', scenario: 'battle', warm: 6, cam: { target: [5, 1, 1], dist: 50, elev: 40, az: 30, bars: 1 } },
  boundary: { label: 'Ring boundary detail: outpost, plating, tech deck', scenario: 'battle', warm: 5, cam: { target: [-58, 0, 52], dist: 74, elev: 38, az: -32, bars: 1 } },
  stress: { label: 'Stress: about 800 units, four teams', scenario: 'stress', warm: 6, cam: { target: [0, 0, 3], dist: 180, elev: 56, az: 0, bars: 1.6 } },
  video: { label: 'Battle', scenario: 'battle', warm: 3, cam: { target: [-46, 0, 12], dist: 72, elev: 50, az: -12, bars: 1 } },
};

async function start() {
  const params = new URLSearchParams(location.search);
  const shotName = params.get('shot') || 'battle';
  const shot = SHOTS[shotName];
  document.getElementById('shotname').textContent = shot.label;
  if (params.get('label') === '0') document.getElementById('label').classList.add('off');

  const sc = createScenario(shot.scenario);
  warmup(sc, shot.warm);

  const canvas = document.getElementById('view');
  const w = window.innerWidth, h = window.innerHeight;
  const pr = Number(params.get('pr')) || window.devicePixelRatio;
  const view = new StarScene(canvas, w, h, sc, { pixelRatio: pr });
  let frame = 0;
  const N = 30 * 14;

  const camAt = (f) => {
    if (shotName !== 'video') return shot.cam;
    const k = Math.min(1, f / N);
    const e = k * k * (3 - 2 * k);
    const L = (a, b) => a + (b - a) * e;
    return { ...shot.cam, target: [L(-46, -10), 0, L(12, 2)], dist: L(72, 88), az: L(-12, 14), elev: L(50, 46) };
  };
  const draw = () => { view.setCamera(camAt(frame)); view.render(); };
  draw();

  window.zc = {
    ready: true,
    advance(dt, n = 1) {
      for (let i = 0; i < n; i++) step(sc, dt);
      frame += n;
      draw();
    },
    stats: () => ({ ...view.stats(), units: sc.units.filter((u) => u.alive).length, bunkers: sc.bunkers.length }),
  };

  if (params.get('play') === '1') {
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      step(sc, dt); frame++; draw();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

start().catch((e) => {
  console.error(e);
  window.zc = { error: String((e && e.stack) || e) };
});
