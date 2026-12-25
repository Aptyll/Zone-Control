import { Patch, midiHz, randomizer, sustained, type Sound } from './dsp';

/**
 * The music: an original slow piece in D minor that the game plays by itself from a few synthesized instruments. It is
 * never the same twice, so there is no loop to get tired of. `Score` only decides notes; `engine.ts` plays them.
 */
export type Instrument = 'pad' | 'bass' | 'air' | 'glass' | 'pulse' | 'tick';

const MUSIC_RATE = 24000; // nothing here reaches higher than about 6 kHz
const LOOP = 6;

const held = (note: number, seed: number, count: number, spread: number, harmonics: (n: number) => number): Sound =>
  sustained({ hz: midiHz(note), seconds: LOOP, rate: MUSIC_RATE, seed, count, spread, harmonics });

const bell = (note: number, seed: number): Sound => {
  const p = new Patch(5, seed, MUSIC_RATE);
  p.tone({ dur: 3.2, from: midiHz(note), gain: 0.8, attack: 0.008, fm: { ratio: 2, depth: 0.05 } })
    .tone({ dur: 1.6, from: midiHz(note) * 2.99, gain: 0.12, attack: 0.004 })
    .tone({ dur: 0.7, from: midiHz(note) * 5.4, gain: 0.05, attack: 0.002 });
  return p.stereo({ wet: 0.4, seconds: 3.6, damp: 0.45 });
};

/** Recorded notes of each instrument. Others are the nearest one played faster or slower. */
export const INSTRUMENTS: Record<Instrument, { loop?: boolean; notes: Record<number, () => Sound> }> = {
  pad: { loop: true, notes: Object.fromEntries([53, 58, 63].map((n) => [n, () => held(n, n, 9, 14, (h) => 1 / h ** 1.7)])) },
  bass: { loop: true, notes: { 38: () => held(38, 2, 7, 5, (h) => [0, 1, 0.55, 0.3, 0.14, 0.07, 0.03, 0.015][h]) } },
  air: { loop: true, notes: { 69: () => held(69, 3, 4, 60, (h) => 1 / h ** 2) } },
  glass: { notes: { 62: () => bell(62, 4), 69: () => bell(69, 5), 76: () => bell(76, 6) } },
  pulse: { notes: { 38: () => new Patch(0.5, 7, MUSIC_RATE).tone({ dur: 0.4, from: midiHz(38) * 1.6, to: midiHz(38), bend: 0.12, gain: 1, decay: 0.8 }).tone({ dur: 0.25, from: midiHz(50), gain: 0.35 }).mono() } },
  tick: { notes: { 62: () => new Patch(0.35, 8, MUSIC_RATE).tone({ dur: 0.22, from: midiHz(62), shape: 'triangle', gain: 0.8, attack: 0.004 }).noise({ dur: 0.03, pass: 'band', from: 2400, q: 1, gain: 0.25 }).filter('low', 1800).mono({ wet: 0.3, seconds: 0.5 }) } },
};

export interface Note {
  instrument: Instrument;
  note: number;
  /** Seconds from the start of the piece. */
  at: number;
  dur: number;
  gain: number;
  pan: number;
}

const BEAT = 1; // 60 beats a minute
const CHORD = 16 * BEAT;

const CHORDS = {
  Dm: { bass: 38, pad: [53, 57, 60, 64] },
  Bb: { bass: 34, pad: [53, 57, 60, 62] },
  Gm: { bass: 31, pad: [53, 55, 58, 62] },
  Am: { bass: 33, pad: [52, 55, 60, 62] },
  F: { bass: 41, pad: [53, 57, 60, 67] },
  C: { bass: 36, pad: [52, 55, 60, 62] },
} as const;
type Chord = keyof typeof CHORDS;

/** The piece: chords, and what plays over them. It repeats from the top with other melody lines. */
const SECTIONS: Array<{ chords: Chord[]; pad: number; glass: number }> = [
  { chords: ['Dm', 'Bb', 'Gm', 'Am'], pad: 1, glass: 0.25 },
  { chords: ['Dm', 'F', 'C', 'Bb'], pad: 1, glass: 1 },
  { chords: ['Dm', 'Dm'], pad: 0, glass: 0.5 },
  { chords: ['Gm', 'Bb', 'Dm', 'Am'], pad: 1, glass: 0.9 },
  { chords: ['Dm', 'Gm', 'Bb', 'Dm'], pad: 0.8, glass: 0.35 },
  { chords: ['Dm'], pad: 0, glass: 0 },
];

/** Melody lines: [beat, note]. Long gaps on purpose, so it never pulls attention from the match. */
const LINES: number[][][] = [
  [[2, 74], [3, 77], [5, 76], [8, 69]],
  [[2, 72], [3.5, 74], [6, 69]],
  [[1, 65], [2.5, 69], [4, 76], [9, 74]],
  [[4, 69], [5.5, 72], [7, 74]],
  [[2, 77], [4, 74], [5, 72], [10, 69]],
];

export class Score {
  private rand: () => number;
  private section = 0;
  private chord = 0;
  private start = 0;
  private lastLine = -1;

  constructor(seed: number) {
    this.rand = randomizer(seed);
  }

  /** When the next chord starts, in seconds from the start of the piece. */
  get nextAt(): number {
    return this.start;
  }

  /** All notes of the next chord. */
  next(): Note[] {
    const s = SECTIONS[this.section];
    const c = CHORDS[s.chords[this.chord]];
    const t = this.start;
    const out: Note[] = [];
    out.push({ instrument: 'bass', note: c.bass < 36 ? c.bass + 12 : c.bass, at: t, dur: CHORD, gain: 1, pan: 0 });
    out.push({ instrument: 'air', note: this.rand() < 0.5 ? 69 : 74, at: t + 2, dur: CHORD - 3, gain: s.pad ? 0.6 : 1, pan: this.rand() - 0.5 });
    if (s.pad) c.pad.forEach((note, i) => out.push({ instrument: 'pad', note, at: t + i * 0.35, dur: CHORD - i * 0.35, gain: s.pad, pan: (i - 1.5) * 0.35 }));
    if (this.rand() < s.glass) {
      let k = Math.floor(this.rand() * LINES.length);
      if (k === this.lastLine) k = (k + 1) % LINES.length;
      this.lastLine = k;
      // an F rubs against the E of three of the chords, so there the line steps up to G
      const hasE = c.pad.some((n) => n % 12 === 4);
      const fit = (note: number) => (hasE && note % 12 === 5 ? note + 2 : note);
      LINES[k].forEach(([beat, note], i) => out.push({ instrument: 'glass', note: fit(note), at: t + beat * BEAT + this.rand() * 0.03, dur: 5, gain: 0.75 + this.rand() * 0.25, pan: i % 2 ? 0.35 : -0.35 }));
    }
    // a heartbeat and a quiet figure under it. The engine only lets these through while there is fighting
    for (let beat = 0; beat < 16; beat += 0.5) {
      const step = (beat * 2) % 8;
      if (step === 0 || step === 3 || step === 6) out.push({ instrument: 'pulse', note: 38 + ((c.bass - 38 + 24) % 12), at: t + beat * BEAT, dur: 0.5, gain: step === 0 ? 1 : 0.6, pan: 0 });
      out.push({ instrument: 'tick', note: c.pad[[0, 2, 1, 3, 2, 1, 3, 2][step]], at: t + beat * BEAT, dur: 0.35, gain: step % 2 ? 0.55 : 0.8, pan: step % 2 ? 0.45 : -0.45 });
    }
    this.start += CHORD;
    if (++this.chord >= s.chords.length) {
      this.chord = 0;
      this.section = (this.section + 1) % SECTIONS.length;
    }
    return out;
  }
}
