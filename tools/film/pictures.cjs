// Makes the still pictures of the landing page: the board, the starts of a match, the six things to buy, the skins, and the
// preview other sites show for the link.
// Usage: node tools/film/pictures.cjs <server with the landing page> <server with a built game> [name ...]
//   A name is one from PICTURES, share, skins for all of them, piece for all their buttons, or skin-frost for a single one.
// Guide: docs/visuals/landing.md
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const [page, game, ...pick] = process.argv.slice(2);
const root = path.join(__dirname, '../..');
/** The scene, the second of it that shows the thing best, and what is cut off. */
const PICTURES = {
  board: ['board', 0.2],
  teams: ['teams', 0.2, 'crop=1280:610:0:70'],
  ffa: ['ffa', 0.2, 'crop=1280:610:0:110'],
  'buy-bunker': ['buyBunker', 1],
  'buy-elite': ['buyElite', 1],
  'buy-howitzer': ['buyHowitzer', 1.2],
  'buy-turret': ['buyTurret', 1.1],
  'buy-shield': ['buyShield', 1.7],
  'buy-depot': ['buyDepot', 1],
};
/** The skins to switch between, each in its place, as in index.html: a wide picture, one for upright windows, and the button. */
const SKINS = [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/data-skin="(\w+)" data-scene="(\w+)"/g)]
  .flatMap(([, skin, place]) => [[`skin-${skin}`, `skin-${skin}-${place}`], [`skin-${skin}-tall`, `skin-${skin}-${place}-tall`], [`piece-${skin}`, `piece-${skin}`]]);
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
  await p.addStyleTag({ content: '.hero .go, .free, .fine, .pitch, .films { display: none !important } .hero { min-height: 100svh; padding: 0 0 0 56px } .hero h1 { font-size: 62px } .hero .tag { font-size: 35px; line-height: 1.25 } .hero video { visibility: hidden } .hero .shot img { transform: translateX(7%) }' });
  await p.evaluate(async (src) => {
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
  const names = pick.length ? pick : [...Object.keys(PICTURES), 'skins', 'share'];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pictures-'));
  for (const name of names) {
    if (name === 'share') {
      await share(shoot(dir, 2.5, ['hero'])('hero')); // the blast stands beside the name
    } else if (PICTURES[name]) {
      const [scene, second, cut] = PICTURES[name];
      save(shoot(dir, second, [scene])(scene), name, cut);
    } else {
      const some = SKINS.filter(([file]) => name === 'skins' || file === name || file.startsWith(`${name}-`));
      const still = shoot(dir, 0.2, some.map(([, scene]) => scene));
      for (const [file, scene] of some) save(still(scene), file);
    }
  }
  fs.rmSync(dir, { recursive: true });
})();
