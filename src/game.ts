import { DT, GAME_SPEED, NUKE, SIM_HZ, ST, STRUCT_STATS, TRADE, UNIT_STATS, UT, type Difficulty, type Mode, type UnitType } from './config';
import { Camera } from './render/camera';
import { Effects, type FloatingText } from './render/effects';
import { Minimap, type MinimapView } from './render/minimap';
import { TEAM, TEAM_LIGHT, setPalette } from './render/palette';
import { createView, type WorldView } from './render/view';
import { Input } from './input/input';
import { World } from './sim/world';
import { AIController } from './sim/ai';
import { startPositions } from './sim/map';
import { FX } from './render/three/combat/style';
import type { Hud } from './ui/hud';
import type { Sfx, Spot } from './audio/sfx';
import { SPACE } from './audio/style';
import type { Scenario } from './scenario';

export interface GameOptions {
  difficulty: Difficulty;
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
  /** Scripted mode on top of the match (the tutorial), or null for a normal match. */
  scenario: Scenario | null = null;
  audio: Sfx | null = null;
  readonly human = 0;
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
  private last = 0;
  private raf = 0;
  pings: Array<{ x: number; y: number; age: number; color: string }> = [];
  fps = 60;
  frameMs = 0;
  simMs = 0;
  options: GameOptions;
  /** One controller per computer player (players whose isAI flag is set when the match starts). */
  ais: AIController[] = [];

  constructor(canvas: HTMLCanvasElement, minimapCanvas: HTMLCanvasElement, options: GameOptions) {
    this.options = options;
    this.world = this.createWorld();
    this.view = createView(canvas, this.world, new URLSearchParams(location.search).get('renderer'));
    this.minimap = new Minimap(minimapCanvas, this.world);
    this.input = new Input(this, canvas, minimapCanvas);
    this.resetCamera();
    this.view.resize(this.cam);
    window.addEventListener('resize', () => this.view.resize(this.cam));
  }

  private createWorld(): World {
    const d = this.options.difficulty;
    const mode = this.scenario ? 'ffa' : this.options.mode; // scripted matches are written for one player per corner
    setPalette(mode);
    const w = new World({ seed: this.options.seed, humanPlayer: true, mode });
    this.scenario?.setupWorld?.(w); // runs first so a scenario can turn AI players off
    this.ais = w.players.filter((p) => p.isAI).map((p) => new AIController(p.id, d));
    return w;
  }

  resetCamera(): void {
    const [hx, hy] = startPositions(this.world.mode)[this.human];
    this.cam.x = hx + 14;
    this.cam.y = hy + 3; // bunker sits just above the bottom HUD panels
    this.cam.zoom = 14;
  }

  /** Starts a new match. Pass a scenario to run it on top; any previous scenario is disposed. */
  restart(options?: Partial<GameOptions>, scenario: Scenario | null = null): void {
    if (this.scenario !== scenario) this.scenario?.dispose?.();
    this.scenario = scenario;
    this.options = { ...this.options, ...options };
    this.world = this.createWorld();
    this.view.setWorld(this.world);
    this.minimap.setWorld(this.world);
    this.selection.clear();
    this.selStructs.clear();
    this.toldDeploy = false;
    this.effects.rings = [];
    this.effects.burns = [];
    this.effects.texts = [];
    this.pings = [];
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
    const frame = (now: number) => {
      this.raf = requestAnimationFrame(frame);
      this.frame(now);
    };
    this.raf = requestAnimationFrame(frame);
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
    this.paused = !this.paused;
    this.audio?.setPaused(this.paused);
    this.hud?.onPause(this.paused);
  }

  private frame(now: number): void {
    const t0 = performance.now();
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > 0) this.fps = this.fps * 0.95 + (1 / dt) * 0.05;
    if (dt > 0.25) dt = 0.25; // avoid a spiral of death after tab switches
    this.input.update(dt);
    if (this.playing && !this.paused) {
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
      const sm = performance.now() - s0;
      this.simMs = this.simMs * 0.9 + sm * 0.1;
    }
    const alpha = this.playing && !this.paused ? Math.min(1, this.acc * SIM_HZ) : 1;
    this.effects.update(this.paused ? 0 : dt);
    for (const p of this.pings) p.age += dt;
    this.pings = this.pings.filter((p) => p.age < 1.5);
    this.scenario?.update?.(this.playing && !this.paused ? dt : 0);
    this.render(alpha, dt);
    this.hud?.update(dt);
    this.audio?.update();
    this.frameMs = this.frameMs * 0.9 + (performance.now() - t0) * 0.1;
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
    for (const id of this.selection) if (!w.units[id].alive || w.units[id].owner !== this.human || w.units[id].inside >= 0) this.selection.delete(id);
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
    // true when the view draws this event itself; sounds, texts and notices still run
    const drawn = this.view.onSimEvent?.(ev, this) ?? false;
    switch (ev.t) {
      case 'death': {
        const paid = ev.killer === me && ev.bounty > 0;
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
        if (ev.killer === me && ev.bounty > 0) fx.text(ev.x, ev.y, `+${ev.bounty}`, '#6fd3ff', 1.6, 1.6);
        if (this.onScreen(ev.x, ev.y)) fx.shake = Math.min(1, fx.shake + 0.6);
        // everyone is told about a lost bunker, so everyone hears it. Other buildings only where the player can see
        if (ev.type === ST.Bunker) this.audio?.structDeath(true, this.spot(ev.x, ev.y, SPACE.farCollapse));
        else if (this.isVisibleAt(ev.x, ev.y)) this.audio?.structDeath(false, this.spot(ev.x, ev.y));
        if (ev.type === ST.Bunker) {
          if (ev.owner === me) this.audio?.bunkerLost();
          this.hud?.notice(
            ev.owner === me
              ? 'Your bunker was destroyed!'
              : `${this.playerName(ev.owner)} lost a bunker${ev.killer === me ? ' to you' : ''}`,
            ev.owner === me ? 'bad' : 'info',
          );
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
        if (ev.owner === me) {
          fx.text(ev.x, ev.y - 0.5, `+${ev.value}`, '#c8a6ff', 1.2, 1.4);
          this.audio?.pickup();
        }
        if (this.isVisibleAt(ev.x, ev.y)) fx.burst(ev.x, ev.y, 14, 6, 0.6, 0.3, '#e3d1ff');
        break;
      case 'built':
        if (ev.owner === me) {
          this.hud?.notice(`${STRUCT_STATS[ev.type].name} complete`, 'good');
          this.audio?.built();
          fx.ring(ev.x, ev.y, 1, 6, 0.6, TEAM[me], 0.3);
        }
        break;
      case 'structOrder':
        if (ev.owner === me && ev.done) {
          const s = this.world.structures[ev.id];
          if (ev.order === 'elite') this.audio?.elite();
          else this.audio?.built();
          this.hud?.notice({ elite: 'Elite bunker ready', retire: 'Bunker retired: +5 supply, no more units', unretire: 'Bunker back in service', depot: 'Depot upgraded: +5 supply' }[ev.order], 'good');
          if (ev.order !== 'retire') fx.flourish(s.x, s.y, TEAM_LIGHT[me]);
        }
        break;
      case 'stim':
        if (ev.owner === me) {
          fx.ring(ev.x, ev.y, 1, 6, 0.4, '#ff8a6a', 0.3);
          this.audio?.stim();
        }
        break;
      case 'nukeBought':
        if (ev.owner === me) {
          this.hud?.notice('Nuke ready: select the Builder and press N', 'good');
          this.audio?.nukeReady();
        }
        break;
      case 'upgrade':
        if (ev.owner === me) {
          this.audio?.upgrade();
          for (const s of this.world.structures) if (s.alive && s.built && s.owner === me && s.type === ST.Bunker) fx.flourish(s.x, s.y, TEAM_LIGHT[me]);
        }
        break;
      case 'underAttack':
        if (this.world.allied(ev.owner, me)) {
          const mine = ev.owner === me;
          this.hud?.notice(mine ? 'Your base is under attack' : `${this.playerName(ev.owner)}'s base is under attack`, mine ? 'warn' : 'info', `underAttack${ev.owner}`);
          this.pings.push({ x: ev.x, y: ev.y, age: 0, color: mine ? '#ff4a5a' : TEAM[ev.owner] });
          this.audio?.underAttack(mine);
        }
        break;
      case 'gift':
        if (ev.to === me || ev.from === me) this.audio?.gift();
        if (ev.to === me) this.hud?.notice(`${this.playerName(ev.from)} sent you ${ev.amount} minerals`, 'good');
        else if (ev.from === me) this.hud?.notice(`Sent ${ev.amount} minerals to ${this.playerName(ev.to)}`, 'good');
        break;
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
        this.hud?.notice(ev.owner === me ? 'Nuke launched' : 'Nuke incoming!', ev.owner === me ? 'info' : 'bad');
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
        if (ev.owner === me) {
          this.hud?.notice(`Your nuke hit: ${ev.kills} ${ev.kills === 1 ? 'kill' : 'kills'}, +${ev.minerals} minerals`, 'good');
          this.nukeRewards.push({ x: ev.x, y: ev.y, sum: 0, label: null });
        } else {
          this.hud?.notice(`${this.playerName(ev.owner)} used a nuke!`, 'bad');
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
        if (ev.owner === me && ev.type === UT.Howitzer && !this.toldDeploy) {
          this.toldDeploy = true;
          this.hud?.notice('Howitzer ready, already deployed. Press D to pack it up and drive', 'good');
        }
        break;
      case 'error':
        if (ev.owner === me) {
          this.hud?.notice(ev.msg, 'warn');
          this.audio?.error();
        }
        break;
    }
  }

  /** Hands minerals to a partner. */
  sendMinerals(to: number): void {
    this.world.issue({ t: 'give', player: this.human, to, amount: TRADE.step });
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
    const zoom = Math.min(SPACE.zoomMax, Math.max(SPACE.zoomMin, (cam.zoom / SPACE.zoom) ** SPACE.zoomPower));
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
      if (!u.alive || u.owner !== this.human || u.inside >= 0) continue;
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
    const structs = w.structures.filter((s) => s.alive && s.owner === this.human &&
      s.x + s.half >= x0 && s.x - s.half <= x1 && s.y + s.half >= y0 && s.y - s.half <= y1);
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
      if (!u.alive || u.owner !== this.human || u.inside >= 0) continue;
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
        const b = this.cam.bounds();
        for (let i = 0; i < w.unitHigh; i++) {
          const u = w.units[i];
          if (u.alive && u.inside < 0 && u.owner === this.human && u.type === type && u.x > b.x0 && u.x < b.x1 && u.y > b.y0 && u.y < b.y1) {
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
    const s = w.structures.find((s) => s.alive && Math.abs(s.x - x) <= s.half && Math.abs(s.y - y) <= s.half);
    if (s && s.owner === this.human) {
      if (!add) this.clearSelection();
      this.selection.clear();
      if (double && s.type === ST.Bunker) this.selectBunkers();
      else this.selStructs.add(s.id);
      this.audio?.select();
    } else if (!add) {
      this.clearSelection();
    }
    this.hud?.onSelectionChange();
  }

  clearSelection(): void {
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
      if (u.alive && u.inside < 0 && u.owner === this.human && u.type !== UT.Builder && u.type !== UT.Howitzer) this.selection.add(i);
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
      if (u.alive && u.owner === this.human && u.type === UT.Howitzer) this.selection.add(i);
    }
    this.audio?.select();
    this.hud?.onSelectionChange();
    this.action('howitzers');
  }

  selectBunkers(): void {
    this.clearSelection();
    for (const s of this.world.structures) {
      if (s.alive && s.owner === this.human && s.type === ST.Bunker) this.selStructs.add(s.id);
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
      if (u.alive && u.owner === this.human && u.type === UT.Builder) this.selection.add(i);
    }
    this.audio?.select();
    this.hud?.onSelectionChange();
    this.action('builder');
  }

  /** Tab: the next kind of unit in the selection, then all of them again. False when there is nothing to step through. */
  nextSubgroup(): boolean {
    const types = [...new Set([...this.selection].map((id) => this.world.units[id].type))].sort((a, b) => b - a);
    if (types.length < 2) return false;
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
      const home = w.structures.find((s) => s.alive && s.owner === this.human && s.type === ST.Bunker);
      if (!home) return;
      sx = home.x;
      sy = home.y;
      n = 1;
    }
    this.cam.x = sx / n;
    this.cam.y = sy / n;
    this.cam.clamp();
  }

  // ------------------------------------------------------------------ commands

  /** Right-click: move, attack, rally, or builder action depending on selection and target. */
  commandSmart(x: number, y: number, fromMinimap: boolean, queue = false): void {
    const w = this.world;
    const army = this.selectedArmy();
    const builders = this.selectedBuilders();
    if (!army.length && !builders.length) {
      const bunkers = [...this.selStructs].filter((id) => w.structures[id].type === ST.Bunker);
      if (bunkers.length) {
        w.issue({ t: 'rally', player: this.human, x, y, bunkers, queue });
        this.effects.marker(x, y, 'go');
        this.action('rally');
        this.audio?.order();
      }
      return;
    }
    const own = fromMinimap ? undefined : w.structures.find((s) => s.alive && s.built && s.owner === this.human && s.type === ST.Bunker &&
      Math.abs(s.x - x) <= s.half && Math.abs(s.y - y) <= s.half);
    if (army.length && own) {
      w.issue({ t: 'garrison', player: this.human, units: army, bunker: own.id });
      this.effects.marker(own.x, own.y, 'go', own.half);
      this.action('garrison');
      this.audio?.order();
    } else if (army.length) {
      let targeted: { x: number; y: number; size: number } | null = null;
      if (!fromMinimap) {
        const e = w.findEnemyUnit(this.human, x, y, 1.2);
        if (e >= 0 && this.unitVisible(e)) {
          w.issue({ t: 'attack', player: this.human, units: army, target: e, isStruct: false });
          targeted = { x: w.units[e].x, y: w.units[e].y, size: w.units[e].radius };
        } else {
          const s = w.structures.find((s) => s.alive && !w.allied(s.owner, this.human) &&
            Math.abs(s.x - x) <= s.half && Math.abs(s.y - y) <= s.half && this.structVisibility(s.id) > 0);
          if (s) {
            w.issue({ t: 'attack', player: this.human, units: army, target: s.id, isStruct: true });
            targeted = { x: s.x, y: s.y, size: s.half };
          }
        }
      }
      if (targeted) {
        this.effects.marker(targeted.x, targeted.y, 'attack', targeted.size);
        this.audio?.order(true);
      } else {
        w.issue({ t: 'move', player: this.human, units: army, x, y, attack: false, queue });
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
    const w = this.world;
    const s = w.structures.find((s) => s.alive && s.owner === this.human &&
      Math.abs(s.x - x) <= s.half + 0.5 && Math.abs(s.y - y) <= s.half + 0.5);
    if (s && (!s.built || s.hp < s.maxHp)) {
      for (const b of builders) w.issueRepair(this.human, b, s.id);
    } else {
      w.issue({ t: 'move', player: this.human, units: builders, x, y, attack: false, queue });
    }
    this.audio?.order();
  }

  commandPatrol(x: number, y: number, queue = false): void {
    const army = this.selectedArmy();
    if (!army.length) return;
    this.world.issue({ t: 'patrol', player: this.human, units: army, x, y, queue });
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
      if (!u.alive || u.owner !== this.human || u.inside >= 0 || u.type === UT.Builder || u.type === UT.Howitzer) continue;
      const d = Math.hypot(u.x - x, u.y - y) - u.radius;
      if (d < 1 && (!pick || d < pick.d)) pick = { id: i, d };
    }
    const cap = w.garrisonCapacity(this.human);
    const bunker = this.selectedBunkers().map((id) => w.structures[id]).filter((s) => s.built && w.garrisonOf(s).length < cap)
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    if (!pick || !bunker) {
      this.hud?.notice(bunker ? 'Click one of your soldiers' : 'No room inside', 'warn');
      this.audio?.error();
      return false;
    }
    w.issue({ t: 'garrison', player: this.human, units: [pick.id], bunker: bunker.id });
    this.effects.marker(x, y, 'go');
    this.audio?.order();
    this.action('garrison');
    return true;
  }

  commandAttackMove(x: number, y: number, queue = false): void {
    const army = this.selectedArmy();
    if (!army.length) return;
    this.world.issue({ t: 'move', player: this.human, units: army, x, y, attack: true, queue });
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
      w.issue({ t: 'attack', player: this.human, units: army, target: e, isStruct: false });
      this.effects.marker(w.units[e].x, w.units[e].y, 'attack', w.units[e].radius);
      this.audio?.order(true);
      this.action('attack');
      return;
    }
    const s = w.structures.find((s) => s.alive && !w.allied(s.owner, this.human) &&
      Math.abs(s.x - x) <= s.half && Math.abs(s.y - y) <= s.half && this.structVisibility(s.id) > 0);
    if (s) {
      w.issue({ t: 'attack', player: this.human, units: army, target: s.id, isStruct: true });
      this.effects.marker(s.x, s.y, 'attack', s.half);
      this.audio?.order(true);
      this.action('attack');
      return;
    }
    this.commandAttackMove(x, y, queue);
  }

  /** Stop, or stand still with `hold`. */
  commandStop(hold = false): void {
    const ids = [...this.selection];
    if (ids.length) this.world.issue({ t: 'stop', player: this.human, units: ids, hold });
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
    this.world.issue({ t: 'deploy', player: this.human, units, on: this.deployNext() });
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
    this.world.issue({ t: 'stim', player: this.human, units });
    this.action('stim');
  }

  selectedBunkers(): number[] {
    return [...this.selStructs].filter((id) => this.world.structures[id].type === ST.Bunker);
  }

  commandUnload(): void {
    const bunkers = this.selectedBunkers();
    if (!bunkers.length) return;
    this.world.issue({ t: 'unload', player: this.human, bunkers });
    this.audio?.order();
  }

  /** The builder that would call a nuke at (x, y): the nearest one, like the simulation picks. -1 when there is none. */
  nukeCaller(x: number, y: number): number {
    let best = -1;
    let bestD = Infinity;
    for (const u of this.world.units) {
      if (!u.alive || u.owner !== this.human || u.type !== UT.Builder) continue;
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
    const ok = this.world.issueBuild(this.human, builders[0], struct, x, y);
    if (ok) {
      this.audio?.order();
      this.effects.marker(x, y, 'go');
    } else {
      this.audio?.error();
    }
    return ok;
  }

  commandNuke(x: number, y: number): boolean {
    const ok = this.world.issueNuke(this.human, x, y);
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
      rallies: w.structures.filter((s) => s.alive && s.owner === this.human && s.rallyX >= 0).map((s) => ({ x: s.rallyX, y: s.rallyY })),
      pings: this.pings,
    };
    this.minimap.draw(w, this.cam, view, r.time);
  }
}
