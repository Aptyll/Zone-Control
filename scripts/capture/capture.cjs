#!/usr/bin/env node
// Zone Control media capture: boots the real game headlessly at 1920x1080 and records
// deterministic screenshots, MP4s and GIFs. See docs/visuals/capture.md.
//
//   npm run capture                       # everything, default seed
//   npm run capture -- --only battle,end  # some scenes
//   npm run capture -- --seed 7 --out /tmp/zc-media
//
// Needs Playwright with Chromium (`npx playwright install chromium`) and ffmpeg on PATH.
// Frames are rendered on a virtual clock (the game's own rAF loop is stopped), so the
// output does not depend on how fast the machine is, and reruns match frame for frame.

const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const W = 1920;
const H = 1080;
const FPS = 30;

// ---------------------------------------------------------------- args

function parseArgs(argv) {
  const a = { seed: 1337, out: path.join(ROOT, 'capture-out'), only: null, gifWidth: 960, gifFps: 15, quick: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    if (k === '--seed') (a.seed = Number(v)), i++;
    else if (k === '--out') (a.out = path.resolve(v)), i++;
    else if (k === '--only') (a.only = v.split(',')), i++;
    else if (k === '--renderer') (a.renderer = v), i++; // 'three' (default) or '2d'
    else if (k === '--gif-width') (a.gifWidth = Number(v)), i++;
    else if (k === '--quick') a.quick = true; // shorter videos, for checking the tool itself
    else if (k === '--help' || k === '-h') {
      console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 9).join('\n'));
      process.exit(0);
    }
  }
  return a;
}

const args = parseArgs(process.argv.slice(2));
const want = (name) => !args.only || args.only.includes(name);
const secs = (n) => (args.quick ? Math.min(n, 3) : n);

// ---------------------------------------------------------------- helpers

function loadPlaywright() {
  try {
    return require('playwright');
  } catch {
    console.error('Playwright not found. Run: npm i -D playwright && npx playwright install chromium');
    process.exit(1);
  }
}

async function startServer() {
  const { createServer } = await import('vite');
  const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 0, strictPort: false } });
  await server.listen();
  const addr = server.httpServer.address();
  return { server, url: `http://localhost:${addr.port}/play` };
}

const log = (...m) => console.log('[capture]', ...m);

class Session {
  constructor(browser, baseUrl) {
    this.browser = browser;
    this.baseUrl = baseUrl;
    this.errors = [];
  }

  /** Opens a fresh page. `autostart` skips the start screen and begins a match right away. */
  async open({ autostart = true } = {}) {
    if (this.ctx) await this.ctx.close();
    this.ctx = await this.browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    await this.ctx.addInitScript({ path: path.join(__dirname, 'driver.js') });
    const page = (this.page = await this.ctx.newPage());
    page.on('pageerror', (e) => this.errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && this.errors.push(`console: ${m.text()}`));
    const q = new URLSearchParams({ seed: String(args.seed) });
    if (autostart) q.set('autostart', 'normal');
    // headless Chromium has no GPU, where the game would pick Canvas 2D on its own; captures show three.js unless asked
    q.set('renderer', args.renderer || 'three');
    await page.goto(`${this.baseUrl}?${q}`);
    await page.waitForFunction(() => !!window.game && !!window.__zc);
    await page.evaluate(() => document.fonts.ready);
    // Park the mouse in the middle so edge scrolling never kicks in.
    await page.mouse.move(W / 2, H / 2);
    await page.evaluate(() => window.__zc.takeControl());
    return page;
  }

  ev(fn, arg) {
    return this.page.evaluate(fn, arg);
  }

  /** Renders n frames on the virtual clock, running `perFrame` (a page function) before each. */
  async frames(n, perFrame) {
    await this.page.evaluate(
      ([n, src]) => {
        const f = src ? new Function('zc', 'i', src) : null;
        for (let i = 0; i < n; i++) {
          if (f) f(window.__zc, i);
          window.__zc.frame();
        }
      },
      [n, perFrame ? `(${perFrame.toString()})(zc, i)` : null],
    );
  }

  async shot(name, opts = {}) {
    const file = path.join(args.out, 'stills', `${name}.png`);
    // animations: 'disabled' jumps CSS transitions (fades, pops) to their end state, so DOM
    // UI does not depend on wall-clock timing and the shot always shows it fully in.
    const o = { path: file, animations: 'disabled' };
    if (opts.element) await this.page.locator(opts.element).screenshot(o);
    else await this.page.screenshot(o);
    log('still', path.relative(ROOT, file));
    return file;
  }

  /**
   * Records an MP4. Each video frame is: run perFrame in the page, advance one 1/30 s
   * frame, then screenshot. The sim speed multiplier (game.speed) gives time-lapses.
   */
  async video(name, seconds, perFrame, stillsAt = {}) {
    const file = path.join(args.out, 'video', `${name}.mp4`);
    const ff = spawn('ffmpeg', [
      '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file,
    ], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exited ${c}`)))));
    const total = Math.round(seconds * FPS);
    for (let i = 0; i < total; i++) {
      await this.frames(1, perFrame);
      const buf = await this.page.screenshot({ type: 'png', animations: 'disabled' });
      if (stillsAt[i]) {
        fs.writeFileSync(path.join(args.out, 'stills', `${stillsAt[i]}.png`), buf);
        log('still', `stills/${stillsAt[i]}.png`);
      }
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
      if (i % (FPS * 5) === 0) log(`  ${name}: frame ${i}/${total}`);
    }
    ff.stdin.end();
    await done;
    log('video', path.relative(ROOT, file), `${(fs.statSync(file).size / 1e6).toFixed(1)} MB`);
    return file;
  }
}

/** Cuts a looping GIF out of an MP4 with a generated palette, shrinking until it is under 8 MB. */
function makeGif(mp4, name, start, dur) {
  const file = path.join(args.out, 'gif', `${name}.gif`);
  if (args.quick) (start = 0), (dur = 2);
  const tries = [[args.gifWidth, args.gifFps], [800, 12], [640, 12], [560, 10]];
  for (const [w, fps] of tries) {
    const vf = `fps=${fps},scale=${w}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff:max_colors=192[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(start), '-t', String(dur), '-i', mp4, '-vf', vf, '-loop', '0', file]);
    const mb = fs.statSync(file).size / 1e6;
    if (mb <= 8) {
      log('gif', path.relative(ROOT, file), `${w}px ${fps}fps ${mb.toFixed(1)} MB`);
      return file;
    }
  }
  log('gif', path.relative(ROOT, file), 'still over 8 MB at the smallest setting');
  return file;
}

// ---------------------------------------------------------------- scenarios

// Extra finished bunkers so each player fields a mixed army (Troopers, Raiders, Brutes)
// within a minute. Player corners: 0 bottom-left (human), 1 top-left, 2 top-right, 3 bottom-right.
const BATTLE_BUNKERS = [
  [0, 42, 158], [0, 66, 134],
  [1, 42, 42], [1, 66, 66],
  [2, 158, 42], [2, 134, 66],
  [3, 158, 158], [3, 134, 134],
];

/** Every player masses an army, then all four attack-move into the center zone. */
async function setupBattle(s) {
  await s.ev((b) => window.__zc.addBunkers(b), BATTLE_BUNKERS);
  await s.ev(() => window.__zc.fastForward(55));
  await s.ev(() => { for (let p = 0; p < 4; p++) window.__zc.attackMove(p, 100, 100); });
}

// ---------------------------------------------------------------- scenes

const scenes = {
  async start(s) {
    await s.open({ autostart: false });
    await s.frames(20);
    await s.shot('01-start-screen');
  },

  async opening(s) {
    await s.open();
    await s.ev(() => window.__zc.fastForward(12));
    await s.frames(30);
    await s.shot('02-opening-base');
  },

  async builder(s) {
    await s.open();
    await s.ev(() => window.__zc.fastForward(8));
    // Pick a legal spot toward the map center, then hover it in bunker placement mode.
    const pos = await s.ev(() => {
      const zc = window.__zc;
      const g = zc.g;
      zc.giveMinerals(0, 600);
      g.selectBuilders();
      g.input.setMode({ kind: 'build', struct: 0 });
      zc.camera(36, 166, 14);
      const W = g.world.constructor;
      for (const [x, y] of [[40, 160], [38, 162], [42, 158], [36, 164]]) {
        const [sx, sy] = W.snap(0, x, y);
        if (!g.world.placementError(0, 0, sx, sy)) return [g.cam.sx(sx), g.cam.sy(sy)];
      }
      return [g.cam.sx(40), g.cam.sy(160)];
    });
    await s.page.mouse.move(pos[0], pos[1]);
    await s.frames(15);
    await s.shot('04-builder-placing-bunker');
  },

  async upgrades(s) {
    await s.open();
    await s.ev(() => window.__zc.fastForward(25));
    await s.ev(() => {
      window.__zc.giveMinerals(0, 450);
      window.__zc.g.hud.toggleUpgrades();
    });
    await s.frames(15);
    await s.shot('05-upgrades-menu');
  },

  async battle(s) {
    await s.open();
    await setupBattle(s);
    await s.ev(() => window.__zc.camera(100, 100, 5));
    await s.frames(6);
    await s.shot('03-overview-armies-converging');
    // Let the armies close in, then watch the clash from a closer camera.
    await s.ev(() => window.__zc.fastForward(17));
    await s.ev(() => {
      window.__zc.g.hud.disableHints(); // keep the onboarding tip from covering the fight
      window.__zc.camera(100, 100, 10);
    });
    await s.frames(45);
    await s.shot('06-battle-center');
    await s.shot('07-minimap', { element: '#minimap-wrap' });
    // Keep everyone pushing so stragglers join the fight while we record.
    const reorder = (zc, i) => {
      if (i % 90 === 0) for (let p = 0; p < 4; p++) zc.attackMove(p, 100, 100);
      zc.camera(100, 100, 10);
    };
    const mp4 = await s.video('big-fight-center', secs(18), reorder);
    await s.ev(() => window.__zc.camera(100, 100, 18));
    await s.frames(2);
    await s.shot('08-battle-closeup');
    makeGif(mp4, 'big-fight-center', 2, Math.min(6, secs(18)));
    const counts = await s.ev(() => window.__zc.unitCounts());
    log('units alive per player after the fight:', counts.join(', '));
  },

  async march(s) {
    await s.open();
    // Troopers only: one unit type moves at one speed, so the army stays a single column
    // instead of fast Raiders running off ahead of the camera.
    await s.ev(() => window.__zc.fastForward(50));
    const c = await s.ev(() => {
      const zc = window.__zc;
      const g = zc.g;
      g.hud.disableHints();
      g.selectArmy();
      zc.attackMove(0, 100, 100);
      g.speed = 2; // 2x time-lapse so the trip from corner to center fits in the clip
      const c = zc.centroid(0);
      zc.camera(c[0], c[1], 9);
      return c;
    });
    log(`march: ${c[2]} units from (${c[0].toFixed(0)}, ${c[1].toFixed(0)}) to the center`);
    const follow = (zc) => {
      const c = zc.centroid('selection'); // not the whole army: new spawns at home would drag the camera back
      if (c) zc.follow(c[0], c[1], 0.12);
    };
    const mp4 = await s.video('army-march-across-rings', secs(16), follow);
    await s.shot('09-army-marching');
    makeGif(mp4, 'army-march-across-rings', 4, Math.min(6, secs(16)));
  },

  async nuke(s) {
    await s.open();
    await setupBattle(s);
    await s.ev(() => window.__zc.fastForward(17));
    // Scenario setup: the real first nuke unlocks at 3:00, so make it ready now, then call it
    // on the center fight exactly as the builder's N + click does.
    const ok = await s.ev(() => {
      const zc = window.__zc;
      const g = zc.g;
      g.hud.disableHints();
      g.world.players[0].nukeReadyTick = 0;
      zc.camera(100, 100, 10);
      return g.commandNuke(102, 96);
    });
    if (!ok) throw new Error('nuke launch refused');
    const hold = (zc) => zc.camera(100, 100, 10);
    // Launch is frame 0; detonation lands 3 s (90 frames) later.
    const stills = { 60: '11-nuke-warning', 94: '12-nuke-blast', 130: '13-nuke-aftermath' };
    const mp4 = await s.video('nuke-center', secs(9), hold, args.quick ? {} : stills);
    makeGif(mp4, 'nuke-center', 1.5, Math.min(5.5, secs(9)));
  },

  async end(s) {
    await s.open();
    await s.ev(() => window.__zc.fastForward(30));
    await s.ev(() => window.__zc.winForHuman());
    await s.frames(40);
    await s.shot('10-end-screen-victory');
  },
};

// ---------------------------------------------------------------- main

(async () => {
  for (const d of ['stills', 'video', 'gif']) fs.mkdirSync(path.join(args.out, d), { recursive: true });
  const { chromium } = loadPlaywright();
  const { server, url } = await startServer();
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
  const s = new Session(browser, url);
  const t0 = Date.now();
  let failed = 0;
  try {
    for (const [name, run] of Object.entries(scenes)) {
      if (!want(name)) continue;
      log(`scene: ${name}`);
      try {
        await run(s);
      } catch (e) {
        failed++;
        console.error(`[capture] scene ${name} failed:`, e.message);
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  if (s.errors.length) console.log('[capture] page errors:\n  ' + [...new Set(s.errors)].join('\n  '));
  log(`done in ${((Date.now() - t0) / 1000).toFixed(0)} s, output in ${args.out}`);
  process.exit(failed ? 1 : 0);
})();
