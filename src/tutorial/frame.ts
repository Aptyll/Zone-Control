import { TUTORIAL } from '../config';
import type { Camera } from '../render/camera';
import { signalHeight } from '../team/draw';
import type { Anchor } from './director';
import { SAFE } from './draw';

/** Whether a spot is clear of the panels, with `r` world units around it and `head` pixels above it. */
export function inView(cam: Camera, x: number, y: number, r = 0, head = 0): boolean {
  const pad = r * cam.zoom;
  const sx = cam.sx(x);
  const sy = cam.sy(y);
  return sx - pad > SAFE.left && sx + pad < cam.w - SAFE.right && sy - Math.max(pad, head) > SAFE.top && sy + pad < cam.h - SAFE.bottom;
}

/**
 * Where the camera has to go so that a lesson's target is clear of the panels, or null when it is already. Room for a
 * signal above it counts too. The player's own soldiers, whose middle is `army`, stay in view if that takes little zoom.
 */
export function frame(cam: Camera, target: Exclude<Anchor, { kind: 'hud' }>, army: { x: number; y: number } | null): { x: number; y: number; zoom: number } | null {
  const { r, signal } = target.kind === 'point' ? target : { r: target.half, signal: 0 };
  const head = (zoom: number) => (signal ? signalHeight(signal, zoom) : 0);
  if (inView(cam, target.x, target.y, r, head(cam.zoom))) return null;

  let { x, y } = target;
  let { zoom } = cam;
  if (army) {
    const viewW = (cam.w - SAFE.left - SAFE.right) / zoom;
    const viewH = (cam.h - SAFE.top - SAFE.bottom) / zoom;
    const fit = Math.min(1, (viewW * 0.8) / Math.abs(army.x - x), (viewH * 0.8) / Math.abs(army.y - y));
    if (zoom * fit >= TUTORIAL.minZoom) {
      zoom *= fit;
      x = (army.x + x) / 2;
      y = (army.y + y) / 2;
    }
  }
  // the prompt card covers the top, so center a bit below the middle of the screen, and never leave the target behind the card
  const middle = y - (SAFE.top - SAFE.bottom) / 2 / zoom;
  return { x, y: Math.min(middle, target.y - (SAFE.top + Math.max(head(zoom), r * zoom * cam.ky) - cam.h / 2) / (zoom * cam.ky)), zoom };
}
