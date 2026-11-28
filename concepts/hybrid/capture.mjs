// Headless capture of the concept stills and the motion clip.
// Usage: node capture.mjs [stills|video|perf|all] [outDir]
// Needs Playwright with Chromium and ffmpeg on PATH. Renders with SwiftShader (software WebGL)
// when no GPU is present, so timings from this script are NOT representative of real hardware.

import { createServer } from 'node:http';
import { readFile, mkdir, rm, readdir, writeFile } from 'node:fs/promises';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = dirname(fileURLToPath(import.meta.url));
const mode = process.argv[2] || 'all';
const out = process.argv[3] || join(root, '../../docs/visuals/concepts/hybrid');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
// Fonts: the HUD uses Inter, which the capture machine has installed locally.

const server = createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = join(root, p === '/' ? 'index.html' : p);
    if (!file.startsWith(root)) throw new Error('outside');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404); res.end();
  }
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function open(shot, w, h, scale) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.error('console', m.text()); });
  await page.goto(`http://localhost:${port}/?capture=1&dpr=${scale}`);
  await page.waitForFunction(() => window.NB);
  await page.evaluate((s) => window.NB.setup(s), shot);
  return page;
}

await mkdir(out, { recursive: true });

if (mode === 'stills' || mode === 'all') {
  const shots = (process.env.SHOTS || 'overview,battle,nuke,impact,stress,hud').split(',');
  const stats = {};
  for (const shot of shots) {
    const t0 = Date.now();
    const page = await open(shot, 1600, 900, Number(process.env.DPR || 2));
    await page.evaluate(() => window.NB.advance(0));
    const st = await page.evaluate(() => window.NB.stats());
    st.sceneOnly = await page.evaluate(() => window.NB.sceneCalls());
    stats[shot] = st;
    await page.screenshot({ path: join(out, `${shot}.png`) });
    console.log(shot, JSON.stringify(st), `${Date.now() - t0} ms`);
    await page.close();
  }
  await writeFile(join(out, 'stats.json'), JSON.stringify(stats, null, 2));
  if (!process.env.NOLABEL) execFileSync('python3', [join(root, 'label.py'), out], { stdio: 'inherit' });
}

if (mode === 'perf' || mode === 'all') {
  for (const shot of ['battle', 'stress']) {
    const page = await open(shot, 1280, 720, 1);
    const ms = await page.evaluate(() => window.NB.timeFrames(20));
    const stats = await page.evaluate(() => window.NB.stats());
    console.log('perf', shot, `${ms.toFixed(1)} ms/frame (SwiftShader, 1280x720)`, JSON.stringify(stats));
    await page.close();
  }
}

if (mode === 'video' || mode === 'all') {
  const frames = join(root, '.frames');
  await rm(frames, { recursive: true, force: true });
  await mkdir(frames, { recursive: true });
  const W = 1280, H = 720, FPS = 30, SECONDS = Number(process.env.SECONDS || 14);
  const page = await open('video', W, H, 1);
  for (let i = 0; i < SECONDS * FPS; i++) {
    if (i) await page.evaluate(() => window.NB.advance(1));
    await page.screenshot({ path: join(frames, `f${String(i).padStart(4, '0')}.png`) });
    if (i % 60 === 0) console.log('frame', i);
  }
  await page.close();
  const ff = (args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });
  // Title bar burned in on top, like the stills.
  const font = '/usr/share/fonts/opentype/inter/Inter-Bold.otf';
  const title = `pad=iw:ih+44:0:44:color=0x0E1014,drawtext=fontfile=${font}:text='Hybrid  |  Battle and nuke clip':x=(w-tw)/2:y=11:fontsize=24:fontcolor=0xECF0F5`;
  ff(['-framerate', String(FPS), '-i', join(frames, 'f%04d.png'), '-vf', title, '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(out, 'battle.mp4')]);
  // GIF: the 6 seconds around the nuke, 15 fps, 720 wide, palette tuned for the dark board.
  const gifStart = Number(process.env.GIF_START || 4.5), gifLen = Number(process.env.GIF_LEN || 6);
  const filters = `fps=12,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`;
  ff(['-ss', String(gifStart), '-t', String(gifLen), '-i', join(out, 'battle.mp4'), '-vf', filters, '-loop', '0', join(out, 'battle.gif')]);
  console.log('frames', (await readdir(frames)).length);
}

await browser.close();
server.close();
