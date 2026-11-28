// Map layout and the staged battles for the concept.
// World units match the game: the map is 200 x 200, centred on the origin.
// The map is the game's 8 x 8 tile grid (src/config.ts MAP.tiles = 8, 25 units per tile) with the
// four corner tiles cut out as upgrade bays. A tile's ring is its distance in tiles from the map edge:
// 0 outer (Troopers), 1 second (Raiders), 2 third (Brutes), 3 center 2x2 (Snipers).
// Screen orientation: +x is right, +z is toward the bottom of the screen.
// Teams follow the game's seat order: 0 blue (you, bottom left), 1 orange (top left),
// 2 pink (top right), 3 yellow (bottom right).

export const TILES = 8;
export const TILE = 25;
export const HALF = 100;
export const RING_UNIT = ['trooper', 'raider', 'brute', 'sniper'];
export const UNIT_NAME = { trooper: 'Trooper', raider: 'Raider', brute: 'Brute', sniper: 'Sniper', howitzer: 'Howitzer', builder: 'Builder' };
export const RING_NAME = ['Outer ring', 'Second ring', 'Third ring', 'Center'];

export const tileOf = (v) => Math.max(0, Math.min(TILES - 1, Math.floor((v + HALF) / TILE)));
export const tileCenter = (i) => -HALF + (i + 0.5) * TILE;
export function tileRing(i, j) { return Math.min(i, j, TILES - 1 - i, TILES - 1 - j); }
export function isBay(i, j) { return (i === 0 || i === TILES - 1) && (j === 0 || j === TILES - 1); }
export function ringAt(x, z) { return tileRing(tileOf(x), tileOf(z)); }
// Bay owner by corner, in seat order.
export function bayOwner(i, j) {
  if (i === 0 && j === TILES - 1) return 0;
  if (i === 0 && j === 0) return 1;
  if (i === TILES - 1 && j === 0) return 2;
  return 3;
}

const B = (team, i, j, ox = 0, oz = 0, hp = 1) => {
  const x = tileCenter(i) + ox, z = tileCenter(j) + oz;
  return { team, x, z, hp, emblem: RING_UNIT[tileRing(i, j)] };
};

export const BUNKERS = [
  // Blue (you): start tile next to the bay, then inward along the left lane.
  B(0, 1, 7, 1, -2), B(0, 0, 6, 1, 2), B(0, 1, 6, 2, 1), B(0, 2, 6, -2, 3), B(0, 1, 4, 3, -1), B(0, 2, 5, 3, 2),
  // Orange
  B(1, 1, 0, 0, 2), B(1, 0, 1, 2, 0), B(1, 1, 1, 1, 1), B(1, 2, 1, -1, 3), B(1, 1, 2, 2, 1), B(1, 2, 2, 3, 1, 0.55),
  // Pink
  B(2, 6, 0, 0, 2), B(2, 7, 1, -2, 0), B(2, 6, 1, -1, 2), B(2, 5, 1, 1, 0), B(2, 5, 2, -2, 3), B(2, 4, 1, 0, 3),
  // Yellow
  B(3, 6, 7, 0, -2), B(3, 7, 6, -2, 0), B(3, 6, 6, -1, -1, 0.28), B(3, 5, 5, -2, -3),
];

export const WATCHTOWER = { x: 0, z: 0, holder: 2 };

// The bunker your selected army rallies from, and where it rallies to (drawn as a holo line).
export const RALLY = { team: 0, to: { x: -40, z: -2 } };

export const CRYSTALS = [
  { x: -62, z: 30, k: 0 }, { x: -78, z: -28, k: 0 }, { x: -28, z: 84, k: 0 }, { x: 26, z: 80, k: 0 },
  { x: 82, z: 28, k: 0 }, { x: 80, z: -30, k: 0 }, { x: -24, z: -84, k: 0 }, { x: 30, z: -80, k: 0 },
  { x: -56, z: 4, k: 1 }, { x: 58, z: 10, k: 1 }, { x: 8, z: 58, k: 1 }, { x: 4, z: -58, k: 1 },
  { x: -32, z: 16, k: 1 }, { x: 36, z: -4, k: 1 },
  { x: -9, z: 15, k: 2 }, { x: 14, z: 9, k: 2 },
];

// Old marks from earlier fights, plus one cooled nuke crater, so the board has history.
export const OLD_SCORCH = [
  { x: 18, z: 40, r: 9, a: 0.5 }, { x: 24, z: 44, r: 4, a: 0.35 }, { x: 12, z: 36, r: 3, a: 0.3 },
  { x: 40, z: -14, r: 3, a: 0.3 }, { x: 44, z: -18, r: 2, a: 0.3 }, { x: -12, z: 24, r: 2.5, a: 0.3 },
  { x: 62, z: 48, r: 3, a: 0.35 }, { x: 66, z: 54, r: 2, a: 0.3 },
];

export const SCENARIOS = {
  // About 200 units: blue pushes north into orange while pink hits orange's flank.
  clash: {
    armies: [
      { team: 0, count: 86, x: -40, z: 6, facing: -Math.PI / 2, depth: 8, width: 14, goalX: -41, goalZ: -14 },
      { team: 1, count: 76, x: -42, z: -20, facing: Math.PI / 2, depth: 8, width: 13, goalX: -40, goalZ: 6 },
      { team: 2, count: 44, x: -15, z: -13, facing: Math.PI, depth: 6, width: 8, goalX: -40, goalZ: -11 },
    ],
    builders: [{ team: 0, x: -31, z: 42, a: 1 }, { team: 1, x: -80, z: -50, a: 0 }, { team: 2, x: 40, z: -36, a: 2 }],
    reinforce: [
      { team: 0, x: -48, z: 30, spread: 10, rate: 3, cap: 92, goalX: -41, goalZ: -12 },
      { team: 1, x: -54, z: -46, spread: 10, rate: 3, cap: 80, goalX: -40, goalZ: 4 },
      { team: 2, x: -4, z: -24, spread: 6, rate: 1.6, cap: 48, goalX: -38, goalZ: -11 },
    ],
    nukes: [{ at: 6.0, x: -45, z: -28, r: 14, team: 0 }],
    select: { team: 0, x0: -60, x1: -30, z0: -10, z1: 30 },
  },
  // About 800 units: all four players collide at the centre.
  stress: {
    armies: [
      { team: 0, count: 206, x: -19, z: 17, facing: -Math.PI / 4, depth: 13, width: 17, goalX: 0, goalZ: 0 },
      { team: 1, count: 206, x: -19, z: -19, facing: Math.PI / 4, depth: 13, width: 17, goalX: 0, goalZ: 0 },
      { team: 2, count: 206, x: 19, z: -19, facing: (3 * Math.PI) / 4, depth: 13, width: 17, goalX: 0, goalZ: 0 },
      { team: 3, count: 206, x: 19, z: 17, facing: (-3 * Math.PI) / 4, depth: 13, width: 17, goalX: 0, goalZ: 0 },
    ],
    builders: [],
    reinforce: [
      { team: 0, x: -30, z: 30, spread: 10, rate: 6, cap: 205, goalX: 0, goalZ: 0 },
      { team: 1, x: -30, z: -30, spread: 10, rate: 6, cap: 205, goalX: 0, goalZ: 0 },
      { team: 2, x: 30, z: -30, spread: 10, rate: 6, cap: 205, goalX: 0, goalZ: 0 },
      { team: 3, x: 30, z: 30, spread: 10, rate: 6, cap: 205, goalX: 0, goalZ: 0 },
    ],
    nukes: [{ at: 4.2, x: 16, z: -15, r: 14, team: 0 }],
    select: { team: 0, x0: -60, x1: 10, z0: -10, z1: 60 },
  },
};
