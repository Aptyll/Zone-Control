// Concept-scene constants for the Starforged pitch. Unit numbers mirror src/config.ts on main
// (Trooper, Raider, Brute, Sniper, Howitzer). This folder is a visual pitch, not game code,
// so it keeps its own copy instead of importing the game config.

// The real map: 200 x 200 world units, an 8 x 8 grid of 25-unit tiles, corner tiles cut out
// as upgrade bays. World x and z run from -100 to 100 (z = game y - 100, so +z is screen-down).
export const MAP = { size: 200, half: 100, tiles: 8, tile: 25 };

export function tileIndex(v) {
  return Math.max(0, Math.min(MAP.tiles - 1, Math.floor((v + MAP.half) / MAP.tile)));
}
export function tileRing(c, r) {
  const n = MAP.tiles - 1;
  return Math.min(c, r, n - c, n - r);
}
export function isBay(c, r) {
  const n = MAP.tiles - 1;
  return (c === 0 || c === n) && (r === 0 || r === n);
}
/** Bay owner in game order: 0 bottom left, 1 top left, 2 top right, 3 bottom right. */
export function bayOwner(c, r) {
  const n = MAP.tiles - 1;
  if (c === 0 && r === n) return 0;
  if (c === 0 && r === 0) return 1;
  if (c === n && r === 0) return 2;
  return 3;
}
export function ringAt(x, z) {
  return tileRing(tileIndex(x), tileIndex(z));
}
export function tileCenter(c) {
  return (c + 0.5) * MAP.tile - MAP.half;
}

export const UT = { Trooper: 0, Raider: 1, Brute: 2, Sniper: 3, Howitzer: 4, Builder: 5 };
export const UNIT_NAMES = ['Trooper', 'Raider', 'Brute', 'Sniper', 'Howitzer', 'Builder'];

// hp, damage, range, speed, cooldown, radius, bounty (from src/config.ts)
export const STATS = [
  { hp: 50, dmg: 6, range: 5, speed: 3, cd: 0.6, r: 0.55, bounty: 2 },
  { hp: 60, dmg: 8, range: 4, speed: 5, cd: 0.75, r: 0.6, bounty: 3 },
  { hp: 125, dmg: 12, range: 6, speed: 3, cd: 1.0, r: 0.8, bounty: 5 },
  { hp: 100, dmg: 25, range: 9, speed: 3, cd: 1.5, r: 0.55, bounty: 8 },
  { hp: 200, dmg: 40, range: 12, speed: 2, cd: 2.4, r: 1.2, bounty: 15, splash: 2.5 },
  { hp: 120, dmg: 0, range: 0, speed: 4, cd: 1, r: 0.7, bounty: 35 },
];

// Counter chain from the spec: Sniper > Brute > Raider > Trooper (1.5x).
export function counterMult(attacker, target) {
  if (attacker === UT.Sniper && target === UT.Brute) return 1.5;
  if (attacker === UT.Brute && target === UT.Raider) return 1.5;
  if (attacker === UT.Raider && target === UT.Trooper) return 1.5;
  return 1;
}

// Team colors: the colorblind-safe hues from docs/design/visual-style.md (blue, orange, pink,
// yellow), pulled down in saturation a little so they read as paint, not neon.
// `paint` is the armor panel color, `rim` the thin edge light, `dark` the shadow side of the paint.
export const TEAMS = [
  { name: 'Blue', paint: '#3f8fd8', rim: '#8cc8ff', dark: '#1d3f66' },
  { name: 'Orange', paint: '#e0822e', rim: '#ffbf80', dark: '#6b3410' },
  { name: 'Pink', paint: '#d0609e', rim: '#f5a8d2', dark: '#5e2346' },
  { name: 'Yellow', paint: '#e2c648', rim: '#fbe792', dark: '#6a5a14' },
];

// Starforged palette. Every tunable color and light number for the style lives here.
export const STYLE = {
  background: '#0d1016',
  haze: '#1a1f2a',
  // Ring ground: outpost dirt, industrial plating, tech deck, relic stone (outer to center).
  ring: [
    { base: '#5c584a', light: '#7a7461', dark: '#33302a', accent: '#a5946a' },
    { base: '#55606a', light: '#76838d', dark: '#2c333a', accent: '#b0894a' },
    { base: '#3f555c', light: '#5f7c84', dark: '#1f2c31', accent: '#79c2c4' },
    { base: '#3b3550', light: '#5c5478', dark: '#1d1a2a', accent: '#d9b46a' },
  ],
  ringHeight: [0, 0.35, 0.7, 1.05],
  tileGap: 0.45,
  bevel: 0.9,
  boardFrame: '#191c22',
  boardTrim: '#6a5a3c',
  bay: { base: '#2c3138', light: '#4a525c', dark: '#16191d', mark: '#c9a24a' },
  relicGlow: '#7fe0d4',
  relicGlow2: '#b48cff',
  // Unit materials: painted armor (warm off-white), under-suit, metal.
  armor: '#a39e94',
  armorDark: '#5b5a5c',
  suit: '#262a31',
  metal: '#6c727b',
  visor: '#bfefff',
  keyDir: [-0.55, 1.0, -0.35], // from the upper left, a touch behind
  keyColor: '#fff1dc',
  skyColor: '#a9b9d6',
  groundColor: '#3a3128',
  pool: { radius: 110, edge: 0.74, center: 1.07 }, // painted light pool: brighter toward the relic
  bloom: { strength: 0.55, radius: 0.5, threshold: 0.86 },
};
