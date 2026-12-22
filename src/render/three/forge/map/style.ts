/**
 * Look settings for the forge map (Harrow Quarry). Everything the map's shaders and lights use
 * that is a matter of taste lives here; the models and textures come from art/forge/map.
 */
export const MAP_STYLE = {
  /** Low sun from the west, slightly in front, so south faces get grazing light and shadows fall east. */
  sun: { from: [-0.78, 1.0, 0.34] as [number, number, number], color: '#ffdfb8', intensity: 3.3 },
  /** Image light: what metal reflects and what fills the shadows. */
  sky: { zenith: '#7f97b5', horizon: '#b4b9bb', ground: '#2b2a28', glow: '#ffd9a8', intensity: 0.62 },
  exposure: 1.45,
  shadow: { size: 2048, reach: 60, bias: -0.0006, normalBias: 0.06, softness: 1.6 },

  /** The land sinks into this color with distance from the board, so the eye stays on the match. */
  haze: { color: '#10161b', near: 34, far: 270, strength: 0.9, mist: '#54636a', mistAmount: 0.22 },
  background: '#10161b',

  /** Quarry floor: how grey the soil is, and how bright the loose slate and turf. */
  ground: { soilGrey: 0.45, soil: 0.6, scree: 0.36, screeCalm: 0.5, turfCalm: 0.55, turfGrey: 0.38, turf: 0.72 },

  board: {
    /** Overall tile brightness per ring, outer to center. Rises toward the prize in the middle. */
    gain: [1.24, 1.0, 1.42, 1.3],
    /** Pulls each ring's texture toward its own average, so busy materials do not fight with units. */
    calm: [0.12, 0.1, 0.42, 0.15],
    /** Same, for color only. */
    grey: [0.35, 0.1, 0.28, 0.12],
    /** Lightness spread between neighbouring slabs. */
    tileVariation: 0.07,
    dirt: '#3b3832', dirtAmount: 0.4,
    moss: '#3b4230', mossAmount: 0.38,
    normalStrength: 1.0,
    /** Worn paint on the frames where one ring meets the next, and the stencil on every slab. */
    ringPaint: ['#b9c3cc', '#dfe6dc', '#c9a08c', '#e2c07c'],
    /** Opacity of the frame lines, and of the unit stencil, which has to stay readable for new players. */
    paintAlpha: 0.5, stencilAlpha: 0.78,
  },

  water: {
    deep: '#0b1f22', shallow: '#3c5350', foam: '#9aa5a0', roughness: 0.14, scale: 1 / 19, speed: 0.016,
    /** How fast the water turns opaque with depth. */
    murk: 0.62,
    /** Fake mirror: overcast sky colors, the tone of reflected banks, and how strong the mirror is. */
    skyDark: '#3a4c52', skyLight: '#5f757b', shore: '#141b19', mirror: 0.26,
  },
  fog: { color: '#070a0d', explored: 0.24, unexplored: 0.46, blur: 1.6, spill: 26 },
  /** Below this many pixels per world unit, rocks and trees switch to simpler models. */
  farZoom: 9,
  foliage: { tint: [0.5, 0.64, 0.6], sway: 0.09 },
  structure: { teamGain: 0.5, teamGrey: 0.18 },
} as const;
