import { beforeEach, describe, expect, it, vi } from 'vitest';

function fakeStorage(start: Record<string, string> = {}) {
  const data = { ...start };
  vi.stubGlobal('localStorage', { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v), removeItem: (k: string) => void delete data[k] });
  return data;
}

const load = async () => ({ ...(await import('../src/settings/store')), ...(await import('../src/settings/list')) });

describe('settings', () => {
  beforeEach(() => vi.resetModules());

  it('remembers changes, and stores nothing for defaults', async () => {
    const data = fakeStorage();
    const a = await load();
    a.cameraSpeed.set(1.5);
    a.edgeScroll.set(false);
    a.edgeScroll.set(true);
    expect(JSON.parse(data['zc-settings'])).toEqual({ cameraSpeed: 1.5 });
    vi.resetModules();
    expect((await load()).cameraSpeed.value).toBe(1.5);
  });

  it('falls back to defaults for damaged or outdated storage', async () => {
    fakeStorage({ 'zc-settings': '{"cameraSpeed":99,"healthBars":"gone","edgeScroll":"yes"}' });
    const a = await load();
    expect([a.cameraSpeed.value, a.healthBars.value, a.edgeScroll.value]).toEqual([1, 'damaged', true]);
    vi.resetModules();
    fakeStorage({ 'zc-settings': 'not json' });
    expect((await load()).cameraSpeed.value).toBe(1);
  });

  it('tells watchers now and on every change until stopped', async () => {
    fakeStorage();
    const { zoomSpeed } = await load();
    const seen: number[] = [];
    const stop = zoomSpeed.watch((v) => seen.push(v));
    zoomSpeed.set(2);
    zoomSpeed.set(2);
    stop();
    zoomSpeed.reset();
    expect(seen).toEqual([1, 2]);
  });

  it('gives every setting its own id', async () => {
    fakeStorage();
    const { ALL } = await load();
    expect(new Set(ALL.map((s) => s.def.id)).size).toBe(ALL.length);
  });

  it('has a picture for every option, or for none', async () => {
    fakeStorage();
    const { ALL } = await load();
    const { PICTURES } = await import('../src/settings/pictures');
    for (const [id, pictures] of Object.entries(PICTURES)) {
      const { control } = ALL.find((s) => s.def.id === id)!;
      expect(control.kind === 'choice' && control.options.map((o) => o.value).sort()).toEqual(Object.keys(pictures).sort());
    }
  });

  it('sizes the interface to the window, and never past what fits', async () => {
    fakeStorage();
    const { scaleFor } = await import('../src/settings/uiScale');
    expect(scaleFor('auto', 1920, 950)).toBe(1);
    // laptops: in steps with the height of the window, but the words stay readable
    expect(scaleFor('auto', 1440, 850)).toBeCloseTo(0.95);
    expect(scaleFor('auto', 1440, 790)).toBeCloseTo(0.9);
    expect(scaleFor('auto', 1536, 730)).toBeCloseTo(0.85);
    expect(scaleFor('auto', 1366, 630)).toBeCloseTo(0.85);
    expect(scaleFor('auto', 1100, 950)).toBeCloseTo(0.9); // narrow
    expect(scaleFor('auto', 2560, 1300)).toBe(1.25);
    expect(scaleFor('1.5', 1280, 700)).toBeCloseTo(1.25);
  });

  it('rounds what lines hang on to whole pixels of the screen', async () => {
    const { wholeDots } = await import('../src/settings/uiScale');
    // [pixels of the HUD, screen pixels in one of them, screen pixels that it fills]
    for (const [px, dots, fills] of [[1, 1, 1], [2, 0.85, 2], [76, 0.85, 65], [1, 1.25, 1], [2, 1.7, 3], [1, 0.4, 1], [148, 2.5, 370]]) {
      expect(wholeDots(px, dots) * dots, `${px} at ${dots}`).toBeCloseTo(fills);
    }
  });
});

describe('hotkeys', () => {
  beforeEach(() => vi.resetModules());
  const keys = () => import('../src/settings/keys');
  type Keys = Awaited<ReturnType<typeof keys>>;

  /** No key may give two orders in the same place. */
  function clashes(k: Keys): string[] {
    const out: string[] = [];
    for (const a of k.ACTIONS) {
      for (const b of k.ACTIONS) {
        if (a.id >= b.id || k.keyFor(a.id) !== k.keyFor(b.id)) continue;
        if (a.in[0] === 'global' || b.in[0] === 'global' || a.in.some((p) => b.in.includes(p))) out.push(`${a.id} ${b.id}`);
      }
    }
    return out;
  }

  it('starts with the original keys, without clashes', async () => {
    fakeStorage();
    const k = await keys();
    expect([k.keyFor('attack'), k.keyFor('army'), k.keyFor('build0'), k.keyFor('buyNuke')]).toEqual(['A', '1', 'Z', 'N']);
    expect(clashes(k)).toEqual([]);
  });

  it('swaps with whatever had the key', async () => {
    fakeStorage();
    const k = await keys();
    expect(k.bind('attack', 'D').map((a) => a.id)).toEqual(['deploy']);
    expect([k.keyFor('attack'), k.keyFor('deploy'), k.keyFor('unload')]).toEqual(['D', 'A', 'D']);
    k.resetKeys();
    expect(k.keyFor('attack')).toBe('A');
  });

  it('never leaves a clash or an action without a key, whatever is changed', async () => {
    const data = fakeStorage();
    const k = await keys();
    const pool = [...'QWERTYUIOPASDFGHJKLZXCVBNM1234567890', ' ', 'Tab', 'ArrowUp', 'ArrowLeft', ';', 'F2', 'F5', 'F9', 'Backspace'];
    let r = 7;
    const rand = (n: number) => (r = (r * 16807) % 2147483647) % n;
    for (let i = 0; i < 400; i++) {
      const id = k.ACTIONS[rand(k.ACTIONS.length)].id;
      const key = pool[rand(pool.length)];
      k.bind(id, key);
      expect(k.keyFor(id)).toBe(key);
      expect(clashes(k)).toEqual([]);
    }
    const before = k.ACTIONS.map((a) => k.keyFor(a.id));
    vi.resetModules();
    fakeStorage(data);
    const again = await keys();
    expect(again.ACTIONS.map((a) => again.keyFor(a.id))).toEqual(before);
  });

  it('has the two sets of StarCraft II, and leaves the camera and the groups alone', async () => {
    const data = fakeStorage();
    const k = await keys();
    expect(k.keySet()).toBe('standard');
    k.bind('zoomIn', 'F9');
    k.bind('zoomOut', 'Q');
    k.bind('attack', 'F');
    expect(k.keySet()).toBe(null);
    k.useKeySet('grid');
    expect(k.keySet()).toBe('grid');
    expect(['move', 'stop', 'hold', 'patrol', 'attack', 'rally', 'build0', 'nuke', 'zoomIn'].map(k.keyFor)).toEqual(['Q', 'W', 'E', 'R', 'T', 'Q', 'Z', 'G', 'F9']);
    expect(k.keyFor('zoomOut')).toBe('PageDown'); // Move needs the Q
    expect(clashes(k)).toEqual([]);
    vi.resetModules();
    fakeStorage(data);
    const again = await keys();
    expect(again.keySet()).toBe('grid');
    again.useKeySet('standard');
    expect([again.keySet(), again.keyFor('attack'), again.keyFor('zoomIn')]).toEqual(['standard', 'A', 'F9']);
  });

  it('repairs saved keys that clash and ignores nonsense', async () => {
    fakeStorage({ 'zc-settings': JSON.stringify({ hotkeys: { attack: 'S', gone: 'Q', hold: 5, patrol: 'Escape' } }) });
    const k = await keys();
    expect(clashes(k)).toEqual([]);
    expect([k.keyFor('attack'), k.keyFor('hold'), k.keyFor('patrol')]).toEqual(['A', 'H', 'P']);
  });

  it('knows F2 for the whole army, until the player gives that key to something else', async () => {
    fakeStorage();
    const k = await keys();
    expect([k.actionFor('global', '1'), k.actionFor('global', 'F2'), k.actionFor('army', 'F2')]).toEqual(['army', 'army', undefined]);
    k.bind('center', 'F2');
    expect([k.actionFor('global', '1'), k.actionFor('global', 'F2')]).toEqual(['army', 'center']);
  });

  it('gives away the F keys, except help, the frame rate, full screen and the developer tools', async () => {
    fakeStorage();
    const { canBind } = await keys();
    expect(Array.from({ length: 12 }, (_, i) => `F${i + 1}`).filter((f) => !canBind(f))).toEqual(['F1', 'F3', 'F11', 'F12']);
  });

  it('understands other keyboards', async () => {
    fakeStorage();
    const { keyName } = await keys();
    expect(keyName({ key: '&', code: 'Digit1' })).toBe('1'); // French
    expect(keyName({ key: 'ф', code: 'KeyA' })).toBe('A'); // Russian
    expect(keyName({ key: 'a', code: 'KeyQ' })).toBe('A'); // French: the key that says A
    expect(keyName({ key: 'A', code: 'KeyA' })).toBe('A');
    expect(keyName({ key: 'ㅁ', code: 'KeyA' })).toBe('A'); // Korean
    expect(keyName({ key: 'Process', code: 'KeyA' })).toBe('A'); // while Chinese or Japanese is typed
  });
});

describe('the picture of the keyboard', () => {
  beforeEach(() => vi.resetModules());
  const layout = () => import('../src/settings/layout');

  it('starts as a US keyboard', async () => {
    const { keyAt } = await layout();
    expect(['KeyA', 'Digit1', 'Space', 'PageUp', 'ArrowLeft', 'Semicolon'].map(keyAt)).toEqual(['A', '1', ' ', 'PageUp', 'ArrowLeft', ';']);
  });

  it('learns where the letters are from the keys that are pressed', async () => {
    const german = await layout();
    german.learn('KeyY', 'z');
    expect(['KeyY', 'KeyZ', 'KeyX'].map(german.keyAt)).toEqual(['Z', 'Y', 'X']);
    vi.resetModules();
    const french = await layout();
    for (const [code, key] of [['KeyQ', 'a'], ['KeyW', 'Z'], ['Semicolon', 'm']]) french.learn(code, key);
    expect(['KeyQ', 'KeyA', 'KeyW', 'KeyZ', 'Semicolon'].map(french.keyAt)).toEqual(['A', 'Q', 'Z', 'W', 'M']);
    vi.resetModules();
    const russian = await layout();
    russian.learn('KeyA', 'ф'); // orders go by the place of the key there, so the picture says A
    expect(russian.keyAt('KeyA')).toBe('A');
  });

  it('has a key for everything a player can do', async () => {
    const [{ ACTIONS, keyFor }, { keyAt }] = [await import('../src/settings/keys'), await layout()];
    const drawn = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => `Key${c}`).concat([...'0123456789'].map((d) => `Digit${d}`), 'Space', 'Tab', 'Backspace', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight').map(keyAt);
    expect(ACTIONS.filter((a) => !drawn.includes(keyFor(a.id))).map((a) => a.id)).toEqual(['spot1', 'spot2', 'spot3', 'spot4']); // the F keys stand at its upper right
  });
});

describe('player colors', () => {
  // how the three kinds of color blindness see linear light (Machado and others, 2009, full strength)
  const SEE: Record<string, number[][]> = {
    none: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
    tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
  };
  const mul = (m: number[][], v: number[]) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  const oklab = (hex: string, kind: string) => {
    const lin = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    const seen = mul(SEE[kind], lin).map((v) => Math.max(0, Math.min(1, v)));
    const lms = mul([[0.4122, 0.5363, 0.0514], [0.2119, 0.6807, 0.1074], [0.0883, 0.2817, 0.63]], seen).map(Math.cbrt);
    return mul([[0.2105, 0.7936, -0.0041], [1.978, -2.4286, 0.4506], [0.0259, 0.7828, -0.8087]], lms);
  };
  /** The differences between every two partners, or between every two players of different teams, times 100. */
  const pairs = (colors: string[], size: number, kind: string, partners: boolean) => {
    const seen = colors.map((c) => oklab(c, kind));
    return seen.flatMap((a, i) => seen.flatMap((b, j) => (j > i && (Math.floor(i / size) === Math.floor(j / size)) === partners
      ? [100 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])] : [])));
  };
  const closest = (colors: string[], size: number, kind: string) => Math.min(...pairs(colors, size, kind, false));

  it.each(Object.keys(SEE))('keeps teams apart in the color-blind friendly set: %s', async (kind) => {
    fakeStorage();
    const { MODES } = await import('../src/config');
    expect(closest(MODES.teams.safeColors, 2, kind)).toBeGreaterThan(16);
    expect(closest(MODES.ffa.safeColors, 1, kind)).toBeGreaterThan(18);
  });

  it.each(['colors', 'safeColors'] as const)('makes partners look more like each other than like any enemy: %s', async (set) => {
    fakeStorage();
    const { MODES } = await import('../src/config');
    const partners = pairs(MODES.teams[set], 2, 'none', true);
    expect(Math.max(...partners)).toBeLessThan(closest(MODES.teams[set], 2, 'none') - 2);
    expect(Math.min(...partners)).toBeGreaterThan(9); // but still two players
  });
});

it('sizes HUD styles by the HUD box, not the window, so the interface size setting reaches them', async () => {
  const { readFileSync } = await import('node:fs');
  for (const file of ['src/style.css', 'src/settings/settings.css', 'src/tutorial/tutorial.css', 'src/ui/scoreboard.css', 'src/team/team.css']) {
    const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css.match(/\d(vw|vh)\b|@media[^{]*(width|height)/g), `${file}: use cqw, cqh and @container hud`).toBeNull();
  }
});

describe('health bars of buildings', () => {
  it('show when a building is hurt or marked, and on every finished one only when the player wants that', async () => {
    const { healthBars } = await import('../src/settings/list');
    const { buildingBarShown } = await import('../src/render/palette');
    const seen = (value: 'damaged' | 'always' | 'never') => {
      healthBars.set(value);
      const bunker = (hp: number, built = true) => ({ hp, maxHp: 1000, built, progress: built ? 1 : 0.5 });
      return [buildingBarShown(bunker(1000), false), buildingBarShown(bunker(550, false), true), buildingBarShown(bunker(1000), true), buildingBarShown(bunker(900), false), buildingBarShown(bunker(500, false), false)];
    };
    // whole, a site nobody shot at (half built, so a little over half of its health), selected, hurt, a site that was hit
    expect(seen('damaged')).toEqual([false, false, true, true, true]);
    expect(seen('never')).toEqual([false, false, true, true, true]);
    expect(seen('always')).toEqual([true, false, true, true, true]);
    healthBars.set('damaged');
  });
});
