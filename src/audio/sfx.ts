import { UT, type UnitType } from '../config';
import type { SignalKind } from '../sim/entities';
import { effectsVolume, musicVolume, soundOn } from '../settings/list';
import { Crowd } from './crowd';
import type { Sound } from './dsp';
import { Engine } from './engine';
import { jobs } from './library';
import { recipe, type SoundName } from './recipes';
import { CROWD, DUCK, MESSAGE_RANK, MIX, MUSIC, WEAPON } from './style';

/** Where something is heard from: left or right (-1 to 1), and how loud the distance leaves it. Null when out of earshot. */
export type Spot = { pan: number; level: number } | null;

/** Where the volume sliders stand, 1 being the default. */
const share = (): [number, number] => [musicVolume.value / musicVolume.def.default, effectsVolume.value / effectsVolume.def.default];

/**
 * Everything the game can be heard doing. Nothing is downloaded: all sounds and music are synthesized in the background
 * when the page opens. `game.ts` calls one method per event; which of them really sound is up to `Crowd`.
 */
export class Sfx {
  private sounds = new Map<string, Sound>();
  private ctx: AudioContext | null = null;
  private engine: Engine | null = null;
  private crowd = new Crowd();
  private takes = new Map<SoundName, number>();
  private message: { rank: number; ends: number; cut: ((at: number) => void) | null } | null = null;
  private nextUpdate = 0;
  private tension = 0;
  private paused = false;
  private supplyFull = false;

  /** `offline` renders into a given context on a given clock instead of the speakers, for recording. */
  constructor(private offline?: { ctx: BaseAudioContext; now: () => number; sounds: Map<string, Sound>; seed: number }) {
    if (offline) {
      this.sounds = offline.sounds;
      this.engine = new Engine(offline.ctx, this.sounds, offline.seed);
      return;
    }
    this.synthesize();
    this.followSettings();
    // browsers only allow sound after the first click or key press
    const unlock = () => this.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', () => this.applyState());
  }

  private synthesize(): void {
    try {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<{ key: string; sound: Sound }>) => this.sounds.set(e.data.key, e.data.sound);
      worker.onerror = () => this.synthesizeHere();
    } catch {
      this.synthesizeHere();
    }
  }

  /** Without workers: one sound at a time between frames. */
  private synthesizeHere(): void {
    const todo = jobs();
    const step = () => {
      const job = todo.shift();
      if (!job) return;
      this.sounds.set(job.key, job.make());
      setTimeout(step, 30);
    };
    step();
  }

  private unlock(): void {
    if (!this.ctx) {
      if (!window.AudioContext) return;
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.engine = new Engine(this.ctx, this.sounds, (Math.random() * 1e9) | 0);
      this.engine.setVolumes(0, ...share());
      this.engine.setMaster(0, !this.muted);
      this.engine.setPaused(0, this.paused);
    }
    this.applyState();
  }

  /** The audio clock stands still while muted or in a hidden tab, so the music waits and no work is done. */
  private applyState(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.muted || document.hidden) {
      if (ctx.state === 'running') void ctx.suspend();
    } else if (ctx.state !== 'running') void ctx.resume();
  }

  /** The engine and the time, or null when nothing can be heard. */
  private live(): { e: Engine; now: number } | null {
    if (this.offline) return { e: this.engine!, now: this.offline.now() };
    if (!this.engine || !this.ctx || this.muted || document.hidden) return null;
    return { e: this.engine, now: this.ctx.currentTime };
  }

  // ------------------------------------------------------------------ settings

  get muted(): boolean {
    return !this.offline && !soundOn.value;
  }

  toggleMute(): void {
    soundOn.set(!soundOn.value);
  }

  private followSettings(): void {
    soundOn.watch((on) => {
      if (!this.ctx || !this.engine) return;
      if (on) this.applyState();
      this.engine.setMaster(this.ctx.currentTime, on);
      // the fade out needs the clock for a moment longer
      if (!on) setTimeout(() => this.applyState(), 150);
    });
    let settled = 0;
    const volumes = (sample: boolean) => {
      if (!this.ctx || !this.engine) return;
      this.engine.setVolumes(this.ctx.currentTime, ...share());
      // one sound at the new level once the slider rests
      clearTimeout(settled);
      if (sample) settled = window.setTimeout(() => this.upgrade(), 200);
    };
    musicVolume.watch(() => volumes(false));
    effectsVolume.watch(() => volumes(true));
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    const l = this.live();
    if (l) l.e.setPaused(l.now, paused);
    else if (this.ctx && this.engine) this.engine.setPaused(this.ctx.currentTime, paused);
  }

  /** Call every frame: the roar of big fights, and the music. */
  update(): void {
    const l = this.live();
    if (!l || l.now < this.nextUpdate) return;
    this.nextUpdate = l.now + 0.1;
    const roar = this.crowd.roar(l.now);
    l.e.setRoar(l.now, roar, roar > 0.02 ? CROWD.roarRise : CROWD.roarFall);
    const fight = Math.min(1, this.crowd.shotsPerSecond(l.now) / MUSIC.tensionFull);
    this.tension += (fight - this.tension) * (0.1 / (fight > this.tension ? MUSIC.tensionRise : MUSIC.tensionFall));
    l.e.updateMusic(l.now, this.tension, 0.3);
  }

  // ------------------------------------------------------------------ playing

  private take(name: SoundName): number {
    const takes = recipe(name).takes ?? 1;
    const t = ((this.takes.get(name) ?? -1) + 1) % takes;
    this.takes.set(name, t);
    return t;
  }

  /** A sound somewhere in the world. */
  private world(name: SoundName, spot: Spot, o: { weapon?: boolean; big?: boolean } = {}): void {
    const l = spot && this.live();
    if (!l) return;
    const level = this.crowd.admit(name, l.now, l.e.seconds(name), { ...o, world: true });
    if (!level) return;
    const jitter = MIX[name].jitter ?? 0;
    l.e.play(name, 'world', l.now, { level: level * spot.level, pan: spot.pan, take: this.take(name), speed: 1 + (Math.random() * 2 - 1) * jitter });
  }

  /** A sound that belongs to the player and not to a place. */
  private own(name: SoundName): void {
    const l = this.live();
    if (!l) return;
    const level = this.crowd.admit(name, l.now, l.e.seconds(name));
    if (level) l.e.play(name, 'messages', l.now, { level });
  }

  /** News the player should recognize. One at a time, the most important first. */
  private tell(name: SoundName): void {
    const l = this.live();
    const seconds = l?.e.seconds(name);
    if (!l || !seconds) return; // still being made
    const rank = MESSAGE_RANK[name] ?? 0;
    let at = l.now;
    if (this.message && this.message.ends > l.now) {
      if (rank <= this.message.rank) at = this.message.ends;
      if (at - l.now > 1.2) return;
    }
    // the last part of a message is only echo, so the next one may start over it
    const ends = at + seconds * 0.6;
    const level = this.crowd.admit(name, l.now, ends - l.now);
    if (!level) return;
    if (at === l.now) this.message?.cut?.(l.now);
    this.message = { rank, ends, cut: l.e.play(name, 'messages', l.now, { level, at }) };
    l.e.duck(at, name === 'victory' || name === 'defeat' ? DUCK.end : rank >= DUCK.fromRank ? DUCK.message : DUCK.light);
  }

  // ------------------------------------------------------------------ the world

  shot(type: UnitType, spot: Spot, o: { turret?: boolean; deployed?: boolean } = {}): void {
    const name = o.turret ? 'turret' : o.deployed ? 'siege' : WEAPON[type];
    if (name) this.world(name, spot, { weapon: true, big: type === UT.Howitzer });
  }

  /** A shot that explodes where it lands. */
  blast(spot: Spot, shell: boolean): void {
    this.world(shell ? 'impact' : 'charge', spot);
  }

  death(type: UnitType, spot: Spot): void {
    if (type === UT.Howitzer) this.world('wreck', spot, { big: true });
    else this.world('fall', spot);
  }

  structDeath(bunker: boolean, spot: Spot): void {
    this.world(bunker ? 'collapse' : 'wreck', spot, { big: true });
  }

  transform(deploy: boolean, spot: Spot): void {
    this.world(deploy ? 'deploy' : 'pack', spot);
  }

  /** Everyone hears a nuke. One in view drowns out the rest for a moment. */
  nukeBlast(near: boolean): void {
    const l = this.live();
    if (!l) return;
    const name = near ? 'nuke' : 'nukeFar';
    const level = this.crowd.admit(name, l.now, l.e.seconds(name), { big: true });
    if (!level) return;
    if (near) l.e.nukeNear(l.now);
    l.e.play(name, 'big', l.now, { level });
  }

  // ------------------------------------------------------------------ news

  underAttack(mine: boolean): void {
    this.tell(mine ? 'attacked' : 'partnerAttacked');
  }
  bunkerLost(): void {
    this.tell('bunkerLost');
  }
  eliminated(ally: boolean): void {
    this.tell(ally ? 'allyOut' : 'enemyOut');
  }
  built(): void {
    this.tell('built');
  }
  elite(): void {
    this.tell('elite');
  }
  nukeReady(): void {
    this.tell('nukeReady');
  }
  begin(): void {
    this.supplyFull = false;
    this.tell('begin');
  }
  /** A partner left, and their army is yours now. */
  command(): void {
    this.tell('begin');
  }
  victory(): void {
    this.tell('victory');
  }
  defeat(): void {
    this.tell('defeat');
  }

  /** Knocks once when the army fills up, and again only after it has shrunk by a good part. */
  supply(used: number, cap: number): void {
    if (used >= cap && !this.supplyFull) {
      this.supplyFull = true;
      this.tell('full');
    } else if (used < cap * 0.8) this.supplyFull = false;
  }

  // ------------------------------------------------------------------ the player's own actions

  upgrade(): void {
    this.own('upgrade');
  }
  pickup(): void {
    this.own('crystal');
  }
  gift(): void {
    this.own('gift');
  }
  /** A crate of the collection lands, opens, lets something legendary out and flies off again, and the player keeps something from it. */
  crate(what: 'land' | 'open' | 'legend' | 'leave' | 'keep'): void {
    this.own(({ land: 'crateLand', open: 'crateOpen', legend: 'crateLegend', leave: 'crateLeave', keep: 'crateKeep' } as const)[what]);
  }
  /** A signal between partners. */
  signal(kind: SignalKind): void {
    this.own(kind === 'attack' ? 'callAttack' : kind === 'defend' ? 'callDefend' : 'call');
  }
  stim(): void {
    this.own('stim');
  }
  select(): void {
    this.own('select');
  }
  order(attack = false): void {
    this.own(attack ? 'orderAttack' : 'order');
  }
  click(): void {
    this.own('click');
  }
  error(): void {
    this.own('error');
  }
}
