import './collection.css';
import { forgeUrl } from '../render/three/forge/url';
import { FIRST_BACKGROUND, FIRST_PICTURE, artOf, fits } from './catalog';

/**
 * The frame of a profile picture, `px` CSS pixels wide and high, with the cut corners of a player badge. Set `--edge`
 * on it, or on something around it, to give it a rim in a player's color, and `--rim` for how wide that is.
 */
export function frameEl(px: number, content: HTMLElement): HTMLElement {
  const el = document.createElement('span');
  el.className = 'pic';
  el.style.setProperty('--px', `${px}px`);
  el.append(content);
  return el;
}

function image(id: string): HTMLImageElement {
  const img = new Image();
  img.alt = '';
  img.draggable = false;
  img.src = forgeUrl(artOf(id));
  return img;
}

/** A profile picture. Somebody else's may come from a newer version of the game: then it is the first one. */
export const pictureEl = (id: string, px: number): HTMLElement => frameEl(px, image(fits('picture', id) ? id : FIRST_PICTURE));

/** What a background looks like, `width` by `height` CSS pixels. */
export function backgroundEl(id: string | null, width: number, height = Math.round((width * 9) / 16)): HTMLElement {
  const img = image(id ?? FIRST_BACKGROUND);
  img.className = 'bg-pic';
  img.style.cssText = `width:${width}px;height:${height}px`;
  return img;
}
