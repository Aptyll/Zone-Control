// Walks through the profile in a real browser: a new player, a first match, its details, and a long history.
// Usage: NODE_PATH=$(npm root -g) node tools/profile-e2e.cjs [url] [screenshotDir]   (env: W, H, RENDERER=three, PROFILE=file)
// PROFILE is a file made by tools/sample-profile.ts. Without it, the long history is skipped.
const fs = require('fs');
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');
(async () => {
  const url = gameUrl(process.argv[2]);
  const dir = process.argv[3];
  const { W = 1440, H = 900, RENDERER = '2d', PROFILE } = process.env;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errors = [];
  let failed = 0;
  const check = (name, ok, s) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || s === undefined ? '' : ' ' + JSON.stringify(s)}`); };
  /** A visitor with this saved data. */
  const visit = async (store = {}) => {
    const context = await browser.newContext({ viewport: { width: +W, height: +H } });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.route('**/seed', (r) => r.fulfill({ contentType: 'text/html', body: '' }));
    await page.goto(new URL('seed', url).href);
    await page.evaluate((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, store);
    const open = async () => {
      await page.goto(`${url}?renderer=${RENDERER}`);
      await page.waitForFunction(() => window.game?.hud.menu.isOpen, null, { timeout: 30000 });
    };
    await open();
    const shot = async (n) => { if (dir) { await page.waitForTimeout(350); await page.screenshot({ path: `${dir}/${n}.png` }); } };
    return { page, open, shot, text: (sel) => page.locator(sel).first().innerText(), count: (sel) => page.locator(sel).count() };
  };

  // ---------------------------------------------------------------- a new player
  let { page, open, shot, text, count } = await visit();
  const corner = await text('.menu-player b');
  check('a new player already has a name', /^\w+ \w+$/.test(corner), corner);
  await page.click('.menu-player');
  check('the corner opens the profile, which offers a first match', await page.isVisible('.first-match .big-btn') && (await text('.me-name h2')) === corner);
  check('and six first steps to take', (await count('.milestone')) === 6 && (await count('.milestone.reached')) === 0);
  await shot('1-new-player');
  await page.click('.me-name button');
  await page.keyboard.type('Robin');
  await page.keyboard.press('Escape');
  check('Esc keeps the old name and stays on the page', (await text('.me-name h2')) === corner && await page.isVisible('.page-profile'));
  await page.click('.me-name button');
  await page.keyboard.type('Robin');
  await page.keyboard.press('Enter');
  check('a new name shows everywhere at once', (await text('.me-name h2')) === 'Robin' && (await text('.menu-player b')) === 'Robin');
  await page.click('.me-picture');
  check('the picture leads to the choice of pictures', await page.isVisible('.page-collection'));
  await page.keyboard.press('Escape');

  // ---------------------------------------------------------------- the first match
  await page.click('nav [data-page="home"]');
  await page.click('#skip-btn');
  await page.click('#start-btn');
  await page.waitForFunction(() => window.game.playing && !window.game.waiting, null, { timeout: 60000 });
  await page.evaluate(() => {
    const w = window.game.world;
    for (let i = 0; i < 20 * 120; i++) w.step();
    for (const s of w.structures) if (s.alive && s.owner > 1 && s.type === 0) w.destroyStruct(s, 0);
  });
  await page.waitForSelector('.end-card');
  await page.waitForTimeout(800); // the medals come in one after the other
  await shot('2-end-screen');
  const inView = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return b.y >= 0 && b.y + b.height <= +H; };
  check('the end screen shows the milestones of the match, and the way on stays in view', (await count('.end-medals .medal')) === 3 && await inView('#again-btn'));
  await page.click('.end-medals button');
  const reached = () => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('zc-milestones'))).length);
  check('they lead to all milestones', (await count('.milestone')) > 20 && (await count('.milestone.reached')) === await reached(), await reached());
  await shot('2b-milestones');
  const names = await page.locator('.milestone p b').allTextContents();
  await page.keyboard.press('Escape');
  const tight = await page.evaluate((all) => {
    const b = document.querySelector('.end-medals button > span:last-child b');
    const was = b.textContent;
    const bad = all.filter((n) => { b.textContent = n; return b.scrollWidth > b.clientWidth || b.offsetHeight > 2.5 * parseFloat(getComputedStyle(b).lineHeight); });
    b.textContent = was;
    return bad;
  }, names);
  check('and the name of each would fit on the end screen', names.length > 20 && !tight.length, tight);
  await page.click('.end-match');
  check('the end screen leads to the details', await page.isVisible('.match-head.won') && (await count('.board [data-player]')) === 8);
  await page.keyboard.press('Escape');
  check('and Esc leads back', await page.isVisible('.end-card'));
  await open();
  check('the match is still there after a refresh', (await text('.last-match b')) === 'Victory' && (await text('.menu-player b')) === 'Robin');
  await shot('3-play-page');
  await page.click('.menu-player');
  check('the history has one match', (await count('.history-row')) === 1 && (await text('.me-facts dd')) === '1');
  await page.close();

  // ---------------------------------------------------------------- somebody who has played a lot
  if (PROFILE) {
    ({ page, shot, text, count } = await visit(JSON.parse(fs.readFileSync(PROFILE, 'utf8'))));
    await page.click('.menu-player');
    const all = await page.evaluate(() => JSON.parse(localStorage.getItem('zc-matches')));
    await shot('4-matches');
    check('the newest 25 matches come first', (await count('.history-row')) === Math.min(25, all.length));
    if (all.length > 25) {
      await page.click('.profile-main > .ghost-btn');
      check('and the others on request', (await count('.history-row')) === Math.min(50, all.length));
    }
    await page.click('[data-v="ffa"]');
    await page.click('[data-v="won"]');
    const fits = all.filter((m) => m.mode === 'ffa' && m.result === 'won').length;
    check('the choices filter the list', (await count('.history-row')) === fits, { rows: await count('.history-row'), fits });
    await page.click('[data-v="all"] >> nth=0');
    await page.click('[data-v="all"] >> nth=1');
    const row = page.locator('.history-row').nth(12);
    await row.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => document.querySelector('#menu main').scrollTop);
    await row.click();
    await shot('5-match');
    const box = await page.locator('.graph-plot').boundingBox();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.3);
    check('pointing at the graph reads every team', (await count('.graph-tip:not([hidden]) > div')) === (await count('.graph-names > div')));
    await page.click('[data-v="kills"]');
    await shot('6-kills');
    const lines = await page.locator('.board [data-player]').nth(2);
    await lines.click();
    check('a click in the scoreboard shows that army', (await text('.army h3')) === `${(await lines.locator('button').innerText()).trim()}'s army`);
    await page.keyboard.press('Escape');
    const after = await page.evaluate(() => document.querySelector('#menu main').scrollTop);
    check('Back returns to the same place in the list', Math.abs(after - before) < 3, { before, after });
    await page.click('[data-tab="stats"]');
    await shot('7-statistics');
    check('the statistics agree with the list', (await text('.stat-tile b')).startsWith(`${all.filter((m) => m.result === 'won').length} of `));
    await page.click('.me-card h3 .link-btn');
    await shot('7b-milestones');
    check('milestones from before are there, with the way to their matches', (await count('.milestone.reached')) > 5);
    await page.click('button.milestone');
    check('which opens the match', await page.isVisible('.match-head'));
    await page.keyboard.press('Escape');
    check('and Back returns to the milestones', await page.isVisible('.milestones'));
    const wide = await page.evaluate(() => { const m = document.querySelector('#menu main'); return m.scrollWidth - m.clientWidth; });
    check('nothing sticks out of the window', wide <= 0, wide);

    // -------------------------------------------------------------- the same player on another computer
    const [saved] = await Promise.all([page.waitForEvent('download'), page.click('.me-card footer button >> nth=0')]);
    const file = await saved.path();
    check('a copy is saved with a name and a date', /^\w+(-[\p{L}\p{N}]+)+-\d{4}-\d\d-\d\d\.json$/u.test(saved.suggestedFilename()), saved.suggestedFilename());
    const name = await text('.me-name h2');
    ({ page, shot, text, count } = await visit());
    await page.click('.menu-player');
    const pick = async (button, what) => {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(button)]);
      await chooser.setFiles(what);
      await page.waitForSelector('.copy-card');
    };
    await pick('.first-match .link-btn', { name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
    check('another file is refused', (await count('.copy-card .pic')) === 0);
    await pick('.copy-card .big-btn', file);
    await page.waitForSelector('.copy-card .pic');
    check('the right one shows whose it is, before anything changes', (await text('.copy-card h2')) === name && (await count('.history-row')) === 0);
    await shot('8-load-a-copy');
    await page.click('.copy-card .big-btn');
    const got = await page.evaluate(() => JSON.parse(localStorage.getItem('zc-matches')).length);
    const medals = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('zc-milestones'))).length);
    check('and brings everything back', got === all.length && medals > 5 && (await text('.me-name h2')) === name && (await text('.menu-player b')) === name, { got });
  }
  check('no errors in the console', !errors.length, errors);
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
