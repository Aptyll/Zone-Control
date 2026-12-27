// Plays with real mouse and key events and checks what every control does, and how fast the screen answers.
// Usage: NODE_PATH=$(npm root -g) node tools/controls-e2e.cjs [url] [part ...]
//   The parts are listed under PARTS. Without one, all of them run. Add ?renderer=three or ?renderer=2d to the url to pick the look.
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');

const args = process.argv.slice(2);
const url = new URL(gameUrl(args[0]?.startsWith('http') ? args.shift() : undefined));
url.searchParams.set('autostart', 'normal');
url.searchParams.set('nofog', '');
if (!url.searchParams.has('quality')) url.searchParams.set('quality', 'high'); // or a busy computer brings up a message about it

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
  g.resetCamera();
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
    bar: !document.getElementById('modebar').classList.contains('hidden'), aiming: [...document.querySelectorAll('.cmd.aiming')].map((e) => e.dataset.key).join(''),
    order: lead?.order, stops: lead ? lead.path.length : 0, // after the one they are walking to
    goal: lead ? [lead.goalX, lead.goalY] : null, notice: document.getElementById('answer').textContent,
  };
};

const PARTS = {
  async orders({ page, st, press: hit, click: tap }) {
    // the match stands still and takes one step after everything we do, so nobody arrives while we look
    await page.evaluate(() => { window.game.speed = 0; });
    const step = () => page.evaluate(() => window.game.world.step());
    const press = async (key) => { await hit(key); await step(); };
    const click = async (...at) => { await tap(...at); await step(); };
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
    await press('p'); await page.mouse.click(700, 200, { button: 'right' }); await step(); s = await st();
    check('a right-click only cancels', s.mode === 'normal' && s.order === 0, s);
    await press('m'); await click(hx + 36, hy - 12, { button: 'right' }); s = await st();
    check('but after M it still moves there', s.mode === 'normal' && s.order === 1, s);

    await press('2'); await press('y'); s = await st();
    check('Y starts a rally point', s.mode === 'rally' && s.aiming === 'Y', s);
    await click(hx + 20, hy - 6);
    s = await page.evaluate(() => [window.game.input.mode.kind, window.home.rally[0]?.x - window.home.x, window.home.rally[0]?.y - window.home.y]);
    check('a left-click sets it', s[0] === 'normal' && Math.abs(s[1] - 20) < 1 && Math.abs(s[2] + 6) < 1, s);
    await press('y');
    const [mx, my] = await page.evaluate(() => { const r = document.getElementById('minimap').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    const before = await st(); await page.mouse.click(mx, my); await step(); await page.waitForTimeout(60); s = await st();
    const r = await page.evaluate(() => [window.home.rally[0]?.x, window.home.rally[0]?.y]);
    check('also on the minimap, without moving the camera', Math.hypot(r[0] - 100, r[1] - 100) < 2 && s.x === before.x, [r, s]);
    const led = () => page.evaluate(() => window.home.rally.map((q) => q.leader?.unit ?? -1));
    const who = await page.evaluate(() => { const u = window.unit(0); Object.assign(u, { x: window.home.x + 18, y: window.home.y - 14 }); return u.id; });
    await step(); await press('2');
    const [ux, uy] = await page.evaluate((id) => [window.game.world.units[id].x, window.game.world.units[id].y], who);
    await click(ux, uy, { button: 'right' }); s = await led();
    check('a right-click on a soldier makes new ones follow it', s.length === 1 && s[0] === who, [s, who]);
    await page.keyboard.down('Shift'); await click(ux + 9, uy, { button: 'right' }); await page.keyboard.up('Shift'); s = await led();
    check('and Shift adds a stop on the ground', s.length === 2 && s[0] === who && s[1] === -1, s);
    await click(ux + 9, uy, { button: 'right' }); s = await led();
    check('next to it the ground is meant', s.length === 1 && s[0] === -1, s);

    // the picture of the minimap around one place, before an order there and in the frames after it
    const mark = async (key, options) => {
      const look = () => page.evaluate(() => { const c = document.getElementById('minimap'); const k = c.width / 220; return [...c.getContext('2d').getImageData(130 * k, 50 * k, 40 * k, 40 * k).data]; });
      await press('1'); if (key) await press(key);
      const [x, y] = await page.evaluate(() => { const r = document.getElementById('minimap').getBoundingClientRect(); return [r.x + (r.width * 150) / 220, r.y + (r.height * 70) / 220]; });
      const old = await look(); await page.mouse.click(x, y, options);
      await page.evaluate(() => { const e = window.game.effects; e.update = () => { for (const m of e.markers) m.t = 0.3; }; }); // it would be gone too soon
      await page.waitForTimeout(150); const now = await look();
      await page.evaluate(() => { delete window.game.effects.update; });
      let red = 0; let green = 0;
      for (let i = 0; i < now.length; i += 4) if (Math.abs(now[i] - old[i]) + Math.abs(now[i + 1] - old[i + 1]) > 80) { if (now[i] > now[i + 1] + 40) red++; if (now[i + 1] > now[i] + 40) green++; }
      await page.waitForTimeout(700);
      return { red, green };
    };
    let m = await mark('', { button: 'right' });
    check('an order on the minimap leaves its green mark there', m.green > 20 && !m.red, m);
    m = await mark('a'); check('and an attack its red one', m.red > 20 && !m.green, m);
    await page.mouse.move(640, 250);

    await press('3'); await press('r'); await click(hx + 22, hy - 14); s = await st();
    check('repair on bare ground says what to click and waits', s.mode === 'repair' && /damaged/.test(s.notice), s);
    await page.evaluate(() => { window.home.hp -= 5000; });
    await click(hx, hy); s = await st();
    check('and works on a damaged building', s.mode === 'normal' && s.order === await page.evaluate(() => window.unit(5).order) && (await page.evaluate(() => window.unit(5).order)) !== 0, s);
    await press('z'); s = await st();
    check('Z lights the Bunker button while it waits for a place', s.mode === 'build' && s.aiming === 'Z', s);
    await page.evaluate(() => { const g = window.game; g.world.killUnit(window.unit(5), -1); g.speed = 1; });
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
    await page.dblclick(tab); s = await st(); check('a double-click on it jumps there', s.x !== 150, s);
  },

  async queue({ page, press, click }) {
    // three Troopers, a Howitzer, two enemies out of reach and the Builder. The match stands still, so plans can be read in peace
    const ids = await page.evaluate(() => {
      const g = window.game; const w = g.world;
      for (const u of w.units) if (u.alive && u.type !== 5) w.killUnit(u, -1);
      const put = (o, t, x, y) => w.spawnUnit(o, t, x, y).id;
      const builder = window.unit(5);
      w.cancelBuilderTask(builder); Object.assign(builder, { x: 56, y: 92, px: 56, py: 92 });
      const all = { men: [put(0, 0, 60, 80), put(0, 0, 63, 80), put(0, 0, 66, 80)], gun: put(0, 4, 56, 84), foes: [put(2, 0, 88, 72), put(2, 0, 96, 82)], builder: builder.id };
      w.events.length = 0;
      g.speed = 0; g.cam.zoom = 13; g.cam.look(76, 80); g.clearSelection();
      return all;
    });
    const { men, gun, foes, builder } = ids;
    const tick = () => page.evaluate(() => window.game.world.step());
    /** Lets the match go on for a moment, so that the game can say what it has to say. */
    const live = async () => {
      await page.evaluate(() => new Promise((done) => {
        const g = window.game; const until = g.world.tick + 2;
        const look = () => { if (g.world.tick < until) return requestAnimationFrame(look); g.speed = 0; done(); };
        g.speed = 1; look();
      }));
      await page.waitForTimeout(70);
    };
    const hush = () => page.evaluate(() => { document.getElementById('answer').textContent = ''; });
    const pick = (list) => page.evaluate((l) => { const g = window.game; g.clearSelection(); for (const id of l) g.selection.add(id); g.hud.redraw(); }, list);
    const plan = (id) => page.evaluate((i) => { const u = window.game.world.units[i]; return { now: u.order, then: u.path.map((s) => s.t).join(' '), sites: window.game.world.plannedBy(u).length, minerals: window.game.world.players[0].minerals, mode: window.game.input.mode.kind, notice: document.getElementById('answer').textContent }; }, id);
    const where = (id) => page.evaluate((i) => { const u = window.game.world.units[i]; return [u.x, u.y]; }, id);
    const right = { button: 'right' };
    const shift = async (what) => { await page.keyboard.down('Shift'); await what(); await page.keyboard.up('Shift'); await page.waitForTimeout(70); };
    /** How much of the red and green of a plan is on the board. */
    const drawn = () => page.evaluate(() => {
      const c = document.getElementById('game'); const d = c.getContext('2d').getImageData(0, 0, c.width, Math.round(c.height * 0.7)).data;
      let red = 0; let green = 0;
      for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 90) continue; if (d[i] > 150 && d[i + 1] < 110 && d[i + 2] < 110) red++; if (d[i + 1] > 150 && d[i] < 140 && d[i + 2] < 170) green++; }
      return { red, green };
    });

    await pick(men); await click(74, 76, right); await tick();
    await shift(async () => { await click(...await where(foes[0]), right); await click(...await where(foes[1]), right); await click(84, 92, right); });
    await tick(); let s = await plan(men[0]);
    check('with Shift, attacks and moves wait for their turn', s.now === 1 && s.then === 'attack attack go', s);
    await page.mouse.move(640, 60); await page.waitForTimeout(700); const without = await drawn();
    await page.keyboard.down('Shift'); await page.waitForTimeout(70); const withShift = await drawn(); await page.keyboard.up('Shift'); await page.waitForTimeout(70); const after = await drawn();
    check('the way is drawn while Shift is down, in red to an attack and in green to a move', withShift.red > without.red + 150 && withShift.green > without.green + 80, [without, withShift]);
    check('and gone without it', Math.abs(after.red - without.red) < 40 && Math.abs(after.green - without.green) < 40, [without, after]);
    await press('Shift+H'); await tick(); s = await plan(men[1]);
    check('Hold waits too', s.now === 1 && s.then.endsWith('go hold'), s);
    await shift(() => click(70, 90, right)); await live(); s = await plan(men[1]);
    check('and nothing comes after it, which the game says', s.then.endsWith('go hold') && /Nothing can come after it/.test(s.notice), s);
    await press('a'); await shift(async () => { await click(72, 88); await click(80, 90); }); s = await plan(men[0]);
    check('A waits for more targets with Shift, and ends with it', s.mode === 'normal', s);
    await click(70, 74, right); await tick(); s = await plan(men[0]);
    check('an order without Shift replaces the plan', s.now === 1 && s.then === '', s);

    await pick([gun]); await click(66, 72, right); await tick(); await press('Shift+D'); await tick(); s = await plan(gun);
    check('a Howitzer can be told to dig in when it gets there', s.now === 1 && s.then === 'deploy', s);

    // buildings: four free places near the Builder
    const cost = 125; // of a sensor tower
    const sites = await page.evaluate(() => {
      const w = window.game.world; const list = [];
      w.players[0].minerals = 600;
      for (let y = 88; y < 100; y += 4) for (let x = 62; x < 90; x += 5) if (!w.placementError(0, 3, x, y)) list.push([x, y]);
      return list;
    });
    await hush(); await pick([builder]); await press('c');
    await shift(async () => { await click(...sites[0]); await click(...sites[1]); await click(...sites[1]); await click(...sites[2]); });
    s = await plan(builder);
    check('Shift plans several buildings with one Builder', s.sites === 3 && s.now === 5 && s.minerals === 600 - 3 * cost && s.mode === 'normal', s);
    await live(); s = await plan(builder);
    check('a place that is already planned is refused, and the game says why', s.sites === 3 && s.notice.length > 5, s);
    await page.evaluate(() => { window.home.hp -= 5000; });
    await page.evaluate(() => window.game.cam.look(window.home.x, window.home.y)); await page.waitForTimeout(60);
    await press('r'); const hx = await page.evaluate(() => [window.home.x, window.home.y]);
    await shift(() => click(...hx)); await tick(); s = await plan(builder);
    check('and a repair after them', s.then === 'build build repair', s);
    await page.evaluate(() => { const g = window.game; g.cam.zoom = 13; g.cam.look(76, 88); }); await page.waitForTimeout(60);
    await hush(); await page.evaluate(() => { window.game.world.players[0].minerals = 0; }); await press('c'); s = await plan(builder);
    check('the money of a building that is not placed yet counts, so it can be moved', s.mode === 'build', s);
    await click(...sites[3]); s = await plan(builder);
    check('one click without Shift replaces all of it and gives the money back', s.sites === 1 && s.then === '' && s.minerals === 3 * cost - cost, s);
    check('and the game says how to have both', /Shift \+ click/.test(s.notice), s);
    await hush(); await page.evaluate((i) => { const { world } = window.game; for (let n = 0; n < 400 && world.units[i].buildSite < 0; n++) world.step(); }, builder);
    await click(60, 98, right); s = await plan(builder);
    check('a Builder called off its work says how to go on', /is not finished/.test(s.notice), s);

    // planning far away
    await page.mouse.move(640, 250); const zoom = await page.evaluate(() => window.game.cam.zoom);
    await page.keyboard.down('Shift'); await page.mouse.wheel(100, 0); await page.waitForTimeout(450); await page.keyboard.up('Shift');
    s = await page.evaluate(() => window.game.cam.zoom); check('the wheel still zooms while Shift is down', s < zoom - 0.5, [zoom, s]);
  },

  async place({ page, press, click }) {
    // a free tile near home, all of it on the screen
    const [x, y] = await page.evaluate(() => {
      const g = window.game; const w = g.world; const T = 25;
      w.fog.explored[0].fill(1); g.speed = 0;
      const free = [];
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if (!w.placementError(0, 0, i * T + 12.75, j * T + 12.75)) free.push([i * T, j * T]);
      const far = ([a, b]) => Math.hypot(a + T / 2 - window.home.x, b + T / 2 - window.home.y);
      const [tile] = free.sort((a, b) => far(a) - far(b));
      g.cam.zoom = 14; g.cam.look(tile[0] + T / 2, tile[1] + T / 2);
      return tile;
    });
    const hover = async (dx, dy) => {
      const to = await page.evaluate(([a, b]) => window.at(a, b), [x + dx, y + dy]);
      await page.mouse.move(...to); await page.waitForTimeout(40);
      return page.evaluate(() => { const g = window.game; const { x, y, err } = g.placement(0, ...g.input.mouseWorld()); return { x, y, err, mouse: g.input.mouseWorld() }; });
    };
    // the mouse is on the bunker, or past it at the edge of the map, where a bunker stands one step back
    const inside = (p) => !p.err && Math.floor(p.x / 25) * 25 === x && Math.floor(p.y / 25) * 25 === y && Math.max(Math.abs(p.x - p.mouse[0]), Math.abs(p.y - p.mouse[1])) <= 5.25;
    await press('3'); await press('z');
    const spots = [];
    for (const [dx, dy] of [[0.4, 0.4], [24.6, 0.4], [24.6, 24.6], [0.4, 24.6], [12, 0.4], [12.5, 12.5]]) spots.push(await hover(dx, dy));
    check('a bunker fits wherever the mouse is on a free tile, and stays under the mouse', spots.every(inside), spots);
    // how many see-through buildings the 3D look shows; the 2D one has no such thing to ask
    const ghosts = () => page.evaluate(() => { const l = window.game.view.map?.ghosts?.[0]; return l ? l.mesh.count : null; });
    const n = await ghosts();
    if (n !== null) {
      await page.mouse.move(640, 700); await page.waitForTimeout(60);
      check('the building itself stands there, and only while the mouse is on the board', n === 1 && await ghosts() === 0, n);
    }
    const want = await hover(24.6, 24.6);
    await click(x + 24.6, y + 24.6);
    const s = await page.evaluate(() => {
      const g = window.game; const b = g.world.units[g.selectedBuilders()[0]];
      return { mode: g.input.mode.kind, site: g.world.plannedBy(b).map((p) => [p.x, p.y]) };
    });
    if (n !== null) check('and it stays there until the Builder comes', await ghosts() === 1, await ghosts());
    check('a click builds exactly where the preview stood', s.mode === 'normal' && s.site.length === 1 && s.site[0][0] === want.x && s.site[0][1] === want.y, [want, s]);
    await page.evaluate(() => { const g = window.game; g.cam.look(window.home.x, window.home.y); }); await press('z');
    const on = await page.evaluate(() => { const { x, y } = window.home; return window.at(x, y); });
    await page.evaluate(() => { window.game.speed = 1; });
    await page.mouse.move(...on); await page.waitForTimeout(40); await page.mouse.click(...on); await page.waitForTimeout(120);
    const no = await page.evaluate(() => { const g = window.game; return { mode: g.input.mode.kind, err: g.placement(0, ...g.input.mouseWorld()).err, ago: g.effects.refused, told: document.getElementById('answer').textContent }; });
    check('on another building it stays red and says why, and a click there shakes those words and does not say them again', no.mode === 'build' && /another building/.test(no.err) && no.ago < 0.5 && !no.told, no);
    // how red the picture is, pixel by pixel, in a small square around the mouse
    const red = async () => {
      const png = await page.screenshot({ clip: { x: on[0] - 20, y: on[1] - 20, width: 40, height: 40 } });
      return page.evaluate(async (data) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
        const c = new OffscreenCanvas(img.width, img.height).getContext('2d'); c.drawImage(img, 0, 0);
        const px = c.getImageData(0, 0, img.width, img.height).data;
        return Array.from({ length: px.length / 4 }, (_, i) => px[4 * i] - px[4 * i + 2]);
      }, png.toString('base64'));
    };
    const bar = () => page.evaluate(() => document.getElementById('modebar').textContent);
    await press('Escape'); const none = await red();
    await press('c'); const tower = await red(); const text = await bar();
    const share = tower.filter((v, i) => v > none[i] + 40).length / none.length;
    check('a small building does not disappear in the one that is in its way', share > 0.2, share);
    await press('b'); check('the bar offers Shift for several, but not for turrets', /Shift/.test(text) && /where it is green/.test(await bar()) && !/Shift/.test(await bar()), [text, await bar()]);
    await press('Escape');
    // a nuke that was ordered counts down everywhere until the Builder is there, and nobody can aim one that is gone
    const nuke = () => page.evaluate(() => {
      const g = window.game; const part = (q) => document.querySelector(q)?.textContent ?? '';
      return { key: part('[data-key="N"] em'), job: part('[data-stat="job"]'), mode: g.input.mode.kind, left: g.world.players[0].nukes, called: g.nukesCalled().length };
    });
    const { x: hx, y: hy } = await page.evaluate(() => {
      const g = window.game; const w = g.world; const b = w.units[g.selectedBuilders()[0]];
      w.players[0].nukes = 1; g.speed = 1; g.commandStop();
      const at = { x: b.x < 100 ? b.x + 70 : b.x - 70, y: b.y }; g.cam.look(at.x, at.y);
      return at;
    });
    const before = await nuke();
    await press('n'); await click(hx, hy); await page.waitForTimeout(150);
    const going = await nuke();
    await press('n');
    const again = await nuke();
    check('a nuke that was ordered says when it comes, and can still go somewhere else', before.key === 'ready' && /^in \d+s$/.test(going.key) && /^\d+sNuke$/.test(going.job) && going.called === 1 && again.mode === 'nuke', [before, going, again]);
    await page.evaluate(() => { window.game.speed = 8; });
    await page.waitForFunction(() => !window.game.world.players[0].nukes, null, { timeout: 15000 }); await page.waitForTimeout(150);
    const gone = await nuke();
    check('once it fell, nobody aims another one', gone.left === 0 && gone.called === 0 && gone.mode === 'normal' && gone.key === 'Upgrades', gone);
  },

  async groups({ page, press, quick }) {
    // two armies far apart, a second bunker far from home, everybody standing still
    const ids = await page.evaluate(() => {
      const g = window.game; const w = g.world;
      for (const u of w.units) if (u.alive && u.type !== 5) w.killUnit(u, -1);
      const far = w.addStructure(0, 0, 137.5, 62.5, true);
      const put = (n, x, y) => Array.from({ length: n }, (_, i) => w.spawnUnit(0, i % 4 ? 0 : 1, x + (i % 5) * 2, y + Math.floor(i / 5) * 2).id);
      const all = { big: put(15, 150, 150), small: put(5, 60, 90), home: window.home.id, far: far.id };
      w.events.length = 0;
      g.speed = 0; g.cam.look(100, 100); g.clearSelection();
      window.prevented = []; window.addEventListener('keydown', (e) => window.prevented.push([e.key, e.ctrlKey, e.defaultPrevented]));
      return all;
    });
    const pick = (list) => page.evaluate((l) => { const g = window.game; g.clearSelection(); for (const id of l) g.selection.add(id); }, list);
    const now = () => page.evaluate(() => {
      const g = window.game; const b = g.cam.visible(); const t = (n) => document.querySelector(`[data-tab="${n}"]`);
      return { sel: [...g.selection], structs: [...g.selStructs], x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, notice: document.getElementById('answer').textContent,
        army: g.world.units.filter((u) => u.alive && u.owner === 0 && u.type !== 5).length,
        tabs: [6, 7, 8, 9, 10].map((n) => (t(n).classList.contains('hidden') ? '' : t(n).textContent.trim() + (t(n).classList.contains('on') ? '*' : ''))).join('|') };
    });
    const same = (x, y) => x.length === y.length && [...x].sort().join() === [...y].sort().join();
    const near = (s, x, y) => Math.hypot(s.x - x, s.y - y) < 4;
    const pause = () => page.waitForTimeout(400); // or the next press counts as the second of two
    const { big, small, home, far } = ids;

    let s = await now(); check('no tab for a group that nobody made', s.tabs === '||||', s);
    await press('6'); s = await now(); check('an empty group says how to fill it', /Ctrl \+ 6/.test(s.notice), s);
    await pick(small); await press('Control+6'); s = await now();
    check('Ctrl + 6 makes a group, and its tab appears', s.tabs === '65*||||' && same(s.sel, small), s);
    check('the browser does not get that key', await page.evaluate(() => window.prevented.some(([k, ctrl, p]) => k === '6' && ctrl && p)), await page.evaluate(() => window.prevented));
    await pick(big.slice(0, 3)); await press('Control+8'); await press('Shift+6'); await pause(); await press('6'); s = await now();
    check('Shift + 6 adds to it, and 6 selects all of them', same(s.sel, [...small, ...big.slice(0, 3)]) && s.tabs === '68*||83||', s);
    const [tx, ty] = await page.evaluate(() => { const r = document.querySelector('[data-tab="8"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await pause(); await page.mouse.click(tx, ty); await page.waitForTimeout(70); s = await now();
    check('a click on the tab selects the group', same(s.sel, big.slice(0, 3)) && s.x > 90 && s.x < 110, s);
    await pause(); await page.mouse.click(tx, ty); await page.mouse.click(tx, ty); await page.waitForTimeout(70); s = await now();
    check('two quick ones also jump there', near(s, 152, 151), s);
    await press('9'); s = await now(); check('an empty group keeps the selection', same(s.sel, big.slice(0, 3)), s);
    await press('5'); s = await now(); check('so does 5 without a Howitzer', same(s.sel, big.slice(0, 3)) && /Howitzer/.test(s.notice), s);
    await press('Control+1'); s = await now(); check('Ctrl + 1 explains that 1 fills itself', same(s.sel, big.slice(0, 3)) && /fill themselves/.test(s.notice), s);
    await press('2'); await press('Shift+6'); s = await now(); check('buildings do not go into a group of soldiers', /cannot share/.test(s.notice) && s.tabs.startsWith('68|'), s);
    await press('Control+0'); s = await now(); check('but have groups of their own', s.tabs === '68||83||02*', s);
    await page.evaluate((l) => { const w = window.game.world; for (const id of l) w.killUnit(w.units[id], -1); window.game.speed = 1; }, big.slice(0, 3));
    await page.waitForTimeout(250); await page.evaluate(() => { window.game.speed = 0; }); s = await now();
    check('the dead leave their groups, and an empty tab goes away', s.tabs.startsWith('65||||'), s);

    // jumping
    const taps = async (key, times) => { await pause(); await quick(key, times); return now(); };
    s = await taps('1', 2); check('1 twice shows the bigger army, not the empty middle', near(s, 154, 153), s);
    s = await taps('1', 3); check('and once more the other one', near(s, 64, 90), s);
    s = await taps('1', 2); check('later it starts again with the bigger one', near(s, 154, 153), s);
    const armyTab = () => page.evaluate(() => { const r = document.querySelector('[data-tab="1"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await pick([]); await page.evaluate(() => window.game.cam.look(100, 100)); await pause();
    const low = await armyTab(); await page.mouse.click(...low); await page.waitForTimeout(150); await page.mouse.click(...low); await pause(); s = await now();
    const high = await armyTab();
    check('with nothing selected the tabs stand lower. The first press makes them rise, and a second one there still counts for the same tab', high[1] < low[1] - 40 && near(s, 154, 153) && s.sel.length === s.army, [low, high, s]);
    const away = () => page.evaluate(() => window.game.cam.look(100, 100));
    const face = async () => { const r = await page.evaluate(() => { const r = document.querySelector('#sel-body .portrait').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }); await page.mouse.click(...r); await page.waitForTimeout(70); return now(); };
    await pick(small); await away(); await press('Control+f'); s = await now(); check('Ctrl + F shows the selection', near(s, 64, 90) && same(s.sel, small), s);
    await away(); s = await face(); check('a click on one of several pictures keeps that kind', s.sel.length === 3 && near(s, 100, 100), s);
    s = await face(); check('and on the only one shows where they are', s.sel.length === 3 && near(s, 64, 90), s);
    await press('2'); await away(); s = await face(); check('with several bunkers it picks one', s.structs.length === 1 && near(s, 100, 100), s);
    const { x: bx, y: by } = await page.evaluate((id) => window.game.world.structures[id], s.structs[0]);
    s = await face(); check('and then shows it', near(s, bx, by) || Math.hypot(s.x - bx, s.y - by) < 25, s);
    const kind = () => page.evaluate(() => window.game.subgroup);
    await pick(small); const kinds = []; for (const k of ['Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) { await press(k); kinds.push(await kind()); }
    check('Tab goes through the kinds, and with Shift back', kinds.join() === '1,0,1,,0', kinds);
    await press('Tab');
    await page.evaluate((id) => { const w = window.game.world; w.structures[id].lastHitTick = w.tick; }, far);
    s = await taps('2', 2); check('2 twice shows the bunker under fire', near(s, 137.5, 62.5) && s.structs.includes(home), s);
    s = await taps('2', 3); check('then the next bunker', !near(s, 137.5, 62.5) && s.x < 60, s);
    await pause(); await page.waitForTimeout(1200); await press('6'); await press('Space'); s = await now(); check('Space shows the selection', near(s, 64, 90), s);
    await page.evaluate(() => window.game.clearSelection()); await page.waitForTimeout(1500);
    await press('Space'); s = await now(); check('and a bunker when nothing is selected', near(s, 137.5, 62.5), s);

    // other keys
    await page.evaluate(() => { window.game.hud.settings.open('keys'); });
    await page.click('[data-action="own1"]'); await page.keyboard.press('f'); await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    await pick(small); await press('Control+f'); await pick([]); await press('f'); s = await now();
    check('a group follows its key when that is changed', same(s.sel, small) && s.tabs.startsWith('F5*'), s);
    await page.evaluate(() => localStorage.clear());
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
    const low = await page.evaluate(() => { const g = window.game, { cam } = g; g.world.issue({ t: 'signal', player: 1, kind: 'look', x: cam.wx(cam.w / 2), y: cam.wy(cam.h - 230) }); return g.world.tick; });
    await page.waitForFunction((t) => window.game.world.signals.at(-1).tick >= t, low); await page.waitForTimeout(120);
    const beside = await page.evaluate(() => window.game.signals.list.at(-1));
    check('a spot right above the tabs is in plain sight, and its badge stands there', beside.from === 1 && beside.edge === null, beside);
    await page.evaluate(() => { const w = window.game.world; for (const p of w.players) if (p.id && w.allied(p.id, 0)) p.alive = false; });
    await page.waitForTimeout(250);
    check('without a partner the buttons are gone', await page.evaluate(() => getComputedStyle(document.getElementById('signals')).display === 'none'), null);
  },

  async partner({ page }) {
    const line = () => page.evaluate(() => { const g = window.game, m = document.querySelector('.mate'); return { shown: m.className, text: m.textContent, me: g.world.players[0].minerals, mate: g.world.players[1].minerals, tip: document.getElementById('tooltip').textContent }; });
    await page.waitForTimeout(300);
    let s = await line();
    check('the partner line is gone while there is nothing to say', s.shown === 'mate', s);
    await page.evaluate(() => {
      const w = window.game.world;
      for (let i = 0; i < 14; i++) w.spawnUnit(1, 0, 100 + (i % 5) * 2, 100 + Math.floor(i / 5) * 2).hold = true;
      for (let i = 0; i < 14; i++) Object.assign(w.spawnUnit(4, 0, 100 + (i % 5) * 2, 88 + Math.floor(i / 5) * 2), { hold: true, hp: 4000 });
    });
    await page.waitForTimeout(1200); s = await line();
    check('it says whom they fight', s.shown === 'mate on' && /^Aqua\d+Fighting \w+$/.test(s.text), s);
    await page.evaluate(() => { const { cam, signals } = window.game; signals.add({ from: 0, kind: 'attack', x: cam.wx(-0.6 * cam.w), y: cam.wy(-0.6 * cam.h) }, 0, null); });
    await page.waitForTimeout(150);
    const under = await page.evaluate(() => ({ badge: window.game.signals.list[0].edge.y - 19, line: document.querySelector('.mate.on').getBoundingClientRect().bottom }));
    check('a badge that waits in the corner hangs below that line', under.badge > under.line, under);
    const heard = () => page.evaluate(() => document.querySelector('.mate').className);
    await page.evaluate(() => window.game.signals.add({ from: 1, kind: 'attack', x: 100, y: 88 }, 0, null)); await page.waitForTimeout(200);
    const quiet = await heard();
    await page.evaluate(() => window.game.signals.clear()); await page.waitForTimeout(400);
    check('the line is silent while the partner says something on the board, and comes back', quiet === 'mate' && (await heard()) === 'mate on', [quiet, await heard()]);
    await page.hover('.mate'); await page.waitForTimeout(300); s = await line(); // the first tooltip waits a moment
    check('the mouse on it shows both partners side by side', /You.*Aqua.*Soldiers.*Minerals/.test(s.tip), s);
    await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(80);
    const mid = await page.evaluate(() => { const b = window.game.cam.visible(); return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; });
    check('a click on it goes there', Math.hypot(mid[0] - 104, mid[1] - 102) < 8, mid);
    const paid = await page.evaluate(() => {
      const g = window.game, w = g.world, foe = (type) => w.spawnUnit(4, type, 104, 96);
      g.effects.texts.length = 0;
      w.killUnit(foe(0), 1); w.killUnit(foe(4), 1); w.killUnit(foe(4), 2); // a soldier, a Howitzer, and one that an enemy earned
      w.killUnit(foe(4), 0);
      w.detonate(1, 104, 90);
      return new Promise((done) => setTimeout(() => done({ texts: g.effects.texts.map((t) => [t.who, t.text, t.color]), notice: document.getElementById('notices').textContent }), 120));
    });
    check('the team sees what a partner earned with a big kill, in their color and with their name, but not every soldier', JSON.stringify(paid.texts) === '[["Aqua","+750","#85e6ff"],["","+750","#38b6ff"]]', paid);
    check('and what their nuke earned', /Aqua's nuke hit\. \d+ kills, \+\d+ minerals/.test(paid.notice), paid);
    const falls = (id) => page.evaluate((p) => {
      const { world: w } = window.game;
      for (const s of w.structures) if (s.alive && s.owner === p && s.type === 0) w.damageStruct(s, 1e9, 0);
      return new Promise((done) => setTimeout(() => done([...document.querySelectorAll('.notice')].map((n) => n.innerText).join('|')), 250));
    }, id);
    const five = await falls(4);
    check('when an enemy is out, it says how many are left', /eliminated[\s\S]*5 enemies left/.test(five), five);
    const send = page.locator('[data-do="send"]');
    await page.keyboard.press('Escape');
    const early = await send.count();
    await page.keyboard.press('Escape');
    await page.evaluate(() => { Object.assign(window.game.world, { tick: 8 * 60 * 20 }).players.slice(0, 2).forEach((p, i) => { p.minerals = [600, 100][i]; }); });
    await page.keyboard.press('Escape');
    const row = [await send.textContent()];
    for (let i = 0; i < 3; i++) { await send.dispatchEvent('click'); row.push(await send.locator('small').textContent()); }
    check('the menu sends minerals from 8:00 on, and only what is there', early === 0 && row.join(' | ') === 'Send 250 minerals to AquaYou have 600, your partner 100 | You have 350, your partner 350 | You have 100, your partner 600 | You have 100, your partner 600', [early, row]);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    const said = await page.textContent('#notices');
    check('and the match itself only says so', /Sent 250 minerals to Aqua/.test(said) && !(await page.locator('#hud button:visible', { hasText: /send/i }).count()), said);
    await page.evaluate(() => window.game.world.handOver(1, 0)); await page.waitForTimeout(500); s = await line();
    check('the line is gone once the player commands both armies', s.shown.trim() === 'mate', s);
  },

  /** People have names of up to 16 letters. None may push anything out of its place. */
  async names({ page }) {
    /** How many of these can be seen, and which of them reach out of `box`, or of the window. */
    const within = (what, box) => page.evaluate(([what, box]) => {
      const { left, right } = box ? document.querySelector(box).getBoundingClientRect() : { left: 0, right: window.innerWidth };
      const seen = [...document.querySelectorAll(what)].filter((e) => e.textContent && e.getClientRects().length);
      return { seen: seen.length, out: seen.filter((e) => { const r = e.getBoundingClientRect(); return r.left < left - 1 || r.right > right + 1; }).map((e) => e.textContent) };
    }, [what, box]);
    const fits = (name, s, least) => check(name, s.seen >= least && !s.out.length, s);
    await page.evaluate(() => {
      const g = window.game, w = g.world;
      g.hud.playerName = () => 'M'.repeat(16);
      for (const k of ['sharePartner', 'tradePartner']) Object.defineProperty(g, k, { get: () => 1 });
      for (let i = 0; i < 14; i++) w.spawnUnit(1, 0, 100 + (i % 5) * 2, 100 + Math.floor(i / 5) * 2).hold = true;
      for (let i = 0; i < 14; i++) Object.assign(w.spawnUnit(4, 0, 100 + (i % 5) * 2, 88 + Math.floor(i / 5) * 2), { hold: true, hp: 4000 });
      g.looked = w.structures.find((s) => s.alive && s.owner === 1 && s.type === 0);
      g.hud.onSelectionChange();
    });
    await page.waitForTimeout(1200);
    fits('every score stays in the window', await within('#scoreboard b'), 12);
    fits('the unit display still says whose a bunker is', await within('#selpanel .owner i', '#selpanel .sel-who'), 1);
    await page.hover('.mate'); await page.waitForTimeout(400);
    fits('the card of both partners has all its numbers', await within('#tooltip td', '#tooltip'), 12);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    if (!(await page.locator('.match-rows').count())) await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    fits('the menu keeps its frame', await within('.match-card .slab', '.match-card'), 8);
    await page.keyboard.press('Escape');
    await page.evaluate(() => { const w = window.game.world; for (const s of w.structures) if (s.alive && s.type === 0 && !w.allied(s.owner, 0)) w.destroyStruct(s, 0); });
    await page.waitForSelector('.end-teams', { timeout: 30000 }); await page.waitForTimeout(400);
    fits('the results have all scores', await within('.end-teams td', ':has(> .end-teams)'), 20);
  },

  /** No word touches the edge of its key. "2 bunkers" and "Base armor" are the longest, and in some windows they did. */
  async words({ page }) {
    /** The word with the least room beside it, and how much that is, in pixels of the HUD. */
    const tightest = (keys, words) => page.evaluate(([keys, words]) => {
      const k = parseFloat(document.getElementById('hud').style.getPropertyValue('--ui'));
      const range = document.createRange();
      const all = [...document.querySelectorAll(keys)].flatMap((key) => {
        const box = key.getBoundingClientRect();
        return [...key.querySelectorAll(words)].map((e) => {
          range.selectNodeContents(e);
          const at = range.getBoundingClientRect();
          return { says: e.textContent, room: at.width ? Math.min(at.left - box.left, box.right - at.right) / k : Infinity };
        });
      });
      return { of: all.length, ...all.sort((a, b) => a.room - b.room)[0] };
    }, [keys, words]);
    const free = (where, t) => check(`${where}: no word touches the edge of its key`, t.of > 4 && t.room > 2, t); // one pixel of that is the seam
    for (const [width, height] of [[1920, 1080], [1280, 720], [960, 560]]) {
      await page.setViewportSize({ width, height });
      for (const [tab, orders] of [['2', 'bunkers'], ['3', 'the Builder'], ['4', 'the upgrades']]) {
        await page.keyboard.press(tab); await page.waitForTimeout(150);
        free(`${width}x${height}, ${orders}`, await tightest('#cmdcard .cmd:not(.hidden)', '.cmd-name, em'));
      }
      await page.keyboard.press('F1'); await page.waitForTimeout(150);
      free(`${width}x${height}, the picture of the controls`, await tightest('.kb-cap', 'span'));
      await page.keyboard.press('F1'); await page.waitForTimeout(150);
    }
  },

  /** No word of the match screen is cut, touches another one or leaves the window, in small windows and with every interface size. */
  async fits({ page }) {
    /** Every such word. Each line of text has its own box, whatever element it is in. */
    const crowded = () => page.evaluate(() => {
      const hud = document.getElementById('hud');
      const k = hud.getBoundingClientRect().width / hud.clientWidth; // the numbers below are pixels of the HUD
      const seen = (e) => { for (; e !== document.body; e = e.parentElement) { const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity < 0.05) return false; } return true; };
      const cuts = (e) => { for (; e !== hud; e = e.parentElement) if (/hidden|clip/.test(getComputedStyle(e).overflowX)) return e.getBoundingClientRect(); return hud.getBoundingClientRect(); };
      const words = [];
      const texts = document.createTreeWalker(hud, NodeFilter.SHOW_TEXT);
      for (let n = texts.nextNode(); n; n = texts.nextNode()) {
        const of = n.parentElement;
        if (!n.data.trim() || of.closest('#menu, #overlay, #intro, #tooltip, .fade') || !seen(of)) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const box = cuts(of);
        for (const { left, right, top, bottom } of range.getClientRects()) if (right - left > 1) words.push({ says: n.data.trim(), of, left, right, top, bottom, box });
      }
      const bad = words.filter((a) => a.right > a.box.right + k || a.left < a.box.left - k).map((a) => `"${a.says}" is cut`);
      words.forEach((a, i) => words.slice(i + 1).forEach((b) => {
        const together = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (a.of === b.of || b.says.startsWith('/') || together < 0.45 * Math.min(a.bottom - a.top, b.bottom - b.top)) return;
        const oneLine = a.of.contains(b.of) || b.of.contains(a.of) || !!a.of.closest('p, .sel-note, .sel-who, .pick-name')?.contains(b.of);
        const gap = (Math.max(a.left, b.left) - Math.min(a.right, b.right)) / k;
        if (gap < (oneLine ? -2 : 3)) bad.push(`"${a.says}" and "${b.says}" have ${gap.toFixed(1)} between them`);
      }));
      return { of: words.length, bad: [...new Set(bad)] };
    });
    // more than a hundred soldiers of all kinds, a Howitzer for the fifth tab, and more bunkers than have room for their names
    await page.evaluate(() => {
      const w = window.game.world;
      w.players[0].supplyCap = 200;
      for (const [x, y] of [[87.5, 62.5], [62.5, 87.5], [87.5, 87.5], [112.5, 112.5], [87.5, 12.5], [12.5, 87.5]]) w.addStructure(0, 0, x, y, true);
      [44, 28, 26, 18].forEach((many, type) => { for (let i = 0; i < many; i++) w.spawnUnit(0, type, 90 + (i % 12) * 2, 30 + type * 10 + Math.floor(i / 12) * 2); });
      w.spawnUnit(0, 4, 100, 100);
      window.game.speed = 0;
    });
    const pick = (types, bunkers = 0) => page.evaluate(([of, n]) => {
      const g = window.game, w = g.world;
      g.clearSelection();
      for (const u of w.units) if (u.alive && u.owner === 0 && of.includes(u.type)) g.selection.add(u.id);
      for (const s of w.structures.filter((q) => q.alive && q.owner === 0).slice(0, n)) g.selStructs.add(s.id);
      g.hud.onSelectionChange();
    }, [types, bunkers]);
    const shown = {
      'one kind': () => pick([0]), 'two kinds': () => pick([0, 1]), 'the whole army': () => pick([0, 1, 2, 3]), 'a Howitzer, too': () => pick([0, 1, 2, 3, 4]), 'the Builder': () => page.keyboard.press('3'),
      'a bunker': () => pick([], 1), 'three bunkers': () => pick([], 3), 'all bunkers': () => pick([], 9), 'the upgrades': () => page.keyboard.press('4'),
    };
    const size = async (value) => {
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
      if (!(await page.locator('.match-rows').count())) await page.keyboard.press('Escape');
      await page.click('[data-do="settings"]'); await page.click('[data-section="display"]'); await page.click(`[data-value="${value}"]`); await page.click('.set-done'); await page.keyboard.press('Escape');
    };
    let now = 'auto';
    for (const [width, height, ui] of [[800, 600, 'auto'], [960, 560, 'auto'], [1024, 768, 'auto'], [1280, 600, 'auto'], [1920, 1080, '0.85'], [1920, 1080, '1.5'], [1512, 982, '1.5'], [1280, 720, '1.25']]) {
      if (ui !== now) await size(ui);
      now = ui;
      await page.setViewportSize({ width, height });
      const found = {};
      let words = 0;
      for (const [what, show] of Object.entries(shown)) {
        await show(); await page.waitForTimeout(260);
        const { of, bad } = await crowded();
        words += of;
        if (bad.length) found[what] = bad;
      }
      check(`${width}x${height}, interface size ${ui}: every word has its room`, words > 200 && !Object.keys(found).length, { words, found });
    }
  },

  /** The player's bunkers are gone, and the partner fights on. */
  async fallen({ page, press, st, click }) {
    const fall = (player) => page.evaluate((p) => { const w = window.game.world; for (const x of w.structures) if (x.alive && x.owner === p && x.type === 0) w.damageStruct(x, 1e6, 4); }, player);
    const shown = () => page.evaluate(() => {
      const seen = (q) => { const e = document.querySelector(q); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible'; };
      return { panel: seen('#watch'), tabs: seen('#tabs'), minerals: seen('#resources'), text: document.querySelector('#watch p').innerText.trim(), on: [...document.querySelectorAll('#watch .on')].map((e) => e.dataset.watch).join(), buttons: [...document.querySelectorAll('#watch button')].filter((e) => e.getClientRects().length).length, end: document.querySelector('#overlay h1')?.textContent ?? '' };
    });
    const mid = () => page.evaluate(() => { const b = window.game.cam.visible(); return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; });
    await page.evaluate(() => { const w = window.game.world; for (let i = 0; i < 14; i++) w.spawnUnit(1, 0, 100 + (i % 5) * 2, 100 + Math.floor(i / 5) * 2).hold = true; });
    await press('4'); await fall(0); await page.waitForTimeout(400);
    let s = await shown();
    check('without bunkers the console makes room for what is left to do', s.panel && !s.tabs && !s.minerals && s.buttons === 5 && /Aqua fights on/.test(s.text), s);
    check('open upgrades close, and their key does nothing', !(await st()).upgrades && (await press('4'), !(await st()).upgrades), await st());
    await page.waitForTimeout(6500); s = await shown(); let at = await mid();
    check('after a moment the camera goes to the army of the partner', s.on === 'follow' && Math.hypot(at[0] - 104, at[1] - 102) < 6, [s, at]);
    await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(200); await page.keyboard.up('ArrowLeft'); await page.waitForTimeout(700); s = await shown(); at = await mid();
    check('until the player moves it', s.on === '' && at[0] < 100, [s, at]);
    await page.click('[data-watch="attack"]'); await page.waitForTimeout(150); s = await shown();
    const lit = s.on;
    await click(at[0], at[1] - 8); await page.waitForTimeout(200);
    const sign = await page.evaluate(() => window.game.world.signals.at(-1)?.kind);
    check('a signal still reaches the partner', lit === 'attack' && sign === 'attack', [lit, sign]);
    await page.click('[data-watch="leave"]'); await page.waitForTimeout(150); s = await shown();
    const early = s.end;
    await page.click('#watch-btn'); await page.waitForTimeout(150); s = await shown();
    check('leaving shows the results first, with a way back', early === 'YOU ARE OUT' && s.end === '' && s.panel, [early, s]);
    const button = await page.locator('[data-watch="command"]').boundingBox();
    const hand = [button.x + button.width / 2, button.y + button.height / 2];
    await page.mouse.click(...hand); await page.waitForTimeout(400); s = await shown(); let t = await st();
    check('a computer partner hands over the army: the console is back and has it selected', !s.panel && s.tabs && s.minerals && t.army >= 14, [s, t]);
    const tip = () => page.evaluate(([x, y]) => [!!document.elementFromPoint(x, y).closest('[data-tip]'), !document.getElementById('tooltip').classList.contains('hidden')], hand);
    const resting = await tip();
    hand[0] += 3; await page.mouse.move(...hand); await page.waitForTimeout(300); const moved = await tip();
    check('what came up under the mouse is explained once the mouse moves, not before', `${resting} ${moved}` === 'true,false true,true', [resting, moved]);
    at = await mid(); await click(at[0] - 6, at[1], { button: 'right' }); await page.waitForTimeout(200); t = await st();
    check('and it goes where the player says', t.order === 1 && Math.hypot(t.goal[0] - at[0] + 6, t.goal[1] - at[1]) < 8, [t, at]);
    await fall(1); await page.waitForTimeout(400); s = await shown();
    check('when the partner falls too, the match is lost', s.end === 'DEFEAT', s);
    await page.waitForSelector('.end-card'); await page.waitForTimeout(600);
    await page.click('#watch-btn'); await page.waitForTimeout(150); s = await shown();
    check('watching on leaves one button', s.panel && s.buttons === 1 && s.text === 'Your team is out', s);
    await page.click('[data-watch="leave"]'); await page.waitForTimeout(150); s = await shown();
    check('which leads out', s.end === 'DEFEAT', s);
  },

  async select({ page, press, st, click }) {
    // three Troopers, two Raiders and one enemy, standing still
    const ids = await page.evaluate(() => {
      const g = window.game; const w = g.world;
      for (const u of w.units) if (u.alive && u.type !== 5) w.killUnit(u, -1);
      w.addStructure(0, 0, 87.5, 62.5, true);
      const put = (o, t, x, y) => w.spawnUnit(o, t, x, y).id;
      const all = { a: put(0, 0, 60, 80), b: put(0, 0, 66, 80), c: put(0, 0, 72, 80), d: put(0, 1, 60, 86), e: put(0, 1, 66, 86), foe: put(2, 0, 78, 80) };
      w.events.length = 0;
      g.speed = 0; g.cam.zoom = 16; g.cam.look(72, 78); g.clearSelection();
      return all;
    });
    const spot = (id, up = 0.5) => page.evaluate(([i, k]) => { const g = window.game; const u = g.world.units[i]; return [g.cam.sx(u.x), g.cam.sy(u.y) - k * g.view.unitRise(u.type) * g.cam.zoom]; }, [id, up]);
    const over = async (id, up) => { await page.mouse.move(...await spot(id, up)); await page.waitForTimeout(60); };
    const hit = async (id, options = {}, up = 0.5) => { for (const k of options.keys ?? []) await page.keyboard.down(k); await page.mouse.click(...await spot(id, up), { clickCount: options.clicks ?? 1, button: options.button ?? 'left' }); for (const k of options.keys ?? []) await page.keyboard.up(k); await page.waitForTimeout(70); };
    const now = () => page.evaluate(() => { const g = window.game; return { sel: [...g.selection], structs: [...g.selStructs], kind: g.pointed.kind, units: [...g.pointed.units], marked: [...g.pointed.structs], cursor: document.getElementById('game').style.cursor, mm: document.getElementById('minimap').style.cursor }; });
    const tick = () => page.evaluate(() => { window.game.world.step(); window.game.world.events.length = 0; }); // the match stands still, but orders need a step
    const same = (x, y) => x.length === y.length && [...x].sort().join() === [...y].sort().join();
    const { a, b, c, d, e, foe } = ids;

    await over(a); let s = await now();
    check('what a click would select lights up first', same(s.units, [a]) && s.kind === 'go', s);
    await over(a, 0.95); await page.mouse.down(); await page.waitForTimeout(40); s = await now(); await page.mouse.up();
    check('a press on the head selects at once, before the button comes up', same(s.sel, [a]), s);
    await click(80, 70); s = await now();
    check('a click on the ground keeps the selection', same(s.sel, [a]), s);
    await hit(b, { keys: ['Shift'] }); s = await now(); check('Shift + click adds', same(s.sel, [a, b]), s);
    await hit(b, { keys: ['Shift'] }); s = await now(); check('and takes away', same(s.sel, [a]), s);
    await hit(b, { keys: ['Control'] }); s = await now(); check('Ctrl + click takes every Trooper in view', same(s.sel, [a, b, c]), s);
    await hit(d, { keys: ['Control', 'Shift'] }); s = await now(); check('with Shift as well it adds every Raider', same(s.sel, [a, b, c, d, e]), s);
    await hit(d, { keys: ['Control', 'Shift'] }); s = await now(); check('and takes them away again', same(s.sel, [a, b, c]), s);
    await hit(e, { clicks: 2 }); s = await now(); check('a double-click does the same as Ctrl', same(s.sel, [d, e]), s);
    await hit(a, { clicks: 2, keys: ['Shift'] }); s = await now(); check('a double-click with Shift adds them all', same(s.sel, [a, b, c, d, e]), s);

    // the panel: a click keeps one kind, Shift + click takes one out
    await page.click('.crew[data-type="0"]', { modifiers: ['Shift'] }); await page.waitForTimeout(60); s = await now();
    check('Shift + click on a picture in the console takes that kind out', same(s.sel, [d, e]), s);
    await hit(a, { clicks: 2, keys: ['Shift'] });
    await page.click('.crew[data-type="0"]'); await page.waitForTimeout(60); s = await now();
    check('a click on it keeps only that kind', same(s.sel, [a, b, c]), s);

    // a box
    const [x0, y0] = await page.evaluate(() => window.at(57, 77));
    const [x1, y1] = await page.evaluate(() => window.at(68, 82));
    await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 5 }); await page.waitForTimeout(60); s = await now();
    check('soldiers light up while the box is drawn, and stay unselected', same(s.units, [a, b]) && same(s.sel, [a, b, c]), s);
    await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(150); await page.keyboard.up('ArrowLeft'); await page.waitForTimeout(40);
    const corner = await page.evaluate(([x, y]) => { const g = window.game; return [g.input.box.x0 - g.cam.sx(57), g.input.box.y0 - g.cam.sy(77), g.cam.sx(57) - x]; }, [x0, y0]);
    check('the box holds its corner on the ground while the camera moves', Math.abs(corner[0]) < 1 && Math.abs(corner[1]) < 1 && corner[2] > 30, corner);
    await page.mouse.move(...await page.evaluate(() => window.at(68, 82))); await page.mouse.up(); await page.waitForTimeout(60); s = await now();
    check('and selects them when it is done', same(s.sel, [a, b]), s);
    const [gx, gy] = await page.evaluate(() => window.at(74, 68));
    await page.mouse.move(gx, gy); await page.mouse.down(); await page.mouse.move(gx + 60, gy + 40, { steps: 3 }); await page.mouse.up(); await page.waitForTimeout(60); s = await now();
    check('a box around nothing keeps the selection', same(s.sel, [a, b]), s);

    // enemies
    await over(foe); s = await now();
    check('an enemy is marked red and the mouse becomes a crosshair', same(s.units, [foe]) && s.kind === 'attack' && s.cursor.includes('url('), { ...s, cursor: s.cursor.slice(0, 30) });
    await page.evaluate(() => { const e = window.game.effects; e.update = () => {}; }); // the mark would be gone too soon
    await hit(foe, { button: 'right' }); await tick(); s = await page.evaluate((i) => { const g = window.game; const u = g.world.units[[...g.selection][0]]; return [u.target, u.targetIsStruct, g.effects.markers[0]?.at === g.world.units[i]]; }, foe);
    check('a right-click attacks it, and the mark stays on it', s[0] === foe && !s[1] && s[2], s);
    await page.evaluate(() => { delete window.game.effects.update; });
    await press('s'); await tick(); await press('a');
    const beside = await page.evaluate((i) => { const g = window.game; const u = g.world.units[i]; return [g.cam.sx(u.x + u.radius + 0.3), g.cam.sy(u.y)]; }, foe);
    await page.mouse.move(...beside); await page.waitForTimeout(60); s = await now();
    check('with A the ground right next to it is the ground', !s.units.length && s.cursor.includes('url(') && s.mm.includes('url('), { ...s, cursor: '', mm: '' });
    await page.mouse.click(...beside); await tick(); s = await st();
    check('so the army fights its way there instead of chasing one soldier', s.order === 2 && s.mode === 'normal', s);
    await page.mouse.click(...beside, { button: 'right' }); await tick();
    s = await page.evaluate(() => { const g = window.game; return g.world.units[[...g.selection][0]].target; });
    check('but a right-click there still means the enemy', s === foe, s);
    await page.evaluate(() => window.game.clearSelection()); await over(foe); s = await now();
    check('with nobody selected an enemy lights up to be looked at, and the mouse promises no attack', s.units.join() === String(foe) && s.cursor === '' && s.mm === '', s);
    await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(60);
    s = await page.evaluate(() => [window.game.looked?.id, window.game.selection.size, document.getElementById('selpanel').classList.contains('other')]);
    check('a click shows it and selects nobody', s[0] === foe && s[1] === 0 && s[2], s);
    await page.keyboard.press('Escape'); await page.waitForTimeout(60); s = await page.evaluate(() => [window.game.looked, window.game.paused]);
    check('Esc ends that and does not open the menu', s[0] === null && !s[1], s);

    // buildings. How far the camera moved above depends on the frame rate, and the resources may lie on the bunker now
    await page.evaluate(() => window.game.cam.look(72, 78)); await page.waitForTimeout(40);
    await click(87.5, 62.5); s = await now(); check('a click selects a bunker', s.structs.length === 1 && !s.sel.length, s);
    await page.evaluate(() => window.game.cam.look(...[window.home.x, window.home.y])); await page.waitForTimeout(40);
    await page.keyboard.down('Shift'); await click(...await page.evaluate(() => [window.home.x, window.home.y])); await page.keyboard.up('Shift'); s = await now();
    check('Shift + click adds another', s.structs.length === 2 && same(s.marked, [s.structs[1]]), s);
    await page.click(`.post[data-struct="${s.structs[0]}"]`); const t = await now();
    check('a click on one of them in the console keeps that one', same(t.structs, [s.structs[0]]), t);
    await press('g'); s = await now();
    await page.evaluate(() => window.game.cam.look(72, 78)); await over(c); const l = await now(); await press('Escape');
    check('an order that needs a soldier marks the soldier it would take', same(l.units, [c]) && l.kind === 'go', [s, l]);
  },

  async camera({ page, press, quick, st }) {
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
    check('Page Down zooms out', s.zoom < 12, s.zoom);

    await go(100, 100);
    await page.mouse.move(700, 300); p = await under(700, 300);
    await page.mouse.down({ button: 'middle' }); await page.mouse.move(560, 200, { steps: 6 });
    // what the browser would show in the place of our pointer says which one it is
    const pointer = () => page.evaluate(() => getComputedStyle(document.getElementById('game')).cursor.split(', ').pop());
    s = await pointer();
    check('the middle button holds the ground', far(p, await under(560, 200)) < 0.01 && s === 'grabbing', [p, await under(560, 200), s]);
    await page.mouse.up({ button: 'middle' }); p = await st(); await page.mouse.move(700, 300); await page.waitForTimeout(60); s = await st();
    check('until it is let go', s.x === p.x && s.y === p.y && await pointer() === 'default', s);

    await go(100, 100); await page.waitForTimeout(100); p = await st();
    const shown = () => page.evaluate(() => getComputedStyle(document.documentElement).cursor);
    const usual = await shown();
    await page.mouse.move(640, 2); await page.waitForTimeout(300); s = await st();
    check('the top edge scrolls up', s.y < p.y - 5 && s.x === p.x, [p.y, s.y]);
    const up = await shown(); await page.mouse.move(1278, 2); await page.waitForTimeout(60); const upRight = await shown(); await page.mouse.move(...mid); await page.waitForTimeout(60);
    check('there the mouse pointer shows where the camera goes', new Set([usual, up, upRight]).size === 3 && await shown() === usual, [usual, up, upRight].map((c) => c.length));
    await go(100, 100); await page.mouse.move(640, 2); await page.waitForTimeout(60); await page.mouse.move(640, -20);
    p = await st(); await page.waitForTimeout(1100); s = await st(); await page.waitForTimeout(200); const t = await st();
    check('leaving the window there rolls on a little, then stops', p.y - s.y > 8 && p.y - s.y < 60 && t.y === s.y, [p.y, s.y, t.y]);
    await page.mouse.move(...mid);
    // in a window that is smaller than the screen, more than the very edge scrolls
    const larger = (n) => page.evaluate((k) => { for (const side of ['width', 'height']) if (k) Object.defineProperty(screen, side, { value: k, configurable: true }); else delete screen[side]; }, n);
    await larger(4000); await press('1');
    const lowest = await page.evaluate(() => innerHeight - 8);
    const find = (what) => page.evaluate(([y, of]) => { for (let x = 40; x < innerWidth - 40; x += 10) if (document.elementFromPoint(x, y)?.closest(of)) return x; return null; }, [lowest, what]);
    for (const [what, moves] of [['#game', true], ['.cmd', false], ['#selpanel', false]]) {
      await go(100, 100); p = await st(); const x = await find(what);
      await page.mouse.move(x, lowest); await page.waitForTimeout(250); s = await st(); await page.mouse.move(...mid);
      check(moves ? 'near the lower edge of a window the camera scrolls over the ground' : `but not over ${what === '.cmd' ? 'an order' : 'the unit display'}`, x && moves === s.y > p.y + 3, [x, p.y, s.y]);
    }
    await larger(0);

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
    await quick('2', 2);
    s = await page.evaluate(() => [window.game.cam.sy(window.home.y), window.game.cam.h - window.game.cam.covered]);
    check('jumping to a bunker near the edge keeps it clear of the console', s[0] < s[1] - 40, s);

    // StarCraft II's keys for the camera: whoever is selected stays selected
    await press('1'); await go(150, 60); await press('Backspace'); await press('Backspace'); s = await st();
    const sees = await page.evaluate(() => { const b = window.game.cam.visible(); const { x, y } = window.home; return x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1; });
    check('Backspace shows a bunker and leaves the army selected', sees && s.army > 0 && !s.bunkers, s);
    const answer = () => page.evaluate(() => document.getElementById('answer').textContent);
    await go(150, 60); p = await st(); await press('F6'); s = await st();
    check('a camera spot without a place stays here and says how to keep one', s.x === p.x && /Ctrl \+ F6/.test(await answer()), [s, await answer()]);
    await go(60, 70); await press('Control+F6'); await go(120, 140); await press('Shift+F7'); await press('F6');
    const at6 = await page.evaluate(() => window.game.cam.middle()); await press('F7');
    const at7 = await page.evaluate(() => window.game.cam.middle());
    check('Ctrl or Shift and F6 keep a place, F6 goes back there', far([at6.x, at6.y], [60, 70]) < 0.1 && far([at7.x, at7.y], [120, 140]) < 0.1, [at6, at7]);
    await press('3'); await press('F2'); s = await st();
    check('F2 selects the army too', s.army > 0 && !s.builders, s);

    // the same ground whatever the size of the window
    const seen = [];
    for (const [width, height] of [[1280, 720], [1920, 1080], [2560, 1440]]) {
      await page.setViewportSize({ width, height }); await page.waitForTimeout(150);
      seen.push(await page.evaluate(() => { const g = window.game; g.resetCamera(); const b = g.cam.bounds(); return b.x1 - b.x0; }));
    }
    check('bigger windows start with the same view, larger', Math.max(...seen) - Math.min(...seen) < 1, seen);
  },

  async alerts({ page, press }) {
    // home at the bottom left, and two more bunkers far away from it and from each other
    const far = await page.evaluate(() => {
      const g = window.game;
      const [a, b] = [[162.5, 162.5], [62.5, 37.5]].map(([x, y]) => g.world.addStructure(0, 0, x, y, true));
      g.world.recountPlayers(); g.world.events.length = 0;
      window.shows = () => [...document.querySelectorAll('.notice')].filter((e) => !e.classList.contains('fade')).map((e) => ({ text: e.textContent, cap: e.querySelector('small').textContent.replace('look', '') }));
      window.sees = (s) => { const v = g.cam.visible(); return s.x > v.x0 && s.x < v.x1 && s.y > v.y0 && s.y < v.y1; };
      window.hit = (id) => { const s = g.world.structures[id]; g.world.events.push({ t: 'underAttack', owner: 0, x: s.x, y: s.y }); };
      window.done = (id) => { const s = g.world.structures[id]; g.world.events.push({ t: 'built', owner: 0, type: 0, x: s.x, y: s.y }); };
      return [a.id, b.id];
    });
    const home = () => page.evaluate(() => { const g = window.game; g.cam.zoom = 14; g.cam.look(window.home.x, window.home.y); });
    const tell = async (what, id) => { await page.evaluate(([w, i]) => window[w](i), [what, id]); await page.waitForTimeout(120); };
    const look = () => page.evaluate((ids) => ({ shows: window.shows(), at: ids.filter((id) => window.sees(window.game.world.structures[id])), home: window.sees(window.home), army: window.game.selection.size }), far);
    const quiet = async () => { await page.evaluate(() => window.game.hud.news.clear()); await home(); await page.waitForTimeout(60); };

    await press('1'); await quiet();
    await page.evaluate(() => window.hit(window.home.id)); await page.waitForTimeout(120);
    let s = await look();
    check('an attack that can be seen needs no words', !s.shows.length, s);
    await tell('hit', far[0]); s = await look();
    check('one that cannot be seen shows the key that goes there', s.shows.length === 1 && /under attack/.test(s.shows[0].text) && s.shows[0].cap === 'Space', s);
    await press(' '); s = await look();
    check('Space goes there, and the key is gone', s.at[0] === far[0] && !s.home && !s.shows[0].cap && s.army > 0, s);
    await press(' '); s = await look();
    check('Space again shows the selection as always', s.home && !s.at.length, s);

    await quiet();
    await tell('hit', far[0]); await tell('done', far[1]); s = await look();
    check('trouble comes before good news, even when that is newer', s.shows.length === 2 && s.shows.find((m) => m.cap)?.text.includes('under attack'), s);
    const way = []; for (let i = 0; i < 3; i++) { await press(' '); const l = await look(); way.push(l.at[0] ?? (l.home ? 'home' : 'lost')); }
    check('so Space goes from one to the other and then home', way.join() === [...far, 'home'].join(), way);

    await quiet();
    await tell('hit', far[0]); await tell('hit', far[1]); s = await look();
    check('two bunkers share one line', s.shows.length === 1 && /×2/.test(s.shows[0].text), s);
    await press(' '); const second = await look(); await press(' '); const first = await look();
    check('and Space goes to both, the latest first', second.at[0] === far[1] && second.shows[0]?.cap === 'Space' && first.at[0] === far[0] && !first.shows[0]?.cap, [second, first]);

    await quiet();
    await tell('hit', far[0]); await page.waitForTimeout(4300); s = await look();
    check('trouble nobody has looked at stays longer', s.shows.length === 1 && s.shows[0].cap === 'Space', s);
    await press(' '); await page.waitForTimeout(100); s = await look();
    check('and goes once it has been seen', !s.shows.length && s.at[0] === far[0], s);

    // an enemy's nuke, once on soldiers of the player and once on bare ground
    const nuke = async (soldiers) => {
      await quiet();
      await page.evaluate((n) => {
        const w = window.game.world, [x, y] = [150, 60];
        for (let i = 0; i < n; i++) w.spawnUnit(0, 0, x + (i % 4) * 1.5, y + Math.floor(i / 4) * 1.5);
        w.detonate(2, x, y);
      }, soldiers);
      await page.waitForTimeout(120);
      return page.evaluate(() => { const e = document.querySelector('.notice'); return { text: e.innerText.replace(/\s+/g, ' ').trim(), kind: e.className, name: getComputedStyle(e.querySelector('i')).color }; });
    };
    const hurt = await nuke(7), missed = await nuke(0);
    check('a nuke on the player says what it cost, in red', /used a nuke! You lost 7 soldiers/.test(hurt.text) && /\bbad\b/.test(hurt.kind), hurt);
    check('one that hit nothing of theirs is only news', /used a nuke! ?Space ?look$/.test(missed.text) && /\bbig\b/.test(missed.kind), missed);
    check('and the name is in the color of the player', hurt.name === missed.name && hurt.name !== 'rgb(238, 242, 246)', hurt);
  },

  async tips({ page, press }) {
    // one tip that stays, while the keys it names are pressed one after the other
    const show = (id) => page.evaluate((name) => {
      const { tips } = window.game.hud;
      const def = tips.list.find((d) => d.id === name);
      tips.current = { def: { ...def, done: () => false, still: undefined, seconds: 1e9 }, text: def.text(tips.ctx(window.game.world)), about: def.about };
    }, id);
    const lit = async () => {
      await page.waitForTimeout(150);
      return page.evaluate(() => [...document.querySelectorAll('kbd.next')].filter((k) => k.getClientRects().length && getComputedStyle(k).visibility === 'visible')
        .map((k) => `${k.closest('#hint') ? 'tip' : k.closest('#modebar') ? 'help' : k.closest('.cmd') ? 'order' : 'tab'} ${k.textContent || k.dataset.does}`).sort().join());
    };
    await page.evaluate(() => window.game.clearSelection()); await show('bunker');
    let s = await lit(); check('a tip lights its first key, on the tab too', s === 'tab 3,tip 3', s);
    await press('3'); s = await lit(); check('then the next one, on its order', s === 'order Z,tip Z', s);
    await press('z'); s = await lit(); check('only the mouse while the order waits for a click', s === 'help LMB', s);
    await press('Escape'); s = await lit(); check('and the order again when it was called off', s === 'order Z,tip Z', s);
    await press('1'); s = await lit(); check('with soldiers selected it starts over', s === 'tab 3,tip 3', s);
    await show('first'); s = await lit(); check('a key that has done its work is left out', s === 'order A,tip A', s);
    await page.evaluate(() => { const g = window.game; for (const id of [...g.selection].slice(0, 15)) g.selection.delete(id); g.hud.onSelectionChange(); });
    s = await lit(); check('unless many soldiers are not in the group', s === 'tab 1,tip 1', s);
    await page.click('#hint-close'); s = await lit(); check('no light without its tip', s === '', s);
  },

  async browser({ page, press }) {
    // key presses from a test never reach the browser's own shortcuts, so this looks at what the game would let through
    await page.evaluate(() => { window.through = []; window.addEventListener('keydown', (e) => { if (!e.defaultPrevented && !/^(Control|Shift|Meta)$/.test(e.key)) window.through.push(e.key); }); });
    const through = async (...keys) => {
      await page.evaluate(() => { window.through.length = 0; });
      for (const k of keys) await page.keyboard.press(k);
      return page.evaluate(() => window.through);
    };
    let got = await through('F5', 'Control+F5', 'Shift+F5', 'F6', 'F7', 'Backspace', 'Alt+ArrowLeft', '/', "'", 'Tab', 'Control+s', 'Control+p', 'Control+d', 'Control+f', 'Control+h', 'Control+j', 'Control+o', 'Control+u', 'Control+l', 'Control+w', 'Control+6');
    check("a match keeps the browser's shortcuts to itself", !got.length, got);
    got = await through('F11', 'F12', 'Control+r', 'Control+c', 'Control+-');
    check('but not full screen, loading again, copying and the size of the page', got.length === 5, got);
    check('none of them opened the menu or the chat', await page.evaluate(() => !window.game.paused && !window.game.hud.screenOpen));
    const menu = [];
    for (const k of ['F10', 'F10', 'Pause', 'Pause']) { got = await through(k); menu.push([await page.evaluate(() => window.game.hud.screenOpen), got.length]); }
    check('F10 and Pause open the menu and close it again', JSON.stringify(menu) === '[[true,0],[false,0],[true,0],[false,0]]', menu);

    const asks = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
    const clock = (minutes) => page.evaluate((m) => { window.game.world.tick = m * 60 * 20; return window.game.world.time; }, minutes);
    check('a link for testing never asks before the page goes away', !(await asks()));
    await page.evaluate(() => { window.game.options.fixedCorners = false; });
    await clock(0.5); check('nor does a match that has only just begun', !(await asks()));
    const time = await clock(5); check('a longer one does', await asks(), time);
    await press('Escape');
    check('also while it is paused', await asks());
    await page.click('[data-do="leave"]');
    check('and the menu asks before leaving it', /Leave this match/.test(await page.textContent('#match-menu')));
    await page.click('[data-do="leave-now"]'); await page.waitForTimeout(100);
    check('in the main menu there is nothing to lose', !(await asks()));
    got = await through('F5');
    check('and F5 loads the page again there', got.length === 1, got);
  },

  async cards({ page }) {
    const card = () => page.evaluate(() => { const t = document.getElementById('tooltip'); return t.classList.contains('hidden') ? '' : t.textContent; });
    const look = (tx, ty) => page.evaluate(([x, y]) => window.game.cam.look((x + 0.5) * 25, (y + 0.5) * 25), [tx, ty]);
    /** Rests the mouse on the sign of the tile in the middle of the screen. */
    const rest = async (ms) => {
      const [x, y] = await page.evaluate(() => { const { x, y } = window.game.cam.middle(); return window.at(x, y); });
      await page.mouse.move(x + 80, y); await page.mouse.move(x, y); await page.waitForTimeout(ms);
    };
    await look(3, 4); await rest(100);
    check('the floor does not explain itself to a passing mouse', !(await card()), await card());
    await rest(900); let c = await card();
    check('but to one that rests', c.includes('Snipers'), c);
    await look(2, 5);
    const gone = await page.waitForFunction(() => document.getElementById('tooltip').classList.contains('hidden'), null, { timeout: 3000 }).then(() => true, () => false);
    check('the card goes when the view moves', gone, await card());
    await page.waitForTimeout(900); c = await card();
    check('and no other one comes to a mouse that did not move', !c, c);
    await rest(900); c = await card();
    check('but to one that goes there', c.includes('Brutes'), c);
    await page.waitForTimeout(1700);
    for (let i = 0; i < 2; i++) await rest(2500);
    await rest(900); c = await card();
    check('after three times it is known', !c, c);
    await page.evaluate(() => { const g = window.game; const { x, y } = g.cam.middle(); window.foe = g.world.spawnUnit(2, 0, x, y); });
    await rest(900); c = await card();
    check('an enemy soldier always says who it is', c.includes('Trooper') && c.includes('enemy'), c);
    await page.evaluate(() => { window.foe.x += 12; }); await page.waitForTimeout(250); c = await card();
    check('until it is gone', !c, c);
    await page.evaluate(() => { window.foe.x -= 12; }); await page.waitForTimeout(900); c = await card();
    check('and not again when it walks under a resting mouse', !c, c);
    await rest(300); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(1500); c = await card();
    check('nor after a click', !c, c);
    await page.evaluate(() => { const g = window.game; g.world.killUnit(window.foe, -1); g.cam.look(window.home.x, window.home.y); });
    await rest(900);
    const beside = await page.evaluate(() => ({ card: document.getElementById('tooltip').getBoundingClientRect().left, bunker: window.at(window.home.x + window.home.look, 0)[0], says: document.getElementById('tooltip').textContent }));
    check('the card of a building stands beside it, not on it', /bunker/.test(beside.says) && beside.card > beside.bunker, beside);
    // the console grows under the mouse that has just opened it
    await page.evaluate(() => { const g = window.game; g.clearSelection(); g.hud.upgradesOpen = false; }); await page.waitForTimeout(300);
    const tab = await page.locator('[data-tab="3"]').boundingBox();
    const hand = [tab.x + tab.width / 2, tab.y + tab.height / 2];
    await page.mouse.click(...hand); await page.waitForTimeout(500);
    const under = await page.evaluate(([x, y]) => document.elementFromPoint(x, y).closest('[data-tip]')?.dataset.stat ?? '', hand);
    c = await card(); check('what slides under the mouse with a click on a tab is not explained', under && !c, [under, c]);
    await page.mouse.move(hand[0] + 2, hand[1]); await page.waitForTimeout(300);
    c = await card(); check('until the mouse moves', c, c);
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
    // the loading picture did, out of sight, in every match until 2026-12-26
    const loops = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getComputedTiming().endTime === Infinity).map((a) => `${a.animationName} ${a.effect.target.id || a.effect.target.className}`));
    check('nothing on the page moves without end, seen or unseen: it would cost time on every frame', !loops.length, loops.slice(0, 5));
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
    await page.mouse.move(640, 250); // a new page has it in the corner, where it would scroll the camera away
    await page.goto(url.href);
    await page.waitForFunction(() => window.game?.playing && window.game.view.ready, null, { timeout: 60000 });
    await page.mouse.move(640, 250);
    await page.evaluate(prepare);
    // The 3D look without a graphics card draws a few frames a second, and a long frame counts as a quarter of a second
    // for the game. So a pause is measured in the time of the game, and lasts for two frames at least.
    page.waitForTimeout = (ms) => page.evaluate((wait) => new Promise((done) => {
      let left = wait; let frames = 0; let last = performance.now();
      const tick = (now) => {
        left -= Math.min(250, now - last); last = now; frames++;
        if (left > 0 || frames < 2) requestAnimationFrame(tick); else requestAnimationFrame(done);
      };
      requestAnimationFrame(tick);
    }), ms);
    await page.waitForTimeout(200);
    const st = () => page.evaluate(state);
    const press = async (key) => { await page.keyboard.press(key); await page.waitForTimeout(70); };
    /** Sent without waiting for an answer: when frames are slow, that takes longer than the time between two quick presses. */
    const quick = async (key, times) => { await Promise.all(Array.from({ length: times }, () => [page.keyboard.down(key), page.keyboard.up(key)]).flat()); await page.waitForTimeout(70); };
    const click = async (x, y, options) => { const [sx, sy] = await page.evaluate(([a, b]) => window.at(a, b), [x, y]); await page.mouse.click(sx, sy, options); await page.waitForTimeout(70); };
    await PARTS[name]({ page, st, press, quick, click });
    check(`${name}: no errors`, !errors.length, errors);
    await page.close();
  };
  for (const name of names) await run(name);
  console.log(failed ? `${failed} failed` : 'all passed');
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
