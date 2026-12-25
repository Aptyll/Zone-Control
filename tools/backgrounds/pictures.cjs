// Takes the pictures that the Collection and the crates show of the backgrounds, from the game itself: the edge of the
// empty arena, and what is behind it. Run it again after changing how a background looks.
// Usage: NODE_PATH=$(npm root -g) node tools/backgrounds/pictures.cjs [url of the game page] [name ...]
const { chromium } = require('playwright');
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const out = path.join(__dirname, '../../public/forge/backgrounds');
const SIZE = [640, 360];
const SHARP = 2; // drawn this much larger, and then made smaller
const SHOT = { eye: [110, 4.2, 31], at: [95.5, 6.4, 4], fov: 27, shift: [0, 0], reach: 400, fade: [130, 460] };
const SECOND = 40;
const BRIGHT = 1.35; // a small picture needs more light than a whole window

(async () => {
  const [url = 'http://localhost:5173/play.html', ...names] = process.argv.slice(2);
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: SIZE[0] * SHARP, height: SIZE[1] * SHARP } });
  page.on('pageerror', (e) => console.error(e.message));
  await page.goto(`${url}?renderer=three&quality=high`);
  await page.waitForFunction(() => window.game?.view.ready && window.game.hud.menu.isOpen, null, { timeout: 60000 });
  const all = await page.evaluate(() => window.game.view.around.names);
  for (const name of names.length ? names : all) {
    const data = await page.evaluate(async ({ name, SHOT, SIZE, SECOND, BRIGHT }) => {
      const { game } = window;
      const { view } = game;
      cancelAnimationFrame(game.raf);
      const camp = game.stage;
      game.stage = { world: camp.world, update: () => { game.cam.shot = { ...SHOT }; return 1; } };
      view.background(name);
      await view.around.prepare();
      view.time = view.lastTime = SECOND;
      view.gl.toneMappingExposure *= BRIGHT;
      game.frame((game.last ?? performance.now()) + 16);
      game.stage = camp;
      view.gl.toneMappingExposure /= BRIGHT;
      const c = Object.assign(document.createElement('canvas'), { width: SIZE[0], height: SIZE[1] });
      const at = c.getContext('2d');
      at.imageSmoothingQuality = 'high';
      at.drawImage(view.gl.domElement, 0, 0, ...SIZE);
      return c.toDataURL('image/webp', 0.86).split(',')[1];
    }, { name, SHOT, SIZE, SECOND, BRIGHT });
    const file = path.join(out, `${name}.webp`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    console.log(`${name} ${Math.round((data.length * 3) / 4 / 1024)} KB`);
  }
  await browser.close();
})();
