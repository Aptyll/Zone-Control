import { CROWD, MIX } from './style';
import type { SoundName } from './recipes';

/**
 * Decides which sounds may play, so a fight between hundreds of units stays a fight and not a wall of noise: every sound
 * has a shortest time between two starts and a most-at-once, and the more guns fire, the quieter each shot is while a
 * far-off roar takes over. Knows nothing about browsers: time goes in, a level comes out.
 */
export class Crowd {
  private last = new Map<SoundName, number>();
  private ends = new Map<SoundName, number[]>();
  private heatAt = 0;
  private heat = 0;

  /** The level to play `name` at, or 0 to leave it out. `big` sounds are never left out for lack of voices. */
  admit(name: SoundName, now: number, seconds: number, o: { weapon?: boolean; big?: boolean; world?: boolean } = {}): number {
    if (o.weapon) this.count(now);
    const m = MIX[name];
    if (now - (this.last.get(name) ?? -Infinity) < m.gap) return 0;
    const mine = this.live(name, now);
    if (mine.length >= m.voices) return 0;
    if (o.world && !o.big && this.playing(now) >= CROWD.maxVoices) return 0;
    this.last.set(name, now);
    mine.push(now + seconds);
    return o.weapon ? m.gain / Math.sqrt(1 + this.shotsPerSecond(now) / CROWD.thin) : m.gain;
  }

  /** Shots a second right now, counting those that were left out. */
  shotsPerSecond(now: number): number {
    return (this.heat * Math.exp((this.heatAt - now) / CROWD.window)) / CROWD.window;
  }

  /** How loud the roar under the fight is, 0 to 1. */
  roar(now: number): number {
    const k = (this.shotsPerSecond(now) - CROWD.roarFrom) / (CROWD.roarFull - CROWD.roarFrom);
    return Math.sqrt(Math.min(1, Math.max(0, k)));
  }

  playing(now: number): number {
    let n = 0;
    for (const name of this.ends.keys()) n += this.live(name, now).length;
    return n;
  }

  private count(now: number): void {
    this.heat = this.heat * Math.exp((this.heatAt - now) / CROWD.window) + 1;
    this.heatAt = now;
  }

  /** The end times of what still sounds. The one list per sound, so whoever holds it can add to it. */
  private live(name: SoundName, now: number): number[] {
    let list = this.ends.get(name);
    if (!list) this.ends.set(name, (list = []));
    for (let i = list.length - 1; i >= 0; i--) if (list[i] <= now) list.splice(i, 1);
    return list;
  }
}
