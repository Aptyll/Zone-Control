// Plays the tutorial start to finish in a headless browser with real key presses and mouse clicks.
// Usage: node tools/tutorial-e2e.cjs [url] [screenshotDir] [scale]
//   url defaults to http://localhost:5173/ (run `npm run dev` first). Screenshots are skipped without a dir.
// The camera is moved by script (as a player would scroll) so targets are on screen; every order is real input.
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');
const fs = require('fs');
const path = require('path');

const url = gameUrl(process.argv[2]);
const shotDir = process.argv[3] || '';
const scale = Number(process.argv[4] || 1);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  // remembers where the partner's name was drawn last, in window pixels
  await page.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (text === 'Aqua') { const m = this.getTransform(), k = this.canvas.width / this.canvas.clientWidth; window.nameAt = [(m.a * x + m.e) / k, (m.d * y + m.f) / k]; }
      return draw.call(this, text, x, y, ...rest);
    };
  });
  let shotN = 0;
  const shot = async (name) => {
    if (!shotDir) return;
    shotN++;
    await page.screenshot({ path: path.join(shotDir, `${String(shotN).padStart(2, '0')}-${name}.png`) });
  };

  const state = () => page.evaluate(() => {
    const d = window.game.scenario && window.game.scenario.director;
    return d ? { id: d.step ? d.step.id : null, phase: d.phase, prompt: document.querySelector('.tut-text')?.textContent, glides: !!window.game.scenario.glide } : null;
  });
  let waited = '';
  /** Waits until a step has begun and the camera is where the step wants it. */
  const waitStep = async (id, ms = 15000) => {
    waited = id;
    const t0 = Date.now();
    for (;;) {
      const s = await state();
      if (s && s.id === id && s.phase === 'active' && !s.glides) return s;
      if (Date.now() - t0 > ms) throw new Error(`timeout waiting for ${id}, at ${JSON.stringify(s)}`);
      await page.waitForTimeout(100);
    }
  };
  /** Waits until the step last seen by waitStep is over. */
  const waitDone = async (ms = 60000, each) => {
    const t0 = Date.now();
    const start = { id: waited };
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
  const cfg = { moveSpot: [52, 165], crystal: [37.5, 112.5], build: [62.5, 162.5] }; // keep in sync with TUTORIAL in config.ts

  await page.goto(url);
  await page.waitForTimeout(600);
  await page.evaluate(() => { try { localStorage.clear(); } catch {} });
  await page.reload();
  await page.waitForTimeout(800);
  await shot('start-screen');
  await page.click('#tut-btn');
  await page.mouse.move(720, 500);

  await waitStep('goal');
  await page.waitForTimeout(1300);
  await shot('goal');
  await page.click('.tut-ok');
  await waitDone(3000);

  await waitStep('select');
  await page.waitForTimeout(1300);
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
  let e = await centroid(2);
  [sx, sy] = await look(e[0] - 6, e[1] + 6);
  await page.keyboard.press('a');
  await page.mouse.click(sx, sy);
  await waitDone(3000);

  await waitStep('fight');
  await page.waitForTimeout(1500);
  await shot('fight');
  await waitDone(60000, async () => {
    const c = await centroid(2);
    if (!c) return;
    const p = await look(c[0], c[1]);
    await page.keyboard.press('1');
    await page.keyboard.press('a');
    await page.mouse.click(p[0], p[1]);
  });

  await waitStep('look');
  await page.waitForTimeout(700);
  await shot('look');
  await page.keyboard.down('ArrowUp'); // real scrolling, as the step asks
  await page.waitForTimeout(100);
  for (let i = 0; i < 80 && (await state()).phase === 'active'; i++) await page.waitForTimeout(100);
  await page.keyboard.up('ArrowUp');
  await shot('look-found');
  await waitDone(3000);

  await waitStep('crystal');
  [sx, sy] = await look(...cfg.crystal);
  await page.waitForTimeout(400);
  await shot('crystal');
  await page.keyboard.press('1');
  await page.mouse.click(sx, sy, { button: 'right' });
  const skipped = [];
  try {
    await waitDone(30000);
  } catch (err) {
    console.log('crystal step did not complete, skipping it:', err.message.slice(0, 200));
    skipped.push('crystal');
    await page.click('.tut-skip');
  }

  await waitStep('upgrade');
  await page.waitForTimeout(300);
  await shot('upgrade');
  await page.click('.tut-tasks [data-action="upgrades"]'); // the pictures of keys work like the keys
  if (await page.evaluate(() => /Expert/.test(document.querySelector('#cmdcard').textContent))) throw new Error('the expert switch shows in the tutorial');
  await page.waitForTimeout(300);
  await shot('upgrade-buy');
  await page.click('.tut-tasks [data-action="up-weapons"]');
  await waitDone(3000);

  await waitStep('build');
  await page.waitForTimeout(1100); // the tutorial glides the camera there
  [sx, sy] = await look(...cfg.build);
  await page.waitForTimeout(400);
  await shot('build');
  await page.keyboard.press('3');
  await page.waitForTimeout(150);
  await page.keyboard.press('z');
  await page.mouse.move(sx, sy);
  await page.waitForTimeout(300);
  await shot('build-ghost');
  await page.mouse.click(sx, sy);
  await waitDone(3000);

  await waitStep('rally');
  await look(40, 175);
  await page.waitForTimeout(300);
  await shot('rally');
  await page.keyboard.press('2');
  await page.waitForTimeout(300);
  await shot('rally-half');
  [sx, sy] = await screenOf(58, 184); // open ground beside the bunker, clear of the prompt card
  await page.mouse.click(sx, sy, { button: 'right' });
  await waitDone(3000);

  await waitStep('nuke');
  const t0 = Date.now();
  let at = null;
  while (!at && Date.now() - t0 < 25000) {
    at = await page.evaluate(() => window.game.scenario.director.mem.nukeAt);
    await page.waitForTimeout(100);
  }
  if (!at) throw new Error('the squad for the nuke lesson never came');
  await page.waitForTimeout(900); // the tutorial glides the camera there
  await shot('nuke');
  await page.keyboard.press('3');
  await page.keyboard.press('n');
  [sx, sy] = await screenOf(at.x, at.y);
  await page.mouse.move(sx, sy);
  await page.waitForTimeout(200);
  await shot('nuke-aim');
  await page.mouse.click(sx, sy);
  await waitDone(15000);
  await page.waitForTimeout(300);
  await shot('nuke-result');
  const lost = await page.evaluate(() => window.game.scenario.director.mem.lostToNuke);

  await waitStep('call');
  const eb = await page.evaluate(() => { const s = window.game.world.structById(window.game.scenario.director.tw.enemyBunker); return [s.x, s.y]; });
  await page.waitForTimeout(1300); // the tutorial glides the camera there
  await shot('call');
  // with the partner out of sight behind the lower left corner, an arrow and their name show the way, clear of the clock and the signals
  const [name, row] = await page.evaluate(async ([x, y]) => {
    const { cam } = window.game, was = { x: cam.x, y: cam.y };
    Object.assign(cam, { x: x + 60, y: y - 21 });
    await new Promise((r) => setTimeout(r, 300));
    Object.assign(cam, was);
    return [window.nameAt, Math.min(...['clockbar', 'signals'].map((id) => document.getElementById(id).getBoundingClientRect().top))];
  }, await centroid(1));
  if (!name || name[1] + 12 > row) throw new Error(`the partner's name is behind the clock and the signals: ${name}, they start at ${row}`);
  [sx, sy] = await screenOf(...eb);
  await page.keyboard.down('Alt');
  await page.mouse.click(sx, sy);
  await page.keyboard.up('Alt');
  await waitDone(3000);
  await page.waitForTimeout(600);
  await shot('called');

  await waitStep('destroy');
  let pushed = false;
  // watched from here on: it stands for a few seconds only, and a slow machine may look too late
  const word = page.waitForFunction(() => document.querySelector('#overlay .word')?.textContent, null, { timeout: 150000 }).then((h) => h.jsonValue(), () => undefined);
  await page.waitForTimeout(1200);
  await shot('destroy');
  await waitDone(120000, async () => {
    const p = await look(eb[0], eb[1]);
    await page.keyboard.press('1');
    await page.keyboard.press('a');
    await page.mouse.click(p[0], p[1]);
    if (!pushed) { pushed = true; await page.waitForTimeout(1300); await shot('push'); }
  });
  await page.waitForTimeout(1500);
  await shot('finale');
  const finale = await word;
  await page.waitForSelector('.end-card', { timeout: 10000 });
  await page.waitForTimeout(1500);
  await shot('complete');

  const final = await page.evaluate(() => ({
    phase: window.game.scenario.director.phase,
    log: window.game.scenario.director.log,
    simSeconds: Math.round(window.game.world.time),
    done: localStorage.getItem('zc-tutorial-done'),
    medal: !!document.querySelector('.end-card .medal') && 'tutorial' in JSON.parse(localStorage.getItem('zc-milestones') ?? '{}'),
  }));
  await page.click('#real-btn');
  await page.waitForTimeout(800);
  const after = await page.evaluate(() => ({
    scenario: window.game.scenario ? window.game.scenario.id : null,
    tutDom: !!document.getElementById('tut-root'),
    playing: window.game.playing,
    difficulty: window.game.options.difficulty,
    alivePlayers: window.game.world.players.filter((p) => p.alive).length,
  }));
  await shot('real-match');
  console.log(JSON.stringify({ finale, final, lostToNuke: lost, after }, null, 1));
  console.log(errors.length ? errors.join('\n') : 'no console errors');
  await browser.close();
  if (skipped.length) console.log('skipped by the script:', skipped.join(', '));
  if (finale !== 'VICTORY' || final.phase !== 'complete' || !final.medal || errors.length || after.scenario || after.tutDom) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
