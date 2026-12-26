// Films the landing page's footage in the real game, on a stepped clock, so every run gives the same pictures.
// Usage: node tools/film/film.cjs <server url> <outDir> [scene ...]
//   env: STILLS=0,3.5,8 for single frames at these seconds instead of a film, SCALE=0.5 for a smaller picture,
//        SHARP=2 for how many times finer the game draws than the film, WORKERS=2 for how many browsers share the frames,
//        LAB=5700 to try out cameras at this port, see `lab`
// Start a server first, with a built copy of the game. Scenes are in scenes.js. Guide: docs/visuals/landing.md
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');

const [url, out, ...pick] = process.argv.slice(2);
const { STILLS, LAB, SCALE = 1, SHARP = 2, WORKERS = 2 } = process.env;

const launch = () => chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

const SCENES = path.join(__dirname, 'scenes.js');
/** What scenes.js says now, so that the lab shows what was changed there a moment ago. */
function film() {
  const window = {};
  vm.runInNewContext(fs.readFileSync(SCENES, 'utf8'), { window });
  return window.film;
}

/** A page with the scene set up and its clock stopped before the first frame. */
async function open(browser, name) {
  const { screen, size, scale, settings } = film().find(name);
  const page = await browser.newPage(screen
    ? { viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale * SCALE }
    : { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  if (settings) await page.addInitScript((s) => localStorage.setItem('zc-settings', JSON.stringify(s)), settings);
  page.on('console', (m) => { if (m.type() === 'error') console.log(name, m.text().slice(0, 500)); });
  page.on('pageerror', (e) => console.log(name, 'pageerror', e.message));
  await page.addInitScript({ path: SCENES });
  page.setDefaultTimeout(120000); // several browsers start at once, without a graphics card
  await page.goto(`${url}/play?renderer=three&quality=high&autostart=normal&nofog&seed=5`);
  await page.waitForFunction(() => window.game?.view.ready && window.game.view.infantry && window.game.view.siege.ready && window.game.view.kit.ready);
  // the patterns of the skins, and the armor of the special ones, only load when somebody wears them
  await page.evaluate((name) => window.game.view.wear(0, { brute: 'tiger', ...window.film.find(name).skins }), name);
  await page.waitForLoadState('networkidle'); // close-up textures come last
  await page.waitForTimeout(500);
  await page.evaluate(() => document.fonts.ready);
  const info = await page.evaluate(([name, scale, sharp]) => window.film.open(name, scale, sharp), [name, +SCALE, +SHARP]);
  if (!screen) return { page, info };
  const camera = await page.context().newCDPSession(page);
  // it takes photos in the size of the window as long as it has not been told how fine the screen is
  await camera.send('Emulation.setDeviceMetricsOverride', { width: size[0], height: size[1], deviceScaleFactor: scale * SCALE, mobile: false });
  return { page, info, camera };
}

/** A photo of the page. */
const photo = async ({ camera }) => Buffer.from((await camera.send('Page.captureScreenshot', { format: 'jpeg', quality: 100 })).data, 'base64');

/** Until the browser has drawn the page as it is now. Some parts of the console only find their place then. */
const settle = ({ page }) => page.evaluate(() => new Promise((ok) => { requestAnimationFrame(() => requestAnimationFrame(ok)); }));

/** Plays from one frame to another and returns that one as a JPEG. */
async function play(take, from, to) {
  const { page, camera } = take;
  if (!camera) return Buffer.from(await page.evaluate(([from, to]) => window.film.play(from, to), [from, to]), 'base64');
  for (let i = from; i <= to; i++) {
    // a real mouse, so that buttons light up under it
    const hand = await page.evaluate((i) => window.film.mouse(i), i);
    if (hand) await page.mouse.move(...hand.at);
    for (const [way, button] of hand?.presses ?? []) await page.mouse[way]({ button: ['left', 'middle', 'right'][button] });
    await page.evaluate(([i, drawn]) => window.film.step(i, drawn), [i, i === to]);
    await settle(take); // after every frame, or browsers that share a film would not agree
  }
  return photo(take);
}

/**
 * Keeps one scene open and answers with pictures, in a second or two instead of the half minute a new browser takes.
 * /open?scene=hero&t=2 plays a scene up to that second and /go?t=3 plays on. /see?from={"x":100,"y":100,"tall":12} shows
 * the same moment from another camera, a point as for `crane` in scenes.js.
 */
function lab(browser) {
  let now = null;
  http.createServer(async (request, response) => {
    const { pathname, searchParams: ask } = new URL(request.url, 'http://lab');
    try {
      if (pathname === '/open') {
        await now?.page.close();
        now = await open(browser, ask.get('scene'));
        now.next = now.info.first;
      }
      if (pathname === '/see') {
        const data = await now.page.evaluate((from) => window.film.see(from), JSON.parse(ask.get('from')));
        if (data) return response.end(Buffer.from(data, 'base64'));
        await settle(now);
        return response.end(await photo(now));
      }
      const to = Math.round(+ask.get('t') * now.info.fps);
      response.end(await play(now, now.next, to));
      now.next = to + 1;
    } catch (e) {
      response.writeHead(500).end(`${e.message}\n`);
    }
  }).listen(+LAB, () => console.log(`curl 'localhost:${LAB}/open?scene=hero&t=2' -o still.jpg`));
}

(async () => {
  if (LAB) return lab(await launch());
  fs.mkdirSync(out, { recursive: true });
  const names = pick.length ? pick : Object.keys(film().scenes);
  const browsers = await Promise.all(Array.from({ length: STILLS ? 1 : +WORKERS }, launch));
  for (const name of names) {
    const t0 = Date.now();
    const pages = await Promise.all(browsers.map((b) => open(b, name)));
    const { frames, fps } = pages[0].info;
    const stills = STILLS?.split(',').map((s) => Math.min(frames - 1, Math.round(+s * fps)));
    const dir = path.join(out, stills ? 'stills' : `${name}-frames`);
    fs.rmSync(stills ? path.join(dir, name) : dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    await Promise.all(pages.map(async (take, k) => {
      // every browser plays the whole scene, but draws only its share of the frames
      const mine = stills ?? Array.from({ length: frames }, (_, i) => i).filter((i) => i % pages.length === k);
      let at = take.info.first;
      for (const i of mine) {
        const data = await play(take, at, i);
        at = i + 1;
        fs.writeFileSync(path.join(dir, stills ? `${name}-${(i / fps).toFixed(2)}s.jpg` : `${String(i).padStart(5, '0')}.jpg`), data);
        if (!stills && k === 0 && i % (fps * 2) === 0) console.log(`${name} ${(i / fps).toFixed(0)}s of ${(frames / fps).toFixed(0)}s`);
      }
      await take.page.close();
    }));
    if (!stills) {
      // a nearly lossless master; encode.sh makes the files for the page from it
      await new Promise((ok, no) => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', fps, '-i', path.join(dir, '%05d.jpg'), '-c:v', 'libx264', '-preset', 'fast', '-crf', '8', '-pix_fmt', 'yuv444p', path.join(out, `${name}.mkv`)], { stdio: 'inherit' })
        .on('close', (c) => (c ? no(new Error(`ffmpeg ${c}`)) : ok())));
    }
    console.log(`${name}: ${stills ? stills.length : frames} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  await Promise.all(browsers.map((b) => b.close()));
})();
