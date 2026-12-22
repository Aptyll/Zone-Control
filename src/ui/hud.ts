import {
  BUILD, NUKE, PLAYER_NAMES, RING_NAMES, RING_SPAWN, SIEGE, SIM_HZ, ST, STRUCT_STATS, UNIT_STATS, UPGRADES, UT,
  COMBAT_TYPES, type Difficulty, type UnitType,
} from '../config';
import type { Game } from '../game';
import { TEAM } from '../render/palette';
import { unitIcon } from '../render/shapes';
import { startTutorial, tutorialDone } from '../tutorial';

type NoticeKind = 'info' | 'good' | 'warn' | 'bad' | 'big';

interface BuildButton {
  key: string;
  label: string;
  cost: () => number;
  tip: string;
  kind: 'struct' | 'unit' | 'nuke';
  struct?: number;
  unit?: UnitType;
}

const HINTS: Array<{ id: string; text: string; done: string[] }> = [
  { id: 'army', text: 'Your bunker spawns <b>Troopers</b> for free, forever. Press <kbd>1</kbd> to select your whole army.', done: ['army'] },
  { id: 'move', text: '<b>Right-click</b> to move. Press <kbd>A</kbd> then <b>left-click</b> to attack-move: units stop to fight on the way.', done: ['move', 'attack'] },
  { id: 'rally', text: 'Press <kbd>2</kbd> to select your bunkers, then <b>right-click</b> to set a rally point. New units attack-move there.', done: ['rally'] },
  { id: 'builder', text: 'Kills pay minerals. Press <kbd>3</kbd> for your Builder, then <kbd>B</kbd> to place a bunker. <b>Inner rings spawn stronger units.</b>', done: ['builder', 'placed'] },
  { id: 'upgrades', text: 'Press <kbd>4</kbd> for upgrades. Destroy every enemy bunker to win. Good luck, commander!', done: ['upgrades'] },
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
  private icons: Record<string, HTMLCanvasElement> = {};
  private endShown = false;
  private elimShown = false;
  private tooltip!: HTMLElement;
  difficulty: Difficulty = 'normal';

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
    return PLAYER_NAMES[i];
  }

  // ------------------------------------------------------------------ DOM construction

  private build(): void {
    const r = this.root;
    r.insertAdjacentHTML('beforeend', `
      <div id="topleft" class="panel">
        <div class="row"><span id="clock">00:00</span><button id="help-btn" class="icon-btn" data-tip="Controls (F1)">?</button><button id="mute-btn" class="icon-btn" data-tip="Mute sound (M)">♪</button><button id="pause-btn" class="icon-btn" data-tip="Pause (P)">❚❚</button></div>
        <div id="players"></div>
      </div>
      <div id="resources" class="panel">
        <div class="res" data-tip="Minerals. Earn them from kills and crystals."><span class="gem"></span><span id="minerals">0</span></div>
        <div class="res" data-tip="Supply used / cap. Bunkers pause spawning at the cap. Bunkers add 5, depots add 10."><span class="sup"></span><span id="supply">0/50</span></div>
        <div id="fps"></div>
      </div>
      <div id="notices"></div>
      <div id="hint" class="panel hidden"><div id="hint-text"></div><button id="hint-close" class="icon-btn" data-tip="Hide tips">✕</button></div>
      <div id="selpanel" class="panel"><div id="sel-title"></div><div id="sel-body"></div></div>
      <div id="cmdcard" class="panel"></div>
      <div id="upgrades" class="panel hidden"></div>
      <div id="modebar" class="hidden"></div>
      <div id="overlay" class="hidden"></div>
      <div id="tooltip" class="hidden"></div>
    `);
    for (const id of ['topleft', 'clock', 'players', 'minerals', 'supply', 'notices', 'hint', 'hint-text', 'selpanel',
      'sel-title', 'sel-body', 'cmdcard', 'upgrades', 'overlay', 'modebar', 'fps', 'mute-btn', 'pause-btn', 'help-btn']) {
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
      const rect = t.getBoundingClientRect();
      const tw = this.tooltip.offsetWidth;
      const th = this.tooltip.offsetHeight;
      let x = rect.left + rect.width / 2 - tw / 2;
      let y = rect.top - th - 8;
      if (y < 8) y = rect.bottom + 8;
      x = Math.max(8, Math.min(window.innerWidth - tw - 8, x));
      this.tooltip.style.left = `${x}px`;
      this.tooltip.style.top = `${y}px`;
    });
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
              <li>Bunkers spawn units <b>for free</b>. You never train units.</li>
              <li>You command the army: <kbd>1</kbd> select army, <b>right-click</b> move, <kbd>A</kbd>+click attack-move.</li>
              <li>Kills and crystals pay <b>minerals</b>. Spend them on bunkers and upgrades.</li>
              <li><b>Destroy every enemy bunker</b> to win. Lose all of yours and you are out.</li>
            </ol>
          </div>
          <div>
            <h3>The rings</h3>
            <p class="small">The ring a bunker stands in decides what it spawns. Inner rings are stronger but contested by everyone.</p>
            ${unitRows}
          </div>
        </div>
        <div class="tut-entry ${fresh ? 'fresh' : ''}">
          <div class="tut-entry-text"><b>${fresh ? 'New here?' : 'Tutorial'}</b>Play a guided 3 minute match and learn every control by doing it.</div>
          <button id="tut-btn" class="${fresh ? 'big-btn' : 'ghost-btn'}">${fresh ? 'Start tutorial' : 'Replay tutorial'}</button>
        </div>
        <h3>Difficulty</h3>
        <div class="diff">
          <button data-d="easy">Easy<small>Relaxed opponents</small></button>
          <button data-d="normal" class="sel">Normal<small>Fair fight, no cheats</small></button>
          <button data-d="hard">Hard<small>Sharp and aggressive</small></button>
        </div>
        <button id="start-btn" class="big-btn">Start match</button>
        <p class="small muted">You vs 3 AI opponents, free for all. Press <kbd>F1</kbd> in game for all controls.</p>
      </div>`;
    this.fillIcons(o);
    o.querySelectorAll<HTMLButtonElement>('.diff button').forEach((b) => b.addEventListener('click', () => {
      o.querySelectorAll('.diff button').forEach((x) => x.classList.remove('sel'));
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
      o.querySelectorAll<HTMLButtonElement>('.diff button').forEach((x) => x.classList.toggle('sel', x.dataset.d === saved));
    }
    document.getElementById('tut-btn')!.addEventListener('click', () => {
      this.g.audio?.click();
      startTutorial(this.g);
    });
    document.getElementById('start-btn')!.addEventListener('click', () => {
      try {
        localStorage.setItem('zc-difficulty', this.difficulty);
      } catch {
        /* ignore */
      }
      this.hideOverlay();
      this.g.audio?.click();
      this.g.restart({ difficulty: this.difficulty });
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
          <div><kbd>4</kbd> Upgrades menu</div>
          <div><b>Right-click</b> Move / attack target / set rally</div>
          <div><kbd>A</kbd> + <b>left-click</b> Attack-move</div>
          <div><b>Drag</b> Box select, <b>double-click</b> select type</div>
          <div><kbd>S</kbd> Stop</div>
          ${this.g.world.siege ? '<div><kbd>D</kbd> Deploy or pack up Howitzers</div>' : ''}
          <div><kbd>Space</kbd> Center camera on selection</div>
          <div><b>Double-tap</b> 1, 2, 3 to jump to them</div>
          <div><b>Arrows</b> / screen edge / minimap: camera</div>
          <div><b>Mouse wheel</b> Zoom</div>
          <div><b>Minimap right-click</b> Order there</div>
          <div><kbd>P</kbd> Pause, <kbd>M</kbd> Mute</div>
        </div>
        <h3>Builder (press 3)</h3>
        <div class="keys">
          <div><kbd>B</kbd> Bunker</div><div><kbd>V</kbd> Supply depot</div>
          <div><kbd>C</kbd> Sensor tower</div><div><kbd>X</kbd> Shield tower</div>
          <div><kbd>Z</kbd> Howitzer</div><div><kbd>H</kbd> Extra builder</div>
          <div><kbd>N</kbd> Nuke (${NUKE.cooldown}s cooldown)</div><div><b>Right-click</b> damaged building: repair</div>
        </div>
        <h3>Upgrades menu (press 4)</h3>
        <div class="keys">
          <div><kbd>Q</kbd>-<kbd>T</kbd> Weapons for each unit</div>
          <div><kbd>A</kbd>-<kbd>G</kbd> Armor for each unit</div>
          <div><kbd>Z</kbd>-<kbd>M</kbd> Bunker plating and research</div>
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
      o.innerHTML = `<div class="screen-card pause"><h2>Paused</h2><p>Press <kbd>P</kbd> or <kbd>Esc</kbd> to resume.</p>
        <div class="screen-actions"><button id="resume-btn" class="big-btn">Resume</button><button id="quit-btn" class="ghost-btn">Restart match</button></div></div>`;
      document.getElementById('resume-btn')!.addEventListener('click', () => this.g.togglePause());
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
    const won = winner === me;
    const over = winner >= 0;
    this.endShown = true;
    if (won) this.g.audio?.victory();
    else if (!this.elimShown) this.g.audio?.defeat();
    this.elimShown = true;
    const mins = Math.floor(w.time / 60);
    const secs = Math.floor(w.time % 60);
    const rows = w.players.map((p, i) => {
      const s = p.stats;
      const status = i === winner ? '<span class="win">Winner</span>' : p.alive ? '<span class="muted">Alive</span>' : `<span class="muted">Out at ${fmtTime(p.eliminatedTick / SIM_HZ)}</span>`;
      return `<tr><td><span class="dot" style="background:${TEAM[i]}"></span>${this.playerName(i)}</td><td>${status}</td><td>${s.kills}</td><td>${s.losses}</td><td>${s.mineralsEarned}</td><td>${s.bunkersBuilt}</td><td>${s.bunkersLost}</td><td>${s.structuresDestroyed}</td><td>${s.nukes}</td></tr>`;
    }).join('');
    const o = this.el.overlay;
    o.className = 'screen';
    o.innerHTML = `
      <div class="screen-card end ${won ? 'won' : 'lost'}">
        <h1>${won ? 'VICTORY' : 'DEFEAT'}</h1>
        <p class="tag">${won ? 'Every enemy bunker is rubble. The zone is yours.' : over ? `${this.playerName(winner)} controls the zone.` : 'All of your bunkers have fallen.'}</p>
        <p class="small muted">Match time ${mins}:${String(secs).padStart(2, '0')}</p>
        <table class="stats"><thead><tr><th>Player</th><th></th><th>Kills</th><th>Losses</th><th>Minerals earned</th><th>Bunkers built</th><th>Bunkers lost</th><th>Buildings razed</th><th>Nukes</th></tr></thead><tbody>${rows}</tbody></table>
        <div class="screen-actions">
          <button id="again-btn" class="big-btn">Play again</button>
          <button id="menu-btn" class="ghost-btn">Change difficulty</button>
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
    this.el.upgrades.classList.add('hidden');
    this.el.notices.innerHTML = '';
    this.lastSelKey = '';
    this.lastCardKey = '';
    if (!this.hintsOff) {
      this.hintIndex = 0;
      this.hintDone.clear();
    }
    this.onSelectionChange();
  }

  closeOverlays(): boolean {
    if (this.el.overlay.querySelector('.help')) {
      this.hideOverlay();
      if (this.g.paused) this.g.togglePause();
      return true;
    }
    if (this.upgradesOpen) {
      this.toggleUpgrades();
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
    if (m.kind === 'attack') bar.innerHTML = '<b>Attack-move:</b> left-click the ground or minimap. Units fight anything on the way. <span class="muted">Right-click or Esc to cancel</span>';
    else if (m.kind === 'build') bar.innerHTML = `<b>Place ${STRUCT_STATS[m.struct].name}:</b> left-click a valid spot (green). Shift-click to place several. <span class="muted">Right-click or Esc to cancel</span>`;
    else if (m.kind === 'nuke') bar.innerHTML = `<b>Nuke:</b> left-click a target. ${NUKE.warning}s warning, hits <b>everything</b> including your own units. <span class="muted">Right-click or Esc to cancel</span>`;
  }

  // ------------------------------------------------------------------ upgrades

  toggleUpgrades(): void {
    this.upgradesOpen = !this.upgradesOpen;
    this.el.upgrades.classList.toggle('hidden', !this.upgradesOpen);
    if (this.upgradesOpen) {
      this.g.action('upgrades');
      this.renderUpgrades();
    }
    this.g.audio?.click();
  }

  handleUpgradeKey(key: string): boolean {
    const def = UPGRADES.find((u) => u.key === key);
    if (!def) return false;
    this.buyUpgrade(def.id);
    return true;
  }

  private buyUpgrade(id: string): void {
    const ok = this.g.world.issueUpgrade(this.g.human, id);
    const cell = this.el.upgrades.querySelector<HTMLElement>(`[data-up="${id}"]`);
    if (cell) {
      cell.classList.remove('flash-ok', 'flash-bad');
      void cell.offsetWidth;
      cell.classList.add(ok ? 'flash-ok' : 'flash-bad');
    }
    if (!ok) this.g.audio?.error();
    this.renderUpgrades();
  }

  private renderUpgrades(): void {
    const w = this.g.world;
    const me = this.g.human;
    const p = w.players[me];
    const cell = (id: string) => {
      const def = UPGRADES.find((u) => u.id === id)!;
      const lvl = p.level(id);
      const cost = w.upgradeCostFor(me, id);
      const maxed = lvl >= def.maxLevel;
      const afford = !maxed && cost >= 0 && p.minerals >= cost;
      const levelText = def.maxLevel === 1 ? (maxed ? 'Done' : 'Research') : `${lvl}/${def.maxLevel}`;
      return `<button class="up ${maxed ? 'maxed' : afford ? 'afford' : 'poor'}" data-up="${id}" data-tip="${def.blurb}">
        <kbd>${def.key}</kbd><span class="up-name">${def.name}</span>
        <span class="up-lvl">${levelText}</span><span class="up-cost">${maxed ? '' : cost >= 0 ? `<i class="gem"></i>${cost}` : ''}</span>
        ${def.maxLevel > 1 ? `<span class="pips">${'<i></i>'.repeat(lvl)}${'<b></b>'.repeat(def.maxLevel - lvl)}</span>` : ''}</button>`;
    };
    const head = COMBAT_TYPES.map((t) => `<div class="up-head"><span class="ico" data-icon="u${t}"></span>${UNIT_STATS[t].name}</div>`).join('');
    const key = `${p.minerals}|${JSON.stringify(p.upgrades)}`;
    if (this.el.upgrades.dataset.key === key) return;
    this.el.upgrades.dataset.key = key;
    this.el.upgrades.innerHTML = `
      <div class="up-title"><span>Upgrades</span><span class="muted small">Apply instantly to all units. Press keys or click. <kbd>4</kbd> closes</span></div>
      <div class="up-grid">
        ${head}
        ${COMBAT_TYPES.map((t) => cell(`w${t}`)).join('')}
        ${COMBAT_TYPES.map((t) => cell(`a${t}`)).join('')}
      </div>
      <div class="up-research">${['bunkerHp', 'stim', 'combatShield', 'nitro', 'slow', 'siegeRange', 'splash'].map(cell).join('')}</div>`;
    this.fillIcons(this.el.upgrades);
    this.el.upgrades.querySelectorAll<HTMLElement>('[data-up]').forEach((b) =>
      b.addEventListener('click', () => this.buyUpgrade(b.dataset.up!)));
  }

  // ------------------------------------------------------------------ builder card

  private builderButtons(): BuildButton[] {
    const w = this.g.world;
    const me = this.g.human;
    const sb = (type: number, key: string): BuildButton => ({
      key, label: STRUCT_STATS[type].name, kind: 'struct', struct: type,
      cost: () => w.structCost(me, type as 0 | 1 | 2 | 3), tip: STRUCT_STATS[type].blurb,
    });
    return [
      sb(ST.Bunker, 'B'), sb(ST.Depot, 'V'), sb(ST.Sensor, 'C'), sb(ST.Shield, 'X'),
      { key: 'Z', label: 'Howitzer', kind: 'unit', unit: UT.Howitzer, cost: () => BUILD.howitzerCost,
        tip: `${w.siege ? SIEGE.blurb : UNIT_STATS[UT.Howitzer].blurb} Uses ${UNIT_STATS[UT.Howitzer].supply} supply.` },
      { key: 'H', label: 'Builder', kind: 'unit', unit: UT.Builder, cost: () => BUILD.builderCost,
        tip: 'A second builder. Build and repair in two places at once.' },
      { key: 'N', label: 'Nuke', kind: 'nuke', cost: () => 0,
        tip: `Free, ${NUKE.cooldown}s cooldown. ${NUKE.damage} damage at the center, falling to zero at the edge. Hits your own units too!` },
    ];
  }

  handleBuilderKey(key: string): void {
    const b = this.builderButtons().find((x) => x.key === key);
    if (b) this.pressBuilderButton(b);
  }

  private pressBuilderButton(b: BuildButton): void {
    const g = this.g;
    const me = g.human;
    const p = g.world.players[me];
    if (b.kind === 'struct') {
      if (p.minerals < b.cost()) {
        this.notice(`Not enough minerals (${b.cost()} needed)`, 'warn', 'minerals');
        g.audio?.error();
        return;
      }
      g.input.setMode({ kind: 'build', struct: b.struct! });
      if (b.struct === ST.Bunker) this.g.action('placed');
    } else if (b.kind === 'unit') {
      const builder = g.selectedBuilders()[0];
      if (builder === undefined) return;
      if (!g.world.issueProduce(me, builder, b.unit!)) g.audio?.error();
      else g.audio?.order();
    } else {
      if (g.world.nukeCooldownLeft(me) > 0) {
        this.notice(`Nuke ready in ${Math.ceil(g.world.nukeCooldownLeft(me))}s`, 'warn', 'nukecd');
        g.audio?.error();
        return;
      }
      g.input.setMode({ kind: 'nuke' });
    }
    g.audio?.click();
  }

  // ------------------------------------------------------------------ selection panel and command card

  onSelectionChange(): void {
    this.lastSelKey = '';
    this.lastCardKey = '';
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
    const key = `${counts.join(',')}|${bunkersByRing.join(',')}|${otherStructs}|${g.selStructs.size === 1 ? single : ''}`;
    const title = this.el['sel-title'];
    const body = this.el['sel-body'];
    if (key !== this.lastSelKey) {
      this.lastSelKey = key;
      if (g.selection.size) {
        title.textContent = `${g.selection.size} unit${g.selection.size > 1 ? 's' : ''} selected`;
        body.innerHTML = counts.map((c, t) => c ? `<div class="chip" data-tip="${UNIT_STATS[t].blurb}"><span class="ico" data-icon="u${t}"></span><b>${c}</b><span>${c > 1 ? UNIT_STATS[t].plural : UNIT_STATS[t].name}</span></div>` : '').join('');
        this.fillIcons(body);
      } else if (g.selStructs.size) {
        if (g.selStructs.size === 1 && single !== null) {
          const s = w.structures[single];
          title.textContent = STRUCT_STATS[s.type].name + (s.type === ST.Bunker ? ` · ${RING_NAMES[s.ring]}` : '');
          body.innerHTML = `<div class="struct-info"><div class="bar"><i id="sel-hp"></i></div><span id="sel-hp-text"></span><span id="sel-extra" class="muted"></span></div>`;
        } else {
          title.textContent = `${g.selStructs.size} structures selected`;
          body.innerHTML = bunkersByRing.map((c, r) => c ? `<div class="chip" data-tip="Bunkers in the ${RING_NAMES[r].toLowerCase()} spawn ${UNIT_STATS[RING_SPAWN[r]].plural}"><span class="ico" data-icon="u${RING_SPAWN[r]}"></span><b>${c}</b><span>${RING_NAMES[r]}</span></div>` : '').join('') +
            (otherStructs ? `<div class="chip"><b>${otherStructs}</b><span>Other</span></div>` : '');
          this.fillIcons(body);
        }
      } else {
        title.textContent = 'Nothing selected';
        body.innerHTML = '<span class="muted small">Press <kbd>1</kbd> for army, <kbd>2</kbd> for bunkers, <kbd>3</kbd> for builder. Drag to box select.</span>';
      }
    }
    if (g.selStructs.size === 1 && single !== null) {
      const s = w.structures[single];
      const bar = document.getElementById('sel-hp');
      if (bar) bar.style.width = `${Math.max(0, (100 * s.hp) / s.maxHp)}%`;
      const txt = document.getElementById('sel-hp-text');
      if (txt) txt.textContent = `${Math.ceil(s.hp)} / ${s.maxHp}`;
      const extra = document.getElementById('sel-extra');
      if (extra) {
        if (!s.built) extra.textContent = `Under construction ${Math.floor(s.progress * 100)}%`;
        else if (s.type === ST.Bunker) {
          const t = RING_SPAWN[s.ring];
          const p = w.players[s.owner];
          extra.textContent = p.supplyUsed >= p.supplyCap ? 'Supply capped: spawning paused' : `Next ${UNIT_STATS[t].name} in ${(s.spawnTimer / SIM_HZ).toFixed(1)}s`;
        } else extra.textContent = '';
      }
    }
  }

  private renderCard(): void {
    const g = this.g;
    const w = g.world;
    const me = g.human;
    const p = w.players[me];
    const card = this.el.cmdcard;
    const hasArmy = g.selectionHasArmy();
    const hasBuilder = g.selectionHasBuilder();
    const bunkers = [...g.selStructs].some((id) => w.structures[id].type === ST.Bunker);
    const mode = hasBuilder ? 'builder' : hasArmy ? 'army' : bunkers ? 'bunker' : 'none';
    const nukeLeft = Math.ceil(w.nukeCooldownLeft(me));
    const builderState = hasBuilder ? this.builderStatus() : '';
    const guns = mode === 'army' ? this.gunState() : '';
    const key = `${mode}|${p.minerals}|${p.bunkerCount}|${nukeLeft}|${builderState}|${p.rallyX}|${guns}`;
    if (key === this.lastCardKey) return;
    this.lastCardKey = key;
    if (mode === 'army') {
      card.innerHTML = `<div class="card-title">Army orders</div>
        <div class="card-grid">
          <button class="cmd" id="cmd-attack" data-tip="Attack-move: units fight anything they meet on the way (A, then left-click)."><kbd>A</kbd><span>Attack</span></button>
          <button class="cmd" id="cmd-stop" data-tip="Stop and hold position (S)."><kbd>S</kbd><span>Stop</span></button>
          ${this.deployButton(guns)}
          <div class="cmd info" data-tip="Right-click ground to move (ignores enemies). Right-click an enemy to focus it."><kbd>RMB</kbd><span>Move</span></div>
        </div>`;
      document.getElementById('cmd-attack')!.addEventListener('click', () => g.input.setMode({ kind: 'attack' }));
      document.getElementById('cmd-stop')!.addEventListener('click', () => g.commandStop());
      document.getElementById('cmd-deploy')?.addEventListener('click', () => g.commandDeploy());
    } else if (mode === 'bunker') {
      card.innerHTML = `<div class="card-title">Bunkers</div>
        <p class="small">Bunkers spawn units for free. <b>Right-click</b> anywhere to set a shared rally point: new units attack-move there.</p>
        <p class="small muted">${p.rallyX >= 0 ? 'Rally point set.' : 'No rally point: units gather by their bunker.'}</p>
        <p class="small muted">Next bunker costs <b>${w.structCost(me, ST.Bunker)}</b>. Build with the Builder (<kbd>3</kbd> then <kbd>B</kbd>).</p>`;
    } else if (mode === 'builder') {
      const buttons = this.builderButtons();
      card.innerHTML = `<div class="card-title">Builder <span class="muted small">${builderState}</span></div>
        <div class="card-grid">${buttons.map((b) => {
          const cost = b.cost();
          const disabled = b.kind === 'nuke' ? nukeLeft > 0 : p.minerals < cost;
          const costText = b.kind === 'nuke' ? (nukeLeft > 0 ? `${nukeLeft}s` : 'Ready') : `<i class="gem"></i>${cost}`;
          return `<button class="cmd ${disabled ? 'disabled' : ''} ${b.kind === 'nuke' ? 'nuke' : ''}" data-key="${b.key}" data-tip="<b>${b.label}</b><br>${b.tip}"><kbd>${b.key}</kbd><span>${b.label}</span><em>${costText}</em></button>`;
        }).join('')}</div>`;
      card.querySelectorAll<HTMLElement>('[data-key]').forEach((el) => el.addEventListener('click', () => {
        const b = buttons.find((x) => x.key === el.dataset.key);
        if (b) this.pressBuilderButton(b);
      }));
    } else {
      card.innerHTML = `<div class="card-title">Commands</div><p class="small muted">Select something to see its commands.</p>
        <div class="card-grid">
          <button class="cmd" id="cmd-army" data-tip="Select all army units"><kbd>1</kbd><span>Army</span></button>
          <button class="cmd" id="cmd-bunk" data-tip="Select all bunkers"><kbd>2</kbd><span>Bunkers</span></button>
          <button class="cmd" id="cmd-build" data-tip="Select builder"><kbd>3</kbd><span>Builder</span></button>
          <button class="cmd" id="cmd-up" data-tip="Open upgrades"><kbd>4</kbd><span>Upgrades</span></button>
        </div>`;
      document.getElementById('cmd-army')!.addEventListener('click', () => g.selectArmy());
      document.getElementById('cmd-bunk')!.addEventListener('click', () => g.selectBunkers());
      document.getElementById('cmd-build')!.addEventListener('click', () => g.selectBuilders());
      document.getElementById('cmd-up')!.addEventListener('click', () => this.toggleUpgrades());
    }
  }

  /** What the Deploy button should say: '' without Howitzers, else the next action and how many are moving. */
  private gunState(): string {
    const ids = this.g.selectedHowitzers();
    if (!ids.length) return '';
    const moving = ids.filter((id) => {
      const u = this.g.world.units[id];
      return u.siege !== u.siegeGoal;
    }).length;
    return `${this.g.deployNext() ? 'deploy' : 'pack'}:${moving > 0 ? 'moving' : 'still'}`;
  }

  private deployButton(state: string): string {
    if (!state) return '';
    const D = SIEGE.deployed;
    const deploy = state.startsWith('deploy');
    const tip = deploy
      ? `<b>Deploy</b> (D)<br>Dig in and raise the gun. Range ${D.range}, big splash, but it cannot move or hit anything closer than ${D.minRange}. Takes ${SIEGE.deployTime}s.`
      : `<b>Pack up</b> (D)<br>Fold the gun so the Howitzer can drive again. Takes ${SIEGE.packTime}s. A move order does this for you.`;
    return `<button class="cmd" id="cmd-deploy" data-tip="${tip}"><kbd>D</kbd><span>${deploy ? 'Deploy' : 'Pack up'}</span>${state.endsWith('moving') ? '<em>...</em>' : ''}</button>`;
  }

  private builderStatus(): string {
    const g = this.g;
    const w = g.world;
    const id = g.selectedBuilders()[0];
    if (id === undefined) return '';
    const u = w.units[id];
    if (u.channelLeft > 0) return `Building ${UNIT_STATS[u.buildType].name}... ${Math.ceil(u.channelLeft / SIM_HZ)}s`;
    if (u.buildSite >= 0) return 'Constructing';
    if (u.buildType >= 0) return 'Moving to build site';
    return '';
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
    this.el.players.innerHTML = w.players.map((pl, i) => {
      const units = this.unitCount(i);
      return `<div class="pl ${pl.alive ? '' : 'dead'}"><span class="dot" style="background:${TEAM[i]}"></span><span class="nm">${this.playerName(i)}</span>
        <span class="bk" data-tip="Bunkers">■ ${pl.bunkerCount}</span>${i === me ? `<span class="un">${units} units</span>` : ''}</div>`;
    }).join('');
    this.renderSelection();
    this.renderCard();
    if (this.upgradesOpen) this.renderUpgrades();
    this.updateHint();
    if (!p.alive && !this.elimShown) {
      this.elimShown = true;
      this.g.audio?.defeat();
      this.showEnd(w.winner);
    }
  }

  private unitCount(player: number): number {
    const w = this.g.world;
    let n = 0;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (u.alive && u.owner === player && u.type !== UT.Builder) n++;
    }
    return n;
  }
}

export function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
