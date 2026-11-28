// Concept-scene constants. Unit numbers mirror src/config.ts on main (Trooper, Raider,
// Brute, Sniper, Howitzer). This folder is a visual pitch, not game code, so it keeps its
// own copy instead of importing the game config.

export const MAP = { size: 200, half: 100, rings: [100, 70, 45, 20] };

export const UT = { Trooper: 0, Raider: 1, Brute: 2, Sniper: 3, Howitzer: 4, Builder: 5 };
export const UNIT_NAMES = ['Trooper', 'Raider', 'Brute', 'Sniper', 'Howitzer', 'Builder'];
export const UNIT_PLURALS = ['Troopers', 'Raiders', 'Brutes', 'Snipers', 'Howitzers', 'Builders'];

// hp, damage, range, speed, cooldown, radius, bounty (from src/config.ts)
export const STATS = [
  { hp: 50, dmg: 6, range: 5, speed: 3, cd: 0.6, r: 0.5, bounty: 2 },
  { hp: 60, dmg: 8, range: 4, speed: 5, cd: 0.75, r: 0.55, bounty: 3 },
  { hp: 125, dmg: 12, range: 6, speed: 3, cd: 1.0, r: 0.75, bounty: 5 },
  { hp: 100, dmg: 25, range: 9, speed: 3, cd: 1.5, r: 0.45, bounty: 8 },
  { hp: 200, dmg: 40, range: 12, speed: 2, cd: 2.4, r: 1.1, bounty: 20, splash: 2.5 },
  { hp: 120, dmg: 0, range: 0, speed: 4, cd: 1, r: 0.6, bounty: 35 },
];

// Counter chain from the spec: Sniper > Brute > Raider > Trooper (1.5x).
export function counterMult(attacker, target) {
  if (attacker === UT.Sniper && target === UT.Brute) return 1.5;
  if (attacker === UT.Brute && target === UT.Raider) return 1.5;
  if (attacker === UT.Raider && target === UT.Trooper) return 1.5;
  return 1;
}

// Team colors: the colorblind-safe set from docs/design/visual-style.md.
// Blue is always the human player.
export const TEAMS = [
  { name: 'You', hex: 0x4db3ff, light: 0x9dd4ff, css: '#4DB3FF' },
  { name: 'Orange', hex: 0xff9f1c, light: 0xffca80, css: '#FF9F1C' },
  { name: 'Pink', hex: 0xe67fc0, light: 0xf1b8dc, css: '#E67FC0' },
  { name: 'Yellow', hex: 0xf2e24c, light: 0xf8ef9c, css: '#F2E24C' },
];

// Holo-map palette. Every tunable color for the style is here.
export const PALETTE = {
  background: 0x04070b,
  ringAlbedo: ['#1b232c', '#18262e', '#1e2333', '#29243a'],
  ringLine: [0x3a7fc8, 0x2fd3c4, 0x9a7bff, 0xffb347],
  grid: 'rgba(120, 210, 255, 0.10)',
  gridMajor: 'rgba(120, 210, 255, 0.20)',
  hull: 0x6b7683,
  hullDark: 0x262c34,
  rim: 0x7fd6ff,
  danger: 0xff3b3b,
  mineral: '#FFD54A',
  crystal: [0x58c7ff, 0xff5a6e, 0xb57bff],
  bezel: 0x1a1f26,
};
