// Headless capture for the fantasy grass concept.
// node tools/capture.mjs stills <outDir> [shot,...]
// node tools/capture.mjs video <framesDir> [frames]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
}).listen(0);
const port = server.address().port;

const [mode = 'stills', out = 'out', arg] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function open(shot, w, h, dpr, extra = '') {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
  page.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('ZC')) console.log(`[${shot}]`, m.text()); });
  page.on('pageerror', (e) => console.log(`[${shot}] pageerror`, e.message));
  await page.goto(`http://localhost:${port}/index.html?shot=${shot}&w=${w}&h=${h}&dpr=${dpr}${extra}`);
  await page.waitForFunction(() => window.ZC && window.ZC.ready, null, { timeout: 600000 });
  return page;
}

if (mode === 'stills') {
  const shots = (arg || 'overview,layers,center,bay,beauty').split(',');
  for (const s of shots) {
    const t0 = Date.now();
    const page = await open(s, 1600, 900, 2);
    await page.screenshot({ path: path.join(out, `${s}.png`) });
    const st = await page.evaluate(() => window.ZC.stats);
    console.log(s, JSON.stringify(st), `${((Date.now() - t0) / 1000).toFixed(1)}s`);
    await page.close();
  }
} else {
  const total = +(arg || 300);
  const page = await open('video', 1280, 720, +(process.env.VDPR || 2));
  for (let i = 0; i < total; i++) {
    await page.evaluate(([i, n]) => window.ZC.videoFrame(i, n), [i, total]);
    await page.screenshot({ path: path.join(out, `f${String(i).padStart(4, '0')}.png`) });
    if (i % 30 === 0) console.log('frame', i, JSON.stringify(await page.evaluate(() => window.ZC.info())));
  }
}
await browser.close();
server.close();
