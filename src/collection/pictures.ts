import './collection.css';
import { forgeUrl } from '../render/three/forge/url';
import { FIRST_PICTURE, fits } from './catalog';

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

/** A profile picture. Somebody else's may come from a newer version of the game: then it is the first one. */
export function pictureEl(id: string, px: number): HTMLElement {
  const img = new Image();
  img.alt = '';
  img.draggable = false;
  img.src = forgeUrl(`pictures/${(fits('picture', id) ? id : FIRST_PICTURE).slice('pic.'.length)}.webp`);
  return frameEl(px, img);
}
