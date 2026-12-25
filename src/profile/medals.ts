import { icon, type IconName } from '../ui/icons';
import type { Milestone } from './milestones';
import { milestoneReached } from './reached';

/**
 * Medals for milestones: a six-sided plate of bronze, steel or gold with a sign on it. The pips at the bottom say the
 * metal once more, for everybody who cannot tell the colors apart. Original art, drawn like the icons of the HUD.
 */

const OCTAGON = '<path d="M8 3.5h8L20.5 8v8L16 20.5H8L3.5 16V8z"/>';

/** Signs that the HUD has no icon for, on the same 24 x 24 grid. */
const SIGNS = {
  tutorial: '<path d="M12 5.5L2.5 10 12 14.5 21.5 10zM6.5 12v4.3c3.3 2.9 7.7 2.9 11 0V12M21.5 10v5.5"/>',
  match: '<path d="M4 4l11.5 11.5M20 4L8.5 15.5M13 18l5-5M11 18l-5-5M16.5 16.5l3.5 3.5M7.5 16.5L4 20"/>',
  win: '<path d="M7.5 4h9v5.5a4.5 4.5 0 0 1-9 0zM7.5 5.5H4C4 8.5 5.3 10 7.7 10.3M16.5 5.5H20c0 3-1.3 4.5-3.7 4.8M12 14v3M8 20.5c.3-2.3 1.7-3.5 4-3.5s3.7 1.2 4 3.5z"/>',
  chevrons: '<path d="M5 11.5L12 6l7 5.5M5 17.5L12 12l7 5.5"/>',
  comeback: '<path d="M3 5.5l5.5 11 4.3-5.5 2.7 2.7L21 5M16 5h5v5"/>',
  hard: '<path d="M5 9.5L12 4l7 5.5M5 14.5L12 9l7 5.5M5 19.5L12 14l7 5.5"/>',
  soldiers: '<path d="M12 3l3.5 3.5L12 10 8.5 6.5zM6.5 8.5L10 12l-3.5 3.5L3 12zM17.5 8.5L21 12l-3.5 3.5L14 12zM12 14l3.5 3.5L12 21l-3.5-3.5z"/>',
  army: '<circle cx="12" cy="8" r="3"/><path d="M6.5 20c0-4.2 1.9-6 5.5-6s5.5 1.8 5.5 6M7.2 11.3a2.4 2.4 0 1 1-.7-4.6M2.3 17.5c.2-2.5 1.3-3.8 3.4-4M16.8 11.3a2.4 2.4 0 1 0 .7-4.6M21.7 17.5c-.2-2.5-1.3-3.8-3.4-4"/>',
  wreck: `${OCTAGON}<path d="M13 3.5L10 9l4.5 2.5L10 15l2 5.5"/>`,
  tally: '<path d="M5.5 5v14M10 5v14M14.5 5v14M19 5v14M2.5 16.5l19-9"/>',
  ball: '<path d="M2.5 20.5h7M6 20.5V4h10.5v6M6 9.5L11.5 4"/><circle class="f" cx="16.5" cy="13.5" r="4.2"/>',
  shield: '<path d="M12 3l7.5 2.8v5.4c0 4.8-3 8-7.5 9.8-4.5-1.8-7.5-5-7.5-9.8V5.8zM8 8.5l4 3 4-3M8 13l4 3 4-3"/>',
  laurel: '<path d="M9 21C3.5 18.5 2 12 5 5.5M15 21c5.5-2.5 7-9 4-15.5M12 5.5l1.9 4 4.4.5-3.3 3 .9 4.4L12 15.2l-3.9 2.2.9-4.4-3.3-3 4.4-.5z"/>',
  storm: '<path d="M20.5 6C16 3 9 3.5 6.5 6s1 4.3 6 4.3 7.5 1.7 5.5 4-7 2.7-9 1.5M11 20.5c2.5.3 4.5-.3 5.5-1.5"/>',
  crown: '<path d="M4 18.5L3 7.5l5 4L12 5l4 6.5 5-4-1 11z"/>',
} as const;

const OF: Record<string, keyof typeof SIGNS | { icon: IconName }> = {
  tutorial: 'tutorial', match: 'match', expand: { icon: 'bunker' }, breach: { icon: 'destroy' }, nuke: { icon: 'nuke' }, howitzer: { icon: 'howitzer' },
  win: 'win', 'win-ffa': { icon: 'rally' }, 'win-normal': 'chevrons', 'win-clean': { icon: 'armor' }, comeback: 'comeback', 'win-hard': 'hard',
  'all-soldiers': 'soldiers', army: 'army', 'nuke-hit': { icon: 'splash' }, kills: { icon: 'attack' }, wreck: 'wreck', fast: { icon: 'stim' },
  matches: 'tally', wins: { icon: 'elite' }, 'all-kills': { icon: 'weapons' }, 'matches-2': 'shield', 'wins-2': 'laurel', 'all-kills-2': 'storm',
  streak: { icon: 'nitro' }, 'all-wreck': 'ball', ladder: 'crown',
};
const PIPS = { bronze: 1, steel: 2, gold: 3 };

/** The medal of a milestone, dull while it is not reached. `size` is its height in pixels. */
export function medal(x: Milestone, size: number, on = milestoneReached(x.id)): string {
  const sign = OF[x.id];
  const art = typeof sign === 'string' ? `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${SIGNS[sign]}</svg>` : icon(sign.icon);
  return `<span class="medal ${on ? x.metal : 'open'}" style="--size:${size}px"><span>${art}<i>${'<b></b>'.repeat(PIPS[x.metal])}</i></span></span>`;
}
