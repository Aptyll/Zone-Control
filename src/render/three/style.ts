import { UT } from '../../config';

/**
 * Style numbers every three.js look shares: camera tilt, effects, bars and marks.
 * The board, buildings and light of the normal look are in `arena/style.ts`, the units in
 * `forge/units/style.ts`, and the Howitzer in `forge/siege/look.ts`.
 */
export const STYLE3D = {
  /** Camera pitch above the horizon in degrees. 90 is straight top-down. Open decision V2. */
  pitchDeg: 60,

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
    rememberedShade: 0.5,
    unbuiltShade: 0.55,
    /** A retired bunker makes nothing, so it goes dark. */
    retiredShade: 0.55,
  },

  rock: { color: '#27324a', height: 0.75 },
  /** Models are drawn this much larger than the simulation radius, for presence at normal zoom. */
  unitScale: 1.2,
  tracer: { width: 0.2, length: 1.6, height: 0.8, shellSize: 0.5 },
  particleScale: 1.3,
  /** Mark a nuke leaves on the ground. */
  scorch: { seconds: 75, alpha: 0.6, ember: '#ff6a3a', emberSeconds: 10 },
  /** Strength of the ring under soldiers from an elite bunker. */
  eliteRing: 0.55,
  selection: '#7dff9a',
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
