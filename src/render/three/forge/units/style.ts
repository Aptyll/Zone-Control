import { UT } from '../../../../config';

/** Every look and feel number of the forge units. Shapes and paint live in art/forge/units (Blender). */
export const FORGE_UNITS = {
  types: [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper, UT.Builder] as number[],
  files: { [UT.Trooper]: 'trooper', [UT.Raider]: 'raider', [UT.Brute]: 'brute', [UT.Sniper]: 'sniper', [UT.Builder]: 'builder' } as Record<number, string>,
  /** Models are built at 1 unit = 1 world unit. This scales all of them together. */
  scale: 1.0,
  /** On top of `scale`. There is one Builder per player, so it stands a little taller to be findable. */
  typeScale: { [UT.Builder]: 1.3 } as Record<number, number>,
  /** Device pixels per world unit at which each level of detail starts (lod0, lod1; below that lod2). */
  lodPixels: [38, 11],
  /** Visible triangles allowed before a coarser level is used, whatever the zoom. */
  triangleBudget: 2_400_000,
  /** How strongly paint takes the team color, and how much far zoom exaggerates it. */
  teamGain: 1.0,
  teamGainFar: 1.5,
  /** 1 keeps the pure team color, 0 is grey. */
  saturation: 1.0,
  /** Brightness of surfaces seen edge-on. Lower gives a darker outline around each body. */
  edgeShade: 0.35,
  /**
   * Zoomed out, bodies are only a few pixels and their shading averages to a dark smudge. These fade in
   * between two zoom levels (device pixels per world unit): paint and metal brighten in their own color.
   */
  far: { from: 26, to: 9, paint: 0.5, metal: 0.16, edgeShade: 0.85 },
  /**
   * On the whole board a figure is a few pixels, so its bare metal turns to the team color as well. This is what
   * makes armies stand out there; nothing glows. It starts below normal play zoom, so close units keep their metal.
   * `from` and `to` are zoom levels (screen pixels per world unit). `metal` is how bright the Howitzer's metal gets
   * next to its paint; the infantry has `farLook`.
   */
  farTint: { from: 12, to: 7, amount: 0.85, metal: 0.45 },
  /**
   * What each type looks like once it is that small, over the same zoom range. `metal` is how bright its bare metal
   * gets next to the paint: low keeps dark gaps between the plates. `gun` is the brightness of a pale weapon and
   * `thick` how much wider the weapon is drawn, because a rifle would otherwise be thinner than a pixel.
   *   Trooper: a dot with a short pale rifle. Raider: a clean bright chevron with no gun.
   *   Brute: bright blocks around a dark middle. Sniper: a dark body behind one long pale line.
   */
  farLook: {
    [UT.Trooper]: { paint: 0.9, metal: 0.4, gun: 0.6, thick: 1.6 },
    [UT.Raider]: { paint: 1.55, metal: 0.12, gun: 0.1, thick: 1 },
    [UT.Brute]: { paint: 1.05, metal: 0.18, gun: 0.35, thick: 1 },
    [UT.Sniper]: { paint: 0.75, metal: 0.15, gun: 0.95, thick: 2.5 },
    [UT.Builder]: { paint: 1.0, metal: 0.8, gun: 0.4, thick: 1 },
  } as Record<number, { paint: number; metal: number; gun: number; thick: number }>,
  /**
   * At play zoom a figure is about 35 pixels, so pale metal, team paint and tiny highlights change every few pixels and a
   * crowd sparkles. These quiet it, fully at `to` and not at all at `from` (zoom levels). `metal` is how bright bare
   * metal stays, `cool` its hue, `relief` how much of the fine relief is left, `rough` what is added to its roughness,
   * and `cover` how far metal that faces up turns to the team color, so each body is one mass of color with dark limbs.
   * A Howitzer has large bare plates and would look like plastic, so it gets less.
   * A Howitzer also gets two clear layers: the hull is dimmed to `hull` and the gun to `gun`, and the bare metal of the
   * turret takes `turret` of the team color. Otherwise a row of them is one striped block.
   * Finishes do the same in their own colors (`QUIET` in skins/finishes.ts). Skins with a shape of their own, like the
   * Knights, keep the color of their metal and `shapes` of its light, because bright steel is what makes them knights.
   * A Howitzer among them gets `dimmed` of the dimming of hull and gun, and `turret` of the team color on its turret.
   */
  calm: { from: 42, to: 27, metal: 0.6, cool: [0.92, 0.97, 1.08], relief: 0.45, rough: 0.2, cover: 0.42, coverHowitzer: 0.16, howitzer: { hull: 0.58, gun: 0.8, turret: 0.85 }, shapes: 0.85, shapesHowitzer: { dimmed: 0.75, turret: 0.25 } },
  /**
   * What a soldier looks through: in every skin a nearly black pane that mirrors the horizon of the hall, as in the portraits
   * (`PANE` in art/forge/units/portrait.py). It lies where a pane hangs over by `hang` degrees, from whatever height the camera
   * looks, or a soldier would have a line in their visor in one menu and none in the next. `soft` is how sharp its lower edge
   * is, `fade` how fast it dims above, `light` its color, and `tint` how much of the player's color it takes. Only from close
   * up: at play zoom a crowd would sparkle. The files mark glass with a roughness of 0, `under` tells it from the rest.
   */
  glass: { color: [0.004, 0.006, 0.009], rough: 0.16, under: [0.03, 0.09], tint: 0.5, dim: 0.03, light: [0.33, 0.38, 0.44], hang: 16, soft: 0.04, fade: 20 },
  /** Random brightness difference between units, as a fraction. */
  variation: 0.1,
  envIntensity: 1.0,

  /** Turning speed toward the simulation's facing, per second (exponential). The shoulders lead, the legs follow. */
  turnRate: { legs: 10, torso: 20 },
  /**
   * Keeps soldiers in a jam from twitching. A heading that has not jumped by more than `jump` radians for `lasts` seconds
   * is followed at the rate `march`, any other at the rate `jam` (per second). Under `sure` (0 to 1) the jumps cancel
   * out and the soldier keeps looking where they looked.
   */
  steady: { jump: 0.35, lasts: 0.2, jam: 1.3, march: 22, sure: 0.4 },
  /** How far the shoulders may turn away from the legs, radians. */
  maxTwist: 1.15,
  /** Blend speed between idle, run and fire, per second (exponential), and how much it differs between units. */
  blendRate: 10,
  blendSpread: 0.35,
  /** World units per second under which a unit counts as standing. */
  walkSpeed: 0.55,
  /** Share of a type's full speed at which the full run shows. Slower shuffling blends toward standing. */
  fullRun: 0.6,
  /** Seconds a unit keeps its weapon up after its last shot, standing and on the move. */
  aimHold: 1.6,
  aimHoldMoving: 0.8,
  /**
   * The body leans on a damped spring: into a start, back on a stop, into a turn, and away from a hit.
   * `start` and `turn` are lean per unit of speed change and of sideways pull; `max` is a slope (1 = 45 degrees).
   */
  lean: { stiffness: 190, damping: 15, follow: 7, max: 0.42 },
  leanBy: {
    [UT.Trooper]: { start: 0.050, turn: 0.007 },
    [UT.Raider]: { start: 0.062, turn: 0.014 },
    [UT.Brute]: { start: 0.030, turn: 0.004 },
    [UT.Sniper]: { start: 0.042, turn: 0.006 },
    [UT.Builder]: { start: 0.045, turn: 0.007 },
  } as Record<number, { start: number; turn: number }>,

  /**
   * Bodies step back from the living: within `quick` seconds they darken to `darken` and lose `fade` of their team
   * color, so a field of dead never looks like an army. `tint` cools that gray, because the warm lamp turns it into rust.
   * `floor` is how far they then turn to `stone`, a dull color close to the tiles, so they are never darker or sharper than
   * the living. `flat` presses them toward the floor, so no arm or leg stands up out of a battle. No more
   * than `crowd` lie within `near` world units of each other; the oldest sinks away early to make room.
   */
  corpse: { lie: 2.2, sink: 1.8, depth: 0.7, max: 260, darken: 0.3, fade: 1, tint: [0.8, 0.94, 1.15], floor: 0.82, stone: [0.044, 0.048, 0.058], flat: 0.5, quick: 0.4, crowd: 2, near: 1.5, friction: 5.5, keepSpeed: 0.55, knock: 1.6 },
  /**
   * Bodies caught in a blast fly away from its middle. `speed` and `up` run from the edge of the blast to its
   * middle, in world units per second. Past `flipUp` a body turns over once in the air.
   */
  thrown: { reach: 1.15, speed: [4, 10], up: [4.5, 10], gravity: 24, flipUp: 6.2, bounce: 0.28, pose: 0.55, pivot: 0.55 },
  /** A hit on a living unit: a short flash and a jolt, at most one per `gap` seconds so sustained fire does not strobe. */
  hit: {
    seconds: 0.13, strength: 0.15, gap: 0.26, squash: 0.07,
    /** The flash brightens the armor's own colors, so its shapes stay visible. Plain white on top turns it to chalk. */
    paint: 3.2, white: 0.05,
    jolt: { [UT.Trooper]: 3.4, [UT.Raider]: 3.9, [UT.Brute]: 1.7, [UT.Sniper]: 3.4, [UT.Builder]: 3.0 } as Record<number, number>,
  },
  /** Sparks off the Brute's shield: a few short streaks in the direction the shield faces. */
  shieldSparks: { count: 4, max: 160, seconds: 0.26, speed: 6.5, gravity: 16, width: 0.07, tail: 0.045, ahead: 0.62, side: -0.6, height: 1.0, color: '#ffd9a0' },

  muzzle: {
    [UT.Trooper]: { shots: [0, 0.26], color: '#ffd08a', length: 0.75, width: 0.2 },
    [UT.Raider]: { shots: [0, 0.16, 0.32], color: '#ffb46a', length: 0.55, width: 0.16 },
    [UT.Brute]: { shots: [0], color: '#ffd9a6', length: 0.95, width: 0.46, vents: 0.5 },
    [UT.Sniper]: { shots: [0], color: '#ffe3c2', length: 1.7, width: 0.2, vents: 0.75 },
    [UT.Builder]: { shots: [], color: '#ffd27a', length: 0, width: 0 },
  } as Record<number, { shots: number[]; color: string; length: number; width: number; vents?: number }>,
  muzzleSeconds: 0.06,
  /** The Raider's thrust: a short thin flame, only while it moves. */
  jet: { color: '#ff9a4a', core: '#ffe6c0', length: 0.7, width: 0.12 },
};

/** How strongly the calmer look of play zoom applies at a zoom level. */
export function calm(zoom: number): number {
  const c = FORGE_UNITS.calm;
  return Math.max(0, Math.min(1, (c.from - zoom) / (c.from - c.to)));
}

const n = (v: number) => v.toFixed(4);

/** Shader part shared by soldiers, Howitzers and their finishes: what `calm` does to everything that is not paint. */
export const CALM = /* glsl */ `
  float lightOf(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
  /** Whether a surface faces up, from 0 to 1. face is its direction in view space. */
  float facesUp(vec3 face) {
    return smoothstep(0.45, 0.85, dot(normalize(face), (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
  }
  /** The calm color of the metal of the standard models. */
  vec3 plainSteel(vec3 bare) { return lightOf(bare) * vec3(${FORGE_UNITS.calm.cool.map(n).join(', ')}) * ${n(FORGE_UNITS.calm.metal)}; }
  /** bare turns to steel, and as much of it as cover says to the team color. quiet is the strength. */
  vec3 calmed(vec3 bare, vec3 steel, vec3 team, float cover, float quiet) {
    return mix(bare, mix(steel, team * ${n(FORGE_UNITS.calm.metal)}, cover), quiet);
  }`;

/** Share of the team color that bare metal takes at a zoom level. */
export function farTint(zoom: number): number {
  const t = FORGE_UNITS.farTint;
  return t.amount * Math.max(0, Math.min(1, (t.from - zoom) / (t.from - t.to)));
}
