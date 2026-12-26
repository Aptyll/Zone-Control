import { TUTORIAL } from '../config';
import type { Camera } from '../render/camera';
import { signalHeight } from '../team/draw';
import type { Anchor } from './director';
import { SAFE } from './draw';

export interface Spot {
  x: number;
  y: number;
}

/** How a lesson is shown. */
export const LOOK = {
  /** Times as close as a match starts: for the first look at a bunker and at the soldiers, and for all of a nuke's blast. */
  close: 1.4,
  blast: 0.8,
  /** Seconds until the camera is there. */
  glide: 0.9,
  /** Two things that belong together take up this share of the free part of the screen at most. */
  fill: 0.8,
  /** It stays where it is if it would come closer or go back by less than this share. */
  near: 0.02,
} as const;

/** Whether a spot is clear of the panels, with `r` world units around it and `head` pixels above it. */
export function inView(cam: Camera, x: number, y: number, r = 0, head = 0): boolean {
  const pad = r * cam.zoom;
  const sx = cam.sx(x);
  const sy = cam.sy(y);
  return sx - pad > SAFE.left && sx + pad < cam.w - SAFE.right && sy - Math.max(pad, head) > SAFE.top && sy + pad < cam.h - SAFE.bottom;
}

/**
 * Where the camera has to go so that a lesson's target is clear of the panels, or null when it is already. Room for a
 * signal above it counts too. `along` belongs in the picture as well: the camera goes farther away for it, but not too far.
 * `closest` is how close it goes, in pixels per world unit.
 */
export function frame(cam: Camera, target: Exclude<Anchor, { kind: 'hud' }>, along: Spot | null, closest = cam.zoom): (Spot & { zoom: number }) | null {
  const { r, signal } = target.kind === 'point' ? target : { r: target.half, signal: 0 };
  const head = (zoom: number) => (signal ? signalHeight(signal, zoom) : 0);

  let { x, y } = target;
  let zoom = closest;
  let both = false;
  if (along) {
    const fit = Math.min(closest, (LOOK.fill * (cam.w - SAFE.left - SAFE.right)) / Math.abs(along.x - x), (LOOK.fill * (cam.h - SAFE.top - SAFE.bottom)) / (Math.abs(along.y - y) * cam.ky));
    both = fit >= TUTORIAL.minZoom;
    if (both) {
      zoom = fit;
      x = (along.x + x) / 2;
      y = (along.y + y) / 2;
    }
  }
  const seen = inView(cam, target.x, target.y, r, head(cam.zoom)) && (!both || inView(cam, along!.x, along!.y));
  if (seen && Math.abs(cam.zoom / zoom - 1) < LOOK.near) return null;
  // the prompt card covers the top, so center a bit below the middle of the screen, and never leave the target behind the card
  const middle = y - (SAFE.top - SAFE.bottom) / 2 / zoom;
  return { x, y: Math.min(middle, target.y - (SAFE.top + Math.max(head(zoom), r * zoom * cam.ky) - cam.h / 2) / (zoom * cam.ky)), zoom };
}
