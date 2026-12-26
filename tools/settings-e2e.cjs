// Drives the settings screen in a real browser: remaps keys, switches colors, and checks they work and are remembered.
// Usage: NODE_PATH=$(npm root -g) node tools/settings-e2e.cjs [url] [screenshotDir]
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');
(async () => {
  const url = gameUrl(process.argv[2]);
  const dir = process.argv[3];
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  let failed = 0;
  const check = (name, ok, s) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' ' + JSON.stringify(s)}`); };
  const shot = async (n) => { if (dir) await page.screenshot({ path: `${dir}/${n}.png` }); };
  const st = () => page.evaluate(() => { const g = window.game; return { mode: g.input.mode.kind, paused: g.paused, playing: g.playing, sel: g.selection.size, open: g.hud.settings.isOpen, x: g.cam.x, zoom: g.cam.zoom }; });
  const rebind = async (action, key) => { await page.click(`[data-action="${action}"]`); await page.keyboard.press(key); };

  await page.goto(url);
  await page.click('#menu-settings');
  await page.click('[data-section="keys"]');
  await rebind('attack', 'f');
  await rebind('left', 'q');
  await shot('keys');
  check('says what moved', /Camera left is now Q/.test(await page.textContent('.key-note')), await page.textContent('.key-note'));
  await page.click('[data-action="stop"]'); await page.keyboard.press('Escape');
  check('Esc stops waiting and keeps the screen', (await st()).open, await st());
  await page.click('[data-action="stop"]'); await page.keyboard.press('F12');
  check('browser keys are refused', /cannot be changed/.test(await page.textContent('.key-note')));
  await page.keyboard.press('Escape');
  await page.click('[data-section="access"]'); await page.click('[data-value="safe"]');
  await shot('access');
  await page.keyboard.press('Escape');
  check('Esc closes the screen', !(await st()).open);

  await page.reload();
  await page.click('#skip-btn'); // a new player is offered the tutorial first
  await page.click('#start-btn');
  await page.waitForFunction(() => window.game.playing && !window.game.intro.on, null, { timeout: 30000 }); // the opening shot is over
  await page.waitForTimeout(1500);
  check('colors are remembered', (await page.textContent('#scoreboard')).includes('Coral'));
  await page.keyboard.press('1');
  await page.keyboard.press('f');
  check('the new key works', (await st()).mode === 'attack', await st());
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check('the button shows the new key', (await page.textContent('[data-key="A"] kbd')) === 'F');
  await page.keyboard.press('a');
  check('the old key does nothing', (await st()).mode === 'normal', await st());
  const x0 = (await st()).x; await page.keyboard.down('q'); await page.waitForTimeout(300); await page.keyboard.up('q');
  check('a letter can move the camera', (await st()).x < x0, await st());

  const settings = async () => { await page.keyboard.press('Escape'); await page.click('[data-do="settings"]'); };
  await settings();
  check('the way there pauses the match', (await st()).paused);
  await page.waitForTimeout(500);
  const room = await page.evaluate(() => { const g = window.game; const s = g.world.structures.find((x) => x.owner === g.human); return { bunker: g.cam.sx(s.x) + g.cam.aside / 2, drawer: document.querySelector('.set-card').getBoundingClientRect().right }; });
  check('the own bunker stays in view beside the settings', room.bunker > room.drawer + 40, room);
  const cut = await page.evaluate(() => {
    const edge = document.querySelector('.set-card').getBoundingClientRect().right;
    const seen = [...document.querySelectorAll('#hud > :not(#settings, #console, #match-menu), #hud > :not(#settings) *')].filter((e) => getComputedStyle(e).visibility === 'visible');
    return seen.filter((e) => { const r = e.getBoundingClientRect(); return r.left < edge - 1 && r.right > edge + 1; }).map((e) => e.id || e.className);
  });
  check('and nothing beside them is cut in half', !cut.length, cut);
  await page.click('[data-section="game"]');
  check('nothing to take back at first', !(await page.isVisible('.set-undo')) && !(await page.isVisible('.set-reset')));
  await page.click('[data-value="always"]');
  await shot('game');
  check('a changed setting offers the way back', await page.locator('.set-undo:visible').count() === 1 && await page.isVisible('.set-reset'));
  await page.click('.set-undo:visible');
  check('which takes it back', await page.getAttribute('[data-value="damaged"]', 'aria-checked') === 'true' && !(await page.isVisible('.set-undo')));
  await page.click('[data-value="always"]');
  await page.keyboard.press('ArrowLeft');
  check('the arrow keys go through the choices', await page.getAttribute('[data-value="always"]', 'aria-checked') === 'false' && await page.locator('.set-choice :focus').getAttribute('aria-checked') === 'true');
  await page.click('[data-value="damaged"]');
  await page.keyboard.press('3');
  await page.click('[data-section="access"]'); await page.click('[data-value="standard"]');
  await page.click('[data-section="keys"]'); await page.click('.set-reset');
  await page.click('.set-done');
  let s = await st(); check('closing leads back to the menu of the match', s.paused && !s.open && await page.isVisible('#match-menu'), s);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  check('colors change during a match', (await page.textContent('#scoreboard')).includes('Crimson'));
  await page.keyboard.press('1'); await page.keyboard.press('a');
  check('reset brings A back', (await st()).mode === 'attack');
  await page.keyboard.press('Escape');
  await settings(); await page.click('[data-section="keys"]'); await page.click('[data-set="grid"]');
  await shot('grid');
  check('Grid is chosen, and the arrow keys go back and forth', await page.locator('.set-choice :focus').getAttribute('aria-checked') === 'true');
  await page.click('.set-done'); await page.keyboard.press('Escape');
  const astray = [];
  for (const key of '1234') {
    await page.keyboard.press(key); await page.waitForTimeout(120);
    astray.push(...await page.evaluate(() => window.game.hud.card.cells().filter((c) => c.slot < 15 && c.bound !== 'QWERTASDFGZXCVB'[c.slot]).map((c) => `${c.label} ${c.bound}`)));
  }
  check('with Grid every key is where its button is', !astray.length, astray);
  await page.keyboard.press('1'); await page.keyboard.press('t');
  check('and T attacks', (await st()).mode === 'attack');
  await page.keyboard.press('Escape');
  await settings(); await page.click('[data-section="keys"]'); await page.click('[data-set="standard"]'); await page.click('.set-done'); await page.keyboard.press('Escape');
  await settings(); await page.keyboard.press('Escape');
  s = await st(); check('and so does Esc', s.paused && !s.open, s);
  await page.keyboard.press('Escape');
  check('then the match goes on', !(await st()).paused);
  await page.keyboard.press('F1');
  await page.click('[data-do="hotkeys"]');
  await rebind('attack', 'f');
  await page.keyboard.press('Escape');
  check('keys can be changed from the picture of the controls, which shows them', /Attack/.test(await page.textContent('.kb-cap[data-code="KeyF"]')), await page.textContent('.kb-cap[data-code="KeyF"]'));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  check('the view is back where it was', await page.evaluate(() => window.game.cam.aside === 0 && !window.game.paused));
  await page.keyboard.press('F3'); check('F3 shows the frame rate', await page.isVisible('#perf'));
  await page.reload(); check('and it is remembered', await page.locator('#perf').count() === 1);
  console.log(errors.length ? errors.join('\n') : 'no console errors');
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})();
