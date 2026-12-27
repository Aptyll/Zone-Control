// Walks through the collection in a real browser: a new player, the crate for the tutorial, skins and pictures,
// backgrounds, a legendary skin, wearing them in a match, and the level bar after it.
// Usage: NODE_PATH=$(npm root -g) node tools/collection-e2e.cjs [url] [screenshotDir]
//   env: W, H, RENDERER=three (slow without a graphics card), PARTS=new,tutorial,crates,backgrounds,legend,match to walk only some of them,
//   which can run at the same time as the others
const { chromium } = require('playwright');
(async () => {
  const url = process.argv[2] || 'http://localhost:5173/';
  const dir = process.argv[3];
  const { W = 1280, H = 720, RENDERER = '2d', PARTS } = process.env;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errors = [];
  let failed = 0;
  let page;
  const check = (name, ok, s) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || s === undefined ? '' : ' ' + JSON.stringify(s)}`); };
  /** Opens the game for a player with this collection. */
  const start = async (collection) => {
    page = await (await browser.newContext({ viewport: { width: +W, height: +H } })).newPage();
    await page.addInitScript(() => performance.setResourceTimingBufferSize(5000)); // the files of the development server alone are more than the usual 250
    page.setDefaultTimeout(60000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.route('**/seed', (r) => r.fulfill({ contentType: 'text/html', body: '' }));
    await page.goto(`${url}seed`);
    await page.evaluate((c) => localStorage.setItem('zc-collection', JSON.stringify(c)), collection);
    await page.goto(`${url}?renderer=${RENDERER}`);
    await page.waitForFunction(() => window.game?.hud.menu.isOpen);
  };
  const shot = async (n) => { if (dir) { await page.waitForTimeout(400); await page.screenshot({ path: `${dir}/${n}.png` }); } };
  const text = (sel) => page.locator(sel).first().innerText();
  const seen = (sel) => page.locator(sel).first().isVisible();
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('zc-collection')));
  const tab = '[data-page="collection"]';
  const crateReady = () => page.locator('.crate-layer.ready:not(.done)').waitFor();
  const play = async () => {
    await page.click('#skip-btn');
    await page.click('#start-btn');
    await page.waitForFunction(() => window.game.playing && !window.game.waiting);
  };
  /** Selects a Trooper of a player, or clicks on one of somebody else's. Returns its picture: one in a skin is twice as wide as a portrait. */
  const inConsole = (player) => page.evaluate(async (player) => {
    const { game } = window;
    const w = game.world;
    const soldier = () => w.units.find((u) => u.alive && u.type === 0 && u.owner === player && u.inside < 0);
    for (let i = 0; i < 2000 && !soldier(); i++) w.step();
    game.selection.clear();
    if (player === game.human) game.selection.add(soldier().id);
    else game.looked = soldier();
    await new Promise((done) => setTimeout(done, 1500));
    const c = document.querySelector('#selpanel .portrait canvas');
    const files = performance.getEntriesByType('resource').flatMap((r) => r.name.match(/portraits\/((?:skins\/)?[\w-]+)\.webp/)?.[1] ?? []);
    return { files, drawn: c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data[3] === 255 };
  }, player);

  const parts = {
    async new() {
      await start({ points: 0 });
      await page.click(`nav ${tab}`);
      check('a new player reads how to get crates', /Play matches/.test(await text('.coll-level')) && !(await seen('.coll-level .big-btn')));
      check('and has the standard look and the first pictures', (await text('.coll-kind small')) === '1 of 22' && /6 of \d+/.test(await page.locator('.coll-kind').last().innerText()));
      await page.locator('.coll-grid .locked').first().click();
      check('a locked skin can be looked at, but is not worn', /Not yours yet/.test(await text('.coll-name')) && !(await saved()).chosen?.['skin.trooper']);
      await shot('new-locked');
    },

    async tutorial() {
      await start({ points: 0 });
      await page.click('#tut-btn');
      await page.locator('.tut-skip').waitFor();
      while (!(await seen('.end-card'))) await page.evaluate(() => document.querySelector('.tut-skip').click());
      await shot('tutorial-end');
      await page.click('.tut-parts button');
      await crateReady();
      await page.locator('.crate-item', { hasText: 'Trooper' }).click();
      await page.click('.crate-kept .big-btn');
      check('the tutorial gives a crate, and its last card is still there after it', (await seen('.end-card #real-btn')) && !(await seen('.tut-parts button')));
      await page.click('.end-card #menu-btn');
      await page.locator('#start-btn').waitFor();
      check('the first page does not offer it again', !(await seen('.crate-offer')) && (await saved()).points === 100, await saved());
    },

    async crates() {
      await start({ points: 260 });
      await page.click(`nav ${tab}`);
      check('two crates are waiting', /2 crates/.test(await text('.coll-level')) && (await page.locator(`nav ${tab} i`).count()) === 1);
      await page.click('.coll-level .big-btn');
      await crateReady();
      const names = await page.locator('.crate-item b').allInnerTexts();
      check('the first crate has a Trooper, a Raider and a Brute', names.length === 3 && ['Trooper', 'Raider', 'Brute'].every((u) => names.some((n) => n.endsWith(u))), names);
      await shot('crates-choose');
      await page.click('.crate-later');
      await page.click('.coll-level .big-btn');
      await crateReady();
      check('putting it off keeps the same three', (await page.locator('.crate-item b').allInnerTexts()).join() === names.join());
      await page.locator('.crate-item', { hasText: 'Trooper' }).click();
      const trooper = names.find((n) => n.endsWith('Trooper'));
      check('the kept one is worn at once', (await text('.crate-kept h2')) === trooper && /Troopers wear it now/.test(await text('.crate-worn')) && !!(await saved()).chosen['skin.trooper'], await text('.crate-kept'));
      await shot('crates-kept');
      await page.click('.crate-worn button');
      check('the old look can come back', !(await saved()).chosen['skin.trooper'] && /Wear it/.test(await text('.crate-worn button')));
      await page.click('.crate-worn button');
      await page.click('.crate-kept .big-btn');
      await crateReady();
      check('the next crate has something else', !(await page.locator('.crate-item b').allInnerTexts()).includes(trooper));
      await page.locator('.crate-item', { hasNotText: /Trooper|picture/ }).first().focus();
      await page.keyboard.press('Enter');
      check('the keyboard works, and there are no more crates', (await text('.crate-kept .big-btn')) === 'Done');
      await page.keyboard.press('Enter');
      const mine = await page.locator('.coll-grid button:not(.locked) b').allInnerTexts();
      check('the page shows the new item, and the mark on the tab is gone', !(await seen('.crate-layer')) && mine.length === 2 && !(await page.locator(`nav ${tab} i`).count()), mine);

      await page.locator('.coll-kind', { hasText: 'Trooper' }).click();
      const marked = await text('.coll-grid [aria-checked="true"] b');
      check('the worn skin is marked', trooper === `${marked} Trooper`, [marked, trooper]);
      await page.locator('.coll-grid button', { hasText: 'Standard' }).click();
      check('one click goes back to the standard look', /Standard Trooper/.test(await text('.coll-name')) && !(await saved()).chosen['skin.trooper']);
      await page.locator('.coll-kind', { hasText: 'Pictures' }).click();
      await page.locator('.coll-grid button', { hasText: 'Sniper' }).click();
      check('a picture is chosen the same way, and shows in the corner', (await saved()).chosen.picture === 'pic.sniper' && /sniper/.test(await page.locator('.menu-player img').getAttribute('src')));
      await shot('crates-pictures');
      await page.locator('.coll-grid button', { hasText: 'Nuke' }).click();
      check('a picture for a milestone says how to get it', /Launch a nuke to get it/.test(await text('.coll-name')) && (await saved()).chosen.picture === 'pic.sniper', await text('.coll-name'));
      await shot('crates-milestone');
    },

    async backgrounds() {
      await start({ points: 700, opened: 3, owned: { 'bg.storm': 1 }, crate: ['trooper.frost', 'bg.dunes', 'pic.bunker'] });
      /** The background around the arena, and whether it can be seen. There is none in the simple look. */
      const around = () => page.evaluate(async () => {
        const { view } = window.game;
        if (!view.around) return null;
        for (let i = 0; i < 100 && view.around.now?.kit.air !== view.around.built.get(view.around.wanted)?.kit.air; i++) await new Promise((done) => setTimeout(done, 100));
        return [view.around.wanted, !view.studio.showing && view.around.now.kit.room.visible];
      });
      const shows = async (name) => { const a = await around(); return RENDERER === '2d' ? a === null : a?.join() === `${name},true`; };
      check('everybody starts with the Lighting Rig', await shows('rig'), await around());
      await page.click(`nav ${tab}`);
      await page.locator('.coll-kind', { hasText: 'Backgrounds' }).click();
      check('it is there in the collection, and marked', /Lighting Rig\s+Everybody starts with this one\s+Your main menu shows this/.test(await text('.coll-name')) && (await text('.coll-grid [aria-checked="true"] b')) === 'Lighting Rig' && (await shows('rig')), await text('.coll-name'));
      await page.locator('.coll-grid button', { hasText: 'Northern Lights' }).click();
      check('one that the player does not have can be looked at', /Not yours yet/.test(await text('.coll-name')) && !(await saved()).chosen?.background && (await shows('aurora')), await around());
      await shot('backgrounds-locked');
      await page.click('nav [data-page="home"]');
      check('but the main menu keeps theirs', await shows('rig'), await around());
      await page.click(`nav ${tab}`);
      await page.locator('.coll-grid button', { hasText: 'Storm' }).click();
      await page.click('nav [data-page="home"]');
      check('one click on another that is theirs, and the main menu shows it', (await saved()).chosen.background === 'bg.storm' && (await shows('storm')), await around());
      await page.click(`nav ${tab}`);
      await page.click('.coll-level .big-btn');
      await crateReady();
      const dunes = page.locator('.crate-item', { hasText: 'Desert Dusk' });
      check('a crate says that it is a background', /Common background/.test(await dunes.innerText()), await dunes.innerText());
      await shot('backgrounds-crate');
      await dunes.click();
      check('and the kept one is there at once', /Your main menu shows it now/.test(await text('.crate-worn')) && (await saved()).chosen.background === 'bg.dunes', await text('.crate-kept'));
      await page.click('.crate-kept .big-btn');
      check('behind the soldiers, too', /Desert Dusk/.test(await text('.coll-name')) && (await shows('dunes')), await around());
      await shot('backgrounds-kept');
      await page.click('nav [data-page="home"]');
      /** Whether the arena has the light of a match, and not that of the place it stands in, and whether the player colors are the strong ones. */
      const matchLight = () => page.evaluate(() => {
        const { around, light, scene } = window.game.view;
        return !around || (light.sun.color.equals(around.home.lamp) && scene.environment === around.home.around);
      });
      const calmPaint = () => page.evaluate(() => window.game.view.calmness ?? 0);
      check('its light falls on the soldiers, and their paint is calm', RENDERER === '2d' || (!(await matchLight()) && (await calmPaint()) === 1), await calmPaint());
      await play();
      const seen = await page.evaluate(() => [...(window.game.view.around?.built.values() ?? [])].some((b) => b.kit.room.visible || b.kit.ground.visible));
      check('a match shows none of it, and has its own light and strong player colors', !seen && (await matchLight()) && (await calmPaint()) === 0, await calmPaint());
    },

    async legend() {
      // somebody who has the other legendary skins, so that the Knight Trooper is the one that is left
      await start({ points: 700, opened: 3, owned: { 'trooper.frost': 1, 'raider.hussar': 1, 'brute.bastion': 1, 'sniper.lancer': 1, 'howitzer.bombard': 1 }, chosen: { 'skin.trooper': 'trooper.frost' } });
      await page.click(`nav ${tab}`);
      check('the crate of level 5 is said to have a legendary skin', /with a legendary skin/.test(await text('.coll-level')), await text('.coll-level'));
      await page.click('.coll-level .big-btn');
      await crateReady();
      const middle = page.locator('.crate-item').nth(1);
      check('it stands in the middle', /Knight Trooper\s+Legendary/.test(await middle.innerText()), await middle.innerText());
      await shot('legend-choose');
      await middle.click();
      await page.click('.crate-kept .big-btn');
      check('and is worn at once', (await saved()).chosen['skin.trooper'] === 'trooper.knight' && /Knight Trooper/.test(await text('.coll-name')));
      await page.goto(`${url}?renderer=${RENDERER}`);
      await play();
      const mine = await inConsole(0);
      check('the console shows a Knight', mine.drawn && mine.files.includes('skins/trooper-knight'), mine);
      if (RENDERER !== '2d') {
        await page.waitForFunction(() => window.game.view.models.armory.here.some((l) => l?.n)); // the opening of a match shows the whole board first
        const lit = await page.evaluate(() => window.game.view.models.armory.here.find(Boolean).mats.every((m) => window.game.view.lit.has(m.body)));
        check('Knights stand on the board, in the same light as the others', lit);
      }
      await shot('legend-match');
    },

    async match() {
      await start({ points: 330, opened: 2, owned: { 'trooper.frost': 1 }, chosen: { 'skin.trooper': 'trooper.frost' } });
      await play();
      const worn = await page.evaluate(() => { const on = window.game.view.models?.wardrobe; return on ? [on.skin(0, 0) > 0, on.skin(1, 0), on.skin(2, 0)] : null; });
      check('the soldiers of a match wear it, those of the others do not', RENDERER === '2d' ? worn === null : worn.join() === 'true,0,0', worn);
      const [mine, partners] = [await inConsole(0), await inConsole(1)];
      check('the console shows my soldier in its skin', mine.drawn && mine.files.includes('skins/trooper-frost'), mine);
      check("and the partner's as it is", partners.drawn && partners.files.includes('trooper') && partners.files.filter((f) => f.startsWith('skins/')).length === 1, partners);
      await shot('match-start');
      await page.evaluate(() => {
        const w = window.game.world;
        for (let i = 0; i < 20 * 60 * 3; i++) w.step();
        for (const s of w.structures) if (s.alive && s.type === 0 && !w.allied(s.owner, 0)) w.destroyStruct(s, 0);
      });
      await page.locator('.end-level button').waitFor();
      const level = [await text('.end-level'), await page.getAttribute('.end-level small', 'data-tip')].join();
      check('winning fills the bar to the next level, and that brings a crate', /Level 4/.test(level) && /\+12\d/.test(level) && /2\d for playing, 100 for winning/.test(level) && /Open crate/.test(level), level);
      const rifles = page.locator('.end-picture[data-tip^="Crossed Rifles"]');
      await rifles.click();
      check('the first victory brings a picture, and one click uses it', (await rifles.getAttribute('aria-pressed')) === 'true' && (await saved()).chosen.picture === 'pic.rifles', await text('.end-honors'));
      await shot('match-end');
      await page.click('.end-level button');
      await crateReady();
      await page.keyboard.press('Escape');
      check('Esc goes back to the result, and the crate still waits', (await seen('#again-btn')) && !(await seen('.crate-layer')) && (await seen('.end-level button')));
      await page.click('.end-level button');
      await crateReady();
      await page.locator('.crate-item').first().click();
      await page.click('.crate-kept .big-btn');
      check('after opening it the button is gone', (await seen('.end-level')) && !(await seen('.end-level button')));
      await page.click('#again-btn');
      await page.waitForFunction(() => window.game.playing && window.game.world.winner < 0);
      check('and the next match starts', !(await seen('.end-level')));
    },
  };

  for (const name of PARTS ? PARTS.split(',') : Object.keys(parts)) {
    await parts[name]();
    await page.context().close();
  }
  check('no errors in the console', errors.length === 0, errors.slice(0, 5));
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
