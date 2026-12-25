import './collection.css';
import { forgeUrl } from '../render/three/forge/files';
import { FIRST_PICTURE, fits } from './catalog';

/**
 * A profile picture, `px` CSS pixels wide and high. It has the cut corners of a player badge; set `--edge` on it to
 * give it a rim in a player's color. Somebody else's picture may come from a newer version of the game: then it is
 * the first one.
 */
export function pictureEl(id: string, px: number): HTMLElement {
  const el = document.createElement('span');
  el.className = 'pic';
  el.style.setProperty('--px', `${px}px`);
  const img = new Image();
  img.alt = '';
  img.draggable = false;
  img.src = forgeUrl(`pictures/${(fits('picture', id) ? id : FIRST_PICTURE).slice('pic.'.length)}.webp`);
  el.append(img);
  return el;
}
