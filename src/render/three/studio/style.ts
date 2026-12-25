import type { SkinUnit } from '../../../collection/catalog';
import type { SpecialName } from '../forge/skins/specials';

/**
 * How a unit fills a picture: `size` world units around a point `up` above the floor and `aside` to the right of its
 * feet. The camera looks `down` by this many degrees, or by the usual `pitch`.
 */
export interface Framing {
  size: number;
  up: number;
  aside: number;
  down?: number;
}

/** Every look number of the studio, where units are shown large outside of a match. Its light comes from the camera's side: the arena's lamp stands behind the board, which would leave a face in the dark. */
export const STUDIO = {
  light: { sun: { from: [-0.62, 1, 0.42] as [number, number, number], color: '#f1f5ff', intensity: 2.7 }, fill: 0.42 },
  /** Opening angle of the lens in degrees. A long one, so a rifle that points at the camera does not look huge. */
  lens: 20,
  /** How far the camera looks down, in degrees. */
  pitch: 15,
  /** Turn of a unit in a picture, in radians away from facing the camera. */
  turn: 0.55,
  /**
   * The floor and the tiles on it: how far in from the edge of a tile its inlaid frame and the line in the player's color
   * lie, and half the width of these lines and of the seam. `fade` is where the floor starts to get darker and where it
   * ends, in world units from the middle.
   */
  floor: { color: '#14171b', panel: '#2b3036', rough: 0.55, tiles: 3, frame: 0.24, team: 0.1, line: 0.014, seam: 0.03, lift: 1.1, light: 0.3, fade: [1.5, 8] },
  /** The unit in the middle of the Collection page. */
  turntable: {
    /** Room around the unit, next to a picture, room at the sides of its tile, and how much lower the camera looks, which leaves space for the tile. */
    room: 1.32, sides: 1.2, lower: 0.13,
    /** How far each unit stands turned away from the camera, in radians, and how it sways around that. */
    turn: { trooper: 0.4, raider: 0.45, brute: 0.3, sniper: 0.45, howitzer: 0.75, builder: 0.4 } satisfies Record<SkinUnit, number>,
    sway: { width: 0.42, speed: 0.4 },
    /** Radians per pixel the mouse moves. After `rest` seconds it turns back. */
    drag: 0.011, rest: 2.5, back: 1.6,
    /** Units run in from this far away, in world units, at this speed, and slow down on the last steps. */
    away: 6.5, speed: 9, brake: 5,
    /** How fast it turns and how fast the camera follows another size, per second. */
    turnRate: 9, zoomRate: 5,
    /** Seconds a new finish takes from the feet to `top`, in world units. */
    wipe: 0.5, top: 2.5,
  },
  /**
   * A profile picture as a plaque: half its height, how thick it is and the width of its rim. It hangs with its middle
   * `up` above its tile, half as wide as `tile`, and moves up and down by `bob`. `turn` and `sway` are as on the
   * turntable. On the way out of a crate it rises by `arc` and turns around once, and on the page another picture comes
   * with a turn of `flip` seconds. `size` is what a camera shows around it. `dim` is how much light is left in a
   * picture that has turned away, and `gloss` how rough the glass over it is.
   */
  plaque: { half: 0.98, thick: 0.18, rim: 0.1, up: 1.18, tile: 1.35, bob: { height: 0.025, speed: 1.7 }, turn: 0.32, sway: 0.7, arc: 0.45, flip: 0.55, size: 2.3, dim: 0.45, gloss: 0.32, most: 3 },
  /** The same for a background, which is a wide plaque: half its width and height, and how much of each corner is cut off. Wider than this it would not fit through the door of a crate. */
  wide: { half: [1.42, 0.85], cut: 0.3, tile: 1.65, size: 2.5 },
  /** Half the width of the tile under a unit. */
  tile: { trooper: 1.35, raider: 1.35, brute: 1.6, sniper: 1.35, howitzer: 2.4, builder: 1.5 } satisfies Record<SkinUnit, number>,
  /** The light on the wall behind an act and behind a picture: its colors, its reach next to the frame, and how far up in it. */
  wall: {
    act: { near: '#262d36', far: '#07090c', reach: 0.8, up: 0.55 },
    picture: { near: '#4a5461', far: '#1d2228', reach: 0.75, up: 0.6 },
    /** The light on a slab of the console, see .portrait in ui/selection.css. */
    portrait: { near: '#434d57', far: '#1c2126', reach: 0.75, up: 0.6 },
  },
  /** Brighter light for the portraits of the console, because they stand next to the rendered ones of the standard look. */
  portrait: { sun: 3.2, fill: 5 },
  /** How much light the surroundings give, next to a match. */
  fill: 1.15,
  /** Size of the shadow map, and how many world units it covers. */
  shadow: 1024,
  area: 14,
  /** The shadow map reaches this much further with a crate in the picture. */
  crate: { area: 1.4 },
  dust: { color: '#59626e', most: 96, count: 44, speed: 5, size: 1.1, alpha: 0.34, seconds: 1.3 },
  /**
   * Opening a crate. It falls from `height` for `fall` seconds, waits, and its ramp comes down within `ramp` seconds.
   * Then its soldiers come out `after` seconds apart. `crate` and `tiles` are how far behind and before the middle the
   * two stand, and the row of tiles has a `gap` between them.
   */
  opening: {
    height: 15, fall: 0.5, wait: 0.28, ramp: 0.34, after: 0.2, speed: 7.5,
    /** Seconds the crate waits up there for the armor of a special skin to download. */
    patience: 6,
    crate: -4.5, tiles: 1.2, gap: 0.45,
    /** A legendary one waits longer, walks at this share of the speed, and the camera comes closer until it is this far along its way. */
    legend: { wait: 0.3, pace: 0.58, close: 0.86, until: 0.8 },
    /** Where a Howitzer starts, from the middle of the crate. It is too long to stand in it. */
    deep: -4.2,
    /**
     * What the camera shows: at least `size` world units, around the height `up`, and the whole row with some room at its
     * `sides`. `close` is the room around the one that stays.
     */
    size: 4.3, up: 1.42, sides: 1.2, close: 1.3, camera: 4,
    /** HUD pixels that stay free over and under the show for the text: during the choice, and after it. */
    margins: [120, 132], keptMargins: [48, 222],
    /** How much of its turn the unit under the mouse gives up to look at the player. */
    look: 0.75,
    shake: 0.07,
    /** How the crate takes off again, in world units per second, and how that grows with its height. */
    leave: { start: 2.5, gain: 5 },
  },
  /** Dark patch under a figure: its strength, and its size next to the figure's radius, and next to half of a plaque. */
  contact: { alpha: 0.6, reach: 1.5, plaque: 0.6 },
  /** Milliseconds per frame for taking pictures. At least one is taken. */
  budget: 6,
  radius: { trooper: 0.62, raider: 0.62, brute: 0.85, sniper: 0.6, howitzer: 1.9, builder: 0.75 } satisfies Record<SkinUnit, number>,
  body: {
    trooper: { size: 2.0, up: 0.86, aside: 0.12 },
    raider: { size: 2.05, up: 0.92, aside: 0.05 },
    brute: { size: 2.4, up: 1.04, aside: 0.08 },
    sniper: { size: 2.0, up: 0.86, aside: 0.16 },
    howitzer: { size: 4.6, up: 0.9, aside: 0.1 },
    builder: { size: 2.5, up: 1.1, aside: 0.04 },
  } satisfies Record<SkinUnit, Framing>,
  /** Head and shoulders, from the height of the eyes, because a helmet hides them from above. */
  face: {
    trooper: { size: 0.95, up: 1.28, aside: 0, down: 3 },
    raider: { size: 1, up: 1.32, aside: -0.04, down: 2 },
    brute: { size: 1.5, up: 1.45, aside: 0, down: 4 },
    sniper: { size: 0.95, up: 1.3, aside: 0, down: 2 },
    howitzer: { size: 2.9, up: 1.0, aside: 0.3, down: 9 },
    builder: { size: 1.35, up: 1.6, aside: 0, down: 4 },
  } satisfies Record<SkinUnit, Framing>,
  /** The same, framed like the portraits of the console (SHOTS in art/forge/units/portrait.py). */
  console: {
    trooper: { size: 0.74, up: 1.345, aside: 0, down: 2 },
    raider: { size: 0.8, up: 1.355, aside: -0.04, down: 1 },
    brute: { size: 1.3, up: 1.5, aside: 0, down: 2 },
    sniper: { size: 0.8, up: 1.335, aside: 0, down: 1 },
    howitzer: { size: 3.5, up: 0.72, aside: 0.12, down: 12 },
    builder: { size: 1.08, up: 1.7, aside: 0, down: 2 },
  } satisfies Record<SkinUnit, Framing>,
  /** The same for special skins. */
  specialFace: {
    knight: { size: 1.1, up: 1.37, aside: -0.02, down: 3 },
    hussar: { size: 1.1, up: 1.4, aside: -0.05, down: 4 },
    bastion: { size: 1.6, up: 1.5, aside: 0, down: 4 },
    lancer: { size: 1.05, up: 1.38, aside: 0, down: 3 },
  } satisfies Record<SpecialName, Framing>,
} as const;
