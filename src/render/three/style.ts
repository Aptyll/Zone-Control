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
  healthBar: { high: '#5dff8a', mid: '#ffd23d', low: '#ff4a4a', back: '#000000' },
};
