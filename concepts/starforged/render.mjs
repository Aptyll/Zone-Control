// Headless capture of the Starforged concept: labeled stills, then video frames -> MP4 and GIF.
// Usage: node render.mjs [shots|video|all] [only-shot]
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const mode = process.argv[2] || 'all';
const OUT = path.resolve(process.env.OUT || '../../docs/visuals/concepts/starforged');
const FRAMES = path.resolve('.frames');
const PORT = 5183;
mkdirSync(OUT, { recursive: true });

const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
server.stdout.on('data', () => {});
server.stderr.on('data', (d) => process.stderr.write(d));
for (let i = 0; ; i++) {
  try { await fetch(`http://localhost:${PORT}/`); break; } catch { if (i > 60) throw new Error('vite did not start'); await new Promise((r) => setTimeout(r, 500)); }
}

const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

async function open(query, w, h, scale) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text().slice(0, 400)); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(`http://localhost:${PORT}/?${query}`);
  await page.waitForFunction(() => window.zc && (window.zc.ready || window.zc.error), null, { timeout: 600000 });
  const err = await page.evaluate(() => window.zc.error);
  if (err) throw new Error(err);
  return page;
}

try {
  if (mode === 'shots' || mode === 'all') {
    const only = process.argv[3];
    for (const shot of ['overview', 'battle', 'relic', 'boundary', 'stress']) {
      if (only && only !== shot) continue;
      const t0 = Date.now();
      const page = await open(`shot=${shot}`, 1600, 900, Number(process.env.SCALE || 2));
      const stats = await page.evaluate(() => window.zc.stats());
      await page.screenshot({ path: `${OUT}/${shot}.jpg`, type: 'jpeg', quality: 90 });
      console.log(shot, JSON.stringify(stats), `${((Date.now() - t0) / 1000).toFixed(1)}s`);
      await page.close();
    }
  }
  if (mode === 'video' || mode === 'all') {
    rmSync(FRAMES, { recursive: true, force: true });
    mkdirSync(FRAMES, { recursive: true });
    const page = await open('shot=video&label=1&pr=1.5', 1280, 720, 1);
    const N = 30 * 14;
    const t0 = Date.now();
    for (let f = 0; f < N; f++) {
      if (f > 0) await page.evaluate(() => window.zc.advance(1 / 30));
      await page.screenshot({ path: `${FRAMES}/f${String(f).padStart(4, '0')}.png` });
      if (f % 30 === 0) console.log('frame', f, `${((Date.now() - t0) / 1000).toFixed(0)}s`);
    }
    await page.close();
    execFileSync('ffmpeg', ['-y', '-framerate', '30', '-i', `${FRAMES}/f%04d.png`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'slow', '-movflags', '+faststart', `${OUT}/battle.mp4`], { stdio: 'inherit' });
    execFileSync('ffmpeg', ['-y', '-ss', '3', '-t', '5', '-i', `${OUT}/battle.mp4`, '-vf',
      'fps=12,scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
      '-loop', '0', `${OUT}/battle.gif`], { stdio: 'inherit' });
  }
} finally {
  await browser.close();
  try { process.kill(-server.pid); } catch {}
}
