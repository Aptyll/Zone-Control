/** Fullscreen is not a saved setting: browsers only allow it right after a click. */

export const canFullscreen = (): boolean => typeof document !== 'undefined' && !!document.fullscreenEnabled;
export const isFullscreen = (): boolean => !!document.fullscreenElement;

export async function setFullscreen(on: boolean): Promise<void> {
  try {
    if (!on) {
      await document.exitFullscreen();
      return;
    }
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    // Esc cancels orders in this game. Where the browser allows it, Esc keeps doing that and holding it leaves fullscreen.
    await (navigator as Navigator & { keyboard?: { lock?: (keys: string[]) => Promise<void> } }).keyboard?.lock?.(['Escape']);
  } catch {
    /* refused by the browser: stay as we are */
  }
}
