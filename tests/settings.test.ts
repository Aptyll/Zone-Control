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

  it('sizes the interface to the window, and never past what fits', async () => {
    fakeStorage();
    const { scaleFor } = await import('../src/settings/uiScale');
    expect(scaleFor('auto', 1920, 950)).toBe(1);
    expect(scaleFor('auto', 1366, 630)).toBe(0.9);
    expect(scaleFor('auto', 2560, 1300)).toBe(1.25);
    expect(scaleFor('1.5', 1280, 700)).toBeCloseTo(1.25);
  });
});
