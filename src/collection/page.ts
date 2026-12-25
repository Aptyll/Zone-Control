import { addPage } from '../menu/pages';
import { ITEMS } from './catalog';
import { pictureEl } from './pictures';
import { choose, myPicture, onCollectionChange, owns } from './store';

/** The profile pictures the player owns. A click wears one. */
function picturePicker(host: HTMLElement): void {
  const worn = myPicture();
  const grid = document.createElement('div');
  grid.className = 'pic-grid';
  grid.setAttribute('role', 'radiogroup');
  grid.setAttribute('aria-label', 'Profile picture');
  for (const i of ITEMS.filter((i) => i.slot === 'picture' && owns(i.id))) {
    const b = document.createElement('button');
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(i.id === worn));
    b.append(pictureEl(i.id, 96), i.name);
    b.addEventListener('click', () => choose('picture', i.id));
    grid.append(b);
  }
  host.replaceChildren(grid);
}

addPage({
  id: 'collection',
  title: 'Collection',
  mount(host) {
    host.innerHTML = '<div class="page-col"><section class="plate"><h3>Profile picture</h3><p>Shown next to your name.</p><div></div></section></div>';
    const list = host.querySelector<HTMLElement>('section div')!;
    const draw = () => {
      const at = [...list.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement);
      picturePicker(list);
      list.querySelectorAll('button')[at]?.focus();
    };
    draw();
    return onCollectionChange(draw);
  },
});
