// Renders the stills. Start a dev server at the repo root (npx vite --port 5199), then:
//   node concepts/simulator/panel-cut/render.mjs http://localhost:5199 <outDir> [dpr] [shot ...]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const [url, out, dpr = '1', ...only] = process.argv.slice(2);
const TICKS = { '1-full-board': 12, '2-tile-close-ups': 12, '3-bunker': 6, '4-battle': 118 };
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
p.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 900)); });
p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto(`${url}/concepts/simulator/panel-cut/index.html?dpr=${dpr}`);
await p.waitForFunction(() => window.concept, null, { timeout: 60000 });
for (const name of only.length ? only : Object.keys(TICKS)) {
  const r = await p.evaluate(([n, t]) => {
    const info = window.concept.shoot(n, t);
    return { info, img: document.querySelector('canvas').toDataURL('image/png') };
  }, [name, TICKS[name]]);
  fs.writeFileSync(`${out}/${name}.png`, Buffer.from(r.img.split(',')[1], 'base64'));
  console.log(name, JSON.stringify(r.info));
}
await b.close();
