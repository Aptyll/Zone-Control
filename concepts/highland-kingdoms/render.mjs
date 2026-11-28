// Headless capture of the concept: screenshots, then video frames -> MP4 and GIF.
// Usage: node render.mjs [shots|video|all]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const mode = process.argv[2] || 'all';
const OUT = path.resolve('../../docs/visuals/concepts/highland-kingdoms');
const FRAMES = path.resolve('.frames');
const PORT = 5183;
mkdirSync(OUT, { recursive: true });
const PREVIEW_DIR = path.resolve('.preview');
mkdirSync(PREVIEW_DIR, { recursive: true });

const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { stdio: 'pipe', detached: true });
server.stdout.on('data', () => {});
server.stderr.on('data', (d) => process.stderr.write(d));
for (let i = 0; ; i++) {
  try { await fetch(`http://localhost:${PORT}/`); break; } catch { if (i > 60) throw new Error('vite did not start'); await new Promise((r) => setTimeout(r, 500)); }
}
console.log('server up');

const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

async function open(shot, w, h, scale) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  page.on('console', (m) => { if (m.type() === 'error') console.log('[page]', m.text()); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(`http://localhost:${PORT}/?shot=${shot}`);
  await page.waitForFunction(() => window.zc && (window.zc.ready || window.zc.error), null, { timeout: 300000 });
  const err = await page.evaluate(() => window.zc.error);
  if (err) throw new Error(err);
  return page;
}

try {
  if (mode === 'shots' || mode === 'all') {
    const only = process.argv[3];
    for (const shot of ['overview', 'battle', 'center', 'boundary', 'stress']) {
      if (only && only !== shot) continue;
      const t0 = Date.now();
      const page = await open(shot, 1600, 900, Number(process.env.SCALE || 2));
      const stats = await page.evaluate(() => window.zc.stats());
      await page.screenshot({ path: `${process.env.PREVIEW ? PREVIEW_DIR : OUT}/${shot}.jpg`, type: 'jpeg', quality: 90 });
      console.log(shot, JSON.stringify(stats), `${((Date.now() - t0) / 1000).toFixed(1)}s`);
      await page.close();
    }
  }
  if (mode === 'video' || mode === 'all') {
    rmSync(FRAMES, { recursive: true, force: true });
    mkdirSync(FRAMES, { recursive: true });
    const page = await open('video', 1280, 720, 1);
    const N = 30 * 14;
    for (let f = 0; f < N; f++) {
      if (f > 0) await page.evaluate(() => window.zc.advance(1 / 30));
      await page.screenshot({ path: `${FRAMES}/f${String(f).padStart(4, '0')}.png` });
      if (f % 30 === 0) console.log('frame', f);
    }
    await page.close();
    execFileSync('ffmpeg', ['-y', '-framerate', '30', '-i', `${FRAMES}/f%04d.png`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-preset', 'slow', '-movflags', '+faststart', `${OUT}/battle.mp4`], { stdio: 'inherit' });
    // Looping GIF: the 6 seconds around the nuke, 15 fps, 720 px wide.
    execFileSync('ffmpeg', ['-y', '-ss', '6', '-t', '4', '-i', `${OUT}/battle.mp4`, '-vf',
      'fps=10,scale=560:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
      '-loop', '0', `${OUT}/battle.gif`], { stdio: 'inherit' });
  }
} finally {
  await browser.close();
  try { process.kill(-server.pid); } catch {}
}
