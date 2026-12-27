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
  /** The key light: one large warm lamp up on the left, a little behind the board. Shadows fall to the right, where they are seen. */
  sun: { from: [-0.88, 1, -0.16] as [number, number, number], color: '#fff5e8', intensity: 3.3 },
  /** Cool light from all around, which fills the shadows and gives metal something to reflect. */
  fill: 0.62,
  room: { base: '#74849c', floor: '#1c2430', lamp: '#fff8ee', lampPower: 3.2, rim: '#c0cfe8', rimPower: 7, rimFrom: [0.35, 1] as [number, number] },
  shadow: { size: 2048, reach: 60, bias: -0.0006, normalBias: 0.05, softness: 0.11 },

  floor: {
    /** Panel color per ring, outer to center: one small step lighter each. */
    ring: ['#121720', '#141a23', '#161c26', '#1a202a'],
    /** How much lighter than their panel the inlaid lines and the unit symbol are, per ring. The outer ring is the plainest, so it gets more. */
    lineLift: [0.9, 0.75, 0.66, 0.6],
    symbolLift: [1.9, 1.6, 1.45, 1.3],
    symbolSize: 7,
    /** Half width of an inlaid line and of the gap between tiles, world units. */
    lineWidth: 0.07,
    seam: 0.13,
    /** Lightness spread between neighbouring tiles of a ring. */
    variation: 0.1,
    /** Every tile catches the lamp a little more on the side toward it: so much brighter there, and so much darker at the far side. It makes each tile a plate of its own. */
    fall: 0.24,
    /** The machined edge of a tile: how wide, how much brighter where it faces the lamp and how much darker where it turns away. */
    chamfer: { width: 0.3, lit: 1.05, shade: 0.5 },
    /** Lines and symbols are cut into the tile: how far the shadow of the cut reaches, how dark it is, and up to how many world units per pixel it is drawn. */
    cut: { line: 0.075, symbol: 0.11, dark: 0.42, until: 0.11 },
    /** Fine brushed grain, turned by a quarter from tile to tile. Too fine to read as a texture. */
    grain: 0.022,
    /**
     * The lamps of the hall mirrored in the satin floor: soft bands `every` world units, `power` in linear light. Every
     * tile lies a little differently, so the band jumps by up to `tilt` world units from one to the next.
     */
    sheen: { every: 62, tilt: 13, power: 0.009, color: '#dfe9ff', inlay: 1.9 },
    /** The hall is lit from above its middle: brightness there and far out at the corners. `reach` is where it has mostly faded. */
    pool: { middle: 1.2, edge: 1.14, reach: 78 },
    /** The thin dark frame around the board. */
    border: '#0b1017',
    borderWidth: 3.2,
    /**
     * The board is a thick slab: a machined lip on top of the frame, brighter toward the lamp, and below it the side that
     * the camera sees, `side` world units of it. `wall` is its brightness at the top and at the bottom,
     * where it has to be as dark as the ground: otherwise its foot is a hard line right behind the console.
     */
    slab: { lip: 0.34, lit: 5, shade: 1.7, side: 2.6, wall: [0.95, 0.03] },
    /** The dark ground around the board: how bright right beside it, and after how many world units it has mostly faded to black. `shadow` is how far the shade of the slab reaches onto it. Nothing stands on it. */
    around: { near: 0.8, fades: 24, shadow: 3.2 },
    bay: '#10161e',
    bayLine: 0.35,
    /** Team line on the edge of a tile that holds a bunker. */
    heldLine: 0.42,
  },

  building: {
    shell: '#3a414b', /** Ribs and frames, a lighter steel than the armor between them. */ rib: '#5b6470', trim: '#1a1e24', pale: '#7d8794', deck: '#4a515b', deckDark: '#0e1013', 
    /** Light inside a manned bunker, seen through its slits. */
    slit: '#e08a3a', icon: '#0b0e13',
    light: '#dfeaff',
    /** Team paint and team lights, as a share of the full team color. */
    paint: 0.5, teamLight: 0.75,
    /** Bare steel, and team paint as glossy enamel. `falls`: how much darker the paint gets per world unit away from the lamp. */
    steel: { rough: 0.42, metal: 0.38 },
    enamel: { rough: 0.3, falls: 0.085 },
    /** The sign on a roof is let into the paint: how far its edge reaches, as a share of the sign, and how bright and how dark its two sides are. */
    inlay: { edge: 0.014, lit: 0.5, dark: 0.55 },
    /**
     * Only for a look from low down and close by (see closeup.ts). `longest` is the longest side of a triangle and `cell` the
     * width of a cell of the grid that shade is measured in, in units of the model. Paint is gone within `reach` of an
     * edge, in a ragged line (`rag`); `soft` and `fine` are how often the picture of clouds for that repeats per unit. What
     * shows there is `bare` steel with this `metal` and `polish` (roughness), `worn` of the way: less on dark frames. `uneven` is how much the
     * roughness of paint changes from place to place, `spots` how dark and light it gets, `shade` how much a hollow keeps out
     * of the light from around.
     */
    close: {
      longest: 0.8, cell: 0.11, reach: 0.026, soft: 0.11, fine: 0.9, rag: { from: 0.62, to: 0.8, pull: 0.3 }, bare: '#737b85', metal: 0.7, polish: 0.5,
      worn: { dark: 0.2, light: 0.75 }, scratches: 0.5, uneven: 0.32, spots: [0.86, 1.12], dirt: 0.45, shade: 0.9,
      /** A burnt hole: how large it is and how much wider than high, how many strips of steel stick out of it, and its colors. */
      scar: { hole: 0.5, wide: 1.4, torn: 9, steel: '#737a85', back: '#474c54', soot: '#121417', embers: '#8a2c06', inside: '#040405' },
      /** The room behind the door and its lamp. `dark` is what little light there is everywhere, `door` what comes in from outside. */
      hall: { lamp: 0.035, dark: 0.0025, door: 0.02, tint: [0.86, 0.94, 1.06] },
      bulb: '#aab4c4',
    },
  },
  /**
   * Dark contact patch under a figure. It fades from `near` to `far` between two zoom levels (pixels per
   * world unit), so it does not swallow a figure that is a few pixels tall.
   * `reach` is its size as a multiple of the figure. `building` is the shade around buildings: it reaches `spread` world units past the walls.
   */
  contact: { near: 0.4, far: 0.05, nearZoom: 24, farZoom: 5.5, building: 0.5, reach: 1.15, spread: 0.9, core: 0.9, tower: 1.6 },
  /**
   * Light that shots and blasts throw on the floor and on whatever stands near (see `flashLight.ts`). `strength` 1 is
   * about as bright as the sun. Radii of blasts are multiples of the blast's own size. Nothing here is ever always on.
   */
  flash: {
    color: '#ffd9ae',
    /** How far ahead of the shooter the light sits. */
    ahead: 1.1,
    shot: {
      [UT.Trooper]: { radius: 2.4, strength: 0.9, seconds: 0.11 },
      [UT.Raider]: { radius: 2.1, strength: 0.7, seconds: 0.09 },
      [UT.Brute]: { radius: 3.2, strength: 1.4, seconds: 0.16 },
      [UT.Sniper]: { radius: 3.4, strength: 1.6, seconds: 0.13 },
      [UT.Howitzer]: { radius: 5.6, strength: 2.2, seconds: 0.2 },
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
  /** The slot in the floor that the mist around the center zone comes out of: half its width in world units, and how dark it is as a share of the panel color. */
  vent: { half: 0.16, dark: 0.35 },
  /**
   * The mist around the center zone: plain enough to show where nobody can see across, but never brighter than an army.
   * It is densest on the line and thins out over `inward` and `outward` world units. `swell` is the size of its slow
   * waves, `sway` how far they push it, `thin` how much is left where it is thinnest, `sheets` the heights of its layers.
   * `order` puts it under the fog of war.
   */
  mist: { color: '#7d8dab', alpha: 0.075, inward: 1.0, outward: 0.6, corner: 1.6, swell: 9, sway: 0.7, thin: 0.55, sheets: [0.25, 0.8, 1.35], order: 4.7 },

  crystal: { glow: 0.26, body: 0.7 },
  /** Darkness over what was seen before and over what was never seen. Never black: the tile symbols have to stay readable everywhere. */
  fog: { color: '#070c16', explored: 0.38, unexplored: 0.6, spill: 26 },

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
   * `line` is how strong the line round a bunker's tile is from the start: the site itself is a dark pit that shows no color yet.
   */
  assembly: { drop: 1.1, height: 3.2, power: 0.7, weld: 0.22, line: 0.55 },
  /**
   * A damaged building. Under each share of its health in `stages` it looks worse: thin smoke, then dark smoke and
   * burnt holes, then open fire. `every` is the seconds between puffs per stage, `flameEvery` between flames.
   */
  damage: { stages: [0.75, 0.5, 0.25], every: [0.3, 0.17, 0.12], flameEvery: 0.05 },
  /** Burnt wreckage: how fine the blotches of soot are, and how dark and light they get. It does not shine. `ash` is how much
   * color the fire takes out of the paint, because dark yellow would read as brown rust. `dust` is the pale ash that lies on whatever faces up. */
  soot: { scale: 1.8, dark: 0.62, light: 0.95, ash: 0.3, dust: '#16181c' },
  /**
   * A building coming down: the walls give way at `burst` seconds, the wreck lies there cooling and then sinks into the
   * floor by `depth` during the last `sink` of its `seconds`. It lies low because units can walk there at once. `tone` is how dark
   * it burns, `paint` how much of its team color is left, `char` how long that takes.
   */
  collapse: { burst: 0.14, seconds: 14, sink: 2.2, depth: 1.5, tone: 0.6, paint: 0.4, char: 0.6 },
} as const;
