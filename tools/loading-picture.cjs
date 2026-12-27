// The arena on the loading screen (play.html): the whole board as the opening of a match shows it, without any words.
// Run it again when the look of the board or of the bunkers has changed. The page lights the tiles one after the other, so
// it has to know where they are: that is printed at the end, in percent of the picture, for `#boot-board` in play.html.
// Usage: node tools/loading-picture.cjs <url> [out.webp]
// Start a server first: npx vite --port 5199
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');
const fs = require('fs');
const [url, out = 'src/ui/arena.webp'] = process.argv.slice(2);
const LOOK_AT = 3000; // milliseconds into the opening, when the whole arena is lit
const AROUND = { x: 24, top: 24, bottom: 36 }; // what the picture shows beyond the tiles, in pixels of the window: the rim of the arena
const WIDTH = 1600;
const QUALITY = 0.9; // less, and the fine lines in the dark tiles fall apart

(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.addInitScript(() => { let s = 7; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); });
  await p.goto(`${gameUrl(url)}?renderer=three&autostart=easy&mode=teams&seed=21&quality=high`);
  await p.waitForFunction(() => window.game?.view?.infantry && window.game.view.siege.ready && !window.game.waiting, null, { timeout: 90000 });
  await p.waitForFunction(() => document.getElementById('boot').classList.contains('gone'), null, { timeout: 90000 });
  const board = await p.evaluate(async (ms) => {
    const { MAP } = await import('/src/config.ts');
    const g = window.game;
    g.stop();
    document.getElementById('boot').style.display = 'none';
    document.getElementById('hud').style.visibility = 'hidden';
    g.resetCamera();
    g.intro.start();
    Object.defineProperty(g.intro, 'names', { value: null });
    const gl = g.view.gl;
    const draw = gl.render.bind(gl);
    const frames = ms / 25;
    let clock = 1e6;
    g.last = clock;
    for (let i = 1; i <= frames; i++) {
      gl.render = i === frames ? draw : () => {}; // only the last one is looked at
      g.frame((clock += 25));
    }
    const { cam } = g;
    return { left: cam.sx(0), top: cam.sy(0), right: cam.sx(MAP.size), bottom: cam.sy(MAP.size) };
  }, LOOK_AT);
  const clip = { x: Math.round(board.left - AROUND.x), y: Math.round(board.top - AROUND.top) };
  clip.width = Math.round(board.right + AROUND.x) - clip.x;
  clip.height = Math.round(board.bottom + AROUND.bottom) - clip.y;
  await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const shot = await p.screenshot({ clip });
  const data = await p.evaluate(async ([png, width, quality]) => {
    const im = new Image();
    im.src = `data:image/png;base64,${png}`;
    await im.decode();
    const c = document.createElement('canvas');
    c.width = width;
    c.height = Math.round((width * im.height) / im.width);
    const k = c.getContext('2d');
    k.imageSmoothingQuality = 'high';
    k.drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL('image/webp', quality).split(',')[1];
  }, [shot.toString('base64'), WIDTH, QUALITY]);
  fs.writeFileSync(out, Buffer.from(data, 'base64'));
  await b.close();
  const part = (v, of) => `${((100 * v) / of).toFixed(2)}%`;
  console.log(`${out}: ${fs.statSync(out).size} bytes, shape ${clip.width} / ${clip.height}`);
  console.log(`tiles: left ${part(board.left - clip.x, clip.width)}, top ${part(board.top - clip.y, clip.height)}, width ${part(board.right - board.left, clip.width)}, height ${part(board.bottom - board.top, clip.height)}`);
  console.log(`in a window of 1920 x 1080 the opening shows it from ${clip.x}, ${clip.y}`);
})();
