// Makes the still pictures of the landing page: the six things to buy, the skins, and the preview other sites show for the link.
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
/** The skins to switch between, each in its place, as in index.html. The button of each one is a small piece of its picture. */
const SKINS = [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/data-skin="(\w+)" data-scene="(\w+)"/g)].map(([, skin, place]) => ({ skin, scene: `skin-${skin}-${place}` }));
const PIECE = 'crop=780:520:540:160,scale=216:144:flags=lanczos';
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);

/** One picture as AVIF for most browsers and JPEG for the rest. */
function save(from, name, filter = 'null') {
  const to = path.join(root, 'src/landing/media', name);
  ffmpeg('-i', from, '-frames:v', '1', '-vf', filter, '-c:v', 'libaom-av1', '-still-picture', '1', '-crf', '26', '-cpu-used', '4', '-pix_fmt', 'yuv420p10le', `${to}.avif`);
  ffmpeg('-i', from, '-frames:v', '1', '-vf', filter, '-q:v', '4', `${to}.jpg`);
}

/** The scenes at this second, each as a picture on disk. One browser makes them all. */
function shoot(dir, second, scenes) {
  execFileSync('node', [path.join(__dirname, 'film.cjs'), game, dir, ...scenes], { env: { ...process.env, STILLS: String(second) }, stdio: 'inherit' });
  return (scene) => path.join(dir, 'stills', `${scene}-${second.toFixed(2)}s.jpg`);
}

/** The opening screen without anything to press, with a name that can be read in a small preview, and with this picture. */
async function share(picture) {
  const browser = await chromium.launch();
  const p = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await p.routeWebSocket(/./, () => {}); // a dev server reloads its pages when a picture changes, and then the styles below would be gone
  await p.goto(page);
  await p.addStyleTag({ content: '.hero .go, .hero .fine, .pitch, .films { display: none !important } .hero { min-height: 100svh; padding: 0 0 0 56px } .hero h1 { font-size: 70px } .hero .tag { font-size: 38px; line-height: 1.25 } .hero video { visibility: hidden }' });
  await p.evaluate(async (src) => {
    const how = document.querySelector('.tag');
    how.innerText = how.textContent.replace('. ', '.\n'); // one sentence per line
    for (const s of document.querySelectorAll('.hero source')) s.remove();
    const img = document.querySelector('.hero picture img');
    img.src = src;
    await Promise.all([img.decode(), document.fonts.ready]);
  }, `data:image/jpeg;base64,${fs.readFileSync(picture, 'base64')}`);
  await p.waitForTimeout(500);
  await p.screenshot({ path: path.join(root, 'public/share.jpg'), type: 'jpeg', quality: 86 });
  await browser.close();
}

(async () => {
  const names = pick.length ? pick : [...Object.keys(GOODS), 'skins', 'share'];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pictures-'));
  for (const name of names) {
    if (name === 'share') {
      await share(shoot(dir, 6.7, ['hero'])('hero')); // the blast stands beside the name
    } else if (name === 'skins') {
      const still = shoot(dir, 0.2, SKINS.map((s) => s.scene));
      for (const { skin, scene } of SKINS) {
        save(still(scene), `skin-${skin}`);
        save(still(scene), `piece-${skin}`, PIECE);
      }
    } else {
      const [scene, second] = GOODS[name];
      save(shoot(dir, second, [scene])(scene), name);
    }
  }
  fs.rmSync(dir, { recursive: true });
})();
