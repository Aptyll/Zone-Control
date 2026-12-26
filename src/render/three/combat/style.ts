import { UT } from '../../../config';

/** How one weapon's shot looks in the air. Lengths are world units along its path, times are seconds. */
export interface ShotLook {
  /** Pieces of the shot: how far behind the head each starts, how long it is, and how far to the side it flies. */
  pieces: ReadonlyArray<{ back: number; length: number; side: number }>;
  width: number;
  /** Width of the pale core inside the team color, as a share of `width`. */
  core: number;
  /** Where it leaves the gun, from the simulation's launch point: to the shooter's right, and height above the floor. */
  side: number;
  height: number;
  /** A line that stays along the whole path after the shot, and how long it takes to fade. */
  line?: { width: number; seconds: number; alpha: number };
  /** Peak height above a straight line, for something thrown. */
  arc?: number;
  /** Smoke puffs left along the way. */
  smoke?: number;
}

/** What happens where a shot lands. */
export interface HitLook {
  /** A pop of light: size, seconds, and how many side by side. */
  pop: { size: number; seconds: number; count: number };
  sparks: number;
  sparkSpeed: number;
  /** 1 sprays back toward the shooter, -1 out of the far side. */
  sparkWay: 1 | -1;
  /** Ring of pushed air on the floor: final radius and seconds. */
  ring?: { radius: number; seconds: number; alpha: number };
  smoke?: number;
  /** Radius of the smudge it leaves on the floor, and how dark. */
  scuff?: { radius: number; alpha: number };
}

export const SHOT = { Rifle: 0, Pistols: 1, Slug: 2, Rail: 3, Turret: 4, Charge: 5 } as const;

/**
 * Every look number of shots, hits, the nuke and what battles leave on the floor. The Howitzer's are in
 * `forge/siege/look.ts`, and the light all of these throw on the floor is ARENA.flash in `arena/style.ts`.
 *
 * The rule: shape says which weapon, team color says whose, and nothing glows unless it was just fired or hit.
 */
export const FX = {
  /** Which look a unit type's shot has. */
  byUnit: { [UT.Trooper]: SHOT.Rifle, [UT.Raider]: SHOT.Pistols, [UT.Brute]: SHOT.Slug, [UT.Sniper]: SHOT.Rail } as Record<number, number>,

  shots: {
    // three short dashes in a row: a rifle burst
    [SHOT.Rifle]: { pieces: [{ back: 0, length: 0.75, side: 0 }, { back: 1.5, length: 0.65, side: 0 }, { back: 2.9, length: 0.55, side: 0 }], width: 0.1, core: 0.5, side: 0.27, height: 1.0 },
    // two bolts side by side, one from each pistol
    [SHOT.Pistols]: { pieces: [{ back: 0, length: 1.0, side: 0.24 }, { back: 0.9, length: 1.0, side: -0.24 }], width: 0.11, core: 0.45, side: 0, height: 0.95 },
    // one fat round with a smoke trail
    [SHOT.Slug]: { pieces: [{ back: 0, length: 0.55, side: 0 }], width: 0.3, core: 0.55, side: 0.6, height: 1.0, smoke: 2, line: { width: 0.13, seconds: 0.2, alpha: 0.3 } },
    // a hairline along the path, strongest at the hit, that runs out from the gun's end
    [SHOT.Rail]: { pieces: [{ back: 0, length: 2.6, side: 0 }], width: 0.1, core: 0.6, side: 0.27, height: 0.85, line: { width: 0.085, seconds: 0.3, alpha: 0.85 } },
    [SHOT.Turret]: { pieces: [{ back: 0, length: 1.3, side: 0.32 }, { back: 0, length: 1.3, side: -0.32 }], width: 0.13, core: 0.5, side: 0, height: 1.7 },
    // a charge thrown at a building
    [SHOT.Charge]: { pieces: [{ back: 0, length: 0.12, side: 0 }], width: 0.3, core: 0.5, side: 0, height: 1.0, arc: 1.7, line: { width: 0.06, seconds: 0.3, alpha: 0.35 } },
  } as Record<number, ShotLook>,

  hits: {
    [SHOT.Rifle]: { pop: { size: 0.34, seconds: 0.07, count: 1 }, sparks: 2, sparkSpeed: 5, sparkWay: 1 },
    [SHOT.Pistols]: { pop: { size: 0.32, seconds: 0.08, count: 2 }, sparks: 2, sparkSpeed: 4, sparkWay: 1 },
    [SHOT.Slug]: { pop: { size: 0.85, seconds: 0.1, count: 1 }, sparks: 6, sparkSpeed: 7, sparkWay: 1, ring: { radius: 1.25, seconds: 0.26, alpha: 0.4 }, smoke: 1, scuff: { radius: 0.75, alpha: 0.34 } },
    [SHOT.Rail]: { pop: { size: 0.6, seconds: 0.15, count: 1 }, sparks: 6, sparkSpeed: 13, sparkWay: -1 },
    [SHOT.Turret]: { pop: { size: 0.42, seconds: 0.07, count: 1 }, sparks: 3, sparkSpeed: 6, sparkWay: 1 },
    [SHOT.Charge]: { pop: { size: 0, seconds: 0, count: 0 }, sparks: 9, sparkSpeed: 8, sparkWay: 1, scuff: { radius: 1.3, alpha: 0.6 } },
  } as Record<number, HitLook>,
  /**
   * Seconds the streak of a gun that hits at once takes to reach its target, whatever the distance. The damage is already
   * done, so this is only long enough for the eye to see where the shot came from: about three frames.
   */
  quick: 0.055,
  /** How strong the path of a shot is right at the gun, as a share of its end, and how late along the way it gets strong. */
  trail: { start: 0.08, rise: 1.6 },
  popColor: '#ffe2b8',
  ringColor: '#c9d2de',
  /** Height at which shots land on a body, and how far in front of its center. */
  hitHeight: 0.75,
  hitDepth: 0.55,
  /** Screen pixels under which a shot's width never falls, so it can still be seen zoomed out. */
  minWidthPx: 1.3,
  /** Below this zoom (pixels per world unit) hits have no sparks, smoke or rings: they would be single pixels. */
  detailZoom: 9,
  /** The Raider's charge going off. */
  charge: { size: 1.7, seconds: 0.9, flash: 1.3, dust: 1.7 },
  /** The arc a deployed Howitzer's shell took. The shell itself lands at once, so this shows who fired it. */
  lob: { width: 0.17, seconds: 0.55, alpha: 0.42, steps: 14 },

  /**
   * What burns and blasts leave on the floor. However many lie on each other, the floor never gets darker than `soot`, and
   * the lines of a tile still show. `ash` is the pale part. `cover` is how much one hides at most, of the soot and of the ash.
   */
  marks: { soot: [0.05, 0.053, 0.06], ash: [0.12, 0.122, 0.128], cover: [0.62, 0.6] },

  casings: {
    /** Gone soon and gray: brass that stayed for half a minute made every battlefield look littered. */
    max: 400,
    seconds: 7,
    shrink: 2.5,
    /** Device pixels per world unit under which casings are not drawn. */
    minPixels: 12,
    color: '#474c54',
    /** Length and radius, and where the gun throws them out: forward, right and up from the shooter's center. */
    by: {
      [UT.Trooper]: { length: 0.2, radius: 0.036, count: 1, from: [0.35, 0.4, 0.95] },
      [UT.Brute]: { length: 0.3, radius: 0.085, count: 1, from: [-0.1, 0.75, 1.0] },
      [UT.Sniper]: { length: 0.34, radius: 0.042, count: 1, from: [0.3, 0.4, 0.8] },
    } as Record<number, { length: number; radius: number; count: number; from: readonly [number, number, number] }>,
  },

  /** Smudges from small weapons. Each `cell` of floor holds one that is refreshed, so long fights never turn the floor black. */
  scuff: { cell: 1.7, seconds: 24, fade: 14, maxAlpha: 0.6, heat: 0.7 },

  nuke: {
    max: 8,
    /** Seconds until the shock front reaches the edge of the blast. It stops there, so it shows the true size. */
    shock: 0.55,
    shockFade: 0.32,
    /** Thin: it says how far the blast reached, the fire is what you look at. */
    shockWidth: 0.0045,
    shockAlpha: 0.9,
    /** Pressed air has no even outline: how strong the line is where it is weakest, and the soft trail behind it (how far, as a share of the blast, and how strong). */
    shockLow: 0.3,
    shockTail: 0.035,
    shockTailAlpha: 0.17,
    /** How much of the front is in the color of whoever fired it. */
    shockTeam: 0.75,
    /** The burn it leaves: darkness in the middle (the lines of the tiles still show), seconds it stays, for how many of them it fades, and seconds the cracks glow. */
    burn: 0.56,
    seconds: 80,
    fade: 62,
    ember: '#ff5a1c',
    emberSeconds: 7,
    glare: { size: 26, seconds: 0.22 },
    /**
     * Seconds each part of the fire and smoke lives, as [shortest, longest]. Players need to see what survived, so the
     * smoke is thin after about a second and a half and gone after two.
     */
    smoke: {
      core: 1.5,
      lobes: [1.0, 1.4] as [number, number],
      /** Share of the burn the fireball plays before it fades: under 1 it is still orange, not soot, for most of its life. */
      burnTo: 0.62,
      cap: [1.35, 1.75] as [number, number],
      stem: [0.75, 1.05] as [number, number],
      /** Seconds between one puff of the stem and the next, and how solid they are. */
      stemStep: 0.07,
      stemAlpha: 0.5,
    },
  },

  /**
   * Light on smoke. The lamp of the arena is on the upper left of the screen (`from`), so that side of every puff is
   * brighter by `side` and the other one darker, however the picture is turned.
   */
  smokeLight: { from: [-0.86, 0.5] as [number, number], side: 0.75, key: '#f1f1f4', keyPower: 1.12, sky: '#6b85b8', skyPower: 0.4 },

  /** Screen shake: pixels at strength 1, and speed of the sway. */
  shake: { pixels: 7, rate: 13 },
};
