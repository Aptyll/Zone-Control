import { interfaceSize } from './list';

/** The console needs at least this much room, in unscaled pixels. A chosen size shrinks until it fits. */
const ROOM = { width: 960, height: 560 };

/** Windows at least this high get the full size. The rest follows the window down to `least`, in steps, so the lines stay sharp. */
const SMALL = { full: 900, narrow: 1200, least: 0.85, step: 0.05 };

/** Size for "Automatic": smaller on laptops, where the console would hide the fight; larger on big monitors. */
export function autoScale(w: number, h: number): number {
  if (h >= 1700 && w >= 3000) return 1.5;
  if (h >= 1200 && w >= 2200) return 1.25;
  const fits = Math.min(h / SMALL.full, w < SMALL.narrow ? 0.9 : 1, 1);
  return Math.max(SMALL.least, Math.round(fits / SMALL.step) * SMALL.step);
}

export function scaleFor(choice: string, w: number, h: number): number {
  const want = choice === 'auto' ? autoScale(w, h) : Number(choice);
  return Math.max(0.6, Math.min(want, w / ROOM.width, h / ROOM.height));
}

let scale = 1;
/** How much the HUD is enlarged right now. Divide screen pixels by this to get HUD pixels. */
export const uiScale = (): number => scale;
/** Pixels that a picture in the HUD needs for each HUD pixel to be as sharp as the screen. */
export const sharpness = (): number => Math.min(3, (window.devicePixelRatio || 1) * scale);

/** Keeps the HUD at the chosen size. `onChange` runs now and whenever the size changes. */
export function applyUiScale(hud: HTMLElement, onChange: (scale: number) => void): void {
  let first = true;
  const update = () => {
    const next = scaleFor(interfaceSize.value, window.innerWidth, window.innerHeight);
    if (next === scale && !first) return;
    first = false;
    scale = next;
    hud.style.setProperty('--ui', String(scale));
    onChange(scale);
  };
  window.addEventListener('resize', update);
  interfaceSize.watch(update);
}
