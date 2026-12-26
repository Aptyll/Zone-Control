/**
 * Plays with real mouse and key presses in Firefox or in WebKit, the engine of Safari, and checks what browsers do
 * differently: their own menus and shortcuts, the wheel, the mouse at the edge of the window and beyond it.
 * tools/controls-e2e.cjs checks everything else, in Chromium.
 *
 *   tools/other-browsers.sh && apt-get install xdotool      once per machine
 *   node tools/other-controls.mjs firefox|webkit http://localhost:5199/ [picture.png]
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { BROWSERS, openBrowser } from './other-browsers.mjs';

const [name, address, picture] = process.argv.slice(2);
const FIREFOX = name === 'firefox';
const [W, H] = FIREFOX ? [1280, 720] : [1000, 600]; // WebKit draws only three frames a second here
/** The browser's own keys that a page may block. WebKit's window here is not Safari's, so its keys say nothing. */
const KEYS = FIREFOX ? 'F5 F6 F7 F8 BackSpace space slash apostrophe Tab ctrl+f ctrl+s ctrl+d ctrl+g ctrl+p ctrl+u alt'.split(' ') : [];

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const x = (...args) => {
  try {
    return execFileSync('xdotool', args.map(String), { env: { ...process.env, DISPLAY: BROWSERS[name].screen }, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return ''; // it also says so when it finds no window
  }
};
const windows = () => x('search', '--onlyvisible', '--name', '.*').split('\n').filter(Boolean);
let failed = 0;
const check = (what, ok, got) => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${what}${ok ? '' : ` ${JSON.stringify(got)}`}`);
};

const url = new URL(createRequire(import.meta.url)('./game-url.cjs')(address));
for (const [k, v] of Object.entries({ autostart: 'normal', nofog: '', renderer: '2d' })) url.searchParams.set(k, v);
const page = await openBrowser(name, url.href, { width: W, height: H });
const { js } = page;

/** Waits, and for two frames at least. */
const rest = async (ms) => {
  const from = await js('return window.framesDrawn');
  await sleep(ms);
  while ((await js('return window.framesDrawn')) < from + 2) await sleep(15);
};
const state = () => js(`
  const g = window.game, { cam } = g, lead = g.world.units[[...g.selection][0]];
  return { mode: g.input.mode.kind, army: g.selectedArmy().length, x: cam.x, y: cam.y, zoom: cam.zoom, paused: g.paused,
    order: lead?.order, stops: lead ? lead.path.length : 0, goal: lead ? [lead.goalX, lead.goalY] : [0, 0],
    signals: g.world.signals.length, born: performance.timeOrigin, says: document.getElementById('answer').textContent,
    pointer: getComputedStyle(document.getElementById('game')).cursor.split(', ').pop() };`); // what the browser would show in its place

async function play() {
  for (let i = 0; !(await js('return !!(window.game?.playing && window.game.view.ready)')); i++) {
    if (i > 100) throw new Error('the match does not start');
    await sleep(300);
  }
  // a quiet match with a real army, and nobody who attacks
  await js(`
    window.framesDrawn = 0; const count = () => { window.framesDrawn++; requestAnimationFrame(count); }; count();
    const g = window.game, w = g.world;
    for (let i = 0; i < 500; i++) { for (const a of g.ais) a.update(w); w.step(); }
    g.ais.length = 0;
    for (const u of w.units) if (u.alive && u.owner !== 0) w.killUnit(u, -1);
    for (const s of w.structures) if (s.owner !== 0) s.makesUnits = false;
    w.events.length = 0; window.home = w.structures.find((s) => s.alive && s.owner === 0 && s.type === 0);`);
  x('mousemove', 500, 400);
  x('windowfocus', windows().find((id) => x('getwindowname', id))); // there is no window manager that would do it
  await rest(150);
  const seen = await js('return [window.game.input.mouseX, window.game.input.mouseY]');
  const [ox, oy] = [500 - seen[0], 400 - seen[1]]; // where the page starts on the screen
  await js('window.game.resetCamera()');

  const home = await js('return [window.home.x, window.home.y]');
  const go = async (px, py) => { x('mousemove', Math.round(ox + px), Math.round(oy + py)); await rest(60); };
  /** A place on the board, as steps from the first bunker. */
  const at = (dx, dy) => js('const { cam } = window.game; return [cam.sx(arguments[0]), cam.sy(arguments[1])]', home[0] + dx, home[1] + dy);
  const key = async (k, ms = 150) => { x('key', k); await rest(ms); };
  const click = async ([px, py], button = 1, held = '') => {
    await go(px, py);
    if (held) x('keydown', held);
    x('click', button);
    if (held) x('keyup', held);
    await rest(200);
  };
  const quiet = windows().length;
  const mid = [W / 2, H * 0.3];
  let s; let before;

  await click(await at(14, -16));
  await key('1'); s = await state();
  check('1 selects the army', s.army > 3, s);
  await key('m'); s = await state();
  check('M waits for a target, with a mouse pointer of its own', s.mode === 'move' && s.pointer === 'crosshair', s);
  await click(await at(12, -10)); s = await state();
  check('a click gives the order', s.mode === 'normal' && s.order === 1 && Math.abs(s.goal[0] - home[0] - 12) < 1, s);
  await click(await at(24, -14), 3); s = await state();
  check('a right-click moves, and the browser opens no menu', Math.abs(s.goal[0] - home[0] - 24) < 1 && windows().length === quiet, s);
  if (FIREFOX) {
    await click(await at(30, -18), 3, 'shift'); await rest(500); s = await state();
    check('Shift + right-click plans one stop, although Firefox opens its own menu', s.stops === 1, s);
    await key('Escape', 300); s = await state();
    check('Esc closes only that menu', !s.paused && s.army > 0, s);
    await go(...(await at(28, -18))); s = await state();
    check('then the game says how to go on', /Firefox/.test(s.says), s);
    await key('m'); x('keydown', 'shift'); await click(await at(20, -8)); await click(await at(30, -4)); x('keyup', 'shift'); await rest(100); s = await state();
    check('M and Shift + click plan the way', s.stops >= 2 && s.mode === 'normal', s); // they may have reached the first place by now
  } else {
    for (const [dx, dy] of [[30, -18], [26, -4]]) await click(await at(dx, dy), 3, 'shift');
    s = await state(); check('Shift + right-click plans the way', s.stops === 2, s);
  }

  await key('s');
  await js(`
    const g = window.game; let i = 0; g.clearSelection(); g.speed = 0;
    for (const u of g.world.units) if (u.alive && u.owner === 0 && u.type !== 5 && u.inside < 0) { u.x = u.px = window.home.x + 14 + (i % 4) * 2.5; u.y = u.py = window.home.y - 20 + Math.floor(i / 4) * 2.5; i++; }`);
  await rest(100);
  await go(...(await at(10, -24))); x('mousedown', 1); await go(...(await at(18, -14))); await go(...(await at(26, -5))); x('mouseup', 1); await rest(150); s = await state();
  check('a box selects', s.army > 3, s);
  const one = await at(14, -20);
  await click(one); s = await state(); check('a click selects one', s.army === 1, s);
  await sleep(600); await click(one, 1, 'ctrl'); s = await state(); check('Ctrl + click takes all of that type', s.army > 1, s);
  await sleep(600); await click(one); await sleep(600);
  x('click', '--repeat', 2, '--delay', 60, 1); await rest(200); s = await state(); check('so does a double-click', s.army > 1, s);
  await key('ctrl+6'); await js('window.game.clearSelection()'); await key('6'); s = await state();
  check('Ctrl + 6 keeps a group, and 6 selects it', s.army > 1, s);

  await go(...mid); before = await state();
  x('click', 4); await rest(600); s = await state();
  check('a notch of the wheel zooms in a little', s.zoom / before.zoom > 1.08 && s.zoom / before.zoom < 1.25, [before.zoom, s.zoom]);
  x('click', 5); await rest(600); s = await state(); check('and back', Math.abs(s.zoom / before.zoom - 1) < 0.01, [before.zoom, s.zoom]);
  x('mousedown', 2); await go(mid[0] + 40, mid[1] + 20); await go(mid[0] + 140, mid[1] + 60); x('mouseup', 2); await rest(150); s = await state();
  check('the middle button pulls the ground along', Math.abs((before.x - s.x) * s.zoom - 140) < 3, [before.x, s.x]);
  before = s; x('keydown', 'Right'); await rest(400); x('keyup', 'Right'); await rest(150); s = await state();
  check('an arrow key moves the camera', s.x > before.x + 5, [before.x, s.x]);
  before = s; await rest(300); s = await state(); check('and lets it stop', Math.abs(s.x - before.x) < 0.01, [before.x, s.x]);

  await go(3, mid[1]); await rest(400); await go(...mid); s = await state();
  check('the mouse at the edge of the window scrolls', s.x < before.x - 5, [before.x, s.x]);
  before = s; await go(W - 40, mid[1]); x('mousemove', Math.round(ox + W + 120), Math.round(oy + mid[1])); await rest(1300); s = await state();
  check('a mouse that leaves the window has the camera roll on', s.x >= before.x, [before.x, s.x]);
  before = s; await rest(500); s = await state(); check('and stop after a moment', Math.abs(s.x - before.x) < 0.01, [before.x, s.x]);

  const spot = await js('const r = document.getElementById("minimap").getBoundingClientRect(); return [r.x + r.width * 0.6, r.y + r.height * 0.4]');
  await click(spot); const see = await js('const { x, y } = window.game.cam.middle(); return [x, y]');
  check('a click on the minimap goes there', Math.hypot(see[0] - 120, see[1] - 80) < 3, see);
  await key('1'); await js('window.game.speed = 1'); await click(spot, 3); s = await state();
  check('and a right-click sends the army', Math.hypot(s.goal[0] - 120, s.goal[1] - 80) < 3 && windows().length === quiet, s);
  before = s; await click(mid, 1, 'alt'); s = await state(); check('Alt + click gives a signal', s.signals === before.signals + 1, s);

  for (const k of KEYS) {
    await key(k, 350);
    await js('window.game?.clearSelection()'); await key('1'); s = await state(); // does the match hear the next key?
    check(`${k} stays in the match`, s.born === before.born && s.army > 0 && windows().length === quiet, s);
  }
  await key('F10', 300); s = await state(); check('F10 opens the menu', s.paused, s);
  await key('F10', 300); s = await state(); check('and closes it', !s.paused, s);
  if (picture) await page.shot(picture);
  const errors = await page.errors(); check('no errors', !errors.length, errors);
}

try {
  console.log(page.version);
  await play();
  console.log(failed ? `${failed} failed` : 'all passed');
} finally {
  await page.close();
}
process.exit(failed ? 1 : 0);
