import { BUILD, SIM_HZ, STRUCT_STATS, TIPS, TUTORIAL, UT } from '../config';
import { Order, type SimEvent } from '../sim/entities';
import type { World } from '../sim/world';
import type { TutorialWorld } from './setup';
import { lettersIn } from '../ui/format';
import type { Subject } from '../ui/tips';
import { STEPS, type StepDef, type TaskDef } from './steps';

/** What the tutorial needs from the game UI. Tests pass a fake. */
export interface TutorialHost {
  selectionHasArmy(): boolean;
  selectionHasBuilder(): boolean;
  bunkersSelected(): boolean;
  upgradesOpen(): boolean;
  inputMode(): string;
  /** What the player sees: the middle of the view, and whether a spot is clear of the panels. */
  camera(): { x: number; y: number };
  inView(x: number, y: number): boolean;
  /** Share of the army that is selected, 0 to 1. */
  armyShare(): number;
  playerName(id: number): string;
  closeUpgrades(): void;
  notice(msg: string, kind?: 'info' | 'good' | 'warn' | 'bad' | 'big'): void;
}

/** Something to point at: a spot in the world, or a HUD element by CSS selector. */
export type Anchor =
  /**
   * `below`: the label goes underneath, because something else stands above the spot. `bunker`: half the width of the bunker
   * that stands there. Its label keeps clear of its health bar, and the camera leaves room for a signal above it.
   */
  | { kind: 'point'; x: number; y: number; r: number; tone: 'go' | 'enemy' | 'danger'; label?: string; below?: boolean; bunker?: number }
  | { kind: 'zone'; x: number; y: number; half: number; label?: string }
  | { kind: 'hud'; selector: string };

/** Mutable facts the steps share. */
export interface TutorialMemory {
  crystal: number;
  nukeAt: { x: number; y: number } | null;
  nukeMissed: boolean;
  nukeKills: number;
  blastTick: number;
  lostToNuke: number;
  mineralsAtFight: number;
  lookFrom: { x: number; y: number };
  /** The partner's squad is on its way to the training bunker, and then attacks it. */
  partnerCalled: boolean;
  partnerSent: boolean;
  squads: number;
  /** Until when to say that the training bunker is still locked, in tutorial seconds. */
  lockedUntil: number;
  /** How often it said so. */
  lockedNotes: number;
}

export interface StepCtx {
  readonly world: World;
  readonly tw: TutorialWorld;
  readonly host: TutorialHost;
  readonly mem: TutorialMemory;
  /** Seconds since this step started (real time, paused time excluded). */
  readonly t: number;
  /** True if the player did this action since the step started. */
  acted(name: string): boolean;
  /** True if this event kind (see Director.onEvent) happened since the step started. */
  saw(name: string): boolean;
}

export type Phase = 'active' | 'success' | 'complete';

export interface StepLog {
  id: string;
  seconds: number;
  skipped: boolean;
}

/**
 * Runs the tutorial steps in order. Each step advances when its `done` check passes, shows a short success
 * state, then the next step starts. No DOM here, so the whole flow can run in sim tests.
 */
export class TutorialDirector {
  readonly steps: StepDef[];
  index = 0;
  phase: Phase = 'active';
  successText = '';
  private successLeft = 0;
  private t = 0;
  private clock = 0;
  private actions = new Set<string>();
  private seen = new Set<string>();
  /** Tasks that are usually done already, and were not in this step. */
  private missed = new Set<TaskDef>();
  readonly mem: TutorialMemory = {
    crystal: -1, nukeAt: null, nukeMissed: false, nukeKills: 0, blastTick: -1, lostToNuke: 0, mineralsAtFight: 0,
    lookFrom: { x: 0, y: 0 }, partnerCalled: false, partnerSent: false, squads: 0, lockedUntil: 0, lockedNotes: 0,
  };
  readonly log: StepLog[] = [];
  private started = false;
  private lockedSaid = false;
  readonly ctx: StepCtx;

  constructor(readonly world: World, readonly tw: TutorialWorld, readonly host: TutorialHost, steps: StepDef[] = STEPS) {
    this.steps = steps;
    const self = this;
    this.ctx = {
      world, tw, host, mem: this.mem,
      get t() { return self.t; },
      acted: (n) => self.actions.has(n),
      saw: (n) => self.seen.has(n),
    };
  }

  get step(): StepDef | null {
    return this.phase === 'complete' ? null : this.steps[this.index];
  }

  /** Index of the step whose id is given (for scripts that depend on progress). */
  indexOf(id: string): number {
    return this.steps.findIndex((s) => s.id === id);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.enter();
  }

  onAction(name: string): void {
    this.actions.add(name);
  }

  onEvent(ev: SimEvent): void {
    const me = this.tw.human;
    switch (ev.t) {
      case 'crystal':
        if (ev.owner === me) this.seen.add('crystal');
        break;
      case 'upgrade':
        if (ev.owner === me) this.seen.add('upgrade');
        break;
      case 'nukeBlast':
        this.seen.add('nukeBlast');
        this.mem.blastTick = this.world.tick;
        this.mem.nukeKills = ev.kills;
        break;
      case 'death':
        // detonate() emits nukeBlast first, then the deaths it causes, all in the same tick
        if (ev.owner === me && ev.type !== UT.Builder && this.world.tick === this.mem.blastTick) this.mem.lostToNuke++;
        break;
      case 'structDeath':
        if (!this.world.allied(ev.owner, me)) this.seen.add('enemyStructDeath');
        break;
      case 'signal':
        if (ev.from === me && ev.kind === 'attack' && ev.struct === this.tw.enemyBunker) this.seen.add('called');
        break;
    }
  }

  /** Keeps the tutorial gentle: the player's finished buildings and the training bunker cannot fall early. */
  afterStep(): void {
    const w = this.world;
    for (const s of w.structures) {
      if (!s.alive) continue;
      if (!w.allied(s.owner, this.tw.human)) continue;
      if (s.built) s.hp = s.maxHp;
      // training buildings go up fast, but only while the Builder is at work
      else if (s.progress < 0.99 && w.units.some((u) => u.alive && (u.buildSite === s.id || (u.order === Order.Repair && u.targetIsStruct && u.target === s.id)))) {
        const more = (TUTORIAL.buildSpeed - 1) / (STRUCT_STATS[s.type].buildTime * SIM_HZ);
        s.progress = Math.min(0.99, s.progress + more);
        s.hp = Math.min(s.maxHp, s.hp + s.maxHp * (1 - BUILD.constructionStartHpFrac) * more); // else it looks as if somebody had shot at it
      }
    }
    const eb = w.structById(this.tw.enemyBunker);
    if (eb && eb.alive) {
      const finalStep = this.indexOf('destroy');
      if (this.phase !== 'complete' && (finalStep < 0 || this.index < finalStep)) {
        // soldiers nearby shoot it all the time, so it says so only once in a step and a few times in all
        if (eb.hp < eb.maxHp && !this.lockedSaid && this.mem.lockedNotes < TUTORIAL.lockedNotes) {
          this.lockedSaid = true;
          this.mem.lockedNotes++;
          this.mem.lockedUntil = this.clock + TUTORIAL.lockedSeconds;
        }
        eb.hp = eb.maxHp;
      }
    }
  }

  update(dt: number): void {
    if (!this.started || this.phase === 'complete') return;
    this.t += dt;
    this.clock += dt;
    const step = this.steps[this.index];
    step.tick?.(this.ctx, dt);
    if (this.phase === 'active') {
      for (const k of this.allTasks()) if (k.ifMissing && !k.done(this.ctx)) this.missed.add(k);
      if (step.done(this.ctx)) {
        this.log.push({ id: step.id, seconds: round1(this.t), skipped: false });
        if (this.index === this.steps.length - 1) return this.next(); // the end of the match says it all
        this.successText = step.success?.(this.ctx) ?? 'Nice!';
        this.phase = 'success';
        this.successLeft = Math.max(TUTORIAL.successPause, lettersIn(this.successText) / TIPS.letters); // as long as it takes to read
      }
    } else if (this.phase === 'success') {
      this.successLeft -= dt;
      if (this.successLeft <= 0) this.next();
    }
  }

  /** Skips the current step, or goes on at once from one that is done. */
  skip(): void {
    if (this.phase === 'complete') return;
    if (this.phase === 'active') this.log.push({ id: this.steps[this.index].id, seconds: round1(this.t), skipped: true });
    this.next();
  }

  private allTasks(): TaskDef[] {
    const tasks = this.step?.tasks ?? [];
    return typeof tasks === 'function' ? tasks(this.ctx) : tasks;
  }

  /** What to do in the current step, one after the other, and what of it is done. */
  tasks(): Array<{ label: string; done: boolean }> {
    return this.allTasks().filter((k) => !k.ifMissing || this.missed.has(k)).map((k) => ({ label: k.label, done: this.phase === 'success' || k.done(this.ctx) }));
  }

  /** What the picture in front of the words shows. */
  about(): Subject | null {
    const { step } = this;
    return step && (typeof step.about === 'function' ? step.about(this.ctx) : step.about);
  }

  anchors(): Anchor[] {
    const step = this.step;
    if (!step?.anchors) return [];
    return step.anchors(this.ctx);
  }

  prompt(): string {
    const step = this.step;
    if (!step) return '';
    return typeof step.text === 'function' ? step.text(this.ctx) : step.text;
  }

  nudge(): string | null {
    const step = this.step;
    if (!step || this.phase !== 'active') return null;
    if (step.army && this.actions.has('emptyClick') && this.host.selectionHasArmy() && this.host.inputMode() === 'normal') return step.army;
    const locked = this.clock < this.mem.lockedUntil ? 'That bunker is locked for now. You destroy it in the last step.' : null;
    return step.nudge?.(this.ctx) ?? locked;
  }

  private next(): void {
    this.index++;
    if (this.index >= this.steps.length) {
      this.phase = 'complete';
      return;
    }
    this.enter();
  }

  private enter(): void {
    this.phase = 'active';
    this.t = 0;
    this.actions.clear();
    this.seen.clear();
    this.missed.clear();
    this.lockedSaid = false;
    this.mem.lockedUntil = 0;
    this.steps[this.index].enter?.(this.ctx);
  }
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}
