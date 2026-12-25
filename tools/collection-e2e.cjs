// Walks through the collection in a real browser: a new player, their first crates, skins and pictures, and wearing them in a match.
// Usage: NODE_PATH=$(npm root -g) node tools/collection-e2e.cjs [url] [screenshotDir]   (env: W, H, RENDERER=three)
const { chromium } = require('playwright');
(async () => {
  const url = process.argv[2] || 'http://localhost:5173/';
  const dir = process.argv[3];
  const { W = 1280, H = 720, RENDERER = '2d' } = process.env;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errors = [];
  let failed = 0;
  const check = (name, ok, s) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || s === undefined ? '' : ' ' + JSON.stringify(s)}`); };
  /** Opens the collection for a player with these points. */
  const visit = async (points) => {
    const page = await (await browser.newContext({ viewport: { width: +W, height: +H } })).newPage();
    page.setDefaultTimeout(60000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.route('**/seed', (r) => r.fulfill({ contentType: 'text/html', body: '' }));
    await page.goto(`${url}seed`);
    await page.evaluate((p) => localStorage.setItem('zc-collection', JSON.stringify({ points: p })), points);
    await page.goto(`${url}?renderer=${RENDERER}`);
    await page.waitForFunction(() => window.game?.hud.menu.isOpen);
    await page.click('nav [data-page="collection"]');
    return page;
  };
  const shot = async (page, n) => { if (dir) { await page.waitForTimeout(400); await page.screenshot({ path: `${dir}/${n}.png` }); } };
  const text = (page, sel) => page.locator(sel).first().innerText();
  const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('zc-collection')));

  // ---------------------------------------------------------------- somebody who has not played yet
  let page = await visit(0);
  check('a new player reads how to get crates', /Play matches/.test(await text(page, '.coll-level')) && !(await page.locator('.coll-level .big-btn').count()));
  check('and has the standard look and the first pictures', (await text(page, '.coll-kind small')) === '1 of 21' && /6 of 6/.test(await page.locator('.coll-kind').last().innerText()));
  await page.locator('.coll-grid .locked').first().click();
  check('a locked skin can be looked at, but is not worn', /Not yours yet/.test(await text(page, '.coll-name')) && !(await saved(page)).chosen?.['skin.trooper']);
  await shot(page, '1-locked');
  await page.context().close();

  // ---------------------------------------------------------------- two crates
  page = await visit(260);
  check('two crates are waiting', /2 crates/.test(await text(page, '.coll-level')) && (await page.locator('nav [data-page="collection"] i').count()) === 1);
  await page.click('.coll-level .big-btn');
  await page.locator('.crate-layer.ready').waitFor();
  const names = await page.locator('.crate-item b').allInnerTexts();
  check('the first crate has a Trooper, a Raider and a Brute', names.length === 3 && ['Trooper', 'Raider', 'Brute'].every((u) => names.some((n) => n.endsWith(u))), names);
  await shot(page, '2-choose');
  await page.click('.crate-later');
  await page.click('.coll-level .big-btn');
  await page.locator('.crate-layer.ready').waitFor();
  check('putting it off keeps the same three', (await page.locator('.crate-item b').allInnerTexts()).join() === names.join());
  await page.locator('.crate-item', { hasText: 'Trooper' }).click();
  const trooper = names.find((n) => n.endsWith('Trooper'));
  check('the kept one is worn at once', (await text(page, '.crate-kept h2')) === trooper && /Troopers wear it now/.test(await text(page, '.crate-worn')) && !!(await saved(page)).chosen['skin.trooper'], await text(page, '.crate-kept'));
  await shot(page, '3-kept');
  await page.click('.crate-worn button');
  check('the old look can come back', !(await saved(page)).chosen['skin.trooper'] && /Wear it/.test(await text(page, '.crate-worn button')));
  await page.click('.crate-worn button');
  await page.click('.crate-kept .big-btn');
  await page.locator('.crate-layer.ready:not(.done)').waitFor();
  check('the next crate has something else', !(await page.locator('.crate-item b').allInnerTexts()).includes(trooper));
  await page.locator('.crate-item', { hasNotText: 'Trooper' }).first().focus();
  await page.keyboard.press('Enter');
  check('the keyboard works, and there are no more crates', (await text(page, '.crate-kept .big-btn')) === 'Done');
  await page.keyboard.press('Enter');
  const mine = await page.locator('.coll-grid button:not(.locked) b').allInnerTexts();
  check('the page shows the new item, and the mark on the tab is gone', !(await page.locator('.crate-layer').count()) && mine.length === 2 && !(await page.locator('nav [data-page="collection"] i').count()), mine);

  // ---------------------------------------------------------------- changing what is worn
  await page.locator('.coll-kind', { hasText: 'Trooper' }).click();
  const marked = await text(page, '.coll-grid [aria-checked="true"] b');
  check('the worn skin is marked', trooper === `${marked} Trooper`, [marked, trooper]);
  await page.locator('.coll-grid button', { hasText: 'Standard' }).click();
  check('one click goes back to the standard look', /Standard Trooper/.test(await text(page, '.coll-name')) && !(await saved(page)).chosen['skin.trooper']);
  await page.locator('.coll-grid button:not(.locked)').nth(1).click();
  await page.locator('.coll-kind', { hasText: 'Pictures' }).click();
  await page.locator('.coll-grid button', { hasText: 'Sniper' }).click();
  check('a picture is chosen the same way, and shows in the corner', (await saved(page)).chosen.picture === 'pic.sniper' && /sniper/.test(await page.locator('.menu-player img').getAttribute('src')));
  await shot(page, '4-pictures');

  // ---------------------------------------------------------------- the match
  await page.click('nav [data-page="home"]');
  if (await page.locator('#skip-btn').isVisible()) await page.click('#skip-btn');
  await page.click('#start-btn');
  await page.waitForFunction(() => window.game.playing && !window.game.waiting);
  const worn = await page.evaluate(() => { const on = window.game.view.models?.wardrobe; return on ? [on.row(0, 0) > 0, on.row(1, 0), on.row(2, 0)] : null; });
  check('the soldiers of a match wear it, those of the others do not', RENDERER === '2d' ? worn === null : worn.join() === 'true,0,0', worn);
  await shot(page, '5-match');

  check('no errors in the console', errors.length === 0, errors.slice(0, 5));
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
