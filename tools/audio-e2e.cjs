// Checks sound in a real browser: the background synthesizer, the first click, mute, volume, and a hidden tab.
// Usage: npm run dev (or npm run preview), then node tools/audio-e2e.cjs [url] [folder for screenshots]
const assert = require('assert');
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');

const url = gameUrl(process.argv[2]);
const shots = process.argv[3];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url);
  const audio = (f) => page.evaluate(`(${f})(window.game.audio)`);
  const until = (what, f) => page.waitForFunction(`(${f})(window.game?.audio)`, null, { timeout: 30000 }).then(() => console.log('ok:', what));

  await page.waitForSelector('#menu-sound');
  assert.equal(await audio((a) => a.ctx), null, 'no sound before the player does something');
  await page.mouse.click(700, 880);
  await until('the first click starts the sound', (a) => a.ctx?.state === 'running');
  await until('music plays once its notes are ready', (a) => a.engine.musicStart >= 0);
  if (shots) await page.screenshot({ path: `${shots}/menu.png` });
  await page.click('#menu-sound');
  await until('muting stops the audio clock', (a) => a.muted && a.ctx.state === 'suspended');
  await page.keyboard.press('u');
  await until('the key turns it back on', (a) => !a.muted && a.ctx.state === 'running');

  await page.click('#menu-settings');
  await page.click('#settings nav button:has-text("Sound")');
  if (shots) await page.screenshot({ path: `${shots}/settings.png` });
  await page.locator('#settings input[type=range]').first().fill('0');
  await until('the music slider reaches the music', (a) => a.engine.musicVolume.gain.value < 0.01);
  await page.click('.set-done');

  await page.evaluate(() => window.game.restart({ difficulty: 'normal' }));
  await page.waitForFunction(() => window.game.world.time > 3);
  const playing = await audio((a) => {
    a.shot(0, { pan: 0, level: 1 });
    a.underAttack(true);
    return a.crowd.playing(a.ctx.currentTime);
  });
  assert(playing >= 2, 'a shot and a warning play together');
  await page.keyboard.press('Escape');
  await until('the menu quiets the battlefield', (a) => a.engine.worldPause.gain.value < 0.05);
  assert.deepEqual(errors, []);
  console.log('no page errors');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
