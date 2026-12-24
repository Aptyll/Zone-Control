import { ST, UT } from '../../config';
import { GROUND } from '../palette';

/**
 * Every art-style choice of the three.js renderer lives here or in `models.ts`.
 * To try a different look, change this file (camera tilt, light, colors, proportions)
 * and the shape functions in `models.ts`. Nothing else in the renderer holds style numbers.
 *
 * Current style: a neutral placeholder version of "Night Board" from
 * docs/visuals/art-direction.md. Solid low-poly pieces, team color on every face,
 * one warm light, a dark board. Noah has not picked the final style yet.
 */
export const STYLE3D = {
  /** Camera pitch above the horizon in degrees. 90 is straight top-down. Open decision V2. */
  pitchDeg: 60,

  background: GROUND.void,
  ground: {
    /** Tile fill colors are GROUND.ring from palette.ts times this. Leave at 1 unless the whole board needs lifting. */
    brightness: 1.0,
    /** Half-width of the groove between tiles, world units, and how dark it is (0 black, 1 none). */
    grooveWidth: 0.45,
    grooveShade: 0.2,
    /** Lit and shaded rims that make each tile read as a raised slab. */
    bevelWidth: 0.7,
    bevelStrength: 0.4,
    /** Random lightness difference between tiles, as a fraction. */
    tileVariation: 0.09,
    subGridAlpha: 0.028,
  },

  light: {
    /** Direction the key light comes from (x east, y up, z south). */
    from: [-0.45, 1, 0.55] as [number, number, number],
    color: '#fff1dc',
    intensity: 3.1,
    sky: '#aebfff',
    ground: '#2a2238',
    ambient: 1.15,
  },

  shadow: { alpha: 0.42, scale: 1.25, offsetX: 0.18, offsetZ: -0.1 },

  /** Height of each unit model's top, in multiples of its radius. Health bars sit above this. */
  unitTop: {
    [UT.Trooper]: 1.4,
    [UT.Raider]: 0.85,
    [UT.Brute]: 1.55,
    [UT.Sniper]: 0.9,
    [UT.Howitzer]: 1.0,
    [UT.Builder]: 0.85,
  } as Record<number, number>,

  structure: {
    height: { [ST.Bunker]: 2.0, [ST.Depot]: 1.1, [ST.Sensor]: 0.9, [ST.Shield]: 1.0 } as Record<number, number>,
    foundation: '#141b28',
    /** Wall color is the team color multiplied by this. */
    wallShade: 0.42,
    roofShade: 0.95,
    rememberedShade: 0.5,
    unbuiltShade: 0.55,
  },

  watchtower: { base: '#1e2738', tower: '#32405c' },
  rock: { color: '#27324a', height: 0.75 },
  crystalBrightness: 1.25,
  /** Models are drawn this much larger than the simulation radius, for presence at normal zoom. */
  unitScale: 1.2,
  /** Fog dims the board instead of hiding it. Opacity of the fog sheet in each state. */
  fog: { color: '#05080f', explored: 0.38, unexplored: 0.62 },
  tracer: { width: 0.2, length: 1.6, height: 0.8, shellSize: 0.5 },
  particleScale: 1.3,
  /** Mark a nuke leaves on the ground. */
  scorch: { seconds: 75, alpha: 0.6, ember: '#ff6a3a', emberSeconds: 10 },
  selection: '#7dff9a',
  /**
   * Unit health bars, in world units unless noted. Fill colors are HEALTH in palette.ts.
   * `rise` is how far above the unit's feet the bar floats on screen, enough to clear its head and wings.
   */
  healthBar: {
    /** Width as a multiple of the drawn radius, so a bar stays about as wide as its body. */
    width: 1.75,
    thickness: 0.13,
    minWidthPx: 5,
    minThicknessPx: 2,
    backAlpha: 0.72,
    /** Below this zoom (pixels per world unit) bars drop their dark frame, which would cover the army. */
    frameZoom: 8,
    rise: {
      [UT.Trooper]: 1.2,
      [UT.Raider]: 1.34,
      [UT.Brute]: 1.5,
    } as Record<number, number>,
    /** Gap above the model's top for types without their own rise. */
    gap: 0.55,
  },
};
