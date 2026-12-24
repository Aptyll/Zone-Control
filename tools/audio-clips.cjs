// Records what a player would hear: runs the real game on a stepped clock and renders its sound without speakers.
// Usage: npm run dev, then node tools/audio-clips.cjs <outDir> [clip,clip...] [url]
//   Writes <clip>.wav per clip and prints its loudness. Clips: weapons, messages, small, battle, nuke, siege, music.
const { chromium } = require('playwright');
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const out = process.argv[2] || 'audio-out';
const url = process.argv[4] || 'http://localhost:5173/';
const SCENES = ['weapons', 'messages', 'small', 'battle', 'nuke', 'siege', 'music'];
const only = process.argv[3] && process.argv[3] !== 'all' ? process.argv[3].split(',') : SCENES;

/** Runs in the page. Returns 16 bit stereo samples as base64, and when each labeled sound started. */
async function record(name) {
  const [{ Sfx }, { jobs }, { SCENE_SETUP }] = await Promise.all([import('/src/audio/sfx.ts'), import('/src/audio/library.ts'), import('/tools/audio-scenes.ts')]);
  const g = window.game;
  g.stop();
  const scene = SCENE_SETUP[name];
  scene.setup?.(g);
  const seconds = scene.seconds;
  const ctx = new OfflineAudioContext(2, seconds * 44100, 44100);
  let now = 0;
  const audio = new Sfx({ ctx, now: () => now, sounds: new Map(jobs().map((j) => [j.key, j.make()])), seed: 7 });
  if (!scene.music) audio.setVolume('music', 0);
  if (scene.musicOnly) audio.setVolume('effects', 0);
  audio.engine.setVolumes(0, audio.volume.music, audio.volume.effects);
  localStorage.clear();
  g.audio = scene.game ? audio : null;
  const labels = [];
  const cues = [...(scene.cues ?? [])];
  let load = 0;
  let clock = 1e6;
  g.last = clock;
  for (; now < seconds - 0.05; now += 1 / 30) {
    while (cues.length && cues[0].at <= now) {
      const c = cues.shift();
      if (c.label) labels.push([c.at, c.label]);
      c.run(audio, g);
    }
    if (scene.game) g.frame((clock += 1000 / 30));
    else audio.update();
    load = Math.max(load, audio.crowd.shotsPerSecond(now));
  }
  const t0 = performance.now();
  const b = await ctx.startRendering();
  const ms = performance.now() - t0;
  const pcm = new Int16Array(b.length * 2);
  for (let c = 0; c < 2; c++) {
    const x = b.getChannelData(c);
    for (let i = 0; i < x.length; i++) pcm[i * 2 + c] = Math.max(-1, Math.min(1, x[i])) * 32767;
  }
  const bytes = new Uint8Array(pcm.buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { pcm: btoa(s), labels, shots: Math.round(load), cpu: `${((ms / 1000 / seconds) * 100).toFixed(1)}% of one core` };
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  await Promise.all(only.map(async (name) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (e) => console.log(name, 'page error:', e.message));
    await page.goto(`${url}?autostart=normal&seed=2&renderer=2d&nofog`);
    await page.waitForFunction(() => window.game?.playing);
    const r = await page.evaluate(`(${record})(${JSON.stringify(name)})`);
    await page.close();
    const wav = path.join(out, `${name}.wav`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 's16le', '-ar', '44100', '-ac', '2', '-i', '-', wav], { input: Buffer.from(r.pcm, 'base64') });
    fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify(r.labels));
    const log = spawnSync('ffmpeg', ['-hide_banner', '-i', wav, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    const last = (re) => [...log.matchAll(re)].pop()?.[1];
    const loudest = Math.max(...[...log.matchAll(/ S:\s*(-?[\d.]+)/g)].map((m) => Number(m[1])));
    console.log(`${name.padEnd(9)} average ${last(/I:\s*(-?[\d.]+) LUFS/g)} LUFS, loudest 3 s ${loudest}, peak ${last(/Peak:\s*(-?[\d.]+)/g)} dB, up to ${r.shots} shots/s, ${r.cpu}`);
  }));
  await browser.close();
})();
