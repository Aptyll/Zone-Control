import { pictureEl } from '../collection/pictures';
import { myPicture, playerLevel } from '../collection/store';
import { playerName } from '../profile/profile';

/** Picture, name and level of someone who has played here before. Its own file, because most visitors never need it. */
export function greet(host: HTMLElement): void {
  const words = document.createElement('span');
  words.append('Welcome back, ', Object.assign(document.createElement('b'), { textContent: playerName() }));
  words.append(Object.assign(document.createElement('small'), { textContent: `Level ${playerLevel().level}` }));
  host.replaceChildren(pictureEl(myPicture(), 58), words);
}
