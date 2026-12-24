// Stills of the real game in its normal look, on a stepped clock so they are repeatable.
// Usage: node tools/arena-shot.cjs <url> <outDir> [scene ...]   (env: W, H, DPR, HUD=1, RENDERER=2d)
// Start a server first: npx vite --port 5199
const { chromium } = require('playwright');
const fs = require('fs');
const [url, out, ...pick] = process.argv.slice(2);
const { W = 1920, H = 1080, DPR = 1, HUD, RENDERER = 'three' } = process.env;

// Helpers a scene can use: bunker(owner, col, row), build(owner, type, x, y), army(owner, n, kinds, x, y, facing), go(owner, ids, x, y), look(x, y, zoom), run(ticks)
const SCENES = {
  board: `[[[2,6],[3,7]],[[1,2],[2,3]],[[5,1],[3,0]],[[6,4],[4,4]]].forEach((l,p)=>l.forEach(([c,r])=>bunker(p,c,r)));
    go(0,army(0,34,[0,0,1,2],84,150,-1.2),96,112); go(1,army(1,30,[1,2,2,0],70,62,.75),92,88); go(2,army(2,26,[1,1,0,2,3],128,54,1.9),112,84); go(3,army(3,28,[2,0,1,3],146,136,3.5),114,114);
    run(75); look(100,100,5.75);`,
  bunkers: `bunker(0,2,6); bunker(0,2,5); bunker(0,3,4); run(200); look(75,141,15);`,
  door: `w.issue({ t: 'rally', player: 0, x: 70, y: 183 }); run(44); look(37.5,189,46);`,
  buildings: `build(0,1,50,176); build(0,2,57,176); build(0,3,63,176); build(0,1,50,183).upgraded=true; build(0,4,57,184).aim=0.6; const g5=build(0,5,64,184); g5.built=false; g5.progress=+(t||60)/100; army(0,3,[3],70,184,0); run(20); look(56,181,28);`,
  elite: `bunker(0,2,6).elite=true; bunker(0,3,6).retired=true; for (let i=0;i<8;i++) w.spawnUnit(0,[1,0][i%2],62+i*3,176,i<4); run(60); look(75,163,20);`,
  center: `army(0,20,[3,2],100,100,0); run(60); look(100,100,12);`,
  battle: `bunker(1,2,3); const a=army(0,60,[2,0,1,0,3,1,0],58,108,0), b=army(1,60,[0,2,1,0,1,3,0],92,104,3.14); go(0,a,92,104); go(1,b,60,107); run(110); look(76,103,24);`,
  tower: `army(0,1,[4],92,106,0); run(10); look(100,101,26);`,
  opening: `run(150); look(37.5,180,14);`,
  siege: `const a=army(0,5,[4],88,104,0), b=army(1,24,[0,2,1],112,104,3.14); go(0,a,112,104); go(1,b,88,104); w.nukes.push({ owner: 0, x: 110, y: 90, launchTick: w.tick, detonateTick: w.tick + 80 }); run(+(t||75)); look(100,100,22);`,
  // with HUD=1: the four faces of the bottom console
  army: `army(0,30,[0,1,2],55,170,0); run(5); g.selectArmy(); look(50,170,14); run(12);`,
  builder: `w.players[0].minerals=1200; g.selectBuilders(); run(12);`,
  bunkercard: `w.players[0].minerals=1600; bunker(0,1,6); g.selectAt(37.5,162.5,false,false); run(12);`,
  upgrades: `w.players[0].minerals=90; w.players[0].upgrades={weapons:3,armor:2}; w.players[0].autoBuy.add('weapons'); g.hud.toggleUpgrades(); run(12);`,
  match: `real(+(t||240)); run(12); look(100,100,5.5); run(1);`,
};

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const scene of pick.length ? pick : Object.keys(SCENES)) {
    const [name, t] = scene.split(':');
    const p = await b.newPage({ viewport: { width: +W, height: +H }, deviceScaleFactor: +DPR });
    p.on('console', (m) => { if (/error|warn/.test(m.type()) && !/GL Driver Message/.test(m.text())) console.log(scene, m.type(), m.text().slice(0, 700)); });
    p.on('pageerror', (e) => console.log(scene, 'pageerror', e.message));
    await p.addInitScript(() => { let s = 7; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); });
    await p.goto(`${url}/?renderer=${RENDERER}&autostart=normal&mode=ffa&seed=5${HUD ? '' : '&nofog'}`);
    await p.waitForFunction((three) => window.game && (!three || (window.game.view.infantry && window.game.view.siege.ready)), RENDERER === 'three', { timeout: 90000 });
    await p.mouse.move(+W / 2, +H / 2); // keep the pointer off the screen edge, which scrolls the camera
    await p.evaluate(({ setup, hud, t }) => {
      const g = window.game;
      const w = g.world;
      g.stop();
      if (!hud) document.getElementById('hud').style.display = 'none';
      const gl = g.view.gl;
      const draw = gl && gl.render.bind(gl);
      let clock = 1e6;
      g.last = clock;
      // only the last step is drawn; the others just advance the match and the animation
      const run = (n) => {
        g.ais = [];
        for (let i = 0; i < n; i++) {
          if (gl) gl.render = () => {};
          g.frame((clock += 1000 / 30));
        }
      };
      const real = (seconds) => { for (let i = 0; i < seconds * 20; i++) { for (const a of g.ais) a.update(w); w.step(); w.events.length = 0; } };
      const build = (o, type, x, y) => w.addStructure(o, type, x, y, true);
      const bunker = (o, c, r) => build(o, 0, (c + 0.5) * 25, (r + 0.5) * 25);
      const army = (o, n, kinds, x, y, f) => {
        const ids = [];
        const wide = Math.ceil(Math.sqrt(n * 1.6));
        for (let i = 0; i < n; i++) {
          const a = -Math.floor(i / wide) * 2.1, s = ((i % wide) - (wide - 1) / 2) * 1.9;
          const u = w.spawnUnit(o, kinds[i % kinds.length], x + a * Math.cos(f) - s * Math.sin(f), y + a * Math.sin(f) + s * Math.cos(f));
          if (u) { u.facing = f; ids.push(u.id); }
        }
        return ids;
      };
      const go = (player, units, x, y) => w.issue({ t: 'move', player, units, x, y, attack: true });
      const look = (x, y, zoom) => { g.cam.minZoom = 1; g.cam.maxZoom = 200; g.cam.x = x; g.cam.y = y; g.cam.zoom = zoom; };
      for (const q of w.players) q.supplyCap = hud ? q.supplyCap : 400;
      new Function('g', 'w', 'run', 'real', 'build', 'bunker', 'army', 'go', 'look', 't', setup)(g, w, run, real, build, bunker, army, go, look, t);
      if (gl) gl.render = draw;
      g.frame((clock += 1000 / 30));
      if (gl) window.calls = gl.info.render.calls;
    }, { setup: SCENES[name], hud: HUD, t });
    await p.screenshot({ path: `${out}/${name}.png` });
    console.log(scene, 'draw calls', await p.evaluate(() => window.calls));
    await p.close();
  }
  await b.close();
})();
