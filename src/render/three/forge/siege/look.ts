/** Every look number of the forge Howitzer and its effects. Sizes are world units, times are seconds. */
export const LOOK = {
  scale: 1,
  /** Pixels per world unit (times device pixel ratio) from which each detail level is used. */
  lod: { near: 44, mid: 15, maxNear: 24 },
  paint: { gain: 0.6, saturation: 0.86, burnt: [0.034, 0.030, 0.027] as const },
  /** Color of the last embers while a wreck crumbles to ash. */
  ember: [1.0, 0.42, 0.1] as const,

  /** Barrel kick: out fast, back slow, like a real recoil brake and recuperator. */
  recoil: { packed: 0.26, deployed: 0.55, out: 0.07, hold: 0.05, back: 0.75 },
  /** Hull rock after a shot, as a damped spring. */
  rock: { packed: 0.05, deployed: 0.055, frequency: 9, damping: 4.2, heave: 0.05, turn: 0.5, hit: 0.22, hitGap: 0.26, hitSeconds: 0.13, hitFlash: 0.7 },
  /** Extra gun elevation from the nearest to the farthest target, degrees. */
  elevation: { near: 16, far: -6 },
  drumStep: Math.PI / 3,
  drumDelay: 0.55,
  drumTime: 0.5,

  wheelRadius: 0.39,
  /** Where a deployed bracing leg meets the ground: distance behind the center and to each side. Matches the model. */
  foot: { x: 2.14, y: 1.5 },
  driveBob: 0.012,

  /** A wreck burns, then crumbles to ash over the last `ash` seconds. */
  wreck: { burn: 0.5, seconds: 9, ash: 2.6 },
  smokeBelow: 0.5, // share of health under which the engine smokes

  /** Where a shell lands: size of the packed gun's hit next to the blast of a deployed one, and width of the fireball. It stays inside the area that takes damage. */
  hit: { packed: 0.6, fire: 4.6 },
  shell: { length: 0.5, radius: 0.085, trailEvery: 0.075 },
  scorch: { seconds: 38, fade: 12, max: 90, emberSeconds: 1.5 },
  tracks: { max: 900, spacing: 0.34, seconds: 14, alpha: 0.3 },
  shake: 0.13,
};
