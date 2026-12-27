import {
  ST, STRUCT_STATS, TIPS, type Difficulty, type Mode, type UnitType,
} from '../config';
import type { Game } from '../game';
import type { Mode as Order } from '../input/input';
import { FIRST_SEAT, TEAM_HUD as TEAM, playerLook } from '../render/palette';
import type { Words } from '../render/words';
import { keyFor, keyLabel, onKeysChange, withKeys } from '../settings/keys';
import { screenShake, teamColors, tips as tipsSetting } from '../settings/list';
import { customRows } from '../settings/rows';
import { SettingsScreen } from '../settings/screen';
import { applyUiScale } from '../settings/uiScale';
import { EndScreen } from '../menu/end';
import { MatchMenu } from '../menu/match';
import { Menu } from '../menu/menu';
import { findMatch } from '../profile/matches';
import { tutorialDone } from '../tutorial';
import { OrderButtons } from './buttons';
import { CommandCard, type Cell } from './card';
import { fmtTime, named, number } from './format';
import { HoverCard } from './hover';
import { RESOURCE_ICONS, STEEL, UNIT_ICONS, icon, type IconName, type SteelName } from './icons';
import { preloadPortraits } from './portraits';
import { preloadSigns, steelSign } from './steelSigns';
import { STRUCT_ICONS, SelectionPanel } from './selection';
import { GroupTabs, type GroupId } from './tabs';
import { Lobby } from './lobby';
import { forgetRead } from './learned';
import { Marks } from './marks';
import { News, OrderPrompt, aboutBuilding, aboutNuke, aboutPlayer, aboutSignal, aboutSoldier, drawTip, sign, type About, type Face, type NoticeKind, type Prompt } from './news';
import { Scoreboard } from './scoreboard';
import { watchShows } from './shows';
import { Steel } from './steel';
import { Bought } from './bought';
import { ReplayBar } from '../replay/bar';
import { TeamHud } from '../team/hud';
import { SIGNAL_WORDS, type Block } from '../team/signals';
import { Counter, cardHead, quoted } from './parts';
import { TipEngine, forgetTips, nextKey, type Subject } from './tips';
import { Tooltip } from './tooltip';
import { Wear } from './wear';

/** The sign for every `data-icon`: by its name, units by their type, buildings by theirs. */
const SIGNS: Record<string, SteelName> = {
  up: 'upgrade', ...Object.fromEntries(STEEL.map((name) => [name, name])),
  ...Object.fromEntries(Object.entries(UNIT_ICONS).map(([type, name]) => [`u${type}`, name])),
  ...Object.fromEntries(Object.entries(STRUCT_ICONS).map(([type, name]) => [`s${type}`, name])),
};

/** Somebody has to hold the watchtower this many real seconds before it is news. In a fight it changes hands all the time. */
const TOWER_SETTLED = 3;
/** And only its first changes are. After that the star on it and on the minimap says who holds it. */
const TOWER_NEWS = 2;
/** And it goes once the opposite has been true for this long. */
const TOWER_OVER = 1;
/** News with a key waits this many milliseconds before it is told again. */
const NOTICE_QUIET = 8000;

/** Words that stand straight on the battlefield, without a plate. Bars and numbers of the board fade in front of them. */
const BARE = '#resources, .sb-toggle, #scoreboard:is(:not(.min), .peek) .sb-list, #mates:not([hidden]) .mate.on';

export class Hud {
  private g: Game;
  private root: HTMLElement;
  private el: Record<string, HTMLElement> = {};
  upgradesOpen = false;
  /** Where the words without a plate stand, in pixels of the canvas. */
  words: readonly Words[] = [];
  private bought!: Bought;
  private acc = 0;
  /** Picks the advice shown during a match. A new one for every match. */
  tips!: TipEngine;
  private hover!: HoverCard;
  private tipFor = -1; // real seconds the current tip has been up
  private tipShown: TipEngine['current'] = null;
  private tipSteps = Infinity; // how many of its keys had done their work, the last time we looked
  /** What has a light from a tip right now, by the name of the class. */
  private lit = new Map<string, Element[]>();
  private towerOurs = false;
  private towerFor = 0;
  private towerTold = 0;
  private noticeKeys = new Map<string, number>();
  private news!: News;
  private prompt!: OrderPrompt;
  /** The player did something that changes the console: redraw it in this frame, not at the next tenth of a second. */
  private stale = false;
  /** Everything looks at the match again in the next frame. */
  private due = false;
  private shownMinerals = 0;
  private purse!: Counter;
  /** How much of the window the console covers, in pixels from below. */
  private console = 0;
  private marks: Marks;
  private card!: CommandCard;
  private buttons!: OrderButtons;
  private selection!: SelectionPanel;
  private tabs!: GroupTabs;
  /** What the console is set into: around the map and the selection, and around the orders. */
  private steel: Steel[] = [];
  settings!: SettingsScreen;
  menu!: Menu;
  /** The menu over a match, on Esc. */
  match!: MatchMenu;
  /** The end of a match, in the overlay. */
  end!: EndScreen;
  /** What the match has left on everybody's soldiers. */
  readonly wear = new Wear();
  board!: Scoreboard;
  team!: TeamHud;
  /** The controls of a replay. */
  replay!: ReplayBar;
  private tooltip!: Tooltip;
  lobby!: Lobby;
  difficulty: Difficulty = 'normal';
  mode: Mode = 'teams';

  constructor(game: Game, root: HTMLElement) {
    this.g = game;
    this.root = root;
    this.marks = new Marks(root);
    this.tips = this.newTips();
    this.build();
    watchShows(root);
  }

  playerName(i: number): string {
    const color = playerLook(this.g.world.mode).names[i];
    if (this.g.replay) return this.g.replay.tape.names[i] ?? color;
    if (!this.g.online) return color;
    return this.lobby.personName(i) ?? (i === 0 ? FIRST_SEAT : color);
  }

  // ------------------------------------------------------------------ DOM construction

  private build(): void {
    const r = this.root;
    r.insertAdjacentHTML('beforeend', `
      <div id="console"></div>
      <div id="resources">
        <div class="res" data-tip="${quoted(`${cardHead('Minerals')}Everyone gets 5 every 3 seconds. Kills and crystals pay more.`)}">${RESOURCE_ICONS.minerals}<span id="minerals">0</span></div>
        <div class="res" data-tip="${quoted(`${cardHead('Soldiers')}Yours, and how many there is room for. At the limit your bunkers wait. Each bunker and supply cache adds 5.`)}"><span class="ico" data-icon="u0" data-steel="24"></span><span id="supply"><b>0</b><i>/50</i></span></div>
      </div>
      <div id="mapbar"><div id="bought"></div><div id="clockbar" class="slab"><span id="clock">00:00</span></div></div>
      <div id="tabs"></div>
      <div id="groups"></div>
      <div id="notices"></div>
      <div id="selpanel"></div>
      <div id="low">
        <div id="answer"></div>
        <div id="lid"><div>
          <div id="modebar" class="slab lid-words hidden"></div>
          <div id="hint" class="slab lid-words hidden"><span id="hint-count"></span><button id="hint-close" data-tip="Got it">${icon('no')}</button><button id="hint-off" class="link-btn">Turn off tips</button></div>
        </div></div>
      </div>
      <div id="cmdcard" data-tips></div>
      <div id="overlay" class="hidden"></div>
      <div id="tooltip" class="hidden"><div class="slab" data-cut="tl tr br bl"></div></div>
    `);
    for (const id of ['clock', 'minerals', 'supply', 'tabs', 'groups', 'notices', 'answer', 'modebar', 'hint', 'hint-count', 'selpanel', 'cmdcard', 'overlay']) {
      this.el[id] = document.getElementById(id)!;
    }
    this.purse = new Counter(this.el.minerals);
    this.news = new News(this.el.notices, this.el.answer, (at) => this.g.inView(at.x, at.y), (i) => this.playerName(i));
    this.bought = new Bought(document.getElementById('bought')!, () => this.lookAtSteel());
    this.prompt = new OrderPrompt(this.el.modebar);
    this.tooltip = new Tooltip(document.getElementById('tooltip')!);
    document.getElementById('hint-close')!.addEventListener('click', () => this.tips.dismiss());
    document.getElementById('hint-off')!.addEventListener('click', () => tipsSetting.set(false));
    this.hover = new HoverCard(this.g, this.tooltip, document.getElementById('low')!, () => tipsSetting.value && this.g.playing && !this.g.paused && !this.g.scenario);
    this.board = new Scoreboard(this.g, r, (i) => this.playerName(i));
    this.team = new TeamHud(this.g, r);
    this.replay = new ReplayBar(this.g, r, (i) => this.playerName(i), () => this.tooltip.update());
    this.settings = new SettingsScreen(r, {
      onOpen: () => {
        this.tooltip.hide();
        this.menu.aside(true);
      },
      onClose: () => {
        this.menu.aside(false);
        this.match.refresh();
        this.redraw(); // the left side of the console is back
      },
    }, customRows(this.g));
    onKeysChange(() => {
      this.selection.reset();
    });
    this.steel = [
      new Steel(r, 'left', '#minimap-wrap, :is(#mapbar, #tabs, #groups, #low, #selpanel, #replay-bar, #replay-table, #watch) .slab', 32),
      new Steel(r, 'right', '#cmdcard .slab', 14),
    ];
    const plate = document.getElementById('console')!;
    applyUiScale(r, (scale) => {
      this.g.minimap.setScale(scale);
      this.console = this.g.cam.covered = plate.offsetHeight * scale;
      this.g.cam.clamp();
      this.selection?.reset(); // its pictures need more or fewer pixels now
      this.fillIcons(r);
      for (const s of this.steel) s.reset();
      this.end?.resize();
      this.match?.resize();
      this.settings.resize();
    });
    this.card = new CommandCard(this.g, () => this.upgradesOpen, (msg) => this.answer(msg));
    this.selection = new SelectionPanel(this.g, this.el.selpanel, this.wear, () => this.tabs.shown, () => (this.upgradesOpen ? this.buttons.pointed : null), (e) => this.fillIcons(e));
    this.tabs = new GroupTabs(this.g, this.el.tabs, this.el.groups, () => this.group(), (id, e) => this.g.input.group(id, e), (e) => this.fillIcons(e));
    this.el.selpanel.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const at = e.target as HTMLElement;
      const { type, struct } = at.closest<HTMLElement>('[data-type], [data-struct]')?.dataset ?? {};
      if (this.selection.single && !e.shiftKey) {
        if (at.closest('.portrait')) this.g.input.find(e);
      } else if (type) this.g.narrow({ type: +type as UnitType }, e.shiftKey);
      else if (struct) this.g.narrow({ struct: +struct }, e.shiftKey);
    });
    this.buttons = new OrderButtons(this.g, this.el.cmdcard, (i) => this.playerName(i), {
      press: (c) => { this.press(c); this.renderConsole(); },
      auto: (c) => { c.auto?.toggle(); this.g.audio?.click(); this.renderConsole(); },
      whose: (p) => { this.g.upgradesFor = p; this.g.audio?.click(); this.renderConsole(); },
      point: () => this.redraw(),
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'F1') {
        e.preventDefault();
        if (!e.repeat) this.showHelp();
      }
    });
    this.end = new EndScreen(this.g, this.el.overlay);
    this.lobby = new Lobby(this.g, this, r);
    this.menu = new Menu(this.g, r, this.settings);
    this.match = new MatchMenu(this.g, r, () => {
      forgetTips();
      forgetRead();
      tipsSetting.set(true);
      this.tips = this.newTips(false);
    });
    this.readPalette();
    screenShake.watch(() => r.classList.toggle('calm', !screenShake.value));
    let first = true;
    teamColors.watch(() => {
      r.classList.toggle('safe-colors', teamColors.value === 'safe');
      if (!first) this.g.repaint();
      first = false;
    });
    preloadPortraits(this.g.skins[this.g.human]);
    preloadSigns();
  }

  readPalette(): void {
    // the same symbols as on the floor and on the bunker roofs
    this.tint(TEAM[this.g.human], true);
    this.menu.redraw();
  }

  /** Puts everything that belongs to the player in their color. */
  tint(color: string, again = false): void {
    // on the root, because the variables mixed from this one live there
    const { style } = document.documentElement;
    if (!again && style.getPropertyValue('--you') === color) return;
    style.setProperty('--you', color);
    // screens that are open keep their icons: draw them again
    this.fillIcons(this.root);
    this.selection.reset();
  }

  toggleMute(): void {
    const { audio } = this.g;
    if (!audio) return;
    audio.toggleMute();
    if (!this.match.isOpen) this.answer(audio.muted ? 'Sound off. {mute} turns it on again' : 'Sound on', 'info');
    this.match.refresh();
  }

  /** Shared control was switched; online that is a moment after the click. */
  sharingChanged(): void {
    this.match.refresh();
  }

  // ------------------------------------------------------------------ screens

  /** Shows a full screen with this content. */
  screen(html: string): HTMLElement {
    this.menu.close();
    this.match.close();
    this.g.intro?.cut();
    this.end.close();
    this.el.overlay.className = 'screen';
    this.el.overlay.innerHTML = html;
    return this.el.overlay;
  }

  overlayHas(selector: string): boolean {
    return this.el.overlay.querySelector(selector) !== null;
  }

  /** The main menu. */
  showStart(): void {
    this.g.showStage();
    this.end.reset();
    this.hideOverlay();
    this.match.close();
    this.menu.home();
  }

  /** Draws the sign of every [data-icon] below `root`: in the text color there, or as a piece of steel where `data-steel` says how large. It is red with `data-red`. */
  fillIcons(root: HTMLElement): void {
    root.querySelectorAll<HTMLElement>('[data-icon]').forEach((e) => {
      const name = SIGNS[e.dataset.icon!];
      if (!name) return;
      if (e.dataset.steel) e.replaceChildren(steelSign(name, +e.dataset.steel, 'red' in e.dataset));
      else e.innerHTML = icon(name);
    });
  }

  /** Back to where the match stands in the history, or to the main menu. */
  leaveReplay(): void {
    const id = this.g.replay?.tape.id;
    this.showStart();
    if (id && findMatch(id)) this.menu.open('match', id);
  }

  hideOverlay(): void {
    this.end.close();
    this.el.overlay.className = 'hidden';
    this.el.overlay.innerHTML = '';
  }

  /** F1: the list of controls during a match, and How to play in the menu. */
  showHelp(): void {
    if (!this.g.playing) {
      if (this.menu.isOpen) this.menu.go('learn');
    } else if (!this.menu.isOpen && this.el.overlay.className === 'hidden') this.match.toggleControls();
  }

  /** Esc during an online match, which cannot be paused. */
  toggleOnlineMenu(): void {
    this.onPause(!this.match.isOpen);
  }

  onPause(paused: boolean): void {
    if (paused) this.match.open();
    else this.match.close();
  }

  /** The player has nothing left to command: the console goes away (src/team/watch.ts). */
  onFall(): void {
    this.upgradesOpen = false;
    this.g.input.setMode({ kind: 'normal' });
    this.onCommand();
  }

  /** The player commands other armies than before, or none. All parts of the console change in the same frame, or they would stand on top of each other for a moment. */
  onCommand(): void {
    this.due = true;
  }

  /** The results: when the match ends, when the player's whole team is out, or whenever a player without bunkers asks for them. */
  showEnd(winner: number, asked = false): void {
    this.settings.close();
    this.match.close();
    this.g.intro?.cut();
    this.end.show(winner, asked);
  }

  /** A menu or a full screen card covers the match, so orders must not reach it. */
  get screenOpen(): boolean {
    return this.match.isOpen || !!this.g.intro?.showing || this.el.overlay.className !== 'hidden';
  }

  onRestart(): void {
    this.menu.close();
    this.onPause(false);
    this.noticeKeys.clear();
    this.tint(TEAM[this.g.human]);
    this.end.reset();
    this.upgradesOpen = false;
    this.news.clear();
    this.bought.clear();
    this.selection.reset();
    this.selection.prepare();
    preloadPortraits(this.g.skins[this.g.human]);
    this.tips = this.newTips();
    this.towerOurs = false;
    this.towerFor = this.towerTold = 0;
    this.purse.set(this.g.world.players[this.g.focus].minerals, true);
    this.onSelectionChange();
    const partners = this.g.world.partners(this.g.human);
    if (partners.length && !tipsSetting.value && !this.g.replay) this.notice(`${partners.map((p) => named(p.id)).join(' and ')} fights beside you. You see what your partner sees`, 'good', { face: aboutPlayer(this.g, partners[0].id) });
  }

  /** Enter presses the one big button of the menu or the results, unless Tab has picked another one. */
  confirm(): boolean {
    const now = document.activeElement;
    if (now && now !== document.body && now.getAttribute('role') !== 'radio') return false;
    // online, Enter is the chat's on the end screen
    const screen = this.menu.isOpen ? '#menu main' : this.end.isOpen && !this.g.online ? '#overlay' : '';
    const button = screen && document.querySelector<HTMLElement>(`${screen} :is(.big-btn, .end-main)`);
    if (button) button.click();
    return !!button;
  }

  closeOverlays(): boolean {
    if (this.menu.back()) return true;
    if (this.match.isOpen) {
      if (!this.match.back()) this.g.togglePause();
      return true;
    }
    if (this.end.isOpen) return true; // its buttons are the way out
    if (this.upgradesOpen || this.card.confirmDestroy) {
      this.upgradesOpen = this.card.confirmDestroy = false;
      this.stale = true;
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ notices and hints

  /** News of the match, at the top of the screen, if possible with a picture of what it is about and the place. */
  notice(msg: string, kind: NoticeKind = 'info', about: About = {}): void {
    if (about.key) {
      const last = this.noticeKeys.get(about.key) ?? -Infinity;
      if (performance.now() - last < NOTICE_QUIET) return;
      this.noticeKeys.set(about.key, performance.now());
    }
    this.news.show(msg, kind, about);
  }

  /** The camera goes where the player is needed, or to the latest news they have not looked at. False when there is none. */
  answerCall(): boolean {
    const at = this.news.call;
    if (at) this.g.cam.look(at.x, at.y);
    return !!at;
  }

  /** Where the parts of the console stand, in window pixels. */
  get consoles(): Block[] {
    return this.steel.flatMap((s) => s.taken);
  }

  /** How far down the news reaches, in HUD pixels. */
  get newsReach(): number {
    return this.news.reach;
  }

  /** Why what the player just tried did not work, or what to do instead. It stands above the console, where they clicked. */
  answer(msg: string, kind: NoticeKind = 'warn'): void {
    this.news.answer(msg, kind);
    if (msg.startsWith('Not enough minerals')) this.marks.add('#minerals', 'flash-bad'); // shows where they are counted
  }

  /** A player action, by name: closes the tip that asked for it. */
  hint(action: string): void {
    this.tips.onAction(action);
  }

  private newTips(skipBasics = tutorialDone()): TipEngine {
    const g = this.g;
    return new TipEngine({ human: g.human, easy: g.options.difficulty === 'easy', name: (p) => g.shortName(p), selected: () => g.selectedArmy().length }, skipBasics);
  }

  private updateTips(dt: number): void {
    const on = tipsSetting.value && !this.g.scenario?.hidesTips && !this.g.replay && !this.end.told;
    if (on && !this.g.paused && !this.g.intro?.on) this.tips.update(dt, this.g.world, this.news.told);
    const tip = on ? this.tips.current : null;
    this.el.hint.classList.toggle('hidden', !tip);
    if (tip !== this.tipShown) {
      this.tipShown = tip;
      this.tipFor = 0;
      this.tipSteps = Infinity;
      if (tip) {
        for (const old of this.el.hint.querySelectorAll('.notice-face, p')) old.remove();
        this.el.hint.prepend(...drawTip(this.about(tip.about), tip.def.label, withKeys(tip.text)));
        this.el.hint.classList.toggle('trouble', tip.trouble);
        this.g.audio?.click();
      }
    }
    if (tip && this.el.hint.matches(':hover')) this.tips.followed = true; // on its way to a button of the tip, which must not go away under the mouse
    this.el.hint.classList.toggle('read', !!tip && this.tipFor > tip.read && !this.tips.waits);
    this.showGlow();
    if (tip) this.showCount();
    const every = tip && this.tipFor > tip.read ? TIPS.pingLater : TIPS.pingEvery;
    if (tip && this.tipFor >= 0 && Math.floor(this.tipFor / every) !== Math.floor((this.tipFor - dt) / every)) {
      for (const p of this.tips.pings(this.g.world)) this.g.pings.push({ ...p, age: 0 });
    }
    this.tipFor += dt;
  }

  /** What a tip waits for, beside its words: the same sign and numbers as at the top right of the screen. */
  private showCount(): void {
    const box = this.el['hint-count'];
    const what = this.tips.count(this.g.world);
    const of = what ? `${what.of} ${what.need}` : '';
    if (box.dataset.of !== of) {
      box.dataset.of = of;
      box.innerHTML = what ? `${what.of === 'minerals' ? RESOURCE_ICONS.minerals : '<span data-icon="u0" data-steel="24"></span>'}<b></b><i>/${number(what.need)}</i>` : '';
      this.fillIcons(box);
    }
    const n = what && number(what.have);
    if (n && box.querySelector('b')!.textContent !== n) box.querySelector('b')!.textContent = n;
  }

  /** The picture in front of a tip, or of a lesson of the tutorial. */
  about(s: Subject): Face {
    const { human, world } = this.g;
    if (s === 'partner') return aboutPlayer(this.g, world.partners(human)[0]?.id ?? human);
    if ('sign' in s) return sign(s.sign, '#c6cfda');
    if ('nuke' in s) return aboutNuke(s.owner);
    if ('owner' in s) return 'unit' in s ? aboutSoldier(this.g, s.unit, s.owner) : aboutBuilding(s.struct, s.owner);
    const foe = world.players.find((p) => p.alive && !world.allied(p.id, human));
    return { picture: s.show, color: TEAM[s.foe && foe ? foe.id : human] };
  }

  /**
   * Lights what a tip talks about, and the key to press next: among its words and on the tab or the order that it presses.
   * The console redraws its buttons, so look them up every time. Nothing is lit while help with an order stands in the tip's place.
   */
  private showGlow(): void {
    const keys = this.tipShown ? [...this.el.hint.querySelectorAll<HTMLElement>('kbd')] : [];
    const next = nextKey(keys.map((k) => k.dataset.does ?? ''), (id) => this.isDone(id));
    const steps = next < 0 ? keys.length : next;
    if (steps > this.tipSteps) this.tips.followed = true;
    this.tipSteps = steps;
    keys.forEach((k, i) => k.classList.toggle('spent', i < steps));
    const tip = this.el.modebar.classList.contains('hidden') ? this.tipShown?.def : undefined;
    const { does } = (tip && keys[next]?.dataset) ?? {};
    const button = does && (GroupTabs.has(does) ? GroupTabs.selector(does) : OrderButtons.selector(does));
    this.light('next', [...(tip && keys[next] ? [keys[next]] : []), ...(button ? this.root.querySelectorAll(`${button} > kbd`) : [])]);
    this.light('tip-glow', tip?.glow ? [...document.querySelectorAll(tip.glow)] : []);
  }

  /** These elements have the class, and no others. */
  private light(name: string, all: Element[]): void {
    for (const e of this.lit.get(name) ?? []) if (!all.includes(e)) e.classList.remove(name);
    for (const e of all) e.classList.add(name);
    this.lit.set(name, all);
  }

  /** Whether what a key does is the case by now: its group is open, or its order waits for a click. */
  private isDone(id: string): boolean {
    if (!GroupTabs.has(id)) {
      const button = OrderButtons.selector(id);
      return !!button && !!this.root.querySelector(`${button}.aiming`);
    }
    return this.group() === id && !(id === 'army' && this.tips.leftBehind(this.g.world));
  }

  /** Tells the player when their side takes or loses the tower in the middle. What a partner sees from it, they see as well. */
  private updateTower(dt: number): void {
    const { replay, human: me, world: w } = this.g;
    if (replay) return;
    const team = [me, ...w.partners(me).map((p) => p.id)];
    const holder = team.find((i) => w.fog.towerHolders[i]);
    const ours = holder !== undefined;
    this.towerFor = ours === this.towerOurs ? 0 : this.towerFor + dt;
    if (this.towerFor < TOWER_SETTLED) return;
    this.towerFor = 0;
    this.towerOurs = ours;
    if (++this.towerTold > TOWER_NEWS) return;
    const still = () => this.towerOurs === ours && this.towerFor < TOWER_OVER;
    if (!ours) this.notice(`${team.length > 1 ? 'Your team' : 'You'} lost the watchtower`, 'info', { face: sign('tower', '#c3ccd6'), still });
    else this.notice(holder === me ? 'You hold the watchtower. You see the whole center' : `${named(holder)} holds the watchtower. You both see the whole center`, 'good', { face: sign('tower', TEAM[holder]), still });
  }

  onModeChange(): void {
    this.stale = true;
    this.prompt.show(this.explain(this.g.input.mode), tipsSetting.value && !this.g.scenario?.hidesTips);
  }

  /** What the next click does while an order waits for its target. */
  private explain(m: Order): Prompt | null {
    const color = TEAM[this.g.human];
    const say = (id: IconName, name: string, text: string): Prompt => ({ id, face: sign(id, color), name, text });
    switch (m.kind) {
      case 'move': return say('move', 'Move', '{LMB} click a spot. Or just {RMB} right-click it.');
      case 'attack': return say('attack', 'Attack', '{LMB} click the ground or a bunker on the minimap.');
      case 'patrol': return say('patrol', 'Patrol', '{LMB} click a spot. They walk there and back.');
      case 'rally': return say('rally', 'Rally', '{LMB} click where new soldiers should go.');
      case 'load': return say('load', 'Load', '{LMB} click a soldier to send it inside.');
      case 'repair': return say('repair', 'Repair', '{LMB} click a building or a Howitzer.');
      case 'nuke': return { ...say('nuke', 'Nuke', '{LMB} click a target. It hits your own side, too.'), face: aboutNuke(this.g.human) };
      case 'build': return { id: 'build', face: aboutBuilding(m.struct, this.g.human), name: STRUCT_STATS[m.struct].name, text: `{LMB} click where it is green.${m.struct === ST.Turret ? '' : ' {Shift} for several.'}` };
      case 'signal': return { id: 'signal', face: aboutSignal(m.signal === 'auto' ? 'look' : m.signal, this.g.human), name: m.signal === 'auto' ? 'Signal' : SIGNAL_WORDS[m.signal], text: '{LMB} click the ground or the minimap.' };
      default: return null;
    }
  }

  // ------------------------------------------------------------------ command card

  /** An upgrade is done. Whoever has the upgrades open sees it on its button. */
  onUpgrade(id: string, level: number): void {
    if (!this.upgradesOpen) this.bought.show(id, level);
  }

  toggleUpgrades(): void {
    if (this.g.fallen) return;
    const open = !this.upgradesOpen;
    if (open) {
      this.g.clearSelection();
      this.g.action('upgrades');
    }
    this.upgradesOpen = open;
    this.stale = true;
    this.g.audio?.click();
  }

  /** A group was picked with its key or its tab. */
  pressTab(id: string): void {
    this.marks.add(GroupTabs.selector(id), 'pressed');
  }

  /** The selection was put into one of the player's own groups. */
  groupKept(id: string): void {
    this.renderConsole(); // the tab may have to appear first
    this.marks.add(GroupTabs.selector(id), 'flash-ok');
  }

  /** A letter key: presses the button of the command card that shows it. */
  handleCardKey(key: string): boolean {
    const c = this.allCells().find((x) => x.bound === key);
    if (c) this.press(c);
    return !!c;
  }

  private allCells(): Cell[] {
    return this.upgradesOpen ? [...this.card.cells(), ...this.card.extras()] : this.card.cells();
  }

  private press(c: Cell): void {
    const { input } = this.g;
    const button = this.button(c.key);
    this.stale = true;
    if (c.blocked) {
      this.marks.add(button, 'flash-bad');
      this.answer(c.blocked);
      this.g.audio?.error();
      return;
    }
    this.marks.add(button, 'pressed');
    const before = input.mode;
    c.run();
    if (input.mode !== before) this.g.audio?.click();
    else input.setMode({ kind: 'normal' }); // this order replaces one that was still waiting for its target
  }

  private button(key: string): string {
    return `#cmdcard[data-view="${this.card.view()}"] [data-key="${key}"]`;
  }

  buyUpgrade(id: string): void {
    const ok = this.g.act({ t: 'upgrade', player: this.g.focus, id });
    this.marks.add(`#cmdcard [data-up="${id}"]`, ok ? 'flash-ok' : 'flash-bad');
    if (!ok) this.g.audio?.error();
  }

  /** Tabs, selection and orders. */
  private renderConsole(): void {
    this.stale = false;
    this.shownMinerals = this.g.world.players[this.g.focus].minerals;
    this.purse.set(this.shownMinerals);
    this.tabs.update();
    this.renderSelection();
    this.buttons.update(this.card.view(), this.allCells());
    this.marks.restore();
    this.showGlow();
    this.tooltip.update();
    this.lookAtSteel();
  }

  /** A part of the console comes or goes, and the steel around it follows. */
  private lookAtSteel(): void {
    for (const s of this.steel) s.look();
  }

  // ------------------------------------------------------------------ selection panel

  /** The group whose orders are on the command card. */
  private group(): GroupId | null {
    if (!this.g.mine(this.g.focus)) return null; // the army of a partner who shares control is in none of them
    const view = this.card.view();
    if (view === 'army') return this.g.selectedHowitzers().length === this.g.selection.size ? 'howitzers' : 'army';
    return view === 'bunker' ? 'bunkers' : view === 'builder' || view === 'upgrades' ? view : null;
  }

  /** The console shows what the player just did in the next frame, not with the next look at the match. */
  redraw(): void {
    this.stale = true;
  }

  onSelectionChange(): void {
    this.stale = true;
    if (!this.card) return;
    this.selection.pick();
    this.card.confirmDestroy = false;
    if (this.g.selection.size || this.g.selStructs.size || this.g.looked) this.upgradesOpen = false;
  }

  private renderSelection(): void {
    this.selection.update();
  }

  /** What the player looked at in a match stays in view beside the settings or the results. Closing them puts it back where it was. */
  private makeRoom(dt: number): void {
    const { cam, playing } = this.g;
    cam.covered = this.end.isOpen ? this.end.covered() : this.console;
    const to = playing ? this.settings.covers() : 0;
    cam.aside = Math.abs(to - cam.aside) < 1 ? to : cam.aside + (to - cam.aside) * (1 - Math.exp(-dt / 0.05));
  }

  // ------------------------------------------------------------------ per-frame update

  update(dt: number): void {
    this.menu.update();
    if (!this.g.replay) this.replay.update(); // takes it away, also in the menu
    this.makeRoom(dt);
    this.settings.frame();
    if (!this.g.playing) return;
    this.end.update(dt);
    this.news.update({ key: keyLabel(keyFor('center')), does: 'look' });
    if (!this.g.paused && !this.end.isOpen) this.team.frame(dt);
    this.replay.frame(dt);
    this.marks.update();
    if (!this.g.paused) this.selection.frame(dt);
    this.purse.frame(dt);
    this.acc += dt;
    if (this.acc >= 0.1 || this.due) {
      this.follow(this.acc);
      this.acc = 0;
      this.due = false;
    } else if (this.stale || this.g.world.players[this.g.focus].minerals < this.shownMinerals) this.renderConsole(); // minerals only fall when something was bought, which online happens a moment after the click
    for (const s of this.steel) s.frame();
    this.match.frame();
  }

  /** What follows the match at 10 Hz. */
  private follow(since: number): void {
    const g = this.g;
    // first, while nothing has changed yet that the browser would have to lay out for it
    this.words = [...this.root.querySelectorAll(BARE)].map((e) => e.getBoundingClientRect()).filter((box) => box.width);
    const w = g.world;
    const me = g.human;
    const p = w.players[me];
    // after a partner left: one purse, and everything of both players counted together
    const led = g.commanded.map((i) => w.players[i]).filter((q) => q.alive);
    const both = led.length ? led : [p];
    const sum = (n: (q: typeof p) => number) => both.reduce((t, q) => t + n(q), 0);
    this.el.clock.textContent = fmtTime(w.time);
    const room = sum((q) => q.supplyCap);
    const [used, most] = this.el.supply.children;
    const count = sum((q) => q.supplyUsed);
    used.textContent = String(count);
    most.textContent = `/${room}`;
    this.el.supply.dataset.all = `${count}/${room}`;
    this.el.supply.classList.toggle('full', count >= room);
    this.el.supply.style.setProperty('--digits', String(String(room).length));
    this.board.update();
    this.replay.update();
    this.match.update();
    this.team.update(since);
    this.wear.look(w);
    this.renderConsole();
    this.updateTips(since);
    this.hover.update(since);
    this.updateTower(since);
    this.lobby.update();
  }
}
