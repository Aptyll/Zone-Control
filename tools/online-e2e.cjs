// Two real browsers, partners in one online match: does what one does reach the other, and can they share control?
// Usage, in three terminals:
//   npm run match-server
//   VITE_MATCH_SERVER=http://localhost:8787 npx vite --port 5198
//   NODE_PATH=$(npm root -g) node tools/online-e2e.cjs http://localhost:5198/ [folder for screenshots]
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');

const [address = 'http://localhost:5198/', shots] = process.argv.slice(2);
let failed = 0;
const check = (name, ok, got) => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(got)}`}`);
};

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  /** Somebody at their own computer, who has these items from the collection and wears them. */
  const person = async (name, at, items = {}) => {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    await page.addInitScript((s) => localStorage.setItem('zc-collection', s), JSON.stringify({ chosen: items, owned: Object.fromEntries(Object.values(items).map((id) => [id, 1])) }));
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); }); // the game survives an error in one frame
    const url = new URL(at);
    url.searchParams.set('renderer', '2d');
    await page.goto(url.href);
    return page;
  };
  const say = (page) => page.evaluate(() => document.getElementById('notices').textContent);
  const until = (page, what, arg) => page.waitForFunction(what, arg).then(() => true, () => false);

  const ann = await person('Ann', gameUrl(address), { picture: 'pic.bunker', 'skin.trooper': 'trooper.frost' });
  await ann.click('#skip-btn'); // a new player is offered the tutorial first
  await ann.click('#friends-btn');
  await ann.fill('#name-field', 'Ann');
  await ann.click('[value="create"]');
  const link = await ann.inputValue('#link-field');
  const ben = await person('Ben', link, { picture: 'pic.turret' });
  await ben.fill('#name-field', 'Ben');
  await ben.click('.screen-card .big-btn');
  await ben.waitForSelector('.lobby');
  const pictures = () => [...document.querySelectorAll('.seat.taken img')].map((e) => /(\w+)\.webp/.exec(e.src)?.[1]).join(' ');
  for (const [name, p] of [['Ann', ann], ['Ben', ben]]) check(`the lobby shows everybody's picture to ${name}`, await until(p, `(${pictures})() === 'bunker turret'`), await p.evaluate(pictures));
  await ann.click('#online-start:enabled');
  for (const p of [ann, ben]) await p.waitForFunction(() => window.game.online && window.game.world.tick > 60, null, { timeout: 40000 });
  const seats = [await ann.evaluate(() => window.game.human), await ben.evaluate(() => window.game.human)];
  check('both sit in one team', seats[0] === 0 && seats[1] === 1, seats);
  const shows = await ben.evaluate(() => window.game.online.looks[0]);
  check('Ben\'s game knows what Ann\'s soldiers wear', shows.includes('trooper.frost'), shows);
  /** Both look at Ann's first bunker, and this is where it is on the screen. */
  const post = (page) => page.evaluate(() => {
    const g = window.game, s = g.world.structures.find((q) => q.owner === 0 && q.type === 0);
    g.cam.look(s.x, s.y);
    return [g.cam.sx(s.x), g.cam.sy(s.y)];
  });
  const picked = (page) => page.evaluate(() => {
    const g = window.game, w = g.world;
    return { owners: [...new Set([...g.selection].map((i) => w.units[i].owner).concat([...g.selStructs].map((i) => w.structures[i].owner)))], n: g.selection.size + g.selStructs.size,
      keys: [...document.querySelectorAll('#cmdcard .cmd[data-key]')].map((e) => e.dataset.key).join('') };
  });

  // a plan: walk, fight on, hold
  await until(ann, () => !window.game.intro?.on && window.game.world.units.filter((u) => u.alive && u.owner === 0 && u.type !== 5 && u.inside < 0).length > 2);
  const [px, py] = await post(ann);
  const side = px > 640 ? -1 : 1; // away from the scoreboard when the start is at the right edge
  await ann.keyboard.press('1');
  await ann.mouse.click(px + side * 160, py - 120, { button: 'right' });
  await ann.keyboard.down('Shift');
  await ann.mouse.click(px + side * 260, py - 60, { button: 'right' });
  await ann.keyboard.press('A'); await ann.mouse.click(px + side * 300, py - 200);
  await ann.keyboard.press('H'); await ann.keyboard.up('Shift');
  const plan = () => { const g = window.game; const u = g.world.units.find((q) => q.alive && q.owner === 0 && q.path.length === 3); return u ? u.path.map((step) => step.t + (step.attack ? '!' : '')).join(' ') : ''; };
  for (const [name, p] of [['Ann', ann], ['Ben', ben]]) check(`orders given with Shift wait their turn for ${name}`, await until(p, `(${plan})() === 'go go! hold'`), await p.evaluate(plan));

  // a signal
  await ann.keyboard.down('Alt'); await ann.mouse.click(...await post(ann)); await ann.keyboard.up('Alt');
  check('a signal reaches the partner', await until(ben, () => window.game.signals.list.some((m) => m.from === 0 && m.kind === 'defend')), null);

  // before sharing, a partner's things can only be looked at
  const shown = () => ben.evaluate(() => document.getElementById('selpanel').textContent);
  await ben.mouse.click(...await post(ben)); await ben.waitForTimeout(150);
  let s = await picked(ben);
  check('without shared control a click on the partner\'s bunker selects nothing', s.n === 0 && !s.keys, s);
  check('it only shows the bunker, not who is inside', /Ann, your partner/.test(await shown()) && !/inside/.test(await shown()), await shown());

  await ann.keyboard.press('Escape');
  const row = ann.locator('[data-do="share"]');
  check('the menu offers it, switched off', /Share control with Ben\s*Off/.test(await row.textContent()), await row.textContent());
  await row.click();
  check('one click switches it on', await until(ann, () => /On/.test(document.querySelector('[data-do="share"]')?.textContent ?? '')), await row.textContent());
  if (shots) await ann.screenshot({ path: `${shots}/share-menu.png` });
  await ann.keyboard.press('Escape');
  await ben.waitForTimeout(300);
  check('both are told', /Ben can command your army too/.test(await say(ann)) && /Ann shares control/.test(await say(ben)), [await say(ann), await say(ben)]);

  await ben.mouse.click(...await post(ben)); await ben.waitForTimeout(150); s = await picked(ben);
  check('now the partner can select the bunker, with the orders that cost nothing', s.owners.join() === '0' && s.keys === 'YSD', s);
  const panel = [await shown(), await ben.evaluate(() => document.querySelectorAll('#tabs .tab.on').length)];
  check('and the console says whose it is and who is inside', /Ann, your partner/.test(panel[0]) && /inside/.test(panel[0]) && panel[1] === 0, panel);
  if (shots) await ben.screenshot({ path: `${shots}/share-bunker.png` });
  const [x, y] = await post(ben);
  await ben.mouse.click(x + 120, y - 90, { button: 'right' });
  check('and set where its soldiers go', await until(ann, () => window.game.world.structures.find((q) => q.owner === 0 && q.type === 0).rally.length > 0), null);
  // the Builder may walk, but not spend
  await until(ben, () => window.game.world.units.some((u) => u.alive && u.owner === 0 && u.type === 5 && u.inside < 0));
  const [bx, by] = await ben.evaluate(() => { const g = window.game, u = g.world.units.find((q) => q.alive && q.owner === 0 && q.type === 5); g.cam.look(u.x, u.y); return [g.cam.sx(u.x), g.cam.sy(u.y)]; });
  await ben.mouse.click(bx, by); await ben.waitForTimeout(150); s = await picked(ben);
  check('the partner\'s Builder can walk, but not build', s.owners.join() === '0' && s.keys === 'MS', s);
  await ben.evaluate(() => { const g = window.game; g.selectArmy(); });

  // the original's players type this
  await ben.mouse.click(...await post(ben)); await ben.waitForTimeout(150);
  await ann.keyboard.press('Enter'); await ann.keyboard.type('-c'); await ann.keyboard.press('Enter');
  check('typing -c ends it, and the partner lets go', await until(ben, () => window.game.selStructs.size === 0 && !window.game.world.players[0].sharing), await picked(ben));
  // fingerprints of the same tick
  let sums = [];
  for (let i = 0; i < 20 && (!sums[0] || sums[0][0] !== sums[1]?.[0]); i++) {
    await ann.waitForTimeout(250);
    sums = await Promise.all([ann, ben].map((p) => p.evaluate(() => window.game.online.sum)));
  }
  check('both browsers still play the same match', !!sums[0] && sums[0].join() === sums[1]?.join(), sums);
  check('no errors', !errors.length, errors);
  console.log(failed ? `${failed} failed` : 'all passed');
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
