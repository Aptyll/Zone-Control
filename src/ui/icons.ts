import type { CardView } from './card';

/*
 * Line icons for the HUD, original art drawn on a 24 x 24 grid. They take the text color of whatever they sit in.
 * Units and rings use the floor's own symbols instead (render/symbols.ts), so a player who knows the board knows the HUD.
 */

/** An eight-sided building seen from above, like the bunkers on the board. */
const OCTAGON = '<path d="M8 3.5h8L20.5 8v8L16 20.5H8L3.5 16V8z"/>';
const SHIELD = '<path d="M12 3l7.5 2.8v5.4c0 4.8-3 8-7.5 9.8-4.5-1.8-7.5-5-7.5-9.8V5.8z"/>';

const ICONS = {
  // orders
  move: '<circle cx="12" cy="12" r="2.6"/><path d="M9.5 3l2.5 2.5L14.5 3M9.5 21l2.5-2.5 2.5 2.5M3 9.5L5.5 12 3 14.5M21 9.5L18.5 12l2.5 2.5"/>',
  attack: '<circle cx="12" cy="12" r="6.5" stroke-dasharray="6.8 3.41" stroke-dashoffset="8.5"/><path d="M12 2.5v6M12 15.5v6M2.5 12h6M15.5 12h6"/>',
  stop: '<path class="f" d="M5.5 5.5h13v13h-13z"/>',
  hold: '<path d="M12 3.5V14M7.5 10l4.5 4.5 4.5-4.5M4.5 19.5h15"/>',
  patrol: '<path d="M3.5 8.5h15L15 5M20.5 15.5h-15L9 19"/>',
  stim: '<path d="M13.5 3L6 13.5h5L10 21l8-11h-5.5z"/>',
  howitzer: '<path d="M3.5 15.5h15v-3H7zM11 12.5l9-7"/><circle cx="7" cy="18.3" r="1.7"/><circle cx="15" cy="18.3" r="1.7"/>',
  repair: '<path d="M14.8 3.7a5 5 0 0 0-4.2 6.9l-6.7 6.7 2.8 2.8 6.7-6.7a5 5 0 0 0 6.9-4.2l-3 1.8-2.7-1.6-.2-3.1z"/>',
  rally: '<path d="M6.5 21V3.5l11.5 4.5-11.5 4.5"/>',
  load: '<path d="M12 3v11M7.5 9.5L12 14l4.5-4.5M4 13v7h16v-7"/>',
  unload: '<path d="M12 14V3M7.5 7.5L12 3l4.5 4.5M4 13v7h16v-7"/>',
  // a sign of rank: who gives the orders
  command: '<path d="M4.5 9.5L12 4.5l7.5 5M4.5 14.5L12 9.5l7.5 5M4.5 19.5l7.5-5 7.5 5"/>',
  // buildings
  bunker: `${OCTAGON}<path d="M9.5 20.5V15h5v5.5"/>`,
  depot: '<path d="M4 5h4.2v14H4zM9.9 5h4.2v14H9.9zM15.8 5H20v14h-4.2z"/>',
  sensor: '<path d="M12 21v-8M8 21h8M8.5 9.5a5 5 0 0 1 7 0M5.5 6.5a9.2 9.2 0 0 1 13 0"/><circle class="f" cx="12" cy="12.5" r="1.2"/>',
  shieldTower: '<path d="M6.5 16.5a5.5 5.5 0 0 1 11 0zM2.5 20.5h19M4 20.5v-6.5l3.5-6 1.6 1.4M20 20.5v-6.5l-3.5-6-1.6 1.4"/>',
  /** The star on the roof of the watchtower (STAR in render/symbols.ts). */
  tower: '<path class="f" d="M12 1.5l2.4 8.1L22.5 12l-8.1 2.4L12 22.5l-2.4-8.1L1.5 12l8.1-2.4z"/>',
  turret: '<circle cx="9.5" cy="14.5" r="5"/><path d="M11.5 9.8L18 3.5M14.2 12.5l6.5-6.3"/>',
  builder: '<path d="M3 17.5h18M5.5 17.5V16a6.5 6.5 0 0 1 13 0v1.5M10 9.8V6h4v3.8"/>',
  addBuilder: '<path d="M2.5 19.5h14M4.5 19.5V18a5 5 0 0 1 10 0v1.5M8 13.3V10h3v3.3M18.5 4v7M15 7.5h7"/>',
  nuke: '<path class="f" d="M10.3 9.1L7.1 3.5A9.8 9.8 0 0 1 16.9 3.5L13.7 9.1A3.4 3.4 0 0 0 10.3 9.1zM15.4 12.0L21.8 12.0A9.8 9.8 0 0 1 16.9 20.5L13.7 14.9A3.4 3.4 0 0 0 15.4 12.0zM10.3 14.9L7.1 20.5A9.8 9.8 0 0 1 2.2 12.0L8.6 12.0A3.4 3.4 0 0 0 10.3 14.9z"/><circle class="f" cx="12" cy="12" r="2"/>',
  elite: '<path d="M12 3l2.7 5.9 6.3.7-4.7 4.3 1.3 6.3L12 17l-5.6 3.2 1.3-6.3L3 9.6l6.3-.7z"/>',
  retire: '<path d="M12 3v8.5M7.2 6.5a7.5 7.5 0 1 0 9.6 0"/>',
  reopen: '<path d="M5.5 8.5a7.7 7.7 0 1 1-1.2 5M5.5 3.5v5h5"/>',
  expand: '<path d="M4 14h16v6H4zM12 11V3.5M8.5 7L12 3.5 15.5 7"/>',
  destroy: '<path d="M12 2.5l2 5 4.7-2.2-2.2 4.7 5 2-5 2 2.2 4.7-4.7-2.2-2 5-2-5-4.7 2.2L7.5 14l-5-2 5-2-2.2-4.7L10 7.5z"/>',
  yes: '<path d="M4.5 12.5l5 5 10-11"/>',
  no: '<path d="M6 6l12 12M18 6L6 18"/>',
  // upgrades
  armor: SHIELD,
  weapons: '<path d="M4 20V9.5L6 5l2 4.5V20zM10 20V9.5L12 5l2 4.5V20zM16 20V9.5L18 5l2 4.5V20z"/>',
  range: '<path d="M3 12h18M7 7.5L2.8 12 7 16.5M17 7.5l4.2 4.5-4.2 4.5"/>',
  regen: '<path d="M9 3.5h6V9h5.5v6H15v5.5H9V15H3.5V9H9z"/>',
  speed: '<path d="M5 5.5l6.5 6.5L5 18.5M12.5 5.5L19 12l-6.5 6.5"/>',
  structArmor: `${OCTAGON}<path d="M9.8 8h4.4L16 9.8v4.4L14.2 16H9.8L8 14.2V9.8z"/>`,
  structRegen: `${OCTAGON}<path d="M12 8v8M8 12h8"/>`,
  capacity: '<circle cx="8.5" cy="8" r="3.3"/><path d="M2.5 19.5c0-4.3 2.4-6.3 6-6.3s6 2 6 6.3M18.5 5v7M15 8.5h7"/>',
  turretLife: '<path d="M3.5 7.5H18v9H3.5zM21 10.5v3M11.5 9l-2.5 3.3h3.5L10 15.5"/>',
  gunPierce: '<path d="M12.5 3.5V8M12.5 16v4.5M17 3.5V8M17 16v4.5M2.5 12H21M17.5 8.5L21 12l-3.5 3.5"/>',
  combatShield: `${SHIELD}<path d="M8 10h8"/>`,
  nitro: '<path d="M12.5 3c.5 4.5 5 5.5 5 11a5.5 5.5 0 0 1-11 0c0-2.2 1-3.5 2.2-4.6.200 2 1 3 2.2 3.2.800-3.2-.9-5.6 1.6-9.6z"/>',
  slow: '<path d="M6 3.5h12M6 20.5h12M7.5 3.5c0 4.5 4.5 5 4.5 8.5s-4.5 4-4.5 8.5M16.5 3.5c0 4.5-4.5 5-4.5 8.5s4.5 4 4.5 8.5"/>',
  splash: '<circle class="f" cx="12" cy="12" r="2.2"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="9" stroke-dasharray="3.5 3.57"/>',
  // a mouse with its right button lit
  rightClick: '<rect x="5.5" y="2.5" width="13" height="19" rx="6.5"/><path d="M12 2.5V10M5.5 10h13"/><path class="f" d="M12 2.5a6.5 6.5 0 0 1 6.5 6.5v1H12z"/>',
  // a crate of the collection, with its sign on the front
  crate: '<path d="M4 8h16v12H4zM4 8l2.5-3.5h11L20 8"/><path class="f" d="M12 11l3 3-3 3-3-3z"/>',
  // small signs in the corner of an order
  lock: '<path d="M7 10.5V8a5 5 0 0 1 10 0v2.5"/><path class="f" d="M5 10.5h14v10H5z"/>',
  repeat: '<path d="M5 11.5a7 7 0 0 1 12.2-4.2l2.3 2.2M19 12.5a7 7 0 0 1-12.2 4.2l-2.3-2.2M19.5 4.5v5h-5M4.5 19.5v-5h5"/>',
  // scoreboard: three places, and a bar to shrink it
  scores: '<path d="M3.5 20.5V13h5.6v7.5M9.2 20.5v-15h5.6v15M14.8 20.5V10h5.7v10.5M2.5 20.5h19"/>',
  minimize: '<path d="M5.5 12h13"/>',
  // replays
  play: '<path class="f" d="M7.5 4.5l12 7.5-12 7.5z"/>',
  pause: '<path class="f" d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/>',
  skip: '<path class="f" d="M4 5.5l7 6.5-7 6.5zM11 5.5l7 6.5-7 6.5z"/><path d="M20 5.5v13"/>',
  eye: '<path d="M2.5 12C5 7.7 8.2 5.5 12 5.5s7 2.2 9.5 6.5c-2.5 4.3-5.7 6.5-9.5 6.5S5 16.3 2.5 12z"/><circle class="f" cx="12" cy="12" r="2.8"/>',
  // menus
  back: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  next: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  edit: '<path d="M4.5 19.5l1-4.5L16 4.5l3.5 3.5L9 18.5zM13.5 7l3.5 3.5"/>',
  // the frame that marks the picture on the minimap, around somebody
  follow: '<path d="M3.5 8V4.5h4.5M16 4.5h4.5V8M20.5 16v3.5H16M8 19.5H3.5V16"/><circle class="f" cx="12" cy="12" r="3.2"/>',
  leave: '<path d="M12.5 4H5v16h7.5M10 12h10.5M16.5 8l4 4-4 4"/>',
  fullscreen: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  settings: '<circle cx="12" cy="12" r="3.2"/><path d="M10.3 3h3.4l.5 2.6 1.9 1.1 2.5-.9 1.7 2.9-2 1.7v2.2l2 1.7-1.7 2.9-2.5-.9-1.9 1.1-.5 2.6h-3.4l-.5-2.6-1.9-1.1-2.5.9-1.7-2.9 2-1.7v-2.2l-2-1.7 1.7-2.9 2.5.9 1.9-1.1z"/>',
  help: '<path d="M8.3 8.8a3.8 3.8 0 1 1 5.6 3.3c-1.3.700-1.9 1.4-1.9 2.9"/><circle class="f" cx="12" cy="18.7" r="1.1"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/>',
  muted: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9.5l5 5M20.5 9.5l-5 5"/>',
} satisfies Record<string, string>;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName): string {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
}

/** The two solid pictures beside the resources: a crystal cluster like the ones on the board, and the soldier from the floor symbol. */
export const RESOURCE_ICONS = {
  minerals: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#a5dcf5" d="M6 10.5l-3 4 3 1.3zM18 10.5l3 4-3 1.3z"/><path fill="#62b2da" d="M3 14.5v4L6 22v-6.200zM18 10.500V22l-2-1.800v-7.200z"/><path fill="#3f86b0" d="M6 10.500V22l2-1.800v-7.200z"/><path fill="#2f6d93" d="M21 14.500v4L18 22v-6.200z"/><path fill="#c9ecfb" d="M12 1L7.500 8l4.500 1.800z"/><path fill="#8ed3f3" d="M12 1l4.500 7L12 9.800z"/><path fill="#7cc8ee" d="M7.500 8v9l4.500 6V9.800z"/><path fill="#3f86b0" d="M16.500 8v9L12 23V9.800z"/></svg>',
  soldiers: '<svg viewBox="8 12 84 84" aria-hidden="true"><path fill="#c6cfda" fill-rule="evenodd" d="M27 38a23 23 0 0 1 46 0v18l-9 8H36l-9-8zM33 40l3.500 11h27L67 40zM10 94l5-18 17-6h36l17 6 5 18z"/></svg>',
};

/** Orders that sit under the same letter in every view. */
const COMMON: Record<string, IconName> = { M: 'move', B: 'no', G: 'destroy' };

/** Icon per card and key. Keys follow the original's command card, so they are steadier than labels. */
const CARD: Record<CardView, Record<string, IconName>> = {
  none: {},
  army: { S: 'stop', H: 'hold', P: 'patrol', A: 'attack', Z: 'stim', D: 'howitzer' },
  builder: { S: 'stop', R: 'repair', G: 'howitzer', Z: 'bunker', X: 'depot', C: 'sensor', V: 'shieldTower', B: 'turret', E: 'addBuilder', N: 'nuke' },
  bunker: { Y: 'rally', S: 'load', D: 'unload', T: 'stim', Z: 'elite', C: 'retire', V: 'reopen' },
  depot: { X: 'expand' },
  building: {},
  upgrades: { N: 'nuke', K: 'elite' },
  destroy: { Z: 'yes' },
};

/** The picture for a button of the command card. `id` is the upgrade it buys, if any. */
export function cardIcon(view: CardView, key: string, id?: string): string {
  const name = (id && id in ICONS ? id : CARD[view][key] ?? COMMON[key]) as IconName | undefined;
  return name ? icon(name) : '';
}
