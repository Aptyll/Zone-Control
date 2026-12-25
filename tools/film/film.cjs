// Films the landing page's footage in the real game, on a stepped clock, so every run gives the same pictures.
// Usage: node tools/film/film.cjs <server url> <outDir> [scene ...]
//   env: STILLS=0,3.5,8 for single frames at these seconds instead of a film, SCALE=0.5 for a smaller picture,
//        SHARP=2 for how many times finer the game draws than the film, WORKERS=2 for how many browsers share the frames
// Start a server first, with a built copy of the game. Scenes are in scenes.js. Guide: docs/visuals/landing.md
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const [url, out, ...pick] = process.argv.slice(2);
const { STILLS, SCALE = 1, SHARP = 2, WORKERS = 2 } = process.env;

/** A page with the scene set up and its clock stopped before the first frame. */
async function open(browser, name) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error') console.log(name, m.text().slice(0, 500)); });
  page.on('pageerror', (e) => console.log(name, 'pageerror', e.message));
  await page.addInitScript({ path: path.join(__dirname, 'scenes.js') });
  page.setDefaultTimeout(120000); // several browsers start at once, without a graphics card
  await page.goto(`${url}/play?renderer=three&quality=high&autostart=normal&nofog&seed=5`);
  await page.waitForFunction(() => window.game?.view.ready && window.game.view.infantry && window.game.view.siege.ready && window.game.view.kit.ready);
  // the patterns of the skins, and the armor of the special ones, only load when somebody wears them
  await page.evaluate((name) => window.game.view.wear(0, { brute: 'tiger', ...window.film.find(name).skins }), name);
  await page.waitForLoadState('networkidle'); // close-up textures come last
  await page.waitForTimeout(500);
  await page.evaluate(() => document.fonts.ready);
  const info = await page.evaluate(([name, scale, sharp]) => window.film.open(name, scale, sharp), [name, +SCALE, +SHARP]);
  return { page, info };
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const names = pick.length ? pick : await (async () => { global.window = {}; require('./scenes.js'); return Object.keys(global.window.film.scenes); })();
  const browsers = await Promise.all(Array.from({ length: STILLS ? 1 : +WORKERS }, () => chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })));
  for (const name of names) {
    const t0 = Date.now();
    const pages = await Promise.all(browsers.map((b) => open(b, name)));
    const { frames, fps } = pages[0].info;
    const stills = STILLS?.split(',').map((s) => Math.min(frames - 1, Math.round(+s * fps)));
    const dir = path.join(out, stills ? 'stills' : `${name}-frames`);
    fs.rmSync(stills ? path.join(dir, name) : dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    await Promise.all(pages.map(async ({ page }, k) => {
      // every browser plays the whole scene, but draws only its share of the frames
      const mine = stills ?? Array.from({ length: frames }, (_, i) => i).filter((i) => i % pages.length === k);
      let at = 0;
      for (const i of mine) {
        const data = await page.evaluate(([from, to]) => window.film.play(from, to), [at, i]);
        at = i + 1;
        fs.writeFileSync(path.join(dir, stills ? `${name}-${(i / fps).toFixed(2)}s.jpg` : `${String(i).padStart(5, '0')}.jpg`), Buffer.from(data, 'base64'));
        if (!stills && k === 0 && i % (fps * 2) === 0) console.log(`${name} ${(i / fps).toFixed(0)}s of ${(frames / fps).toFixed(0)}s`);
      }
      await page.close();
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
