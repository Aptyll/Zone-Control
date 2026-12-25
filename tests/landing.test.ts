import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ITEMS, unitOf } from '../src/collection/catalog';
import { STRUCT_STATS, ST } from '../src/config';
import { fill } from '../src/landing/facts';

const landing = readFileSync('index.html', 'utf8');
const game = readFileSync('play.html', 'utf8');
const missing = readFileSync('404.html', 'utf8');
/** The script in the head that runs before anything else. */
const firstScript = (page: string) => page.match(/<script>([\s\S]*?)<\/script>/)![1];
const first = firstScript(landing);

/** Opens the landing page at this address and tells where the visitor ends up. */
function visit(address: string, { title = 'Centerfall', stored = {} as Record<string, string>, blocked = false } = {}) {
  const url = new URL(address, 'https://aptyll.github.io/Zone-Control/');
  const root = { className: '' };
  let went: string | null = null;
  let reloads = 0;
  const location = { search: url.search, hash: url.hash, replace: (to: string) => (went = to), reload: () => reloads++ };
  const localStorage = {
    getItem(key: string) {
      if (blocked) throw new Error('storage is blocked');
      return stored[key] ?? null;
    },
  };
  new Function('document', 'location', 'localStorage', 'setTimeout', first)({ documentElement: root, title }, location, localStorage, (f: () => void) => f());
  return { went, state: root.className, reloads };
}

describe('the landing page sends old addresses of the game on to /play', () => {
  it.each([
    '?match=K7PQ2', '?bench', '?bench=1', '?autostart=normal&nofog&seed=5', '?renderer=2d', '?mode=ffa', '?quality=low&fps', '?art=forge',
    '?something-a-later-version-adds', '?utm_source=chat&match=K7PQ2',
  ])('%s', (search) => {
    expect(visit(search + '#x').went).toBe(`play${search}#x`);
    expect(visit(search).state).toBe('leaving');
  });

  it.each(['', '?', '#match', '?utm_source=chat&utm_medium=link', '?fbclid=abc', '?gclid=1&_ga=2', '?ref=friend', '?msclkid=1'])('but stays for "%s"', (address) => {
    expect(visit(address).went).toBeNull();
  });
});

describe('an address that does not exist', () => {
  it.each([
    ['/Zone-Control/play/', '/Zone-Control/play'], ['/Zone-Control/Play', '/Zone-Control/play'], ['/play/', '/play'],
    ['/Zone-Control/play', '/Zone-Control/play.html'], // never to itself, or the page would reload forever
    ['/Zone-Control/game', null], ['/Zone-Control/display', null],
  ])('%s', (pathname, to) => {
    let went: string | null = null;
    new Function('location', firstScript(missing))({ pathname, search: '?bench', hash: '', replace: (a: string) => (went = a) });
    expect(went).toBe(to && `${to}?bench`);
  });
});

describe('the landing page', () => {
  it('greets someone who has played before differently', () => {
    expect(visit('').state).toBe('');
    expect(visit('', { stored: { 'zc-tutorial-done': '1' } }).state).toBe('back');
    expect(visit('', { stored: { 'zc-mode': 'ffa' } }).state).toBe('back');
    expect(visit('', { blocked: true }).state).toBe('');
  });

  it('waits for the built page when the source is on show', () => {
    expect(visit('', { title: '%NAME%: a game' })).toEqual({ went: null, state: 'updating', reloads: 1 });
  });

  it('has an answer for every word the build fills in, taken from the config', () => {
    for (const page of [landing, game, missing]) expect(fill(page)).not.toMatch(/%[A-Z]/);
    expect(fill('%BUNKER_PRICE%')).toBe(STRUCT_STATS[ST.Bunker].cost.toLocaleString('en-US'));
    expect(fill('100% %NOT_A_WORD%')).toBe('100% %NOT_A_WORD%');
  });

  it('has every picture and film it asks for', () => {
    const files = [...landing.matchAll(/(?:src|srcset|href)="\.\/(src\/[^"]+)"/g)].map((m) => m[1]);
    expect(files.length).toBeGreaterThan(20);
    expect(files.filter((f) => !existsSync(f))).toEqual([]);
  });

  it('has a name, a place and a picture for every skin it shows', () => {
    const skins = [...landing.matchAll(/data-skin="(\w+)" data-scene="(\w+)" data-place="(%\w+%)" aria-pressed="\w+" aria-label="(%\w+%)"/g)];
    expect(skins.length).toBe(landing.split('data-skin="').length - 1);
    for (const [, finish, scene, place, name] of skins) {
      expect(name).toBe(`%SKIN_${finish.toUpperCase()}%`);
      expect(place).toBe(`%PLACE_${scene.toUpperCase()}%`);
      for (const kind of ['.avif', '.jpg', '-tall.avif', '-tall.jpg']) expect(existsSync(`src/landing/media/skin-${finish}${kind}`)).toBe(true);
    }
    // every background somebody can earn, once
    const places = ITEMS.filter((i) => i.scene && i.from !== 'start').map((i) => i.scene);
    expect(skins.map((s) => s[2]).sort()).toEqual(places.sort());
    expect(fill('%SKINS%')).toBe(String(ITEMS.filter((i) => unitOf(i.slot)).length));
    expect(fill('%PLACES%')).toBe(String(places.length));
  });

  it('keeps no picture or film that it no longer shows', () => {
    const shown = (file: string) => landing.includes(`/media/${file}"`) || landing.includes(`data-skin="${file.match(/^skin-(\w+?)(-tall)?\./)?.[1]}"`);
    expect(readdirSync('src/landing/media').filter((file) => !shown(file))).toEqual([]);
  });

  it('lights every tile of the board with the sign of the soldier it makes', () => {
    const page = fill(landing);
    const tiles = [0, 1, 2, 3].map((ring) => page.split(`href="#sign-${ring}" x=`).length - 1);
    expect(tiles).toEqual([24, 20, 12, 4]);
    for (const ring of [0, 1, 2, 3]) expect(page).toContain(`<symbol id="sign-${ring}"`);
  });

  it('has the colors of the game, so that nothing changes color behind the button', () => {
    const colors = (file: string) => new Map([...readFileSync(file, 'utf8').match(/:root \{([\s\S]*?)\n\}/)![1].matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
    const [page, hud] = [colors('src/landing/style.css'), colors('src/style.css')];
    const shared = [...page.keys()].filter((name) => hud.has(name));
    expect(shared).toContain('you');
    for (const name of shared) expect([name, page.get(name)]).toEqual([name, hud.get(name)]);
    // the name while the game loads, and the button of the page for wrong addresses
    for (const other of [game, missing]) expect(other).toContain(hud.get('you'));
  });

  it('stays out of search engines, like the game, until Noah launches it', () => {
    for (const page of [landing, game, missing]) expect(page).toContain('<meta name="robots" content="noindex" />');
  });
});
