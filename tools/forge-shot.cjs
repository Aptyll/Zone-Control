// Films the forge units in the real game with a stepped clock, so frames are repeatable.
// Usage: node tools/forge-shot.cjs <url> <outDir> <scene> [w] [h] [dpr]
// Scenes are in SCENES below. Start a server first: npx vite --port 5199
const { chromium } = require('playwright');
const fs = require('fs');
const [url, out, scene, W = '1280', H = '800', D = '1'] = process.argv.slice(2);

const SCENES = {
  // three types in a row, each clip visible at a readable zoom
  lineup: { zoom: 32, setup: `clear(); for (let o=0;o<4;o++) for (let t=0;t<3;t++) put(o,t,100-9+o*4.6+t*1.45,100+(t-1)*2.7,0.2+o*0.5);`, frames: [30] },
  close: { zoom: 90, setup: `clear(); put(0,0,97.2,100,0.35); put(0,1,100,100.3,0.35); put(0,2,103,100,0.35);`, frames: [20] },
  run: { zoom: 60, setup: `clear(); const a=[put(0,0,93,97.5,0),put(0,1,90,100,0),put(0,2,93,103,0)]; go(0,a,125,100);`, frames: Array.from({ length: 12 }, (_, i) => 36 + i * 2), follow: true },
  fight: { zoom: 26, setup: `clear(); const a=[],b=[]; for(let i=0;i<30;i++){a.push(put(0,i%3,88-(i%5)*1.8,94+Math.floor(i/5)*2.1,0)); b.push(put(1,(i*2)%3,112+(i%5)*1.8,94+Math.floor(i/5)*2.1,3.14));} go(0,a,112,100,true); go(1,b,88,100,true);`, frames: [90, 120, 150, 180, 220] },
  // continuous shots for clips, one drawn frame per 1/30 s
  film: { zoom: 34, setup: `clear(); const a=[],b=[]; for(let i=0;i<18;i++){a.push(put(0,i%3,91-(i%3)*2.2,95+Math.floor(i/3)*2.2,0)); b.push(put(1,(i*2)%3,109+(i%3)*2.2,95+Math.floor(i/3)*2.2,3.14));} go(0,a,106,100,true); go(1,b,94,100,true);`, frames: Array.from({ length: 170 }, (_, i) => 15 + i) },
  march: { zoom: 70, setup: `clear(); const a=[put(0,0,90,98.2,0),put(0,2,89.6,101,0)]; go(0,a,125,100); const r=[put(0,1,84.5,103.6,0)]; go(0,r,125,103.6);`, frames: Array.from({ length: 100 }, (_, i) => 20 + i), follow: true },
  default: { zoom: 14, setup: `clear(); const a=[],b=[]; for(let i=0;i<120;i++){a.push(put(0,i%3,86-(i%10)*1.7,88+Math.floor(i/10)*2,0)); b.push(put(1+(i%3===0),(i*2)%3,114+(i%10)*1.7,88+Math.floor(i/10)*2,3.14));} go(0,a,112,100,true); go(1,b,88,100,true); go(2,b,88,100,true);`, frames: [120, 200] },
};

(async () => {
  const S = SCENES[scene];
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +W, height: +H }, deviceScaleFactor: +D });
  p.on('console', (m) => { if (/error|warn/.test(m.type())) console.log(m.type(), m.text().slice(0, 600)); });
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.addInitScript(() => { let s = 7; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); });
  await p.goto(`${url}/?art=forge&renderer=three&autostart=easy&nofog&seed=5`);
  await p.waitForFunction(() => window.game && window.game.view.forge, null, { timeout: 60000 });
  await p.evaluate(({ setup, zoom, noHud }) => {
    const g = window.game;
    g.stop();
    g.ais = [];
    const w = g.world;
    const OX = 13, OY = 12; // an open tile beside the central tower
    const clear = () => { for (const u of w.units) if (u.alive) { u.alive = false; } g.view.infantry.reset(); };
    const put = (o, t, x, y, f) => { const u = w.spawnUnit(o, t, x + OX, y + OY); u.facing = f; return u.id; };
    const go = (player, units, x, y, attack = false) => w.issue({ t: 'move', player, units, x: x + OX, y: y + OY, attack });
    g.cam.maxZoom = 200;
    g.cam.zoom = zoom; g.cam.x = 100 + OX; g.cam.y = 100 + OY + (zoom > 50 ? -0.6 : 0);
    new Function('clear', 'put', 'go', 'w', 'g', setup)(clear, put, go, w, g);
    if (noHud) document.getElementById('hud').style.display = 'none';
    window.__c = 1e6; g.last = window.__c;
  }, { setup: S.setup, zoom: S.zoom, noHud: true });
  let f = 0;
  for (const target of S.frames) {
    await p.evaluate(({ n, follow }) => {
      const g = window.game;
      const draw = g.view.gl.render.bind(g.view.gl);
      for (let i = 0; i < n; i++) {
        // only the last step is drawn; the others just advance animation state
        g.view.gl.render = i === n - 1 ? draw : () => {};
        window.__c += 1000 / 30; g.frame(window.__c);
        if (follow) { const us = g.world.units.filter((u) => u.alive); g.cam.x = us.reduce((s, u) => s + u.x, 0) / us.length; }
      }
      g.view.gl.render = draw;
    }, { n: target - f, follow: !!S.follow });
    f = target;
    const film = S.frames.length > 40;
    await p.screenshot({ path: `${out}/${scene}-${String(target).padStart(3, '0')}.${film ? 'jpg' : 'png'}`, ...(film ? { type: 'jpeg', quality: 93 } : {}) });
  }
  await b.close();
})();
