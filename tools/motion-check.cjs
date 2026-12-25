// How calm soldiers move on screen, in numbers: flicker between running and standing, twitchy turning, sliding and running on the spot.
// Usage: node tools/motion-check.cjs <dev server url> [scene ...]   (env: FPS=60, SECONDS=10)
// Nothing is drawn, so it is quick. Numbers are per soldier; compare two versions, there is no pass mark.
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');
const [url = 'http://localhost:5199', ...pick] = process.argv.slice(2);
const { FPS = 60, SECONDS = 10 } = process.env;

const SCENES = {
  // two armies meet and fight
  fight: `const a=army(0,60,[0,1,0,2,3],70,118,-.35), b=army(2,60,[0,1,2,0,3],112,104,2.8); go(0,a,104,106); go(2,b,76,116);`,
  // an army walks to a spot and settles there
  arrive: `const a=army(0,60,[0,1,0,2,3],66,112,0); w.issue({t:'move',player:0,units:a,x:92,y:112,attack:false});`,
  // new soldiers gather among those who stand around
  gather: `army(0,40,[0,1,2],88,112,0); const a=army(0,20,[0,1,2],66,112,0); w.issue({t:'move',player:0,units:a,x:88,y:112,attack:false});`,
};

(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const scene of pick.length ? pick : Object.keys(SCENES)) {
    const p = await b.newPage({ viewport: { width: 640, height: 360 } });
    p.on('pageerror', (e) => console.log(scene, 'pageerror', e.message));
    await p.addInitScript(() => { let s = 7; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); });
    await p.goto(`${gameUrl(url)}?renderer=three&autostart=normal&mode=teams&seed=5&nofog`);
    await p.waitForFunction(() => window.game?.view?.infantry && window.game.view.siege.ready && !window.game.waiting && document.getElementById('boot').classList.contains('gone'), null, { timeout: 90000 });
    const row = await p.evaluate(({ setup, fps, seconds }) => {
      const g = window.game, w = g.world, inf = g.view.infantry;
      g.stop(); g.ais = []; g.view.gl.render = () => {};
      for (const u of w.units) u.alive = false;
      for (const s of w.structures) s.makesUnits = false;
      for (const q of w.players) q.supplyCap = 400;
      const army = (o, n, kinds, x, y, f) => {
        const ids = [], wide = Math.ceil(Math.sqrt(n * 1.6));
        for (let i = 0; i < n; i++) {
          const a = -Math.floor(i / wide) * 2.1, s = ((i % wide) - (wide - 1) / 2) * 1.9;
          const u = w.spawnUnit(o, kinds[i % kinds.length], x + a * Math.cos(f) - s * Math.sin(f), y + a * Math.sin(f) + s * Math.cos(f));
          u.facing = f; ids.push(u.id);
        }
        return ids;
      };
      const go = (player, units, x, y) => w.issue({ t: 'move', player, units, x, y, attack: true });
      new Function('w', 'army', 'go', setup)(w, army, go);
      Object.assign(g.cam, { minZoom: 1, maxZoom: 200, x: 90, y: 112, zoom: 21 });
      let clock = 1e6; g.last = clock;
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      const last = new Map();
      const n = { life: 0, flicker: 0, twitch: 0, slide: 0, onSpot: 0, jerk: 0, sway: 0 };
      for (let f = 0; f < fps * seconds; f++) {
        g.frame((clock += 1000 / fps));
        for (const u of w.units) {
          if (!u.alive || u.inside >= 0 || u.type > 3) { last.delete(u.id); continue; }
          const i = u.id, x = inf.x[i], y = inf.y[i], yaw = inf.yaw[i], run = inf.wRun[i];
          const o = last.get(i);
          if (!o) { last.set(i, { x, y, yaw, turn: 0, swing: 0, on: run > 0.5, v: 0, lx: inf.leanX[i], lz: inf.leanZ[i], ld: 0 }); continue; }
          const v = Math.hypot(x - o.x, y - o.y) * fps, turn = wrap(yaw - o.yaw);
          n.life += 1 / fps;
          const on = o.on ? run > 0.35 : run > 0.65;
          if (on !== o.on) n.flicker++;
          // a turn one way followed by a turn back of more than 6 degrees
          if (turn * o.turn < 0) { if (Math.abs(o.swing) > 0.1) n.twitch++; o.swing = 0; }
          o.swing += turn;
          if (v > 1.2 && run < 0.25) n.slide += v / fps;
          if (v < 0.4 && run > 0.5) n.onSpot += 1 / fps;
          n.jerk += Math.abs(v - o.v);
          n.sway += Math.hypot(inf.leanX[i] - o.lx, inf.leanZ[i] - o.lz);
          Object.assign(o, { x, y, yaw, turn: turn || o.turn, on, v, lx: inf.leanX[i], lz: inf.leanZ[i] });
        }
      }
      const per = (k, d = 2) => +(n[k] / n.life).toFixed(d);
      return { 'soldier seconds': Math.round(n.life), 'run/stand switches per s': per('flicker'), 'turns back and forth per s': per('twitch'), 'slides, units per s': per('slide'), 'runs on the spot, share': per('onSpot', 3), 'speed change per s': per('jerk', 1), 'sway per s': per('sway') };
    }, { setup: SCENES[scene], fps: +FPS, seconds: +SECONDS });
    console.log(scene.padEnd(8), JSON.stringify(row).replace(/"/g, ''));
    await p.close();
  }
  await b.close();
})();
