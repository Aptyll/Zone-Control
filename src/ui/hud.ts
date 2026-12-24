import {
  MODES, NUKE, RING_NAMES, RING_SPAWN, SIM_HZ, ST, STRUCT_STATS, TRADE, UNIT_STATS, UPGRADES, UT, type Difficulty, type Mode, type UnitType,
} from '../config';
import type { Game } from '../game';
import { TEAM } from '../render/palette';
import { SYMBOL, symbolCanvas } from '../render/symbols';
import { Order } from '../sim/entities';
import { unitIcon } from '../render/shapes';
import { SettingsScreen } from '../settings/screen';
import { applyUiScale, uiScale } from '../settings/uiScale';
import { startTutorial, tutorialDone } from '../tutorial';
import { CommandCard, bunkerStatus, type Cell } from './card';

type NoticeKind = 'info' | 'good' | 'warn' | 'bad' | 'big';

const GEAR = '<svg class="gear" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6.2" fill="none" stroke="currentColor" stroke-width="4"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4M4.2 4.2l2.9 2.9M16.9 16.9l2.9 2.9M4.2 19.8l2.9-2.9M16.9 7.1l2.9-2.9" stroke="currentColor" stroke-width="3.6"/></svg>';

const HINTS: Array<{ id: string; text: string; done: string[] }> = [
  { id: 'army', text: 'Your bunker spawns <b>Troopers</b> for free, forever. Press <kbd>1</kbd> to select your whole army.', done: ['army'] },
  { id: 'move', text: '<b>Right-click</b> to move. Press <kbd>A</kbd> then <b>left-click</b> to attack-move: units stop to fight on the way.', done: ['move', 'attack'] },
  { id: 'rally', text: 'Press <kbd>2</kbd> to select your bunkers, then <b>right-click</b> the ground. New soldiers walk there and fight on the way.', done: ['rally'] },
  { id: 'builder', text: 'Kills pay minerals. Press <kbd>3</kbd> for your Builder, then <kbd>Z</kbd> to place a bunker. <b>Inner tiles make stronger units.</b>', done: ['builder', 'placed'] },
  { id: 'upgrades', text: 'Press <kbd>4</kbd> for upgrades: cheap at first, and they help every soldier. Destroy every enemy bunker to win. Good luck, commander!', done: ['upgrades'] },
];

export class Hud {
  private g: Game;
  private root: HTMLElement;
  private el: Record<string, HTMLElement> = {};
  upgradesOpen = false;
  private acc = 0;
  private hintIndex = 0;
  private hintsOff = false;
  private hintDone = new Set<string>();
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
  difficulty: Difficulty = 'normal';
  mode: Mode = 'teams';

  constructor(game: Game, root: HTMLElement) {
    this.g = game;
    this.root = root;
    try {
      this.hintsOff = localStorage.getItem('zc-hints-off') === '1';
    } catch {
      /* ignore */
    }
    this.build();
  }

  playerName(i: number): string {
    return MODES[this.g.world.mode].names[i];
  }

  // ------------------------------------------------------------------ DOM construction

  private build(): void {
    const r = this.root;
    r.insertAdjacentHTML('beforeend', `
      <div id="console"></div>
      <div id="topleft"><button id="help-btn" class="icon-btn" data-tip="Controls (F1)">?</button><button id="mute-btn" class="icon-btn" data-tip="Mute sound (M)">♪</button><button id="settings-btn" class="icon-btn" aria-label="Settings" data-tip="Settings">${GEAR}</button><button id="pause-btn" class="icon-btn" data-tip="Pause (Esc)">❚❚</button><div id="fps"></div></div>
      <div id="resources" class="panel">
        <div class="res" data-tip="Minerals. Everyone gets 5 every 3 seconds. Kills and crystals pay more."><span class="gem"></span><span id="minerals">0</span></div>
        <div class="res" data-tip="Soldiers / room for soldiers. At the limit your bunkers wait. Each bunker and depot adds 5."><span class="sup"></span><span id="supply">0/50</span></div>
        <div class="res" id="nukes-res" data-tip="Nukes ready to use. Press 3 for the Builder, then N."><span class="nuk">☢</span><span id="nukes">1</span></div>
        <button id="board-btn" data-tip="Show or hide the scoreboard (Tab)">Scoreboard</button>
      </div>
      <div id="players" class="panel"></div>
      <div id="clockbar"><span id="clock">00:00</span></div>
      <div id="tabs"></div>
      <div id="notices"></div>
      <div id="hint" class="panel hidden"><div id="hint-text"></div><button id="hint-close" class="icon-btn" data-tip="Hide tips">✕</button></div>
      <div id="selpanel" class="panel"><div id="sel-title"></div><div id="sel-body"></div><div id="sel-badges"></div></div>
      <div id="cmdcard" class="panel"></div>
      <div id="modebar" class="hidden"></div>
      <div id="overlay" class="hidden"></div>
      <div id="tooltip" class="hidden"></div>
    `);
    for (const id of ['topleft', 'clock', 'players', 'minerals', 'supply', 'nukes', 'nukes-res', 'board-btn', 'tabs', 'notices', 'hint', 'hint-text', 'selpanel',
      'sel-title', 'sel-body', 'sel-badges', 'cmdcard', 'overlay', 'modebar', 'fps', 'mute-btn', 'pause-btn', 'help-btn']) {
      this.el[id] = document.getElementById(id)!;
    }
    this.tooltip = document.getElementById('tooltip')!;
    document.getElementById('hint-close')!.addEventListener('click', () => this.disableHints());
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
        this.resumeAfter = this.g.playing && !this.g.paused;
        if (this.resumeAfter) this.g.togglePause();
      },
      onClose: () => {
        if (this.resumeAfter && this.g.paused) this.g.togglePause();
      },
    });
    document.getElementById('settings-btn')!.addEventListener('click', () => this.settings.open());
    applyUiScale(r, (scale) => this.g.minimap.setScale(this.g.world, scale));
    this.card = new CommandCard(this.g, () => this.upgradesOpen, (msg) => this.notice(msg, 'warn', msg));
    // pointerdown, so a redraw between press and release never swallows a click
    this.el.cmdcard.addEventListener('pointerdown', (e) => {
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
        this.showHelp();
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
    for (const [name, kind] of [['up', SYMBOL.Upgrade]] as const) {
      const c = symbolCanvas(kind, 52);
      const tinted = document.createElement('canvas');
      tinted.width = tinted.height = 52;
      tinted.style.width = tinted.style.height = '26px';
      const x = tinted.getContext('2d')!;
      x.drawImage(c, 0, 0);
      x.globalCompositeOperation = 'source-in';
      x.fillStyle = TEAM[this.g.human];
      x.fillRect(0, 0, 52, 52);
      this.icons[name] = tinted;
    }
    this.icons.bunker = bunkerIcon(TEAM[this.g.human]);
    for (const t of [0, 1, 2, 3, 4, 5] as UnitType[]) {
      this.icons[`u${t}`] = unitIcon(t, TEAM[this.g.human], 26);
    }
    this.refreshMute();
  }

  refreshMute(): void {
    const m = this.g.audio?.muted;
    this.el['mute-btn'].textContent = m ? '✕' : '♪';
    this.el['mute-btn'].classList.toggle('off', !!m);
  }

  toggleBoard(): void {
    this.boardOpen = !this.boardOpen;
    this.el.players.classList.toggle('hidden', !this.boardOpen);
  }

  // ------------------------------------------------------------------ screens

  showStart(): void {
    this.g.endScenario();
    this.endShown = false;
    const fresh = !tutorialDone();
    const o = this.el.overlay;
    o.className = 'screen';
    const unitRows = [0, 1, 2, 3].map((ring) => {
      const t = RING_SPAWN[ring];
      return `<div class="ring-row"><span class="ring-swatch r${ring}"></span><span class="ring-name">${RING_NAMES[ring]}</span><span class="ico" data-icon="u${t}"></span><span>${UNIT_STATS[t].plural}</span></div>`;
    }).join('');
    o.innerHTML = `
      <div class="screen-card start">
        <h1>ZONE <span>CONTROL</span></h1>
        <p class="tag">Free units. Endless war. Hold the center.</p>
        <div class="start-grid">
          <div>
            <h3>How to play</h3>
            <ol class="howto">
              <li>Bunkers make soldiers <b>for free</b>, forever. You never train them.</li>
              <li>You command the army: <kbd>1</kbd> select army, <b>right-click</b> move, <kbd>A</kbd>+click attack-move.</li>
              <li>Kills and crystals pay <b>minerals</b>. Spend them on bunkers and upgrades.</li>
              <li><b>Destroy every enemy bunker</b> to win. Lose all of yours and you are out.</li>
            </ol>
          </div>
          <div>
            <h3>The rings</h3>
            <p class="small">The tile a bunker stands on decides what it makes. Inner tiles make stronger soldiers, but everyone wants them.</p>
            ${unitRows}
          </div>
        </div>
        <div class="tut-entry ${fresh ? 'fresh' : ''}">
          <div class="tut-entry-text"><b>${fresh ? 'New here?' : 'Tutorial'}</b>Play a guided 3 minute match and learn every control by doing it.</div>
          <button id="tut-btn" class="${fresh ? 'big-btn' : 'ghost-btn'}">${fresh ? 'Start tutorial' : 'Replay tutorial'}</button>
        </div>
        <h3>Mode</h3>
        <div class="diff modes">
          <button data-m="teams">Teams<i class="pairs">${modeDots('teams')}</i><small>You and an AI partner against three pairs</small></button>
          <button data-m="ffa">Free for all<i class="pairs">${modeDots('ffa')}</i><small>You alone against three AIs</small></button>
        </div>
        <h3>Difficulty</h3>
        <div class="diff levels">
          <button data-d="easy">Easy<small>Relaxed opponents</small></button>
          <button data-d="normal" class="sel">Normal<small>Fair fight, no cheats</small></button>
          <button data-d="hard">Hard<small>Sharp and aggressive</small></button>
        </div>
        <button id="start-btn" class="big-btn">Start match</button>
        <p class="start-foot"><button id="start-settings" class="link-btn">${GEAR} Settings</button><span class="small muted">Press <kbd>F1</kbd> in game for all controls.</span></p>
      </div>`;
    this.fillIcons(o);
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
    if (saved) {
      this.difficulty = saved;
      o.querySelectorAll<HTMLButtonElement>('.levels button').forEach((x) => x.classList.toggle('sel', x.dataset.d === saved));
    }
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

  private fillIcons(root: HTMLElement): void {
    root.querySelectorAll<HTMLElement>('[data-icon]').forEach((e) => {
      const key = e.dataset.icon!;
      const src = this.icons[key];
      if (!src) return;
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
    if (this.el.overlay.className === 'screen' && this.el.overlay.querySelector('.help')) {
      this.hideOverlay();
      return;
    }
    if (this.endShown || !this.g.playing) return;
    const o = this.el.overlay;
    o.className = 'screen';
    o.innerHTML = `
      <div class="screen-card help">
        <h2>Controls</h2>
        <div class="keys">
          <div><kbd>1</kbd> Select all army units</div>
          <div><kbd>2</kbd> Select all bunkers</div>
          <div><kbd>3</kbd> Select builder</div>
          <div><kbd>4</kbd> Upgrades</div>
          <div><b>Right-click</b> Move / attack target / set rally</div>
          <div><kbd>A</kbd> + <b>left-click</b> Attack-move</div>
          <div><b>Drag</b> Box select, <b>double-click</b> select type</div>
          <div><kbd>S</kbd> Stop, <kbd>H</kbd> Hold position, <kbd>P</kbd> Patrol</div>
          <div><b>Hold Shift</b> Plan several stops, also for rally points</div>
          <div><kbd>5</kbd> Select Howitzers, <kbd>D</kbd> Deploy or pack up</div>
          <div><b>Right-click your bunker</b> Soldiers go inside and shoot out</div>
          <div><kbd>Space</kbd> Center camera on selection</div>
          <div><b>Double-tap</b> 1, 2, 3 to jump to them</div>
          <div><b>Arrows</b> / screen edge / minimap: camera</div>
          <div><b>Mouse wheel</b> Zoom</div>
          <div><b>Minimap right-click</b> Order there</div>
          <div><kbd>Tab</kbd> Scoreboard, or next unit type. <kbd>Esc</kbd> Pause, <kbd>M</kbd> Mute</div>
        </div>
        <h3>Builder (press 3)</h3>
        <div class="keys">
          <div><kbd>Z</kbd> Bunker</div><div><kbd>X</kbd> Supply depot</div>
          <div><kbd>C</kbd> Sensor tower</div><div><kbd>V</kbd> Shield tower</div>
          <div><kbd>B</kbd> Sentry turret</div><div><kbd>G</kbd> Howitzer</div>
          <div><kbd>N</kbd> Nuke</div><div><kbd>R</kbd> or <b>right-click</b> a building: repair</div>
        </div>
        <h3>Bunkers (press 2) and upgrades (press 4)</h3>
        <div class="keys">
          <div>The buttons at the bottom right match your keyboard: Q to T, A to G, Z to B</div>
          <div><b>Right-click an upgrade</b> to keep buying it automatically</div>
        </div>
        <div class="screen-actions">
          <button id="help-close" class="big-btn">Back to battle</button>
          <button id="help-tips" class="ghost-btn">${this.hintsOff ? 'Show tips again' : 'Restart tips'}</button>
        </div>
      </div>`;
    if (!this.g.paused) this.g.togglePause();
    document.getElementById('help-close')!.addEventListener('click', () => {
      this.hideOverlay();
      if (this.g.paused) this.g.togglePause();
    });
    document.getElementById('help-tips')!.addEventListener('click', () => {
      this.hintsOff = false;
      this.hintIndex = 0;
      this.hintDone.clear();
      try {
        localStorage.removeItem('zc-hints-off');
      } catch {
        /* ignore */
      }
      this.hideOverlay();
      if (this.g.paused) this.g.togglePause();
    });
  }

  onPause(paused: boolean): void {
    const o = this.el.overlay;
    this.el['pause-btn'].textContent = paused ? '▶' : '❚❚';
    if (paused && o.className === 'hidden') {
      o.className = 'screen dim';
      o.innerHTML = `<div class="screen-card pause"><h2>Paused</h2><p>Press <kbd>Esc</kbd> to resume.</p>
        <div class="screen-actions"><button id="resume-btn" class="big-btn">Resume</button><button id="pause-settings" class="ghost-btn">Settings</button><button id="quit-btn" class="ghost-btn">Restart match</button></div></div>`;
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
        <p class="small muted">Match time ${mins}:${String(secs).padStart(2, '0')}</p>
        <table class="stats"><thead><tr><th>Player</th><th></th><th>Kills</th><th>Losses</th><th>Minerals earned</th><th>Bunkers built</th><th>Bunkers lost</th><th>Buildings razed</th><th>Nukes</th><th>Score</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="screen-actions">
          <button id="again-btn" class="big-btn">Play again</button>
          <button id="menu-btn" class="ghost-btn">Change mode or difficulty</button>
          ${!over ? '<button id="watch-btn" class="ghost-btn">Keep watching</button>' : ''}
        </div>
      </div>`;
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

  onRestart(): void {
    this.endShown = false;
    this.elimShown = false;
    this.upgradesOpen = false;
    this.el.notices.innerHTML = '';
    this.lastSelKey = '';
    this.lastCardKey = '';
    if (!this.hintsOff) {
      this.hintIndex = 0;
      this.hintDone.clear();
    }
    this.onSelectionChange();
    const partners = this.g.world.partners(this.g.human);
    if (partners.length) this.notice(`${partners.map((p) => this.playerName(p.id)).join(' and ')} fights beside you. You see what your partner sees`, 'good');
  }

  closeOverlays(): boolean {
    if (this.el.overlay.querySelector('.help')) {
      this.hideOverlay();
      if (this.g.paused) this.g.togglePause();
      return true;
    }
    if (this.upgradesOpen || this.card.confirmDestroy) {
      this.upgradesOpen = this.card.confirmDestroy = false;
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ notices and hints

  notice(msg: string, kind: NoticeKind = 'info', key?: string): void {
    if (key) {
      const last = this.noticeKeys.get(key) ?? 0;
      if (performance.now() - last < 8000) return;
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

  hint(event: string): void {
    this.hintDone.add(event);
  }

  private disableHints(): void {
    this.hintsOff = true;
    try {
      localStorage.setItem('zc-hints-off', '1');
    } catch {
      /* ignore */
    }
    this.el.hint.classList.add('hidden');
  }

  private updateHint(): void {
    if (this.hintsOff || !this.g.playing || this.g.scenario?.hidesTips) {
      this.el.hint.classList.add('hidden');
      return;
    }
    while (this.hintIndex < HINTS.length && HINTS[this.hintIndex].done.some((d) => this.hintDone.has(d))) {
      this.hintIndex++;
    }
    if (this.hintIndex >= HINTS.length) {
      this.el.hint.classList.add('hidden');
      return;
    }
    const h = HINTS[this.hintIndex];
    const text = `<span class="step">Tip ${this.hintIndex + 1}/${HINTS.length}</span> ${h.text}`;
    if (this.el['hint-text'].dataset.id !== h.id) {
      this.el['hint-text'].innerHTML = text;
      this.el['hint-text'].dataset.id = h.id;
      this.el.hint.classList.remove('pop');
      void this.el.hint.offsetWidth;
      this.el.hint.classList.add('pop');
    }
    this.el.hint.classList.remove('hidden');
  }

  onModeChange(): void {
    const m = this.g.input.mode;
    const bar = this.el.modebar;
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
    const c = this.allCells().find((x) => x.key === key);
    if (c) this.press(c);
    return !!c;
  }

  private allCells(): Cell[] {
    return this.upgradesOpen ? [...this.card.cells(), this.card.nukeCell()] : this.card.cells();
  }

  private press(c: Cell): void {
    if (c.blocked) {
      this.notice(c.blocked, 'warn', c.blocked);
      this.g.audio?.error();
      return;
    }
    c.run();
  }

  buyUpgrade(id: string): void {
    const ok = this.g.world.issueUpgrade(this.g.human, id);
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
    const minerals = this.g.world.players[this.g.human].minerals;
    this.cells = this.allCells();
    const html = (c: Cell, i: number) => {
      const poor = c.cost !== undefined && minerals < c.cost;
      const cls = ['cmd', c.blocked ? 'blocked' : poor ? 'poor' : '', c.tone ?? '', c.auto?.on ? 'auto' : ''].join(' ');
      const foot = c.note ?? (c.cost !== undefined ? `<i class="gem"></i>${c.cost}` : '');
      const why = c.blocked ? `<br><span class="why">${c.blocked}</span>` : '';
      const tip = `${c.id ? '' : `<b>${c.label}</b><br>`}${c.tip}${why}${c.auto?.on ? '<br><span class="on">Automatic is on</span>' : ''}`;
      return `<button class="${cls}" style="grid-area:${Math.floor(c.slot / 5) + 1}/${(c.slot % 5) + 1}${c.slot === 15 ? '/auto/span 5' : ''}" data-cell="${i}" data-key="${c.key}"${c.id ? ` data-up="${c.id}"` : ''} data-tip="${tip.replace(/"/g, '&quot;')}">
        <kbd>${c.key}</kbd>${c.level !== undefined ? `<u>${c.level}</u>` : ''}<span>${c.label}</span><em>${foot}</em></button>`;
    };
    const view = this.card.view();
    const empty = view === 'none' ? '<p class="small muted">Pick something with <kbd>1</kbd> to <kbd>4</kbd>, or click it on the map. Its buttons show up here.</p>' : '';
    const key = `<div class="card-title">${this.card.title()}</div><div class="card-grid">${Array.from({ length: 15 }, (_, k) => (this.cells.some((c) => c.slot === k) ? '' : `<s style="grid-area:${Math.floor(k / 5) + 1}/${(k % 5) + 1}"></s>`)).join('')}${this.cells.map(html).join('')}</div>${empty}`;
    if (key === this.lastCardKey) return;
    this.lastCardKey = key;
    this.el.cmdcard.innerHTML = key;
  }

  private renderTabs(): void {
    const g = this.g;
    const w = g.world;
    const n = [0, 0, 0, 0, 0];
    let idle = false;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || u.owner !== g.human) continue;
      if (u.type === UT.Builder) {
        n[2]++;
        idle ||= u.order === Order.Idle;
      } else n[u.type === UT.Howitzer ? 4 : 0]++;
    }
    for (const s of w.structures) if (s.alive && s.owner === g.human && s.type === ST.Bunker) n[1]++;
    const view = this.card.view();
    const on = [view === 'army', view === 'bunker', view === 'builder', view === 'upgrades', view === 'army' && g.selectedHowitzers().length === g.selection.size];
    if (on[4]) on[0] = false;
    const tab = (i: number, icon: string, label: string, count: string, extra = '') =>
      `<button class="tab ${on[i] ? 'on' : ''} ${extra}" data-tab="${i + 1}" data-tip="${label}${i === 2 && idle ? ': waiting for a job' : ''}"><kbd>${i + 1}</kbd><span class="ico" data-icon="${icon}"></span><span>${label}</span><b>${count}</b></button>`;
    const html = tab(0, 'u0', 'Army', String(n[0])) + tab(1, 'bunker', 'Bunkers', String(n[1])) + tab(2, 'u5', 'Builder', n[2] ? (n[2] > 1 ? String(n[2]) : '') : 'back soon', idle ? 'idle' : '') +
      tab(3, 'up', 'Upgrades', '') + (n[4] ? tab(4, 'u4', 'Howitzers', String(n[4])) : '');
    if (this.el.tabs.dataset.key === html) return;
    this.el.tabs.dataset.key = html;
    this.el.tabs.innerHTML = html;
    this.fillIcons(this.el.tabs);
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
      if (this.upgradesOpen) {
        title.textContent = 'Upgrades';
        body.innerHTML = '<span class="small">Every upgrade works at once, for <b>all</b> your soldiers or buildings, also the ones made later. The first levels are the cheapest.</span>';
      } else if (one || (g.selStructs.size === 1 && single !== null)) {
        const s = one ? null : w.structures[single!];
        title.textContent = one ? `${one.elite ? 'Elite ' : ''}${UNIT_STATS[one.type].name}` : `${s!.elite ? 'Elite ' : ''}${STRUCT_STATS[s!.type].name}`;
        const icon = one ? `u${one.type}` : s!.type === ST.Bunker ? `u${RING_SPAWN[s!.ring]}` : '';
        body.innerHTML = `<div class="struct-info">${icon ? `<span class="ico big" data-icon="${icon}"></span>` : ''}<div class="grow"><div class="bar"><i id="sel-hp"></i></div><span id="sel-hp-text"></span><span id="sel-extra" class="muted"></span></div></div>`;
      } else if (units.length) {
        title.textContent = `${units.length} units selected`;
        body.innerHTML = counts.map((c, t) => (c ? chip(`u${t}`, c, c > 1 ? UNIT_STATS[t].plural : UNIT_STATS[t].name, UNIT_STATS[t].blurb, g.subgroup === t) : '')).join('');
      } else if (g.selStructs.size) {
        title.textContent = `${g.selStructs.size} buildings selected`;
        body.innerHTML = bunkersByRing.map((c, r) => (c ? chip(`u${RING_SPAWN[r]}`, c, `${UNIT_STATS[RING_SPAWN[r]].name} bunker${c > 1 ? 's' : ''}`, `${RING_NAMES[r]}: makes ${UNIT_STATS[RING_SPAWN[r]].plural}`) : '')).join('') +
          (otherStructs ? `<div class="chip"><b>${otherStructs}</b><span>Other</span></div>` : '');
      } else {
        title.textContent = 'Nothing selected';
        body.innerHTML = '<span class="muted small">Press <kbd>1</kbd> for your army, or drag a box around soldiers.</span>';
      }
      this.fillIcons(body);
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
    const p = w.players[g.human];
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
    this.acc = 0;
    const g = this.g;
    const w = g.world;
    const me = g.human;
    const p = w.players[me];
    this.el.clock.textContent = fmtTime(w.time);
    this.el.minerals.textContent = String(p.minerals);
    this.el.supply.textContent = `${p.supplyUsed}/${p.supplyCap}`;
    this.el.supply.classList.toggle('capped', p.supplyUsed >= p.supplyCap);
    if (new URLSearchParams(location.search).has('debug')) {
      this.el.fps.textContent = `${g.fps.toFixed(0)} fps · frame ${g.frameMs.toFixed(1)}ms · sim ${g.simMs.toFixed(1)}ms`;
    }
    this.el.nukes.textContent = String(p.nukes);
    this.el['nukes-res'].classList.toggle('none', !p.nukes);
    const closed = w.time < TRADE.opensAt;
    const row = (i: number) => {
      const pl = w.players[i];
      const partner = i !== me && w.allied(i, me);
      const give = partner && pl.alive && p.alive
        ? `<button class="give${closed || p.minerals < TRADE.step ? ' off' : ''}" data-to="${i}" title="Send ${TRADE.step} of your minerals to ${this.playerName(i)}"><i class="gem"></i>Send ${TRADE.step}${closed ? ` at ${fmtTime(TRADE.opensAt)}` : ''}</button>` : '';
      return `<div class="pl ${pl.alive ? '' : 'dead'}"><span class="dot" style="background:${TEAM[i]}"></span><span class="nm">${this.playerName(i)}</span><span>${pl.bunkerCount}</span><span>${pl.stats.kills}</span><span>${pl.stats.score}</span></div>${give}`;
    };
    const teams = [...new Set(w.players.map((pl) => pl.team))];
    const board = `<div class="pl head"><span></span><span></span><span>Bunkers</span><span>Kills</span><span>Score</span></div>${teams.map((t) =>
      `<div class="team${w.mode === 'teams' ? ' pair' : ''}${t === p.team ? ' own' : ''}">${w.players.filter((pl) => pl.team === t).map((pl) => row(pl.id)).join('')}</div>`).join('')}`;
    if (this.boardHtml !== board) this.el.players.innerHTML = this.boardHtml = board;
    this.renderTabs();
    this.renderSelection();
    this.renderCard();
    this.updateHint();
    if (g.teamOut && !this.elimShown) {
      this.elimShown = true;
      this.g.audio?.defeat();
      this.showEnd(w.winner);
    }
  }
}

/** One dot per player, partners side by side, so a mode explains itself at a glance. */
function modeDots(mode: Mode): string {
  const { colors, teamSize } = MODES[mode];
  const teams = Array.from({ length: colors.length / teamSize }, (_, t) => colors.slice(t * teamSize, (t + 1) * teamSize));
  return teams.map((t) => `<span>${t.map((c) => `<b style="background:${c}"></b>`).join('')}</span>`).join('');
}

/** A small bunker seen from above: an eight-sided body with its door at the bottom. */
function bunkerIcon(color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 52;
  c.style.width = c.style.height = '26px';
  const x = c.getContext('2d')!;
  x.fillStyle = color;
  x.beginPath();
  for (const [px, py] of [[17, 7], [35, 7], [45, 17], [45, 33], [35, 43], [32, 43], [32, 34], [20, 34], [20, 43], [17, 43], [7, 33], [7, 17]]) x.lineTo(px, py);
  x.fill();
  return c;
}

export function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
