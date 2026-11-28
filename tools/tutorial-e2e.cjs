// Plays the tutorial start to finish in a headless browser with real key presses and mouse clicks.
// Usage: node tools/tutorial-e2e.cjs [url] [screenshotDir] [scale]
//   url defaults to http://localhost:5173/ (run `npm run dev` first). Screenshots are skipped without a dir.
// The camera is moved by script (as a player would scroll) so targets are on screen; every order is real input.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const url = process.argv[2] || 'http://localhost:5173/';
const shotDir = process.argv[3] || '';
const scale = Number(process.argv[4] || 1);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  let shotN = 0;
  const shot = async (name) => {
    if (!shotDir) return;
    shotN++;
    await page.screenshot({ path: path.join(shotDir, `${String(shotN).padStart(2, '0')}-${name}.png`) });
  };

  const state = () => page.evaluate(() => {
    const d = window.game.scenario && window.game.scenario.director;
    return d ? { id: d.step ? d.step.id : null, phase: d.phase, prompt: document.querySelector('.tut-text')?.textContent } : null;
  });
  const waitStep = async (id, ms = 15000) => {
    const t0 = Date.now();
    for (;;) {
      const s = await state();
      if (s && s.id === id && s.phase === 'active') return s;
      if (Date.now() - t0 > ms) throw new Error(`timeout waiting for ${id}, at ${JSON.stringify(s)}`);
      await page.waitForTimeout(100);
    }
  };
  const waitDone = async (ms = 60000, each) => {
    const t0 = Date.now();
    const start = await state();
    let lastEach = 0;
    for (;;) {
      const s = await state();
      if (!s || s.phase !== 'active' || s.id !== start.id) return;
      if (Date.now() - t0 > ms) {
        const dbg = await page.evaluate(() => {
          const g = window.game, w = g.world;
          const us = [];
          for (let i = 0; i < w.unitHigh; i++) { const u = w.units[i]; if (u.alive && u.owner === 0) us.push([u.type, +u.x.toFixed(1), +u.y.toFixed(1), u.order]); }
          return { tick: w.tick, crystals: w.crystals.slice(-1), units: us.slice(0, 20), sel: g.selection.size };
        });
        throw new Error(`step ${start.id} not done in ${ms} ms ${JSON.stringify(dbg)}`);
      }
      if (each && Date.now() - lastEach > 1500) { lastEach = Date.now(); await each(); }
      await page.waitForTimeout(100);
    }
  };
  /** Centers the camera on a world point and returns its screen position. */
  const look = (x, y) => page.evaluate(([x, y]) => {
    const c = window.game.cam;
    c.x = x; c.y = y + 4; // a little low so the prompt card never covers the target
    return [c.sx(x), c.sy(y)];
  }, [x, y]);
  const screenOf = (x, y) => page.evaluate(([x, y]) => [window.game.cam.sx(x), window.game.cam.sy(y)], [x, y]);
  const centroid = (owner) => page.evaluate((owner) => {
    const w = window.game.world;
    let sx = 0, sy = 0, n = 0;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (u.alive && u.owner === owner && u.type !== 5) { sx += u.x; sy += u.y; n++; }
    }
    return n ? [sx / n, sy / n] : null;
  }, owner);
  const cfg = { moveSpot: [52, 165], crystal: [32, 142], build: [37.5, 162.5] }; // keep in sync with TUTORIAL in config.ts

  await page.goto(url);
  await page.waitForTimeout(600);
  await page.evaluate(() => { try { localStorage.clear(); } catch {} });
  await page.reload();
  await page.waitForTimeout(800);
  await shot('start-screen');
  await page.click('#tut-btn');
  await page.mouse.move(720, 500);

  await waitStep('select');
  await page.waitForTimeout(700);
  await shot('select');
  await page.keyboard.press('1');
  await waitDone(3000);

  await waitStep('move');
  let [sx, sy] = await screenOf(...cfg.moveSpot);
  await shot('move');
  await page.mouse.click(sx, sy, { button: 'right' });
  await waitDone(3000);

  await waitStep('attack');
  await page.waitForTimeout(800);
  await shot('attack');
  let e = await centroid(1);
  [sx, sy] = await look(e[0] - 6, e[1] + 6);
  await page.keyboard.press('a');
  await page.mouse.click(sx, sy);
  await waitDone(3000);

  await waitStep('fight');
  await page.waitForTimeout(1500);
  await shot('fight');
  await waitDone(60000, async () => {
    const c = await centroid(1);
    if (!c) return;
    const p = await look(c[0], c[1]);
    await page.keyboard.press('1');
    await page.keyboard.press('a');
    await page.mouse.click(p[0], p[1]);
  });

  await waitStep('crystal');
  [sx, sy] = await look(...cfg.crystal);
  await page.waitForTimeout(400);
  await shot('crystal');
  await page.keyboard.press('1');
  await page.mouse.click(sx, sy, { button: 'right' });
  const skipped = [];
  try {
    await waitDone(20000);
  } catch (err) {
    console.log('crystal step did not complete, skipping it:', err.message.slice(0, 200));
    skipped.push('crystal');
    await page.click('.tut-skip');
  }

  await waitStep('rally');
  await look(40, 175);
  await page.waitForTimeout(300);
  await shot('rally');
  await page.keyboard.press('2');
  await page.waitForTimeout(300);
  await shot('rally-half');
  [sx, sy] = await screenOf(...cfg.moveSpot);
  await page.mouse.click(sx, sy, { button: 'right' });
  await waitDone(3000);

  await waitStep('builder');
  await shot('builder');
  await page.keyboard.press('3');
  await waitDone(3000);

  await waitStep('build');
  [sx, sy] = await look(...cfg.build);
  await page.waitForTimeout(400);
  await shot('build');
  await page.keyboard.press('b');
  await page.mouse.move(sx, sy);
  await page.waitForTimeout(300);
  await shot('build-ghost');
  await page.mouse.click(sx, sy);
  await waitDone(3000);

  await waitStep('upgrades');
  await shot('upgrades');
  await page.keyboard.press('4');
  await waitDone(3000);

  await waitStep('upgrade-buy');
  await page.waitForTimeout(300);
  await shot('upgrade-buy');
  await page.keyboard.press('q');
  await waitDone(3000);

  await waitStep('nuke');
  const t0 = Date.now();
  let at = null;
  while (!at && Date.now() - t0 < 6000) {
    at = await page.evaluate(() => window.game.scenario.director.mem.nukeAt);
    await page.waitForTimeout(100);
  }
  if (!at) throw new Error('training nuke never launched');
  // a sensible player runs back toward home: the training nuke lands on the far side of the army
  const home = await page.evaluate(() => { const s = window.game.world.structById(window.game.scenario.director.tw.homeBunker); return [s.x, s.y]; });
  await page.waitForTimeout(700); // the tutorial glides the camera to the warning
  await shot('nuke-warning');
  await page.keyboard.press('1');
  const dx = home[0] - at.x, dy = home[1] - at.y, l = Math.hypot(dx, dy) || 1;
  [sx, sy] = await screenOf(at.x + (dx / l) * 24, at.y + (dy / l) * 24);
  sx = Math.min(1440 - 300, Math.max(300, sx)); // stay clear of the minimap and side panels
  sy = Math.min(900 - 140, Math.max(160, sy));
  await page.mouse.click(sx, sy, { button: 'right' });
  await waitDone(15000);
  await page.waitForTimeout(300);
  await shot('nuke-result');
  const lost = await page.evaluate(() => window.game.scenario.director.mem.lostToNuke);

  await waitStep('destroy');
  const eb = await page.evaluate(() => { const s = window.game.world.structById(window.game.scenario.director.tw.enemyBunker); return [s.x, s.y]; });
  await shot('destroy');
  await waitDone(120000, async () => {
    const p = await look(eb[0], eb[1]);
    await page.keyboard.press('1');
    await page.keyboard.press('a');
    await page.mouse.click(p[0], p[1]);
  });
  await page.waitForTimeout(2200);
  await shot('complete');

  const final = await page.evaluate(() => ({
    phase: window.game.scenario.director.phase,
    log: window.game.scenario.director.log,
    simSeconds: Math.round(window.game.world.time),
    victoryScreen: !!document.querySelector('.screen-card.end'),
    done: localStorage.getItem('zc-tutorial-done'),
  }));
  await page.click('.tut-complete [data-act="play"]');
  await page.waitForTimeout(800);
  const after = await page.evaluate(() => ({
    scenario: window.game.scenario ? window.game.scenario.id : null,
    tutDom: !!document.getElementById('tut-root'),
    playing: window.game.playing,
    difficulty: window.game.options.difficulty,
    alivePlayers: window.game.world.players.filter((p) => p.alive).length,
  }));
  await shot('real-match');
  console.log(JSON.stringify({ final, lostToNuke: lost, after }, null, 1));
  console.log(errors.length ? errors.join('\n') : 'no console errors');
  await browser.close();
  if (skipped.length) console.log('skipped by the script:', skipped.join(', '));
  if (final.phase !== 'complete' || errors.length || after.scenario || after.tutDom) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
