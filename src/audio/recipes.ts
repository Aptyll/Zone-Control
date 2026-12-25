import { Patch, midiHz, scattered, type Sound } from './dsp';

/**
 * How every sound effect is made. Weapons are noise and thumps, so they sit behind the messages, which are clear notes.
 * All notes are from D minor, the key of the music, so nothing clashes with it.
 *
 * Loudness is not set here: every recipe comes out at full level and `MIX` in `style.ts` decides how loud it plays.
 */
interface Recipe {
  /** Different takes, so a repeated sound does not feel like a machine. */
  takes?: number;
  /** Repeats forever, and `make` returns a loop without a seam. */
  loop?: boolean;
  make: (seed: number) => Sound;
}

const D3 = 50, F3 = 53, A3 = 57, D4 = 62, F4 = 65, A4 = 69, C5 = 72, D5 = 74, E5 = 76, F5 = 77, A5 = 81, D6 = 86, A6 = 93;

/** A soft bell or glass note. */
const glass = (p: Patch, at: number, note: number, dur: number, gain: number) =>
  p.tone({ at, dur, from: midiHz(note), gain, attack: 0.003, fm: { ratio: 3.5, depth: 0.06 } }).tone({ at, dur: dur * 0.6, from: midiHz(note) * 2, gain: gain * 0.25, attack: 0.003 });

/** A warm horn-like note. */
const horn = (p: Patch, at: number, note: number, dur: number, gain: number, attack = 0.03) => {
  for (const cents of [-6, 5]) p.tone({ at, dur, from: midiHz(note + cents / 100), shape: 'saw', gain: gain * 0.5, attack, decay: 0.45 });
  return p;
};

/** Two notes from a partner, on something like a wooden bar. */
const call = (first: number, second: number): Recipe => ({ make: (seed) => {
  const p = new Patch(0.9, seed);
  [first, second].forEach((n, i) => p.tone({ at: i * 0.1, dur: i ? 0.35 : 0.14, from: midiHz(n), shape: 'triangle', gain: 0.9, attack: 0.004, decay: 0.55 }).strike(i * 0.1, 0.05, [midiHz(n) * 2.7], 0.3));
  return p.stereo({ wet: 0.25, seconds: 0.6 });
} });

/** Broken pieces landing. */
const debris = (p: Patch, from: number, to: number, count: number, gain: number) => {
  for (let i = 0; i < count; i++) {
    const k = p.rand();
    const at = from + (to - from) * k;
    if (p.rand() < 0.35) p.strike(at, 0.09, [500 + p.rand() * 900, 1300 + p.rand() * 1500], gain * 0.35 * (1 - k * 0.7));
    p.noise({ at, dur: 0.03 + p.rand() * 0.09, pass: 'band', from: 500 + p.rand() * 2200, q: 1.2, gain: gain * (1 - k * 0.7) * (0.4 + p.rand() * 0.6) });
  }
  return p;
};

export const RECIPES = {
  // ---------------------------------------------------------------- weapons: shape matches what the shot looks like
  /** Trooper: a crisp burst of three. */
  rifle: { takes: 4, make: (seed) => {
    const p = new Patch(0.3, seed);
    for (let i = 0; i < 3; i++) {
      const at = i * 0.048 * p.vary(0.08);
      const g = 1 - i * 0.16;
      p.noise({ at, dur: 0.01, pass: 'high', from: 3000, gain: 0.22 * g })
        .noise({ at, dur: 0.06, pass: 'band', from: 1250 * p.vary(0.12), to: 520, q: 1, gain: 1.5 * g })
        .tone({ at, dur: 0.055, from: 280, to: 105, gain: 0.8 * g });
    }
    return p.drive(1.5).filter('low', 5200).mono({ wet: 0.22, seconds: 0.3 });
  } },
  /** Raider: two light zaps, one per pistol. */
  pistols: { takes: 4, make: (seed) => {
    const p = new Patch(0.32, seed);
    for (let i = 0; i < 2; i++) {
      const at = i * 0.078;
      const f = (i ? 1.12 : 1) * p.vary(0.05);
      p.tone({ at, dur: 0.075, from: 2300 * f, to: 620 * f, bend: 0.7, shape: 'triangle', gain: 0.75, fm: { ratio: 1.5, depth: 0.16 } })
        .noise({ at, dur: 0.03, pass: 'band', from: 4200, to: 2500, q: 1.4, gain: 0.6 });
    }
    return p.mono({ wet: 0.2, seconds: 0.3 });
  } },
  /** Brute: one fat, hollow thump and the gun's action closing. */
  slug: { takes: 3, make: (seed) => {
    const p = new Patch(0.42, seed);
    p.tone({ dur: 0.2, from: 230 * p.vary(0.06), to: 72, bend: 0.45, gain: 1.1 })
      .noise({ dur: 0.1, pass: 'low', from: 1300, to: 350, gain: 1.2 })
      .noise({ dur: 0.18, pass: 'band', from: 900, to: 480, q: 1.8, gain: 1 })
      .strike(0.17 * p.vary(0.06), 0.06, [760, 1240, 2050], 0.35);
    return p.drive(1.6).mono({ wet: 0.2, seconds: 0.4 });
  } },
  /** Sniper: a sharp crack, then the air closing behind the shot. */
  rail: { takes: 3, make: (seed) => {
    const p = new Patch(0.75, seed);
    p.noise({ dur: 0.02, pass: 'high', from: 2600, gain: 1.4 })
      .tone({ dur: 0.05, from: 3400 * p.vary(0.05), to: 700, bend: 0.5, shape: 'saw', gain: 0.35 })
      .tone({ dur: 0.09, from: 190, to: 80, gain: 0.5 })
      .noise({ at: 0.015, dur: 0.5, pass: 'band', from: 3100 * p.vary(0.06), to: 750, q: 3.5, gain: 0.75, decay: 0.9 });
    return p.drive(1.3).mono({ wet: 0.4, seconds: 0.8, damp: 0.25 });
  } },
  /** Sentry turret: a dry mechanical double tick. */
  turret: { takes: 3, make: (seed) => {
    const p = new Patch(0.14, seed);
    for (const at of [0, 0.035]) {
      p.tone({ at, dur: 0.035, from: 420 * p.vary(0.04), to: 210, shape: 'square', gain: 0.35 })
        .noise({ at, dur: 0.028, pass: 'band', from: 1250, q: 1.5, gain: 1 });
    }
    return p.drive(1.4).mono();
  } },
  /** Howitzer driving: a tank gun. */
  cannon: { takes: 3, make: (seed) => {
    const p = new Patch(1.1, seed);
    p.noise({ dur: 0.03, pass: 'high', from: 1500, gain: 0.8 })
      .noise({ dur: 0.5, pass: 'low', from: 2400, to: 220, gain: 1.5, decay: 0.8 })
      .tone({ dur: 0.45, from: 150 * p.vary(0.05), to: 44, bend: 0.4, gain: 1.4 })
      .strike(0.32, 0.12, [410, 930, 1480], 0.1);
    return p.drive(1.8).mono({ wet: 0.35, seconds: 0.9, damp: 0.5 });
  } },
  /** Howitzer dug in: a hard crack, a deep body and a long roll. */
  siege: { takes: 3, make: (seed) => {
    const p = new Patch(2.4, seed);
    p.noise({ dur: 0.05, pass: 'high', from: 1100, gain: 1.3 })
      .noise({ dur: 0.8, pass: 'low', from: 3000, to: 160, gain: 1.8, decay: 0.75 })
      .noise({ at: 0.1, dur: 2.1, pass: 'low', from: 330, to: 90, gain: 1.1, attack: 0.1 })
      .tone({ dur: 0.8, from: 130 * p.vary(0.04), to: 34, bend: 0.4, gain: 1.8 })
      .strike(0.5, 0.2, [320, 870, 1390, 2100], 0.12);
    return p.drive(2).mono({ wet: 0.5, seconds: 1.8, damp: 0.55 });
  } },

  // ---------------------------------------------------------------- blasts, deaths and buildings
  /** A Raider's charge, and other small blasts. */
  charge: { takes: 3, make: (seed) => {
    const p = new Patch(0.7, seed);
    p.noise({ dur: 0.3, pass: 'low', from: 2200, to: 260, gain: 1.4, decay: 0.8 }).tone({ dur: 0.25, from: 140 * p.vary(0.1), to: 50, gain: 1 });
    return debris(p, 0.08, 0.4, 7, 0.22).drive(1.6).mono({ wet: 0.25, seconds: 0.5 });
  } },
  /** A dug-in Howitzer's shell landing. */
  impact: { takes: 3, make: (seed) => {
    const p = new Patch(1.7, seed);
    p.noise({ dur: 0.7, pass: 'low', from: 1700, to: 140, gain: 1.7, decay: 0.8 }).tone({ dur: 0.7, from: 105 * p.vary(0.06), to: 32, bend: 0.4, gain: 1.7 });
    return debris(p, 0.2, 1.1, 22, 0.2).drive(1.7).mono({ wet: 0.35, seconds: 1.1, damp: 0.5 });
  } },
  /** A soldier falling: armor hitting the floor. No voices. */
  fall: { takes: 5, make: (seed) => {
    const p = new Patch(0.32, seed);
    p.noise({ dur: 0.1, pass: 'low', from: 1100 * p.vary(0.2), to: 300, gain: 1.2 })
      .tone({ dur: 0.1, from: 170 * p.vary(0.15), to: 70, gain: 0.8 })
      .strike(0.07 * p.vary(0.3), 0.07, [620 * p.vary(0.2), 1450 * p.vary(0.2)], 0.2)
      .noise({ at: 0.1 * p.vary(0.2), dur: 0.05, pass: 'band', from: 900, q: 1, gain: 0.4 });
    return p.mono({ wet: 0.15, seconds: 0.25 });
  } },
  /** A Howitzer blowing up, or a small building. */
  wreck: { takes: 2, make: (seed) => {
    const p = new Patch(2, seed);
    p.noise({ dur: 1, pass: 'low', from: 2600, to: 150, gain: 1.7, decay: 0.8 }).tone({ dur: 0.8, from: 120, to: 33, bend: 0.4, gain: 1.5 })
      .strike(0.12, 0.5, [233, 541, 912, 1480], 0.2);
    return debris(p, 0.15, 1.4, 26, 0.3).drive(1.8).mono({ wet: 0.35, seconds: 1.2, damp: 0.5 });
  } },
  /** A bunker: the walls give way a moment after the hit, then the roof comes down and rubble settles. */
  collapse: { takes: 2, make: (seed) => {
    const p = new Patch(4.2, seed);
    p.noise({ dur: 0.14, pass: 'low', from: 900, to: 300, gain: 0.8 })
      .noise({ at: 0.14, dur: 1.4, pass: 'low', from: 2800, to: 130, gain: 1.8, decay: 0.8 })
      .tone({ at: 0.14, dur: 1.2, from: 95, to: 28, bend: 0.4, gain: 1.9 });
    for (const at of [0.75, 0.92, 1.12]) p.noise({ at, dur: 0.6, pass: 'low', from: 700, to: 100, gain: 1.1 }).tone({ at, dur: 0.35, from: 80, to: 36, gain: 0.8 });
    p.noise({ at: 0.4, dur: 3.4, pass: 'low', from: 380, to: 90, gain: 0.8, attack: 0.3 });
    return debris(p, 0.3, 3.2, 70, 0.32).drive(1.8).mono({ wet: 0.35, seconds: 1.8, damp: 0.55 });
  } },
  /** Nuke in view: a crack, a drop you feel, a wall of air as the shock runs out, then a roll that takes seconds to leave. */
  nuke: { make: (seed) => {
    const p = new Patch(8.5, seed);
    p.noise({ dur: 0.09, pass: 'high', from: 900, gain: 2 })
      .noise({ dur: 2.6, pass: 'low', from: 5200, to: 500, gain: 2.4 })
      .tone({ dur: 2.8, from: 115, to: 38, bend: 0.35, gain: 1.1, decay: 0.8 })
      // the same drop an octave up, and a roll above the deep one, because small speakers play nothing below 150 Hz
      .tone({ dur: 2.4, from: 230, to: 76, bend: 0.35, gain: 1.6 })
      .noise({ at: 0.7, dur: 6, pass: 'band', from: 500, to: 220, q: 0.8, gain: 3, attack: 0.3, decay: 1.3 })
      .noise({ at: 0.12, dur: 3, pass: 'band', from: 300, to: 900, q: 0.9, gain: 3.4, attack: 0.2, decay: 1.4 })
      .noise({ at: 0.7, dur: 7.6, pass: 'low', from: 420, to: 70, gain: 1, attack: 0.7, decay: 1.3 });
    for (let i = 0; i < 9; i++) p.noise({ at: 0.9 + i * 0.5 * p.vary(0.4), dur: 0.9, pass: 'band', from: 420, to: 200, q: 0.7, gain: 0.9 * (1 - i / 11), attack: 0.08 });
    return debris(p, 0.9, 5, 60, 0.16).drive(1.9).stereo({ wet: 0.55, seconds: 4.5, damp: 0.6 });
  } },
  /** Nuke somewhere else on the map: the same event, far away. */
  nukeFar: { make: (seed) => {
    const p = new Patch(6.5, seed);
    p.noise({ dur: 2.2, pass: 'low', from: 620, to: 90, gain: 1.8, attack: 0.05, decay: 0.8 })
      .tone({ dur: 2.2, from: 88, to: 30, bend: 0.4, gain: 1.7, attack: 0.03 })
      .tone({ dur: 1.4, from: 176, to: 62, bend: 0.4, gain: 0.7, attack: 0.03 })
      .noise({ at: 0.6, dur: 5.6, pass: 'low', from: 260, to: 70, gain: 1.5, attack: 0.8, decay: 1.3 });
    return p.drive(1.4).stereo({ wet: 0.6, seconds: 4, damp: 0.7 });
  } },
  /** Loop under big fights: hundreds of far-off shots. It takes over as single shots get too many to tell apart. */
  roar: { loop: true, make: (seed) => scattered({ seconds: 7, rate: 22050, seed, perSecond: 60,
    grain: (r) => (r() < 0.12 ? { dur: 0.5 + r() * 0.4, hz: 130 + r() * 120, gain: 2.2 + r() * 1.5 } : { dur: 0.05 + r() * 0.12, hz: 350 + r() * 900, gain: 0.35 + r() * 0.6 }) }) },

  // ---------------------------------------------------------------- the Howitzer changing mode, timed to its animation
  deploy: { make: (seed) => hydraulics(new Patch(2.9, seed), [[0, 1, 95, 150], [1.35, 1, 130, 230]], [[1.26, 1], [2.42, 0.6]]) },
  pack: { make: (seed) => hydraulics(new Patch(2.4, seed), [[0, 0.85, 220, 130], [1.1, 0.8, 140, 95]], [[1.02, 0.7], [1.95, 0.8]]) },

  // ---------------------------------------------------------------- messages: each has its own tune and its own voice
  /** Your building is under attack: an urgent rising pair, twice. */
  attacked: { make: (seed) => {
    const p = new Patch(1.1, seed);
    for (const at of [0, 0.3]) horn(horn(p, at, A4, 0.13, 0.8, 0.004), at + 0.12, D5, 0.2, 1, 0.004);
    return p.filter('low', 3000).stereo({ wet: 0.25, seconds: 0.7 });
  } },
  /** The same for your partner: once, and soft. */
  partnerAttacked: { make: (seed) => {
    const p = new Patch(0.8, seed);
    p.tone({ dur: 0.16, from: midiHz(A4), gain: 0.8, attack: 0.008, decay: 0.5 }).tone({ at: 0.14, dur: 0.3, from: midiHz(D5), gain: 1, attack: 0.008, decay: 0.6 });
    return p.stereo({ wet: 0.3, seconds: 0.7 });
  } },
  /** You lost a bunker: three heavy notes going down. */
  bunkerLost: { make: (seed) => {
    const p = new Patch(2.6, seed);
    [A4, F4, D4].forEach((n, i) => horn(horn(p, i * 0.26, n, i === 2 ? 1.3 : 0.32, 1, 0.012), i * 0.26, n - 12, i === 2 ? 1.5 : 0.32, 0.8, 0.012));
    return p.filter('low', 1900).stereo({ wet: 0.4, seconds: 1.5 });
  } },
  /** An enemy is out: a deep gong with an open fifth rising out of it. */
  enemyOut: { make: (seed) => {
    const p = new Patch(3.2, seed);
    p.strike(0, 2.8, [73.4, 147, 203, 311, 428], 1);
    horn(horn(p, 0.18, D4, 0.5, 0.55), 0.5, A4, 1.5, 0.6);
    return p.filter('low', 2400).stereo({ wet: 0.45, seconds: 2 });
  } },
  /** You or your partner is out: the gong, and the fifth falls twice, slowly. */
  allyOut: { make: (seed) => {
    const p = new Patch(3.6, seed);
    p.strike(0, 2.8, [73.4, 147, 203, 311, 428, 587, 880], 1);
    for (const at of [0.2, 1.1]) horn(horn(p, at, A4, 0.45, 0.5), at + 0.4, D4, at > 1 ? 1.8 : 0.5, 0.6);
    return p.filter('low', 1500).stereo({ wet: 0.45, seconds: 2 });
  } },
  /** Upgrade done: three quick glass notes going up. */
  upgrade: { make: (seed) => {
    const p = new Patch(1.3, seed);
    [D5, F5, A5].forEach((n, i) => glass(p, i * 0.065, n, i === 2 ? 0.8 : 0.35, 0.7 + i * 0.15));
    return p.stereo({ wet: 0.3, seconds: 0.9 });
  } },
  /** Building finished: a solid clunk, then two warm notes. */
  built: { make: (seed) => {
    const p = new Patch(1.4, seed);
    p.strike(0, 0.12, [180, 420, 990], 0.8).noise({ dur: 0.06, pass: 'low', from: 900, gain: 0.8 });
    glass(glass(p, 0.09, D4, 0.5, 0.8), 0.24, A4, 0.9, 0.9);
    return p.stereo({ wet: 0.3, seconds: 0.9 });
  } },
  /** Elite bunker ready: the same, with more on top. */
  elite: { make: (seed) => {
    const p = new Patch(2.2, seed);
    p.strike(0, 0.16, [180, 420, 990], 0.8).noise({ dur: 0.08, pass: 'low', from: 900, gain: 0.8 });
    [D4, A4, D5, F5, A5].forEach((n, i) => glass(p, 0.09 + i * 0.1, n, i === 4 ? 1.4 : 0.6, 0.8));
    return p.stereo({ wet: 0.4, seconds: 1.4 });
  } },
  /** Nuke in hand: a low charge humming up to a held note. */
  nukeReady: { make: (seed) => {
    const p = new Patch(1.9, seed);
    p.tone({ dur: 0.7, from: midiHz(D3) / 2, to: midiHz(D3), bend: 1, shape: 'saw', gain: 0.7, attack: 0.3, decay: 0.3 });
    horn(horn(horn(p, 0.55, A3, 1, 0.8), 0.55, D4, 1, 0.7), 0.7, A4, 0.9, 0.7);
    return p.filter('low', 3000).stereo({ wet: 0.35, seconds: 1.2 });
  } },
  /** Supply full: two hollow knocks going down. */
  full: { make: (seed) => {
    const p = new Patch(0.7, seed);
    p.strike(0, 0.14, [midiHz(F5), midiHz(F5) * 2.7], 1).strike(0.15, 0.2, [midiHz(D5), midiHz(D5) * 2.7], 1);
    return p.stereo({ wet: 0.25, seconds: 0.5 });
  } },
  crystal: { make: (seed) => {
    const p = new Patch(1.1, seed);
    [A5, D6, A6].forEach((n, i) => glass(p, i * 0.045, n, 0.6, 0.8 - i * 0.2));
    return p.stereo({ wet: 0.35, seconds: 0.9, damp: 0.15 });
  } },
  /** Minerals from or to a partner. */
  gift: { make: (seed) => {
    const p = new Patch(0.8, seed);
    [E5, A5, E5 + 12].forEach((n, i) => p.strike(i * 0.06, 0.25, [midiHz(n), midiHz(n) * 2.76], 0.8));
    return p.stereo({ wet: 0.2, seconds: 0.5 });
  } },
  /** Signals between partners: up to attack, down to defend, level for the rest. */
  callAttack: call(D5, A5),
  callDefend: call(A5, D5),
  call: call(A5, A5),
  stim: { make: (seed) => {
    const p = new Patch(0.7, seed);
    p.noise({ dur: 0.4, pass: 'high', from: 2200, to: 4500, gain: 0.45, attack: 0.05 }).tone({ dur: 0.16, from: 95, to: 48, gain: 1.2 }).tone({ at: 0.19, dur: 0.2, from: 105, to: 48, gain: 1.2 });
    return p.drive(1.3).mono({ wet: 0.15, seconds: 0.4 });
  } },
  /** The match begins. */
  begin: { make: (seed) => {
    const p = new Patch(3, seed);
    p.tone({ dur: 1.4, from: 82, to: 37, bend: 0.5, gain: 1.3 }).noise({ dur: 0.7, pass: 'low', from: 700, to: 120, gain: 0.6 });
    horn(horn(horn(p, 0.05, D3, 1.8, 0.5, 0.15), 0.05, A3, 1.8, 0.5, 0.15), 0.4, D4, 1.6, 0.4, 0.2);
    return p.filter('low', 1600).stereo({ wet: 0.5, seconds: 2 });
  } },
  // ---------------------------------------------------------------- opening a crate, timed to what is on screen
  /** It lands: a heavy thump, its steel rings, grit settles. */
  crateLand: { make: (seed) => {
    const p = new Patch(1.4, seed);
    p.noise({ dur: 0.45, pass: 'low', from: 1500, to: 140, gain: 1.6, decay: 0.7 })
      .tone({ dur: 0.5, from: 118, to: 38, bend: 0.4, gain: 1.6 })
      .strike(0.004, 0.55, [147, 262, 419, 733], 0.4);
    return debris(p, 0.1, 0.6, 9, 0.1).drive(1.5).stereo({ wet: 0.35, seconds: 1, damp: 0.5 });
  } },
  /** The lock, air, the ramp hitting the floor, and boots running down it. */
  crateOpen: { make: (seed) => {
    const p = new Patch(2, seed);
    p.strike(0, 0.1, [410, 930, 1700], 0.5)
      .noise({ dur: 0.32, pass: 'high', from: 1800, to: 3200, gain: 0.3, attack: 0.03 })
      .noise({ at: 0.34, dur: 0.2, pass: 'low', from: 1700, to: 240, gain: 1.3 })
      .tone({ at: 0.34, dur: 0.24, from: 165, to: 58, gain: 1.2 })
      .strike(0.34, 0.35, [233, 541, 912, 1480], 0.45);
    for (let who = 0; who < 3; who++) for (let step = 0; step < 5; step++) {
      const at = 0.42 + who * 0.2 + step * 0.17 * p.vary(0.1);
      const g = 0.4 * (1 - step * 0.12);
      p.noise({ at, dur: 0.05, pass: 'low', from: 900 * p.vary(0.2), to: 260, gain: g }).strike(at, 0.07, [310 * p.vary(0.15), 720 * p.vary(0.15)], g * (step < 2 ? 0.5 : 0.12));
    }
    return p.drive(1.3).stereo({ wet: 0.3, seconds: 0.8, damp: 0.4 });
  } },
  /** Somebody legendary walks out last: slow steps in heavy armor, and a low horn that swells under them. */
  crateLegend: { make: (seed) => {
    const p = new Patch(3.4, seed);
    horn(horn(horn(p, 0, D3 - 12, 2.6, 0.6, 0.7), 0.1, A3 - 12, 2.5, 0.45, 0.8), 0.7, D3, 1.9, 0.4, 0.6);
    for (let step = 0; step < 6; step++) {
      const at = 0.06 + step * 0.287 * p.vary(0.03);
      const g = 0.9 * (1 - step * 0.07);
      p.tone({ at, dur: 0.16, from: 120, to: 46, gain: g }).noise({ at, dur: 0.08, pass: 'low', from: 900, to: 220, gain: g }).strike(at + 0.015, 0.14, [410 * p.vary(0.1), 960 * p.vary(0.1), 1730], g * 0.18);
    }
    return p.filter('low', 2600).stereo({ wet: 0.45, seconds: 1.6 });
  } },
  /** Gone again: the ramp closes and air rushes past. */
  crateLeave: { make: (seed) => {
    const p = new Patch(1.6, seed);
    p.noise({ dur: 0.08, pass: 'low', from: 1100, to: 300, gain: 0.8 }).strike(0, 0.2, [233, 541, 912], 0.3)
      .noise({ at: 0.05, dur: 1.2, pass: 'band', from: 300, to: 1500, q: 0.9, gain: 1, attack: 0.35, decay: 1.2 });
    return p.stereo({ wet: 0.35, seconds: 1, damp: 0.4 });
  } },
  /** This one is yours: a warm fifth, and glass notes climbing over it. */
  crateKeep: { make: (seed) => {
    const p = new Patch(2.6, seed);
    horn(horn(p, 0, D3, 1.7, 0.45, 0.08), 0.02, A3, 1.7, 0.4, 0.08);
    [D4, A4, D5, F5, A5, D6].forEach((n, i) => glass(p, i * 0.085, n, i === 5 ? 1.6 : 0.6, 0.75));
    return p.filter('low', 5200).stereo({ wet: 0.45, seconds: 1.6 });
  } },
  victory: { make: (seed) => {
    const p = new Patch(5.5, seed);
    // D major at last: the one bright chord in the game
    [[0, D3], [0, A3], [0.35, D4], [0.7, 66], [1.05, A4], [1.4, D5]].forEach(([at, n]) => horn(p, at, n, 4.4 - at, 0.5, 0.05));
    [D5, 78, A5, D6].forEach((n, i) => glass(p, 1.4 + i * 0.12, n, 1.8, 0.3));
    return p.filter('low', 3200).stereo({ wet: 0.5, seconds: 2.6 });
  } },
  defeat: { make: (seed) => {
    const p = new Patch(5.5, seed);
    [[0, A4], [0.6, F4], [1.2, E5 - 12], [1.8, D4]].forEach(([at, n]) => horn(p, at, n, at === 1.8 ? 3.2 : 0.9, 0.6, 0.05));
    horn(horn(p, 1.8, D3, 3.2, 0.6, 0.1), 1.8, F3, 3.2, 0.5, 0.1);
    return p.filter('low', 1300).stereo({ wet: 0.5, seconds: 2.6 });
  } },

  // ---------------------------------------------------------------- your own clicks: tiny and dry
  click: { make: (seed) => new Patch(0.05, seed).tone({ dur: 0.035, from: 1150, to: 800, gain: 1 }).mono() },
  select: { make: (seed) => new Patch(0.07, seed).tone({ dur: 0.05, from: 1500, to: 1250, gain: 0.8 }).noise({ dur: 0.008, pass: 'high', from: 4000, gain: 0.3 }).mono() },
  order: { make: (seed) => new Patch(0.12, seed).tone({ dur: 0.09, from: midiHz(D5), to: midiHz(A5), bend: 0.4, shape: 'triangle', gain: 1 }).mono() },
  /** An order to attack: lower, and with an edge. */
  orderAttack: { make: (seed) => new Patch(0.16, seed).tone({ dur: 0.06, from: midiHz(A4), shape: 'square', gain: 0.6 }).tone({ at: 0.055, dur: 0.09, from: midiHz(C5), to: midiHz(A4), shape: 'square', gain: 0.7 }).filter('low', 2600).mono() },
  error: { make: (seed) => new Patch(0.26, seed).tone({ dur: 0.09, from: 165, shape: 'square', gain: 0.8, decay: 0.5 }).tone({ at: 0.11, dur: 0.12, from: 139, shape: 'square', gain: 0.8, decay: 0.5 }).filter('low', 1100).mono() },
} satisfies Record<string, Recipe>;

/** Motors ([start, length, pitch from, pitch to]) and the locks that end them ([time, weight]). */
function hydraulics(p: Patch, motors: number[][], locks: number[][]): Sound {
  for (const [at, dur, from, to] of motors) {
    p.tone({ at, dur, from, to, bend: 1, shape: 'saw', gain: 0.16, attack: 0.08, decay: 0.2 })
      .tone({ at, dur, from: from * 1.5, to: to * 1.5, bend: 1, shape: 'triangle', gain: 0.14, attack: 0.08, decay: 0.2 })
      .noise({ at, dur, pass: 'band', from: 1500, q: 2, gain: 0.2, attack: 0.08, decay: 0.2 });
  }
  for (const [at, w] of locks) p.noise({ at, dur: 0.12, pass: 'low', from: 1300, gain: 1.1 * w }).tone({ at, dur: 0.18, from: 120, to: 52, gain: w }).strike(at, 0.15, [390, 640, 1510], 0.3 * w);
  return p.mono({ wet: 0.15, seconds: 0.4 });
}

export type SoundName = keyof typeof RECIPES;
export const SOUND_NAMES = Object.keys(RECIPES) as SoundName[];
export const recipe = (name: SoundName): Recipe => RECIPES[name];
