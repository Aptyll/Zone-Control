// Plays a whole match in headless Chromium (the human idles, the 3 AIs play) at high game speed.
// Usage: NODE_PATH=$(npm root -g) node tools/e2e-match.cjs [url] [outDir] [maxRealSeconds]
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');
(async () => {
  const url = gameUrl(process.argv[2] || 'http://localhost:5173/?autostart=normal&seed=2&debug');
  const out = process.argv[3] || '.';
  const maxS = Number(process.argv[4] || 600);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(url);
  await page.mouse.move(720, 450);
  await page.waitForTimeout(1000);
  await page.evaluate(() => { window.game.speed = 32; });
  const t0 = Date.now();
  let shot = 0;
  for (;;) {
    await page.waitForTimeout(5000);
    const s = await page.evaluate(() => {
      const w = window.game.world;
      return { min: +(w.time / 60).toFixed(1), winner: w.winner, alive: w.players.map((p) => p.alive), fps: Math.round(window.game.fps),
        units: w.units.filter((u) => u.alive).length, end: !!document.querySelector('.end-screen, #end-screen, .screen.end') };
    });
    console.log(JSON.stringify(s));
    if (shot < 3 && s.min > 6 + shot * 6) await page.screenshot({ path: `${out}/e2e-mid${shot++}.png` });
    if (s.winner >= 0 || (Date.now() - t0) / 1000 > maxS) break;
  }
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/e2e-end.png` });
  console.log(errors.length ? errors.slice(0, 20).join('\n') : 'no console errors');
  await browser.close();
})();
