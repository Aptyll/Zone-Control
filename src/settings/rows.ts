import type { Game } from '../game';
import type { CustomRow } from './screen';

/** Rows of the settings screen for things that keep their own value and draw their own control. */
export function customRows(_game: Game): CustomRow[] {
  return [
    {
      section: 'display',
      label: 'Performance test',
      hint: 'Times your computer in a big battle for about a minute. A match in progress ends.',
      mount(host) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'slab words';
        b.textContent = 'Test my computer';
        b.addEventListener('click', () => location.assign('?bench'));
        host.append(b);
      },
    },
  ];
}
