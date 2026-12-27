// Measures what color the soldiers' paint has behind the main menu, in every background, next to the same soldiers in the
// Collection, and fails where it is much stronger or another color. Run it after changing a light, a team color or the
// models. Each picture is taken with and without paint, so that only painted spots count.
// Usage: NODE_PATH=$(npm root -g) node tools/backgrounds/paint.cjs [url of the game page on the dev server] [name ...]
const { chromium } = require('playwright');

/** How much stronger than in the Collection the color may be, and by how many degrees its hue may differ. */
const MOST = { stronger: 1.2, turned: 15 };
/** From this much blue on, of 255, a spot that loses it with the paint counts as painted. */
const PAINTED = 34;

/** Runs in the page: the color of the painted spots that are neither light nor dark, and the middle strength and hue of all. */
async function measure(PAINTED) {
  const { game } = window;
  const { FORGE_UNITS } = await import('/src/render/three/forge/units/style.ts');
  const canvas = game.view.gl.domElement;
  const flat = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }).getContext('2d', { willReadFrequently: true });
  const picture = () => {
    for (let i = 0; i < 2; i++) game.frame(game.last); // the same moment again. The first one may still make the light
    flat.drawImage(canvas, 0, 0);
    return flat.getImageData(0, 0, canvas.width, canvas.height).data;
  };
  const painted = picture();
  const gain = FORGE_UNITS.teamGain;
  FORGE_UNITS.teamGain = 0;
  const bare = picture();
  FORGE_UNITS.teamGain = gain;

  const spots = [];
  for (let i = 0; i < painted.length; i += 4) {
    if (painted[i + 2] - bare[i + 2] <= PAINTED) continue;
    const rgb = [painted[i], painted[i + 1], painted[i + 2]];
    const [r, g, b] = rgb.map((v) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    // OKLab, where the same distance looks equally large everywhere
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    spots.push({ rgb, light: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, strength: Math.hypot(A, B), hue: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 });
  }
  const middle = (key) => spots.map((p) => p[key]).sort((a, b) => a - b)[spots.length >> 1];
  const between = spots.sort((a, b) => a.light - b.light).slice(spots.length * 0.45, spots.length * 0.55);
  const color = [0, 1, 2].map((k) => Math.round(between.reduce((sum, p) => sum + p.rgb[k], 0) / between.length));
  return { color: `#${color.map((v) => v.toString(16).padStart(2, '0')).join('')}`, strength: middle('strength'), hue: middle('hue') };
}

(async () => {
  const [url = 'http://localhost:5173/play.html', ...names] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const open = async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
    page.on('pageerror', (e) => console.error(e.message));
    page.setDefaultTimeout(60000);
    await page.goto(`${url}?renderer=three&quality=high`);
    await page.waitForFunction(() => window.game?.view.ready && window.game.view.infantry && window.game.view.studio.isReady && window.game.hud.menu.isOpen);
    return page;
  };
  const say = (name, { color, strength, hue }, note = '') => console.log(`${name.padEnd(11)} ${color}  strength ${strength.toFixed(3)}  hue ${hue.toFixed(0)}  ${note}`);

  const [collection, menu] = await Promise.all([open(), open()]);
  await menu.evaluate(() => window.game.stop());
  await collection.click('nav [data-page="collection"]');
  await collection.waitForFunction(() => window.game.view.studio.showing);
  await collection.waitForTimeout(2500); // a soldier walks in
  await collection.evaluate(() => window.game.stop());
  const goal = await collection.evaluate(measure, PAINTED);
  say('Collection', goal);

  let failed = 0;
  for (const name of names.length ? names : await menu.evaluate(() => window.game.view.around.names)) {
    await menu.evaluate(async (name) => {
      window.game.view.background(name);
      await window.game.view.around.prepare();
    }, name);
    const seen = await menu.evaluate(measure, PAINTED);
    const wrong = [seen.strength > goal.strength * MOST.stronger && 'TOO STRONG', Math.abs(seen.hue - goal.hue) > MOST.turned && 'ANOTHER COLOR'].filter(Boolean);
    if (wrong.length) failed++;
    say(name, seen, wrong.join(', '));
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
