import type { Sound } from './dsp';
import { soundKey, noteKey } from './library';
import { INSTRUMENTS, Score, type Instrument, type Note } from './music';
import type { SoundName } from './recipes';
import { DEAFEN, DUCK, MIX, MUSIC, OUTPUT } from './style';

export interface PlayOptions {
  level: number;
  take?: number;
  pan?: number;
  speed?: number;
  at?: number;
}

/** Where a sound goes. `world` steps back for messages and nukes, `big` is what it steps back for. */
type Bus = 'world' | 'big' | 'messages';

/**
 * The mixing desk, on the Web Audio API. It works on any audio context, with the time passed in, so
 * `tools/audio-clips.cjs` can render exactly what a player would hear.
 */
export class Engine {
  private buffers = new Map<string, AudioBuffer>();
  private out: GainNode;
  private effects: GainNode;
  private musicVolume: GainNode;
  private musicDuck: GainNode;
  private musicPause: GainNode;
  private worldDuck: GainNode;
  private worldPause: GainNode;
  private muffle: BiquadFilterNode;
  private pads: BiquadFilterNode;
  private tension: GainNode;
  private roarGain: GainNode | null = null;
  private bus: Record<Bus, GainNode>;
  private duckEnds = 0;
  private duckDepth = 1;
  private score: Score;
  private musicStart = -1;

  constructor(private ctx: BaseAudioContext, private sounds: Map<string, Sound>, seed: number) {
    const gain = (v: number, to: AudioNode) => {
      const g = ctx.createGain();
      g.gain.value = v;
      g.connect(to);
      return g;
    };
    const limiter = (o: typeof OUTPUT.worldLimit, to: AudioNode) => {
      const c = ctx.createDynamicsCompressor();
      for (const k of ['threshold', 'ratio', 'knee', 'attack', 'release'] as const) c[k].value = o[k];
      c.connect(gain(o.trim, to));
      return c;
    };
    this.out = gain(OUTPUT.master, limiter(OUTPUT.finalLimit, ctx.destination));
    this.effects = gain(1, this.out);
    this.worldPause = gain(1, this.effects);
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 20000;
    this.worldDuck = gain(1, this.worldPause);
    this.muffle.connect(this.worldDuck);
    this.bus = { world: gain(1, limiter(OUTPUT.worldLimit, this.muffle)), big: gain(1, this.worldPause), messages: gain(1, this.effects) };
    this.musicVolume = gain(1, this.out);
    this.musicDuck = gain(1, this.musicVolume);
    this.musicPause = gain(1, this.musicDuck);
    this.pads = ctx.createBiquadFilter();
    this.pads.type = 'lowpass';
    this.pads.frequency.value = MUSIC.filter.low;
    this.pads.connect(this.musicPause);
    this.tension = gain(0, this.musicPause);
    this.score = new Score(seed);
  }

  /** The finished sound as the browser wants it, or null while it is still being made. */
  private buffer(key: string): AudioBuffer | null {
    const have = this.buffers.get(key);
    if (have) return have;
    const s = this.sounds.get(key);
    if (!s) return null;
    const b = this.ctx.createBuffer(s.channels.length, s.channels[0].length, s.rate);
    s.channels.forEach((c, i) => b.getChannelData(i).set(c));
    this.buffers.set(key, b);
    this.sounds.delete(key); // the browser has its own copy now
    return b;
  }

  seconds(name: SoundName, take = 0): number {
    return this.buffer(soundKey(name, take))?.duration ?? 0;
  }

  /** Starts a sound. Returns a function that cuts it off. */
  play(name: SoundName, bus: Bus, now: number, o: PlayOptions): ((at: number) => void) | null {
    const buffer = this.buffer(soundKey(name, o.take ?? 0));
    if (!buffer) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = o.speed ?? 1;
    const g = this.ctx.createGain();
    g.gain.value = o.level;
    src.connect(g);
    if (o.pan) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = o.pan;
      g.connect(p);
      p.connect(this.bus[bus]);
    } else g.connect(this.bus[bus]);
    src.start(o.at ?? now);
    return (at) => {
      g.gain.setTargetAtTime(0, at, 0.03);
      src.stop(at + 0.2);
    };
  }

  /** Everything else steps back so this can be heard. A weaker request never cuts a stronger one short. */
  duck(now: number, d: { world: number; music: number; hold: number; release: number }): void {
    if (now < this.duckEnds && d.world > this.duckDepth) return;
    this.duckEnds = now + d.hold + d.release;
    this.duckDepth = d.world;
    for (const [node, depth] of [[this.worldDuck, d.world], [this.musicDuck, d.music]] as const) this.dip(node.gain, now, depth, 1, d.hold, d.release);
  }

  nukeNear(now: number): void {
    this.duck(now, DUCK.nuke);
    this.dip(this.muffle.frequency, now, DEAFEN.hz, 20000, DEAFEN.hold, DEAFEN.release);
  }

  private dip(p: AudioParam, now: number, to: number, back: number, hold: number, release: number): void {
    p.cancelScheduledValues(now);
    p.setTargetAtTime(to, now, 0.025);
    p.setTargetAtTime(back, now + hold, release);
  }

  /** Slider positions, as a share of the default one. Squared, because that is how loudness is felt. */
  setVolumes(now: number, music: number, effects: number): void {
    this.musicVolume.gain.setTargetAtTime(music ** 2, now, 0.03);
    this.effects.gain.setTargetAtTime(effects ** 2, now, 0.03);
  }

  setMaster(now: number, on: boolean): void {
    this.out.gain.setTargetAtTime(on ? OUTPUT.master : 0, now, 0.03);
  }

  setPaused(now: number, paused: boolean): void {
    this.worldPause.gain.setTargetAtTime(paused ? 0 : 1, now, 0.08);
    this.musicPause.gain.setTargetAtTime(paused ? MUSIC.paused : 1, now, 0.4);
  }

  setRoar(now: number, level: number, seconds: number): void {
    if (!this.roarGain) {
      const buffer = this.buffer(soundKey('roar', 0));
      if (!buffer || level <= 0) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      this.roarGain = this.ctx.createGain();
      this.roarGain.gain.value = 0;
      src.connect(this.roarGain);
      this.roarGain.connect(this.bus.world);
      src.start(now);
    }
    this.roarGain.gain.setTargetAtTime(level * MIX.roar.gain, now, seconds);
  }

  // ------------------------------------------------------------------ music

  /** Call a few times a second. Writes the next notes a little ahead of time. */
  updateMusic(now: number, tension: number, seconds: number): void {
    if (this.musicStart < 0) {
      const ready = (Object.keys(INSTRUMENTS) as Instrument[]).every((i) => Object.keys(INSTRUMENTS[i].notes).every((n) => this.buffer(noteKey(i, Number(n)))));
      if (!ready) return;
      this.musicStart = now + 0.2;
    }
    this.tension.gain.setTargetAtTime(tension, now, seconds);
    const f = MUSIC.filter;
    const open = 0.5 - 0.5 * Math.cos((2 * Math.PI * (now - this.musicStart)) / f.sweep);
    this.pads.frequency.setTargetAtTime(f.low + (f.high - f.low) * open, now, 1);
    while (this.musicStart + this.score.nextAt < now + 2) for (const n of this.score.next()) this.note(n, now);
  }

  private note(n: Note, now: number): void {
    const inst = INSTRUMENTS[n.instrument];
    const near = Object.keys(inst.notes).map(Number).sort((a, b) => Math.abs(a - n.note) - Math.abs(b - n.note))[0];
    const buffer = this.buffer(noteKey(n.instrument, near));
    if (!buffer) return;
    const at = Math.max(now, this.musicStart + n.at);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = 2 ** ((n.note - near) / 12);
    const g = this.ctx.createGain();
    const level = n.gain * MUSIC.gain[n.instrument];
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = n.pan;
    src.connect(g);
    g.connect(pan);
    pan.connect(n.instrument === 'pulse' || n.instrument === 'tick' ? this.tension : n.instrument === 'pad' || n.instrument === 'air' ? this.pads : this.musicPause);
    if (inst.loop) {
      src.loop = true;
      const swell = at - this.musicStart < 1 ? MUSIC.fadeIn : MUSIC.swell;
      g.gain.value = 0; // or the first sample can slip through at full level
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(level, at + swell);
      g.gain.setValueAtTime(level, at + n.dur);
      g.gain.linearRampToValueAtTime(0, at + n.dur + MUSIC.leave);
      src.start(at, (n.note * 1.37) % buffer.duration);
      src.stop(at + n.dur + MUSIC.leave + 0.1);
    } else {
      g.gain.value = level;
      src.start(at);
    }
  }
}
