import { BRAND } from '../brand';
import {
  AI, MODES, NUKE, RING_NAMES, RING_SPAWN, SIM_HZ, ST, STRUCT_STATS, TIPS, TRADE, UNIT_STATS, UPGRADES, UT, type Difficulty, type Mode, type UnitType,
} from '../config';
import type { Game } from '../game';
import { TEAM, playerLook } from '../render/palette';
import { quality } from '../render/quality';
import { SYMBOL, symbolCanvas } from '../render/symbols';
import { Order } from '../sim/entities';
import { keyFor, keyLabel, onKeysChange, withKeys } from '../settings/keys';
import { teamColors, tips as tipsSetting } from '../settings/list';
import { customRows } from '../settings/rows';
import { SettingsScreen } from '../settings/screen';
import { applyUiScale, uiScale } from '../settings/uiScale';
import { startTutorial, tutorialDone } from '../tutorial';
import { CommandCard, bunkerStatus, type Cell } from './card';
import { matchLesson } from './coach';
import { fmtTime } from './format';
import { HoverCard, placementWarning } from './hover';
import { cardIcon, icon, type IconName } from './icons';
import { portrait, preloadPortraits } from './portraits';
import { Lobby } from './lobby';
import { TipEngine, forgetTips } from './tips';

type NoticeKind = 'info' | 'good' | 'warn' | 'bad' | 'big';

/** The hotkeys on the tabs, left to right. */
const TAB_KEYS = ['army', 'bunkers', 'builder', 'upgrades', 'howitzers'];

/** Seat 0 is called "You" in the config, which is wrong for everybody else in an online match. */
const FIRST_SEAT = 'Azure';

/** What has no floor symbol gets a line icon. */
const LINE_ICONS: Record<string, IconName> = { bunker: 'bunker', [`u${UT.Howitzer}`]: 'howitzer', [`u${UT.Builder}`]: 'builder' };

/** Pressing the same unusable button again repeats its reason after this many milliseconds. */
const BUTTON_QUIET = 3000;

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
  private tipShown: object | null = null;
  private glowing: Element[] = [];
  private goalHtml = '';
  private towerMine = false;
  private noticeKeys = new Map<string, number>();
  private lastSelKey = '';
  private lastCardKey = '';
  private card!: CommandCard;
  settings!: SettingsScreen;
  /** The settings screen paused a running match and has to start it again. */
  private resumeAfter = false;
  private cells: Cell[] = [];
  private boardOpen = true;
  private boardHtml = '';
  private icons: Record<string, HTMLCanvasElement> = {};
  private endShown = false;
  private elimShown = false;
  private tooltip!: HTMLElement;
  lobby!: Lobby;
  difficulty: Difficulty = 'normal';
  mode: Mode = 'teams';

  constructor(game: Game, root: HTMLElement) {
    this.g = game;
    this.root = root;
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
      <div id="topleft"><button id="help-btn" class="icon-btn" data-tip="Controls (F1)">${icon('help')}</button><button id="mute-btn" class="icon-btn" data-tip="Mute sound (M)"></button><button id="settings-btn" class="icon-btn" aria-label="Settings" data-tip="Settings">${icon('settings')}</button><button id="pause-btn" class="icon-btn" data-tip="Pause (Esc)">${icon('pause')}</button><div id="fps"></div></div>
      <div id="resources" class="panel">
        <div class="res" data-tip="Minerals. Everyone gets 5 every 3 seconds. Kills and crystals pay more."><span class="gem"></span><span id="minerals">0</span></div>
        <div class="res" data-tip="Soldiers / room for soldiers. At the limit your bunkers wait. Each bunker and supply cache adds 5."><span class="sup">${icon('supply')}</span><span id="supply">0/50</span></div>
        <div class="res" id="nukes-res" data-tip="Nukes ready to use. Only your Builder can call one."><span class="nuk">${icon('nuke')}</span><span id="nukes">1</span></div>
        <button id="board-btn" data-tip="Show or hide the scoreboard">Scoreboard</button>
      </div>
      <div id="players" class="panel"></div>
      <div id="clockbar"><span id="clock">00:00</span></div>
      <div id="tabs"></div>
      <div id="notices"></div>
      <div id="goal" class="hidden" data-tip="Every square is a bunker of that color. A team is out when it has none left."></div>
      <div id="hint" class="panel hidden"><div id="hint-text"></div><button id="hint-close" class="icon-btn" data-tip="Got it">✕</button><button id="hint-off" class="link-btn">Turn off tips</button></div>
      <div id="selpanel" class="panel"><div id="sel-title"></div><div id="sel-body"></div><div id="sel-badges"></div></div>
      <div id="cmdcard" class="panel"></div>
      <div id="modebar" class="hidden"></div>
      <div id="overlay" class="hidden"></div>
      <div id="tooltip" class="hidden"></div>
    `);
    for (const id of ['topleft', 'clock', 'players', 'minerals', 'supply', 'nukes', 'nukes-res', 'board-btn', 'tabs', 'notices', 'hint', 'hint-text', 'goal', 'selpanel',
      'sel-title', 'sel-body', 'sel-badges', 'cmdcard', 'overlay', 'modebar', 'fps', 'mute-btn', 'pause-btn', 'help-btn']) {
      this.el[id] = document.getElementById(id)!;
    }
    this.tooltip = document.getElementById('tooltip')!;
    document.getElementById('hint-close')!.addEventListener('click', () => this.tips.dismiss());
    document.getElementById('hint-off')!.addEventListener('click', () => tipsSetting.set(false));
    new ResizeObserver(() => this.fitTabs()).observe(this.el.tabs);
    this.hover = new HoverCard(this.g, this.tooltip, () => tipsSetting.value && this.g.playing && !this.g.paused && !this.g.scenario);
    this.el['mute-btn'].addEventListener('click', () => {
      this.g.audio?.toggleMute();
      this.refreshMute();
    });
    this.el['pause-btn'].addEventListener('click', () => this.g.togglePause());
    this.el['help-btn'].addEventListener('click', () => this.showHelp());
    this.el['board-btn'].addEventListener('click', () => this.toggleBoard());
    // on press, not click: the board redraws often enough to swallow the release
    this.el.players.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('.give');
      if (b) this.g.sendMinerals(Number(b.dataset.to));
    });
    this.settings = new SettingsScreen(r, {
      onOpen: () => {
        this.tooltip.classList.add('hidden');
        this.resumeAfter = this.g.playing && !this.g.paused && !this.g.online;
        if (this.resumeAfter) this.g.togglePause();
      },
      onClose: () => {
        if (this.resumeAfter && this.g.paused) this.g.togglePause();
      },
    }, customRows(this.g));
    document.getElementById('settings-btn')!.addEventListener('click', () => this.settings.open());
    onKeysChange(() => {
      this.lastSelKey = this.lastCardKey = '';
      this.el['hint-text'].dataset.id = '';
    });
    applyUiScale(r, (scale) => this.g.minimap.setScale(this.g.world, scale));
    quality.onLowered = () => this.notice('Graphics lowered to keep the match smooth. You can change this in the settings', 'info');
    this.card = new CommandCard(this.g, () => this.upgradesOpen, (msg) => this.notice(msg, 'warn', msg, BUTTON_QUIET));
    // pointerdown, so a redraw between press and release never swallows a click
    this.el.cmdcard.addEventListener('pointerdown', (e) => {
      const who = (e.target as HTMLElement).closest<HTMLElement>('[data-whose]');
      if (who) {
        this.g.upgradesFor = Number(who.dataset.whose);
        this.g.audio?.click();
        this.renderCard();
        return;
      }
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cell]');
      const c = b && this.cells[Number(b.dataset.cell)];
      if (!c) return;
      e.preventDefault();
      if (e.button === 2) {
        c.auto?.toggle();
        this.g.audio?.click();
      } else this.press(c);
      this.renderCard();
    });
    this.el.tabs.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
      if (!b) return;
      e.preventDefault();
      [() => this.g.selectArmy(), () => this.g.selectBunkers(), () => this.g.selectBuilders(), () => this.toggleUpgrades(), () => this.g.selectHowitzers()][Number(b.dataset.tab) - 1]();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'F1') {
        e.preventDefault();
        if (!e.repeat) this.showHelp();
      }
    });
    // tooltips for anything with data-tip
    document.addEventListener('mouseover', (e) => {
      const t = (e.target as HTMLElement).closest?.('[data-tip]') as HTMLElement | null;
      if (!t) {
        this.tooltip.classList.add('hidden');
        return;
      }
      this.tooltip.innerHTML = t.dataset.tip ?? '';
      this.tooltip.classList.remove('hidden');
      // the HUD can be scaled: work in its own pixels
      const k = uiScale();
      const at = t.getBoundingClientRect();
      const rect = { left: at.left / k, top: at.top / k, bottom: at.bottom / k, width: at.width / k };
      const tw = this.tooltip.offsetWidth;
      const th = this.tooltip.offsetHeight;
      let x = rect.left + rect.width / 2 - tw / 2;
      let y = rect.top - th - 8;
      if (y < 8) y = rect.bottom + 8;
      x = Math.max(8, Math.min(window.innerWidth / k - tw - 8, x));
      this.tooltip.style.left = `${x}px`;
      this.tooltip.style.top = `${y}px`;
    });
    this.lobby = new Lobby(this.g, this, r);
    this.readPalette();
    let first = true;
    teamColors.watch(() => {
      if (!first) this.g.repaint();
      first = false;
    });
    preloadPortraits();
    this.refreshMute();
  }

  readPalette(): void {
    // the same symbols as on the floor and on the bunker roofs
    this.tint(TEAM[this.g.human], true);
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
    // the start screen keeps its icons and team samples: draw them again
    this.fillIcons(this.root);
    this.root.querySelectorAll<HTMLElement>('[data-dots]').forEach((e) => (e.innerHTML = modeDots(e.dataset.dots as Mode)));
    this.lastSelKey = this.lastCardKey = this.boardHtml = '';
    delete this.el.tabs.dataset.key;
  }

  refreshMute(): void {
    const m = this.g.audio?.muted;
    this.el['mute-btn'].innerHTML = icon(m ? 'muted' : 'sound');
    this.el['mute-btn'].classList.toggle('off', !!m);
  }

  toggleBoard(): void {
    this.boardOpen = !this.boardOpen;
    this.el.players.classList.toggle('hidden', !this.boardOpen);
  }

  // ------------------------------------------------------------------ screens

  /** Shows a full screen with this content. */
  screen(html: string): HTMLElement {
    this.el.overlay.className = 'screen';
    this.el.overlay.innerHTML = html;
    return this.el.overlay;
  }

  overlayHas(selector: string): boolean {
    return this.el.overlay.querySelector(selector) !== null;
  }

  showStart(): void {
    this.g.endScenario();
    this.endShown = false;
    const fresh = !tutorialDone();
    const o = this.el.overlay;
    o.className = 'screen';
    const rings = [0, 1, 2, 3].map((ring) => {
      const t = RING_SPAWN[ring];
      return `<div class="ring-tile r${ring}" data-tip="${RING_NAMES[ring]}: ${UNIT_STATS[t].blurb.replace(/"/g, '&quot;')}"><span class="ico" data-icon="u${t}"></span><b>${UNIT_STATS[t].plural}</b></div>`;
    }).join('<i>›</i>');
    o.innerHTML = `
      <div class="screen-card start">
        <h1>${BRAND.title[0]}<span>${BRAND.title[1]}</span></h1>
        <p class="tag">${BRAND.tagline}</p>
        <div class="goal-cards">
          <div class="goal-card">${icon('bunker')}<p>Your bunker makes soldiers <b>for free</b>, all the time.</p></div>
          <div class="goal-card"><span class="gem"></span><p>Kills pay <b>minerals</b>. Buy upgrades and more bunkers.</p></div>
          <div class="goal-card foe">${icon('destroy')}<p><b>Destroy every enemy bunker</b> to win.</p></div>
        </div>
        <div class="ring-strip"><span>Edge of the map</span>${rings}<span>Center: strongest</span></div>
        <div class="tut-entry ${fresh ? 'fresh' : ''}">
          <div class="tut-entry-text"><b>${fresh ? 'New here?' : 'Tutorial'}</b>Learn by playing a short guided match. It takes about 3 minutes.</div>
          <button id="tut-btn" class="${fresh ? 'big-btn' : 'ghost-btn'}">${fresh ? 'Start tutorial' : 'Replay tutorial'}</button>
        </div>
        <h3>Mode</h3>
        <div class="diff modes">
          <button data-m="teams">Teams<i class="pairs" data-dots="teams">${modeDots('teams')}</i><small>You and an AI partner against three pairs</small></button>
          <button data-m="ffa">Free for all<i class="pairs" data-dots="ffa">${modeDots('ffa')}</i><small>You alone against three AIs</small></button>
        </div>
        <h3>Difficulty</h3>
        <div class="diff levels">
          <button data-d="easy">Easy<small>Best for a first match</small></button>
          <button data-d="normal">Normal<small>Fair fight, no cheats</small></button>
          <button data-d="hard">Hard<small>Sharp and aggressive</small></button>
        </div>
        <div class="screen-actions"><button id="start-btn" class="${fresh ? 'ghost-btn' : 'big-btn'}">${fresh ? 'Skip it and start a match' : 'Start match'}</button>${this.lobby.entry()}</div>
        <p class="start-foot"><label class="tips-toggle"><input type="checkbox" id="tips-box" ${tipsSetting.value ? 'checked' : ''}> Show tips</label><button id="start-settings" class="link-btn">${icon('settings')} Settings</button><span class="small muted">Press <kbd>F1</kbd> in game for all controls.</span></p>
      </div>`;
    this.fillIcons(o);
    document.getElementById('tips-box')!.addEventListener('change', (e) => tipsSetting.set((e.target as HTMLInputElement).checked));
    this.lobby.bindEntry();
    document.getElementById('start-settings')!.addEventListener('click', () => this.settings.open());
    const markMode = () => o.querySelectorAll<HTMLButtonElement>('.modes button').forEach((x) => x.classList.toggle('sel', x.dataset.m === this.mode));
    o.querySelectorAll<HTMLButtonElement>('.modes button').forEach((b) => b.addEventListener('click', () => {
      this.mode = b.dataset.m as Mode;
      markMode();
      this.g.audio?.click();
    }));
    try {
      const m = localStorage.getItem('zc-mode');
      if (m === 'teams' || m === 'ffa') this.mode = m;
    } catch {
      /* ignore */
    }
    markMode();
    o.querySelectorAll<HTMLButtonElement>('.levels button').forEach((b) => b.addEventListener('click', () => {
      o.querySelectorAll('.levels button').forEach((x) => x.classList.remove('sel'));
      b.classList.add('sel');
      this.difficulty = b.dataset.d as Difficulty;
      this.g.audio?.click();
    }));
    const saved = (() => {
      try {
        return localStorage.getItem('zc-difficulty') as Difficulty | null;
      } catch {
        return null;
      }
    })();
    // someone who never played starts gently
    this.difficulty = saved && saved in AI ? saved : 'easy';
    o.querySelectorAll<HTMLButtonElement>('.levels button').forEach((x) => x.classList.toggle('sel', x.dataset.d === this.difficulty));
    document.getElementById('tut-btn')!.addEventListener('click', () => {
      this.g.audio?.click();
      startTutorial(this.g);
    });
    document.getElementById('start-btn')!.addEventListener('click', () => {
      try {
        localStorage.setItem('zc-difficulty', this.difficulty);
        localStorage.setItem('zc-mode', this.mode);
      } catch {
        /* ignore */
      }
      this.hideOverlay();
      this.g.audio?.click();
      this.g.restart({ difficulty: this.difficulty, mode: this.mode });
    });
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
    this.el.overlay.className = 'hidden';
    this.el.overlay.innerHTML = '';
  }

  showHelp(): void {
    if (this.el.overlay.querySelector('.help')) {
      this.closeOverlays();
      return;
    }
    if (this.el.overlay.querySelector('.end') || !this.g.playing) return;
    const o = this.el.overlay;
    o.className = 'screen';
    o.innerHTML = withKeys(`
      <div class="screen-card help">
        <h2>Controls</h2>
        <div class="keys">
          <div>{army} Select all army units</div>
          <div>{bunkers} Select all bunkers</div>
          <div>{builder} Select builder</div>
          <div>{upgrades} Upgrades</div>
          <div><b>Right-click</b> Move / attack target / set rally</div>
          <div>{attack} + <b>left-click</b> Attack-move</div>
          <div><b>Drag</b> Box select, <b>double-click</b> select type</div>
          <div>{stop} Stop, {hold} Hold position, {patrol} Patrol</div>
          <div><b>Hold Shift</b> Plan several stops, also for rally points</div>
          <div>{howitzers} Select Howitzers, {deploy} Deploy or pack up</div>
          <div><b>Right-click your bunker</b> Soldiers go inside and shoot out</div>
          <div>{center} Center camera on selection</div>
          <div><b>Double-tap</b> {army} {bunkers} {builder} to jump to them</div>
          <div>{left} {right} {up} {down} / screen edge / minimap: camera</div>
          <div><b>Mouse wheel</b> Zoom</div>
          <div><b>Minimap right-click</b> Order there</div>
          <div>{board} Scoreboard, or next unit type. <kbd>Esc</kbd> ${this.g.online ? 'Menu' : 'Pause'}, {mute} Mute</div>
          <div><kbd>F3</kbd> Frame rate</div>
        </div>
        <h3>Builder (press {builder})</h3>
        <div class="keys">
          <div>{build0} Bunker</div><div>{build1} Supply cache</div>
          <div>{build2} Sensor tower</div><div>{build3} Shield tower</div>
          <div>{build4} Sentry turret</div><div>{build5} Howitzer</div>
          <div>{nuke} Nuke</div><div>{repair} or <b>right-click</b> a building: repair</div>
        </div>
        <h3>Bunkers (press {bunkers}) and upgrades (press {upgrades})</h3>
        <div class="keys">
          <div>The buttons at the bottom right show their keys. Change any key in Settings, under Hotkeys</div>
          <div><b>Right-click an upgrade</b> to keep buying it automatically</div>
        </div>
        <div class="screen-actions">
          <button id="help-close" class="big-btn">Back to battle</button>
          <button id="help-tips" class="ghost-btn">${tipsSetting.value ? 'Show all tips again' : 'Turn tips on'}</button>
        </div>
      </div>`);
    if (!this.g.paused && !this.g.online) this.g.togglePause();
    document.getElementById('help-close')!.addEventListener('click', () => {
      this.hideOverlay();
      if (this.g.paused) this.g.togglePause();
    });
    document.getElementById('help-tips')!.addEventListener('click', () => {
      forgetTips();
      tipsSetting.set(true);
      this.tips = this.newTips(false);
      this.hideOverlay();
      if (this.g.paused) this.g.togglePause();
    });
  }

  /** Esc during an online match, which cannot be paused. */
  toggleOnlineMenu(): void {
    this.lobby.toggleMenu();
  }

  onPause(paused: boolean): void {
    const o = this.el.overlay;
    this.el['pause-btn'].innerHTML = icon(paused ? 'play' : 'pause');
    if (paused && o.className === 'hidden') {
      o.className = 'screen dim';
      o.innerHTML = `<div class="screen-card pause"><h2>Paused</h2><p>Press <kbd>Esc</kbd> to resume.</p>
        <div class="screen-actions"><button id="resume-btn" class="big-btn">Resume</button><button id="pause-settings" class="ghost-btn">Settings</button><button id="quit-btn" class="ghost-btn">Quit to menu</button></div></div>`;
      document.getElementById('resume-btn')!.addEventListener('click', () => this.g.togglePause());
      document.getElementById('pause-settings')!.addEventListener('click', () => this.settings.open());
      document.getElementById('quit-btn')!.addEventListener('click', () => {
        this.hideOverlay();
        this.g.playing = false;
        this.showStart();
      });
    } else if (!paused && o.classList.contains('dim')) {
      this.hideOverlay();
    }
  }

  /** Called when the human is eliminated or the match ends. */
  showEnd(winner: number): void {
    if (this.endShown && winner < 0) return;
    const me = this.g.human;
    const w = this.g.world;
    const won = winner >= 0 && w.allied(winner, me);
    const lesson = matchLesson(w, me, won, !this.g.online && this.g.options.difficulty === 'easy', (i) => this.playerName(i));
    const teams = w.mode === 'teams';
    const winners = winner < 0 ? '' : w.players.filter((p) => w.allied(p.id, winner)).map((p) => this.playerName(p.id)).join(' and ');
    const over = winner >= 0;
    this.endShown = true;
    if (won) this.g.audio?.victory();
    else if (!this.elimShown) this.g.audio?.defeat();
    this.elimShown = true;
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
        <h1>${won ? 'VICTORY' : 'DEFEAT'}</h1>
        <p class="tag">${won ? 'Every enemy bunker is rubble. The zone is yours.' : over ? `${winners} ${teams ? 'control' : 'controls'} the zone.` : teams ? 'Your team has no bunkers left.' : 'All of your bunkers have fallen.'}</p>
        ${lesson.reason || lesson.advice ? `<p class="lesson">${lesson.reason} ${lesson.advice ? `<b>Next time:</b> ${withKeys(lesson.advice)}` : ''}</p>` : ''}
        <p class="small muted">Match time ${mins}:${String(secs).padStart(2, '0')}</p>
        <table class="stats"><thead><tr><th>Player</th><th></th><th>Kills</th><th>Losses</th><th>Minerals earned</th><th>Bunkers built</th><th>Bunkers lost</th><th>Buildings razed</th><th>Nukes</th><th>Score</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="screen-actions">
          ${this.g.online ? this.lobby.endButtons(over) : `<button id="again-btn" class="big-btn">Play again</button>
          <button id="menu-btn" class="ghost-btn">Change mode or difficulty</button>
          ${!over ? '<button id="watch-btn" class="ghost-btn">Keep watching</button>' : ''}`}
        </div>
      </div>`;
    if (this.g.online) return this.lobby.bindEnd();
    document.getElementById('again-btn')!.addEventListener('click', () => {
      this.hideOverlay();
      this.g.restart({});
    });
    document.getElementById('menu-btn')!.addEventListener('click', () => {
      this.g.playing = false;
      this.showStart();
    });
    document.getElementById('watch-btn')?.addEventListener('click', () => this.hideOverlay());
  }

  /** A full screen card (start, pause, help or end) covers the match, so orders must not reach it. */
  get screenOpen(): boolean {
    return this.el.overlay.className !== 'hidden';
  }

  onRestart(): void {
    this.onPause(false);
    this.noticeKeys.clear();
    this.tint(TEAM[this.g.human]);
    this.el.players.classList.toggle('online', !!this.g.online);
    this.el['pause-btn'].innerHTML = icon(this.g.online ? 'menu' : 'pause');
    this.el['pause-btn'].dataset.tip = this.g.online ? 'Menu (Esc)' : 'Pause (Esc)';
    this.endShown = false;
    this.elimShown = false;
    this.upgradesOpen = false;
    this.el.notices.innerHTML = '';
    this.lastSelKey = '';
    this.lastCardKey = '';
    this.tips = this.newTips();
    this.towerMine = false;
    this.onSelectionChange();
    const partners = this.g.world.partners(this.g.human);
    if (partners.length && !tipsSetting.value) this.notice(`${partners.map((p) => this.playerName(p.id)).join(' and ')} fights beside you. You see what your partner sees`, 'good');
  }

  closeOverlays(): boolean {
    if (this.lobby.closeMenu()) return true;
    if (this.el.overlay.querySelector('.help')) {
      this.hideOverlay();
      if (this.g.paused) this.g.togglePause();
      return true;
    }
    if (this.el.overlay.querySelector('.end')) return true; // its buttons are the way out
    if (this.upgradesOpen || this.card.confirmDestroy) {
      this.upgradesOpen = this.card.confirmDestroy = false;
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ notices and hints

  /** A notice with a key shows at most once every `quiet` milliseconds. */
  notice(msg: string, kind: NoticeKind = 'info', key?: string, quiet = 8000): void {
    if (key) {
      const last = this.noticeKeys.get(key) ?? -Infinity;
      if (performance.now() - last < quiet) return;
      this.noticeKeys.set(key, performance.now());
    }
    const n = document.createElement('div');
    n.className = `notice ${kind}`;
    n.textContent = msg;
    this.el.notices.prepend(n);
    while (this.el.notices.children.length > 4) this.el.notices.lastElementChild?.remove();
    setTimeout(() => n.classList.add('fade'), kind === 'big' ? 4500 : 3200);
    setTimeout(() => n.remove(), kind === 'big' ? 5200 : 3900);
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
    this.el.goal.classList.toggle('hidden', !on);
    if (on && !this.g.paused) this.tips.update(dt, this.g.world);
    if (on) this.renderGoal();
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
    // the console redraws, so look the parts up every time
    const glow = tip?.def.glow ? [...document.querySelectorAll(tip.def.glow)] : [];
    for (const e of this.glowing) if (!glow.includes(e)) e.classList.remove('tip-glow');
    for (const e of glow) e.classList.add('tip-glow');
    this.glowing = glow;
    if (tip && this.tipFor >= 0 && this.tipFor < TIPS.pingFor && Math.floor(this.tipFor / TIPS.pingEvery) !== Math.floor((this.tipFor - dt) / TIPS.pingEvery)) {
      for (const p of this.tips.pings(this.g.world)) this.g.pings.push({ ...p, age: 0 });
    }
    this.tipFor += dt;
  }

  /** The goal of the match in one glance: every enemy bunker that still has to fall. */
  private renderGoal(): void {
    const w = this.g.world;
    const foes = w.players.filter((p) => !w.allied(p.id, this.g.human));
    // counts opponents, not bunkers: they build new ones, and a goal that runs away is no fun
    const left = new Set(foes.filter((p) => p.alive).map((p) => p.team)).size;
    const who = w.mode === 'teams' ? 'team' : 'player';
    const teams = [...new Set(foes.map((p) => p.team))].map((t) => `<span>${foes.filter((p) => p.team === t).map((p) =>
      (p.bunkerCount > 4 ? `<b style="background:${TEAM[p.id]}"></b><small>${p.bunkerCount}</small>` : `<b style="background:${TEAM[p.id]}"></b>`.repeat(p.bunkerCount))).join('')}</span>`);
    const html = `<em>Destroy every bunker of ${left === 1 ? `the last ${who}` : `${left} ${who}s`}</em>${teams.join('')}`;
    if (html === this.goalHtml) return;
    this.goalHtml = html;
    this.el.goal.innerHTML = html;
  }

  /** Tells the player when their side takes or loses the tower in the middle. */
  private updateTower(): void {
    const w = this.g.world;
    const mine = !!w.fog.towerHolders[this.g.human];
    if (mine === this.towerMine) return;
    this.towerMine = mine;
    this.notice(mine ? 'You hold the watchtower: you see the whole center' : 'You lost the watchtower', mine ? 'good' : 'info', 'tower');
  }

  onModeChange(): void {
    const m = this.g.input.mode;
    const bar = this.el.modebar;
    delete this.el['mode-warn'];
    if (m.kind === 'normal') {
      bar.className = 'hidden';
      return;
    }
    bar.className = '';
    if (m.kind === 'attack') bar.innerHTML = '<b>Attack-move:</b> left-click the ground or minimap. They fight anything on the way. <span class="muted">Right-click or Esc to cancel</span>';
    else if (m.kind === 'build') bar.innerHTML = `<b>Place ${STRUCT_STATS[m.struct].name}:</b> left-click a valid spot (green). Shift-click to place several. <span class="muted">Right-click or Esc to cancel</span>`;
    else if (m.kind === 'patrol') bar.innerHTML = '<b>Patrol:</b> left-click the ground. They walk there and back and fight anything on the way. <span class="muted">Right-click or Esc to cancel</span>';
    else if (m.kind === 'load') bar.innerHTML = '<b>Load:</b> left-click a soldier to send it into the bunker. <span class="muted">Right-click or Esc to cancel</span>';
    else if (m.kind === 'repair') bar.innerHTML = '<b>Repair:</b> left-click one of your buildings. <span class="muted">Right-click or Esc to cancel</span>';
    else if (m.kind === 'nuke') bar.innerHTML = `<b>Nuke:</b> left-click a target. ${NUKE.warning > 0 ? `${NUKE.warning}s warning, hits` : 'Hits'} <b>everything</b> in the circle, your own side too. <span class="muted">Right-click or Esc to cancel</span>`;
    if (m.kind === 'nuke' || m.kind === 'build') {
      bar.insertAdjacentHTML('beforeend', '<strong class="why"></strong>');
      this.el['mode-warn'] = bar.lastElementChild as HTMLElement;
    }
  }

  // ------------------------------------------------------------------ command card

  toggleUpgrades(): void {
    const open = !this.upgradesOpen;
    if (open) {
      this.g.clearSelection();
      this.g.action('upgrades');
    }
    this.upgradesOpen = open;
    this.g.audio?.click();
  }

  /** A letter key: presses the button of the command card that shows it. */
  handleCardKey(key: string): boolean {
    const c = this.allCells().find((x) => x.bound === key);
    if (c) this.press(c);
    return !!c;
  }

  private allCells(): Cell[] {
    return this.upgradesOpen ? [...this.card.cells(), this.card.nukeCell()] : this.card.cells();
  }

  private press(c: Cell): void {
    if (c.blocked) {
      this.notice(c.blocked, 'warn', c.blocked, BUTTON_QUIET);
      this.g.audio?.error();
      return;
    }
    c.run();
  }

  buyUpgrade(id: string): void {
    const ok = this.g.act({ t: 'upgrade', player: this.g.focus, id });
    this.renderCard();
    const cell = this.el.cmdcard.querySelector<HTMLElement>(`[data-up="${id}"]`);
    if (cell) {
      cell.classList.remove('flash-ok', 'flash-bad');
      void cell.offsetWidth;
      cell.classList.add(ok ? 'flash-ok' : 'flash-bad');
    }
    if (!ok) this.g.audio?.error();
  }

  private renderCard(): void {
    const minerals = this.g.world.players[this.g.focus].minerals;
    this.cells = this.allCells();
    const html = (c: Cell, i: number) => {
      const poor = c.cost !== undefined && minerals < c.cost;
      const cls = ['cmd', c.blocked ? 'blocked' : poor ? 'poor' : '', c.tone ?? '', c.auto?.on ? 'auto' : ''].join(' ');
      const foot = c.note ?? (c.cost !== undefined ? `<i class="gem"></i>${c.cost}` : '');
      const why = c.blocked ? `<br><span class="why">${c.blocked}</span>` : '';
      const tip = `${c.id ? '' : `<b>${c.label}</b><br>`}${c.tip}${why}${c.auto?.on ? '<br><span class="on">Automatic is on</span>' : ''}`;
      return `<button class="${cls}" style="grid-area:${Math.floor(c.slot / 5) + 1}/${(c.slot % 5) + 1}${c.slot === 15 ? '/auto/span 5' : ''}" data-cell="${i}" data-key="${c.key}" data-bound="${c.bound}"${c.id ? ` data-up="${c.id}"` : ''} data-tip="${tip.replace(/"/g, '&quot;')}">
        <kbd>${c.key === 'RMB' ? icon('rightClick') : keyLabel(c.bound ?? c.key)}</kbd>${c.level !== undefined ? `<u>${c.level}</u>` : ''}${cardIcon(view, c.key, c.id)}<span>${c.label}</span><em>${foot}</em></button>`;
    };
    const view = this.card.view();
    const empty = view === 'none' ? '<p class="small muted">Pick something with ' + withKeys('{army} {bunkers} {builder} {upgrades}') + ', or click it on the map. Its buttons show up here.</p>' : '';
    // two armies, two sets of upgrades: a switch between them
    const both = view === 'upgrades' ? this.g.commanded.filter((p) => this.g.world.players[p].alive) : [];
    const whose = both.length > 1 ? `<span class="whose">${both.map((p) =>
      `<button data-whose="${p}" class="${p === this.g.focus ? 'on' : ''}" data-tip="Upgrades for ${p === this.g.human ? 'your own' : `${this.playerName(p)}'s`} soldiers and buildings"><i style="background:${TEAM[p]}"></i>${this.playerName(p)}</button>`).join('')}</span>` : '';
    const key = `<div class="card-title">${this.card.title()}${whose}</div><div class="card-grid">${Array.from({ length: 15 }, (_, k) => (this.cells.some((c) => c.slot === k) ? '' : `<s style="grid-area:${Math.floor(k / 5) + 1}/${(k % 5) + 1}"></s>`)).join('')}${this.cells.map(html).join('')}</div>${empty}`;
    if (key === this.lastCardKey) return;
    this.lastCardKey = key;
    this.el.cmdcard.dataset.view = view;
    this.el.cmdcard.innerHTML = key;
  }

  private renderTabs(): void {
    const g = this.g;
    const w = g.world;
    const n = [0, 0, 0, 0, 0];
    let idle = false;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || !g.mine(u.owner)) continue;
      if (u.type === UT.Builder) {
        n[2]++;
        idle ||= u.order === Order.Idle;
      } else n[u.type === UT.Howitzer ? 4 : 0]++;
    }
    for (const s of w.structures) if (s.alive && g.mine(s.owner) && s.type === ST.Bunker) n[1]++;
    const view = this.card.view();
    const on = [view === 'army', view === 'bunker', view === 'builder', view === 'upgrades', view === 'army' && g.selectedHowitzers().length === g.selection.size];
    if (on[4]) on[0] = false;
    const tab = (i: number, icon: string, label: string, count: string, extra = '') =>
      `<button class="tab ${on[i] ? 'on' : ''} ${extra}" data-tab="${i + 1}" data-tip="${label}${i === 2 && idle ? ': waiting for a job' : ''}"><kbd>${keyLabel(keyFor(TAB_KEYS[i]))}</kbd><span class="ico" data-icon="${icon}"></span><span>${label}</span><b>${count}</b></button>`;
    const html = tab(0, 'u0', 'Army', String(n[0])) + tab(1, 'bunker', 'Bunkers', String(n[1])) + tab(2, 'u5', 'Builder', n[2] ? (n[2] > 1 ? String(n[2]) : '') : 'back soon', idle ? 'idle' : '') +
      tab(3, 'up', 'Upgrades', '') + (n[4] ? tab(4, 'u4', 'Howitzers', String(n[4])) : '');
    if (this.el.tabs.dataset.key === html) return;
    this.el.tabs.dataset.key = html;
    this.el.tabs.innerHTML = html;
    this.fillIcons(this.el.tabs);
    this.fitTabs();
  }

  /** Keeps every tab clear of the orders panel: first the names go (they stay in the tooltips), then the spacing. */
  private fitTabs(): void {
    const t = this.el.tabs;
    t.className = '';
    for (const step of ['short', 'tiny']) {
      if (t.scrollWidth <= t.clientWidth) return;
      t.classList.add(step);
    }
  }

  // ------------------------------------------------------------------ selection panel

  onSelectionChange(): void {
    this.lastSelKey = '';
    this.lastCardKey = '';
    if (!this.card) return;
    this.card.confirmDestroy = false;
    if (this.g.selection.size || this.g.selStructs.size) this.upgradesOpen = false;
  }

  private renderSelection(): void {
    const g = this.g;
    const w = g.world;
    const counts = [0, 0, 0, 0, 0, 0];
    for (const id of g.selection) counts[w.units[id].type]++;
    const bunkersByRing = [0, 0, 0, 0];
    let otherStructs = 0;
    let single: number | null = null;
    for (const id of g.selStructs) {
      const s = w.structures[id];
      if (s.type === ST.Bunker) bunkersByRing[s.ring]++;
      else otherStructs++;
      single = id;
    }
    const title = this.el['sel-title'];
    const body = this.el['sel-body'];
    const units = [...g.selection];
    const one = units.length === 1 ? w.units[units[0]] : null;
    const key = `${this.upgradesOpen}|${g.subgroup}|${counts.join(',')}|${bunkersByRing.join(',')}|${otherStructs}|${single ?? ''}|${one?.id ?? ''}`;
    if (key !== this.lastSelKey) {
      this.lastSelKey = key;
      const chip = (icon: string, n: number, name: string, tip: string, on = false) =>
        `<div class="chip${on ? ' on' : ''}" data-tip="${tip}"><span class="ico" data-icon="${icon}"></span><b>${n}</b><span>${name}</span></div>`;
      // the picture carries the floor symbol, so the soldier, its tile and its bunker roof connect
      const face = (type: UnitType) =>
        `<span class="portrait" data-face="${type}"><span class="ico" data-icon="u${type}"></span></span>`;
      if (this.upgradesOpen) {
        title.textContent = 'Upgrades';
        body.innerHTML = '<span class="small">Every upgrade works at once, for <b>all</b> your soldiers or buildings, also the ones made later. The first levels are the cheapest.</span>';
      } else if (one || (g.selStructs.size === 1 && single !== null)) {
        const s = one ? null : w.structures[single!];
        title.textContent = one ? `${one.elite ? 'Elite ' : ''}${UNIT_STATS[one.type].name}` : `${s!.elite ? 'Elite ' : ''}${STRUCT_STATS[s!.type].name}`;
        const shown = one ? one.type : s!.type === ST.Bunker ? RING_SPAWN[s!.ring] : null;
        body.innerHTML = `<div class="struct-info">${shown === null ? '' : face(shown)}<div class="grow"><div class="bar"><i id="sel-hp"></i></div><span id="sel-hp-text"></span><span id="sel-extra" class="muted"></span></div></div>`;
      } else if (units.length && counts.filter(Boolean).length === 1) {
        const type = counts.findIndex(Boolean) as UnitType;
        title.textContent = `${units.length} ${UNIT_STATS[type].plural}`;
        body.innerHTML = `<div class="struct-info">${face(type)}<div class="grow"><span class="muted">${UNIT_STATS[type].blurb}</span></div></div>`;
      } else if (units.length) {
        title.textContent = `${units.length} units selected`;
        body.innerHTML = counts.map((c, t) => (c ? chip(`u${t}`, c, c > 1 ? UNIT_STATS[t].plural : UNIT_STATS[t].name, UNIT_STATS[t].blurb, g.subgroup === t) : '')).join('');
      } else if (g.selStructs.size) {
        title.textContent = `${g.selStructs.size} buildings selected`;
        body.innerHTML = bunkersByRing.map((c, r) => (c ? chip(`u${RING_SPAWN[r]}`, c, `${UNIT_STATS[RING_SPAWN[r]].name} bunker${c > 1 ? 's' : ''}`, `${RING_NAMES[r]}: makes ${UNIT_STATS[RING_SPAWN[r]].plural}`) : '')).join('') +
          (otherStructs ? `<div class="chip"><b>${otherStructs}</b><span>Other</span></div>` : '');
      } else {
        title.textContent = 'Nothing selected';
        body.innerHTML = '<span class="muted small">Press ' + withKeys('{army}') + ' for your army, or drag a box around soldiers.</span>';
      }
      this.fillIcons(body);
      body.querySelectorAll<HTMLElement>('[data-face]').forEach((e) => e.prepend(portrait(+e.dataset.face! as UnitType, TEAM[g.human], 94)));
    }
    const target = one ?? (g.selStructs.size === 1 && single !== null ? w.structures[single] : null);
    const bar = document.getElementById('sel-hp');
    if (target && bar) {
      const max = one ? w.maxHp(one.owner, one.type, one.elite) : w.structures[single!].maxHp;
      bar.style.width = `${Math.max(0, (100 * target.hp) / max)}%`;
      document.getElementById('sel-hp-text')!.textContent = `${Math.ceil(target.hp).toLocaleString('en-US')} / ${Math.round(max).toLocaleString('en-US')} health`;
      const extra = document.getElementById('sel-extra')!;
      if (one) extra.textContent = one.type === UT.Builder ? this.builderStatus() : UNIT_STATS[one.type].blurb;
      else {
        const s = w.structures[single!];
        extra.textContent = s.type === ST.Bunker || !s.built || s.morph ? bunkerStatus(g, s) : s.type === ST.Turret ? `Burns out in ${Math.ceil((s.expiresTick - w.tick) / SIM_HZ)}s` : STRUCT_STATS[s.type].blurb;
      }
    }
    // upgrade levels, like the three badges the original shows under a unit
    const p = w.players[g.focus];
    const badges = (g.selection.size ? ['weapons', 'armor', 'range', 'regen', 'speed'] : g.selStructs.size ? ['structArmor', 'structRegen', 'capacity'] : [])
      .map((id) => ({ def: UPGRADES.find((u) => u.id === id)!, level: p.level(id) })).filter((b) => b.level > 0)
      .map((b) => `<span class="badge" data-tip="${b.def.name}, level ${b.level}">${b.def.short} <b>${b.level}</b></span>`).join('');
    if (this.el['sel-badges'].innerHTML !== badges) this.el['sel-badges'].innerHTML = badges;
  }

  private builderStatus(): string {
    const g = this.g;
    const w = g.world;
    const id = g.selectedBuilders()[0];
    if (id === undefined) return '';
    const u = w.units[id];
    if (u.order === Order.Nuke) return 'Going to call a nuke';
    if (u.order === Order.Repair) return 'Repairing';
    if (u.buildSite >= 0) return 'Constructing';
    if (u.buildType >= 0) return 'Moving to build site';
    return u.order === Order.Idle ? 'Waiting for a job' : 'Moving';
  }

  // ------------------------------------------------------------------ per-frame update

  update(dt: number): void {
    if (!this.g.playing) return;
    this.acc += dt;
    if (this.acc < 0.1) return; // DOM updates at 10 Hz
    const since = this.acc;
    this.acc = 0;
    const g = this.g;
    const w = g.world;
    const me = g.human;
    const p = w.players[me];
    // after a partner left: one purse, and everything of both players counted together
    const both = g.commanded.map((i) => w.players[i]).filter((q) => q.alive || q === p);
    const sum = (n: (q: typeof p) => number) => both.reduce((t, q) => t + n(q), 0);
    this.el.clock.textContent = fmtTime(w.time);
    this.el.minerals.textContent = String(w.players[g.focus].minerals);
    this.el.supply.textContent = `${sum((q) => q.supplyUsed)}/${sum((q) => q.supplyCap)}`;
    this.el.supply.classList.toggle('capped', both.some((q) => q.alive && q.supplyUsed >= q.supplyCap));
    if (new URLSearchParams(location.search).has('debug')) {
      this.el.fps.textContent = `${g.fps.toFixed(0)} fps · frame ${g.frameMs.toFixed(1)}ms · sim ${g.simMs.toFixed(1)}ms`;
    }
    this.el.nukes.textContent = String(sum((q) => q.nukes));
    this.el['nukes-res'].classList.toggle('none', !sum((q) => q.nukes));
    const closed = w.time < TRADE.opensAt;
    const row = (i: number) => {
      const pl = w.players[i];
      const partner = i !== me && w.allied(i, me);
      const give = partner && pl.alive && g.mine(i) ? '<div class="held">Left the match: yours to command</div>' : partner && pl.alive && p.alive
        ? `<button class="give${closed || p.minerals < TRADE.step ? ' off' : ''}" data-to="${i}" title="Send ${TRADE.step} of your minerals to ${this.playerName(i)}"><i class="gem"></i>Send ${TRADE.step}${closed ? ` at ${fmtTime(TRADE.opensAt)}` : ''}</button>` : '';
      return `<div class="pl ${pl.alive ? '' : 'dead'} ${i === me ? 'me' : g.online && pl.isAI ? 'ai' : ''}"><span class="dot" style="background:${TEAM[i]}"></span><span class="nm">${this.playerName(i)}</span><span>${pl.bunkerCount}</span><span>${pl.stats.kills}</span><span>${pl.stats.score}</span></div>${give}`;
    };
    const teams = [...new Set(w.players.map((pl) => pl.team))];
    const board = `<div class="pl head"><span></span><span></span><span>Bunkers</span><span>Kills</span><span>Score</span></div>${teams.map((t) =>
      `<div class="team${w.mode === 'teams' ? ' pair' : ''}${t === p.team ? ' own' : ''}">${w.players.filter((pl) => pl.team === t).map((pl) => row(pl.id)).join('')}</div>`).join('')}`;
    if (this.boardHtml !== board) this.el.players.innerHTML = this.boardHtml = board;
    this.renderTabs();
    this.renderSelection();
    this.renderCard();
    this.updateTips(since);
    this.hover.update(since);
    this.updateTower();
    const warn = placementWarning(g);
    if (this.el['mode-warn'] && this.el['mode-warn'].textContent !== warn) this.el['mode-warn'].textContent = warn;
    this.lobby.update();
    if (g.teamOut && !this.elimShown) {
      this.elimShown = true;
      this.g.audio?.defeat();
      this.showEnd(w.winner);
    }
  }
}

/** One dot per player, partners side by side, so a mode explains itself at a glance. */
function modeDots(mode: Mode): string {
  const { teamSize } = MODES[mode];
  const { colors } = playerLook(mode);
  const teams = Array.from({ length: colors.length / teamSize }, (_, t) => colors.slice(t * teamSize, (t + 1) * teamSize));
  return teams.map((t) => `<span>${t.map((c) => `<b style="background:${c}"></b>`).join('')}</span>`).join('');
}
