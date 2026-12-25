/**
 * A tiny offline synthesizer. Every sound and instrument in the game is computed from the recipes in `recipes.ts` and
 * `instruments.ts` with these functions: no audio files, no samples, nothing borrowed. Pure code with no browser API, so
 * tests can run it.
 */
export interface Sound {
  rate: number;
  /** One channel for sounds that get panned in the world, two for big or musical ones. */
  channels: Float32Array[];
}

/** Repeatable random numbers from 0 to 1, so a recipe always gives the same sound. */
export function randomizer(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    let t = (s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const midiHz = (note: number): number => 440 * 2 ** ((note - 69) / 12);

type Shape = 'sine' | 'triangle' | 'saw' | 'square';
type Pass = 'low' | 'band' | 'high';

export interface ToneSpec {
  /** Start in seconds, length in seconds. The level dies away over the whole length. */
  at?: number;
  dur: number;
  from: number;
  /** Pitch at the end, and how fast it gets there (share of the length). */
  to?: number;
  bend?: number;
  shape?: Shape;
  gain: number;
  attack?: number;
  /** 1 dies away at an even rate, lower keeps the level up for longer. */
  decay?: number;
  /** Frequency modulation: a second tone at `ratio` times the pitch, for metal and glass. */
  fm?: { ratio: number; depth: number };
}

export interface NoiseSpec {
  at?: number;
  dur: number;
  pass: Pass;
  from: number;
  to?: number;
  q?: number;
  gain: number;
  attack?: number;
  decay?: number;
}

const CONTROL = 16; // samples between filter updates

/** State variable filter over `x` in place. `cutoff` gets the position from 0 to 1. */
function filter(x: Float32Array, rate: number, pass: Pass, cutoff: (k: number) => number, q = 0.7): void {
  let a = 0;
  let b = 0;
  let g = 0;
  let d = 0;
  const k = 1 / q;
  for (let i = 0; i < x.length; i++) {
    if (i % CONTROL === 0) {
      g = Math.tan(Math.PI * Math.min(0.45, cutoff(i / x.length) / rate));
      d = 1 / (1 + g * (g + k));
    }
    const hp = (x[i] - (k + g) * a - b) * d;
    const bp = g * hp + a;
    const lp = g * bp + b;
    a = g * hp + bp;
    b = g * bp + lp;
    x[i] = pass === 'low' ? lp : pass === 'high' ? hp : bp * k;
  }
}

/** Rounds the jump of a saw or square wave (at position 0) over one sample, or it would add false tones. */
function corner(y: number, step: number): number {
  if (y < step) return -((1 - y / step) ** 2);
  if (y > 1 - step) return ((y - 1) / step + 1) ** 2;
  return 0;
}

export class Patch {
  readonly rand: () => number;
  private x: Float32Array;

  constructor(readonly seconds: number, seed: number, readonly rate = 44100) {
    this.x = new Float32Array(Math.ceil(seconds * rate));
    this.rand = randomizer(seed);
  }

  /** A little random change around 1, so two takes of one sound differ. */
  vary(amount: number): number {
    return 1 + (this.rand() * 2 - 1) * amount;
  }

  private level(i: number, n: number, attack: number, decay: number): number {
    const t = i / this.rate;
    const k = i / n;
    const up = t < attack ? t / attack : 1;
    return up * Math.exp(-6.9 * k ** (1 / decay)) * Math.min(1, (1 - k) * 12);
  }

  tone(s: ToneSpec): this {
    const n = Math.min(Math.round(s.dur * this.rate), this.x.length - this.index(s.at));
    const o = this.index(s.at);
    const to = s.to ?? s.from;
    const bend = s.bend ?? 0.5;
    let p = 0;
    let m = 0;
    for (let i = 0; i < n; i++) {
      const k = Math.min(1, i / (n * bend));
      const f = s.from * (to / s.from) ** (1 - (1 - k) * (1 - k));
      p += f / this.rate;
      let y = p;
      if (s.fm) {
        m += (f * s.fm.ratio) / this.rate;
        y += s.fm.depth * Math.sin(2 * Math.PI * m) * (1 - i / n);
      }
      y -= Math.floor(y);
      const v = !s.shape || s.shape === 'sine' ? Math.sin(2 * Math.PI * y) : s.shape === 'triangle' ? 1 - 4 * Math.abs(y - 0.5) : s.shape === 'saw' ? 2 * y - 1 - corner(y, f / this.rate) : (y < 0.5 ? 1 : -1) + corner(y, f / this.rate) - corner((y + 0.5) % 1, f / this.rate);
      this.x[o + i] += v * s.gain * this.level(i, n, s.attack ?? 0.002, s.decay ?? 1);
    }
    return this;
  }

  noise(s: NoiseSpec): this {
    const o = this.index(s.at);
    const n = Math.min(Math.round(s.dur * this.rate), this.x.length - o);
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) y[i] = this.rand() * 2 - 1;
    const to = s.to ?? s.from;
    filter(y, this.rate, s.pass, (k) => s.from * (to / s.from) ** Math.sqrt(k), s.q);
    for (let i = 0; i < n; i++) this.x[o + i] += y[i] * s.gain * this.level(i, n, s.attack ?? 0.0008, s.decay ?? 1);
    return this;
  }

  /** Struck metal or wood: several pitches that ring out, higher ones sooner. */
  strike(at: number, dur: number, pitches: number[], gain: number): this {
    pitches.forEach((f, i) => this.tone({ at, dur: dur / (1 + i * 0.35), from: f, gain: gain / (1 + i * 0.6), attack: 0.001 }));
    return this;
  }

  /** Soft clipping: denser and louder without getting taller. */
  drive(amount: number): this {
    for (let i = 0; i < this.x.length; i++) this.x[i] = Math.tanh(this.x[i] * amount);
    return this;
  }

  filter(pass: Pass, hz: number, q?: number): this {
    filter(this.x, this.rate, pass, () => hz, q);
    return this;
  }

  /** The patch as one channel. `room` adds an echoing hall: how loud, and how many seconds it takes to die. */
  mono(room?: { wet: number; seconds: number; damp?: number }): Sound {
    const wet = room ? hall(this.x, this.rate, room.seconds, room.damp ?? 0.35)[0] : null;
    return finish({ rate: this.rate, channels: [mix(this.x, wet, room?.wet ?? 0)] });
  }

  stereo(room: { wet: number; seconds: number; damp?: number }): Sound {
    const [l, r] = hall(this.x, this.rate, room.seconds, room.damp ?? 0.35);
    return finish({ rate: this.rate, channels: [mix(this.x, l, room.wet), mix(this.x, r, room.wet)] });
  }

  private index(at = 0): number {
    return Math.min(this.x.length, Math.round(at * this.rate));
  }
}

function mix(dry: Float32Array, wet: Float32Array | null, amount: number): Float32Array {
  const y = dry.slice();
  if (wet) for (let i = 0; i < y.length; i++) y[i] += wet[i] * amount;
  return y;
}

/**
 * Eight crossed delay lines: a plain hall reverb, smaller when it is shorter. The result is as long as the input, so leave
 * room for the tail.
 */
function hall(x: Float32Array, rate: number, seconds: number, damp: number): [Float32Array, Float32Array] {
  const size = Math.min(1, Math.max(0.35, seconds / 1.5));
  const times = [0.0313, 0.0389, 0.0461, 0.0533, 0.0607, 0.0701, 0.0793, 0.0887].map((t) => t * size);
  const n = times.length;
  const lines = times.map((t) => new Float32Array(Math.round(t * rate)));
  const keep = times.map((t) => 10 ** ((-3 * t) / seconds));
  const at = times.map(() => 0);
  const low = times.map(() => 0);
  const l = new Float32Array(x.length);
  const r = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let sum = 0;
    for (let k = 0; k < n; k++) {
      low[k] += (lines[k][at[k]] - low[k]) * (1 - damp);
      sum += low[k];
    }
    l[i] = (low[0] - low[2] + low[4] - low[6]) * 0.7;
    r[i] = (low[1] - low[3] + low[5] - low[7]) * 0.7;
    for (let k = 0; k < n; k++) {
      lines[k][at[k]] = x[i] * 0.5 + (low[k] - (sum * 2) / n) * keep[k];
      at[k] = (at[k] + 1) % lines[k].length;
    }
  }
  return [l, r];
}

/** Removes rumble too low to hear, brings the loudest point to 1, and makes sure the sound ends in silence. */
export function finish(s: Sound): Sound {
  let top = 0;
  for (const c of s.channels) {
    filter(c, s.rate, 'high', () => 24);
    const fade = Math.min(c.length, Math.round(s.rate * 0.02));
    for (let i = 0; i < fade; i++) c[c.length - 1 - i] *= i / fade;
    for (const v of c) top = Math.max(top, Math.abs(v));
  }
  if (top > 0) for (const c of s.channels) for (let i = 0; i < c.length; i++) c[i] /= top;
  return s;
}

/**
 * A steady tone that repeats without a seam. Each harmonic is a narrow band of pure tones with random phases, which
 * makes it wide and slowly moving, and all of them fit a whole number of times into the loop.
 */
export function sustained(o: { hz: number; seconds: number; rate: number; seed: number; harmonics: (n: number) => number; count: number; /** Cents. */ spread: number }): Sound {
  const n = Math.round(o.seconds * o.rate);
  const rand = randomizer(o.seed);
  const channels = [new Float32Array(n), new Float32Array(n)];
  for (let h = 1; h <= o.count; h++) {
    const center = o.hz * h * o.seconds; // cycles per loop
    const width = Math.max(1.2, center * (2 ** (o.spread / 1200) - 1));
    const step = Math.max(1, Math.round(width / 4));
    for (let c = Math.round(center - width * 2); c <= center + width * 2; c += step) {
      if (c < 1 || c > n * 0.45) continue;
      const amp = o.harmonics(h) * Math.exp(-(((c - center) / width) ** 2));
      for (const ch of channels) wave(ch, (2 * Math.PI * c) / n, rand() * 2 * Math.PI, amp);
    }
  }
  let top = 0;
  for (const c of channels) for (const v of c) top = Math.max(top, Math.abs(v));
  for (const c of channels) for (let i = 0; i < n; i++) c[i] /= top;
  return { rate: o.rate, channels };
}

function wave(out: Float32Array, step: number, phase: number, amp: number): void {
  const k = 2 * Math.cos(step);
  let a = Math.sin(phase - step);
  let b = Math.sin(phase - 2 * step);
  for (let i = 0; i < out.length; i++) {
    const y = k * a - b;
    b = a;
    a = y;
    out[i] += y * amp;
  }
}

/** Many small sounds scattered over a loop without a seam: a far-off battle. */
export function scattered(o: { seconds: number; rate: number; seed: number; perSecond: number; grain: (rand: () => number) => { dur: number; hz: number; gain: number } }): Sound {
  const n = Math.round(o.seconds * o.rate);
  const rand = randomizer(o.seed);
  const channels = [new Float32Array(n), new Float32Array(n)];
  for (let g = 0; g < o.perSecond * o.seconds; g++) {
    const { dur, hz, gain } = o.grain(rand);
    const len = Math.round(dur * o.rate);
    const y = new Float32Array(len);
    for (let i = 0; i < len; i++) y[i] = (rand() * 2 - 1) * Math.exp((-6.9 * i) / len) * Math.min(1, i / 40) * Math.min(1, (len - i) / 200);
    filter(y, o.rate, 'low', () => hz);
    const at = Math.floor(rand() * n);
    const side = rand();
    for (let i = 0; i < len; i++) {
      channels[0][(at + i) % n] += y[i] * gain * (1 - side * 0.7);
      channels[1][(at + i) % n] += y[i] * gain * (0.3 + side * 0.7);
    }
  }
  let top = 0;
  for (const c of channels) for (const v of c) top = Math.max(top, Math.abs(v));
  for (const c of channels) for (let i = 0; i < n; i++) c[i] /= top;
  return { rate: o.rate, channels };
}
