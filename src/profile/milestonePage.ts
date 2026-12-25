import { honorOf } from '../collection/catalog';
import { pictureEl } from '../collection/pictures';
import type { Menu } from '../menu/menu';
import { icon } from '../ui/icons';
import { allMatches, findMatch, matchDetails } from './matches';
import { medal } from './medals';
import { MILESTONES, MILESTONE_GROUPS, progress, type Milestone } from './milestones';
import { milestoneReached, reachedAt } from './reached';
import { dayName, number } from './text';

/** The milestones on the profile: what the player has done, and what there is to do. */

/** The profile picture that a milestone gives. */
function gift(x: Milestone): string {
  const item = honorOf(x.id);
  return item ? `<span class="milestone-gift" data-tip="${milestoneReached(x.id) ? 'Gave' : 'Gives'} the profile picture ${item.name}">${pictureEl(item.id, 48).outerHTML}</span>` : '';
}

function card(x: Milestone): string {
  const got = reachedAt(x.id);
  const text = `<p><b>${x.name}</b>${x.goal}`;
  if (got) {
    const day = `<small>${got.at ? dayName(got.at) : 'Done'}</small></p>`;
    return findMatch(got.match)
      ? `<button class="milestone reached" data-match="${got.match}">${medal(x, 60)}${text}${day}${gift(x)}${icon('next')}</button>`
      : `<div class="milestone reached">${medal(x, 60)}${text}${day}${gift(x)}</div>`;
  }
  const have = x.need > 1 ? progress(x, allMatches(), matchDetails) : 0;
  const bar = x.need > 1 ? `<small class="milestone-bar"><i><i style="width:${(100 * have) / x.need}%"></i></i>${number(have)} of ${number(x.need)}</small>` : '';
  return `<div class="milestone">${medal(x, 60, false)}${text}${bar}</p>${gift(x)}</div>`;
}

const got = (list: readonly Milestone[]): number => list.filter((x) => milestoneReached(x.id)).length;

/** The sections with these titles, or all of them. */
export function milestoneGroups(host: HTMLElement, menu: Menu, titles = MILESTONE_GROUPS.map((g) => g.title)): void {
  host.insertAdjacentHTML('beforeend', MILESTONE_GROUPS.filter((g) => titles.includes(g.title)).map((g) =>
    `<section class="plate milestones"><h3>${g.title}<small>${got(g.list)} of ${g.list.length}</small></h3><div>${g.list.map(card).join('')}</div></section>`).join(''));
  host.querySelectorAll<HTMLElement>('[data-match]').forEach((b) => b.addEventListener('click', () => menu.open('match', b.dataset.match)));
}

/** "7 of 27 reached" */
export const milestoneCount = (): string => `<span class="milestone-count"><b>${got(MILESTONES)}</b> of ${MILESTONES.length} reached</span>`;
