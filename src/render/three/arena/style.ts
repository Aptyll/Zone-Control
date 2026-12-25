import { UT } from '../../../config';

/**
 * Every look number of the Light Lines arena (Noah's pick, 2026-12-24): a dim, satin training
 * floor that stays quieter than the units on it. Colors are what the surface is painted, before light.
 */
export const ARENA = {
  background: '#050609',
  /** The horizon, where the floor ends when it is seen from low down. */
  haze: '#161e29',
  exposure: 1.0,
  sun: { from: [-0.62, 1, 0.42] as [number, number, number], color: '#f1f5ff', intensity: 2.7 },
  /** Even studio light that fills the shadows and gives metal something to reflect. */
  fill: 0.42,
  shadow: { size: 2048, reach: 60, bias: -0.0006, normalBias: 0.05, softness: 0.17 },

  floor: {
    /** Panel color per ring, outer to center: one small step lighter each. */
    ring: ['#1f2327', '#25292e', '#2b3035', '#34393f'],
    /** How much lighter than their panel the inlaid lines and the unit symbol are, per ring. The outer ring is the plainest, so it gets more. */
    lineLift: [0.95, 0.76, 0.68, 0.66],
    symbolLift: [1.15, 0.95, 0.85, 0.8],
    symbolSize: 7,
    /** Half width of an inlaid line and of the gap between tiles, world units. */
    lineWidth: 0.07,
    seam: 0.13,
    /** Lightness spread between neighbouring tiles of a ring. */
    variation: 0.08,
    /** The thin dark frame around the board. Beyond it there is nothing. */
    border: '#0d1014',
    borderWidth: 3.2,
    bay: '#14171c',
    bayLine: 0.35,
    /** Team line on the edge of a tile that holds a bunker. */
    heldLine: 0.42,
  },

  building: {
    shell: '#414852', trim: '#1a1e24', pale: '#7d8794', deck: '#4a515b', deckDark: '#0e1013', 
    /** Light inside a manned bunker, seen through its slits. */
    slit: '#e08a3a', icon: '#0b0e13',
    light: '#dfeaff',
    /** Team paint and team lights, as a share of the full team color. */
    paint: 0.5, teamLight: 0.75,
  },
  /**
   * Dark contact patch under a figure. It fades from `near` to `far` between two zoom levels (pixels per
   * world unit), so it does not swallow a figure that is a few pixels tall.
   * `reach` is its size as a multiple of the figure. `building` is the shade around buildings: it reaches `spread` world units past the walls.
   */
  contact: { near: 0.5, far: 0.05, nearZoom: 24, farZoom: 5.5, building: 0.55, reach: 1.45, spread: 1.5, core: 0.85, tower: 1.6 },
  /**
   * Light that shots and blasts throw on the floor and on whatever stands near (see `flashLight.ts`). `strength` 1 is
   * about as bright as the sun. Radii of blasts are multiples of the blast's own size. Nothing here is ever always on.
   */
  flash: {
    color: '#ffb469',
    /** How far ahead of the shooter the light sits. */
    ahead: 1.1,
    shot: {
      [UT.Trooper]: { radius: 3.2, strength: 1.5, seconds: 0.11 },
      [UT.Raider]: { radius: 2.8, strength: 1.2, seconds: 0.09 },
      [UT.Brute]: { radius: 4.4, strength: 2.4, seconds: 0.16 },
      [UT.Sniper]: { radius: 4.6, strength: 2.6, seconds: 0.13 },
      [UT.Howitzer]: { radius: 7.5, strength: 4, seconds: 0.2 },
    } as Record<number, { radius: number; strength: number; seconds: number }>,
    /** A Raider's charge on a building. */
    charge: { radius: 4, strength: 3, seconds: 0.25 },
    blast: { radius: 2.6, strength: 5, seconds: 0.45 },
    collapse: { radius: 3.4, strength: 6, seconds: 1.1 },
    nuke: { radius: 1.9, strength: 7, seconds: 1.5 },
  },
  /** Brightness of the gem over the watchtower on the old quarry map, with and without a holder. */
  towerGem: { held: 1.3, neutral: 0.55 },

  /**
   * A building that is not there yet: the one at the mouse, or a planned one. `tint` is how much of its own color gives
   * way to the one color it gets, `base` how bright that is in the shade and `shine` how much light adds. `alpha` at the
   * mouse and `planned` are how solid it is. `order` puts it above the fog. A red one comes `over` world units towards
   * the camera, which looks the same but keeps the building that is in its way from hiding it. No building is as tall.
   */
  ghost: { tint: 0.62, base: 0.08, shine: 2.1, alpha: 0.7, planned: 0.56, order: 5.3, over: 12 },

  /** How fast a sensor tower's dish turns, radians per second. */
  dishTurn: 0.7,
  /** A sentry turret falls from `height` for `seconds`. It can shoot at once, so this has to be short. Its head jumps back by `kick` with each shot. */
  dropIn: { height: 7, seconds: 0.28, kick: 0.16 },

  /** The arch over a Howitzer that is being built: how fast it slides and how far. */
  gantry: { speed: 1.3, reach: 1.5 },
  /** Floor grate the steam around the center zone comes out of. `half` widths in world units, `dark` and `slat` as shares of the panel color. */
  vent: { half: 0.5, slats: 0.9, dark: 0.45, rim: 0.7 },

  crystal: { glow: 0.26, body: 0.7 },
  /** Darkness over what was seen before and over what was never seen. Never black: the tile symbols have to stay readable everywhere. `steam` is how much of the center steam it hides. */
  fog: { color: '#070c16', explored: 0.38, unexplored: 0.6, spill: 26, steam: 0.75 },

  /**
   * A new unit is drawn walking from inside its bunker to where the simulation already has it. Drawing only.
   * `speed` is in world units per second, `maxSeconds` caps the walk, `clear` is the room it keeps to the walls.
   */
  exit: { speed: 13, maxSeconds: 1.5, clear: 1.0 },
  /**
   * Guns in the slits of a bunker. A soldier changes port when another faces the enemy better by `settle` radians.
   * Its gun turns up to `swing` radians to a side, comes out at `gunSpeed` lengths per second, stays fully out
   * `watch` seconds after a shot and `rest` of the way out otherwise. `recoil` is in model units.
   * `flash` is how much larger its muzzle fire is than a soldier's in the open, because it stands for the whole soldier.
   */
  garrison: { settle: 0.35, swing: 0.95, gunSpeed: 6, watch: 1.6, rest: 0.45, recoil: 0.2, flash: 1.5 },

  /**
   * A building going up. Pieces come in one by one as the simulation's progress reaches their turn, so the look never
   * runs ahead of the real build. `drop` is how many seconds one piece takes to come down from `height`,
   * `power` how long the finished building takes to light up.
   */
  assembly: { drop: 1.1, height: 3.2, power: 0.7, weld: 0.22 },
  /**
   * A damaged building. Under each share of its health in `stages` it looks worse: thin smoke, then dark smoke and
   * burnt holes, then open fire. `every` is the seconds between puffs per stage, `flameEvery` between flames.
   */
  damage: { stages: [0.75, 0.5, 0.25], every: [0.3, 0.17, 0.12], flameEvery: 0.05 },
  /**
   * A building coming down: the walls give way at `burst` seconds, the wreck lies there cooling and then sinks into the
   * floor by `depth` during the last `sink` of its `seconds`. It lies low because units can walk there at once. `tone` is how dark
   * it burns, `paint` how much of its team color is left, `char` how long that takes.
   */
  collapse: { burst: 0.14, seconds: 14, sink: 2.2, depth: 1.5, tone: 0.6, paint: 0.28, char: 1.4 },
} as const;
