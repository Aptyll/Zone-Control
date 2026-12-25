// Presses keys in a real browser window, the way the operating system does, and says what the browser itself does with
// them in the middle of a match. The key presses of our other checks never reach the browser's own shortcuts.
// Needs Xvfb and xdotool (apt-get install xvfb xdotool).
// Usage: NODE_PATH=$(npm root -g) xvfb-run -a node tools/real-keys.cjs [url] [key ...]     Keys as xdotool writes them: F5, ctrl+w, button8
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');

const args = process.argv.slice(2);
const url = new URL(gameUrl(args[0]?.startsWith('http') ? args.shift() : undefined));
url.searchParams.set('autostart', 'normal');
url.searchParams.set('renderer', '2d');
const KEYS = args.length ? args : ('F5 ctrl+F5 F6 F7 F10 Pause BackSpace Tab slash apostrophe alt+Left alt+d alt+f button8 '
  + 'ctrl+s ctrl+p ctrl+d ctrl+f ctrl+g ctrl+h ctrl+j ctrl+u ctrl+o ctrl+e ctrl+l ctrl+a ctrl+1 ctrl+6 ctrl+r ctrl+w ctrl+t ctrl+n').split(' ');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Nothing when it fails, or when the page does not answer in time because a window of the browser stands over it. */
const soon = (p, ms = 1500) => Promise.race([p.catch(() => undefined), wait(ms)]);
const x = (...a) => { try { return execFileSync('xdotool', a, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };
const windows = () => x('search', '--onlyvisible', '--name', '.*').split('\n').filter(Boolean);

async function press(key) {
  const browser = await chromium.launch({ headless: false, args: ['--window-size=1200,760', '--window-position=0,0'] });
  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();
  let asked = false;
  page.on('dialog', (d) => { asked = true; return d.dismiss().catch(() => {}); });
  await page.goto(url.origin); // a page to go back to
  await page.goto(url.href);
  await page.waitForFunction(() => window.game?.playing && window.game.view.ready, null, { timeout: 60000 });
  // a match that is worth something
  await page.evaluate(() => { const g = window.game; g.options.fixedCorners = false; g.ais.length = 0; for (let i = 0; i < 1500; i++) g.world.step(); g.world.events.length = 0; });
  await wait(150);
  x('mousemove', '600', '300', 'click', '1');
  await wait(150);
  const born = await page.evaluate(() => performance.timeOrigin);
  const before = new Set(windows());
  if (key.startsWith('button')) x('click', key.slice(6));
  else x('key', key);
  await wait(700);
  const did = [];
  if (page.isClosed()) did.push('closes the match');
  else {
    await soon(page.waitForFunction(() => window.game), 5000); // it may be loading again
    if (await soon(page.evaluate(() => { const open = window.game.hud.screenOpen; window.game.clearSelection(); return open; }))) {
      did.push('opens the menu');
      x('key', 'Escape');
      await wait(250);
    }
    x('key', '1'); // does the match hear the next hotkey?
    await wait(250);
    const now = await soon(page.evaluate(() => ({ born: performance.timeOrigin, hears: window.game?.selection.size > 0 })));
    if (now && now.born !== born) did.push('ends the match');
    else if (!now?.hears && !asked) did.push('the match no longer hears keys');
  }
  if (asked) did.push('asks first');
  if (context.pages().length > 1) did.push('opens a tab');
  if (windows().some((w) => !before.has(w))) did.push('opens a window');
  await soon(browser.close(), 3000);
  return did.join(', ') || 'stays in the match';
}

(async () => {
  for (const key of KEYS) console.log(`${key.padEnd(12)}${await press(key)}`);
  process.exit(0);
})();
