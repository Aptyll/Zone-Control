// Turns the clips of audio-clips.cjs into videos to watch and listen to. Matches show the very run that is heard, in
// the game's normal look; the other clips show a card that names each sound as it starts.
// Usage: npm run dev, then node tools/audio-video.cjs <outDir> [clip,clip...] [url]
//   Writes <clip>.mp4 per clip, 1280x720 at 30 fps. Needs ffmpeg. Without a GPU the three matches take about 10 minutes
//   on 4 cores; EVERY=2 draws only every second frame of them, for a quicker look.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const { once } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { FPS, pickScenes, record } = require('./audio-record.cjs');
const gameUrl = require('./game-url.cjs');

const out = process.argv[2] || 'audio-out';
const only = pickScenes(process.argv[3]);
const url = gameUrl(process.argv[4]);
const EVERY = Number(process.env.EVERY || 1);
const WORKERS = 3;
const size = { width: 1280, height: 720 };
const MATCHES = ['battle', 'nuke', 'siege'];
const TITLES = { weapons: 'Weapons', messages: 'Messages', small: 'Small sounds', music: 'Music' };
const FIRST = { music: 'Music, calm' }; // what a card says before its first label

/** An ffmpeg that takes one jpeg per frame. */
function encoder(args, fps = FPS) {
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', fps, '-i', '-', ...args].map(String), { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = once(ff, 'close');
  return {
    add: async (jpeg) => { if (!ff.stdin.write(jpeg)) await once(ff.stdin, 'drain'); },
    end: async () => {
      ff.stdin.end();
      const [code] = await closed;
      if (code) throw new Error(`ffmpeg exited ${code}`);
    },
  };
}
const H264 = ['-c:v', 'libx264', '-preset', 'slow', '-pix_fmt', 'yuv420p'];
const FINISH = ['-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart'];

const cardHtml = (title, big, names, current) => `<style>
  body { margin: 0; width: 1280px; height: 720px; background: #05080f; color: #dbe7ff; font-family: Inter, 'Segoe UI', sans-serif; }
  small { position: absolute; left: 64px; top: 56px; font-size: 22px; letter-spacing: 3px; text-transform: uppercase; color: #56d6cd; }
  h1 { position: absolute; left: 64px; top: 110px; width: 740px; height: 300px; margin: 0; display: flex; align-items: center; font-size: 68px; line-height: 1.15; }
  ol { position: absolute; right: 64px; top: 56px; width: 340px; margin: 0; padding: 0; list-style: none; font-size: 18px; line-height: 27px; }
  li { padding-left: 16px; border-left: 3px solid #1b2a44; opacity: 0.6; }
  li.done { opacity: 0.35; }
  li.now { opacity: 1; color: #56d6cd; border-color: #56d6cd; font-weight: 700; }
</style><small>Zone Control / ${title}</small><h1>${big}</h1>
<ol>${names.map((n, i) => `<li class="${i < current ? 'done' : i === current ? 'now' : ''}">${n}</li>`).join('')}</ol>`;

async function card(browser, name, wav, mp4) {
  const { labels, steps } = await record(browser, url, name, wav);
  if (FIRST[name]) labels.unshift([0, FIRST[name]]);
  const page = await browser.newPage({ viewport: size });
  const names = labels.map((l) => l[1]);
  const draw = async (i) => {
    await page.setContent(cardHtml(TITLES[name], names[i] ?? TITLES[name], names, i));
    return page.screenshot({ type: 'jpeg', quality: 95 });
  };
  const ff = encoder(['-i', wav, '-filter_complex', `[1:a]showwaves=s=1152x200:mode=cline:draw=full:rate=${FPS}:colors=0x56d6cd[w];[0:v][w]overlay=64:470:eof_action=repeat`,
    '-map', '1:a', ...H264, '-crf', 30, ...FINISH, '-frames:v', steps, mp4]);
  let current = -1;
  let jpeg = await draw(current);
  for (let i = 0; i < steps; i++) {
    const at = labels.filter(([t]) => t <= i / FPS + 1e-6).length - 1;
    if (at !== current) jpeg = await draw((current = at));
    await ff.add(jpeg);
  }
  await ff.end();
  await page.close();
}

async function match(browser, name, wav, mp4) {
  // the sound is only rendered once the run is over, so the picture is kept in a file until then
  const video = wav.replace('.wav', '.video.mp4');
  const ff = encoder([...H264, '-crf', 27, video], FPS / EVERY);
  await record(browser, url, name, wav, { ...size, every: EVERY, onFrame: async (page) => ff.add(await page.screenshot({ type: 'jpeg', quality: 93 })) });
  await ff.end();
  const mux = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-i', wav, '-c:v', 'copy', ...FINISH, mp4], { stdio: 'inherit' });
  const [code] = await once(mux, 'close');
  if (code) throw new Error(`ffmpeg exited ${code}`);
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-video-'));
  const todo = [...only];
  await Promise.all(Array.from({ length: Math.min(WORKERS, only.length) }, async () => {
    // a browser each: pages of one browser take turns drawing
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    for (let name; (name = todo.shift()); ) {
      const t0 = Date.now();
      const mp4 = path.join(out, `${name}.mp4`);
      await (MATCHES.includes(name) ? match : card)(browser, name, path.join(tmp, `${name}.wav`), mp4);
      console.log(`${mp4}  ${(fs.statSync(mp4).size / 1e6).toFixed(1)} MB, made in ${Math.round((Date.now() - t0) / 1000)} s`);
    }
    await browser.close();
  }));
  fs.rmSync(tmp, { recursive: true });
})();
