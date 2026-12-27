import { interfaceSize } from './list';

/** The console needs at least this much room, in unscaled pixels. A chosen size shrinks until it fits. */
const ROOM = { width: 960, height: 560 };

/** The orders get small keys in a HUD that is narrower than this, in unscaled pixels, so that they leave room for the selection panel. */
const SLIM = 1560;

/** Below this scale the small words are clearly larger than the rest of the HUD, so that they can still be read, and need more room. */
const SHRUNK = 0.95;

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

/** Sizes that edges and lines of the HUD hang on (style.css). They are rounded to whole pixels of the screen, so that all of them are sharp. */
const EDGES = ['--half', '--thin', '--thick', '--cut', '--rim', '--cell', '--slim', '--map', '--unit', '--panel', '--tab', '--ledge'];

let small = false;
/** Whether the orders have small keys, because the window is narrow. */
export const slimKeys = (): boolean => small;

/** The nearest size in the HUD that fills whole pixels of the screen, at least one. `dots` is how many of them one HUD pixel has. */
export const wholeDots = (px: number, dots: number): number => Math.max(1, Math.round(px * dots)) / dots;

/** The same, but never smaller, for what has to hold words. */
export const enoughDots = (px: number, dots: number): number => Math.ceil(Number((px * dots).toFixed(2))) / dots;

/**
 * Whether the browser can lay the HUD out at its real size (`zoom`) and counts positions and the conditions of containers
 * in it like in a scaled one. Where it cannot, the finished HUD is scaled like a picture, which blurs its lines a little.
 */
function canZoom(): boolean {
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;visibility:hidden;width:100px;height:1px;zoom:2;container:zooming/size';
  box.innerHTML = '<style>#zooming{display:block;width:9px;height:1px}@container zooming (max-width:150px){#zooming{width:10px}}</style><i id="zooming"></i>';
  document.body.append(box);
  const probe = box.lastElementChild as HTMLElement;
  const can = probe.offsetWidth === 10 && Math.round(probe.getBoundingClientRect().width) === 20;
  box.remove();
  return can;
}

/** Keeps the HUD at the chosen size. `onChange` runs now and whenever the size changes. */
export function applyUiScale(hud: HTMLElement, onChange: (scale: number) => void): void {
  let shown = '';
  const base = getComputedStyle(document.documentElement);
  const zooms = canZoom();
  hud.classList.toggle('zooms', zooms);
  const update = () => {
    const next = scaleFor(interfaceSize.value, window.innerWidth, window.innerHeight);
    // in pixels, because Safari compares the conditions of a zoomed container that is 100% wide with the wrong size
    const [width, height] = [window.innerWidth, window.innerHeight].map((v) => `${v / next}px`);
    if (zooms) Object.assign(hud.style, { width, height });
    hud.style.setProperty('--room', width);
    const dots = next * (window.devicePixelRatio || 1);
    const slim = window.innerWidth / next < SLIM;
    if (shown === `${next} ${dots} ${slim}`) return;
    shown = `${next} ${dots} ${slim}`;
    scale = next;
    small = slim;
    hud.classList.toggle('slim', slim);
    hud.classList.toggle('shrunk', next < SHRUNK);
    hud.style.setProperty('--ui', String(scale));
    hud.style.setProperty('--dot', `${1 / dots}px`);
    for (const name of EDGES) hud.style.setProperty(name, `${wholeDots(parseFloat(base.getPropertyValue(name)), dots)}px`);
    onChange(scale);
  };
  window.addEventListener('resize', update);
  interfaceSize.watch(update);
}
