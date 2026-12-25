import { describe, expect, it } from 'vitest';
import { Crowd } from '../src/audio/crowd';
import type { Sound } from '../src/audio/dsp';
import { jobs } from '../src/audio/library';
import { INSTRUMENTS, Score } from '../src/audio/music';
import { SOUND_NAMES } from '../src/audio/recipes';
import { CROWD, MIX, WEAPON } from '../src/audio/style';

const made = new Map<string, Sound>(jobs().map((j) => [j.key, j.make()]));

/** Where the middle of a sound's energy lies, in Hz, from how fast it changes. Low is dark, high is bright. */
function brightness(s: Sound): number {
  const x = s.channels[0];
  let e = 0;
  let d = 0;
  for (let i = 1; i < x.length; i++) {
    e += x[i] * x[i];
    d += (x[i] - x[i - 1]) ** 2;
  }
  return (Math.sqrt(d / e) * s.rate) / (2 * Math.PI);
}

/** Seconds until 95% of the energy has passed. */
function length(s: Sound): number {
  const x = s.channels[0];
  const total = x.reduce((a, v) => a + v * v, 0);
  let sum = 0;
  return x.findIndex((v) => (sum += v * v) > total * 0.95) / s.rate;
}

describe('synthesized sounds', () => {
  it('are clean: no broken samples, full level, silent at the end, loops without a seam', () => {
    for (const [key, s] of made) {
      const name = key.split(':')[0];
      const loops = name === 'roar' || INSTRUMENTS[name as keyof typeof INSTRUMENTS]?.loop;
      let top = 0;
      for (const c of s.channels) {
        for (const v of c) top = Math.max(top, Number.isFinite(v) ? Math.abs(v) : Infinity);
        if (loops) {
          let step = 0;
          for (let i = 1; i < c.length; i++) step = Math.max(step, Math.abs(c[i] - c[i - 1]));
          expect(Math.abs(c[0] - c[c.length - 1]), key).toBeLessThanOrEqual(step);
        } else expect(Math.abs(c[c.length - 1]), key).toBeLessThan(0.002);
      }
      expect(top, key).toBeCloseTo(1, 2);
    }
  });

  it('give every weapon its own brightness or length', () => {
    const names = [...Object.values(WEAPON).filter((n) => n !== undefined), 'turret', 'siege'];
    const f = names.map((n) => ({ n, b: brightness(made.get(`${n}:0`)!), l: length(made.get(`${n}:0`)!) }));
    for (const a of f) for (const b of f) {
      if (a.n >= b.n) continue;
      const apart = Math.max(Math.abs(Math.log2(a.b / b.b)), Math.abs(Math.log2(a.l / b.l)));
      expect(apart, `${a.n} ${a.b.toFixed(0)} Hz ${a.l.toFixed(2)} s, ${b.n} ${b.b.toFixed(0)} Hz ${b.l.toFixed(2)} s`).toBeGreaterThan(0.5);
    }
  });

  it('all have a level in the mix', () => {
    for (const n of SOUND_NAMES) expect(MIX[n].gain).toBeGreaterThan(0);
  });
});

describe('Crowd', () => {
  /** Fires `perSecond` rifle shots for `seconds` and returns the levels that were let through. */
  const fire = (c: Crowd, perSecond: number, seconds: number, each?: (now: number) => void) => {
    const levels: number[] = [];
    for (let i = 0; i < perSecond * seconds; i++) {
      const l = c.admit('rifle', i / perSecond, 0.3, { weapon: true, world: true });
      if (l) levels.push(l);
      each?.(i / perSecond);
    }
    return levels;
  };

  it('plays every shot of a small fight and no roar', () => {
    const c = new Crowd();
    expect(fire(c, 4, 3)).toHaveLength(12);
    expect(c.roar(3)).toBe(0);
  });

  it('keeps a huge fight to a few quieter shots and a full roar, which then dies away', () => {
    const c = new Crowd();
    const levels = fire(c, 400, 3);
    expect(levels.length).toBeLessThan(3 / MIX.rifle.gap + 1);
    expect(levels.at(-1)!).toBeLessThan(MIX.rifle.gain * 0.5);
    expect(c.roar(3)).toBe(1);
    expect(c.roar(6)).toBe(0);
  });

  it('never plays more of one sound at once than its share', () => {
    const c = new Crowd();
    let most = 0;
    let played = 0;
    for (let i = 0; i < 100; i++) {
      if (c.admit('siege', i * 0.11, 2.4, { weapon: true, world: true, big: true })) played++;
      most = Math.max(most, c.playing(i * 0.11));
    }
    expect(most).toBe(MIX.siege.voices);
    expect(played).toBeLessThan(25);
  });

  it('still lets a rare weapon and big sounds through the crowd', () => {
    const c = new Crowd();
    let rails = 0;
    fire(c, 400, 3, (now) => {
      if (Math.abs(now % 1) < 0.001) rails += c.admit('rail', now, 0.7, { weapon: true, world: true }) ? 1 : 0;
    });
    expect(rails).toBe(3);
    for (const n of SOUND_NAMES.filter((n) => n !== 'collapse' && n !== 'fall').slice(0, CROWD.maxVoices)) c.admit(n, 10, 5);
    expect(c.admit('fall', 10, 1, { world: true })).toBe(0);
    expect(c.admit('collapse', 10, 1, { world: true, big: true })).toBeGreaterThan(0);
  });
});

describe('Score', () => {
  it('writes chords back to back, the same for one seed and different for another', () => {
    const play = (seed: number) => {
      const s = new Score(seed);
      return Array.from({ length: 40 }, () => s.next()).flat();
    };
    expect(play(1)).toEqual(play(1));
    expect(play(1)).not.toEqual(play(2));
    const bass = play(1).filter((n) => n.instrument === 'bass');
    bass.slice(1).forEach((n, i) => expect(n.at).toBeCloseTo(bass[i].at + bass[i].dur));
    for (const n of play(3)) {
      const near = Math.min(...Object.keys(INSTRUMENTS[n.instrument].notes).map((k) => Math.abs(Number(k) - n.note)));
      expect(near, `${n.instrument} ${n.note}`).toBeLessThanOrEqual(12);
    }
  });
});
