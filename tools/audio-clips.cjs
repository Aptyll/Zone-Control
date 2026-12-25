// Records what a player would hear: runs the real game on a stepped clock and renders its sound without speakers.
// Usage: npm run dev, then node tools/audio-clips.cjs <outDir> [clip,clip...] [url]
//   Writes <clip>.wav per clip and prints its loudness. Clips: weapons, messages, small, battle, nuke, siege, music.
const { chromium } = require('playwright');
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { pickScenes, record } = require('./audio-record.cjs');
const gameUrl = require('./game-url.cjs');

const out = process.argv[2] || 'audio-out';
const url = gameUrl(process.argv[4]);
const only = pickScenes(process.argv[3]);

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  await Promise.all(only.map(async (name) => {
    const wav = path.join(out, `${name}.wav`);
    const r = await record(browser, url, name, wav);
    fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify(r.labels));
    const log = spawnSync('ffmpeg', ['-hide_banner', '-i', wav, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    const last = (re) => [...log.matchAll(re)].pop()?.[1];
    const loudest = Math.max(...[...log.matchAll(/ S:\s*(-?[\d.]+)/g)].map((m) => Number(m[1])));
    console.log(`${name.padEnd(9)} average ${last(/I:\s*(-?[\d.]+) LUFS/g)} LUFS, loudest 3 s ${loudest}, peak ${last(/Peak:\s*(-?[\d.]+)/g)} dB, up to ${r.shots} shots/s, ${r.cpu}`);
  }));
  await browser.close();
})();
