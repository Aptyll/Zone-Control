// Plays with real mouse and key events and checks what every control does, and how fast the screen answers.
// Usage: NODE_PATH=$(npm root -g) node tools/controls-e2e.cjs [url] [part ...]
//   Parts: orders, signals, camera, speed. Without one, all of them run. Add ?renderer=three or ?renderer=2d to the url to pick the look.
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');

const args = process.argv.slice(2);
const url = new URL(gameUrl(args[0]?.startsWith('http') ? args.shift() : undefined));
url.searchParams.set('autostart', 'normal');
url.searchParams.set('nofog', '');

let failed = 0;
const check = (name, ok, got) => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(got)}`}`);
};

/** A quiet match: a real army, plenty of minerals, and nobody who attacks. */
const prepare = () => {
  const g = window.game;
  for (let i = 0; i < 20 * 25; i++) { for (const a of g.ais) a.update(g.world); g.world.step(); }
  g.ais.length = 0;
  for (const u of g.world.units) if (u.alive && u.owner !== 0) g.world.killUnit(u, -1);
  for (const s of g.world.structures) if (s.owner !== 0) s.makesUnits = false;
  g.world.players[0].minerals = 50000;
  g.world.events.length = 0;
  // where things are on the screen
  window.at = (x, y) => [g.cam.sx(x), g.cam.sy(y)];
  window.unit = (type) => g.world.units.find((u) => u.alive && u.owner === 0 && u.type === type && u.inside < 0);
  window.home = g.world.structures.find((s) => s.alive && s.owner === 0 && s.type === 0);
};

const state = () => {
  const g = window.game;
  const w = g.world;
  const lead = w.units[[...g.selection][0]];
  return {
    mode: g.input.mode.kind, army: g.selectedArmy().length, builders: g.selectedBuilders().length, bunkers: g.selectedBunkers().length,
    paused: g.paused, muted: g.audio.muted, x: g.cam.x, y: g.cam.y, zoom: g.cam.zoom, upgrades: g.hud.upgradesOpen,
    bar: document.getElementById('modebar').className !== 'hidden', aiming: [...document.querySelectorAll('.cmd.aiming')].map((e) => e.dataset.key).join(''),
    order: lead?.order, stops: lead ? lead.path.length : 0, // after the one they are walking to
    goal: lead ? [lead.goalX, lead.goalY] : null, notice: document.getElementById('notices').textContent,
  };
};

const PARTS = {
  async orders({ page, press, st, click }) {
    await press('1'); await press('m');
    let s = await st();
    check('M starts a move, its button stays lit and the bar explains it', s.mode === 'move' && s.aiming === 'M' && s.bar, s);
    const [hx, hy] = await page.evaluate(() => [window.home.x, window.home.y]);
    await click(hx + 12, hy - 10); s = await st();
    check('a left-click sends the army to that spot and ends the order', s.mode === 'normal' && s.order === 1 && Math.hypot(s.goal[0] - hx - 12, s.goal[1] - hy + 10) < 1 && !s.aiming, s);

    await press('s'); await press('a'); await page.keyboard.down('Shift');
    for (const [dx, dy] of [[22, -12], [30, -16], [34, -4]]) await click(hx + dx, hy + dy);
    s = await st(); check('Shift keeps the order going for more stops', s.mode === 'attack' && s.order === 2 && s.stops === 2, s);
    await page.keyboard.up('Shift'); await page.waitForTimeout(70); s = await st();
    check('letting go of Shift ends it, so the next click selects again', s.mode === 'normal' && s.stops === 2, s);
    const orders = await page.evaluate(() => [...window.game.selection].map((id) => window.game.world.units[id].path.length).filter((n) => n === 2).length);
    await page.mouse.click(300, 90); s = await page.evaluate(() => window.game.world.units.filter((u) => u.alive && u.owner === 0 && u.path.length === 2).length);
    check('and that click leaves the plan alone', s === orders && orders > 0, [s, orders]);

    await press('1'); await press('a'); await press('3'); s = await st();
    check('selecting something else drops the waiting order', s.mode === 'normal' && s.builders === 1, s);
    await press('1'); await press('a'); await press('s'); s = await st();
    check('another order replaces the waiting one', s.mode === 'normal' && s.order === 0, s);
    await press('p'); await page.mouse.click(700, 200, { button: 'right' }); s = await st();
    check('a right-click only cancels', s.mode === 'normal' && s.order === 0, s);
    await press('m'); await page.mouse.click(700, 200, { button: 'right' }); await page.waitForTimeout(70); s = await st();
    check('but after M it still moves there', s.mode === 'normal' && s.order === 1, s);

    await press('2'); await press('y'); s = await st();
    check('Y starts a rally point', s.mode === 'rally' && s.aiming === 'Y', s);
    await click(hx + 20, hy - 6);
    s = await page.evaluate(() => [window.game.input.mode.kind, window.home.rallyX - window.home.x, window.home.rallyY - window.home.y]);
    check('a left-click sets it', s[0] === 'normal' && Math.abs(s[1] - 20) < 1 && Math.abs(s[2] + 6) < 1, s);
    await press('y');
    const [mx, my] = await page.evaluate(() => { const r = document.getElementById('minimap').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    const before = await st(); await page.mouse.click(mx, my); await page.waitForTimeout(60); s = await st();
    const r = await page.evaluate(() => [window.home.rallyX, window.home.rallyY]);
    check('also on the minimap, without moving the camera', Math.hypot(r[0] - 100, r[1] - 100) < 2 && s.x === before.x, [r, s]);
    await page.mouse.move(640, 250);

    await press('3'); await press('r'); await click(hx + 22, hy - 14); s = await st();
    check('repair on bare ground says what to click and waits', s.mode === 'repair' && /damaged/.test(s.notice), s);
    await page.evaluate(() => { window.home.hp -= 5000; });
    await click(hx, hy); s = await st();
    check('and works on a damaged building', s.mode === 'normal' && s.order === await page.evaluate(() => window.unit(5).order) && (await page.evaluate(() => window.unit(5).order)) !== 0, s);
    await press('z'); s = await st();
    check('Z lights the Bunker button while it waits for a place', s.mode === 'build' && s.aiming === 'Z', s);
    await page.evaluate(() => { const g = window.game; g.world.killUnit(window.unit(5), -1); });
    await page.waitForTimeout(250); s = await st();
    check('the order ends when its Builder dies', s.mode === 'normal' && !s.bar, s);

    s = await st(); await press('u'); let t = await st(); check('U mutes', t.muted !== s.muted, t); await press('u');
    await press('4'); await press('1'); await press('Escape'); await press('Escape');
    await page.keyboard.down('Shift'); await page.keyboard.up('Shift'); s = await st(); check('Shift alone changes nothing', s.mode === 'normal' && !s.paused, s);

    // tabs
    await page.evaluate(() => { const g = window.game; g.cam.x = 150; g.cam.y = 40; });
    const tab = '[data-tab="1"]';
    await page.waitForTimeout(400); // or this counts as pressing 1 twice
    await page.click(tab); s = await st(); check('a click on a tab selects its group', s.army > 0 && s.x === 150, s);
    await page.waitForTimeout(500);
    await page.click(tab); await page.click(tab); s = await st(); check('a double-click on it jumps there', s.x !== 150, s);
  },

  async signals({ page, press, st }) {
    const last = () => page.evaluate(() => { const s = window.game.world.signals.at(-1); return s && { ...s, n: window.game.world.signals.length, shown: window.game.signals.list.length }; });
    const alt = async (sx, sy, drag) => {
      await page.mouse.move(sx, sy); await page.keyboard.down('Alt'); await page.mouse.down();
      if (drag) { await page.waitForTimeout(250); await page.mouse.move(sx + drag[0], sy + drag[1], { steps: 3 }); }
      const wheel = await page.evaluate(() => !document.getElementById('signal-wheel').hidden);
      await page.mouse.up(); await page.keyboard.up('Alt'); await page.waitForTimeout(120);
      return { ...(await last()), wheel };
    };
    const foe = await page.evaluate(() => {
      const g = window.game, w = g.world;
      const s = w.structures.find((q) => q.alive && q.type === 0 && !w.allied(q.owner, 0));
      for (let i = 0; i < 6; i++) w.spawnUnit(0, 0, s.x - 14, s.y + i * 2).hold = true; // sees it
      g.cam.look(s.x, s.y);
      return { x: s.x, y: s.y, id: s.id };
    });
    await page.waitForTimeout(300);
    const at = (x, y) => page.evaluate(([a, b]) => window.at(a, b), [x, y]);
    let s = await alt(...(await at(foe.x, foe.y)));
    check('Alt and a click on an enemy bunker says attack, without a menu', s.kind === 'attack' && s.struct === foe.id && !s.wheel && s.shown > 0, s);
    check('and selects nothing', (await st()).army === 0, await st());
    s = await alt(640, 250, [-70, 4]);
    check('holding it and dragging left says defend', s.kind === 'defend' && s.wheel, s);
    await page.waitForTimeout(6000); // at most four in eight seconds of the match
    const [mx, my] = await page.evaluate(() => { const g = window.game; const r = document.getElementById('minimap').getBoundingClientRect(); return [r.x + (window.home.x / 200) * r.width, r.y + (window.home.y / 200) * r.height]; });
    const before = await st();
    s = await alt(mx, my);
    check('on your own bunker on the minimap it says defend, and the camera stays', s.kind === 'defend' && s.struct === await page.evaluate(() => window.home.id) && (await st()).x === before.x, s);
    await page.click('#signals [data-signal="attack"]'); let t = await st();
    check('the button waits for a spot', t.mode === 'signal' && t.bar, t);
    await page.mouse.click(...(await at(foe.x + 6, foe.y))); await page.waitForTimeout(120); s = await last(); t = await st();
    check('and one click gives the signal', s.kind === 'attack' && s.struct === foe.id && t.mode === 'normal', [s, t]);
    await page.waitForTimeout(3000);
    await press('Alt+g'); t = await st(); check('Alt+G waits for a spot too', t.mode === 'signal', t);
    await press('Escape'); t = await st(); check('Esc drops it', t.mode === 'normal' && !t.paused, t);
    // out of sight: a badge at the edge, which jumps there
    await page.evaluate(() => { const g = window.game; g.cam.look(window.home.x, window.home.y); g.world.issue({ t: 'signal', player: 1, kind: 'look', x: 100, y: 100 }); });
    await page.waitForTimeout(400);
    const edge = await page.evaluate(() => window.game.signals.list.find((m) => m.from === 1)?.edge);
    if (edge) await page.mouse.click(edge.x, edge.y);
    await page.waitForTimeout(100);
    const mid = await page.evaluate(() => { const b = window.game.cam.visible(); return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; });
    check('a click on a badge at the edge of the screen goes there', !!edge && Math.hypot(mid[0] - 100, mid[1] - 100) < 3, [edge, mid]);
    await page.evaluate(() => { const w = window.game.world; for (const p of w.players) if (p.id && w.allied(p.id, 0)) p.alive = false; });
    await page.waitForTimeout(250);
    check('without a partner the buttons are gone', await page.evaluate(() => getComputedStyle(document.getElementById('signals')).display === 'none'), null);
  },

  async camera({ page, press, st }) {
    const mid = [640, 250];
    const under = (x, y) => page.evaluate(([a, b]) => [window.game.cam.wx(a), window.game.cam.wy(b)], [x, y]);
    const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const go = (x, y, zoom = 14) => page.evaluate(([a, b, z]) => { const { cam } = window.game; cam.zoom = z; cam.look(a, b); }, [x, y, zoom]);
    const settle = () => page.waitForTimeout(450);

    await go(100, 100);
    await page.mouse.move(820, 180);
    let p = await under(820, 180);
    await page.evaluate(() => { window.zooms = []; const t = () => { window.zooms.push(window.game.cam.zoom); if (window.zooms.length < 40) requestAnimationFrame(t); }; requestAnimationFrame(t); });
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
    await settle();
    let s = await st();
    const zooms = await page.evaluate(() => window.zooms);
    check('three notches of the wheel zoom in three steps', Math.abs(s.zoom - 14 * 1.15 ** 3) < 1e-6, s);
    check('in many small steps, not a jump', new Set(zooms).size > 6 && zooms.every((z, i) => !i || z >= zooms[i - 1]), zooms);
    check('and the place under the mouse stays there', far(p, await under(820, 180)) < 0.01, [p, await under(820, 180)]);
    await go(100, 100);
    for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 4);
    await settle(); s = await st();
    check('a swipe on a trackpad zooms a little instead of all the way', Math.abs(s.zoom - 14 * 1.15 ** -1.6) < 0.01, s.zoom);
    await go(100, 100);
    await page.mouse.move(1050, 600); await page.mouse.wheel(0, 100); await settle(); s = await st();
    check('the wheel also works over the console', s.zoom < 13, s.zoom);
    await go(100, 100); await page.keyboard.down('Control'); await page.mouse.move(...mid); await page.mouse.wheel(0, -100); await page.keyboard.up('Control'); await settle(); s = await st();
    check('Ctrl and the wheel zoom the map, not the page', s.zoom > 15 && await page.evaluate(() => window.visualViewport.scale === 1), s.zoom);
    await go(100, 100); await page.keyboard.down('PageDown'); await page.waitForTimeout(300); await page.keyboard.up('PageDown'); await settle(); s = await st();
    check('Page Down zooms out', s.zoom < 12 && s.zoom > 6, s.zoom);

    await go(100, 100);
    await page.mouse.move(700, 300); p = await under(700, 300);
    await page.mouse.down({ button: 'middle' }); await page.mouse.move(560, 200, { steps: 6 });
    s = await page.evaluate(() => document.getElementById('game').style.cursor);
    check('the middle button holds the ground', far(p, await under(560, 200)) < 0.01 && s === 'grabbing', [p, await under(560, 200), s]);
    await page.mouse.up({ button: 'middle' }); p = await st(); await page.mouse.move(700, 300); s = await st();
    check('until it is let go', s.x === p.x && s.y === p.y && await page.evaluate(() => document.getElementById('game').style.cursor === 'default'), s);

    await go(100, 100); await page.waitForTimeout(100); p = await st();
    await page.mouse.move(640, 2); await page.waitForTimeout(300); s = await st();
    check('the top edge scrolls up', s.y < p.y - 5 && s.x === p.x, [p.y, s.y]);
    await page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseleave', { clientX: 640, clientY: -4 })));
    p = await st(); await page.waitForTimeout(1100); s = await st(); await page.waitForTimeout(200); const t = await st();
    check('leaving the window there rolls on a little, then stops', p.y - s.y > 8 && p.y - s.y < 60 && t.y === s.y, [p.y, s.y, t.y]);
    await page.mouse.move(...mid);

    for (const k of ['ArrowLeft', 'ArrowDown']) await page.keyboard.down(k);
    await page.waitForTimeout(2200);
    for (const k of ['ArrowLeft', 'ArrowDown']) await page.keyboard.up(k);
    const v = await page.evaluate(() => window.game.cam.visible());
    check('the board cannot be scrolled off the screen', -v.x0 / (v.x1 - v.x0) < 0.21 && v.x0 < 0 && (v.y1 - 200) / (v.y1 - v.y0) < 0.21 && v.y1 > 200, v);

    const mm = await page.evaluate(() => { const r = document.getElementById('minimap').getBoundingClientRect(); return [r.x + r.width * 0.6, r.y + r.height * 0.4]; });
    await page.mouse.click(...mm); await page.waitForTimeout(60);
    const see = await page.evaluate(() => { const b = window.game.cam.visible(); return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; });
    check('a click on the minimap puts that place in the middle of what is visible', far(see, [120, 80]) < 1.5, see);
    await page.mouse.move(...mid);
    await press('2'); await page.keyboard.press('2'); await page.waitForTimeout(60);
    s = await page.evaluate(() => [window.game.cam.sy(window.home.y), window.game.cam.h - window.game.cam.covered]);
    check('jumping to a bunker near the edge keeps it clear of the console', s[0] < s[1] - 40, s);

    // the same ground whatever the size of the window
    const seen = [];
    for (const [width, height] of [[1280, 720], [1920, 1080], [2560, 1440]]) {
      await page.setViewportSize({ width, height }); await page.waitForTimeout(150);
      seen.push(await page.evaluate(() => { const g = window.game; g.resetCamera(); const b = g.cam.bounds(); return b.x1 - b.x0; }));
    }
    check('bigger windows start with the same view, larger', Math.max(...seen) - Math.min(...seen) < 1, seen);
  },

  async speed({ page, st }) {
    // The screen has to answer in the first frame after the event, whatever the frame rate. `want` is what it should show.
    await page.evaluate(() => {
      const L = (window.L = { want: null, event: 0, frames: 0, done: null });
      for (const t of ['keydown', 'mousedown']) window.addEventListener(t, (e) => { if (!L.want) return; L.event = e.timeStamp; L.frames = 0; }, true);
      const tick = () => { // runs after the game's own frame, which was asked for first
        requestAnimationFrame(tick);
        if (!L.want || !L.event || L.done) return;
        L.frames++;
        if (L.want()) L.done = { frames: L.frames, ms: performance.now() - L.event };
      };
      requestAnimationFrame(tick);
    });
    const run = async (name, prep, act, want) => {
      const all = [];
      for (let i = 0; i < 12; i++) {
        await page.evaluate(prep);
        await page.waitForTimeout(150 + (i * 37) % 90);
        await page.evaluate((f) => Object.assign(window.L, { want: new Function(`return ${f}`), event: 0, done: null }), want);
        await act();
        await page.waitForTimeout(150);
        all.push(await page.evaluate(() => { const { done } = window.L; window.L.want = null; return done; }));
      }
      const ms = all.filter(Boolean).map((d) => d.ms).sort((a, b) => a - b);
      check(`${name}: answers in the next frame (${ms[ms.length >> 1]?.toFixed(0)} ms, worst ${ms[ms.length - 1]?.toFixed(0)} ms)`, all.every((d) => d?.frames === 1), all.map((d) => d?.frames ?? 'never').join(' '));
    };
    const none = 'window.game.clearSelection(); if (window.game.hud.upgradesOpen) window.game.hud.toggleUpgrades()';
    await run('1 shows the army', none, () => page.keyboard.press('1'), 'document.getElementById("cmdcard").dataset.view === "army" && document.querySelector("[data-tab=\\"1\\"]").classList.contains("on")');
    await run('4 shows the upgrades', none, () => page.keyboard.press('4'), 'document.getElementById("cmdcard").dataset.view === "upgrades"');
    await run('A lights the Attack button', 'window.game.selectArmy()', () => page.keyboard.press('a'), 'document.querySelector(".cmd.aiming")?.dataset.key === "A"');
    await run('H presses the Hold button', 'window.game.selectArmy()', () => page.keyboard.press('h'), 'document.querySelector(".cmd.pressed")?.dataset.key === "H"');
    await page.waitForTimeout(250);
    check('and lets it go again', await page.evaluate(() => !document.querySelector('.pressed')), await st());
    await run('a refused upgrade shakes', `${none}; window.game.hud.toggleUpgrades(); window.game.world.players[0].minerals = 0`, () => page.keyboard.press('w'), 'document.querySelector(".cmd.flash-bad")?.dataset.key === "W"');
    await page.evaluate(() => { window.game.world.players[0].minerals = 50000; });
  },
};

(async () => {
  const browser = await chromium.launch();
  const names = args.length ? args : Object.keys(PARTS);
  const run = async (name) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(url.href);
    await page.waitForFunction(() => window.game?.playing && window.game.view.ready, null, { timeout: 60000 });
    await page.mouse.move(640, 250);
    await page.evaluate(prepare);
    await page.waitForTimeout(200);
    const st = () => page.evaluate(state);
    const press = async (key) => { await page.keyboard.press(key); await page.waitForTimeout(70); };
    const click = async (x, y, options) => { const [sx, sy] = await page.evaluate(([a, b]) => window.at(a, b), [x, y]); await page.mouse.click(sx, sy, options); await page.waitForTimeout(70); };
    await PARTS[name]({ page, st, press, click });
    check(`${name}: no errors`, !errors.length, errors);
    await page.close();
  };
  for (const name of names) await run(name);
  console.log(failed ? `${failed} failed` : 'all passed');
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
