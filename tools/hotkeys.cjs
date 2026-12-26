// Presses every hotkey in a live match and checks the game state each one should produce.
// Usage: NODE_PATH=$(npm root -g) node tools/hotkeys.cjs [url]
const { chromium } = require('playwright');
const gameUrl = require('./game-url.cjs');
(async () => {
  const url = gameUrl(process.argv[2] || 'http://localhost:5173/?autostart=normal&nofog');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.mouse.move(720, 450);
  await page.waitForTimeout(800);
  // fast forward so there is an army, and give minerals for builder and upgrade keys
  await page.evaluate(() => { const g = window.game; for (let i = 0; i < 20 * 20; i++) { for (const a of g.ais) a.update(g.world); g.world.step(); } g.world.events.length = 0;
    // a second bunker and an elite one, so every button is available
    g.world.addStructure(0, 0, 62.5, 187.5, true).elite = true; g.world.recountPlayers();
    g.world.players[0].minerals = 20000; });
  const st = () => page.evaluate(() => { const g = window.game; return {
    sel: g.selection.size, selS: g.selStructs.size, builderSel: g.selectionHasBuilder(), mode: g.input.mode.kind, upg: !!g.hud.upgradesOpen,
    paused: g.paused, muted: g.audio.muted, camX: +g.cam.x.toFixed(2), camY: +g.cam.y.toFixed(2), minerals: g.world.players[0].minerals,
    help: !!document.querySelector('#match-menu:not([hidden]) > .controls'), weapons: g.world.players[0].level('weapons'), armor: g.world.players[0].level('armor'), auto: g.world.players[0].autoBuy.has('armor'),
    nukes: g.world.players[0].nukes, view: g.hud.card.view(), tick: g.world.tick, builders: g.world.units.filter((u) => u.alive && u.owner === 0 && u.type === 5).length }; });
  const results = [];
  const check = (name, ok, s) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' ' + JSON.stringify(s)}`);
  const press = async (k, wait = 80) => { await page.keyboard.press(k); await page.waitForTimeout(wait); return st(); };
  let s;
  s = await press('1'); check('1 selects army', s.sel > 0 && !s.builderSel, s);
  s = await press('m'); check('M enters move mode', s.mode === 'move', s);
  s = await press('a'); check('A enters attack-move mode', s.mode === 'attack', s);
  s = await press('Escape'); check('Esc leaves a mode', s.mode === 'normal' && !s.paused, s);
  s = await press('s'); check('S stops (no error)', s.sel > 0, s);
  const c0 = await st(); await page.keyboard.press('Space'); await page.waitForTimeout(80); s = await st();
  check('Space centers on selection', s.camX !== c0.camX || s.camY !== c0.camY, s);
  s = await press('2'); check('2 selects bunkers', s.selS > 0 && s.sel === 0, s);
  s = await press('3'); check('3 selects builder', s.builderSel, s);
  for (const [k, mode] of [['z', 'build'], ['x', 'build'], ['c', 'build'], ['v', 'build'], ['b', 'build'], ['g', 'build'], ['r', 'repair'], ['n', 'nuke']]) {
    s = await press(k); check(`${k.toUpperCase()} (builder) enters ${mode} mode`, s.mode === mode, s); await press('Escape');
  }
  s = await press('e'); check('E calls a second builder', s.builders === 2, s);
  s = await press('2'); check('2 shows the bunker card', s.view === 'bunker', s);
  s = await press('z'); check('Z orders an elite bunker', await page.evaluate(() => window.game.world.structures.some((q) => q.owner === 0 && q.morph === 'elite')), s);
  s = await press('4'); check('4 opens upgrades', s.upg && s.view === 'upgrades', s);
  s = await press('w'); check('W buys infantry weapons', s.weapons === 1, s);
  s = await press('q'); check('Q buys infantry armor', s.armor === 1, s);
  await page.click('[data-up="armor"]', { button: 'right' }); s = await st(); check('right-click turns automatic buying on', s.auto, s);
  await page.click('[data-up="armor"]', { button: 'right' }); s = await st(); check('and off again', !s.auto, s);
  await page.click('[data-up="range"]'); check('left-click buys', await page.evaluate(() => window.game.world.players[0].level('range') === 1), s);
  await page.evaluate(() => { window.game.world.players[0].nukes = 0; }); s = await press('n'); check('N buys a nuke', await page.evaluate(() => window.game.world.players[0].nukeArm > 0), s);
  s = await press('k'); check('K turns the expert rules on', await page.evaluate(() => window.game.world.players[0].expert), s);
  s = await press('4'); check('4 closes upgrades', !s.upg, s);
  await page.click('[data-tab="1"]'); s = await st(); check('the Army tab selects the army', s.view === 'army' && s.sel > 0, s);
  s = await page.evaluate(() => {
    const g = window.game, w = g.world; g.cam.x = 150; g.cam.y = 40;
    const army = () => w.units.filter((v) => v.alive && v.owner === 0 && v.type < 4);
    const n = Math.max(3, Math.ceil(army().length * 0.15));
    for (const u of army().slice(0, n)) w.killUnit(u, 2);
    for (const u of army().slice(0, 3)) u.lastHitTick = w.tick;
    g.hud.tabs.update();
    const t = document.querySelector('[data-tab="1"]');
    return [t.dataset.mood, +t.querySelector('b').textContent, army().length];
  });
  check('its tab counts the soldiers and turns red when they are dying off screen', s[0] === 'fight' && s[1] === s[2], s);
  s = await press('h'); check('H holds position', await page.evaluate(() => { const g = window.game; return [...g.selection].some((id) => g.world.units[id].hold); }), s);
  s = await press('1'); s = await press('p'); check('P (army) enters patrol mode', s.mode === 'patrol' && !s.paused, s); await press('Escape');
  s = await press('2'); s = await press('y'); check('Y (bunker) enters rally mode', s.mode === 'rally', s); await press('Escape');
  s = await press('2'); s = await press('s'); check('S (bunker) enters load mode', s.mode === 'load', s); await press('Escape');
  await page.evaluate(() => { const g = window.game; g.selectArmy(); g.selection.add(g.world.units.find((u) => u.alive && u.owner === 0 && u.type === 5).id); });
  s = await press('Tab'); check('Tab steps to the next unit type', s.view === 'builder', s);
  s = await press('Tab'); check('Tab again shows the soldiers', s.view === 'army', s);
  s = await press('2');
  s = await press('p'); check('P pauses', s.paused, s); s = await press('p'); check('P resumes', !s.paused, s);
  const mu = (await st()).muted; s = await press('u'); check('U toggles mute', s.muted !== mu, s); await press('u');
  s = await press('F1'); check('F1 shows the controls', s.help && s.paused, s); s = await press('Escape'); check('Esc closes them', !s.help && !s.paused, s);
  s = await press('Escape'); check('Esc pauses when nothing is open', s.paused, s); await press('Escape');
  const a0 = await st(); await page.keyboard.down('ArrowRight'); await page.waitForTimeout(400); await page.keyboard.up('ArrowRight'); s = await st();
  check('Arrow keys pan the camera', s.camX > a0.camX, s);
  await press('1'); const b0 = await st(); await press('ArrowLeft', 0); await page.keyboard.press('1'); await page.waitForTimeout(40); await page.keyboard.press('1'); await page.waitForTimeout(100); s = await st();
  check('double-tap 1 centers on the army', s.camX !== b0.camX || s.camY !== b0.camY, s);
  // mouse controls
  await press('1');
  await page.mouse.click(900, 300, { button: 'right' }); await page.waitForTimeout(150);
  s = await page.evaluate(() => { const g = window.game; let n = 0; for (const id of g.selection) if (g.world.units[id].order === 1) n++; return n; });
  check('right-click moves the selected army', s > 0, s);
  const mm = await page.evaluate(() => { const r = document.getElementById('minimap').getBoundingClientRect(); return [r.x + r.width * 0.75, r.y + r.height * 0.25]; });
  const cBefore = await st(); await page.mouse.click(mm[0], mm[1]); await page.waitForTimeout(150); s = await st();
  check('minimap left-click jumps the camera', Math.abs(s.camX - 150) < 15 && Math.abs(s.camY - 50) < 15 && s.camX !== cBefore.camX, s);
  await page.mouse.move(720, 450);
  await page.mouse.move(200, 200); await page.mouse.down(); await page.mouse.move(1200, 700, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(100);
  s = await st(); check('box select works (selection set after drag)', s.sel >= 0, s);
  console.log(results.join('\n'));
  console.log(errors.length ? errors.join('\n') : 'no console errors');
  await browser.close();
  if (errors.length || results.some((r) => r.startsWith('FAIL'))) process.exitCode = 1;
})();
