// Cost of one frame in the fixed heavy scene (src/perf/stress.ts): draw calls per layer, triangles, memory and script time.
// Usage: node tools/perf-scene.cjs <dev server url> [quality]   (env: UNITS=800, SECONDS=8, SHOTS=<dir>, RENDERER=three, WEAR=<skin of all four armies>)
// Start a server first: npx vite --port 5199
// There is no GPU in most containers, so this never reports a frame rate. Script time is taken with the actual drawing
// switched off, because a software rasterizer would compete with the game for the same processor cores.
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');
const [url = 'http://localhost:5199/', quality = ''] = process.argv.slice(2);
const { UNITS = 800, SECONDS = 8, SHOTS, RENDERER = 'three', WEAR = '' } = process.env;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts|ERR_/.test(m.text())) errors.push(m.text()); });
  // smoke and sparks use Math.random; the same numbers every time make stills comparable
  await page.addInitScript(() => {
    let a = 1;
    window.reseed = () => (a = 1);
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  });
  await page.goto(`${gameUrl(url)}?renderer=${RENDERER}&seed=1${quality ? `&quality=${quality}` : ''}`);
  await page.waitForFunction(() => window.game && (window.game.view.name === '2d' || (window.game.view.infantry && window.game.view.kit.ready && window.game.view.siege.ready && window.game.view.ready)), null, { timeout: 60000 });
  await page.evaluate(async ({ units, wear }) => {
    const { stressScenario } = await import('/src/perf/stress.ts');
    const g = window.game;
    g.stop();
    g.audio = null;
    g.hud.hideOverlay();
    // loading takes a different time every run, and these clocks were running meanwhile
    g.view.time = 0;
    if (g.view.kit) g.view.kit.clock = g.view.lastTime = 0;
    window.reseed();
    g.restart({}, stressScenario(units));
    if (wear) {
      const { SKIN_UNITS } = await import('/src/collection/catalog.ts');
      const { skinNumber } = await import('/src/render/three/forge/skins/specials.ts');
      g.world.players.forEach((_, p) => g.view.wear(p, Object.fromEntries(SKIN_UNITS.map((u) => [u, wear]))));
      while (!SKIN_UNITS.every((u) => (u === 'howitzer' ? g.view.siege.tanks : g.view.models).hasSkin(skinNumber(u, wear)))) await new Promise((r) => setTimeout(r, 50));
    }
    g.cam.x = g.cam.y = 100;
    window.at = 1e6;
    g.last = window.at;
    // stepped clock: always the same frames
    window.tick = (n, ms = 1000 / 60) => { for (let i = 0; i < n; i++) g.frame(window.at += ms); };
    const gl = g.view.gl?.getContext();
    const real = {};
    window.drawing = (on) => {
      if (!gl) return;
      for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'clear']) {
        real[f] ??= gl[f];
        gl[f] = on ? real[f] : () => {};
      }
    };
    window.drawing(false);
    window.tick(60 * 6);
  }, { units: Number(UNITS), wear: WEAR });

  for (const zoom of (process.env.ZOOMS ?? "5,9,14,24").split(",").map(Number)) {
    const r = await page.evaluate(async ({ zoom, seconds }) => {
      const g = window.game;
      const v = g.view;
      g.cam.zoom = zoom;
      const parts = { sim: [], render: [], minimap: [], hud: [], frame: [] };
      const undo = [];
      const time = (o, f, into) => {
        const own = Object.hasOwn(o, f);
        const real = o[f];
        o[f] = function (...a) {
          const t = performance.now();
          const out = real.apply(this, a);
          into.push(performance.now() - t);
          return out;
        };
        undo.push(() => { if (own) o[f] = real; else delete o[f]; });
      };
      window.tick(30);
      time(g.world, 'step', parts.sim);
      time(v, 'render', parts.render);
      time(g.minimap, 'draw', parts.minimap);
      time(g.hud, 'update', parts.hud);
      time(g, 'frame', parts.frame);
      const heap = performance.memory?.usedJSHeapSize ?? 0;
      for (let i = 0; i < seconds * 60; i++) {
        window.tick(1);
        if (i % 60 === 59) await new Promise((ok) => setTimeout(ok));
      }
      undo.forEach((f) => f());
      const stat = (l) => { l.sort((a, b) => a - b); const q = (p) => l[Math.min(l.length - 1, Math.floor(l.length * p))] ?? 0; return { median: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), p99: +q(0.99).toFixed(2), worst: +q(1).toFixed(2) }; };
      const out = { zoom, alive: g.world.units.filter((u) => u.alive).length, ms: Object.fromEntries(Object.entries(parts).map(([k, l]) => [k, stat(l)])) };
      if (v.gl) {
        // the busiest frame of a second around a nuke
        const info = v.gl.info;
        info.autoReset = false;
        let most = { calls: 0 };
        let triangles = 0;
        while (g.world.tick % 300 !== 296) window.tick(1);
        for (let i = 0; i < 60; i++) {
          info.reset();
          window.tick(1);
          triangles = Math.max(triangles, info.render.triangles);
          if (info.render.calls <= most.calls) continue;
          const layers = [];
          v.scene.traverseVisible((o) => {
            if (!o.isMesh || o.count === 0) return;
            const n = o.isInstancedMesh ? o.count : o.geometry.instanceCount ?? 1;
            const tris = Math.round((o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3);
            layers.push(`${o.name || o.parent.name || o.material.type}${o.castShadow ? ' x2' : ''}: ${n} x ${tris}`);
          });
          most = { calls: info.render.calls, layers };
        }
        info.autoReset = true;
        out.busiest = { ...most, triangles }; // the most of each, not always in the same frame
        out.memory = { ...info.memory, programs: info.programs.length };
      }
      return out;
    }, { zoom, seconds: Number(SECONDS) });
    console.log(JSON.stringify(r, (k, x) => (k === 'layers' && process.env.LAYERS === undefined ? undefined : x), 1).replace(/\n\s+(?="(p95|p99|worst|median)|\}(?=,?\n\s*"))/g, ' '));
    if (SHOTS) {
      await page.evaluate(() => { window.drawing(true); window.game.effects.shake = 0; window.tick(1); window.drawing(false); });
      await page.screenshot({ path: `${SHOTS}/zoom-${zoom}.png`, timeout: 120000 });
    }
  }
  console.log(errors.length ? errors.join('\n') : 'no console errors');
  await browser.close();
})();
