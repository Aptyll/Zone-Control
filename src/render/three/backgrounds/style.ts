import type { Air, Light } from './kit';

/**
 * Every look number of what stands around the board when it is seen from low down: behind the main menu and in the
 * films of the landing page. Lengths are world units: a soldier is 2 tall and the board 200 wide. The guide is
 * docs/visuals/backgrounds.md.
 */

/** Everything there is. Saved in browsers as part of an item's name, so never rename or reuse one. */
export const BACKGROUNDS = ['rig', 'tiles', 'storm', 'dunes', 'forest', 'orbit', 'aurora', 'sea'] as const;
export type BackgroundName = (typeof BACKGROUNDS)[number];

/** What all of them share. */
export const PLACE = {
  /** A new one comes out of the dark in this many seconds. */
  fadeIn: 0.7,
  /** The second at which the picture stands still for people who asked for less motion. */
  still: 40,
  /** The edge of the board, which stands in its surroundings like a stage: how far the slab comes down, and how far the foot under it stands back. */
  rim: { bevel: 0.35, slab: 2.1, back: 1.4, foot: 5, tone: 1 },
  /** Lamps are never drawn smaller than this many pixels. They get dimmer instead. */
  leastLamp: 1.6,
  /**
   * Soft light on the soldiers from behind the viewer. It takes only `hint` of the color of a place, because whatever
   * color it has gets into their paint: in a bluish light the blue soldiers looked like toys.
   */
  front: { color: '#d9d6d1', power: 9, hint: 0.25 },
  /**
   * Player colors are made for soldiers a few millimeters tall. On a large one the same paint looks like a toy's, so it
   * turns into the calm one of the Collection and the HUD between these two sizes, in pixels per world unit.
   */
  calmPaint: { from: 20, to: 45 },
};

/** A round training hall with a ring of lamps over the arena. */
export const RIG = {
  air: {
    horizon: '#25303b', above: '#0a0d12', below: '#07090c', thins: 0.06, density: 0.003, tall: 60,
    glow: { color: '#4a5a68', wide: 34, high: 0.08 },
  } satisfies Air,
  onBoard: { lamp: ['#cfe4ff', 1.3], air: ['#eef5ff', 1.0] } satisfies Light,
  radius: 400,
  height: 46,
  sides: 32,
  /** Bottom and top of the gallery between the lower and the upper wall. */
  gallery: [21, 27.5],
  /** The room's floor lies this much below the board. */
  floor: -5,
  ring: { radius: 262, height: 27, tall: 5, deep: 5, bays: 7 },
  wall: '#525b66',
  lamp: '#cfe0f2',
  /** Strength of the light in the pillars' feet, in the slits of the upper wall, in the lit rooms, in the cones under the lamps and in the lamps. */
  feet: 1.4, slits: 0.3, rooms: 0.05, cones: 0.08, bulbs: 0.8,
} as const;

/** The board goes on in all directions, but its tiles rise into towers. Now and then one glides to another height. */
export const TILES = {
  air: {
    horizon: '#2c3742', above: '#0a0e13', below: '#07090c', thins: 0.09, density: 0.0034, tall: 60,
    glow: { color: '#5d6d78', wide: 50, high: 0.11 },
  } satisfies Air,
  onBoard: { lamp: ['#cfe4ff', 1.25], air: ['#e6f0ff', 1.05] } satisfies Light,
  color: '#2b323b',
  lamp: '#cfe0f2',
  /** Width of a tile, the gap between two, and how far they go on from the middle of the board. */
  tile: 12.5, gap: 0.5, end: 640,
  /** Heights are multiples of this. */
  step: 1.6,
  /** The bottom of the gaps. */
  ground: -5,
  /** Around the board they stay low up to `from` away from its middle. Over the next `climb` they get to their full height, and further out they grow by `taper` per unit. */
  from: 176, climb: 210, taper: 0.17,
  /** Size of the hills, their height, how much the valleys are emptied, how steep the towers stand out, and how much neighbors differ. */
  hills: 0.02, amp: 3.2, sink: 0.32, steep: 3, jitter: 0.8,
  /** Towers are this much lower at the front, so that the light comes through, up to `wide` degrees to each side. */
  gate: { low: 0.3, wide: 24 },
  /** Light on the upper edges, and the share of tiles with a lamp and how bright it is. */
  edge: 0.6, lit: 0.08, light: 0.12,
  /** A tile rests for most of `every` seconds, then takes `glide` of them to move by up to `by` steps. */
  move: { every: 38, glide: 0.14, by: 4 },
} as const;

/** A dark sea under heavy clouds, with a gap of light along the horizon. */
export const STORM = {
  air: {
    horizon: '#2a3540', above: '#050609', below: '#07090c', thins: 0.06, density: 0.0016, tall: 60,
    glow: { color: '#5a6a78', wide: 36, high: 0.06 },
  } satisfies Air,
  onBoard: { lamp: ['#b9d3f2', 1.15], air: ['#d3e4fb', 1.0] } satisfies Light,
  /** How closed the clouds are, how soft their edges and how large they are. */
  cover: 0.46, soft: 0.14, size: 0.7,
  /** How fast they pass, and how fast their shape changes. */
  wind: [0.011, 0.004], churn: 0.006,
  /** Lightning behind the clouds: once in so many seconds, how far to each side of the front in degrees, its size in degrees and its strength. */
  flash: { every: 11, wide: 15, size: 8, color: '#9fb4cf', strength: 1.1 },
  sea: { level: -7, color: '#0b1016', waves: 0.05 },
} as const;

/** The arena floats in space, over a planet. */
export const ORBIT = {
  air: {
    horizon: '#0c1119', above: '#04060a', below: '#04060a', thins: 0.1, density: 0, tall: 60,
    glow: { color: '#0e151e', wide: 46, high: 0.12 },
  } satisfies Air,
  onBoard: { lamp: ['#bdd8ff', 1.45], air: ['#bccdf0', 0.8] } satisfies Light,
  stars: 0.75,
  /** A band of faint light across the sky. */
  band: '#27303d',
  /** In degrees: size of the planet from its middle, how far that is under the horizon and how far to the right of the front. */
  planet: { size: 17, up: -11, aside: 1.5, sea: '#101c28', land: '#2b3640', cloud: '#a9b8c8', air: '#7fa6cc', turn: 0.0011 },
  /** Where the light comes from: to the right, up, and away from the viewer. */
  sun: [-0.74, 0.55, 0.2],
  moon: { size: 0.8, up: 6.1, aside: -9.5, color: '#8b929c' },
} as const;

/** Snowy mountains at night under northern lights. */
export const AURORA = {
  air: {
    horizon: '#1d2b36', above: '#070b12', below: '#0d141b', thins: 0.1, density: 0.0011, tall: 90,
    glow: { color: '#1c3038', wide: 50, high: 0.1 },
  } satisfies Air,
  onBoard: { lamp: ['#a8d0f2', 1.1], air: ['#c2ece4', 1.0] } satisfies Light,
  stars: 0.5,
  /** The curtains: how high over the horizon their lower edge hangs, how long they are (both as the sine of the angle), how fine their folds are and how bright they are. */
  curtains: [[0.085, 0.11, 1.0, 1.0], [0.055, 0.05, 2.1, 0.6]],
  /** Color of the lower edge, and higher up. */
  colors: ['#4f9c8a', '#4b5f9a'], bright: 0.5, drift: 0.004,
  snow: '#a3aeb9', rock: '#4a545e',
  /** How much small ridges stand out on the slopes. */
  rough: 11,
  /** Where the moon stands: away from the viewer, to the right, and up. */
  moon: { ahead: -0.15, right: 0.9, up: 0.42, color: '#c2cedb', bright: 0.46 },
  /** The mountains begin and end this far from the middle, and get so high. At the front they are lower. */
  land: { from: 210, to: 1150, high: 92, pass: 0.42, wide: 24, ground: -5 },
} as const;

/** Dunes that go on to the horizon, right after the sun has touched it. */
export const DUNES = {
  air: {
    horizon: '#47414a', above: '#12131b', below: '#1c181d', thins: 0.12, density: 0.0013, tall: 70,
    glow: { color: '#5a463f', wide: 40, high: 0.06 },
  } satisfies Air,
  onBoard: { lamp: ['#ffe8d6', 1.08], air: ['#f0dede', 0.95] } satisfies Light,
  sand: '#8a7b72',
  /** The sun as degrees to the right of the front and up, its size in degrees, and its color. */
  sun: { aside: -5, up: 2.9, size: 1.25, color: '#dcb594', bright: 0.62 },
  /** Light on the slopes that face it, and in the shade. */
  light: '#d8a988', shade: '#6d7296', bright: 0.62, dark: 0.15,
  /** Long thin clouds that it lights from below. */
  cloud: '#7a5f5c',
  /** Large and small dunes: from crest to crest, and how high. They begin at `from` and have their full height at `to`. */
  land: { from: 125, to: 330, end: 1500, long: [150, 52], high: [30, 5], ground: -5 },
} as const;

/** Between the trunks of a forest so old that a soldier could walk through its roots. */
export const FOREST = {
  air: {
    horizon: '#212c29', above: '#0a0e0d', below: '#0a0e0c', thins: 0.2, density: 0.0036, tall: 90,
    glow: { color: '#46554e', wide: 36, high: 0.2 },
  } satisfies Air,
  onBoard: { lamp: ['#cde8da', 1.05], air: ['#cfeada', 1.0] } satisfies Light,
  bark: '#3d3c36', moss: '#3a4736', earth: '#2c322b',
  /** Light that comes down between the trees. */
  shaft: '#b3c4b4', shafts: 0.06,
  /** Trunks: how many, how near and how far, how thick, and how tall. Fewer stand at the front. */
  trees: { count: 170, from: 135, to: 620, thick: [2.2, 6.4], tall: 150, gate: 9, apart: 24 },
  spark: '#d8c98f',
} as const;

/** Under a dome at the bottom of the sea, with the light of the surface far above. */
export const SEA = {
  air: {
    horizon: '#15272d', above: '#22424a', below: '#081216', thins: 0.14, density: 0.0031, tall: 400,
    glow: { color: '#1b3a41', wide: 40, high: 0.3 },
  } satisfies Air,
  onBoard: { lamp: ['#b2e6f0', 1.05], air: ['#b6e6ee', 1.05] } satisfies Light,
  steel: '#4b575e', rock: '#33464a', glass: '#5d767c',
  lamp: '#e8cf9f',
  /** The dome: radius, height of its middle over the board, ribs all around and rings up to the top, and how wide they are. */
  dome: { radius: 205, up: -60, ribs: 30, rings: 8, wide: 1.5 },
  /** Others like it, as [degrees to the right of the front, distance, size]. */
  others: [[-13, 330, 30], [-4, 415, 20], [9, 345, 25], [20, 430, 40], [-27, 420, 36], [34, 350, 24], [-41, 340, 26]],
} as const;
