// Opens the landing page the way visitors do and follows every way into the game, in a real browser.
// Usage: node tools/landing-e2e.cjs <url> [folder for screenshots], for a dev server, a preview of the build or the live site.
const { chromium } = require('playwright');

const [url = 'http://localhost:5173', shots] = process.argv.slice(2);
const base = url.replace(/\/?$/, '/');
let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `: ${detail}`}`);
  if (!ok) failed++;
};
const SIZES = { phone: [390, 844], 'small phone': [375, 553], tablet: [820, 1180], 'small laptop': [1280, 600], laptop: [1440, 900], desktop: [1920, 1080], wide: [2560, 1080] };

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

  /** A fresh visitor on their own page, and everything that went wrong there. */
  async function visitor(options = {}, stored = {}) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
    await context.addInitScript((s) => { for (const k in s) localStorage.setItem(k, s[k]); }, stored);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
    return { page, errors, close: () => context.close() };
  }
  const at = (page) => page.url().slice(base.length - 1);
  const game = (page, wait) => page.waitForFunction(wait, null, { timeout: 60000 }).then(() => true, () => false);
  /** Where a click on the main button leads: the tutorial, or the menu with a note when this machine draws the simple graphics. */
  const inTutorial = () => !!window.game?.playing && !!window.game.scenario;
  const inMenu = () => !!window.game?.hud?.menu.isOpen;

  await Promise.all([
    ...Object.entries(SIZES).map(async ([name, [width, height]]) => {
      const { page, errors, close } = await visitor({ viewport: { width, height } });
      await page.goto(base);
      await page.waitForLoadState('load');
      const play = await page.locator('.hero .play:visible').boundingBox();
      check(`${name}: the button is on the first screen`, play && play.y + play.height <= height, JSON.stringify(play));
      const tall = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < tall; y += height * 0.8) {
        await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), y);
        await page.waitForTimeout(250);
      }
      check(`${name}: nothing sticks out sideways`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      check(`${name}: every picture is there`, await game(page, () => [...document.images].every((i) => i.complete && i.naturalWidth)));
      check(`${name}: no errors`, !errors.length, errors.join(' | '));
      if (shots) await page.screenshot({ path: `${shots}/${name}.jpg`, type: 'jpeg', quality: 88, fullPage: true });
      await close();
    }),

    (async () => {
      const { page, errors, close } = await visitor();
      await page.goto(base);
      await page.click('.hero .play:visible');
      check('someone new: one click starts the guided match', await game(page, `(${inTutorial})() || ((${inMenu})() && !!document.getElementById('device-note'))`), at(page));
      check('someone new: a reload would open the menu', at(page) === '/play', at(page));
      check('someone new: no errors', !errors.length, errors.join(' | '));
      await page.goBack();
      check('back returns to the landing page', await page.locator('.hero h1').isVisible());
      await close();
    })(),

    (async () => {
      const { page, close } = await visitor();
      await page.goto(base);
      await page.click('.hero .plain:visible');
      check('someone new who wants to choose: one click opens the modes', await game(page, () => !!document.querySelector('#menu .picks.modes')) && at(page) === '/play', at(page));
      await close();
    })(),

    (async () => {
      const { page, close } = await visitor({}, { 'zc-tutorial-done': '1' });
      await page.goto(base);
      check('someone who has played: the page knows them', await game(page, () => /Welcome back, \S+/.test(document.getElementById('you').innerText)));
      await page.click('.hero .play:visible');
      check('someone who has played: one click opens the menu', at(page) === '/play' && await game(page, inMenu), at(page));
      await close();
    })(),

    ...[
      ['an invite', '?match=K7PQ2', '/play?match=K7PQ2', () => !!window.game],
      ['a link to the guided match', '?tutorial&renderer=2d', '/play?renderer=2d', inTutorial],
      ['the speed test', '?bench', '/play?bench', () => !!document.getElementById('bench-go')],
      ['a test match', '?autostart=easy&renderer=2d', '/play?autostart=easy&renderer=2d', () => !!window.game?.playing],
      ['a link with a visit counter', '?utm_source=chat', '/?utm_source=chat', () => !!document.querySelector('.hero h1')],
    ].map(async ([name, search, to, ready]) => {
      const { page, errors, close } = await visitor();
      await page.goto(base + search);
      const ok = await game(page, ready);
      check(`${name} still works`, ok && at(page) === to, at(page));
      check(`${name}: no errors`, !errors.length, errors.join(' | '));
      await close();
    }),

    (async () => {
      const { page, errors, close } = await visitor();
      await page.goto(base);
      const film = (selector, wait) => game(page, `(() => { const v = document.querySelector('${selector} video'); return ${wait}; })()`);
      const show = (selector) => page.evaluate((s) => document.querySelector(s).scrollIntoView({ behavior: 'instant' }), selector);
      const tall = () => page.evaluate(() => document.documentElement.scrollHeight);
      const before = await tall();
      check('films: the opening plays by itself', await film('.hero', 'v.classList.contains("on") && v.currentTime > 0.5'));
      await show('#match');
      check('films: the opening rests when nobody sees it', await film('.hero', 'v.paused'));
      check('films: the match plays, with its first caption lit', await film('#match', 'v.currentTime > 0.5 && document.querySelector("#match li").className === "on"'));
      check('films: nothing on the page jumps when the match starts', await tall() === before, `${before} to ${await tall()}`);
      const last = '#match li:last-child';
      const told = (step) => page.isVisible(`${step} span`);
      check('films: beside the match, only the caption that plays is told in full', await told('#match li') && !(await told(last)));
      const at = Number(await page.getAttribute(`${last} button`, 'data-at'));
      await page.click(`${last} button`);
      check('films: a caption jumps to its moment', await film('#match', `v.currentTime > ${at} && v.currentTime < ${at + 5} && document.querySelector("${last}").className === "on"`) && await told(last));
      await show('#nuke');
      const offers = () => page.evaluate(() => [...document.querySelectorAll('#nuke .go > *')].filter((e) => e.offsetParent).map((e) => e.textContent).join(', '));
      await film('#nuke', 'v.currentTime > 3.1');
      check('nuke: it comes by itself, and nothing changes under the mouse meanwhile', await offers() === 'Launch the nuke', await offers());
      check('nuke: once the smoke is gone, it offers the game', await film('#nuke', 'document.getElementById("nuke").classList.contains("over")') && await offers() === 'Launch again, Play now', await offers());
      await page.click('.again');
      check('nuke: and again for whoever asks', await film('#nuke', '!v.paused && v.currentTime > 2.6 && v.currentTime < 5'));
      await show('#top');
      await page.click('#films');
      check('films: one button stops them', await film('.hero', 'v.paused') && (await page.getAttribute('#films', 'aria-label')) === 'Play the films');
      check('films: no errors', !errors.length, errors.join(' | '));
      await close();
    })(),

    (async () => {
      const { page, errors, close } = await visitor();
      await page.goto(base);
      await page.evaluate(() => document.querySelector('#soldiers').scrollIntoView({ behavior: 'instant' }));
      const lit = () => page.evaluate(() => ['.soldiers li', '.map g'].map((s) => [...document.querySelectorAll(s)].findIndex((e) => e.classList.contains('on'))).join());
      check('soldiers: the board lights one ring after the other', await lit() === '0,0' && await page.waitForFunction(() => document.querySelectorAll('.map g')[2].classList.contains('on'), null, { timeout: 20000 }).then(() => true, () => false), await lit());
      await page.hover('.soldiers li:nth-child(2)');
      await page.waitForTimeout(3500);
      check('soldiers: pointing at one shows the ring that makes it', await lit() === '1,1', await lit());
      check('soldiers: no errors', !errors.length, errors.join(' | '));
      await close();
    })(),

    (async () => {
      const { page, errors, close } = await visitor();
      let arrive;
      const slow = new Promise((done) => { arrive = done; });
      await page.route(/skin-tiger/, async (route) => {
        if (route.request().resourceType() === 'image') await slow; // a dev server also sends its address as a script
        await route.continue();
      });
      await page.goto(base);
      await page.evaluate(() => document.querySelector('#skins').scrollIntoView({ behavior: 'instant' }));
      const worn = () => page.evaluate(() => document.querySelector('#skins .shot picture:last-child img').currentSrc);
      const first = await worn();
      check('skins: they change by themselves', await page.waitForFunction((was) => document.querySelector('#skins .shot picture:last-child img').currentSrc !== was, first, { timeout: 20000 }).then(() => true, () => false));
      await page.click('[data-skin="frost"]');
      const frost = () => /skin-frost/.test(document.querySelector('#skins .shot picture:last-child img').currentSrc) && document.getElementById('skin-name').textContent === 'Frost' && document.getElementById('place-name').textContent === 'Northern Lights';
      check('skins: a press shows the one you want, in its place', await page.waitForFunction(frost, null, { timeout: 20000 }).then(() => true, () => false), await worn());
      await page.waitForTimeout(3500);
      check('skins: and it stays', await page.evaluate(frost));
      const name = () => page.innerText('#skin-name');
      await page.click('[data-skin="tiger"]');
      await page.waitForTimeout(300);
      const early = [await page.getAttribute('[data-skin="tiger"]', 'aria-pressed'), await name()].join();
      arrive();
      check('skins: a press is felt at once, and the name changes together with the picture', early === 'true,Frost' && await page.waitForFunction(() => document.getElementById('skin-name').textContent !== 'Frost', null, { timeout: 20000 }).then(() => true, () => false) && /skin-tiger/.test(await worn()), `${early}, then ${await name()}`);
      await page.click('#modes a:last-child');
      check('modes: a press opens the chooser with that mode', await game(page, () => !!document.querySelector('#menu [data-m="ffa"][aria-checked="true"]')) && at(page) === '/play', at(page));
      check('skins and modes: no errors', !errors.length, errors.join(' | '));
      await close();
    })(),

    (async () => {
      const { page, close } = await visitor({ reducedMotion: 'reduce' });
      await page.goto(base);
      await page.waitForTimeout(1500);
      check('less motion: nothing moves by itself', await page.evaluate(() => [...document.querySelectorAll('video')].every((v) => v.paused && !v.currentTime)));
      await close();
    })(),

    (async () => {
      const { page, close } = await visitor({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      await page.goto(base);
      check('phone: the main button sends the link to a computer', (await page.locator('.hero .play:visible').innerText()) === 'Send to my computer');
      const [first, bar] = await page.evaluate(() => {
        scrollTo({ top: 2000, behavior: 'instant' });
        return ['.hero .play.for-phone, .hero .for-phone .play', '#bar .for-phone'].map((s) => document.querySelector(s).getBoundingClientRect()).map((r) => [Math.round(r.width), Math.round(r.height)]);
      });
      check('phone: that button is easy to hit, and the one in the bar is one line', first[0] > 300 && bar[1] < 46, JSON.stringify([first, bar]));
      await close();
    })(),

    (async () => {
      const { page, errors, close } = await visitor({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      // like an iPhone in Low Power Mode: a film only starts while a tap is handled
      await page.addInitScript(() => {
        let tapped = false;
        for (const kind of ['touchend', 'click']) addEventListener(kind, () => { tapped = true; setTimeout(() => { tapped = false; }); }, true);
        const { play } = HTMLMediaElement.prototype;
        HTMLMediaElement.prototype.play = function () { return tapped ? play.call(this) : Promise.reject(new DOMException('No tap', 'NotAllowedError')); };
      });
      await page.goto(base);
      const says = (label) => game(page, `document.getElementById('films').title === '${label}'`);
      const plays = (section) => game(page, `!document.querySelector('${section} video').paused`);
      check('phone that saves its battery: the button offers to play the films', await says('Play the films'));
      await page.tap('#films');
      check('phone that saves its battery: one tap on it starts the opening', await plays('.hero') && await says('Pause the films'));
      await page.evaluate(() => document.querySelector('#match .frame').scrollIntoView({ behavior: 'instant' }));
      await says('Play the films');
      await page.tap('#match .frame');
      check('phone that saves its battery: further down, a tap on the picture does', await plays('#match'));
      check('phone that saves its battery: no errors', !errors.length, errors.join(' | '));
      await close();
    })(),

    (async () => {
      const { page, close } = await visitor();
      await page.route(/\.mp4/, (route) => route.abort());
      await page.goto(base);
      const show = (id) => page.evaluate((s) => document.querySelector(s).scrollIntoView({ behavior: 'instant' }), id);
      await show('#match');
      const told = await game(page, () => [...document.querySelectorAll('#match li span')].every((e) => e.offsetParent));
      await show('#nuke');
      const offered = await game(page, () => !document.querySelector('.launch').offsetParent && !!document.querySelector('#nuke .play.for-new').offsetParent);
      check('a browser that plays none of the films: every step is told, and the nuke offers the game', told && offered, JSON.stringify({ told, offered }));
      await close();
    })(),

    (async () => {
      const { page, close } = await visitor({ javaScriptEnabled: false });
      await page.goto(base);
      check('without JavaScript the page still shows the game and a way in', await page.locator('.hero .play:visible').isVisible());
      await close();
    })(),
  ]);

  await browser.close();
  console.log(failed ? `${failed} failed` : 'all good');
  process.exit(failed ? 1 : 0);
})();
