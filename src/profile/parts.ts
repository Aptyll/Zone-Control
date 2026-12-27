import './profile.css';
import { UT } from '../config';
import { cratesWaiting, myPicture, onCollectionChange, pictureEl, playerLevel } from '../collection';
import { addPart } from '../menu/pages';
import { ink } from '../render/palette';
import { inTwo } from '../ui/format';
import { icon } from '../ui/icons';
import { portrait } from '../ui/portraits';
import { armyShape, smallGraph } from './graph';
import { allMatches, findMatch, matchDetails, onMatchesChange } from './matches';
import { medal } from './medals';
import type { Metal } from './milestones';
import { onProfileChange, playerName } from './profile';
import { milestonesOf } from './reached';
import { mainSoldier } from './stats';
import { MODE_NAMES, RESULT_NAMES, colorsOf, playerNames, rivals } from './text';

/** What the profile puts on other screens: the player's corner of the menu, the last match, and the end screen. */

addPart('player', 10, (host) => {
  const draw = () => {
    host.innerHTML = `<div><b></b><small>Level ${playerLevel().level}</small></div>`;
    host.dataset.tip = 'Your profile';
    host.querySelector('b')!.textContent = playerName();
    host.prepend(pictureEl(myPicture(), 40));
    host.classList.toggle('news', cratesWaiting() > 0);
  };
  draw();
  const stops = [onProfileChange(draw), onCollectionChange(draw)];
  return () => stops.forEach((stop) => stop());
});

addPart('home', 20, (host, { menu }) => {
  const draw = () => {
    const m = allMatches()[0];
    host.innerHTML = '';
    if (!m) return;
    host.innerHTML = `<h3>Your last match</h3><button class="last-match ${m.result}"><span></span><p><b>${RESULT_NAMES[m.result]}</b>${MODE_NAMES[m.mode]}, ${rivals(m)}</p>${icon('next')}${armyShape(m.shape)}</button>`;
    host.querySelector('span')!.append(portrait(mainSoldier(m.made) ?? UT.Trooper, colorsOf(m)[0], 52));
    host.querySelector('button')!.addEventListener('click', () => menu.open('match', m.id));
  };
  draw();
  return onMatchesChange(draw);
});

const METALS: Metal[] = ['bronze', 'steel', 'gold'];
const SHOWN = 3; // milestones on the end screen, the best one first and with its name

/** How the armies grew, as the way to everything else about this match. */
addPart('end', 10, (host, { game, menu }) => {
  game.recorder?.update(); // the match may have ended in this very frame
  const m = findMatch(game.recorder?.id ?? '');
  const d = m && matchDetails(m.id);
  if (!m || !d) return;
  host.innerHTML = `<button class="end-match">${smallGraph(d, { colors: colorsOf(m).map(ink), names: playerNames(m, d) }, 320, 90)}<span><small>Armies over time</small><b>Match details${icon('next')}</b></span></button>`;
  host.querySelector('button')!.addEventListener('click', () => {
    game.audio?.click();
    menu.open('match', m.id);
  });
});

addPart('honors', 10, (host, { game, menu }) => {
  game.recorder?.update();
  const best = milestonesOf(game.recorder?.id ?? '').reverse().sort((a, b) => METALS.indexOf(b.metal) - METALS.indexOf(a.metal));
  const more = best.length - SHOWN;
  host.classList.add('end-medals');
  host.innerHTML = best.slice(0, SHOWN).map((x, i) => (i ? `<button class="end-honor" aria-label="${x.name}" data-tip="${x.name}. ${x.goal}">${medal(x, 40)}</button>`
    : `<button class="end-honor" data-tip="${x.goal}">${medal(x, 48)}<b>${inTwo(x.name).join('<br>')}</b></button>`)).join('')
    + (more > 0 ? `<button class="end-honor more" data-tip="${more} more. See all of them">+${more}</button>` : '');
  host.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    game.audio?.click();
    menu.open('profile', 'milestones');
  }));
});
