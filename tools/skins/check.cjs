// Measures whether every skin keeps its team color and unit type readable at the size of a match.
// npx vite --port 5199 & node tools/skins/check.cjs http://localhost:5199 [zooms, 9,14,22,28 when left out] [skins, such as knight or onyx,ivory]
// Exits with 1 when a skin breaks a limit. What the numbers mean: tools/skins/readable.ts and docs/visuals/skins.md.
const { chromium } = require('playwright');

// Up close units are large, so there a dark skin may stand out a little less, and which unit it is shows in its outline
// (the long rifle and the cape of a black Sniper) more than in where it is bright, which is what `type` measures.
const limits = (zoom) => ({ team: 0.8, type: zoom > 24 ? 0.9 : 0.8, contrast: zoom <= 16 ? 0.85 : 0.75 });

(async () => {
  const [url = 'http://localhost:5199', zooms = '9,14,22,28', only = ''] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage();
  page.on('pageerror', (e) => {
    console.log('page error:', e.message);
    process.exit(1);
  });
  await page.goto(`${url}/tools/skins/lab.html?check&zooms=${zooms}${only && `&finish=${only}`}`);
  await page.waitForFunction(() => window.report, null, { timeout: 280000 });
  const reports = await page.evaluate(() => window.report);
  await browser.close();
  let bad = 0;
  const own = {}; // by zoom and skin
  for (const r of reports) {
    const worst = (k, more) => r.rows.reduce((a, b) => ((more ? b[k] > a[k] : b[k] < a[k]) ? b : a));
    const [t, y, c] = [worst('team', true), worst('type', true), worst('contrast', false)];
    console.log(`zoom ${r.zoom}, ${r.colors}: team ${t.team.toFixed(2)} (${t.unit} ${t.finish}, ${t.mistakenFor}), type ${y.type.toFixed(2)} (${y.unit} ${y.finish} like ${y.looksLike}), contrast ${c.contrast.toFixed(2)} (${c.unit} ${c.finish})`);
    console.log(`  standard looks, closest opponents: ${r.standard.map((x) => `${x.unit} ${x.team.toFixed(1)} (${x.like})`).join(', ')}`);
    const LIMIT = limits(r.zoom);
    for (const x of r.rows) {
      ((own[r.zoom] ??= {})[x.finish] ??= []).push(x.own);
      const wrong = [];
      if (x.team > LIMIT.team) wrong.push(`team ${x.team.toFixed(2)} ${x.mistakenFor}`);
      if (x.type > LIMIT.type) wrong.push(`type ${x.type.toFixed(2)} like ${x.looksLike}`);
      if (x.contrast < LIMIT.contrast) wrong.push(`contrast ${x.contrast.toFixed(2)}`);
      if (wrong.length) {
        bad++;
        console.log(`  ${x.unit} ${x.finish}: ${wrong.join(', ')}`);
      }
    }
  }
  // the other side of the trade: a skin that nobody can tell from the standard look is safe, but nobody would want it
  for (const [zoom, skins] of Object.entries(own)) {
    const least = Object.entries(skins).map(([name, v]) => [name, v.reduce((a, b) => a + b) / v.length]).sort((a, b) => a[1] - b[1]).slice(0, 4);
    console.log(`zoom ${zoom}, closest to the standard look: ${least.map(([name, v]) => `${name} ${v.toFixed(1)}`).join(', ')}`);
  }
  console.log(bad ? `${bad} FAIL` : 'PASS');
  process.exit(bad ? 1 : 0);
})();
