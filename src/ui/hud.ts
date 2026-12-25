import {
  NUKE, SIM_HZ, STRUCT_STATS, TIPS, UT, type Difficulty, type Mode, type UnitType,
} from '../config';
import type { Game } from '../game';
import type { Mode as Order } from '../input/input';
import { FIRST_SEAT, TEAM, playerLook } from '../render/palette';
import { quality } from '../render/quality';
import { SYMBOL, symbolCanvas } from '../render/symbols';
import { keyFor, keyLabel, onKeysChange, withKeys } from '../settings/keys';
import { teamColors, tips as tipsSetting } from '../settings/list';
import { customRows } from '../settings/rows';
import { SettingsScreen } from '../settings/screen';
import { applyUiScale } from '../settings/uiScale';
import { MatchMenu } from '../menu/match';
import { Menu } from '../menu/menu';
import { mountParts } from '../menu/pages';
import { tutorialDone } from '../tutorial';
import { OrderButtons } from './buttons';
import { CommandCard, type Cell } from './card';
import { matchLesson } from './coach';
import { fmtTime } from './format';
import { HoverCard, placementWarning } from './hover';
import { RESOURCE_ICONS, icon, type IconName } from './icons';
import { preloadPortraits } from './portraits';
import { STRUCT_ICONS, SelectionPanel } from './selection';
import { GroupTabs, type GroupId } from './tabs';
import { Lobby } from './lobby';
import { Marks } from './marks';
import { News, OrderPrompt, aboutBuilding, aboutPlayer, sign, type About, type NoticeKind, type Prompt } from './news';
import { Scoreboard } from './scoreboard';
import { TeamHud } from '../team/hud';
import { SIGNAL_WORDS } from '../team/signals';
import { TipEngine, forgetTips } from './tips';
import { Tooltip } from './tooltip';

/** What has no floor symbol gets a line icon. */
const LINE_ICONS: Record<string, IconName> = {
  bunker: 'bunker', [`u${UT.Howitzer}`]: 'howitzer', [`u${UT.Builder}`]: 'builder',
  ...Object.fromEntries(Object.entries(STRUCT_ICONS).map(([type, name]) => [`s${type}`, name])),
};

/** News with a key waits this many milliseconds before it is told again. */
const NOTICE_QUIET = 8000;

export class Hud {
  private g: Game;
  private root: HTMLElement;
  private el: Record<string, HTMLElement> = {};
  upgradesOpen = false;
  private acc = 0;
  /** Picks the advice shown during a match. A new one for every match. */
  tips!: TipEngine;
  private hover!: HoverCard;
  private tipFor = -1; // real seconds the current tip has been up
  private tipShown: TipEngine['current'] = null;
  private glowing: Element[] = [];
  private towerMine = false;
  private noticeKeys = new Map<string, number>();
  private news!: News;
  private prompt!: OrderPrompt;
  /** The player did something that changes the console: redraw it in this frame, not at the next tenth of a second. */
  private stale = false;
  private shownMinerals = 0;
  private marks: Marks;
  private card!: CommandCard;
  private buttons!: OrderButtons;
  private selection!: SelectionPanel;
  private tabs!: GroupTabs;
  settings!: SettingsScreen;
  menu!: Menu;
  /** The menu over a match, on Esc. */
  match!: MatchMenu;
  board!: Scoreboard;
  team!: TeamHud;
  private icons: Record<string, HTMLCanvasElement> = {};
  private endShown = false;
  /** Cleans up what other modules put on the end screen. */
  private stopEnd = (): void => {};
  private elimShown = false;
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
  }

  playerName(i: number): string {
    const color = playerLook(this.g.world.mode).names[i];
    if (!this.g.online) return color;
    return this.lobby.personName(i) ?? (i === 0 ? FIRST_SEAT : color);
  }

  // ------------------------------------------------------------------ DOM construction

  private build(): void {
    const r = this.root;
    r.insertAdjacentHTML('beforeend', `
      <div id="console"></div>
      <div id="resources">
        <div class="res" data-tip="Minerals. Everyone gets 5 every 3 seconds. Kills and crystals pay more.">${RESOURCE_ICONS.minerals}<span id="minerals">0</span></div>
        <div class="res" data-tip="Soldiers / room for soldiers. At the limit your bunkers wait. Each bunker and supply cache adds 5.">${RESOURCE_ICONS.soldiers}<span id="supply">0/50</span></div>
      </div>
      <div id="clockbar"><span id="clock">00:00</span></div>
      <div id="tabs"></div>
      <div id="groups"></div>
      <div id="notices"></div>
      <div id="low">
        <div id="answer"></div>
        <div id="modebar" class="hidden"></div>
        <div id="hint" class="panel hidden"><div id="hint-text"></div><button id="hint-close" class="icon-btn" data-tip="Got it">✕</button><button id="hint-off" class="link-btn">Turn off tips</button></div>
      </div>
      <div id="selpanel" class="panel"></div>
      <div id="cmdcard" data-tips></div>
      <div id="overlay" class="hidden"></div>
      <div id="tooltip" class="hidden"></div>
    `);
    for (const id of ['clock', 'minerals', 'supply', 'tabs', 'groups', 'notices', 'answer', 'modebar', 'hint', 'hint-text', 'selpanel', 'cmdcard', 'overlay']) {
      this.el[id] = document.getElementById(id)!;
    }
    this.news = new News(this.el.notices, this.el.answer);
    this.prompt = new OrderPrompt(this.el.modebar);
    this.tooltip = new Tooltip(document.getElementById('tooltip')!);
    document.getElementById('hint-close')!.addEventListener('click', () => this.tips.dismiss());
    document.getElementById('hint-off')!.addEventListener('click', () => tipsSetting.set(false));
    this.hover = new HoverCard(this.g, this.tooltip, () => tipsSetting.value && this.g.playing && !this.g.paused && !this.g.scenario);
    this.board = new Scoreboard(this.g, r, (i) => this.playerName(i));
    this.team = new TeamHud(this.g, r);
    this.settings = new SettingsScreen(r, {
      onOpen: () => {
        this.tooltip.hide();
        this.menu.aside(true);
      },
      onClose: () => {
        this.menu.aside(false);
        this.match.refresh();
      },
    }, customRows(this.g));
    onKeysChange(() => {
      this.selection.reset();
      this.el['hint-text'].dataset.id = '';
    });
    const plate = document.getElementById('console')!;
    applyUiScale(r, (scale) => {
      this.g.minimap.setScale(scale);
      this.g.cam.covered = plate.offsetHeight * scale;
      this.g.cam.clamp();
    });
    quality.onLowered = () => this.notice('Graphics lowered to keep the match smooth. You can change this in the settings', 'info');
    this.card = new CommandCard(this.g, () => this.upgradesOpen, (msg) => this.answer(msg));
    this.selection = new SelectionPanel(this.g, this.el.selpanel, () => this.upgradesOpen, (e) => this.fillIcons(e));
    this.tabs = new GroupTabs(this.g, this.el.tabs, this.el.groups, () => this.group(), (id, e) => this.g.input.group(id, e), (e) => this.fillIcons(e));
    this.el.selpanel.addEventListener('pointerdown', (e) => {
      const { type, struct } = (e.target as HTMLElement).closest<HTMLElement>('[data-type], [data-struct]')?.dataset ?? {};
      if (e.button === 0 && type) this.g.narrow({ type: +type as UnitType }, e.shiftKey);
      else if (e.button === 0 && struct) this.g.narrow({ struct: +struct }, e.shiftKey);
    });
    this.buttons = new OrderButtons(this.g, this.el.cmdcard, (i) => this.playerName(i), {
      press: (c) => { this.press(c); this.renderConsole(); },
      auto: (c) => { c.auto?.toggle(); this.g.audio?.click(); this.renderConsole(); },
      whose: (p) => { this.g.upgradesFor = p; this.g.audio?.click(); this.renderConsole(); },
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'F1') {
        e.preventDefault();
        if (!e.repeat) this.showHelp();
      }
    });
    this.lobby = new Lobby(this.g, this, r);
    this.menu = new Menu(this.g, r, this.settings);
    this.match = new MatchMenu(this.g, r, () => {
      forgetTips();
      OrderPrompt.forget();
      tipsSetting.set(true);
      this.tips = this.newTips(false);
    });
    this.readPalette();
    let first = true;
    teamColors.watch(() => {
      if (!first) this.g.repaint();
      first = false;
    });
    preloadPortraits();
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
    const symbol = (kind: number) => {
      const c = symbolCanvas(kind, 52, color);
      c.style.width = c.style.height = '26px';
      return c;
    };
    this.icons.up = symbol(SYMBOL.Upgrade);
    for (const t of [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper]) this.icons[`u${t}`] = symbol(t);
    // screens that are open keep their icons: draw them again
    this.fillIcons(this.root);
    this.selection.reset();
  }

  toggleMute(): void {
    const { audio } = this.g;
    if (!audio) return;
    audio.toggleMute();
    if (!this.match.isOpen) this.answer(audio.muted ? `Sound off. ${keyLabel(keyFor('mute'))} turns it on again` : 'Sound on', 'info');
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
    this.stopEnd();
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
    this.endShown = false;
    this.hideOverlay();
    this.match.close();
    this.menu.home();
  }

  /** Draws every [data-icon] below `root`: u0 to u3 are the floor symbols of the soldier types. */
  fillIcons(root: HTMLElement): void {
    root.querySelectorAll<HTMLElement>('[data-icon]').forEach((e) => {
      const key = e.dataset.icon!;
      const src = this.icons[key];
      if (!src) {
        const drawn = LINE_ICONS[key];
        if (drawn) e.innerHTML = icon(drawn);
        return;
      }
      const c = document.createElement('canvas');
      c.width = src.width;
      c.height = src.height;
      c.style.width = src.style.width;
      c.style.height = src.style.height;
      c.getContext('2d')!.drawImage(src, 0, 0);
      e.replaceChildren(c);
    });
  }

  hideOverlay(): void {
    this.stopEnd();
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
    this.team.update();
  }

  /** The results: when the match ends, when the player's whole team is out, or whenever a player without bunkers asks for them. */
  showEnd(winner: number, asked = false): void {
    if (this.endShown && winner < 0 && !asked) return;
    const early = winner < 0 && !this.g.teamOut; // the partner may still win this
    const me = this.g.human;
    const w = this.g.world;
    const won = winner >= 0 && w.allied(winner, me);
    const lesson = matchLesson(w, me, won, !this.g.online && this.g.options.difficulty === 'easy', (i) => this.playerName(i));
    const teams = w.mode === 'teams';
    const winners = winner < 0 ? '' : w.players.filter((p) => w.allied(p.id, winner)).map((p) => this.playerName(p.id)).join(' and ');
    const over = winner >= 0;
    this.match.close();
    this.g.intro?.cut();
    if (won) this.g.audio?.victory();
    else if (!this.elimShown && !early) this.g.audio?.defeat();
    this.endShown = this.elimShown = !early;
    const mins = Math.floor(w.time / 60);
    const secs = Math.floor(w.time % 60);
    const rows = w.players.map((p, i) => {
      const s = p.stats;
      const status = winner >= 0 && w.allied(i, winner) ? '<span class="win">Winner</span>' : p.alive ? '<span class="muted">Alive</span>' : `<span class="muted">Out at ${fmtTime(p.eliminatedTick / SIM_HZ)}</span>`;
      return `<tr class="${teams && i > 0 && w.players[i - 1].team !== p.team ? 'split' : ''}"><td><span class="dot" style="background:${TEAM[i]}"></span>${this.playerName(i)}</td><td>${status}</td><td>${s.kills}</td><td>${s.losses}</td><td>${s.mineralsEarned}</td><td>${s.bunkersBuilt}</td><td>${s.bunkersLost}</td><td>${s.structuresDestroyed}</td><td>${s.nukes}</td><td>${s.score}</td></tr>`;
    }).join('');
    const o = this.el.overlay;
    o.className = 'screen';
    o.innerHTML = `
      <div class="screen-card end ${won ? 'won' : 'lost'}">
        <h1>${won ? 'VICTORY' : early ? 'YOU ARE OUT' : 'DEFEAT'}</h1>
        <p class="tag">${won ? 'Every enemy bunker is rubble. The zone is yours.' : over ? `${winners} ${teams ? 'control' : 'controls'} the zone.` : early ? 'Your bunkers are gone, but your partner fights on.' : teams ? 'Your team has no bunkers left.' : 'All of your bunkers have fallen.'}</p>
        ${lesson.reason || lesson.advice ? `<p class="lesson">${lesson.reason} ${lesson.advice ? `<b>Next time:</b> ${withKeys(lesson.advice)}` : ''}</p>` : ''}
        <p class="small muted">Match time ${mins}:${String(secs).padStart(2, '0')}</p>
        <table class="stats"><thead><tr><th>Player</th><th></th><th>Kills</th><th>Losses</th><th>Minerals earned</th><th>Bunkers built</th><th>Bunkers lost</th><th>Buildings razed</th><th>Nukes</th><th>Score</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="end-parts"></div>
        <div class="screen-actions">
          ${this.g.online ? this.lobby.endButtons(over) : `<button id="again-btn" class="big-btn">Play again</button>
          <button id="menu-btn" class="ghost-btn">Change mode or difficulty</button>
          ${!over ? '<button id="watch-btn" class="ghost-btn">Keep watching</button>' : ''}`}
        </div>
      </div>`;
    this.stopEnd();
    this.stopEnd = mountParts('end', o.querySelector('.end-parts')!, { game: this.g, menu: this.menu, over, won });
    if (this.g.online) return this.lobby.bindEnd();
    document.getElementById('again-btn')!.addEventListener('click', () => {
      this.hideOverlay();
      this.g.restart({});
    });
    document.getElementById('menu-btn')!.addEventListener('click', () => this.showStart());
    document.getElementById('watch-btn')?.addEventListener('click', () => this.hideOverlay());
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
    this.endShown = false;
    this.elimShown = false;
    this.upgradesOpen = false;
    this.news.clear();
    this.selection.reset();
    this.tips = this.newTips();
    this.towerMine = false;
    this.onSelectionChange();
    const partners = this.g.world.partners(this.g.human);
    if (partners.length && !tipsSetting.value) this.notice(`${partners.map((p) => this.playerName(p.id)).join(' and ')} fights beside you. You see what your partner sees`, 'good', { face: aboutPlayer(partners[0].id) });
  }

  closeOverlays(): boolean {
    if (this.menu.back()) return true;
    if (this.match.isOpen) {
      if (!this.match.back()) this.g.togglePause();
      return true;
    }
    if (this.el.overlay.querySelector('.end')) return true; // its buttons are the way out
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
    return new TipEngine({ human: g.human, name: (p) => this.playerName(p), selected: () => g.selectedArmy().length }, skipBasics);
  }

  private updateTips(dt: number): void {
    const on = tipsSetting.value && !this.g.scenario?.hidesTips && !this.endShown;
    if (on && !this.g.paused && !this.g.intro?.showing) this.tips.update(dt, this.g.world);
    const tip = on ? this.tips.current : null;
    this.el.hint.classList.toggle('hidden', !tip);
    if (tip !== this.tipShown) {
      this.tipShown = tip;
      this.tipFor = 0;
      if (tip) {
        this.el['hint-text'].innerHTML = `<span class="step">${tip.def.label ?? 'Tip'}</span> ${withKeys(tip.text)}`;
        this.el.hint.classList.toggle('urgent', !!tip.def.urgent);
        this.el.hint.classList.remove('pop');
        void this.el.hint.offsetWidth;
        this.el.hint.classList.add('pop');
        this.g.audio?.click();
      }
    }
    this.showGlow();
    if (tip && this.tipFor >= 0 && this.tipFor < TIPS.pingFor && Math.floor(this.tipFor / TIPS.pingEvery) !== Math.floor((this.tipFor - dt) / TIPS.pingEvery)) {
      for (const p of this.tips.pings(this.g.world)) this.g.pings.push({ ...p, age: 0 });
    }
    this.tipFor += dt;
  }

  /** Lights the button a tip talks about. The console redraws its buttons, so look them up every time. */
  private showGlow(): void {
    const find = this.tipShown?.def.glow;
    const glow = find ? [...document.querySelectorAll(find)] : [];
    for (const e of this.glowing) if (!glow.includes(e)) e.classList.remove('tip-glow');
    for (const e of glow) e.classList.add('tip-glow');
    this.glowing = glow;
  }

  /** Tells the player when their side takes or loses the tower in the middle. */
  private updateTower(): void {
    const w = this.g.world;
    const mine = !!w.fog.towerHolders[this.g.human];
    if (mine === this.towerMine) return;
    this.towerMine = mine;
    this.notice(mine ? 'You hold the watchtower: you see the whole center' : 'You lost the watchtower', mine ? 'good' : 'info', { key: 'tower', face: sign('tower', mine ? TEAM[this.g.human] : '#c3ccd6') });
  }

  onModeChange(): void {
    this.stale = true;
    this.prompt.show(this.explain(this.g.input.mode), tipsSetting.value);
  }

  /** What the next click does while an order waits for its target. */
  private explain(m: Order): Prompt | null {
    const color = TEAM[this.g.human];
    const say = (id: IconName, name: string, text: string): Prompt => ({ id, face: sign(id, color), name, text });
    switch (m.kind) {
      case 'move': return say('move', 'Move', 'Click where they should go. A right-click does the same without the button.');
      case 'attack': return say('attack', 'Attack', 'Click the ground or the minimap. They fight everything on the way.');
      case 'patrol': return say('patrol', 'Patrol', 'Click the ground. They walk there and back and fight everything on the way.');
      case 'rally': return say('rally', 'Rally point', 'Click where new soldiers should go. A right-click does the same without the button.');
      case 'load': return say('load', 'Load', 'Click a soldier to send it into the bunker.');
      case 'repair': return say('repair', 'Repair', 'Click one of your buildings or Howitzers. Hold Shift for several.');
      case 'nuke': return say('nuke', 'Nuke', `Click a target. ${NUKE.warning > 0 ? `${NUKE.warning}s warning, hits` : 'It hits'} everything in the circle, your own side too.`);
      case 'build': return { id: 'build', face: aboutBuilding(m.struct, this.g.human), name: STRUCT_STATS[m.struct].name, text: 'Click a green spot. Hold Shift to place several.' };
      case 'signal': return { id: 'signal', face: aboutPlayer(this.g.human), name: m.signal === 'auto' ? 'Signal' : SIGNAL_WORDS[m.signal], text: 'Click the spot, on the map or the minimap. Your partner sees it.' };
      default: return null;
    }
  }

  // ------------------------------------------------------------------ command card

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
    this.el.minerals.textContent = String(this.shownMinerals);
    this.tabs.update();
    this.renderSelection();
    this.buttons.update(this.card.view(), this.allCells());
    this.marks.restore();
    this.showGlow();
    this.tooltip.update();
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
    this.card.confirmDestroy = false;
    if (this.g.selection.size || this.g.selStructs.size || this.g.looked) this.upgradesOpen = false;
  }

  private renderSelection(): void {
    this.selection.update();
  }

  /** What the player looked at in a match stays in view beside the settings. Closing them puts it back where it was. */
  private makeRoom(dt: number): void {
    const { cam, playing } = this.g;
    const to = playing ? this.settings.covers() : 0;
    cam.aside = Math.abs(to - cam.aside) < 1 ? to : cam.aside + (to - cam.aside) * (1 - Math.exp(-dt / 0.05));
  }

  // ------------------------------------------------------------------ per-frame update

  update(dt: number): void {
    this.menu.update();
    this.makeRoom(dt);
    if (!this.g.playing) return;
    if (!this.g.paused) this.team.frame(dt);
    this.marks.update();
    this.acc += dt;
    if (this.acc < 0.1) {
      // minerals only fall when something was bought, which online happens a moment after the click
      if (this.stale || this.g.world.players[this.g.focus].minerals < this.shownMinerals) this.renderConsole();
      return; // the rest follows the match at 10 Hz
    }
    const since = this.acc;
    this.acc = 0;
    const g = this.g;
    const w = g.world;
    const me = g.human;
    const p = w.players[me];
    // after a partner left: one purse, and everything of both players counted together
    const led = g.commanded.map((i) => w.players[i]).filter((q) => q.alive);
    const both = led.length ? led : [p];
    const sum = (n: (q: typeof p) => number) => both.reduce((t, q) => t + n(q), 0);
    this.el.clock.textContent = fmtTime(w.time);
    const room = sum((q) => q.supplyCap);
    this.el.supply.textContent = `${sum((q) => q.supplyUsed)}/${room}`;
    this.el.supply.style.setProperty('--digits', String(String(room).length));
    this.board.update();
    this.team.update(since);
    this.renderConsole();
    this.updateTips(since);
    this.hover.update(since);
    this.updateTower();
    this.prompt.warn(placementWarning(g));
    this.lobby.update();
    if (g.teamOut && !this.elimShown) {
      this.elimShown = true;
      this.g.audio?.defeat();
      this.showEnd(w.winner);
    }
  }
}
