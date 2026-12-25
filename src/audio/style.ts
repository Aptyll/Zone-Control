import { UT } from '../config';
import type { Instrument } from './music';
import type { SoundName } from './recipes';

/**
 * Every loudness, timing and crowding number of the game's sound. How the sounds themselves are made is in
 * `recipes.ts` and `music.ts`. The guide is `docs/design/audio.md`.
 */
export interface MixEntry {
  gain: number;
  /** Seconds that must pass before it may start again. */
  gap: number;
  /** Most that can sound at once. */
  voices: number;
  /** How much the speed, and so the pitch, changes from one to the next. */
  jitter?: number;
}

export const MIX: Record<SoundName, MixEntry> = {
  // weapons: each type has its own share of the voices, so one Sniper is still heard among a hundred Troopers
  rifle: { gain: 0.2, gap: 0.055, voices: 5, jitter: 0.07 },
  pistols: { gain: 0.17, gap: 0.07, voices: 4, jitter: 0.07 },
  slug: { gain: 0.26, gap: 0.08, voices: 4, jitter: 0.06 },
  rail: { gain: 0.24, gap: 0.09, voices: 4, jitter: 0.05 },
  turret: { gain: 0.15, gap: 0.06, voices: 3, jitter: 0.04 },
  cannon: { gain: 0.4, gap: 0.09, voices: 3, jitter: 0.05 },
  siege: { gain: 0.62, gap: 0.1, voices: 4, jitter: 0.04 },
  // blasts and deaths
  charge: { gain: 0.3, gap: 0.1, voices: 3, jitter: 0.08 },
  impact: { gain: 0.5, gap: 0.1, voices: 3, jitter: 0.06 },
  fall: { gain: 0.15, gap: 0.08, voices: 4, jitter: 0.12 },
  wreck: { gain: 0.55, gap: 0.2, voices: 2, jitter: 0.06 },
  collapse: { gain: 0.8, gap: 0.3, voices: 2, jitter: 0.04 },
  nuke: { gain: 1, gap: 0.3, voices: 2 },
  nukeFar: { gain: 0.62, gap: 0.3, voices: 2 },
  roar: { gain: 0.22, gap: 0, voices: 1 },
  deploy: { gain: 0.3, gap: 0.25, voices: 2, jitter: 0.03 },
  pack: { gain: 0.3, gap: 0.25, voices: 2, jitter: 0.03 },
  // messages
  attacked: { gain: 0.42, gap: 4, voices: 1 },
  partnerAttacked: { gain: 0.2, gap: 8, voices: 1 },
  bunkerLost: { gain: 0.5, gap: 1, voices: 1 },
  enemyOut: { gain: 0.5, gap: 0.5, voices: 1 },
  allyOut: { gain: 0.5, gap: 0.5, voices: 1 },
  built: { gain: 0.3, gap: 0.3, voices: 1 },
  elite: { gain: 0.32, gap: 0.3, voices: 1 },
  nukeReady: { gain: 0.38, gap: 0.5, voices: 1 },
  full: { gain: 0.26, gap: 60, voices: 1 },
  begin: { gain: 0.4, gap: 1, voices: 1 },
  victory: { gain: 0.5, gap: 1, voices: 1 },
  defeat: { gain: 0.5, gap: 1, voices: 1 },
  // small rewards and your own clicks
  upgrade: { gain: 0.2, gap: 0.12, voices: 3 },
  crystal: { gain: 0.28, gap: 0.1, voices: 2 },
  gift: { gain: 0.2, gap: 0.2, voices: 1 },
  crateLand: { gain: 0.42, gap: 0.3, voices: 1 },
  crateOpen: { gain: 0.34, gap: 0.3, voices: 1 },
  crateLegend: { gain: 0.34, gap: 0.3, voices: 1 },
  crateLeave: { gain: 0.16, gap: 0.3, voices: 1 },
  crateKeep: { gain: 0.32, gap: 0.3, voices: 1 },
  callAttack: { gain: 0.26, gap: 0.3, voices: 1 },
  callDefend: { gain: 0.26, gap: 0.3, voices: 1 },
  call: { gain: 0.22, gap: 0.3, voices: 1 },
  stim: { gain: 0.3, gap: 0.2, voices: 1 },
  click: { gain: 0.1, gap: 0.03, voices: 2 },
  select: { gain: 0.1, gap: 0.05, voices: 2 },
  order: { gain: 0.11, gap: 0.05, voices: 2 },
  orderAttack: { gain: 0.11, gap: 0.05, voices: 2 },
  error: { gain: 0.18, gap: 0.25, voices: 1 },
};

/** The sound of each unit type's gun. A dug-in Howitzer and a sentry turret have their own. */
export const WEAPON: Partial<Record<number, SoundName>> = {
  [UT.Trooper]: 'rifle', [UT.Raider]: 'pistols', [UT.Brute]: 'slug', [UT.Sniper]: 'rail', [UT.Howitzer]: 'cannon',
};

/** Only one message plays at a time. A higher one cuts off a lower one; an equal or lower one waits its turn or is dropped. */
export const MESSAGE_RANK: Partial<Record<SoundName, number>> = {
  begin: 1, partnerAttacked: 1, full: 1, built: 2, elite: 2, nukeReady: 2, attacked: 3, bunkerLost: 4, enemyOut: 4, allyOut: 5, victory: 6, defeat: 6,
};

/** Big fights. "Shots" are the ones the player can see, played or not. */
export const CROWD = {
  /** Most world sounds at once. Big ones are let in past this. */
  maxVoices: 22,
  /** Seconds over which shots are counted. */
  window: 0.6,
  /** Shots a second at which the far-off roar starts, and at which it is full. */
  roarFrom: 12,
  roarFull: 110,
  /** Shots a second at which single shots play at 0.7 of their level, so more guns do not mean more and more noise. */
  thin: 60,
  /** Speed at which the roar follows, in seconds. */
  roarRise: 0.35,
  roarFall: 0.9,
};

export const SPACE = {
  /** How far left or right a sound at the edge of the screen sits, 1 being all the way. */
  pan: 0.65,
  /** Level at the edge of the screen. */
  edge: 0.6,
  /** Sounds play at their normal level at the zoom a match starts with. How strongly zooming out makes them quieter, and the limits. */
  zoomPower: 0.55,
  zoomMin: 0.55,
  zoomMax: 1.2,
  /** A bunker falling off screen can still be heard, faintly. */
  farCollapse: 0.3,
};

/** Making room: everything in the world steps back to `depth` for `hold` seconds, then returns over `release`. */
export const DUCK = {
  message: { world: 0.5, music: 0.6, hold: 0.5, release: 0.35 },
  /** For messages below `fromRank`. */
  light: { world: 0.68, music: 0.7, hold: 0.4, release: 0.3 },
  nuke: { world: 0.12, music: 0.1, hold: 0.9, release: 0.9 },
  end: { world: 0.25, music: 0.05, hold: 4.5, release: 2 },
  /** Lowest message rank that makes full room for itself. */
  fromRank: 3,
};

/** After a nuke in view the world sounds muffled, and clears up. */
export const DEAFEN = { hz: 600, hold: 1, release: 0.9 };

export const MUSIC = {
  gain: { pad: 0.05, bass: 0.13, air: 0.016, glass: 0.07, pulse: 0.13, tick: 0.035 } as Record<Instrument, number>,
  /** Seconds a held note takes to come in and to leave. They overlap, so chords melt into each other. */
  swell: 4,
  leave: 5,
  /** The pads open up and close again, between these two filter settings, once every `sweep` seconds. */
  filter: { low: 700, high: 1900, sweep: 47 },
  fadeIn: 3,
  /** While paused. */
  paused: 0.45,
  /** Seconds the heartbeat takes to come in once a fight is on, and to leave after it. */
  tensionRise: 5,
  tensionFall: 9,
  /** Shots a second that count as a full fight for the music. */
  tensionFull: 45,
};

export const OUTPUT = {
  master: 0.9,
  /**
   * Tames piled-up shots in the world, and catches the last peaks before the speakers. Browsers make a compressor's output
   * louder on their own; `trim` takes that back, so the levels in MIX mean what they say.
   */
  worldLimit: { threshold: -14, ratio: 3, knee: 10, attack: 0.004, release: 0.3, trim: 0.62 },
  finalLimit: { threshold: -5, ratio: 20, knee: 3, attack: 0.002, release: 0.12, trim: 0.75 },
};
