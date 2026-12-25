// Spawns about 800 units (200 per player) fighting near the center and reports frame stats.
// Usage: NODE_PATH=$(npm root -g) node tools/perf800.cjs [url] [out.png]
// On a machine without a GPU (most cloud containers) the game picks the Canvas 2D renderer by itself.
// Add &renderer=three to force three.js; there the fps is software rasterizing and says nothing about a real GPU,
// so compare frameMs minus simMs (script time spent rendering) instead.
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');
(async () => {
  const url = gameUrl(process.argv[2] || 'http://localhost:5173/?autostart=normal&debug&nofog');
  const out = process.argv[3] || 'perf800.png';
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.mouse.move(960, 540);
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    const g = window.game;
    const w = g.world;
    for (const p of w.players) p.supplyCap = 400;
    const spots = [[80, 120], [80, 80], [120, 80], [120, 120]];
    for (let p = 0; p < 4; p++) {
      for (let i = 0; i < 200; i++) {
        const t = i % 4; // mix of Troopers, Raiders, Brutes, Snipers
        w.spawnUnit(p, t, spots[p][0] + (i % 15) - 7, spots[p][1] + Math.floor(i / 15) - 7);
      }
    }
    // everyone attack-moves to the center so the whole crowd fights
    w.step();
    for (let p = 0; p < 4; p++) {
      const ids = [];
      for (let i = 0; i < w.unitHigh; i++) if (w.units[i].alive && w.units[i].owner === p && w.units[i].type !== 5) ids.push(i);
      w.issue({ t: 'move', player: p, units: ids, x: 100, y: 100, attack: true });
    }
    g.cam.x = 100; g.cam.y = 100; g.cam.zoom = 7;
  });
  const samples = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(1000);
    samples.push(await page.evaluate(() => {
      const g = window.game;
      return { fps: +g.fps.toFixed(1), frameMs: +g.frameMs.toFixed(2), simMs: +g.simMs.toFixed(2), units: g.world.units.filter((u) => u.alive).length };
    }));
  }
  await page.screenshot({ path: out });
  for (const s of samples) console.log(JSON.stringify(s));
  console.log(errors.length ? errors.join('\n') : 'no console errors');
  await browser.close();
})();
