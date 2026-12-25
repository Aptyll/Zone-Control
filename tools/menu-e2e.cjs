// Walks through the menus in a real browser: first visit, choosing a match, pause, the end screen and the way back.
// Usage: NODE_PATH=$(npm root -g) node tools/menu-e2e.cjs [url] [screenshotDir]   (env: W, H, RENDERER=2d)
// Needs the dev server, because it adds a page of its own the way another module would.
const { chromium } = require('playwright');
(async () => {
  const url = process.argv[2] || 'http://localhost:5173/';
  const dir = process.argv[3];
  const { W = 1440, H = 900, RENDERER = '2d' } = process.env;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: +W, height: +H } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  let failed = 0;
  const check = (name, ok, s) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' ' + JSON.stringify(s)}`); };
  const shot = async (n) => { if (dir) { await page.waitForTimeout(350); await page.screenshot({ path: `${dir}/${n}.png` }); } };
  const st = () => page.evaluate(() => {
    const g = window.game, menu = g.hud.menu;
    return { menu: menu.isOpen, page: document.getElementById('menu').dataset.page, playing: g.playing, paused: g.paused, mode: g.options.mode, level: g.options.difficulty, over: g.world.over !== undefined && g.world.winner >= 0 };
  });
  /** The whole button can be seen and clicked. */
  const inView = (sel) => page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
  }, sel);
  const open = () => page.waitForFunction(() => window.game?.hud.menu.isOpen, null, { timeout: 30000 });

  await page.goto(`${url}?renderer=${RENDERER}`);
  await open();
  check('a new player sees one main button, the tutorial', (await page.locator('#menu .big-btn:visible').allTextContents()).join() === 'Start tutorial' && await inView('#tut-btn'));
  await shot('1-first-visit');
  await page.click('#skip-btn');
  check('skipping it leads to choosing a match', await inView('#start-btn'));
  check('which starts on Teams and Easy', await page.isVisible('[data-m="teams"][aria-checked="true"]') && await page.isVisible('[data-d="easy"][aria-checked="true"]'));
  await shot('2-choose');
  await page.keyboard.press('Escape');
  check('Esc goes back', await page.isVisible('#skip-btn'));
  await page.click('#skip-btn');
  await page.click('[data-m="ffa"]');
  await page.click('[data-d="hard"]');
  await page.click('#start-btn');
  await page.waitForFunction(() => window.game.playing && !window.game.waiting, null, { timeout: 60000 });
  let s = await st();
  check('Play starts the chosen match', !s.menu && s.mode === 'ffa' && s.level === 'hard', s);

  await page.keyboard.press('Escape');
  check('Esc pauses', (await st()).paused);
  await shot('3-pause');
  await page.click('#quit-btn');
  s = await st();
  check('quitting leads to the menu', s.menu && !s.playing && s.page === 'home', s);
  check('which remembers the choice', await page.isVisible('[data-m="ffa"][aria-checked="true"]') && await page.isVisible('[data-d="hard"][aria-checked="true"]'));
  check('and still offers the tutorial', await inView('#tut-btn'));
  await shot('4-return');

  await page.click('nav [data-page="learn"]');
  check('How to play lists the controls', (await page.textContent('.page-learn')).includes('Attack-move'));
  await shot('5-learn');
  await page.click('#menu-settings');
  await page.keyboard.press('Escape');
  check('Esc closes the settings first', (await st()).page === 'learn' && !(await page.isVisible('#settings')));
  await page.keyboard.press('Escape');
  check('then returns to the first page', (await st()).page === 'home');

  // a page and an end screen part from another module
  await page.evaluate(async () => {
    const { addPage, addPart } = await import('/src/menu/pages.ts');
    window.log = [];
    addPage({ id: 'probe', title: 'Probe', mount(host, { arg }) { host.textContent = `probe ${arg}`; return () => window.log.push('page closed'); } });
    addPart('end', 10, (host, { menu, won }) => {
      host.innerHTML = '<button id="probe">Open</button>';
      host.firstChild.onclick = () => menu.open('probe', won);
      return () => window.log.push('part closed');
    });
  });
  await page.click('#start-btn');
  await page.waitForFunction(() => window.game.playing && !window.game.waiting, null, { timeout: 60000 });
  await page.evaluate(() => window.game.hud.showEnd(0));
  check('the end screen shows its parts and the main button', await page.isVisible('#probe') && await inView('#again-btn'));
  await shot('6-end');
  await page.click('#probe');
  check('a part opens a page with an argument', (await page.textContent('.page-probe')) === 'probe true');
  await page.keyboard.press('Escape');
  check('Esc returns to the end screen', await page.isVisible('#again-btn') && !(await st()).menu);
  await page.click('#again-btn');
  await page.waitForFunction(() => window.game.playing && !window.game.waiting, null, { timeout: 60000 });
  check('playing again closes everything', (await page.evaluate(() => window.log.join())) === 'page closed,part closed' && !(await page.isVisible('#overlay')));

  console.log(errors.length ? errors.join('\n') : 'no console errors');
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})();
