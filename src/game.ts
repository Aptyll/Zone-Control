import { DT, EXPERT, GAME_SPEED, MAP, NUKE, SIGNAL, SIM_HZ, ST, STRUCT_STATS, TIPS, TRADE, UNIT_STATS, UT, type Difficulty, type Mode, type UnitType } from './config';
import { Camera } from './render/camera';
import { Effects, type FloatingText } from './render/effects';
import { Minimap, type MinimapView } from './render/minimap';
import { mySkins } from './collection/store';
import { allMatches } from './profile/matches';
import { TEAM, TEAM_LIGHT, setPalette } from './render/palette';
import { quality } from './render/quality';
import { createView, type WorldView } from './render/view';
import { Input } from './input/input';
import type { SignalKind, Structure, Unit } from './sim/entities';
import { World, byOwner, isInstant, type Command } from './sim/world';
import { AIController, levelFor } from './sim/ai';
import { FrameLog } from './perf/frameLog';
import { FX } from './render/three/combat/style';
import type { OnlineMatch } from './net/session';
import { keyFor, keyLabel } from './settings/keys';
import { report } from './report';
import type { Hud } from './ui/hud';
import type { LoadingScreen } from './ui/loading';
import type { MatchRecorder } from './profile/recorder';
import type { Sfx, Spot } from './audio/sfx';
import { SPACE } from './audio/style';
import type { Scenario } from './scenario';
import { SignalMarks } from './team/signals';

/** Frames in a row that may fail before the game gives up and offers a reload. */
const BROKEN_FRAMES = 30;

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
  private toldDeploy = false;
  /** The player's nukes of the current step: each shows one number for all the soldiers it killed. */
  private nukeRewards: Array<{ x: number; y: number; sum: number; label: FloatingText | null }> = [];
  readonly selection = new Set<number>();
  readonly selStructs = new Set<number>();
  /** In a mixed selection: the unit type whose orders the command card shows (Tab), or null for all of them. */
  subgroup: UnitType | null = null;
  playing = false;
  paused = false;
  speed = 1;
  private acc = 0;
  private dpr = window.devicePixelRatio;
  private last = 0;
  private raf = 0;
  pings: Array<{ x: number; y: number; age: number; color: string }> = [];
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

  constructor(canvas: HTMLCanvasElement, minimapCanvas: HTMLCanvasElement, options: GameOptions) {
    this.options = options;
    this.world = this.createWorld();
    this.view = createView(canvas, this.world, new URLSearchParams(location.search).get('renderer'));
    this.minimap = new Minimap(minimapCanvas, this.world);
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
    const w = new World({ seed, humanPlayer: true, mode, randomCorners: !fixed });
    setPalette(mode, w.corners);
    this.scenario?.setupWorld?.(w); // runs first so a scenario can turn AI players off
    this.ais = w.players.filter((p) => p.isAI).map((p) => new AIController(p.id, levelFor(w, p.id, d)));
    return w;
  }

  /** Takes over new player colors in the middle of a match. */
  repaint(): void {
    setPalette(this.world.mode, this.world.corners);
    this.view.repaint();
    this.minimap.setWorld(this.world);
    this.hud?.readPalette();
  }

  /** Puts everybody's skins on their units. Only the view knows of them, the simulation never does. */
  dress(): void {
    for (const p of this.world.players) this.view.wear?.(p.id, p.id === this.human ? mySkins() : {});
  }

  resetCamera(): void {
    const [hx, hy] = this.world.starts[this.human];
    const mid = MAP.size / 2;
    this.cam.zoom = this.cam.startZoom;
    this.cam.look(hx + Math.sign(mid - hx) * 14, hy + Math.sign(mid - hy) * 10); // home, the partner next door, and the way to the enemies
  }

  /** Starts a new match. Pass a scenario to run it on top; any previous scenario is disposed. */
  restart(options?: Partial<GameOptions>, scenario: Scenario | null = null): void {
    if (this.scenario !== scenario) this.scenario?.dispose?.();
    this.scenario = scenario;
    this.options = { ...this.options, ...options };
    this.online?.leave();
    this.online = null;
    this.human = 0;
    this.show(this.createWorld());
  }

  /** Shows a match that other people play too. Its orders and its clock come from the match server. */
  startOnline(match: OnlineMatch): void {
    this.endScenario();
    const { x, y, zoom } = this.cam;
    const back = this.playing && this.online?.setup.seed === match.setup.seed; // the same match, played again to catch up
    this.online = match;
    this.human = match.seat;
    this.ais = [];
    setPalette(match.setup.mode);
    this.show(match.sim.world);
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

  /** Gives an order for the human. False when it was refused; online that is only known a moment later. */
  act(cmd: Command): boolean {
    let ok = false;
    for (const c of byOwner(this.world, cmd)) {
      if (!this.mine(c.player)) continue;
      if (this.online) {
        this.online.order(c);
        ok = true;
      } else if (isInstant(c)) ok = this.world.perform(c) || ok;
      else {
        this.world.issue(c);
        ok = true;
      }
    }
    return ok;
  }

  /** True for the human, and for a partner who left and whose army the human commands. */
  mine(player: number): boolean {
    return this.world.players[player].commander === this.human;
  }

  /** Every player the human commands, the human first. */
  get commanded(): number[] {
    return this.world.players.filter((p) => this.mine(p.id)).map((p) => p.id).sort((a, b) => Number(b === this.human) - Number(a === this.human));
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

  private show(world: World): void {
    this.world = world;
    setPalette(world.mode, world.corners);
    this.view.setWorld(this.world);
    this.dress();
    this.minimap.setWorld(this.world);
    this.selection.clear();
    this.selStructs.clear();
    this.toldDeploy = false;
    this.subgroup = null;
    this.effects.n = 0;
    this.upgradesFor = this.human;
    this.frames.clear();
    quality.matchStarted();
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
    this.resetCamera();
    this.input.setMode({ kind: 'normal' });
    this.hud?.onRestart();
    this.audio?.setPaused(false);
    this.audio?.begin();
    this.playing = true;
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
    this.loading?.update(this);
    const live = this.online !== null || (this.playing && !this.paused && !this.waiting);
    if (this.playing && this.online) {
      const s0 = performance.now();
      this.acc = this.online.advance(dt, () => this.afterStep()) * DT;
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
    const alpha = live ? Math.min(1, this.acc * SIM_HZ) : 1;
    this.effects.update(this.paused ? 0 : dt);
    for (const p of this.pings) p.age += dt;
    this.pings = this.pings.filter((p) => p.age < 1.5);
    this.signals.update(this.paused ? 0 : dt);
    this.scenario?.update?.(live ? dt : 0);
    this.render(alpha, dt);
    this.recorder?.update();
    this.hud?.update(dt);
    this.audio?.update();
    const work = performance.now() - t0;
    this.frameMs = this.frameMs * 0.9 + work * 0.1;
    if (this.playing && !this.paused) this.frames.add(gap, work, sm);
    if (live) quality.frame(gap);
  }

  /** Runs after each simulation step: consumes events and prunes dead selections. */
  private afterStep(): void {
    const w = this.world;
    this.nukeRewards.length = 0;
    for (const ev of w.events) if (!this.scenario?.onEvent?.(ev)) this.onEvent(ev);
    w.events.length = 0;
    this.scenario?.afterStep?.(w);
    const p = w.players[this.human];
    if (p.alive) this.audio?.supply(p.supplyUsed, p.supplyCap);
    if (w.tick === 1 && !this.scenario && allMatches().length >= EXPERT.afterMatches) this.act({ t: 'expert', player: this.human });
    for (const id of this.selection) if (!w.units[id].alive || !this.mine(w.units[id].owner) || w.units[id].inside >= 0) this.selection.delete(id);
    for (const id of this.selStructs) if (!w.structures[id].alive) this.selStructs.delete(id);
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
    n.label ??= this.effects.text(n.x, n.y, '', '#6fd3ff', 2, 1.8);
    n.label.text = `+${n.sum}`;
    return true;
  }

  private onEvent(ev: World['events'][number]): void {
    const fx = this.effects;
    const me = this.human;
    const my = (player: number) => player >= 0 && this.mine(player);
    // true when the view draws this event itself; sounds, texts and notices still run
    const drawn = this.view.onSimEvent?.(ev, this) ?? false;
    if (!this.scenario) this.hud?.tips.onEvent(ev, this.world);
    switch (ev.t) {
      case 'death': {
        if (my(ev.owner) && ev.type === UT.Builder && ev.killer >= 0) this.hud?.notice('Your Builder died. A new one comes free in a few seconds', 'warn', 'builderDied');
        const paid = my(ev.killer) && ev.bounty > 0;
        const counted = paid && UNIT_STATS[ev.type].supply > 0 && this.addNukeReward(ev.x, ev.y, ev.bounty);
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
        if (paid && !counted) fx.text(ev.x, ev.y - 0.6, `+${ev.bounty}`, '#6fd3ff', 0.9);
        this.audio?.death(ev.type, this.spot(ev.x, ev.y));
        break;
      }
      case 'structDeath': {
        const col = TEAM_LIGHT[ev.owner];
        if (!drawn) {
          fx.burst(ev.x, ev.y, 70, 16, 1.2, 0.6, col);
          fx.burst(ev.x, ev.y, 40, 10, 1.5, 0.5, '#ffb347');
          fx.flash(ev.x, ev.y, ev.size * 3.5, 0.6, '#ffd9a0');
          fx.ring(ev.x, ev.y, ev.size, ev.size * 4, 0.8, col, 0.5);
        }
        if (my(ev.killer) && ev.bounty > 0) fx.text(ev.x, ev.y, `+${ev.bounty}`, '#6fd3ff', 1.6, 1.6);
        if (this.onScreen(ev.x, ev.y)) fx.shake = Math.min(1, fx.shake + 0.6);
        // everyone is told about a lost bunker, so everyone hears it. Other buildings only where the player can see
        if (ev.type === ST.Bunker) this.audio?.structDeath(true, this.spot(ev.x, ev.y, SPACE.farCollapse));
        else if (this.isVisibleAt(ev.x, ev.y)) this.audio?.structDeath(false, this.spot(ev.x, ev.y));
        if (ev.type === ST.Bunker) {
          if (my(ev.owner)) this.audio?.bunkerLost();
          this.hud?.notice(
            my(ev.owner)
              ? 'Your bunker was destroyed!'
              : `${this.playerName(ev.owner)} lost a bunker${my(ev.killer) ? ' to you' : ''}`,
            my(ev.owner) ? 'bad' : 'info',
          );
        } else if (my(ev.owner) && (ev.killer >= 0 || ev.type === ST.Turret)) {
          const name = STRUCT_STATS[ev.type].name;
          this.hud?.notice(ev.killer < 0 ? `Your ${name} burned out` : `Your ${name} was destroyed`, ev.killer < 0 ? 'info' : 'bad');
        }
        break;
      }
      case 'hit':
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
        if (my(ev.owner)) {
          fx.text(ev.x, ev.y - 0.5, `+${ev.value}`, '#c8a6ff', 1.2, 1.4);
          this.audio?.pickup();
        }
        if (this.isVisibleAt(ev.x, ev.y)) fx.burst(ev.x, ev.y, 14, 6, 0.6, 0.3, '#e3d1ff');
        break;
      case 'built':
        if (my(ev.owner)) {
          this.hud?.notice(`${STRUCT_STATS[ev.type].name} complete`, 'good');
          this.audio?.built();
          fx.ring(ev.x, ev.y, 1, 6, 0.6, TEAM[ev.owner], 0.3);
        }
        break;
      case 'structOrder':
        if (my(ev.owner) && ev.done) {
          const s = this.world.structures[ev.id];
          this.hud?.notice({ elite: 'Elite bunker ready', retire: 'Bunker retired: +5 supply, no more units', unretire: 'Bunker back in service', depot: 'Supply cache expanded: +5 supply' }[ev.order], 'good');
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
        if (my(ev.owner)) this.hud?.notice(ev.help ? 'You are behind: supply caches and elite bunkers no longer need 2 bunkers' : 'Expert rules are on for this match', 'good');
        break;
      case 'nukeBought':
        if (my(ev.owner)) {
          this.hud?.notice(`Nuke on its way: ready in ${NUKE.armTime} seconds`, 'good');
          this.audio?.order();
        }
        break;
      case 'nukeReady':
        if (my(ev.owner)) {
          this.hud?.notice(`Nuke ready: select the Builder and press ${keyLabel(keyFor('nuke'))}`, 'good');
          this.audio?.nukeReady();
        }
        break;
      case 'upgrade':
        if (my(ev.owner)) {
          this.audio?.upgrade();
          for (const s of this.world.structures) if (s.alive && s.built && s.owner === ev.owner && s.type === ST.Bunker) fx.flourish(s.x, s.y, TEAM_LIGHT[ev.owner]);
        }
        break;
      case 'underAttack':
        if (this.world.allied(ev.owner, me)) {
          const mine = my(ev.owner);
          const hit = this.world.structures.find((s) => s.alive && s.owner === ev.owner && s.x === ev.x && s.y === ev.y);
          this.hud?.notice(mine ? `Your ${hit ? STRUCT_STATS[hit.type].name : 'base'} is under attack` : `${this.playerName(ev.owner)}'s base is under attack`, mine ? 'warn' : 'info', `underAttack${ev.owner}`);
          this.pings.push({ x: ev.x, y: ev.y, age: 0, color: mine ? '#ff4a5a' : TEAM[ev.owner] });
          this.audio?.underAttack(mine);
        }
        break;
      case 'command': {
        if (ev.player === me || !this.world.allied(ev.player, me)) break;
        const name = this.playerName(ev.player);
        if (ev.by === me) {
          this.hud?.notice(`${name} left. You command both armies now, and all their minerals`, 'big');
          this.audio?.command();
        } else this.hud?.notice(`${name}'s army has its own commander again`, 'good');
        this.clearSelection();
        break;
      }
      case 'gift':
        if (ev.to === me || ev.from === me) this.audio?.gift();
        if (ev.to === me) this.hud?.notice(`${this.playerName(ev.from)} sent you ${ev.amount} minerals`, 'good');
        else if (ev.from === me) this.hud?.notice(`Sent ${ev.amount} minerals to ${this.playerName(ev.to)}`, 'good');
        break;
      case 'signal':
        if (!this.world.allied(ev.from, me) || this.hud?.lobby.mutes(ev.from)) break;
        this.signals.add(ev, me, this.playerName(ev.from), this.world.structures[ev.struct]?.half);
        this.audio?.signal(ev.kind);
        break;
      case 'say': {
        if (!this.world.allied(ev.from, me)) break;
        const text = this.signals.say(ev.from, ev.line, me, this.playerName(ev.from));
        if (text) this.hud?.notice(text, 'info', `say${ev.line}`);
        break;
      }
      case 'eliminated': {
        const partner = ev.player !== me && this.world.allied(ev.player, me);
        const text = ev.player === me
          ? this.teamOut ? 'You have been eliminated' : 'Your bunkers are gone. Your partner fights on!'
          : `${this.playerName(ev.player)} has been eliminated${partner && ev.shared > 0 ? ` and left you ${ev.shared} minerals` : ''}`;
        this.hud?.notice(text, ev.player === me || partner ? 'bad' : 'big');
        this.audio?.eliminated(this.world.allied(ev.player, me));
        break;
      }
      case 'nukeLaunch':
        if (NUKE.warning <= 0) break; // the blast itself is the news
        this.hud?.notice(my(ev.owner) ? 'Nuke launched' : 'Nuke incoming!', my(ev.owner) ? 'info' : 'bad');
        this.pings.push({ x: ev.x, y: ev.y, age: 0, color: '#ff3030' });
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
        if (my(ev.owner)) {
          this.hud?.notice(`Your nuke hit: ${ev.kills} ${ev.kills === 1 ? 'kill' : 'kills'}, +${ev.minerals} minerals`, 'good');
          this.nukeRewards.push({ x: ev.x, y: ev.y, sum: 0, label: null });
        } else {
          this.hud?.notice(`${this.playerName(ev.owner)} used a nuke!`, this.world.allied(ev.owner, me) ? 'info' : 'bad');
          this.pings.push({ x: ev.x, y: ev.y, age: 0, color: '#ff3030' });
        }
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
          this.hud?.notice(`Howitzer ready, already deployed. Press ${keyLabel(keyFor('deploy'))} to pack it up and drive`, 'good');
        }
        break;
      case 'error':
        if (my(ev.owner)) {
          this.hud?.notice(ev.msg, 'warn');
          this.audio?.error();
        }
        break;
    }
  }

  /** True while somebody with their own army is on the human's side to see a signal. */
  get canSignal(): boolean {
    const w = this.world;
    return !this.scenario && w.players.some((p) => p.alive && w.allied(p.id, this.human) && !this.mine(p.id));
  }

  /** What a signal on this spot most likely means: attack what is hostile there, defend what belongs to the team. */
  signalFor(x: number, y: number): SignalKind {
    const w = this.world;
    const s = w.signalTarget(this.human, x, y);
    const foe = w.findEnemyUnit(this.human, x, y, SIGNAL.foe);
    if (foe >= 0 && this.unitVisible(foe) && !(s && w.distToStruct(s, x, y) <= 0)) return 'attack';
    return !s ? 'look' : w.allied(s.owner, this.human) ? 'defend' : 'attack';
  }

  /** Points the partner at a spot. */
  signal(kind: SignalKind | 'auto', x: number, y: number): void {
    this.act({ t: 'signal', player: this.human, kind: kind === 'auto' ? this.signalFor(x, y) : kind, x, y });
    this.action('signal');
  }

  /** Hands minerals to a partner. */
  sendMinerals(to: number): void {
    this.act({ t: 'give', player: this.human, to, amount: TRADE.step });
    this.audio?.click();
  }

  playerName(i: number): string {
    return this.hud?.playerName(i) ?? `Player ${i + 1}`;
  }

  onScreen(x: number, y: number): boolean {
    const b = this.cam.bounds(2);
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

  /** Once the human's whole team is out (or with ?nofog) the whole map is revealed for spectating. */
  get revealAll(): boolean {
    return this.noFog || this.teamOut;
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

  /** 0 hidden, 1 visible now, 2 remembered from earlier sighting. */
  structVisibility = (sid: number): 0 | 1 | 2 => {
    const s = this.world.structures[sid];
    if (this.revealAll) return 1;
    return this.world.structVisibilityFor(this.human, s);
  };

  // ------------------------------------------------------------------ selection

  selectBox(x0: number, y0: number, x1: number, y1: number, add: boolean): void {
    const w = this.world;
    const army: number[] = [];
    const builders: number[] = [];
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || !this.mine(u.owner) || u.inside >= 0) continue;
      if (u.x + u.radius < x0 || u.x - u.radius > x1 || u.y + u.radius < y0 || u.y - u.radius > y1) continue;
      (u.type === UT.Builder ? builders : army).push(i);
    }
    const picked = army.length ? army : builders;
    if (picked.length) {
      if (!add) this.clearSelection();
      this.selStructs.clear();
      for (const id of picked) this.selection.add(id);
      this.audio?.select();
      this.hud?.onSelectionChange();
      return;
    }
    const structs = w.structures.filter((s) => s.alive && this.mine(s.owner) &&
      s.x + s.look >= x0 && s.x - s.look <= x1 && s.y + s.look >= y0 && s.y - s.look <= y1);
    if (structs.length) {
      if (!add) this.clearSelection();
      this.selection.clear();
      for (const s of structs) this.selStructs.add(s.id);
      this.audio?.select();
    } else if (!add) {
      this.clearSelection();
    }
    this.hud?.onSelectionChange();
  }

  selectAt(x: number, y: number, add: boolean, double: boolean): void {
    const w = this.world;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || !this.mine(u.owner) || u.inside >= 0) continue;
      const d = Math.hypot(u.x - x, u.y - y) - u.radius;
      if (d < 0.6 && d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      const type = w.units[best].type;
      if (!add) this.clearSelection();
      if (double) {
        const b = this.cam.visible();
        for (let i = 0; i < w.unitHigh; i++) {
          const u = w.units[i];
          if (u.alive && u.inside < 0 && this.mine(u.owner) && u.type === type && u.x > b.x0 && u.x < b.x1 && u.y > b.y0 && u.y < b.y1) {
            this.selection.add(i);
          }
        }
      } else if (add && this.selection.has(best)) {
        this.selection.delete(best);
      } else {
        this.selection.add(best);
      }
      this.selStructs.clear();
      this.audio?.select();
      this.hud?.onSelectionChange();
      return;
    }
    const s = w.structures.find((s) => s.alive && Math.abs(s.x - x) <= s.look && Math.abs(s.y - y) <= s.look);
    if (s && this.mine(s.owner)) {
      if (!add) this.clearSelection();
      this.selection.clear();
      if (double && s.type === ST.Bunker) this.selectBunkers();
      else if (!add || !this.selStructs.delete(s.id)) this.selStructs.add(s.id);
      this.audio?.select();
    } else if (!add) {
      this.action('emptyClick');
      if (this.scenario?.holdsSelection?.()) return;
      this.clearSelection();
    }
    this.hud?.onSelectionChange();
  }

  clearSelection(): void {
    this.input.setMode({ kind: 'normal' }); // an order that waits for its target belongs to who was selected
    this.selection.clear();
    this.selStructs.clear();
    this.subgroup = null;
    this.hud?.onSelectionChange();
  }

  selectArmy(): void {
    this.clearSelection();
    const w = this.world;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (u.alive && u.inside < 0 && this.mine(u.owner) && u.type !== UT.Builder && u.type !== UT.Howitzer) this.selection.add(i);
    }
    this.audio?.select();
    this.hud?.onSelectionChange();
    this.action('army');
  }

  selectHowitzers(): void {
    this.clearSelection();
    const w = this.world;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (u.alive && this.mine(u.owner) && u.type === UT.Howitzer) this.selection.add(i);
    }
    this.audio?.select();
    this.hud?.onSelectionChange();
    this.action('howitzers');
  }

  selectBunkers(): void {
    this.clearSelection();
    for (const s of this.world.structures) {
      if (s.alive && this.mine(s.owner) && s.type === ST.Bunker) this.selStructs.add(s.id);
    }
    this.audio?.select();
    this.hud?.onSelectionChange();
    this.action('bunkers');
  }

  selectBuilders(): void {
    this.clearSelection();
    const w = this.world;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (u.alive && this.mine(u.owner) && u.type === UT.Builder) this.selection.add(i);
    }
    this.audio?.select();
    this.hud?.onSelectionChange();
    this.action('builder');
  }

  /** Tab: the next kind of unit in the selection, then all of them again. False when there is nothing to step through. */
  nextSubgroup(): boolean {
    const types = [...new Set([...this.selection].map((id) => this.world.units[id].type))].sort((a, b) => b - a);
    if (types.length < 2) return false;
    this.input.setMode({ kind: 'normal' });
    const at = this.subgroup === null ? -1 : types.indexOf(this.subgroup);
    this.subgroup = types[at + 1] ?? null;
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

  centerOnSelection(): void {
    const w = this.world;
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const id of this.selection) {
      sx += w.units[id].x;
      sy += w.units[id].y;
      n++;
    }
    for (const id of this.selStructs) {
      sx += w.structures[id].x;
      sy += w.structures[id].y;
      n++;
    }
    if (!n) {
      const home = w.structures.find((s) => s.alive && this.mine(s.owner) && s.type === ST.Bunker);
      if (!home) return;
      sx = home.x;
      sy = home.y;
      n = 1;
    }
    this.cam.look(sx / n, sy / n);
  }

  // ------------------------------------------------------------------ commands

  /** Right-click: move, attack, rally, or builder action depending on selection and target. */
  commandSmart(x: number, y: number, fromMinimap: boolean, queue = false): void {
    const w = this.world;
    const army = this.selectedArmy();
    const builders = this.selectedBuilders();
    if (!army.length && !builders.length) return this.commandRally(x, y, queue);
    const own = fromMinimap ? undefined : w.structures.find((s) => s.alive && s.built && this.mine(s.owner) && s.type === ST.Bunker &&
      Math.abs(s.x - x) <= s.look && Math.abs(s.y - y) <= s.look);
    if (army.length && own) {
      this.act({ t: 'garrison', player: this.human, units: army, bunker: own.id });
      this.effects.marker(own.x, own.y, 'go', own.look);
      this.action('garrison');
      this.audio?.order();
    } else if (army.length) {
      let targeted: { x: number; y: number; size: number } | null = null;
      if (!fromMinimap) {
        const e = w.findEnemyUnit(this.human, x, y, 1.2);
        if (e >= 0 && this.unitVisible(e)) {
          this.act({ t: 'attack', player: this.human, units: army, target: e, isStruct: false });
          targeted = { x: w.units[e].x, y: w.units[e].y, size: w.units[e].radius };
        } else {
          const s = w.structures.find((s) => s.alive && !w.allied(s.owner, this.human) &&
            Math.abs(s.x - x) <= s.look && Math.abs(s.y - y) <= s.look && this.structVisibility(s.id) > 0);
          if (s) {
            this.act({ t: 'attack', player: this.human, units: army, target: s.id, isStruct: true });
            targeted = { x: s.x, y: s.y, size: s.look };
            this.focusFire(s);
          }
        }
      }
      if (targeted) {
        this.effects.marker(targeted.x, targeted.y, 'attack', targeted.size);
        this.audio?.order(true);
      } else {
        this.act({ t: 'move', player: this.human, units: army, x, y, attack: false, queue });
        this.effects.marker(x, y, 'go');
        this.action('move');
        this.audio?.order();
      }
    }
    if (builders.length) {
      this.builderSmart(builders, x, y, queue);
      if (!army.length) this.effects.marker(x, y, 'go');
    }
  }

  /** Builder right-click behaviour (repair / resume construction / move). */
  builderSmart(builders: number[], x: number, y: number, queue = false): void {
    const gun = this.repairableGun(x, y);
    const s = this.repairable(x, y);
    if (gun) {
      for (const b of builders) this.act({ t: 'repairUnit', player: this.human, builder: b, unit: gun.id });
    } else if (s) {
      for (const b of builders) this.act({ t: 'repair', player: this.human, builder: b, struct: s.id });
    } else {
      this.act({ t: 'move', player: this.human, units: builders, x, y, attack: false, queue });
    }
    this.audio?.order();
  }

  /** Move + left-click: everyone selected goes exactly there, whatever stands on that spot. */
  commandMove(x: number, y: number, queue = false): void {
    const units = [...this.selection];
    if (!units.length) return;
    this.act({ t: 'move', player: this.human, units, x, y, attack: false, queue });
    this.effects.marker(x, y, 'go');
    this.audio?.order();
    this.action('move');
  }

  /** Where the selected bunkers send their new soldiers. */
  commandRally(x: number, y: number, queue = false): void {
    const bunkers = this.selectedBunkers();
    if (!bunkers.length) return;
    this.act({ t: 'rally', player: this.human, x, y, bunkers, queue });
    this.effects.marker(x, y, 'go');
    this.audio?.order();
    this.action('rally');
  }

  /** Repair + left-click on a building. */
  commandRepair(x: number, y: number): boolean {
    const gun = this.repairableGun(x, y);
    const s = this.repairable(x, y);
    if (!s && !gun) {
      this.hud?.notice('Click a damaged or unfinished building, or a damaged Howitzer', 'warn');
      this.audio?.error();
      return false;
    }
    this.builderSmart(this.selectedBuilders(), x, y);
    if (gun) this.effects.marker(gun.x, gun.y, 'go', gun.radius);
    else if (s) this.effects.marker(s.x, s.y, 'go', s.look);
    return true;
  }

  /** The building at this spot that a Builder of the player could work on. */
  private repairable(x: number, y: number): Structure | undefined {
    const w = this.world;
    return w.structures.find((s) => s.alive && (this.mine(s.owner) || w.mayRepair(this.human, s)) && (!s.built || s.hp < s.maxHp) &&
      Math.abs(s.x - x) <= s.look + 0.5 && Math.abs(s.y - y) <= s.look + 0.5);
  }

  /** The damaged Howitzer at this spot that a Builder of the player could work on. */
  private repairableGun(x: number, y: number): Unit | undefined {
    const w = this.world;
    return w.units.find((u) => w.mayRepairUnit(this.human, u) && u.hp < w.maxHp(u.owner, u.type, u.elite) && Math.hypot(u.x - x, u.y - y) <= u.radius + 0.5);
  }

  commandPatrol(x: number, y: number, queue = false): void {
    const army = this.selectedArmy();
    if (!army.length) return;
    this.act({ t: 'patrol', player: this.human, units: army, x, y, queue });
    this.effects.marker(x, y, 'attack');
    this.audio?.order();
    this.action('patrol');
  }

  /** Load: sends the clicked soldier into the nearest selected bunker with room. */
  commandLoad(x: number, y: number): boolean {
    const w = this.world;
    let pick: { id: number; d: number } | null = null;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || !this.mine(u.owner) || u.inside >= 0 || u.type === UT.Builder || u.type === UT.Howitzer) continue;
      const d = Math.hypot(u.x - x, u.y - y) - u.radius;
      if (d < 1 && (!pick || d < pick.d)) pick = { id: i, d };
    }
    const cap = w.garrisonCapacity(this.focus);
    const bunker = this.selectedBunkers().map((id) => w.structures[id]).filter((s) => s.built && w.garrisonOf(s).length < cap)
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    if (!pick || !bunker) {
      this.hud?.notice(bunker ? 'Click one of your soldiers' : 'No room inside', 'warn');
      this.audio?.error();
      return false;
    }
    this.act({ t: 'garrison', player: this.human, units: [pick.id], bunker: bunker.id });
    this.effects.marker(x, y, 'go');
    this.audio?.order();
    this.action('garrison');
    return true;
  }

  commandAttackMove(x: number, y: number, queue = false): void {
    const army = this.selectedArmy();
    if (!army.length) return;
    this.act({ t: 'move', player: this.human, units: army, x, y, attack: true, queue });
    this.effects.marker(x, y, 'attack');
    this.audio?.order(true);
    this.action('attack');
  }

  /** A + left click: attack a clicked enemy directly, otherwise attack-move to the point. */
  commandAttackClick(x: number, y: number, queue = false): void {
    const w = this.world;
    const army = this.selectedArmy();
    if (!army.length) return;
    const e = w.findEnemyUnit(this.human, x, y, 1.2);
    if (e >= 0 && this.unitVisible(e)) {
      this.act({ t: 'attack', player: this.human, units: army, target: e, isStruct: false });
      this.effects.marker(w.units[e].x, w.units[e].y, 'attack', w.units[e].radius);
      this.audio?.order(true);
      this.action('attack');
      return;
    }
    const s = w.structures.find((s) => s.alive && !w.allied(s.owner, this.human) &&
      Math.abs(s.x - x) <= s.look && Math.abs(s.y - y) <= s.look && this.structVisibility(s.id) > 0);
    if (s) {
      this.act({ t: 'attack', player: this.human, units: army, target: s.id, isStruct: true });
      this.effects.marker(s.x, s.y, 'attack', s.look);
      this.audio?.order(true);
      this.action('attack');
      this.focusFire(s);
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
  commandStop(hold = false): void {
    const ids = [...this.selection];
    if (!ids.length) return;
    this.act({ t: 'stop', player: this.human, units: ids, hold });
    this.audio?.order();
  }

  selectedHowitzers(): number[] {
    return [...this.selection].filter((id) => this.world.units[id].type === UT.Howitzer);
  }

  /** True when the next Deploy press should deploy: any selected Howitzer is packed or packing. */
  deployNext(): boolean {
    return this.selectedHowitzers().some((id) => this.world.units[id].siegeGoal === 0);
  }

  /** D: deploys the selected Howitzers, or packs them up when all of them are already deployed. */
  commandDeploy(): void {
    const units = this.selectedHowitzers();
    if (!units.length) return;
    this.act({ t: 'deploy', player: this.human, units, on: this.deployNext() });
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

  commandBuild(struct: number, x: number, y: number): boolean {
    const builders = this.selectedBuilders();
    if (!builders.length) return false;
    // online the answer takes a moment, so say at once when it cannot work
    const err = this.online ? this.world.buildError(this.world.units[builders[0]].owner, builders[0], struct, x, y) : '';
    if (err) this.hud?.notice(err, 'warn');
    const ok = !err && this.act({ t: 'build', player: this.human, builder: builders[0], struct, x, y });
    if (ok) {
      this.audio?.order();
      this.effects.marker(x, y, 'go');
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
      structVisible: this.structVisibility,
      unitVisible: this.unitDrawn,
      fogCanvas: r.fogCanvas,
      nukes: w.nukes.map((n) => ({ x: n.x, y: n.y, frac: 0 })),
      rallies: w.structures.filter((s) => s.alive && this.mine(s.owner) && s.rallyX >= 0).map((s) => ({ x: s.rallyX, y: s.rallyY })),
      pings: this.pings,
      signals: this.signals.list,
    };
    this.minimap.draw(w, this.cam, view, r.time);
  }
}
