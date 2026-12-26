import { UT, type UnitType } from '../config';
import type { Action } from '../settings/keys';
import type { CardView } from './card';

/*
 * Signs for the HUD, original art drawn on a 24 x 24 grid. They are cut from metal like everything else on the board,
 * straight lines and corners at 45 degrees, with the light from the upper left: bright faces take the text color of
 * whatever a sign sits in (`lit`), the ones turned away half of it (class d). Class s is a line of even width.
 */
const cut = (lit: string, away = ''): string => `${away && `<path class="d" d="${away}"/>`}<path d="${lit}"/>`;

/** A sign inside another one: smaller, and moved. */
const part = (scale: number, x: number, y: number, sign: string): string => `<g transform="translate(${x} ${y}) scale(${scale})">${sign}</g>`;

/** A soldier's helmet with its visor, and the shoulders below it: the lit side and the other. */
const HELMET = ['M12 1.93L8.72 2.72 6.63 4.81 5.97 7.96 5.97 12.67 8.33 14.77 12 14.77 12 11.1 8.59 11.1 7.81 8.48 12 8.48z', 'M12 1.93L15.28 2.72 17.37 4.81 18.03 7.96 18.03 12.67 15.67 14.77 12 14.77 12 11.1 15.41 11.1 16.19 8.48 12 8.48z'] as const;
const CHEST = ['M12 16.34L7.55 16.34 3.35 17.65 2.04 22.1 12 22.1z', 'M12 16.34L16.45 16.34 20.65 17.65 21.96 22.1 12 22.1z'] as const;
/** One more, at the upper right. */
const PLUS = '<path d="M17.6 1.7L20.4 1.7 20.4 4.6 23.3 4.6 23.3 7.4 20.4 7.4 20.4 10.3 17.6 10.3 17.6 7.4 14.7 7.4 14.7 4.6 17.6 4.6z"/>';
/** A mouse with its right button lit. */
const MOUSE = '<path class="d" d="M11 1.8v7.7H4.8V8a6.2 6.2 0 0 1 6.2-6.2zM4.8 11h14.4v5a6.2 6.2 0 0 1-6.2 6.2h-2A6.2 6.2 0 0 1 4.8 16z"/><path d="M13 1.8A6.2 6.2 0 0 1 19.2 8v1.5H13z"/>';
/** The edge of a bunker's roof seen from above. */
const ROOF = ['M2 7.86L7.86 2 9.35 5.6 5.6 9.35zM7.86 2L16.14 2 14.65 5.6 9.35 5.6zM2 16.14L2 7.86 5.6 9.35 5.6 14.65z', 'M16.14 2L22 7.86 18.4 9.35 14.65 5.6zM22 7.86L22 16.14 18.4 14.65 18.4 9.35zM22 16.14L16.14 22 14.65 18.4 18.4 14.65zM16.14 22L7.86 22 9.35 18.4 14.65 18.4zM7.86 22L2 16.14 5.6 14.65 9.35 18.4z'] as const;
/** Signs that are part of others. The builder's is a hard hat over a visor. */
const SOLDIER = cut(HELMET[0] + CHEST[0], HELMET[1] + CHEST[1]);
const BUILDER = cut('M9.3 3.2L6 6 4.6 10.4h4.7zM10.4 1.6h3.2v8.8h-3.2zM2 11.6h20v2.7H2z', 'M14.7 3.2L18 6l1.4 4.4h-4.7zM5.2 15.5h13.6v3.3l-3.3 3.7H8.5l-3.3-3.7zM7.2 16.9v2h9.6v-2z');
const BUNKER = cut('M7.86 2L16.14 2 14.65 5.6 9.35 5.6zM2 7.86L7.86 2 9.35 5.6 5.6 9.35zM2 16.14L2 7.86 5.6 9.35 5.6 14.65zM9.85 6.8L14.15 6.8 17.2 9.85 17.2 14.15 14.15 17.2 9.85 17.2 6.8 14.15 6.8 9.85z', 'M16.14 2L22 7.86 18.4 9.35 14.65 5.6zM22 7.86L22 16.14 18.4 14.65 18.4 9.35zM22 16.14L16.14 22 14.65 18.4 18.4 14.65zM7.86 22L2 16.14 5.6 14.65 9.35 18.4zM7.86 22L9.35 18.4 10 18.4 10 22zM16.14 22L14.65 18.4 14 18.4 14 22z');
const DEPOT = cut('M2.2 6.5L3.7 5 5.2 5 5.2 19.5 2.2 19.5zM9 6.5L10.5 5 12 5 12 19.5 9 19.5zM15.8 6.5L17.3 5 18.8 5 18.8 19.5 15.8 19.5z', 'M5.2 5L6.7 5 8.2 6.5 8.2 19.5 5.2 19.5zM12 5L13.5 5 15 6.5 15 19.5 12 19.5zM18.8 5L20.3 5 21.8 6.5 21.8 19.5 18.8 19.5z');

const ICONS = {
  // orders
  move: `<g transform="rotate(-45 12 12)">${cut('M1.5 7.8L12 7.8 12 2.6 22.8 12 5.6 12z', 'M1.5 16.2L12 16.2 12 21.4 22.8 12 5.6 12z')}</g>`,
  attack: `<g transform="rotate(-38 12 12) translate(-.6 1.2)">${cut('M-1 10L5.2 8.6V10.8L-1 12.6zM5.2 7.4H15V10H5.2zM7.6 4.8H13.4V6.6H7.6zM15 8.2H21.6V9.5H15z', 'M-1 12.6L5.2 10.8V13L3.2 16H-1zM5.2 10H15V12.8H5.2zM9.8 12.8H13.8L12.5 18.8H8.5zM15 9.5H21.6V10.8H15z')}</g>${cut('M20.2 3.8L19.1 2.7 20.2-.8zM20.2 3.8L21.3 2.7 24.8 3.8zM20.2 3.8L21.3 4.9 20.2 8.4zM20.2 3.8L19.1 4.9 15.6 3.8z', 'M20.2 3.8L20.2-.8 21.3 2.7zM20.2 3.8L24.8 3.8 21.3 4.9zM20.2 3.8L20.2 8.4 19.1 4.9zM20.2 3.8L15.6 3.8 19.1 2.7z')}`,
  stop: cut('M6 4.4L7 3.4 8.4 3.4 9.4 4.4 9.4 11.4 6 11.4zM10 2.2L11 1.2 12.4 1.2 13.4 2.2 13.4 11.4 10 11.4zM5.4 19.6L1 14.2 1 12.2 3 11 5.4 13.4zM6 12.2H12.9V22.8H9.4L6 19.8z', 'M14 3.4L15 2.4 16.4 2.4 17.4 3.4 17.4 11.4 14 11.4zM18 6.2L19 5.2 20.2 5.2 21.2 6.2 21.2 11.4 18 11.4zM12.9 12.2H21.2V18.4L17.6 22.8H12.9z'),
  hold: part(0.92, 0.96, -0.48, cut(...HELMET)) + cut('M1 13.2H5V15.6H19V13.2H23V17.8H1z', 'M1 17.8H23V22.4H1z'),
  patrol: part(0.8, 2.4, 0.32, cut(...HELMET)) + cut('M.8 17.8L6.6 13V16.4H17.4V13L23.2 17.8z', 'M.8 17.8L6.6 22.6V19.2H17.4V22.6L23.2 17.8z'),
  stim: cut('M14.5 1.5L4.5 13.2 10.2 13.2 13 9.6z', 'M13 9.6L19.5 9.6 8.8 22.5 10.2 13.2z'),
  howitzer: cut('M9 8.2L18.9 1.8 21.4 5.6 12.9 11.2zM2.5 8.2h7.6l3.6 4.4H2.5zM3.5 19.5a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0zM15.5 19.5a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0z', 'M1.5 13.8h20.5v2.6l-1.5 1.5h-1.3a3 3 0 0 0-2.8 0H7.2a3 3 0 0 0-2.8 0H3l-1.5-1.5z'),
  repair: '<g transform="rotate(45 12 12)"><path d="M9.6 0L6 3.5v5.3l3.4 3.4V23.5H12V6.7H9.6z"/><path class="d" d="M14.4 0L18 3.5v5.3l-3.4 3.4V23.5H12V6.7h2.4z"/></g>',
  rally: cut('M4.5 1.8h2.6v20.4H4.5zM8.5 3L21 3 16.8 7.8 8.5 7.8z', 'M8.5 7.8L16.8 7.8 21 12.6 8.5 12.6z'),
  load: part(0.66, 4.08, -0.6, BUNKER) + cut('M12 15.8L4.6 23.2H9.4L12 20.6z', 'M12 15.8L19.4 23.2H14.6L12 20.6z'),
  unload: part(0.66, 4.08, -0.6, BUNKER) + cut('M12 23.4L4.6 16H9.4L12 18.6z', 'M12 23.4L19.4 16H14.6L12 18.6z'),
  // a sign of rank: who gives the orders
  command: '<path d="M12 1.8v3.7L3 11V7.3z"/><path class="d" d="M12 1.8v3.7L21 11V7.3z"/><path d="M12 7.3v3.7L3 16.5V12.8z"/><path class="d" d="M12 7.3v3.7L21 16.5V12.8z"/><path d="M12 12.8v3.7L3 22V18.3z"/><path class="d" d="M12 12.8v3.7L21 22V18.3z"/>',
  // soldiers and upgrades, the same outlines as the signs on the floor (render/symbols.ts)
  trooper: SOLDIER,
  raider: cut('M12 2.27L12 15.89 9.9 14.32 1.52 20.08 1 16.42zM12 17.46L8.59 15.63 9.64 21.66 12 19.56z', 'M12 2.27L12 15.89 14.1 14.32 22.48 20.08 23 16.42zM12 17.46L15.41 15.63 14.36 21.66 12 19.56z'),
  brute: cut('M3.33 3.84L10.98 1.6 10.98 9.96 3.64 9.96zM3.74 12L10.98 12 10.98 22 6.9 19.14 3.84 14.04z', 'M20.67 3.84L13.02 1.6 13.02 9.96 20.36 9.96zM20.26 12L13.02 12 13.02 22 17.1 19.14 20.16 14.04z'),
  sniper: cut('M11 1h2v7.5h-2zM1 11h7.5v2H1zM10.3 12a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0-3.4 0z', 'M11 15.5h2V23h-2zM15.5 11H23v2h-7.5z') + '<path class="s" stroke-width="2" d="M7.05 16.95A7 7 0 0 1 16.95 7.05"/><path class="s d" stroke-width="2" d="M16.95 7.05A7 7 0 0 1 7.05 16.95"/>',
  upgrade: cut('M12 2.74L12 7.38 6.2 12.6 2.14 12.6zM12 11.44L12 16.08 6.2 21.3 2.14 21.3z', 'M12 2.74L12 7.38 17.8 12.6 21.86 12.6zM12 11.44L12 16.08 17.8 21.3 21.86 21.3z'),
  // the one sign with colors of its own
  minerals: '<path fill="#c9ecfb" d="M12 .5L4.5 10.5 12 13z"/><path fill="#7cc4e6" d="M12 .5L19.5 10.5 12 13z"/><path fill="#55a5ce" d="M4.5 10.5L12 23.5V13z"/><path fill="#2f7199" d="M19.5 10.5L12 23.5V13z"/>',
  // buildings
  bunker: BUNKER,
  depot: DEPOT,
  sensor: cut('M3.2 3.2L3.4 9 6 13.6 10.9 10.9zM14.7 5.3a2 2 0 1 0 4 0a2 2 0 1 0-4 0z', 'M10.9 10.9L6 13.6 10.5 16.8 18.6 18.6zM9 17.5L13.8 19 15.5 22.2 5.5 22.2z') + '<path class="s" d="M11.5 10.5L16 6"/>',
  shieldTower: cut('M12 1.5L5.5 4 5.5 9.5 7.6 13.5 12 16.7zM2.5 18.5h19l-1.8 3.3H4.3z', 'M12 1.5L18.5 4 18.5 9.5 16.4 13.5 12 16.7zM3.3 13.5l2.2 3.5H2zM20.7 13.5l-2.2 3.5H22z'),
  tower: cut('M12 12L12 1 9.74 9.74zM12 12L23 12 14.26 9.74zM12 12L12 23 14.26 14.26zM12 12L1 12 9.74 14.26z', 'M12 12L12 1 14.26 9.74zM12 12L23 12 14.26 14.26zM12 12L12 23 9.74 14.26zM12 12L1 12 9.74 9.74z'),
  turret: cut('M6.39 8.7L11.61 8.7 13.45 10.55 4.55 19.45 2.7 17.61 2.7 12.39zM11.2 6.9L16.6 1.5 18.6 3.5 13.2 8.9z', 'M13.45 10.55L15.3 12.39 15.3 17.61 11.61 21.3 6.39 21.3 4.55 19.45zM15.1 10.8L20.5 5.4 22.5 7.4 17.1 12.8z'),
  builder: BUILDER,
  addBuilder: part(0.8, -1, 5.3, BUILDER) + PLUS,
  nuke: '<path d="M10.3 9.1L7.1 3.5A9.8 9.8 0 0 1 16.9 3.5L13.7 9.1A3.4 3.4 0 0 0 10.3 9.1zM15.4 12L21.8 12A9.8 9.8 0 0 1 16.9 20.5L13.7 14.9A3.4 3.4 0 0 0 15.4 12zM10.3 14.9L7.1 20.5A9.8 9.8 0 0 1 2.2 12L8.6 12A3.4 3.4 0 0 0 10.3 14.9z"/><circle cx="12" cy="12" r="2.100"/>',
  elite: cut('M12 12.9L12 1.9 9.3 9.18zM12 12.9L22.46 9.5 14.7 9.18zM12 12.9L18.47 21.8 16.37 14.32zM12 12.9L5.53 21.8 12 17.5zM12 12.9L1.54 9.5 7.63 14.32z', 'M12 12.9L12 1.9 14.7 9.18zM12 12.9L22.46 9.5 16.37 14.32zM12 12.9L18.47 21.8 12 17.5zM12 12.9L5.53 21.8 7.63 14.32zM12 12.9L1.54 9.5 9.3 9.18z'),
  retire: cut(ROOF[0] + 'M7 10.2H12V13.8H7z', ROOF[1] + 'M12 10.2H17V13.8H12z'),
  reopen: cut(ROOF[0] + 'M9.4 7.6L16.4 12 9.4 12z', ROOF[1] + 'M9.4 16.4L16.4 12 9.4 12z'),
  expand: part(0.84, -1, 4.6, DEPOT) + PLUS,
  destroy: cut('M12 12L12 1 9.93 7.01zM12 12L19.78 4.22 14.07 7.01zM12 12L23 12 16.99 9.93zM12 12L19.78 19.78 16.99 14.07zM12 12L12 23 14.07 16.99zM12 12L4.22 19.78 9.93 16.99zM12 12L1 12 7.01 14.07zM12 12L4.22 4.22 7.01 9.93z', 'M12 12L12 1 14.07 7.01zM12 12L19.78 4.22 16.99 9.93zM12 12L23 12 16.99 14.07zM12 12L19.78 19.78 14.07 16.99zM12 12L12 23 9.93 16.99zM12 12L4.22 19.78 7.01 14.07zM12 12L1 12 7.01 9.93zM12 12L4.22 4.22 9.93 7.01z'),
  yes: cut('M9.7 19.4L21.5 6.7 18.7 4 9.7 13.8z', 'M9.7 19.4L9.7 13.8 5.3 9.6 2.5 12.5z'),
  no: cut('M4.8 2.7L21.3 19.2l-2.1 2.1L2.7 4.8zM19.2 2.7l2.1 2.1-7.15 7.15-2.1-2.1zM9.85 12.05l2.1 2.1L4.8 21.3l-2.1-2.1z'),
  // upgrades
  armor: cut('M12 1.8L4 4.8 4 11.8 6.6 17.6 12 22.2z', 'M12 1.8L20 4.8 20 11.8 17.4 17.6 12 22.2z'),
  weapons: cut('M2.6 8.6L2.6 6.4 5 1.8 7.4 6.4 7.4 8.6zM2.2 19.8h5.6v2.2h-5.6zM9.6 8.6L9.6 6.4 12 1.8 14.4 6.4 14.4 8.6zM9.2 19.8h5.6v2.2h-5.6zM16.6 8.6L16.6 6.4 19 1.8 21.4 6.4 21.4 8.6zM16.2 19.8h5.6v2.2h-5.6z', 'M2.6 9.8h4.8v8.8h-4.8zM9.6 9.8h4.8v8.8h-4.8zM16.6 9.8h4.8v8.8h-4.8z'),
  range: cut('M1 12L7.5 5.2 7.5 9.7 16.5 9.7 16.5 5.2 23 12z', 'M1 12L7.5 18.8 7.5 14.3 16.5 14.3 16.5 18.8 23 12z'),
  regen: cut('M8.7 2.3h6.6v6.4h-6.6zM2.3 8.7h13L8.7 15.3H2.3z', 'M15.3 8.7h6.4v6.6h-6.4v6.4H8.7v-6.4z'),
  speed: cut('M2.2 4h4.7l6.3 8H8.5zM10.5 4h4.7l6.3 8h-4.7z', 'M8.5 12h4.7l-6.3 8H2.2zM16.8 12h4.7l-6.3 8h-4.7z'),
  structArmor: cut('M12 7.6l3.7 1.4v3.4c0 2-1.4 3.5-3.7 4.7-2.3-1.2-3.7-2.7-3.7-4.7V9z' + ROOF[0], ROOF[1]),
  structRegen: cut('M10.6 7.5L13.4 7.5 13.4 10.6 16.5 10.6 16.5 13.4 13.4 13.4 13.4 16.5 10.6 16.5 10.6 13.4 7.5 13.4 7.5 10.6 10.6 10.6z' + ROOF[0], ROOF[1]),
  capacity: part(0.84, -1.2, 4.4, SOLDIER) + PLUS,
  turretLife: '<path class="d" d="M1.5 5.5h18v13h-18zM4 8v8h13V8z" fill-rule="evenodd"/><path d="M20.7 9.5h2.3v5h-2.3zM5.2 9.2h3v5.6h-3zM9.2 9.2h3v5.6h-3z"/><path class="d" d="M13.2 9.2h2.6v5.6h-2.6z"/>',
  gunPierce: cut('M1.5 10.3h13.7V6L23 12l-7.8 6v-4.3H1.5z', 'M8.5 2.5h3.8v6.3H8.5zM8.5 15.2h3.8v6.3H8.5z'),
  combatShield: cut('M12 1.8L4 4.8 4 9 12 9zM4 11.6L12 11.6 12 22.2 6.6 17.6z', 'M12 1.8L20 4.8 20 9 12 9zM20 11.6L12 11.6 12 22.2 17.4 17.6z'),
  nitro: cut('M12.8 1.2L12 6 9.8 10 7.8 7.6 5 12.4 5 16.6 8.2 21 12 22.5 12 16.5 13 12z', 'M12.8 1.2L16 7.8 19 11.8 19 16.6 15.8 21 12 22.5 12 16.5 13 12z'),
  slow: cut('M4.5 1.8h15v2.8h-15zM4.5 19.4h15v2.8h-15zM12 12L17 18.2 7 18.2z', 'M7 5.8L17 5.8 12 12z'),
  splash: cut('M12 9.2L14.8 12 12 14.8 9.2 12z', 'M16.47 1.2L22.8 7.53 20.7 8.4 15.6 3.3zM22.8 16.47L16.47 22.8 15.6 20.7 20.7 15.6zM7.53 22.8L1.2 16.47 3.3 15.6 8.4 20.7zM1.2 7.53L7.53 1.2 8.4 3.3 3.3 8.4z') + part(0.62, 4.56, 4.56, cut(...ROOF)),
  // the whole mouse, for the picture of the controls. As steel it is larger and in a file of its own (public/forge/mouse.webp)
  mouse: cut('M11.3 1.2L8.3 1.7 5.6 4.1 4.5 8 4.5 10.2 11.3 11.2 11.3 9.5 10.1 8.3 10.1 4.7 11.3 3.5zM12.7 1.2L15.7 1.7 18.4 4.1 19.5 8 19.5 10.2 12.7 11.2 12.7 9.5 13.9 8.3 13.9 4.7 12.7 3.5zM11.3 4.6L12.7 4.6 13.1 5.1 13.1 7.9 12.7 8.4 11.3 8.4 10.9 7.9 10.9 5.1z', 'M4.5 11.3L12 12.4 19.5 11.3 19.6 15 18.6 19 16 22 12 23 8 22 5.4 19 4.4 15z'),
  leftClick: `<g transform="matrix(-1 0 0 1 24 0)">${MOUSE}</g>`,
  rightClick: MOUSE,
  // a crate of the collection, with its sign on the front
  crate: cut('M6 3.5h12l3.5 4.7h-19z', 'M3 9.8h18v11.7H3zM12 11.6L8 15.6l4 4 4-4z'),
  // small signs in the corner of an order
  lock: cut('M4 10.5h16v11H4z') + '<path class="s d" d="M7.5 10.5V7.2L9.5 4h5l2 3.2v3.3"/>',
  check: cut('M3 12.4L6.1 9.3 10.3 13.5 10.3 19.7z', 'M10.3 13.5L18.5 5.3 21.6 8.4 10.3 19.7z'),
  repeat: cut('M15 1.5L21.5 6.5 15 11.5zM9 12.5L2.5 17.5 9 22.5z') + '<path class="s d" d="M3.7 12V6.5H15M20.3 12v5.5H9"/>',
  // scoreboard: three places, and a bar to shrink it
  scores: cut('M9 3h6v18.5H9z', 'M2.2 9.5h5.6v12H2.2zM16.2 13.5h5.6v8h-5.6z'),
  minimize: cut('M4.5 10.6h15v2.8h-15z'),
  // replays. Slower is the bar above
  faster: cut('M10.6 4.5h2.8v6.1h6.1v2.8h-6.1v6.1h-2.8v-6.1H4.5v-2.8h6.1z'),
  play: cut('M6.5 3.5L20.5 12l-14 8.5z'),
  pause: cut('M5.5 4h4.8v16H5.5z', 'M13.7 4h4.8v16h-4.8z'),
  skip: cut('M2.5 5l8 7-8 7zM10.5 5l8 7-8 7z', 'M19.2 5h2.8v14h-2.8z'),
  eye: cut('M8.7 12a3.3 3.3 0 1 0 6.6 0a3.3 3.3 0 1 0-6.6 0z', 'M1 12L6.5 6.2 12 4.6 17.5 6.2 23 12 17.5 17.8 12 19.4 6.5 17.8zM6.8 12a5.2 5.2 0 1 0 10.4 0a5.2 5.2 0 1 0-10.4 0z'),
  // once more: undo a change, start a replay over
  again: cut('M2.6 2.2L2.6 10.4 10.8 10.4z', 'M5.3 3L15.8 3 21.4 8.6 21.4 16.4 15.8 22 8.2 22 2.6 16.4 2.6 12.2 6.1 12.2 6.1 14.9 9.7 18.5 14.3 18.5 17.9 14.9 17.9 10.1 14.3 6.5 8.8 6.5z'),
  // menus
  back: cut('M15.8 3.2v5.1L11.3 12H5.6z', 'M5.6 12h5.7l4.5 3.7v5.1z'),
  next: cut('M8.2 3.2v5.1l4.5 3.7h5.7z', 'M18.4 12h-5.7l-4.5 3.7v5.1z'),
  edit: '<g transform="rotate(45 12 12)"><path d="M9 4.5h3V18H9zM9 .5h6V3H9z"/><path class="d" d="M12 4.5h3V18h-3z"/><path d="M9 19.5h6L12 24z"/></g>',
  // the frame that marks the picture on the minimap, around somebody
  follow: cut('M12 7.8L16.2 12 12 16.2 7.8 12z', 'M2.5 2.5h6.5v2.8H5.3V9H2.5zM21.5 2.5H15v2.8h3.7V9h2.8zM2.5 21.5h6.5v-2.8H5.3V15H2.5zM21.5 21.5H15v-2.8h3.7V15h2.8z'),
  leave: cut('M9.5 9.7h6V5.5l7 6.5-7 6.5v-4.2h-6z', 'M2.5 3h10v2.8H5.3v12.4h7.2V21h-10z'),
  fullscreen: cut('M2.5 2.5h7v3H5.5v4h-3zM21.5 21.5h-7v-3h4v-4h3z', 'M21.5 2.5h-7v3h4v4h3zM2.5 21.5h7v-3h-4v-4h-3z'),
  settings: cut('M19.36 4.64L17.94 3.22 15.55 5.28 14.25 4.74 14 1.59 10 1.59 9.75 4.74 8.45 5.28 6.06 3.22 3.22 6.06 5.28 8.45 4.74 9.75 1.59 10 1.59 14 4.74 14.25 5.28 15.55 3.22 17.94 4.64 19.36 9.52 14.48 8.5 13.45 8.5 10.55 10.55 8.5 13.45 8.5 14.48 9.52z', 'M19.36 4.64L20.78 6.06 18.72 8.45 19.26 9.75 22.41 10 22.41 14 19.26 14.25 18.72 15.55 20.78 17.94 17.94 20.78 15.55 18.72 14.25 19.26 14 22.41 10 22.41 9.75 19.26 8.45 18.72 6.06 20.78 4.64 19.36 9.52 14.48 10.55 15.5 13.45 15.5 15.5 13.45 15.5 10.55 14.48 9.52z'),
  // a keyboard: the controls
  keys: cut('M2.9 5H21.1L23 6.9V17.1L21.1 19H2.9L1 17.1V6.9zM3.6 7.4h2.6v2.2h-2.6zM7.15 7.4h2.6v2.2h-2.6zM10.7 7.4h2.6v2.2h-2.6zM14.25 7.4h2.6v2.2h-2.6zM17.8 7.4h2.6v2.2h-2.6zM3.6 10.9h2.6v2.2h-2.6zM7.15 10.9h2.6v2.2h-2.6zM10.7 10.9h2.6v2.2h-2.6zM14.25 10.9h2.6v2.2h-2.6zM17.8 10.9h2.6v2.2h-2.6zM3.6 14.4h2.6v2.2h-2.6zM7.15 14.4h9.7v2.2h-9.7zM17.8 14.4h2.6v2.2h-2.6z'),
  sound: '<path class="d" d="M2 8.5h4.5v7H2z"/><path d="M7.7 8.3L13 3.5v17l-5.3-4.8z"/><path class="s" d="M16 8.5l2 3.5-2 3.5"/><path class="s d" d="M19 5l3 7-3 7"/>',
  muted: '<path class="d" d="M2 8.5h4.5v7H2z"/><path d="M7.7 8.3L13 3.5v17l-5.3-4.8z"/><path class="s" d="M16 9l6 6M22 9l-6 6"/>',
} satisfies Record<string, string>;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName): string {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
}

/** Only its lines, as a part of a larger picture. */
export function drawing(name: IconName): string {
  return ICONS[name];
}

/** The sign of every unit. */
export const UNIT_ICONS: Record<UnitType, SteelName> = {
  [UT.Trooper]: 'trooper', [UT.Raider]: 'raider', [UT.Brute]: 'brute', [UT.Sniper]: 'sniper', [UT.Howitzer]: 'howitzer', [UT.Builder]: 'builder',
};

/** Draws the sign of a unit on a canvas, `s` pixels wide, in the current fill and stroke color. */
export function drawUnitIcon(g: CanvasRenderingContext2D, type: UnitType, s: number): void {
  g.save();
  g.scale(s / 24, s / 24);
  for (const [, kind = '', width, d] of ICONS[UNIT_ICONS[type]].matchAll(/<path(?: class="([^"]+)")?(?: stroke-width="([^"]+)")? d="([^"]+)"/g)) {
    const path = new Path2D(d);
    g.globalAlpha = kind.includes('d') ? 0.5 : 1;
    if (kind.includes('s')) {
      g.lineWidth = +width;
      g.stroke(path);
    } else g.fill(path, 'evenodd');
  }
  g.restore();
}

/** Minerals and soldiers: one crystal in the color of prices, and a soldier. */
export const RESOURCE_ICONS = {
  minerals: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.minerals}</svg>`,
  soldiers: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS.trooper}</svg>`,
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

/**
 * The signs of the order keys and of the tabs. These are also there as pieces of folded steel, rendered
 * from the shapes above, see steelSigns.ts.
 * This is their order on the sheet: add new ones at the end and run art/forge/signs/signs.py.
 */
export const STEEL = [
  'move', 'stop', 'hold', 'patrol', 'attack', 'stim', 'howitzer', 'repair',
  'rally', 'load', 'unload', 'retire', 'reopen', 'destroy', 'yes', 'no',
  'armor', 'weapons', 'range', 'regen', 'speed', 'structArmor', 'structRegen', 'capacity',
  'turretLife', 'gunPierce', 'combatShield', 'nitro', 'slow', 'splash', 'elite', 'upgrade',
  'trooper', 'raider', 'brute', 'sniper', 'builder', 'bunker', 'depot', 'sensor',
  'shieldTower', 'tower', 'turret',
  'settings', 'keys', 'leave', 'fullscreen', 'sound', 'muted', 'nuke', 'addBuilder', 'expand', 'again',
] as const satisfies readonly IconName[];
export type SteelName = (typeof STEEL)[number];

/** The sign for a button of the command card, unless it shows a picture. `id` is the upgrade it buys, if any. */
export function cardSign(view: CardView, key: string, id = ''): SteelName | undefined {
  return STEEL.find((name) => name === (id || CARD[view][key] || COMMON[key]));
}

const TABS: Record<string, SteelName> = { army: 'trooper', bunkers: 'bunker', builder: 'builder', upgrades: 'upgrade', howitzers: 'howitzer' };
/** The sign of an order, an upgrade or a group, where its key is shown away from its button. Most of what always works has none. */
export function actionSign({ id, key, in: [place] }: Action): SteelName | undefined {
  return place === 'global' ? TABS[id] : cardSign(place as CardView, key, id.startsWith('up-') ? id.slice(3) : '');
}
