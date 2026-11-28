// Map layout and the two staged battles for the concept.
// World units match the game: the map is 200 x 200, centred on the origin.
// Rings are square bands (Chebyshev distance), as in src/config.ts on main:
// outer 70..100, second 45..70, third 20..45, centre 0..20.
// Screen orientation: +x is right, +z is toward the bottom of the screen.
// Teams: 0 blue (you, bottom left), 1 orange (top left), 2 pink (top right), 3 yellow (bottom right).

export const RING_HALF = [100, 70, 45, 20];
export const RING_UNIT = ['trooper', 'striker', 'warden', 'marksman'];

export function ringAt(x, z) {
  const d = Math.max(Math.abs(x), Math.abs(z));
  return d >= 70 ? 0 : d >= 45 ? 1 : d >= 20 ? 2 : 3;
}

const B = (team, x, z, hp = 1) => ({ team, x, z, hp, emblem: RING_UNIT[ringAt(x, z)] });

export const BUNKERS = [
  // Blue (you)
  B(0, -84, 84), B(0, -84, 58), B(0, -58, 84), B(0, -58, 58), B(0, -56, 30), B(0, -28, 38),
  // Orange
  B(1, -84, -84), B(1, -84, -56), B(1, -56, -84), B(1, -58, -60), B(1, -30, -52), B(1, -26, -36, 0.55),
  // Pink
  B(2, 84, -84), B(2, 58, -84), B(2, 84, -58), B(2, 56, -52), B(2, 30, -30), B(2, 13, -8),
  // Yellow
  B(3, 84, 84), B(3, 84, 58), B(3, 58, 84), B(3, 60, 60, 0.28), B(3, 34, 32),
];

export const WATCHTOWER = { x: 0, z: 0, holder: 2 };

export const CRYSTALS = [
  { x: -70, z: 20, k: 0 }, { x: -76, z: -20, k: 0 }, { x: -20, z: 78, k: 0 }, { x: 22, z: 76, k: 0 },
  { x: 76, z: 18, k: 0 }, { x: 74, z: -24, k: 0 }, { x: -18, z: -78, k: 0 }, { x: 24, z: -76, k: 0 },
  { x: -52, z: 8, k: 1 }, { x: 50, z: 10, k: 1 }, { x: 8, z: 52, k: 1 }, { x: 4, z: -54, k: 1 },
  { x: -34, z: 18, k: 1 }, { x: 36, z: -6, k: 1 },
  { x: -7, z: 13, k: 2 }, { x: 9, z: 12, k: 2 },
];

// Old marks from earlier fights, plus one cooled nuke crater, so the board has history.
export const OLD_SCORCH = [
  { x: 18, z: 40, r: 9, a: 0.55 }, { x: 24, z: 44, r: 4, a: 0.4 }, { x: 12, z: 36, r: 3, a: 0.35 },
  { x: 40, z: -14, r: 3, a: 0.3 }, { x: 44, z: -18, r: 2, a: 0.3 }, { x: -12, z: 24, r: 2.5, a: 0.3 },
  { x: 62, z: 48, r: 3, a: 0.35 }, { x: 66, z: 54, r: 2, a: 0.3 },
];

export const ROCKS = [];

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
      { team: 1, x: -50, z: -44, spread: 10, rate: 3, cap: 80, goalX: -40, goalZ: 4 },
      { team: 2, x: -4, z: -22, spread: 6, rate: 1.6, cap: 48, goalX: -38, goalZ: -11 },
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
    select: null,
  },
};
