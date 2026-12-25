import { UT, type UnitType } from '../config';
import type { SignalKind } from '../sim/entities';

/**
 * Procedural sound effects using the Web Audio API. No audio files.
 * Every sound is rate limited so big fights stay pleasant instead of deafening.
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  muted = false;
  private lastPlay: Record<string, number> = {};
  private budget = 0;
  private budgetTime = 0;

  constructor() {
    try {
      this.muted = localStorage.getItem('zc-muted') === '1';
    } catch {
      /* storage unavailable */
    }
    const unlock = () => {
      this.ensure();
      if (this.ctx?.state === 'suspended') void this.ctx.resume();
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.32;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 6;
    this.master.connect(comp);
    comp.connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return this.ctx;
  }

  toggleMute(): void {
    this.muted = !this.muted;
    try {
      localStorage.setItem('zc-muted', this.muted ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.32, this.ctx.currentTime, 0.05);
  }

  /** Returns true if a sound with this key may play now (per-key cooldown and a global budget). */
  private gate(key: string, minGap: number, cost = 1): boolean {
    const ctx = this.ctx;
    if (!ctx || this.muted || ctx.state !== 'running') return false;
    const now = ctx.currentTime;
    if (now - (this.lastPlay[key] ?? -1) < minGap) return false;
    if (now - this.budgetTime > 0.1) {
      this.budgetTime = now;
      this.budget = 0;
    }
    if (this.budget + cost > 4) return false;
    this.budget += cost;
    this.lastPlay[key] = now;
    return true;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noiseHit(dur: number, vol: number, filterFreq: number, q = 0.7, delay = 0, type: BiquadFilterType = 'lowpass'): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(filterFreq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, filterFreq * 0.25), t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master!);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  shot(type: UnitType): void {
    if (!this.gate(`shot${type}`, type === UT.Trooper ? 0.07 : 0.1, 0.5)) return;
    switch (type) {
      case UT.Trooper:
        this.noiseHit(0.05, 0.12, 4200, 1, 0, 'bandpass');
        break;
      case UT.Raider:
        this.noiseHit(0.06, 0.12, 3000, 2, 0, 'bandpass');
        break;
      case UT.Brute:
        this.noiseHit(0.1, 0.16, 1500);
        this.tone(220, 0.08, 'square', 0.03, 110);
        break;
      case UT.Sniper:
        this.tone(1800, 0.16, 'sawtooth', 0.04, 300);
        this.noiseHit(0.08, 0.1, 6000, 1, 0, 'highpass');
        break;
      case UT.Howitzer:
        this.noiseHit(0.25, 0.25, 700);
        this.tone(90, 0.2, 'sine', 0.12, 45);
        break;
    }
  }

  death(type: UnitType, onScreen: boolean): void {
    if (!onScreen || !this.gate('death', 0.06)) return;
    if (type === UT.Howitzer) {
      this.noiseHit(0.5, 0.3, 900);
      this.tone(70, 0.4, 'sine', 0.2, 35);
    } else {
      this.noiseHit(0.12, 0.09, 2200);
      this.tone(420 + Math.random() * 120, 0.09, 'triangle', 0.03, 140);
    }
  }

  boom(onScreen: boolean, vol = 1): void {
    if (!onScreen || !this.gate('boom', 0.08)) return;
    this.noiseHit(0.35, 0.22 * vol, 800);
    this.tone(80, 0.3, 'sine', 0.12 * vol, 40);
  }

  /** A deployed Howitzer: a hard crack, a deep body, and a long rumble. */
  siegeShot(): void {
    if (!this.gate('siegeShot', 0.09)) return;
    this.noiseHit(0.06, 0.34, 5200, 0.6);
    this.noiseHit(0.55, 0.34, 620);
    this.noiseHit(1.5, 0.11, 260, 0.6, 0.12);
    this.tone(105, 0.42, 'sine', 0.26, 34);
    this.tone(1900, 0.05, 'triangle', 0.025, 700, 0.42); // case hits the ground
  }

  /** A deployed Howitzer's shell landing: thump, earth, falling debris. */
  shellImpact(onScreen: boolean): void {
    if (!onScreen || !this.gate('shellImpact', 0.09)) return;
    this.noiseHit(0.5, 0.36, 950);
    this.tone(72, 0.5, 'sine', 0.28, 30);
    this.noiseHit(0.9, 0.05, 2600, 0.8, 0.28, 'bandpass');
  }

  /** Hydraulics and locks of a Howitzer changing mode, lined up with the animation. */
  transform(deploy: boolean): void {
    if (!this.gate('transform', 0.25)) return;
    const motor = (from: number, to: number, dur: number, at: number) => {
      this.tone(from, dur, 'sawtooth', 0.016, to, at);
      this.tone(from * 1.5, dur, 'triangle', 0.014, to * 1.5, at);
      this.noiseHit(dur, 0.028, 1500, 2, at, 'bandpass');
    };
    const clank = (at: number, v: number) => {
      this.noiseHit(0.12, 0.17 * v, 1300, 1.2, at);
      this.tone(120, 0.16, 'sine', 0.15 * v, 52, at);
      this.tone(640, 0.09, 'square', 0.013 * v, 380, at);
    };
    if (deploy) {
      motor(95, 150, 1.0, 0);
      clank(1.26, 1);
      motor(130, 230, 1.0, 1.35);
      clank(2.42, 0.6);
    } else {
      motor(220, 130, 0.85, 0);
      clank(1.02, 0.7);
      motor(140, 95, 0.8, 1.1);
      clank(1.95, 0.8);
    }
  }

  structDeath(onScreen: boolean): void {
    if (!this.gate('sdeath', 0.15, 2)) return;
    const v = onScreen ? 1 : 0.35;
    this.noiseHit(1.2, 0.45 * v, 1200);
    this.tone(60, 1.0, 'sine', 0.3 * v, 28);
  }

  pickup(): void {
    if (!this.gate('pickup', 0.05)) return;
    this.tone(880, 0.1, 'sine', 0.08);
    this.tone(1320, 0.14, 'sine', 0.07, undefined, 0.06);
  }

  built(): void {
    if (!this.gate('built', 0.2)) return;
    this.tone(523, 0.15, 'triangle', 0.1);
    this.tone(784, 0.25, 'triangle', 0.1, undefined, 0.12);
  }

  upgrade(): void {
    if (!this.gate('upgrade', 0.05)) return;
    this.tone(660, 0.1, 'square', 0.04);
    this.tone(990, 0.18, 'square', 0.04, undefined, 0.07);
  }

  alert(): void {
    if (!this.gate('alert', 3)) return;
    this.tone(740, 0.15, 'square', 0.06);
    this.tone(740, 0.15, 'square', 0.06, undefined, 0.22);
  }

  /** Two notes for a signal between partners. The interval says which one: up to attack, down to defend. */
  signal(kind: SignalKind): void {
    if (!this.gate('signal', 0.15)) return;
    const [a, b] = { look: [988, 988], attack: [659, 988], defend: [784, 523], going: [784, 1047], retreat: [659, 440] }[kind];
    this.tone(a, 0.12, 'triangle', 0.09);
    this.tone(b, 0.26, 'triangle', 0.09, undefined, 0.11);
  }

  eliminated(): void {
    if (!this.gate('elim', 0.5, 2)) return;
    this.tone(196, 1.2, 'sawtooth', 0.06, 98);
    this.tone(147, 1.4, 'sine', 0.1, 73, 0.1);
  }

  nukeWarning(): void {
    if (!this.gate('nukewarn', 0.5, 2)) return;
    for (let i = 0; i < 3; i++) this.tone(880, 0.35, 'sawtooth', 0.06, 440, i * 0.5);
  }

  nukeBlast(): void {
    if (!this.gate('nuke', 0.3, 3)) return;
    this.noiseHit(2.5, 0.7, 1500);
    this.tone(45, 2.2, 'sine', 0.45, 22);
  }

  error(): void {
    if (!this.gate('err', 0.25)) return;
    this.tone(160, 0.12, 'square', 0.05, 120);
  }

  select(): void {
    if (!this.gate('select', 0.05)) return;
    this.tone(1200, 0.04, 'sine', 0.04);
  }

  order(): void {
    if (!this.gate('order', 0.05)) return;
    this.tone(600, 0.05, 'triangle', 0.05, 900);
  }

  click(): void {
    if (!this.gate('click', 0.03)) return;
    this.tone(1000, 0.03, 'sine', 0.04);
  }

  victory(): void {
    this.ensure();
    if (!this.ctx || this.muted) return;
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.1, undefined, i * 0.16));
  }

  defeat(): void {
    this.ensure();
    if (!this.ctx || this.muted) return;
    [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.6, 'sawtooth', 0.05, undefined, i * 0.22));
  }
}
