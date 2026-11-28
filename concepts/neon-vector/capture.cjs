// Headless capture for the neon vector concept scene.
//   node capture.cjs stills <outdir>   -> overview/battle/nuke/stress .png at 1600x900 CSS, 2x pixel ratio
//   node capture.cjs video <outdir> [seconds] [startTime]  -> numbered 1280x720 JPEG frames at 30 fps
// Uses the Playwright that is installed globally (set NODE_PATH if needed).
'use strict';
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

(async () => {
  const [mode, out, secs = 13, t0 = 3.0] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const html = 'file://' + path.join(__dirname, 'index.html') + '?capture=1';
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const video = mode === 'video';
  const page = await browser.newPage({ viewport: video ? { width: 1280, height: 720 } : { width: 1600, height: 900 }, deviceScaleFactor: video ? 1 : 2 });
  page.on('pageerror', (e) => console.error('page error: ' + e.message));
  await page.goto(html);
  await page.waitForFunction(() => window.ZC && window.ZC.ready);
  if (!video) {
    for (const s of ['overview', 'battle', 'nuke', 'stress']) {
      const info = await page.evaluate((s) => window.ZC.setShot(s), s);
      await page.screenshot({ path: path.join(out, s + '.png') });
      console.log(s, JSON.stringify(info));
    }
  } else {
    await page.evaluate((t) => window.ZC.videoStart(t), +t0);
    const n = Math.round(+secs * 30);
    for (let i = 0; i < n; i++) {
      if (i) await page.evaluate(() => window.ZC.videoFrame(1 / 30));
      await page.screenshot({ path: path.join(out, String(i).padStart(4, '0') + '.jpg'), type: 'jpeg', quality: 94 });
    }
    console.log('frames', n);
  }
  await browser.close();
})();
