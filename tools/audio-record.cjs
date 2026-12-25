// Runs one scene of audio-scenes.ts in the real game on a stepped clock and renders its sound without speakers.
// Shared by audio-clips.cjs (sound only) and audio-video.cjs (sound with a picture of the same run).
const { execFileSync } = require('child_process');

const FPS = 30;
const SCENES = ['weapons', 'messages', 'small', 'battle', 'nuke', 'siege', 'music'];
/** The clips asked for on the command line, or all of them. */
const pickScenes = (arg) => (arg && arg !== 'all' ? arg.split(',') : SCENES);

/** Runs in the page. Leaves `window.rec` behind: step() advances the scene, finish() renders what was played. */
async function begin(name, fps) {
  const [{ Sfx }, { jobs }, { SCENE_SETUP }] = await Promise.all([import('/src/audio/sfx.ts'), import('/src/audio/library.ts'), import('/tools/audio-scenes.ts')]);
  const g = window.game;
  g.stop();
  const scene = SCENE_SETUP[name];
  scene.setup?.(g);
  g.hud.disableHints(); // the tip bar would cover the fight
  g.hud.update(1); // setup skips minutes ahead, and the HUD would lag behind for the first frames
  const seconds = scene.seconds;
  const steps = Math.ceil(seconds * fps - 1e-6);
  const ctx = new OfflineAudioContext(2, seconds * 44100, 44100);
  let now = 0;
  const audio = new Sfx({ ctx, now: () => now, sounds: new Map(jobs().map((j) => [j.key, j.make()])), seed: 7 });
  if (!scene.music) audio.setVolume('music', 0);
  if (scene.musicOnly) audio.setVolume('effects', 0);
  audio.engine.setVolumes(0, audio.volume.music, audio.volume.effects);
  localStorage.clear();
  g.audio = scene.game ? audio : null;

  // the HUD's timers and CSS animations follow the stepped clock too, however long a frame takes to draw
  const start = 1e6;
  const realNow = performance.now.bind(performance);
  const realTimeout = window.setTimeout.bind(window);
  let clock = start;
  let timers = [];
  performance.now = () => clock;
  window.setTimeout = (run, ms = 0) => (timers.push({ at: clock + ms, run }), 0);
  const stepPage = () => {
    const due = timers.filter((t) => t.at <= clock);
    timers = timers.filter((t) => t.at > clock);
    for (const t of due) t.run();
    for (const a of document.getAnimations()) {
      const at = a.playState === 'paused' ? a.currentTime + 1000 / fps : 0;
      a.pause();
      if (at < a.effect.getComputedTiming().endTime) a.currentTime = at;
      else a.finish();
    }
  };

  const labels = [];
  const cues = [...(scene.cues ?? [])];
  let load = 0;
  let i = 0;
  g.last = clock;
  window.rec = {
    /** Everything that sounds in step i starts at i / fps. */
    step() {
      now = i++ / fps;
      while (cues.length && cues[0].at <= now + 1e-6) {
        const c = cues.shift();
        if (c.label) labels.push([now, c.label]);
        c.run(audio, g);
      }
      clock = start + i * (1000 / fps);
      if (scene.game) g.frame(clock);
      else audio.update();
      stepPage();
      load = Math.max(load, audio.crowd.shotsPerSecond(now));
    },
    async finish() {
      window.setTimeout = realTimeout;
      const t0 = realNow();
      const b = await ctx.startRendering();
      const ms = realNow() - t0;
      const pcm = new Int16Array(b.length * 2);
      for (let c = 0; c < 2; c++) {
        const x = b.getChannelData(c);
        for (let k = 0; k < x.length; k++) pcm[k * 2 + c] = Math.max(-1, Math.min(1, x[k])) * 32767;
      }
      const bytes = new Uint8Array(pcm.buffer);
      let s = '';
      for (let k = 0; k < bytes.length; k += 32768) s += String.fromCharCode(...bytes.subarray(k, k + 32768));
      return { pcm: btoa(s), labels, shots: Math.round(load), cpu: `${((ms / 1000 / seconds) * 100).toFixed(1)}% of one core` };
    },
  };
  return { steps };
}

/**
 * Plays scene `name` and writes its sound to `wav`. With `onFrame(page)`, a match is drawn in the normal look and
 * onFrame runs after every step (or each `every`-th, the others are not drawn). Returns { labels: [seconds, label][], steps, shots, cpu }.
 */
async function record(browser, url, name, wav, { onFrame, every = 1, width = 1440, height = 900 } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => console.log(name, 'page error:', e.message));
  await page.goto(`${url}?autostart=normal&seed=2&renderer=${onFrame ? 'three' : '2d'}&nofog`);
  await page.waitForFunction((three) => window.game?.playing && (!three || (window.game.view.infantry && window.game.view.siege.ready)), !!onFrame, { timeout: 120000 });
  await page.mouse.move(width / 2, height / 2); // away from the edge, which scrolls the camera
  const { steps } = await page.evaluate(`(${begin})(${JSON.stringify(name)}, ${FPS})`);
  if (onFrame) {
    for (let i = 0; i < steps; i++) {
      const drawn = i % every === 0;
      await page.evaluate((drawn) => {
        const gl = window.game.view.gl;
        window.drawGl ??= gl.render.bind(gl);
        gl.render = drawn ? window.drawGl : () => {};
        window.rec.step();
      }, drawn);
      if (drawn) await onFrame(page);
    }
  } else await page.evaluate((n) => { for (let i = 0; i < n; i++) window.rec.step(); }, steps);
  const { pcm, ...info } = await page.evaluate(() => window.rec.finish());
  await page.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 's16le', '-ar', '44100', '-ac', '2', '-i', '-', wav], { input: Buffer.from(pcm, 'base64') });
  return { ...info, steps };
}

module.exports = { FPS, pickScenes, record };
