// Renders the shots to PNG. Usage: node capture.cjs <url> <outDir> [shot ...]
// Start a server from the repo root first: npx vite --port 5199
const { chromium } = require('playwright');
const fs = require('fs');
const [url, out, ...pick] = process.argv.slice(2);
const SHOTS = pick.length ? pick : ['board', 'tiles', 'bunker', 'battle', 'roster1', 'roster2', 'roster3'];
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const s of SHOTS) {
    const inset = s.startsWith('roster');
    const p = await b.newPage({ viewport: inset ? { width: 420, height: 315 } : { width: 1920, height: 1080 } });
    p.on('console', (m) => { if (m.type() === 'error') console.log(s, m.text().slice(0, 900)); });
    p.on('pageerror', (e) => console.log(s, 'pageerror', e.message));
    const t = Date.now();
    await p.goto(`${url}/concepts/simulator/light-lines/?shot=${s}`);
    await p.waitForFunction(() => window.done, null, { timeout: 240000 });
    const d = await p.evaluate(() => document.querySelector('canvas').toDataURL('image/png'));
    fs.writeFileSync(`${out}/${s}.png`, Buffer.from(d.split(',')[1], 'base64'));
    console.log(s, `${((Date.now() - t) / 1000).toFixed(1)} s`);
    await p.close();
  }
  await b.close();
})();
