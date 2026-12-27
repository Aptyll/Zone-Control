import { UT } from '../../config';

/** three.js layer of meshes that are only drawn into the shadow map: coarser stand-ins for detailed models. */
export const SHADOW_LAYER = 1;

/**
 * Graphics levels, best first. The first is the full look. Player choices are high (0), medium (2) and low (4);
 * automatic may also stop in between. Every step has to save something on any screen, so none relies on `pixels` alone.
 * Units, health bars, team colors and effects that carry information stay at every level.
 */
export const QUALITY = [
  { name: 'high', pixels: Infinity, shadows: 1, triangles: 1, tankLod: 0, wisps: true, smoothSmoke: true, portraits: true },
  { name: 'high-', pixels: 2_600_000, shadows: 0.5, triangles: 0.6, tankLod: 0, wisps: true, smoothSmoke: true, portraits: true },
  { name: 'medium', pixels: 2_000_000, shadows: 0.5, triangles: 0.45, tankLod: 1, wisps: false, smoothSmoke: true, portraits: true },
  { name: 'medium-', pixels: 1_400_000, shadows: 0.5, triangles: 0.3, tankLod: 1, wisps: false, smoothSmoke: false, portraits: false },
  { name: 'low', pixels: 1_000_000, shadows: 0, triangles: 0.2, tankLod: 2, wisps: false, smoothSmoke: false, portraits: false },
] satisfies Array<{
  name: string;
  /** Most pixels to draw. The picture is stretched to the window, and text stays sharp. */
  pixels: number;
  /** Shadow map size as a share of the full one. 0 leaves only the soft contact shade under each unit. */
  shadows: number;
  /** Share of the triangle budget for soldiers. */
  triangles: number;
  /** Levels of detail left out for Howitzers. */
  tankLod: number;
  /** Small smoke from single shots and hits. Explosions, fires and nukes keep theirs. */
  wisps: boolean;
  /** Blends between pictures of the smoke animation. */
  smoothSmoke: boolean;
  /** The soldiers in the unit display breathe and look around. */
  portraits: boolean;
}>;

/**
 * Style numbers every three.js look shares: camera tilt, sizes, bars and marks. Combat effects are in `combat/style.ts`.
 * The board, buildings and light of the normal look are in `arena/style.ts`, the units in
 * `forge/units/style.ts`, and the Howitzer in `forge/siege/look.ts`.
 */
export const STYLE3D = {
  /** Camera pitch above the horizon in degrees. 90 is straight top-down. Open decision V2. */
  pitchDeg: 60,
  /** How far a camera near the floor sees. The walls around the board are up to 600 away from it. */
  lensFar: 1800,
  /** One that looks from further away than this leaves out what is right before it, or surfaces that lie close together would flicker. */
  lensNear: 40,

  shadow: { alpha: 0.42, scale: 1.25, offsetX: 0.18, offsetZ: -0.1 },

  /** Height of each simple unit shape's top (used until the models load), in multiples of its radius. Health bars sit above this. */
  unitTop: {
    [UT.Trooper]: 1.4,
    [UT.Raider]: 0.85,
    [UT.Brute]: 1.55,
    [UT.Sniper]: 0.9,
    [UT.Howitzer]: 1.0,
    [UT.Builder]: 0.85,
  } as Record<number, number>,

  structure: {
    /**
     * A building that is out of sight, under the fog that already darkens it. Seen as a whole board (`farZoom` pixels
     * per world unit) it is only the fog, or its roof is a few pixels that are nearly black.
     */
    remembered: { near: 0.62, far: 1.15, nearZoom: 18, farZoom: 7 },
    unbuiltShade: 0.55,
    /** A retired bunker makes nothing, so it goes dark. */
    retiredShade: 0.55,
  },

  rock: { color: '#27324a', height: 0.75 },
  /** Models are drawn this much larger than the simulation radius, for presence at normal zoom. */
  unitScale: 1.2,
  particleScale: 1.3,
  /** The arc at the feet of soldiers from an elite bunker: how strong, how much of a circle and how wide, in world units. Never a whole circle, which means selected. */
  elite: { alpha: 0.85, share: 0.3, line: 0.12 },
  /**
   * Unit health bars, in world units unless noted. Fill colors are HEALTH in palette.ts.
   * `fit` is for the detailed models at their built size: how wide the bar is, and how far above the feet
   * it floats on screen, enough to clear head and wings. It scales with the model, not the collision radius.
   */
  healthBar: {
    /** Simple shapes: width as a multiple of the drawn radius, so a bar stays about as wide as its body. */
    width: 1.75,
    /** World units, kept between these CSS pixel sizes. */
    thickness: 0.2,
    minWidthPx: 5,
    minThicknessPx: 2,
    maxThicknessPx: 6,
    /** Bunkers and other buildings. */
    building: { thickness: 0.34, minThicknessPx: 3, maxThicknessPx: 9, sections: 10 },
    framePx: 1,
    /** Below this zoom (pixels per world unit) bars drop their dark frame, which would cover the army. */
    frameZoom: 8,
    /** Corner radius as a share of half the height. */
    round: 0.7,
    frame: '#07090c',
    frameAlpha: 0.88,
    /** Brightness of the empty part and of the lower edge of the fill, and how much white the upper edge gets. */
    track: 0.13,
    bottom: 0.5,
    sheen: 0.24,
    /** Dividers show once a section is at least this wide. */
    sectionPx: 7,
    divider: 0.35,
    /** After damage a pale strip marks what was lost, then drains (share of a full bar per second). */
    lost: '#8f96a2',
    drain: 1.5,
    progress: '#cfe0f5',
    fit: {
      [UT.Trooper]: { width: 1.15, rise: 1.2 },
      [UT.Raider]: { width: 1.15, rise: 1.34 },
      [UT.Brute]: { width: 1.6, rise: 1.5 },
      [UT.Sniper]: { width: 1.15, rise: 1.3 },
      [UT.Builder]: { width: 1.05, rise: 1.2 },
    } as Record<number, { width: number; rise: number }>,
    /** Gap above the top of a simple shape. */
    gap: 0.55,
  },
};
