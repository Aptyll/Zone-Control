// Ends matches in a real browser: the finale at the place where it was decided, then the results.
// Usage: NODE_PATH=$(npm root -g) node tools/end-e2e.cjs [url] [screenshotDir]   W=1366 H=600 for another window
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');
(async () => {
  const url = gameUrl(process.argv[2]);
  const dir = process.argv[3];
  const { W = 1440, H = 900 } = process.env;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: +W, height: +H } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // what the browser reports without an exception, like a size that changes while it is watched
  await page.addInitScript(() => addEventListener('error', (e) => { if (!e.error && e.message) console.error(e.message); }));
  let failed = 0;
  const check = (name, ok, s) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' ' + JSON.stringify(s)}`); };
  const shot = async (n) => { if (dir) await page.screenshot({ path: `${dir}/${n}.png` }); };
  /** Everybody in `owners` loses all bunkers, the first one last. */
  const fall = (owners, killer) => page.evaluate(([list, by]) => {
    const w = window.game.world;
    const order = (s) => list.indexOf(s.owner);
    for (const s of w.structures.filter((x) => x.alive && x.type === 0 && list.includes(x.owner)).sort((a, b) => order(b) - order(a))) w.destroyStruct(s, by);
  }, [owners, killer]);
  const st = () => page.evaluate(() => {
    const g = window.game;
    return { phase: document.getElementById('overlay').className, title: document.querySelector('#overlay h1')?.textContent, buttons: [...document.querySelectorAll('#overlay .screen-actions button')].map((b) => b.textContent.trim()).join(), level: g.options.difficulty, time: g.world.time };
  });
  /** Where a player's first bunker stands in the window, as shares of its size. */
  const spot = (player) => page.evaluate((p) => { const g = window.game; const [x, y] = g.world.starts[p]; return [g.cam.sx(x) / g.cam.w, g.cam.sy(y) / g.cam.h]; }, player);
  /** What is left of the window between the result and the console below it, the same way. */
  const between = () => page.evaluate(() => [document.querySelector('.word-why').getBoundingClientRect().bottom, document.querySelector('.end-heroes').getBoundingClientRect().top].map((y) => y / innerHeight));
  const inView = (sel) => page.evaluate((s) => { const b = document.querySelector(s)?.getBoundingClientRect(); return !!b && b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth; }, sel);
  const start = async () => {
    await page.waitForFunction(() => window.game.playing && !window.game.waiting, null, { timeout: 60000 });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.game.intro.on);
    await page.evaluate(() => { const w = window.game.world; for (let i = 0; i < 20 * 90; i++) { w.step(); w.events.length = 0; } });
  };

  await page.goto(url);
  await page.click('#skip-btn');
  await page.click('#start-btn');
  await start();
  await fall([7, 6, 5, 4, 3, 2], 0);
  await page.waitForFunction(() => document.querySelector('.end-finale'));
  await page.mouse.click(W / 2, H / 2);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  let s = await st();
  check('the last explosion gets the whole window, with the result across it', s.phase === 'screen end-finale' && s.title === 'VICTORY' && !(await page.isVisible('#clock')), s);
  await shot('1-finale');
  const at = await spot(7);
  check('the camera is where the last bunker stood', at[0] > 0.2 && at[0] < 0.8 && at[1] > 0.2 && at[1] < 0.8, at);
  await page.waitForTimeout(500);
  await page.keyboard.press(' ');
  await page.waitForTimeout(50);
  const again = await page.locator('#again-btn').boundingBox();
  await page.mouse.click(Math.max(5, again.x + again.width / 2), again.y + again.height / 2);
  s = await st();
  check('a key leads on to the results, and a click right then does nothing', s.phase === 'screen end-results' && s.buttons === 'Main menu,Play again,Watch the replay,Play on Normal', s);
  await page.waitForTimeout(1300);
  await shot('2-won');
  check('everything to go on with is in view', await inView('#again-btn') && await inView('#menu-btn') && await inView('.end-own'));
  const [, y] = await spot(7);
  const [top, bottom] = await between();
  check('the place stays in view above them', y > top && y < bottom, [top, y, bottom]);
  check('the winners are first and marked', (await page.textContent('.end-teams tbody')).includes('Winner') && await page.locator('.end-teams tbody').first().getAttribute('class') === 'own');
  check('the numbers have arrived', (await page.textContent('.end-own div:nth-child(2) b')) === String(await page.evaluate(() => window.game.world.players[0].stats.structuresDestroyed)));
  check('one thing to try next stands in the place of the chart, with its picture', /Next time: buy soldier upgrades/.test(await page.textContent('.end-next')) && await page.isVisible('.end-next .notice-face > *') && !(await page.isVisible('.end-match > svg')) && await page.isVisible('.end-match b'));
  await page.keyboard.press('Escape');
  check('Esc leaves them open', (await st()).phase === 'screen end-results');
  await page.click('#harder-btn');
  await start();
  s = await st();
  check('the next level starts and is remembered', s.level === 'normal' && s.phase === 'hidden' && await page.evaluate(() => localStorage.getItem('zc-difficulty')) === 'normal', s);

  await fall([0, 1], 4);
  await page.waitForSelector('.end-card', { timeout: 15000 });
  await page.waitForTimeout(600);
  s = await st();
  check('without the player\'s team it goes on by itself, and the match may be watched', s.title === 'DEFEAT' && /Keep watching/.test(s.buttons) && !/Try/.test(s.buttons), s);
  check('with one thing to try next time', /Next time:/.test(await page.textContent('.end-card .lesson')));
  await shot('3-team-out');
  await page.click('#watch-btn');
  await page.waitForTimeout(700);
  check('watching leads back to the match', (await st()).phase === 'hidden' && await page.evaluate(() => window.game.cam.aside === 0 && window.game.cam.covered > 0));
  await fall([2, 3, 6, 7], 4);
  await page.waitForTimeout(700);
  s = await st();
  check('the end of the others has no second finale', s.phase.startsWith('screen end-results') && s.title === 'DEFEAT' && s.buttons === 'Main menu,Play again,Watch the replay' && /Amber and Copper win/.test(await page.textContent('.word-why')), s);
  await page.click('#menu-btn');
  check('and the menu is one click away', await page.isVisible('#menu') && (await st()).phase === 'hidden');
  console.log(errors.length ? errors.join('\n') : 'no console errors');
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})();
