import { CONTROLS, DT, EXPERT, GAME_SPEED, NUKE, SIGNAL, SIM_HZ, ST, STRUCT_STATS, TIPS, TRADE, UNIT_STATS, UT, type Difficulty, type Mode, type StructType, type UnitType } from './config';
import { Camera, cornerView } from './render/camera';
import { Effects, type FloatingText } from './render/effects';
import { FEEDBACK, MARKS, type Mark, type OrderKind } from './render/feedback';
import { isOver, Minimap, type MinimapView, type Ping } from './render/minimap';
import { skinsIn, type Skins } from './collection/catalog';
import { myBackground, mySkins } from './collection/store';
import { shortName } from './match/names';
import { allMatches } from './profile/matches';
import { DANGER, TEAM, TEAM_LIGHT, setPalette } from './render/palette';
import { quality } from './render/quality';
import { createView, type WorldView } from './render/view';
import { Input, aimsAt } from './input/input';
import { Order, SHARED_ORDERS, type SignalKind, type Structure, type Unit } from './sim/entities';
import { OwnGroups, places, toFight } from './input/groups';
import { route } from './input/route';
import { settle, type Place } from './input/place';
import { enemyStructureAt, enemyUnitAt, inBox, leaderAt, loadableAt, otherAt, ownStructureAt, ownUnitAt, repairableAt, repairableGunAt, structureAt, type Box, type Reach } from './input/pick';
import { rallyStops } from './input/route';
import { World, byOwner, isInstant, type Command } from './sim/world';
import { Memory } from './memory';
import type { AIController } from './sim/ai';
import { EVERYONE, Replay } from './replay/replay';
import { TapeWriter, soloWorld, type Tape } from './replay/tape';
import { FrameLog } from './perf/frameLog';
import { FX } from './render/three/combat/style';
import type { Intro } from './menu/intro';
import { Camp, type Stage } from './menu/stage';
import type { OnlineMatch } from './net/session';
import { report } from './report';
import { called } from './ui/doing';
import { named } from './ui/format';
import type { Hud } from './ui/hud';
import type { LoadingScreen } from './ui/loading';
import { aboutNuke, aboutPlayer, aboutSoldier, aboutStructure, sign } from './ui/news';
import type { MatchRecorder } from './profile/recorder';
import type { Sfx, Spot } from './audio/sfx';
import { SPACE } from './audio/style';
import type { Scenario } from './scenario';
import { SignalMarks } from './team/signals';

/** Frames in a row that may fail before the game gives up and offers a reload. */
const BROKEN_FRAMES = 30;
/** While a match is played again to catch up, the world is drawn this often, in milliseconds. */
const CATCH_UP_PICTURE_MS = 500;

export interface GameOptions {
  difficulty: Difficulty;
  /** Everyone starts in the same place every match, the human at bottom left. For test links. */
  fixedCorners?: boolean;
  mode: Mode;
  seed?: number;
}

export class Game {
  world: World;
  readonly cam = new Camera();
  readonly view: WorldView;
  readonly minimap: Minimap;
  readonly input: Input;
  readonly effects = new Effects();
  hud: Hud | null = null;
  loading: LoadingScreen | null = null;
  intro: Intro | null = null;
  /** Set when the player would rather start with simple shapes than wait for the models. */
  skipWait = false;
  /** Scripted mode on top of the match (the tutorial), or null for a normal match. */
  scenario: Scenario | null = null;
  audio: Sfx | null = null;
  /** Puts every match into the match history. */
  recorder: MatchRecorder | null = null;
  /** The player this browser controls. */
  human = 0;
  /** The match with other people that is on screen, or null when playing alone. */
  online: OnlineMatch | null = null;
  /** The match that is watched again, or null. Nobody can give orders in it. */
  replay: Replay | null = null;
  /** Writes down the match on screen, to watch it again later. The tutorial has none. */
  tape: TapeWriter | null = null;
  private toldDeploy = false;
  /** The player's nukes of the current step: each shows one number for all the soldiers it killed. */
  private nukeRewards: Array<{ x: number; y: number; sum: number; label: FloatingText | null }> = [];
  readonly selection = new Set<number>();
  readonly selStructs = new Set<number>();
  /** Somebody else's soldier or building that the player clicked to see its numbers. The selection stays, and orders still go to it. */
  looked: Unit | Structure | null = null;
  readonly groups = new OwnGroups();
  /** The places the player kept for the camera, by the key that goes there (`SPOTS`). */
  readonly spots = new Map<string, { x: number; y: number }>();
  /** What the next click would hit, or what the box being dragged would select. The views mark it. */
  readonly pointed = { kind: 'go' as OrderKind, units: new Set<number>(), structs: new Set<number>() };
  /** In a mixed selection: the unit type whose orders the command card shows (Tab), or null for all of them. */
  subgroup: UnitType | null = null;
  playing = false;
  paused = false;
  speed = 1;
  private acc = 0;
  private dpr = window.devicePixelRatio;
  private last = 0;
  /** When the world was last drawn, and whether the last frame was spent on catching up with an online match. */
  private drawnAt = 0;
  private caughtUp = false;
  private raf = 0;
  pings: Ping[] = [];
  /** What the human and their partner are pointing at. */
  readonly signals = new SignalMarks();
  fps = 60;
  frameMs = 0;
  simMs = 0;
  /** Frame times since the match started. */
  readonly frames = new FrameLog();
  options: GameOptions;
  /** One controller per computer player (players whose isAI flag is set when the match starts). */
  ais: AIController[] = [];
  /** What is to be seen behind the main menu, until a match starts. */
  stage: Stage | null = null;

  constructor(canvas: HTMLCanvasElement, minimapCanvas: HTMLCanvasElement, options: GameOptions) {
    this.options = options;
    this.world = this.createWorld();
    this.view = createView(canvas, this.world, new URLSearchParams(location.search).get('renderer'));
    this.minimap = new Minimap(minimapCanvas);
    this.input = new Input(this, canvas, minimapCanvas);
    this.resize();
    this.resetCamera();
    window.addEventListener('resize', () => this.resize());
  }

  private resize(): void {
    this.dpr = window.devicePixelRatio;
    this.view.resize(this.cam);
    this.cam.fit();
  }

  private createWorld(): World {
    const d = this.options.difficulty;
    const mode = this.scenario?.mode ?? this.options.mode;
    // a match without a chosen seed is a new one every time; scripted ones and links for testing stay the same
    const fixed = !!this.scenario || !!this.options.fixedCorners;
    const seed = this.options.seed ?? (fixed ? undefined : Math.floor(Math.random() * 2 ** 31));
    const solo = { seed, mode, difficulty: d, randomCorners: !fixed };
    const { world: w, ais } = soloWorld(solo, (made) => {
      setPalette(mode, made.corners);
      this.scenario?.setupWorld?.(made); // runs first so a scenario can turn AI players off
    });
    this.ais = ais;
    this.tape = this.scenario ? null : new TapeWriter(w, { solo, me: 0 });
    return w;
  }

  /** Takes over new player colors in the middle of a match. */
  repaint(): void {
    setPalette(this.world.mode, this.world.corners);
    this.view.repaint();
    this.minimap.redraw();
    this.hud?.readPalette();
  }

  /** What each player's units wear. Only for drawing: the simulation never knows of it. */
  skins: Skins[] = [];

  /** Puts everybody's skins on their units, and the player's background around the arena. */
  dress(): void {
    this.view.background?.(myBackground());
    this.skins = this.world.players.map((p) => (p.id === (this.replay?.tape.me ?? this.human) ? mySkins() : skinsIn(this.online?.looks[p.id])));
    this.skins.forEach((skins, player) => this.view.wear?.(player, skins));
  }

  resetCamera(): void {
    const [hx, hy] = this.world.starts[this.human];
    const { side, top, bottom, clear } = CONTROLS.first;
    this.cam.shot = null;
    this.cam.zoom = this.cam.startZoom;
    const { x0, y0, x1, y1 } = this.cam.visible();
    // home, the partner next door, and the way to the enemies
    this.cam.look(cornerView(hx, (x1 - x0) / 2, side, side, clear), cornerView(hy, (y1 - y0) / 2, top, bottom, clear));
  }

  /** Starts a new match. Pass a scenario to run it on top; any previous scenario is disposed. */
  restart(options?: Partial<GameOptions>, scenario: Scenario | null = null): void {
    if (this.scenario !== scenario) this.scenario?.dispose?.();
    this.scenario = scenario;
    this.options = { ...this.options, ...options };
    this.online?.leave();
    this.online = null;
    this.endReplay();
    this.human = 0;
    this.show(this.createWorld(), !scenario && !this.options.fixedCorners);
  }

  /** Shows a match that other people play too. Its orders and its clock come from the match server. */
  startOnline(match: OnlineMatch): void {
    this.endScenario();
    const { x, y, zoom } = this.cam;
    const back = this.playing && this.online?.setup.seed === match.setup.seed; // the same match, played again to catch up
    this.online = match;
    this.endReplay();
    this.tape = new TapeWriter(match.sim.world, { online: match.setup, me: match.seat }, match.played);
    this.human = match.seat;
    this.ais = [];
    setPalette(match.setup.mode);
    this.show(match.sim.world, !back && match.horizon === 0);
    if (back) Object.assign(this.cam, { x, y, zoom });
  }

  /** Puts an online match away. Something else has to be shown next: the lobby or the start screen. */
  endOnline(): void {
    if (!this.online) return;
    this.clearSelection();
    this.input.setMode({ kind: 'normal' });
    this.online = null;
    this.playing = false;
    this.human = 0;
  }

  /** Shows a match again. */
  startReplay(tape: Tape): void {
    this.endScenario();
    this.online = null;
    this.ais = [];
    this.tape = null;
    this.endReplay();
    this.replay = new Replay(tape);
    this.human = tape.me;
    this.show(this.replay.world, false);
  }

  /** A jump can go on in another copy of the match. */
  private showReplayed(): void {
    if (this.replay && this.world !== this.replay.world) this.setWorld(this.replay.world);
  }

  private endReplay(): void {
    this.replay?.close();
    this.replay = null;
  }

  /** Goes to another moment of the replay. */
  seekReplay(tick: number): void {
    this.replay?.seek(tick);
    this.showReplayed();
    this.effects.texts = []; // numbers that rose somewhere else in time
  }

  toggleReplay(): void {
    const { replay } = this;
    if (!replay) return;
    replay.toggle();
    this.showReplayed();
  }

  /** Sees the replay with the eyes of a player, or of everybody. */
  replayEye(player: number): void {
    const { replay } = this;
    if (!replay) return;
    replay.eye = player;
    this.human = player === EVERYONE ? replay.tape.me : player;
    this.looked = null;
    this.minimap.redraw();
    this.hud?.tint(TEAM[this.human]);
    this.hud?.onSelectionChange();
  }

  /** Gives an order for the human. False when it was refused; online that is only known a moment later. */
  act(cmd: Command): boolean {
    if (this.replay) return false;
    if ('units' in cmd || 'bunkers' in cmd || 'builder' in cmd) this.looked = null; // the console shows who carries it out
    let ok = false;
    for (const c of byOwner(this.world, cmd)) {
      if (!this.mine(c.player) && !(this.may(c.player) && SHARED_ORDERS.has(c.t))) continue;
      if (this.online) {
        this.online.order(c);
        ok = true;
        continue;
      }
      this.tape?.add(c);
      if (isInstant(c)) ok = this.world.perform(c) || ok;
      else {
        this.world.issue(c);
        ok = true;
      }
    }
    return ok;
  }

  /** The building of a player that stands exactly there. */
  private structAt(owner: number, x: number, y: number): Structure | undefined {
    return this.world.structures.find((s) => s.alive && s.owner === owner && s.x === x && s.y === y);
  }

  /** True for the human, and for a partner who left and whose army the human commands. */
  mine(player: number): boolean {
    return !this.replay && this.world.players[player].commander === this.human;
  }

  /** Whether the human may give this player's soldiers orders: `mine`, or a partner who shares control. */
  may(player: number): boolean {
    return !this.replay && (this.mine(player) || this.world.shares(player, this.human));
  }

  /** The partner who could be given shared control: a person who gives their own orders. -1 when there is none. */
  get sharePartner(): number {
    const { world: w, online, human } = this;
    if (!online || online.covered || !w.players[human].alive) return -1;
    return w.players.findIndex((p) => p.id !== human && w.allied(p.id, human) && p.alive && p.commander === p.id && !online.sim.isAI(p.id));
  }

  /** Lets the partner command the human's army too, or ends that. */
  toggleSharing(): void {
    if (this.sharePartner >= 0) this.act({ t: 'share', player: this.human, on: !this.world.players[this.human].sharing });
  }

  /** The partner who can be sent minerals now. -1 when there is none, or when it is too early in the match. */
  get tradePartner(): number {
    const { world: w, human } = this;
    if (this.scenario || !w.players[human].alive || w.time < TRADE.opensAt) return -1;
    return w.partners(human).find((p) => p.alive && !this.mine(p.id))?.id ?? -1;
  }

  /** Hands minerals to that partner. */
  sendMinerals(): void {
    if (this.tradePartner < 0) return;
    this.act({ t: 'give', player: this.human, to: this.tradePartner, amount: TRADE.step });
    this.action('send');
  }

  /** Without bunkers of their own, the human leads the army of a computer partner from now on. */
  takeCommand(): void {
    this.act({ t: 'takeOver', player: this.human });
  }

  /** Every player the human commands, the human first. */
  get commanded(): number[] {
    return this.world.players.filter((p) => this.mine(p.id)).map((p) => p.id).sort((a, b) => Number(b === this.human) - Number(a === this.human));
  }

  /** Ending the match now would be a loss: other people play it too, or it has gone on for a while, and it is not decided yet. */
  get atStake(): boolean {
    return this.playing && !this.scenario && !this.replay && this.world.winner < 0 && !this.teamOut && (!!this.online || this.world.time >= CONTROLS.askAfter);
  }

  /** True when nobody the human commands is left in the match. A partner may still fight on, see `teamOut`. */
  get fallen(): boolean {
    return !this.commanded.some((p) => this.world.players[p].alive);
  }

  /** Whose upgrades the upgrade card shows while the human commands two players. */
  upgradesFor = 0;

  /** The player the order buttons speak for: the owner of the selection, or the human while alive. */
  get focus(): number {
    const w = this.world;
    for (const id of this.selection) return w.units[id].owner;
    for (const id of this.selStructs) return w.structures[id].owner;
    if (this.mine(this.upgradesFor) && w.players[this.upgradesFor].alive) return this.upgradesFor;
    return this.commanded.find((p) => w.players[p].alive) ?? this.human;
  }

  /** Leaves the match, if there is one, for something to look at behind the menu: the player's camp, or what a page brings along. */
  showStage(stage?: Stage): void {
    this.endScenario();
    this.playing = false;
    this.endReplay();
    if (!stage && this.stage instanceof Camp) return;
    this.ais = [];
    this.stage = stage ?? new Camp(this.cam, this.view.name === 'three');
    this.setWorld(this.stage.world);
  }

  /** Starts with a look at the whole arena when `opening` is set. */
  private show(world: World, opening: boolean): void {
    this.stage = null;
    this.setWorld(world);
    this.resetCamera();
    this.frames.clear();
    quality.matchStarted();
    this.hud?.onRestart();
    this.audio?.setPaused(false);
    this.audio?.begin();
    this.playing = true;
    if (opening) this.intro?.start();
  }

  private setWorld(world: World): void {
    this.intro?.stop();
    this.world = world;
    setPalette(world.mode, world.corners);
    this.view.setWorld(this.world);
    this.dress();
    this.minimap.redraw();
    this.selection.clear();
    this.selStructs.clear();
    this.looked = null;
    this.groups.clear();
    this.spots.clear();
    this.toldDeploy = false;
    this.subgroup = null;
    this.effects.n = 0;
    this.upgradesFor = this.human;
    this.effects.rings = [];
    this.effects.burns = [];
    this.effects.texts = [];
    this.effects.flashes = [];
    this.effects.markers = [];
    this.effects.flourishes = [];
    this.effects.shake = 0;
    this.pings = [];
    this.signals.clear();
    this.acc = 0;
    this.paused = false;
    this.input.setMode({ kind: 'normal' });
  }

  start(): void {
    this.last = performance.now();
    let broken = 0;
    const frame = (now: number) => {
      this.raf = requestAnimationFrame(frame);
      try {
        this.frame(now);
        broken = 0;
      } catch (err) {
        if (broken++ === 0) console.error(err);
        report('frame', err);
        if (broken < BROKEN_FRAMES) return;
        this.stop();
        this.loading?.crash();
      }
    };
    this.raf = requestAnimationFrame(frame);
  }

  /** A match has started but its models are still downloading, so its clock stands still. */
  get waiting(): boolean {
    return this.playing && !this.view.ready && !this.skipWait;
  }

  endScenario(): void {
    this.scenario?.dispose?.();
    this.scenario = null;
  }

  /** A player action: advances the tip bar and tells the scenario. */
  action(name: string): void {
    this.hud?.hint(name);
    this.scenario?.onAction?.(name);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }

  togglePause(): void {
    if (!this.playing) return;
    if (this.online) {
      this.hud?.toggleOnlineMenu(); // nobody may stop the clock for everyone else
      return;
    }
    this.paused = !this.paused;
    this.audio?.setPaused(this.paused);
    this.hud?.onPause(this.paused);
  }

  private frame(now: number): void {
    const t0 = performance.now();
    // moving the window to a sharper screen does not always send a resize event
    if (window.devicePixelRatio !== this.dpr) this.resize();
    const gap = now - this.last;
    let dt = gap / 1000;
    let sm = 0;
    this.last = now;
    if (dt > 0) this.fps = this.fps * 0.95 + (1 / dt) * 0.05;
    if (dt > 0.25) dt = 0.25; // avoid a spiral of death after tab switches
    this.input.update(dt);
    this.intro?.update(dt);
    this.loading?.update(this);
    const live = this.online !== null || (this.playing && !this.paused && !this.waiting && !this.intro?.showing);
    if (this.playing && this.online) {
      const s0 = performance.now();
      this.acc = this.online.advance(dt, () => this.afterStep()) * DT;
      sm = performance.now() - s0;
      this.simMs = this.simMs * 0.9 + sm * 0.1;
    } else if (live && this.replay) {
      const s0 = performance.now();
      this.acc = this.replay.advance(dt, () => this.afterStep()) * DT;
      this.showReplayed();
      sm = performance.now() - s0;
      this.simMs = this.simMs * 0.9 + sm * 0.1;
    } else if (live) {
      this.acc += dt * this.speed * GAME_SPEED;
      const s0 = performance.now();
      let steps = 0;
      while (this.acc >= DT && steps < 8) {
        for (const ai of this.ais) ai.update(this.world);
        this.world.step();
        this.afterStep();
        this.acc -= DT;
        steps++;
      }
      if (steps === 8) this.acc = 0;
      sm = performance.now() - s0;
      this.simMs = this.simMs * 0.9 + sm * 0.1;
    }
    const alpha = this.stage ? this.stage.update(dt, this.input.pointed) : live ? Math.min(1, this.acc * SIM_HZ) : 1;
    const still = this.paused || (!!this.replay && !this.replay.playing);
    this.effects.update(still ? 0 : dt);
    this.effects.marks = !this.scenic;
    for (const p of this.pings) p.age += dt;
    this.pings = this.pings.filter((p) => !isOver(p));
    this.signals.update(this.paused ? 0 : dt);
    this.scenario?.update?.(live ? dt : 0);
    // on a computer with slow graphics, drawing every step of the way would double the wait
    const catchingUp = this.playing && ((!!this.online && this.online.catchingUp !== null) || (!!this.replay && this.replay.seeking !== null));
    if (!catchingUp || now - this.drawnAt > CATCH_UP_PICTURE_MS) {
      this.render(alpha, dt);
      this.drawnAt = performance.now();
    }
    this.recorder?.update();
    this.hud?.update(dt);
    this.audio?.update();
    const work = performance.now() - t0;
    this.frameMs = this.frameMs * 0.9 + work * 0.1;
    // long frames are on purpose while catching up, and must not count as slow graphics; nor may the first gap after it
    if (!catchingUp && !this.caughtUp) {
      if (this.playing && !this.paused) this.frames.add(gap, work, sm);
      if (live) quality.frame(gap);
    }
    this.caughtUp = catchingUp;
  }

  /** Runs after each simulation step: consumes events and prunes dead selections. */
  private afterStep(): void {
    const w = this.world;
    this.nukeRewards.length = 0;
    for (const ev of w.events) {
      this.tape?.see(ev);
      if (!this.scenario?.onEvent?.(ev)) this.onEvent(ev);
    }
    w.events.length = 0;
    this.scenario?.afterStep?.(w);
    const p = w.players[this.commanded.find((i) => w.players[i].alive) ?? this.human];
    if (p.alive && !this.replay) this.audio?.supply(p.supplyUsed, p.supplyCap);
    if (w.tick === 1 && !this.scenario && allMatches().length >= EXPERT.afterMatches) this.act({ t: 'expert', player: this.human });
    for (const id of this.selection) if (!w.units[id].alive || !this.may(w.units[id].owner) || w.units[id].inside >= 0) this.selection.delete(id);
    for (const id of this.selStructs) if (!w.structures[id].alive || !this.may(w.structures[id].owner)) this.selStructs.delete(id);
    if (this.looked && !this.inSight(this.looked)) this.looked = this.nextLike(this.looked);
    this.groups.prune(w, (p) => this.may(p));
    if (this.subgroup !== null && ![...this.selection].some((id) => w.units[id].type === this.subgroup)) this.subgroup = null;
  }

  /**
   * A nuke kills dozens of soldiers at once, and a number on each would hide the blast. They share one number in the
   * middle; Howitzers, Builders and buildings keep their own. False if no nuke of the player's reached this spot.
   */
  private addNukeReward(x: number, y: number, bounty: number): boolean {
    // the blast's event comes before the deaths it causes, in the same step
    const n = this.nukeRewards.find((r) => Math.hypot(r.x - x, r.y - y) <= NUKE.radius);
    if (!n) return false;
    n.sum += bounty;
    n.label ??= this.effects.text(n.x, n.y - FEEDBACK.reward.nuke.lift, '', FEEDBACK.reward.color, FEEDBACK.reward.nuke.size, FEEDBACK.reward.nuke.seconds);
    n.label.text = `+${n.sum}`;
    return true;
  }

  /** How many soldiers an enemy's nuke cost the player, and whether it hit anything of their side at all. */
  private hurtBy({ owner, x, y }: { owner: number; x: number; y: number }): { lost: number; hit: boolean } {
    const { world: w } = this;
    const ours = (o: { owner: number; x: number; y: number }, more = 0) => w.allied(o.owner, this.human) && Math.hypot(o.x - x, o.y - y) <= NUKE.radius + more;
    const fell = w.events.filter((e) => e.t === 'death' && e.killer === owner && ours(e)) as { owner: number }[];
    return { lost: fell.filter((e) => this.mine(e.owner)).length, hit: fell.length > 0 || w.structures.some((s) => s.lastHitTick === w.tick && ours(s, s.half)) };
  }

  /** What somebody of the team earned with a bunker, a Howitzer, a Builder, a turret or a crystal. As in the original, partners see each other's. */
  private showEarned(x: number, y: number, by: number, amount: number): void {
    if (by < 0 || amount <= 0 || !(this.replay?.eye === EVERYONE || this.world.allied(by, this.human)) || !this.isVisibleAt(x, y)) return;
    const { team, partner } = FEEDBACK.reward;
    const own = this.mine(by) || this.replay?.eye === EVERYONE;
    this.effects.text(x, y - team.lift, `+${amount}`, TEAM[by], team.size * (own ? 1 : partner), team.seconds, own ? '' : this.shortName(by));
  }

  /** What somebody who watches a match again hears of an event. False when that is all: nothing else is meant for them. */
  private toViewer(ev: World['events'][number]): boolean {
    switch (ev.t) {
      case 'eliminated':
        this.hud?.notice(`${named(ev.player)} is out`, 'big', { face: aboutPlayer(this, ev.player) });
        return false;
      case 'command': case 'share': case 'gift': case 'signal': case 'say': case 'error': case 'expert': case 'underAttack': case 'gameOver':
        return false;
      default:
        return true;
    }
  }

  private onEvent(ev: World['events'][number]): void {
    const fx = this.effects;
    const me = this.human;
    const my = (player: number) => player >= 0 && this.mine(player);
    if (this.replay && !this.toViewer(ev)) return;
    // true when the view draws this event itself; sounds, texts and notices still run
    const drawn = this.view.onSimEvent?.(ev, this) ?? false;
    if (!this.scenario && !this.replay) this.hud?.tips.onEvent(ev, this.world);
    switch (ev.t) {
      case 'death': {
        if (my(ev.owner) && ev.type === UT.Builder && ev.killer >= 0) this.hud?.notice('Your Builder died. A new one comes free in a few seconds', 'warn', { key: 'builderDied', face: aboutSoldier(this, UT.Builder, ev.owner), at: ev });
        const soldier = UNIT_STATS[ev.type].supply > 0;
        if (!soldier) this.showEarned(ev.x, ev.y - 0.6, ev.killer, ev.bounty);
        const paid = soldier && my(ev.killer) && ev.bounty > 0;
        const counted = paid && this.addNukeReward(ev.x, ev.y, ev.bounty);
        if (!this.isVisibleAt(ev.x, ev.y)) break;
        const col = TEAM_LIGHT[ev.owner];
        const big = ev.type === UT.Howitzer;
        if (this.view.animates?.(ev.type)) {
          // the models fall over and leave a body, so a few sparks are enough
          fx.burst(ev.x, ev.y, 9, 7, 0.42, 0.13, '#ffb56b');
          fx.burst(ev.x, ev.y, 4, 4, 0.5, 0.12, col);
        } else if (!drawn) {
          fx.burst(ev.x, ev.y, big ? 22 : 9, big ? 9 : 6, 0.55, big ? 0.45 : 0.3, col);
          fx.ring(ev.x, ev.y, 0.2, big ? 3 : 1.6, 0.35, col, 0.18);
        }
        if (paid && !counted) fx.text(ev.x, ev.y - FEEDBACK.reward.soldier.lift, `+${ev.bounty}`, FEEDBACK.reward.color, FEEDBACK.reward.soldier.size, FEEDBACK.reward.soldier.seconds);
        this.audio?.death(ev.type, this.spot(ev.x, ev.y));
        break;
      }
      case 'structDeath': {
        const col = TEAM_LIGHT[ev.owner];
        const seen = this.isVisibleAt(ev.x, ev.y);
        if (seen && !drawn) {
          fx.burst(ev.x, ev.y, 70, 16, 1.2, 0.6, col);
          fx.burst(ev.x, ev.y, 40, 10, 1.5, 0.5, '#ffb347');
          fx.flash(ev.x, ev.y, ev.size * 3.5, 0.6, '#ffd9a0');
          fx.ring(ev.x, ev.y, ev.size, ev.size * 4, 0.8, col, 0.5);
        }
        this.showEarned(ev.x, ev.y, ev.killer, ev.bounty);
        if (seen || (ev.killer >= 0 && this.world.allied(ev.killer, me))) this.memory.fell(ev.x, ev.y); // whoever brought it down was paid for it
        if (seen && this.onScreen(ev.x, ev.y)) fx.shake = Math.min(1, fx.shake + 0.6);
        // a falling bunker is heard from anywhere, quieter from far away. Other buildings only where the player can see
        if (ev.type === ST.Bunker) this.audio?.structDeath(true, this.spot(ev.x, ev.y, SPACE.farCollapse));
        else if (seen) this.audio?.structDeath(false, this.spot(ev.x, ev.y));
        // Nothing is written when a building falls, as in the original (Noah, 2026-12-25). The minimap, the tabs and the scores show it
        if (ev.type === ST.Bunker) {
          this.hud?.end.onFall(ev.x, ev.y, ev.owner);
          if (my(ev.owner) && ev.killer >= 0 && !this.replay) this.audio?.bunkerLost(); // not when its owner blew it up or canceled it
        }
        break;
      }
      case 'hit':
        if (!drawn && ev.instant && ev.splash <= 0) fx.shot(ev.owner, ev.type, ev.sx, ev.sy, ev.x, ev.y);
        // a Raider's charge going off at a building
        if (ev.type === UT.Raider && ev.struct && !ev.turret && this.isVisibleAt(ev.x, ev.y)) this.audio?.blast(this.spot(ev.x, ev.y), false);
        if (ev.splash > 0 && this.isVisibleAt(ev.x, ev.y)) {
          if (!drawn) {
            fx.burst(ev.x, ev.y, 10, 8, 0.4, 0.35, '#ffb347');
            fx.ring(ev.x, ev.y, 0.3, ev.splash, 0.3, '#ffcf87', 0.25);
          }
          this.audio?.blast(this.spot(ev.x, ev.y), ev.arc);
        } else if (!drawn && this.cam.zoom > 9 && this.isVisibleAt(ev.x, ev.y) && Math.random() < 0.5) {
          fx.particle(ev.x, ev.y, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, 0.15, 0.25, '#fff4d6');
        }
        break;
      case 'shot':
        if (this.onScreen(ev.x, ev.y) && this.isVisibleAt(ev.x, ev.y)) {
          const u = this.world.units[ev.unit]; // none for a sentry turret
          const throwing = ev.type === UT.Raider && u?.targetIsStruct; // silent until the charge goes off
          if (!throwing) this.audio?.shot(ev.type, this.spot(ev.x, ev.y), { turret: !u, deployed: ev.type === UT.Howitzer && u?.siege >= 1 });
          // muzzle flash; only the GPU renderer draws flashes cheaply enough for every shot
          // animated models draw their own at the muzzle
          if (this.view.name === 'three' && !drawn && !this.view.animates?.(ev.type)) fx.flash(ev.x, ev.y, ev.type === UT.Howitzer ? 2.2 : 0.9, 0.09, TEAM_LIGHT[ev.owner]);
        }
        break;
      case 'crystal':
        this.showEarned(ev.x, ev.y - 0.5, ev.owner, ev.value);
        if (my(ev.owner)) this.audio?.pickup();
        if (this.isVisibleAt(ev.x, ev.y)) fx.burst(ev.x, ev.y, 14, 6, 0.6, 0.3, '#e3d1ff');
        break;
      case 'built':
        if (my(ev.owner)) {
          // who sees it finish needs no message
          const s = this.structAt(ev.owner, ev.x, ev.y);
          if (s && !this.inView(ev.x, ev.y)) this.hud?.notice(`${called(s)} complete`, 'good', { face: aboutStructure(s), at: ev });
          this.audio?.built();
          fx.ring(ev.x, ev.y, 1, 6, 0.6, TEAM[ev.owner], 0.3);
        }
        break;
      case 'structOrder':
        if (my(ev.owner) && ev.done) {
          const s = this.world.structures[ev.id];
          this.hud?.notice({ elite: `Elite ${called(s)} ready`, retire: `${called(s)} retired. Your army has room for 5 more`, unretire: `${called(s)} back in service`, depot: 'Supply cache expanded. Your army has room for 5 more' }[ev.order], 'good', { face: aboutStructure(s), at: s });
          if (ev.order === 'elite') this.audio?.elite();
          else this.audio?.built();
          if (ev.order !== 'retire') fx.flourish(s.x, s.y, TEAM_LIGHT[ev.owner]);
        }
        break;
      case 'stim':
        if (my(ev.owner)) {
          fx.ring(ev.x, ev.y, 1, 6, 0.4, '#ff8a6a', 0.3);
          this.audio?.stim();
        }
        break;
      case 'expert':
        if (my(ev.owner)) this.hud?.notice(`${ev.help ? 'You are behind' : 'Expert rules are on'}. Elite and Cache no longer need 2 bunkers`, 'good', { face: sign('unlock', '#c3ccd6') });
        break;
      case 'nukeBought':
        if (my(ev.owner)) {
          this.hud?.notice(`Nuke on its way. Ready in ${NUKE.armTime} seconds`, 'good', { face: aboutNuke(ev.owner) });
          this.audio?.order();
        }
        break;
      case 'nukeReady':
        if (my(ev.owner)) {
          this.hud?.notice('Nuke ready. Press {builder} {nuke}', 'good', { face: aboutNuke(ev.owner) });
          this.audio?.nukeReady();
        }
        break;
      case 'upgrade':
        if (my(ev.owner)) {
          this.audio?.upgrade();
          if (!this.replay) this.hud?.onUpgrade(ev.id, ev.level);
          for (const s of this.world.structures) if (s.alive && s.built && s.owner === ev.owner && s.type === ST.Bunker) fx.flourish(s.x, s.y, TEAM_LIGHT[ev.owner]);
        }
        break;
      case 'underAttack':
        if (this.world.allied(ev.owner, me)) {
          const mine = my(ev.owner);
          const hit = this.structAt(ev.owner, ev.x, ev.y);
          // a partner's trouble stands in their line at the top left
          if (mine && hit && !this.inView(ev.x, ev.y)) this.hud?.notice(`Your ${called(hit)} is under attack`, 'warn', { face: aboutStructure(hit), at: hit });
          this.pings.push({ x: ev.x, y: ev.y, age: 0, color: mine ? DANGER : TEAM[ev.owner] });
          this.audio?.underAttack(mine);
        }
        break;
      case 'command': {
        if (ev.player === me || !this.world.allied(ev.player, me)) break;
        const name = named(ev.player);
        const { players } = this.world;
        this.clearSelection();
        if (ev.by === me) {
          const both = players[me].alive;
          const now = both ? 'You command both armies now. Their minerals are yours too' : `You command ${name}'s army now`;
          this.hud?.notice(players[ev.player].isAI ? now : `${name} left. Their army ${both ? 'and minerals are' : 'is'} yours now`, 'big', { face: aboutPlayer(this, ev.player) });
          this.audio?.command();
          if (!players[me].alive) this.selectArmy(); // it is the only one now, and this shows it
          this.hud?.onCommand();
        } else this.hud?.notice(`${name}'s army has its own commander again`, 'good', { face: aboutPlayer(this, ev.player) });
        break;
      }
      case 'share':
        if (ev.player === me) this.hud?.notice(ev.on ? `${named(this.sharePartner)} can command your army too now` : 'Only you command your army again', 'good', { face: aboutPlayer(this, this.sharePartner) });
        else if (this.world.allied(ev.player, me)) this.hud?.notice(`${named(ev.player)} ${ev.on ? 'shares control. You can command their army too' : 'no longer shares control'}`, 'good', { face: aboutPlayer(this, ev.player) });
        this.hud?.sharingChanged();
        break;
      case 'gift':
        if (ev.to === me || ev.from === me) this.audio?.gift();
        if (ev.to === me) this.hud?.notice(`${named(ev.from)} sent you ${ev.amount} minerals`, 'good', { face: aboutPlayer(this, ev.from) });
        else if (ev.from === me) this.hud?.notice(`Sent ${ev.amount} minerals to ${named(ev.to)}`, 'good', { face: aboutPlayer(this, ev.to) });
        break;
      case 'signal': {
        if (!this.world.allied(ev.from, me) || this.hud?.lobby.mutes(ev.from)) break;
        // the match ties only "attack" and "defend" to a building, but no pin may lie on a roof, whatever it says
        const s = this.world.structures[ev.struct] ?? structureAt(this, ev.x, ev.y);
        this.signals.add(s ? { ...ev, x: s.x, y: s.y } : ev, me, s && { owner: s.owner, type: s.type, half: s.half, top: s.look * this.cam.ky + this.view.roofRise(s) });
        this.audio?.signal(ev.kind);
        break;
      }
      case 'say': {
        if (!this.world.allied(ev.from, me)) break;
        const text = this.signals.say(ev.from, ev.line, me);
        if (text) this.hud?.notice(`${named(ev.from)}: ${text}`, 'info', { key: `say${ev.line}`, face: aboutPlayer(this, ev.from) });
        break;
      }
      case 'eliminated': {
        const partner = ev.player !== me && this.world.allied(ev.player, me);
        if (ev.player !== me) {
          const left = this.world.players.filter((p) => p.alive && !this.world.allied(p.id, me));
          const then = partner ? (ev.shared > 0 ? `. You get ${ev.shared} minerals` : '') : left.length === 1 ? `. Only ${named(left[0].id)} is left` : left.length ? `. ${left.length} enemies left` : '';
          this.hud?.notice(`${named(ev.player)} has been eliminated${then}`, partner ? 'bad' : 'big', { face: aboutPlayer(this, ev.player) });
          if (my(ev.player) && this.fallen) this.hud?.onFall();
        } else if (!this.fallen) {
          this.hud?.notice('Your own bunkers are gone. You still command the army of your partner', 'bad', { face: aboutPlayer(this, me) });
        } else this.hud?.onFall();
        this.audio?.eliminated(this.world.allied(ev.player, me));
        break;
      }
      case 'nukeLaunch':
        if (NUKE.warning <= 0) break; // the blast itself is the news
        this.hud?.notice(my(ev.owner) ? 'Nuke launched' : 'Nuke incoming!', my(ev.owner) ? 'info' : 'bad', { face: aboutNuke(ev.owner) });
        this.pings.push({ x: ev.x, y: ev.y, age: 0, color: DANGER });
        this.audio?.underAttack(true);
        break;
      case 'nukeBlast':
        if (!drawn) {
          fx.flash(ev.x, ev.y, NUKE.radius * 1.2, 0.9, '#fff1c9');
          fx.ring(ev.x, ev.y, 1, NUKE.radius, 0.6, TEAM_LIGHT[ev.owner], 1.0);
          fx.burns.push({ x: ev.x, y: ev.y, r: NUKE.radius, t: 0, dur: FX.nuke.seconds });
          fx.burst(ev.x, ev.y, 160, 28, 1.6, 0.7, '#ffcf87');
          fx.burst(ev.x, ev.y, 80, 18, 2.2, 0.9, '#ff6a3a');
        }
        if (this.onScreen(ev.x, ev.y)) fx.shake = Math.max(fx.shake, 1);
        if (this.replay || this.world.allied(ev.owner, me)) {
          const whose = my(ev.owner) ? 'Your' : `${named(ev.owner)}'s`;
          this.hud?.notice(`${whose} nuke hit. ${ev.kills} ${ev.kills === 1 ? 'kill' : 'kills'}, +${ev.minerals} minerals`, 'good', { face: aboutNuke(ev.owner), at: ev });
        } else {
          const { lost, hit } = this.hurtBy(ev);
          this.hud?.notice(`${named(ev.owner)} used a nuke!${lost ? ` You lost ${lost} ${lost === 1 ? 'soldier' : 'soldiers'}` : ''}`, hit ? 'bad' : 'big', { face: aboutNuke(ev.owner), at: ev });
        }
        if (my(ev.owner)) this.nukeRewards.push({ x: ev.x, y: ev.y, sum: 0, label: null });
        else this.pings.push({ x: ev.x, y: ev.y, age: 0, color: this.world.allied(ev.owner, me) ? TEAM[ev.owner] : DANGER });
        this.audio?.nukeBlast(this.onScreen(ev.x, ev.y));
        break;
      case 'gameOver':
        this.hud?.showEnd(ev.winner);
        break;
      case 'siege':
        if (this.onScreen(ev.x, ev.y) && this.isVisibleAt(ev.x, ev.y)) this.audio?.transform(ev.deploy, this.spot(ev.x, ev.y));
        break;
      case 'spawn':
        if (my(ev.owner) && ev.type === UT.Howitzer && !this.toldDeploy) {
          this.toldDeploy = true;
          this.hud?.notice('Howitzer ready, already deployed. {deploy} packs it up, so it can drive', 'good', { face: aboutSoldier(this, UT.Howitzer, ev.owner), at: ev });
        }
        break;
      case 'error':
        if (my(ev.owner)) {
          this.hud?.answer(ev.msg);
          this.audio?.error();
        }
        break;
    }
  }

  /** True while somebody with their own army is on the human's side to see a signal. */
  get canSignal(): boolean {
    const w = this.world;
    return !this.replay && (!this.scenario || !!this.scenario.signals) && w.players.some((p) => p.alive && w.allied(p.id, this.human) && !this.mine(p.id));
  }

  /** What a signal on this spot most likely means: attack what is hostile there, defend what belongs to the team. */
  signalFor(x: number, y: number): SignalKind {
    const w = this.world;
    const s = this.signalTarget(x, y);
    const foe = w.findEnemyUnit(this.human, x, y, SIGNAL.foe);
    if (foe >= 0 && this.unitVisible(foe) && !(s && w.distToStruct(s, x, y) <= 0)) return 'attack';
    return !s ? 'look' : w.allied(s.owner, this.human) ? 'defend' : 'attack';
  }

  /** The building a signal on this spot is about. The match only knows of those that the player's side has seen, and not of what they remember. */
  private signalTarget(x: number, y: number): Structure | null {
    return this.world.signalTarget(this.human, x, y) ?? structureAt(this, x, y);
  }

  /** Points the partner at a spot. */
  signal(kind: SignalKind | 'auto', x: number, y: number): void {
    this.act({ t: 'signal', player: this.human, kind: kind === 'auto' ? this.signalFor(x, y) : kind, x, y });
    this.action('signal');
  }

  /** What a player is to the human. Nobody is anything to someone who watches a replay. */
  sideOf(i: number): string {
    return this.replay || this.mine(i) ? '' : this.world.allied(i, this.human) ? 'your partner' : 'enemy';
  }

  playerName(i: number): string {
    return this.hud?.playerName(i) ?? `Player ${i + 1}`;
  }

  /** For a narrow place: "Voyager" for "Electric Voyager". */
  shortName(i: number): string {
    return shortName(this.playerName(i));
  }

  onScreen(x: number, y: number): boolean {
    const b = this.cam.bounds(2);
    return x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
  }

  /** The player sees this place: it does not lie behind the console either. */
  inView(x: number, y: number): boolean {
    const b = this.cam.visible();
    return x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
  }

  /** Where the player hears something at this place from, or null when it is off screen and `far` is 0. */
  spot(x: number, y: number, far = 0): Spot {
    const cam = this.cam;
    const dx = Math.max(-1, Math.min(1, (cam.sx(x) / cam.w) * 2 - 1));
    if (!this.onScreen(x, y)) return far > 0 ? { pan: dx * SPACE.pan, level: far } : null;
    const dy = (cam.sy(y) / cam.h) * 2 - 1;
    const zoom = Math.min(SPACE.zoomMax, Math.max(SPACE.zoomMin, (cam.zoom / cam.startZoom) ** SPACE.zoomPower));
    return { pan: dx * SPACE.pan, level: zoom * (1 - (1 - SPACE.edge) * Math.min(1, Math.hypot(dx, dy))) };
  }

  // ------------------------------------------------------------------ visibility (fog hooks)

  /** Once the human's whole team is out or the match is decided (or with ?nofog) the whole map is revealed. The opening shows all of it too. */
  get revealAll(): boolean {
    if (this.replay?.eye === EVERYONE) return true;
    return this.noFog || this.stage !== null || !!this.intro?.reveals || this.teamOut || this.world.winner >= 0;
  }

  /** The world is only something to look at: behind the menu, in the opening of a match and at its end. No health bars and no marks then. */
  get scenic(): boolean {
    return this.stage !== null || !!this.intro?.showing || !!this.hud?.end?.isOpen;
  }

  /** True when neither the human nor a partner is left. */
  get teamOut(): boolean {
    return !this.world.players.some((p) => p.alive && this.world.allied(p.id, this.human));
  }
  noFog = new URLSearchParams(location.search).has('nofog');

  isVisibleAt(x: number, y: number): boolean {
    return this.revealAll || this.world.fog.isVisible(this.human, x, y);
  }

  unitVisible = (id: number): boolean => {
    const u = this.world.units[id];
    if (this.revealAll) return true;
    return this.world.unitVisibleTo(this.human, u);
  };

  /** Soldiers inside a bunker are out of sight, their owner's too. */
  unitDrawn = (id: number): boolean => this.world.units[id].inside < 0 && this.unitVisible(id);

  unitSensorOnly = (id: number): boolean => {
    const u = this.world.units[id];
    if (this.world.allied(u.owner, this.human) || this.revealAll) return false;
    return !this.world.fog.isVisible(this.human, u.x, u.y);
  };

  /** What the player knows about buildings out of sight. Another match, or other eyes on a replay, starts a new one. */
  private get memory(): Memory {
    const { world, human } = this;
    if (this.known?.world !== world || this.known.viewer !== human) this.known = new Memory(world, human, !this.scenario);
    return this.known;
  }
  private known: Memory | null = null;

  /** 0 hidden, 1 visible now, 2 remembered: seen earlier, or somebody's first bunker. */
  structVisibility = (sid: number): 0 | 1 | 2 => {
    if (this.revealAll || this.world.structVisibilityFor(this.human, this.world.structures[sid]) === 1) return 1;
    return this.memory.of(sid) ? 2 : 0;
  };

  /** Every building on the player's map: the real one while it is in sight, or else a copy of how it looked when they last saw it. */
  *buildings(): Generator<Structure> {
    const memory = this.revealAll ? null : this.memory;
    for (const s of this.world.structures) {
      const then = memory?.of(s.id);
      if (!s.alive && !then) continue;
      if (memory && this.world.structVisibilityFor(this.human, s) !== 1) {
        if (then) yield then;
      } else if (s.alive) yield s;
    }
  }

  /** Whether this is only how the player remembers a building. */
  isMemory(s: Structure): boolean {
    return this.world.structures[s.id] !== s;
  }

  /** Whether the player sees this well enough to judge it: not only as a signal from a sensor tower, and not from memory. */
  inSight(thing: Unit | Structure): boolean {
    if (!thing.alive) return false;
    return 'look' in thing ? this.structVisibility(thing.id) === 1 : this.unitDrawn(thing.id) && !this.unitSensorOnly(thing.id);
  }

  // ------------------------------------------------------------------ selection

  /** How something is marked on the board: selected, looked at, or softly, because the next click would hit it. */
  markOf(thing: Unit | Structure): Mark | null {
    if (this.scenic) return null;
    const building = 'look' in thing;
    if ((building ? this.selStructs : this.selection).has(thing.id)) return MARKS.firm.go;
    if (thing === this.looked) return MARKS.firm[this.world.allied(thing.owner, this.human) ? 'go' : 'attack'];
    return (building ? this.pointed.structs : this.pointed.units).has(thing.id) ? MARKS.soft[this.pointed.kind] : null;
  }

  /** Selects what the box touches. A box around nothing changes nothing, as in StarCraft II. */
  selectBox(box: Box, add: boolean): void {
    const { units, structs } = inBox(this, box);
    if (!units.length && !structs.length) return;
    if (!add) this.clearSelection();
    this.select(units, structs);
    if (units.length) this.action('box');
  }

  /**
   * Left-click on something of the player's, or of a partner who shares control. With `add` it joins the selection, or leaves it. `wide` takes everything of
   * its kind in view. `again` is the second click of a double-click, whose first one is already done. False when there is
   * nothing here: a click on the ground keeps the selection, as in StarCraft II.
   */
  selectAt(x: number, y: number, add: boolean, wide: boolean, again = false): boolean {
    const w = this.world;
    const unit = ownUnitAt(this, x, y);
    const s = unit ? null : ownStructureAt(this, x, y);
    if (!unit && !s) return false;
    const all: Set<number> = unit ? this.selection : this.selStructs;
    const { id } = (unit ?? s)!;
    const leave = add && all.has(id) !== again;
    if (!add) this.clearSelection();
    let ids = [id];
    const { owner } = (unit ?? s)!;
    const same = (o: number) => o === owner || (this.mine(o) && this.mine(owner));
    if (wide && unit) {
      const b = this.cam.visible();
      ids = w.units.filter((u) => u.alive && u.inside < 0 && same(u.owner) && u.type === unit.type &&
        u.x > b.x0 && u.x < b.x1 && u.y > b.y0 && u.y < b.y1).map((u) => u.id);
    } else if (wide) ids = w.structures.filter((t) => t.alive && same(t.owner) && t.type === s!.type).map((t) => t.id);
    if (leave) {
      for (const i of ids) all.delete(i);
      this.audio?.select();
      this.hud?.onSelectionChange();
    } else this.select(unit ? ids : [], unit ? [] : ids);
    if (wide && s?.type === ST.Bunker) this.action('bunkers');
    return true;
  }

  /**
   * Left-click on something the player cannot command: the console shows its numbers, as in StarCraft II. There it takes
   * the place of the selection; here the selection stays, because new players would lose their army that way in a fight.
   */
  lookAt(x: number, y: number): void {
    this.looked = otherAt(this, x, y);
    if (!this.looked) return;
    this.audio?.select();
    this.hud?.onSelectionChange();
  }

  /** The one looked at fell or went out of sight. In a fight that takes a second or two, too short to read anything, so the closest of its kind takes over. */
  private nextLike(gone: Unit | Structure): Unit | null {
    if ('look' in gone) return null;
    const far = (u: Unit) => Math.hypot(u.x - gone.x, u.y - gone.y);
    return this.world.units.filter((u) => u.owner === gone.owner && u.type === gone.type && u.elite === gone.elite && far(u) < CONTROLS.lookOn && this.inSight(u))
      .sort((a, b) => far(a) - far(b))[0] ?? null;
  }

  /** Adds to the selection. Soldiers and buildings are never selected together. */
  private select(units: readonly number[], structs: readonly number[]): void {
    this.looked = null;
    (units.length ? this.selStructs : this.selection).clear();
    for (const id of units) this.selection.add(id);
    for (const id of structs) this.selStructs.add(id);
    this.audio?.select();
    this.hud?.onSelectionChange();
  }

  /** A click on a kind of soldier or a building in the console: only that stays selected, or with `out` it is taken out. */
  narrow(to: { type: UnitType } | { struct: number }, out: boolean): void {
    this.input.setMode({ kind: 'normal' });
    if ('type' in to) for (const id of this.selection) if ((this.world.units[id].type === to.type) === out) this.selection.delete(id);
    if ('struct' in to) for (const id of this.selStructs) if ((id === to.struct) === out) this.selStructs.delete(id);
    this.subgroup = null;
    this.audio?.select();
    this.hud?.onSelectionChange();
  }

  clearSelection(): void {
    this.input.setMode({ kind: 'normal' }); // an order that waits for its target belongs to who was selected
    this.selection.clear();
    this.selStructs.clear();
    this.looked = null;
    this.subgroup = null;
    this.hud?.onSelectionChange();
  }

  selectArmy(): boolean {
    return this.pick('army', this.ownUnits((u) => u.type !== UT.Builder && u.type !== UT.Howitzer), [], 'No soldiers right now. Your bunkers make new ones');
  }

  selectHowitzers(): boolean {
    return this.pick('howitzers', this.ownUnits((u) => u.type === UT.Howitzer), [], 'You have no Howitzer. An elite bunker lets your Builder make one');
  }

  selectBunkers(): boolean {
    return this.pick('bunkers', [], this.world.structures.filter((s) => s.alive && this.mine(s.owner) && s.type === ST.Bunker).map((s) => s.id), 'You have no bunker');
  }

  selectBuilders(): boolean {
    return this.pick('builder', this.ownUnits((u) => u.type === UT.Builder), [], 'Your Builder is dead. A new one is on its way');
  }

  /** One of the groups on 6 to 0. */
  selectOwn(id: string): boolean {
    const { units, structs } = this.groups.get(id)!;
    return this.pick('own', this.ownUnits((u) => units.has(u.id)), [...structs], units.size ? 'Everyone in this group is inside a bunker' : `This group is empty. {Ctrl} + {${id}} puts what you have selected into it`);
  }

  private ownUnits(ok: (u: Unit) => boolean): number[] {
    return this.world.units.filter((u) => u.alive && u.inside < 0 && this.mine(u.owner) && ok(u)).map((u) => u.id);
  }

  /** Selects a group. An empty one keeps the selection, as in StarCraft II, and says why nothing happened. */
  private pick(name: string, units: number[], structs: number[], nobody: string): boolean {
    if (units.length || structs.length) {
      this.clearSelection();
      this.select(units, structs);
      this.action(name);
      return true;
    }
    if (!this.fallen) {
      this.hint(nobody);
      this.audio?.error();
    }
    return false;
  }

  /** Makes the selection one of the player's own groups, or adds it to one. */
  keepAs(id: string, add: boolean): void {
    const now = { units: this.selection, structs: this.selStructs };
    const say = (msg: string) => {
      this.hud?.answer(msg);
      this.audio?.error();
    };
    if (!now.units.size && !now.structs.size) return say(`Select something first. {Ctrl} + {${id}} then makes it a group`);
    if (!add) this.groups.set(id, now);
    else if (!this.groups.add(id, now)) return say(`Soldiers and buildings cannot share a group. {Ctrl} + {${id}} replaces this one`);
    this.audio?.select();
    this.hud?.groupKept(id);
  }

  /** Tab: the next kind of unit in the selection, then all of them again. With Shift the other way round. False when there is nothing to step through. */
  nextSubgroup(back = false): boolean {
    const types = [null, ...[...new Set([...this.selection].map((id) => this.world.units[id].type))].sort((a, b) => b - a)];
    if (types.length < 3) return false;
    this.input.setMode({ kind: 'normal' });
    const at = Math.max(0, types.indexOf(this.subgroup));
    this.subgroup = types[(at + (back ? types.length - 1 : 1)) % types.length];
    this.hud?.onSelectionChange();
    return true;
  }

  selectionHasArmy(): boolean {
    for (const id of this.selection) if (this.world.units[id].type !== UT.Builder) return true;
    return false;
  }

  selectionHasBuilder(): boolean {
    for (const id of this.selection) if (this.world.units[id].type === UT.Builder) return true;
    return false;
  }

  selectedBuilders(): number[] {
    return [...this.selection].filter((id) => this.world.units[id].type === UT.Builder);
  }

  selectedArmy(): number[] {
    return [...this.selection].filter((id) => this.world.units[id].type !== UT.Builder);
  }

  /** Shows where the selection is, or the player's bunkers. */
  centerOnSelection(step = 0): void {
    const w = this.world;
    if (this.selection.size) this.showThe([...this.selection].map((id) => w.units[id]), step);
    else if (this.selStructs.size) this.showThe([...this.selStructs].map((id) => w.structures[id]), step);
    else this.showBunkers(step);
  }

  /** StarCraft II's key for looking after the base: whoever is selected stays selected. */
  showBunkers(step = 0): void {
    this.showThe(this.world.structures.filter((s) => s.alive && this.mine(s.owner) && s.type === ST.Bunker), step);
  }

  /** The camera goes to the place with most of these, and further on to the `step`-th after that. */
  private showThe(things: Array<Unit | Structure>, step: number): void {
    const seen = this.cam.visible();
    const reach = Math.min(seen.x1 - seen.x0, seen.y1 - seen.y0) / 2;
    const all = places(things, reach, this.world.tick);
    if (!all.length) return;
    const { x, y } = toFight(this.world, things, all[step % all.length], reach);
    this.cam.look(x, y);
  }

  // ------------------------------------------------------------------ commands

  /** Right-click: move, attack, rally, or builder action depending on selection and target. */
  commandSmart(x: number, y: number, fromMinimap: boolean, queue = false): void {
    const army = this.selectedArmy();
    const builders = this.selectedBuilders();
    if (!army.length && !builders.length) return this.commandRally(x, y, fromMinimap, queue);
    // soldiers only go into bunkers of their own player
    const own = fromMinimap ? null : structureAt(this, x, y, (s) => s.built && s.type === ST.Bunker && army.some((id) => this.world.units[id].owner === s.owner));
    if (army.length && own) {
      this.act({ t: 'garrison', player: this.human, units: army, bunker: own.id, queue });
      this.effects.marker(own, 'go', own.look);
      this.action('garrison');
      this.audio?.order();
    } else if (army.length) {
      if (fromMinimap || !this.attackThing(army, x, y, CONTROLS.reach.near, queue)) {
        this.act({ t: 'move', player: this.human, units: army, x, y, attack: false, queue });
        this.effects.marker({ x, y }, 'go');
        this.action('move');
      }
      this.audio?.order();
    }
    if (builders.length) {
      this.builderSmart(builders, x, y, queue);
      if (!army.length) this.effects.marker({ x, y }, 'go');
    }
  }

  /** Orders an attack on the enemy at this place. False when there is none. */
  private attackThing(army: number[], x: number, y: number, reach: Reach, queue: boolean): boolean {
    const u = enemyUnitAt(this, x, y, reach);
    const s = u ? null : enemyStructureAt(this, x, y);
    const target = u ?? s;
    if (!target) return false;
    // a building may have fallen since the player last saw it. Then they go there and fight whoever they meet
    if (s && !this.world.structures[s.id].alive) this.act({ t: 'move', player: this.human, units: army, x: s.x, y: s.y, attack: true, queue });
    else this.act({ t: 'attack', player: this.human, units: army, target: target.id, isStruct: !u, queue });
    this.effects.marker(target, 'attack', u ? u.radius : s!.look);
    if (s) this.focusFire(s);
    return true;
  }

  /** Builder right-click behaviour (repair / resume construction / move). */
  builderSmart(builders: number[], x: number, y: number, queue = false): void {
    const gun = repairableGunAt(this, x, y);
    const s = repairableAt(this, x, y);
    if (gun) {
      for (const b of builders) this.act({ t: 'repairUnit', player: this.human, builder: b, unit: gun.id, queue });
    } else if (s) {
      for (const b of builders) this.act({ t: 'repair', player: this.human, builder: b, struct: s.id, queue });
      this.action('repair');
    } else {
      if (!queue) this.hint(this.dropped(builders));
      this.act({ t: 'move', player: this.human, units: builders, x, y, attack: false, queue });
    }
    this.audio?.order();
  }

  /** What a new order takes these Builders off, in words. New players do that by accident, so it also says how to go on, or how to have both. */
  private dropped(builders: number[], another = false): string {
    const left = builders.map((id) => this.world.units[id]).find((u) => u.type === UT.Builder && u.order === Order.Build && u.buildSite >= 0);
    if (left) return `The ${STRUCT_STATS[left.buildType].name} is not finished. Right-click it to go on. {Shift} + click plans something for afterwards`;
    return another ? 'It builds only this one now. {Shift} + click builds one after the other' : '';
  }

  private hint(msg: string): void {
    if (msg) this.hud?.answer(msg, 'info');
  }

  /** Move + left-click: everyone selected goes exactly there, whatever stands on that spot. */
  commandMove(x: number, y: number, queue = false): void {
    const units = [...this.selection];
    if (!units.length) return;
    if (!queue) this.hint(this.dropped(units));
    this.act({ t: 'move', player: this.human, units, x, y, attack: false, queue });
    this.effects.marker({ x, y }, 'go');
    this.audio?.order();
    this.action('move');
  }

  /** Where the selected bunkers send their new soldiers, or whom those follow. */
  commandRally(x: number, y: number, fromMinimap: boolean, queue = false): void {
    const bunkers = this.selectedBunkers();
    if (!bunkers.length) return;
    const u = fromMinimap ? null : leaderAt(this, x, y);
    this.act({ t: 'rally', player: this.human, x: u?.x ?? x, y: u?.y ?? y, unit: u?.id, bunkers, queue });
    this.effects.marker(u ?? { x, y }, 'go', u?.radius);
    this.audio?.order();
    this.action('rally');
  }

  /** Repair + left-click on a building. */
  commandRepair(x: number, y: number, queue = false): boolean {
    const gun = repairableGunAt(this, x, y);
    const s = repairableAt(this, x, y);
    if (!s && !gun) {
      this.hud?.answer('Click a damaged or unfinished building, or a damaged Howitzer');
      this.audio?.error();
      return false;
    }
    this.builderSmart(this.selectedBuilders(), x, y, queue);
    if (gun) this.effects.marker(gun, 'go', gun.radius);
    else if (s) this.effects.marker(s, 'go', s.look);
    return true;
  }

  commandPatrol(x: number, y: number, queue = false): void {
    const army = this.selectedArmy();
    if (!army.length) return;
    this.act({ t: 'patrol', player: this.human, units: army, x, y, queue });
    this.effects.marker({ x, y }, 'attack');
    this.audio?.order();
    this.action('patrol');
  }

  /** Load: sends the clicked soldier into the nearest selected bunker with room. */
  commandLoad(x: number, y: number): boolean {
    const w = this.world;
    const pick = loadableAt(this, x, y);
    const cap = w.garrisonCapacity(this.focus);
    const bunker = this.selectedBunkers().map((id) => w.structures[id]).filter((s) => s.built && w.garrisonOf(s).length < cap)
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    if (!pick || !bunker) {
      this.hud?.answer(bunker ? 'Click one of your soldiers' : 'No room inside');
      this.audio?.error();
      return false;
    }
    this.act({ t: 'garrison', player: this.human, units: [pick.id], bunker: bunker.id });
    this.effects.marker({ x, y }, 'go');
    this.audio?.order();
    this.action('garrison');
    return true;
  }

  commandAttackMove(x: number, y: number, queue = false): void {
    const army = this.selectedArmy();
    if (!army.length) return;
    this.act({ t: 'move', player: this.human, units: army, x, y, attack: true, queue });
    this.effects.marker({ x, y }, 'attack');
    this.audio?.order(true);
    this.action('attack');
  }

  /** A + left click: attack a clicked enemy directly, otherwise attack-move to the point. */
  commandAttackClick(x: number, y: number, queue = false): void {
    const army = this.selectedArmy();
    if (!army.length) return;
    if (this.attackThing(army, x, y, CONTROLS.reach.exact, queue)) {
      this.audio?.order();
      this.action('attack');
      return;
    }
    this.commandAttackMove(x, y, queue);
  }

  /** The army was told to shoot one building. With enemy soldiers around that is rarely what a new player wants. */
  private focusFire(s: { x: number; y: number }): void {
    const w = this.world;
    if (w.units.some((u) => u.alive && u.type !== UT.Builder && !w.allied(u.owner, this.human) && Math.hypot(u.x - s.x, u.y - s.y) < TIPS.dangerRadius && this.unitVisible(u.id))) this.action('focus');
  }

  /** Stop, or stand still with `hold`. */
  commandStop(hold = false, queue = false): void {
    const ids = [...this.selection];
    if (!ids.length) return;
    this.act({ t: 'stop', player: this.human, units: ids, hold, queue });
    this.audio?.order();
  }

  selectedHowitzers(): number[] {
    return [...this.selection].filter((id) => this.world.units[id].type === UT.Howitzer);
  }

  /** True when the next Deploy press should deploy: any selected Howitzer is packed or packing, or Shift plans it for later. */
  deployNext(): boolean {
    return this.input.shift || this.selectedHowitzers().some((id) => this.world.units[id].siegeGoal === 0);
  }

  /** D: deploys the selected Howitzers, or packs them up when all of them are already deployed. */
  commandDeploy(): void {
    const units = this.selectedHowitzers();
    if (!units.length) return;
    this.act({ t: 'deploy', player: this.human, units, on: this.deployNext(), queue: this.input.shift });
    this.audio?.order();
    this.action('deploy');
  }

  /** Selected Troopers and Brutes that can take stim right now. */
  stimmable(): number[] {
    return this.selectedArmy().filter((id) => this.world.canStim(this.world.units[id]));
  }

  commandStim(): void {
    const units = this.stimmable();
    if (!units.length) return;
    this.act({ t: 'stim', player: this.human, units });
    this.action('stim');
  }

  selectedBunkers(): number[] {
    return [...this.selStructs].filter((id) => this.world.structures[id].type === ST.Bunker);
  }

  commandUnload(): void {
    const bunkers = this.selectedBunkers();
    if (!bunkers.length) return;
    this.act({ t: 'unload', player: this.human, bunkers });
    this.audio?.order();
  }

  /** The builder that would call a nuke at (x, y): the nearest one, like the simulation picks. -1 when there is none. */
  nukeCaller(x: number, y: number): number {
    const w = this.world;
    const armed = this.commanded.filter((p) => w.players[p].nukes > 0);
    let best = -1;
    let bestD = Infinity;
    for (const u of w.units) {
      if (!u.alive || u.type !== UT.Builder || !(armed.length ? armed.includes(u.owner) : this.mine(u.owner))) continue;
      const d = Math.hypot(u.x - x, u.y - y);
      if (d < bestD) {
        bestD = d;
        best = u.id;
      }
    }
    return best;
  }

  /**
   * Which of the selected Builders takes a building here: one that can start at once, or else the one with the least to
   * drop. With Shift nobody drops anything, so it is the one with the fewest jobs. The nearest of several.
   */
  private builderFor(struct: StructType, x: number, y: number, queue: boolean): Unit | undefined {
    const w = this.world;
    const wait = (u: Unit): number => {
      if (struct === ST.Turret && u.turretReady > w.tick) return Infinity;
      if (queue) return w.jobs(u);
      return !w.jobs(u) ? 0 : u.order !== Order.Build ? 1 : u.buildSite < 0 ? 2 : 3;
    };
    const far = (u: Unit): number => {
      const from = (queue && route(this, u).at(-1)) || u;
      return Math.hypot(from.x - x, from.y - y);
    };
    return this.selectedBuilders().map((id) => w.units[id]).sort((a, b) => wait(a) - wait(b) || far(a) - far(b))[0];
  }

  /** Buildings that Builders of the player have been told to build and have not begun. */
  planned(): Array<{ type: StructType; x: number; y: number; owner: number }> {
    return this.world.units.filter((u) => u.alive && u.type === UT.Builder && this.mine(u.owner))
      .flatMap((u) => this.world.plannedBy(u).map(({ type, x, y }) => ({ type, x, y, owner: u.owner })));
  }

  /** Builders of the player on their way to call a nuke. It will hit the spot at their `anchorX` and `anchorY`. */
  nukesCalled(): Unit[] {
    return this.world.units.filter((u) => u.alive && u.type === UT.Builder && u.order === Order.Nuke && this.mine(u.owner));
  }

  /** The building that a click with the mouse at (x, y) would place: where, by whom, and why not, if it cannot stand there. */
  placement(struct: StructType, x: number, y: number, queue = this.input.shift): Place & { builder: Unit | undefined } {
    const builder = this.builderFor(struct, x, y, queue);
    return { ...settle(this.world, this.focus, struct, x, y, queue ? undefined : builder), builder };
  }

  commandBuild(struct: StructType, mx: number, my: number, queue = false): boolean {
    const w = this.world;
    const { x, y, builder, err: why } = this.placement(struct, mx, my, queue);
    if (!builder) return false;
    // online the answer takes a moment, so say at once when it cannot work
    const err = w.buildError(builder.owner, builder.id, struct, x, y, queue);
    if (err && err === why) this.effects.refused = 0; // it stands at the mouse already
    else if (err) this.hud?.answer(err);
    const hint = queue ? '' : this.dropped([builder.id], w.plannedBy(builder).length > 0);
    const ok = !err && this.act({ t: 'build', player: this.human, builder: builder.id, struct, x, y, queue });
    if (ok) {
      this.hint(hint);
      this.audio?.order();
      this.effects.marker({ x, y }, 'go');
    } else {
      this.audio?.error();
    }
    return ok;
  }

  commandNuke(x: number, y: number): boolean {
    const caller = this.nukeCaller(x, y);
    const ok = this.act({ t: 'nuke', player: caller < 0 ? this.focus : this.world.units[caller].owner, x, y });
    if (!ok) this.audio?.error();
    return ok;
  }

  // ------------------------------------------------------------------ rendering

  private render(alpha: number, dt: number): void {
    const r = this.view;
    const w = this.world;
    r.time += dt;
    r.render(this, alpha);

    const view: MinimapView = {
      viewer: this.human,
      buildings: () => this.buildings(),
      unitVisible: this.unitDrawn,
      groundVisible: (x, y) => this.isVisibleAt(x, y),
      fogCanvas: r.fogCanvas,
      nukes: w.nukes,
      called: this.nukesCalled().map((u) => ({ x: u.anchorX, y: u.anchorY })),
      rallies: [...this.selStructs].map((id) => w.structures[id]).filter((s) => s.rally.length).map((s) => ({ fromX: s.x, fromY: s.y, to: rallyStops(this, s)[0] })),
      pings: this.pings,
      orders: this.effects.markers,
      signals: this.signals.list,
      // somebody with only the Builder in hand looks for a place before they press a key
      aimed: aimsAt(this.input.mode),
      choosing: (this.input.mode.kind === 'build' && this.input.mode.struct === ST.Bunker) || (this.selectionHasBuilder() && !this.selectionHasArmy()),
    };
    this.minimap.draw(w, this.cam, view, r.time);
  }
}
