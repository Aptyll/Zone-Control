/**
 * Opens the game in Firefox or in WebKit, the engine of Safari. Playwright only has Chromium here, so this talks to
 * the two browsers themselves (WebDriver). They draw on a screen that nobody sees, without a graphics card.
 *
 *   tools/other-browsers.sh            installs both, once per machine
 *   node tools/other-browsers.mjs webkit http://localhost:5199/ /tmp/shots/webkit wait=4000 shot=menu click=.menu-player shot=profile
 *
 * Steps: wait=<ms>  shot=<name>  click=<css>  hover=<css>  key=<Escape, Enter or text>  file=<css>@<path>  js=<body of a function>
 * Env: W and H for the size of the page, STORE=<JSON file with entries for localStorage>, and RENDERER=three for the real
 * look: without a graphics card Firefox gets the flat view otherwise.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const DIR = process.env.BROWSERS ?? '/opt/other-browsers';
const KEYS = { Escape: '\uE00C', Enter: '\uE007', Tab: '\uE004' };
export const BROWSERS = {
  firefox: {
    port: 4544, screen: ':78', driver: [`${DIR}/geckodriver/bin/geckodriver`, '--port', '4544', '--binary', `${DIR}/firefox/bin/FirefoxApp/firefox`],
    env: { MOZ_X11_EGL: '1' },
    wants: (home) => ({ 'moz:firefoxOptions': { prefs: {
      'network.proxy.type': 0, 'webgl.force-enabled': true, 'webgl.forbid-software': false,
      'browser.download.folderList': 2, 'browser.download.dir': home, 'browser.helperApps.neverAsk.saveToDisk': 'application/json',
    } } }),
  },
  webkit: {
    port: 4545, screen: ':77', driver: ['WebKitWebDriver', '--port=4545'],
    env: { WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: '1' }, // the sandbox does not start as root
    wants: () => ({ 'webkitgtk:browserOptions': { binary: '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', args: ['--automation'] } }),
  },
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Starts `name` ("firefox" or "webkit") with an empty profile and opens `url`. Call `close` when done. */
export async function openBrowser(name, url, { width = 1440, height = 900, store = {} } = {}) {
  const b = BROWSERS[name];
  const home = `/tmp/other-browsers-${name}`;
  rmSync(home, { recursive: true, force: true });
  mkdirSync(home, { recursive: true });
  const log = openSync(`${home}/log.txt`, 'a');
  const env = { ...process.env, HOME: home, XDG_DOWNLOAD_DIR: home, DISPLAY: b.screen, LIBGL_ALWAYS_SOFTWARE: '1', ...b.env };
  for (const k of Object.keys(env)) if (/_proxy$/i.test(k)) delete env[k]; // the game is on this machine
  const started = [['Xvfb', b.screen, '-screen', '0', '2600x1800x24', '-nolisten', 'tcp'], b.driver].map(([cmd, ...args]) => spawn(cmd, args, { env, stdio: ['ignore', log, log] }));
  let session = '';
  const call = async (method, path, body) => {
    const answer = await fetch(`http://127.0.0.1:${b.port}/session${session}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const { value } = await answer.json();
    if (value?.error) throw new Error(`${value.error}: ${value.message}`);
    return value;
  };
  const close = async () => {
    if (session) await call('DELETE', '').catch(() => {});
    started.reverse().forEach((p) => p.kill());
  };
  const js = (script, ...args) => call('POST', '/execute/sync', { script, args });
  const act = (...sources) => call('POST', '/actions', { actions: sources });
  const find = async (css) => Object.values(await call('POST', '/element', { using: 'css selector', value: css }))[0];
  try {
    let made;
    for (let i = 0; !made; i++) {
      await sleep(400);
      made = await call('POST', '', { capabilities: { alwaysMatch: b.wants(home) } }).catch((e) => { if (i > 20 || !(e instanceof TypeError)) throw e; }); // TypeError: the driver is not up yet
    }
    session = `/${made.sessionId}`;
    await call('POST', '/url', { url });
    if (Object.keys(store).length) {
      await js('localStorage.clear(); for (const [k, v] of Object.entries(arguments[0])) localStorage.setItem(k, v);', store);
      await call('POST', '/url', { url });
    }
    for (let i = 0; i < 2; i++) { // the page should have this size, without the browser's own bars
      const [w, h, W, H] = await js('return [innerWidth, innerHeight, outerWidth, outerHeight]');
      if (w !== width || h !== height) await call('POST', '/window/rect', { x: 0, y: 0, width: width + W - w, height: height + H - h });
      await sleep(300);
    }
    await js('window.__errors = []; for (const t of ["error", "unhandledrejection"]) addEventListener(t, (e) => __errors.push(String(e.message ?? e.reason)));');
  } catch (e) {
    await close();
    throw e;
  }
  return {
    home, js, close, version: `${name} ${await js('return navigator.userAgent')}`,
    /** What went wrong in the page since it opened. */
    errors: () => js('return window.__errors ?? []'), // gone after a reload
    shot: async (file) => writeFileSync(file, Buffer.from(await call('GET', '/screenshot'), 'base64')),
    click: async (css) => call('POST', `/element/${await find(css)}/click`, {}),
    file: async (css, path) => call('POST', `/element/${await find(css)}/value`, { text: path }),
    async hover(css) {
      const [x, y] = await js('const r = document.querySelector(arguments[0]).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]', css);
      await act({ type: 'pointer', id: 'mouse', actions: [{ type: 'pointerMove', duration: 0, x: Math.round(x), y: Math.round(y) }] });
    },
    key: (text) => act({ type: 'key', id: 'keys', actions: (KEYS[text] ? [KEYS[text]] : [...text]).flatMap((value) => [{ type: 'keyDown', value }, { type: 'keyUp', value }]) }),
  };
}

async function main() {
  const [name, address, prefix, ...steps] = process.argv.slice(2);
  if (!BROWSERS[name] || !prefix) throw new Error('usage: node tools/other-browsers.mjs firefox|webkit <address> <start of the picture names> [steps]');
  const url = new URL(createRequire(import.meta.url)('./game-url.cjs')(address));
  if (process.env.RENDERER) url.searchParams.set('renderer', process.env.RENDERER);
  const { W = 1440, H = 900, STORE } = process.env;
  const page = await openBrowser(name, url.href, { width: +W, height: +H, store: STORE ? JSON.parse(readFileSync(STORE, 'utf8')) : {} });
  try {
    console.log(page.version);
    for (const step of steps) {
      const [, what, arg] = step.match(/^(\w+)=(.*)$/s);
      if (what === 'wait') await sleep(+arg);
      else if (what === 'shot') { await sleep(400); await page.shot(`${prefix}-${arg}.png`); console.log(`${prefix}-${arg}.png`); }
      else if (what === 'js') console.log(JSON.stringify(await page.js(arg)));
      else if (what === 'file') await page.file(...arg.split('@'));
      else await page[what](arg);
    }
    const errors = await page.errors();
    console.log(errors.length ? `ERRORS ${JSON.stringify(errors)}` : 'no errors');
    if (errors.length) process.exitCode = 1;
  } finally {
    await page.close();
  }
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
