// Usage: node tools/shot.cjs <url> <out.png> [jsBeforeShot] [waitMs]
const { chromium } = require('playwright');
(async () => {
  const [url, out, js, wait] = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(url);
  await page.mouse.move(720, 450);
  await page.waitForTimeout(800);
  if (js) { const r = await page.evaluate(js); if (r !== undefined) console.log('eval:', JSON.stringify(r)); }
  await page.waitForTimeout(Number(wait || 500));
  await page.screenshot({ path: out });
  console.log(errors.length ? errors.join('\n') : 'no console errors');
  await browser.close();
})();
