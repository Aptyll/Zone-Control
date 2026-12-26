import { icon, type IconName } from '../ui/icons';
import type { Milestone } from './milestones';

/**
 * Medals for milestones: a six-sided plate of bronze, steel or gold with a sign on it. The pips at the bottom say the
 * metal once more, for everybody who cannot tell the colors apart. Original art, drawn like the icons of the HUD.
 */

/** Signs that the HUD has no icon for, cut like those in ui/icons.ts and on the same 24 x 24 grid. */
const SIGNS = {
  tutorial: '<path d="M12 4L1 9.2l11 5.2zM5.5 13l6.5 3.1v4.4L5.5 17.4z"/><path class="d" d="M12 4l11 5.2-11 5.2zM18.5 13L12 16.1v4.4l6.5-3.1zM20.7 11.5h1.8v6h-1.8z"/>',
  match: '<g transform="rotate(45 12 12)"><path d="M12-1.5L10.3 1v14H12z"/><path class="d" d="M12-1.5L13.7 1v14H12z"/><path d="M7.7 15.7h8.6v2H7.7zM11 18.4h2v5h-2z"/></g><g transform="rotate(-45 12 12)"><path d="M12-1.5L10.3 1v14H12z"/><path class="d" d="M12-1.5L13.7 1v14H12z"/><path d="M7.7 15.7h8.6v2H7.7zM11 18.4h2v5h-2z"/></g>',
  win: '<path d="M6.5 2.5H12v13L9 13.7 6.5 9.5zM11 15.5h1v3h-1zM7 19h5v2.8H5.5z"/><path class="d" d="M17.5 2.5H12v13l3-1.8 2.5-4.2zM13 15.5h-1v3h1zM17 19h-5v2.8h6.5zM5.3 4H2l1 5.2 3.2 2-1-2.5-1-.7L4 6h1.3zM18.7 4H22l-1 5.2-3.2 2 1-2.5 1-.7L20 6h-1.3z"/>',
  comeback: '<path class="d" d="M1.5 4.5h3.2l4.5 8-2 4z"/><path d="M7.2 16.5l5.8-6.7 3 2.9 3-3.7-2.3-1.9 5.8-3.1-.6 7.3-1.5-1.2L16.2 16l-3-3-4.7 5.6z"/>',
  soldiers: '<path d="M12 1.2L7.7 5.5 12 9.8zM5.5 7.7L1.2 12 5.5 16.3zM18.5 7.7L14.2 12 18.5 16.3zM12 14.2L7.7 18.5 12 22.8z"/><path class="d" d="M12 1.2L16.3 5.5 12 9.8zM5.5 7.7L9.8 12 5.5 16.3zM18.5 7.7L22.8 12 18.5 16.3zM12 14.2L16.3 18.5 12 22.8z"/>',
  army: '<path class="d" d="M2.8 7.5h4v2.8l-1.2 1.44h-1.6l-1.2-1.44zM1.2 17.1l.8-3.6 1.6-.96h2.4l1.6 .96 .8 3.6zM17.2 7.5h4v2.8l-1.2 1.44h-1.6l-1.2-1.44zM15.6 17.1l.8-3.6 1.6-.96h2.4l1.6 .96 .8 3.6z"/><path d="M8.88 4.5h6.25v4.38l-1.88 2.25h-2.5l-1.88-2.25zM6.38 19.5l1.25-5.63 2.5-1.5h3.75l2.5 1.5 1.25 5.63z"/>',
  wreck: '<path d="M7.86 2L2 7.86 2 16.14 7.86 22 9.3 21.5 11.2 15.5 7.5 12 11.5 7.5 9.5 2z"/><path class="d" d="M12.5 2L14.5 8 10.8 11.8 14.3 15.2 12.3 22 16.14 22 22 16.14 22 7.86 16.14 2z"/>',
  tally: '<path class="d" d="M4 3.5h2.5v17H4zM8.8 3.5h2.5v17H8.8zM13.5 3.5H16v17h-2.5zM18.2 3.5h2.5v17h-2.5z"/><path d="M1 16.8L22 5.5l1 2.2L2 19z"/>',
  ball: '<path class="d" d="M2 19.5h9V22H2zM5.2 2.5h12.5v7h-2.2V5H9l-1.5 1.8V18H5.2z"/><path d="M14.53 10L18.67 10 21.6 12.93 21.6 17.07 18.67 20 14.53 20 11.6 17.07 11.6 12.93z"/>',
  shield: '<path d="M12 1.8L4 4.8v2.4l8 4.5zM4 9.7v3.2l8 4.5v-3.2zM4.8 15.7L12 22.2v-2.4z"/><path class="d" d="M12 1.8l8 3v2.4l-8 4.5zM20 9.7v3.2l-8 4.5v-3.2zM19.2 15.7L12 22.2v-2.4z"/>',
  laurel: '<path d="M12 10.5L12 4.3 10.47 8.4zM12 10.5L17.9 8.58 13.53 8.4zM12 10.5L15.64 15.52 14.47 11.3zM12 10.5L8.36 15.52 12 13.1zM12 10.5L6.1 8.58 9.53 11.3z"/><path class="d" d="M12 10.5L12 4.3 13.53 8.4zM12 10.5L17.9 8.58 14.47 11.3zM12 10.5L15.64 15.52 12 13.1zM12 10.5L8.36 15.52 9.53 11.3zM12 10.5L6.1 8.58 10.47 8.4z"/><path class="d" transform="translate(4.5 4.8) rotate(20)" d="M0-3.4L1.6 0 0 3.4-1.6 0z"/><path class="d" transform="translate(19.5 4.8) rotate(-20)" d="M0-3.4L1.6 0 0 3.4-1.6 0z"/><path class="d" transform="translate(2.9 9.5) rotate(0)" d="M0-3.4L1.6 0 0 3.4-1.6 0z"/><path class="d" transform="translate(21.1 9.5) rotate(0)" d="M0-3.4L1.6 0 0 3.4-1.6 0z"/><path class="d" transform="translate(3.5 14.3) rotate(-22)" d="M0-3.4L1.6 0 0 3.4-1.6 0z"/><path class="d" transform="translate(20.5 14.3) rotate(22)" d="M0-3.4L1.6 0 0 3.4-1.6 0z"/><path class="d" transform="translate(6.2 18.4) rotate(-48)" d="M0-3.4L1.6 0 0 3.4-1.6 0z"/><path class="d" transform="translate(17.8 18.4) rotate(48)" d="M0-3.4L1.6 0 0 3.4-1.6 0z"/><path class="d" transform="translate(10 21) rotate(-75)" d="M0-3.4L1.6 0 0 3.4-1.6 0z"/><path class="d" transform="translate(14 21) rotate(75)" d="M0-3.4L1.6 0 0 3.4-1.6 0z"/>',
  rounds: '<path d="M4 1.5L2 4.5 1.5 7.5H4zM1.5 9H4V19H1V10.8zM1 20.5H4V22.7H1zM12 1.5L10 4.5 9.5 7.5H12zM9.5 9H12V19H9V10.8zM9 20.5H12V22.7H9zM20 1.5L18 4.5 17.5 7.5H20zM17.5 9H20V19H17V10.8zM17 20.5H20V22.7H17z"/><path class="d" d="M4 1.5L6 4.5 6.5 7.5H4zM4 9H6.5L7 10.8V19H4zM4 20.5H7V22.7H4zM12 1.5L14 4.5 14.5 7.5H12zM12 9H14.5L15 10.8V19H12zM12 20.5H15V22.7H12zM20 1.5L22 4.5 22.5 7.5H20zM20 9H22.5L23 10.8V19H20zM20 20.5H23V22.7H20z"/>',
  storm: '<path d="M2 2.5h20l-2.5 3.7h-15zM8.5 12.5h10l-3 3.7H11z"/><path class="d" d="M5.5 7.5H21l-3 3.7H8.5zM12 17.5h4l-4.5 5z"/>',
  crown: '<path d="M2 6l5.5 4.5L12 3.5v13H4zM4.2 18H12v3H4.2z"/><path class="d" d="M22 6l-5.5 4.5L12 3.5v13h8zM19.8 18H12v3h7.8z"/>',
} as const;

const OF: Record<string, keyof typeof SIGNS | { icon: IconName }> = {
  tutorial: 'tutorial', match: 'match', expand: { icon: 'bunker' }, breach: { icon: 'destroy' }, nuke: { icon: 'nuke' }, howitzer: { icon: 'howitzer' },
  win: 'win', 'win-ffa': { icon: 'rally' }, 'win-normal': { icon: 'upgrade' }, 'win-clean': { icon: 'armor' }, comeback: 'comeback', 'win-hard': { icon: 'command' },
  'all-soldiers': 'soldiers', army: 'army', 'nuke-hit': { icon: 'splash' }, kills: { icon: 'attack' }, wreck: 'wreck', fast: { icon: 'stim' },
  matches: 'tally', wins: { icon: 'elite' }, 'all-kills': 'rounds', 'matches-2': 'shield', 'wins-2': 'laurel', 'all-kills-2': 'storm',
  streak: { icon: 'flame' }, 'all-wreck': 'ball', ladder: 'crown',
};
const PIPS = { bronze: 1, steel: 2, gold: 3 };

/** The medal of a milestone, or a dull one while it is not reached. `size` is its height in pixels. */
export function medal(x: Milestone, size: number, reached = true): string {
  const sign = OF[x.id];
  const art = typeof sign === 'string' ? `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${SIGNS[sign]}</svg>` : icon(sign.icon);
  return `<span class="medal ${reached ? x.metal : 'open'}" style="--size:${size}px"><span>${art}<i>${'<b></b>'.repeat(PIPS[x.metal])}</i></span></span>`;
}
