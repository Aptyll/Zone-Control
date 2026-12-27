// Walks through the menus in a real browser: first visit, choosing a match, the menu of a match, the end screen and the way back.
// Usage: NODE_PATH=$(npm root -g) node tools/menu-e2e.cjs [url] [screenshotDir]   (env: W, H, RENDERER=2d)
// Needs the dev server, because it adds a page of its own the way another module would.
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');
(async () => {
  const url = gameUrl(process.argv[2]);
  const dir = process.argv[3];
  const { W = 1440, H = 900, RENDERER = '2d' } = process.env;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: +W, height: +H } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // what the browser reports without an exception, like a size that changes while it is watched
  await page.addInitScript(() => addEventListener('error', (e) => { if (!e.error && e.message) console.error(e.message); }));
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
  /** Is the camp behind the menu? In 3D it is seen from low down. */
  const camp = () => page.evaluate((three) => {
    const { world, cam, playing } = window.game;
    return !playing && world.units.some((u) => u.alive && u.owner === 0 && u.type === 4) && (cam.shot !== null) === three;
  }, RENDERER === 'three');

  await page.goto(`${url}?renderer=${RENDERER}`);
  await open();
  check('a new player sees one main button, the tutorial', (await page.locator('#menu .big-btn:visible').allTextContents()).join() === 'Start tutorial' && await inView('#tut-btn'));
  check('with the camp behind it', await camp());
  await shot('1-first-visit');
  await page.click('#skip-btn');
  check('skipping it leads to choosing a match', await inView('#start-btn'));
  check('which starts on Teams and Easy', await page.isVisible('[data-m="teams"][aria-checked="true"]') && await page.isVisible('[data-d="easy"][aria-checked="true"]'));
  await shot('2-choose');
  await page.keyboard.press('Escape');
  check('Esc goes back', await page.isVisible('#skip-btn'));
  await page.click('#skip-btn');
  await page.click('[data-m="teams"]');
  await page.keyboard.press('ArrowRight');
  check('the arrow keys go through the choices', await page.isVisible('[data-m="ffa"][aria-checked="true"]'));
  await page.click('[data-d="hard"]');
  // Enter means Play, whatever was clicked last. Held down a little too long, it must not end the opening as well
  await page.keyboard.down('Enter'); await page.keyboard.down('Enter');
  // the opening: the whole arena, everybody's name, and only then the match
  await page.waitForFunction(() => window.game.playing && !window.game.waiting, null, { timeout: 60000 });
  const opening = await page.evaluate(() => {
    const { world, cam, intro } = window.game;
    const names = [...document.querySelectorAll('.intro-player')].map((e) => {
      const r = e.getBoundingClientRect();
      return { text: e.textContent, x: r.left + r.width / 2, y: r.top + r.height / 2, seen: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight };
    });
    const [hx, hy] = world.starts[window.game.human];
    const you = names.find((n) => n.text.startsWith('You'));
    const plates = [...document.querySelectorAll('.intro-team')].map((e) => e.getBoundingClientRect());
    const own = document.querySelector('.intro-team.own').getBoundingClientRect();
    return {
      showing: intro.showing, time: world.time, count: names.length, seen: names.every((n) => n.seen),
      beside: (you.x < cam.w / 2) === (hx < 100) && own.top < cam.sy(hy) && own.bottom > cam.sy(hy),
      level: new Set(plates.map((r) => Math.round(r.top))).size === 2,
      all: world.starts.every(([x, y]) => cam.sx(x) > 0 && cam.sx(x) < cam.w && cam.sy(y) > 0 && cam.sy(y) < cam.h),
      hud: getComputedStyle(document.getElementById('console')).visibility, offer: document.querySelector('#intro > button').offsetWidth > 0,
    };
  });
  check('a match opens with the whole arena and a name at every corner', opening.showing && opening.all && opening.count === 4 && opening.seen && opening.beside && opening.level, opening);
  check('while its clock stands still and nothing else is on the screen', opening.time === 0 && opening.hud === 'hidden' && !opening.offer, opening);
  await page.keyboard.up('Enter');
  await shot('2-opening');
  const home = () => page.waitForFunction(() => {
    const { cam, world, human, intro, playing } = window.game;
    const [x, y] = world.starts[human];
    return playing && !intro.on && cam.zoom === cam.startZoom && cam.sx(x) > 0 && cam.sx(x) < cam.w && cam.sy(y) > 0 && cam.sy(y) < cam.h;
  }, null, { timeout: 30000 }).then(() => true, () => false);
  await page.keyboard.press('Escape');
  check('any key ends it and leads to the own bunker', await home() && await page.evaluate(() => getComputedStyle(document.getElementById('console')).visibility) === 'visible' && !(await page.evaluate(() => window.game.paused)));
  let s = await st();
  check('Play starts the chosen match', !s.menu && s.mode === 'ffa' && s.level === 'hard', s);
  check('and leaves the camp', !(await camp()) && await page.evaluate(() => window.game.cam.shot === null && window.game.world.units.filter((u) => u.alive && u.owner === 0).length < 5));

  // the menu of a match. Esc first cancels whatever is waiting, then opens it
  const esc = () => page.keyboard.press('Escape');
  const view = () => page.evaluate(() => (window.game.hud.match.isOpen ? document.querySelector('.match-card').classList[1] : ''));
  check('nothing but the match is on the screen', await page.isHidden('#match-menu') && await page.locator('#topleft').count() === 0);
  await page.waitForFunction(() => window.game.world.units.some((u) => u.alive && u.owner === window.game.human && u.type < 5)); // without soldiers there is nothing to order
  await page.keyboard.press('1'); await page.keyboard.press('a');
  await esc();
  check('Esc cancels an order that waits for its target', !(await st()).paused && await view() === '' && await page.evaluate(() => window.game.input.mode.kind === 'normal'));
  await page.keyboard.press('4');
  await esc();
  check('and closes the upgrades', !(await st()).paused && await view() === '' && !(await page.evaluate(() => window.game.hud.upgradesOpen)));
  await esc();
  check('with nothing to cancel it opens the menu and pauses', (await st()).paused && await view() === 'menu');
  await shot('3-pause');
  const x0 = await page.evaluate(() => window.game.cam.x);
  await page.keyboard.down('ArrowRight'); await page.waitForTimeout(200); await page.keyboard.up('ArrowRight');
  await page.mouse.click(20, +H / 2);
  check('keys and clicks do not reach the match behind it', await page.evaluate(() => window.game.cam.x) === x0 && (await st()).paused);
  await esc();
  check('Esc closes it again', !(await st()).paused && await view() === '');
  await esc(); await page.keyboard.press('Enter');
  check('and so does Enter', !(await st()).paused && await view() === '');
  await esc(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  check('the arrow keys reach the settings', await page.isVisible('#settings:not([inert])'));
  await esc();
  check('which lead back to the menu', await view() === 'menu' && !(await page.isVisible('#settings:not([inert])')));
  await page.click('[data-do="controls"]');
  const caps = (kind) => page.$$eval(`.kb-cap.${kind}`, (l) => l.map((e) => e.textContent).join(' '));
  check('the controls open from the menu', await view() === 'controls' && await inView('[data-do="back"]'));
  check('as a keyboard with what soldiers can do', (await caps('own')).includes('AAttack') && (await caps('always')).includes('3Builder'));
  await shot('3-controls');
  await page.keyboard.press('3');
  check('selecting the Builder on it shows the Builder\'s keys', (await caps('own')).includes('ZBunker') && !(await caps('own')).includes('Attack'));
  await page.keyboard.down('p');
  check('a pressed key lights up and does nothing else', (await caps('down')) === 'P' && await view() === 'controls' && (await st()).paused);
  await page.keyboard.up('p');
  await esc();
  check('and lead back to it', await view() === 'menu');
  await esc(); await page.keyboard.press('F1');
  check('F1 shows them straight away', await view() === 'controls' && (await st()).paused);
  await page.keyboard.press('F1');
  check('and leads back to the match', await view() === '' && !(await st()).paused);
  const muted = () => page.evaluate(() => window.game.audio.muted);
  const loud = !(await muted());
  await esc(); await page.click('[data-do="sound"]');
  check('the menu switches the sound', await muted() === loud);
  await esc(); await page.keyboard.press('u');
  check('and so does its key, which says so', await muted() !== loud && (await page.textContent('#answer')).includes('Sound'));

  await page.evaluate(() => { window.game.world.tick = 20 * 90; });
  await esc(); await page.click('[data-do="restart"]');
  check('starting over asks first once a match has gone on for a while', await view() === 'restart' && (await st()).paused);
  await page.click('[data-do="restart-now"]');
  await page.waitForFunction(() => window.game.playing && !window.game.waiting && window.game.world.time < 30, null, { timeout: 60000 });
  check('without a key or a click the opening ends by itself', await home());
  s = await st();
  check('and starts the same match again', !s.paused && s.mode === 'ffa' && s.level === 'hard' && await view() === '', s);
  await page.evaluate(() => { window.game.world.tick = 20 * 90; });
  await esc(); await page.click('[data-do="leave"]');
  check('leaving asks, too', await view() === 'leave');
  await shot('3-leave');
  await esc();
  check('Esc keeps the match', await view() === 'menu' && (await st()).playing);
  await page.click('[data-do="leave"]'); await page.click('[data-do="leave-now"]');
  s = await st();
  check('leaving leads to the main menu and the camp', s.menu && !s.playing && s.page === 'home' && await view() === '' && await camp(), s);
  check('which remembers the choice', await page.isVisible('[data-m="ffa"][aria-checked="true"]') && await page.isVisible('[data-d="hard"][aria-checked="true"]'));
  check('and still offers the tutorial', await inView('#tut-btn'));
  await shot('4-return');

  await page.click('nav [data-page="learn"]');
  check('How to play lists the controls', (await page.textContent('.page-learn')).includes('AAttack'));
  await shot('5-learn');
  await page.click('#menu-settings');
  await page.keyboard.press('Escape');
  check('Esc closes the settings first', (await st()).page === 'learn' && !(await page.isVisible('#settings:not([inert])')));
  await page.click('#menu-settings');
  check('the settings leave the top bar and the scene in view', await page.isVisible('nav [data-page="home"]') && !(await page.isVisible('.page-learn')));
  await page.click('#menu-settings');
  check('their button closes them too', !(await page.isVisible('#settings:not([inert])')) && await page.isVisible('.page-learn'));
  await page.click('#menu-settings');
  await page.click('nav [data-page="learn"]');
  check('and so does a tab', !(await page.isVisible('#settings:not([inert])')) && await page.isVisible('.page-learn'));
  await page.keyboard.press('Escape');
  check('then returns to the first page', (await st()).page === 'home');
  await page.keyboard.press('Escape');
  check('where Esc opens the settings', await page.isVisible('#settings:not([inert])'));
  await page.keyboard.press('Escape');
  check('and closes them', (await st()).page === 'home' && !(await page.isVisible('#settings:not([inert])')));

  // a page and an end screen part from another module
  await page.evaluate(async () => {
    const { addPage, addPart } = await import('/src/menu/pages.ts');
    const { World } = await import('/src/sim/world.ts');
    window.log = [];
    addPage({
      id: 'scene', title: 'Scene', mount() {},
      stage: () => ({ world: (window.own = new World({ mode: 'ffa' })), update: () => (window.moved = true, 1) }),
    });
    addPage({ id: 'probe', title: 'Probe', mount(host, { arg }) { host.textContent = `probe ${arg}`; return () => window.log.push('page closed'); } });
    addPart('end', 10, (host, { menu, won }) => {
      host.innerHTML = '<button id="probe">Open</button>';
      host.firstChild.onclick = () => menu.open('probe', won);
      return () => window.log.push('part closed');
    });
  });
  await page.evaluate(() => window.game.hud.menu.open('scene'));
  await page.waitForFunction(() => window.moved);
  check('a page can bring its own scene', await page.evaluate(() => window.game.world === window.own));
  await page.keyboard.press('Escape');
  check('and the camp is back after it', await camp());
  await page.click('#start-btn');
  await page.waitForFunction(() => window.game.playing && !window.game.waiting, null, { timeout: 60000 });
  await page.evaluate(() => { window.own = null; window.game.hud.menu.open('scene'); });
  check('but not over a match', await page.evaluate(() => window.own === null && window.game.playing));
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.game.hud.showEnd(0));
  // it has come up, which takes longer on a busy machine, and a click right then does nothing
  await page.waitForFunction(() => document.querySelector('#again-btn')?.getBoundingClientRect().bottom <= innerHeight, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(600);
  check('the end screen shows its parts and the main button', await page.isVisible('#probe') && await inView('#again-btn'));
  await shot('6-end');
  await page.click('#probe');
  check('a part opens a page with an argument', (await page.textContent('.page-probe')) === 'probe true');
  await page.keyboard.press('Escape');
  check('Esc returns to the end screen', await page.isVisible('#again-btn') && !(await st()).menu);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.game.playing && !window.game.waiting && !window.game.hud.end.isOpen, null, { timeout: 60000 });
  check('Enter plays again and closes everything', (await page.evaluate(() => window.log.join())) === 'page closed,part closed' && !(await page.isVisible('#overlay')));

  console.log(errors.length ? errors.join('\n') : 'no console errors');
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})();
