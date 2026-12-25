// Makes the still pictures of the landing page: the six things to buy, and the preview other sites show for the link.
// Usage: node tools/film/pictures.cjs <server with the landing page> <server with a built game> [name ...]
// Guide: docs/visuals/landing.md
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const [page, game, ...pick] = process.argv.slice(2);
const root = path.join(__dirname, '../..');
/** The scene and the second of it that shows the thing best. */
const GOODS = { 'buy-bunker': ['buyBunker', 1], 'buy-elite': ['buyElite', 1], 'buy-howitzer': ['buyHowitzer', 1.33], 'buy-turret': ['buyTurret', 1.1], 'buy-shield': ['buyShield', 1.4], 'buy-depot': ['buyDepot', 1] };
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);

/** One picture as AVIF for most browsers and JPEG for the rest. */
function save(from, to) {
  ffmpeg('-i', from, '-frames:v', '1', '-c:v', 'libaom-av1', '-still-picture', '1', '-crf', '26', '-cpu-used', '4', '-pix_fmt', 'yuv420p10le', `${to}.avif`);
  ffmpeg('-i', from, '-frames:v', '1', '-q:v', '4', `${to}.jpg`);
}

async function share() {
  const browser = await chromium.launch();
  const p = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await p.goto(page);
  // the opening screen without anything to press, and with a name that can be read in a small preview
  await p.addStyleTag({ content: '.hero .go, .hero .fine, .pitch, .films { display: none !important } .hero { padding: 0 0 0 56px } .hero h1 { font-size: 70px } .tag { font-size: 34px } .hero video { visibility: hidden }' });
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(500);
  await p.screenshot({ path: path.join(root, 'public/share.jpg'), type: 'jpeg', quality: 86 });
  await browser.close();
}

(async () => {
  const names = pick.length ? pick : [...Object.keys(GOODS), 'share'];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pictures-'));
  for (const name of names) {
    if (name === 'share') {
      await share();
      continue;
    }
    const [scene, second] = GOODS[name];
    execFileSync('node', [path.join(__dirname, 'film.cjs'), game, dir, scene], { env: { ...process.env, STILLS: String(second) }, stdio: 'inherit' });
    save(path.join(dir, 'stills', `${scene}-${second.toFixed(2)}s.jpg`), path.join(root, 'src/landing/media', name));
  }
  fs.rmSync(dir, { recursive: true });
})();
