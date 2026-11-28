// Concept-scene constants for the Highland Kingdoms pitch. This folder is a visual pitch,
// not game code, so it keeps its own numbers instead of importing src/config.ts.
// The map matches the game: 200 x 200 world units, an 8 x 8 grid of 25-unit tiles, rings
// counted in tiles from the edge (0 outer .. 3 center 2 x 2), corner tiles are upgrade bays.

export const MAP = { size: 200, half: 100, tiles: 8, tile: 25 };

/** Ring (0 outer .. 3 center) of tile column/row. */
export function tileRing(col, row) {
  const n = MAP.tiles - 1;
  return Math.min(col, row, n - col, n - row);
}
export function tileIndex(v) {
  return Math.max(0, Math.min(MAP.tiles - 1, Math.floor((v + MAP.half) / MAP.tile)));
}
export function ringAt(x, z) {
  return tileRing(tileIndex(x), tileIndex(z));
}
export function isBay(col, row) {
  const n = MAP.tiles - 1;
  return (col === 0 || col === n) && (row === 0 || row === n);
}
export function tileCenter(i) {
  return -MAP.half + MAP.tile * (i + 0.5);
}

// Ring names and the archer each ring's keep trains (outer to center).
export const RINGS = ['Meadow', 'Forest edge', 'Old ruins', 'Stone circle'];

// Height of each ring's tile top. The board steps up a little toward the center, so every
// ring shows a carved wooden edge where it meets the next one.
export const RING_TOP = [0, 0.35, 0.7, 1.05];
export const BAY_TOP = -0.15;

export const UT = { Slinger: 0, Shortbow: 1, Longbow: 2, Arcane: 3, Ballista: 4 };
export const UNIT_NAMES = ['Slinger', 'Shortbow', 'Longbow', 'Arcane archer', 'Ballista'];

// Display-only stats, loosely shaped like the game's Trooper..Howitzer ladder.
// hp, damage, range, speed, cooldown, radius, projectile speed
export const STATS = [
  { hp: 50, dmg: 6, range: 6, speed: 3.2, cd: 0.9, r: 0.55, pv: 20 },
  { hp: 60, dmg: 8, range: 8, speed: 3.6, cd: 1.0, r: 0.55, pv: 24 },
  { hp: 110, dmg: 12, range: 11, speed: 2.9, cd: 1.5, r: 0.6, pv: 26 },
  { hp: 100, dmg: 20, range: 12, speed: 2.9, cd: 1.6, r: 0.6, pv: 30 },
  { hp: 220, dmg: 40, range: 16, speed: 1.8, cd: 2.8, r: 1.35, pv: 34, splash: 2.6 },
];

// Team colors: the colorblind-safe set from docs/design/visual-style.md, pulled slightly
// deeper so the cloth stays rich under warm light instead of turning pastel.
export const TEAMS = [
  { name: 'Blue', hex: 0x3f8ee0 },
  { name: 'Orange', hex: 0xe8892a },
  { name: 'Pink', hex: 0xd2609f },
  { name: 'Yellow', hex: 0xd8c23e },
];

// Every color in the style, in sRGB hex. Muted, natural, grounded; team colors carry the contrast.
export const PALETTE = {
  background: 0x15120f,
  table: 0x221c17,
  wood: 0x5b3f2a,
  woodDark: 0x3a281b,
  woodLight: 0x7a5739,
  frame: 0x2f2117,
  skin: 0xc9a07e,
  leather: 0x5a4030,
  leatherDark: 0x3b2a20,
  linen: 0x9a8f78,
  iron: 0x5d6064,
  stone: 0x8c877a,
  stoneDark: 0x5f5b52,
  stoneLight: 0xaaa494,
  moss: 0x56683a,
  foliage: [0x3f5a2e, 0x4a6534, 0x35502b, 0x55693a],
  conifer: [0x2f4a2c, 0x2a4228, 0x354f30],
  trunk: 0x4a3626,
  flowers: [0xd9d2b8, 0xa79ac2, 0xcdb75a, 0xc98f86],
  arcane: 0x6fe8c8,
  arrowTrail: 0xffe6b0,
  sun: 0xffe2bd,
  sky: 0x8fa3b8,
  ground: 0x3b3326,
};
