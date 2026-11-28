// HUD mock for the hybrid concept, in plain DOM.
//
// Layout and information follow Zone Control's own HUD (the StarCraft II mod Noah plays), which he
// wants kept: a console across the bottom of the screen with a framed square minimap and the game
// clock on the left, control-group tabs (1 army, 2 bunkers, 3 builder, 4 upgrades) above a center
// selection panel, a unit preview slot, and a 5 x 3 hotkey grid on the right; minerals, supply and
// a Scoreboard button at the top right. Everything drawn here is original: our own panel shapes
// (chamfered, beveled dark glass with teal edges), our own icons (the pieces' own silhouettes and
// simple glyphs), system fonts, and a 3D model preview instead of a character portrait.
//
// The HUD is laid out on a fixed 1600 x 900 design canvas and scaled to the window.

import { FOOTPRINT, polygonToSvgPath, regular } from './shapes.js';
import { TEAMS, GROUND, ACCENT, CRYSTAL } from './palette.js';
import { BUNKERS, CRYSTALS, TILES, TILE, HALF, tileRing, isBay, bayOwner, UNIT_NAME, WATCHTOWER } from './scenario.js';

const W0 = 1600, H0 = 900;
const ORDER = ['howitzer', 'sniper', 'brute', 'raider', 'trooper', 'builder'];
const HEALTH = (f) => (f > 0.66 ? '#63D68F' : f > 0.33 ? '#E3C24E' : '#E2594F');

function unitIcon(key, size, fill, stroke) {
  const fp = FOOTPRINT[key];
  const ext = Math.max(...fp.map(([x, z]) => Math.max(Math.abs(x), Math.abs(z))));
  const sc = (size * 0.4) / ext;
  const c = size / 2;
  let extra = '';
  const dark = '#0a0e14';
  if (key === 'brute') extra = `<path d="${polygonToSvgPath(regular(4, 0.3, Math.PI / 4), sc, c, c)}" fill="${dark}"/>`;
  if (key === 'trooper') extra = `<rect x="${c - size * 0.04}" y="${size * 0.04}" width="${size * 0.08}" height="${size * 0.24}" fill="${dark}"/>`;
  if (key === 'sniper') extra = `<rect x="${c - size * 0.025}" y="0" width="${size * 0.05}" height="${size * 0.32}" fill="${dark}"/>`;
  if (key === 'howitzer') extra = `<rect x="${c - size * 0.06}" y="${size * 0.02}" width="${size * 0.12}" height="${size * 0.42}" fill="${dark}"/><circle cx="${c}" cy="${c}" r="${size * 0.16}" fill="none" stroke="${dark}" stroke-width="${size * 0.06}"/>`;
  if (key === 'builder') extra = `<circle cx="${c}" cy="${c}" r="${size * 0.11}" fill="none" stroke="#e8edf5" stroke-width="${size * 0.05}"/>`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><path d="${polygonToSvgPath(fp, sc, c, c)}" fill="${fill}" ${stroke ? `stroke="${stroke}" stroke-width="1"` : ''}/>${extra}</svg>`;
}

// Simple original glyphs for commands and HUD buttons (24 x 24 viewBox, stroked).
const G = {
  move: '<path d="M4 12h13M12 6l6 6-6 6"/>',
  attack: '<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  center: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><circle cx="12" cy="12" r="2.5"/>',
  sword: '<path d="M5 19l9-9M14 4h6v6l-9 9-3-3zM4 16l4 4"/>',
  shield: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/>',
  plate: '<path d="M4 7l8-4 8 4v10l-8 4-8-4z"/><path d="M4 7l8 4 8-4M12 11v10"/>',
  bolt: '<path d="M13 3L5 13h6l-1 8 8-10h-6z"/>',
  cross: '<path d="M12 5v14M5 12h14"/><circle cx="12" cy="12" r="8"/>',
  boot: '<path d="M7 4h5v8l6 3v4H6z"/>',
  snow: '<path d="M12 3v18M4 7.5l16 9M4 16.5l16-9"/>',
  barrel: '<path d="M3 14h12l3-2h3M3 10h12"/><path d="M3 10v4"/>',
  burst: '<path d="M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3.5 3.5M15.5 15.5L19 19M19 5l-3.5 3.5M8.5 15.5L5 19"/>',
  nuke: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/>',
  depot: '<rect x="4" y="9" width="16" height="11" rx="1"/><path d="M8 9V5h8v4M4 14h16"/>',
  sensor: '<path d="M12 21V11"/><path d="M6 10a6 6 0 0112 0"/><path d="M3 8a10 10 0 0118 0"/>',
  tower: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M12 8v8M8 12h8"/>',
  bunker: '<path d="M8 4h8l4 4v8l-4 4H8l-4-4V8z"/><path d="M10 9h4l2 3-2 3h-4l-2-3z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 115 0c0 1.5-2.5 2-2.5 4M12 17v.5"/>',
  chat: '<path d="M4 5h16v10H9l-5 4z"/>',
  ping: '<circle cx="12" cy="12" r="2"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="10" opacity=".5"/>',
  terrain: '<path d="M3 17l5-7 4 5 3-4 6 6z"/>',
  team: '<circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><path d="M2 20c1-4 4-5 6-5s5 1 6 5M10 20c1-4 4-5 6-5s5 1 6 5"/>',
  up: '<path d="M12 4l7 8h-4v8H9v-8H5z"/>',
  idle: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
};
const glyph = (k, size = 24, color = 'currentColor', sw = 1.8) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" style="color:${color}">${G[k]}</svg>`;

const mineralSvg = `<svg width="20" height="20" viewBox="0 0 22 22"><path d="M11 1 L18 8 L11 21 L4 8Z" fill="${ACCENT.mineral}"/><path d="M11 1 L18 8 L11 9Z" fill="#fff0b0"/><path d="M4 8 L11 9 L11 21Z" fill="#b8932a"/></svg>`;
const supplySvg = unitIcon('trooper', 20, '#cfd6e4');

// Army command card, builder card and the upgrades card, laid out on the 5 x 3 grid.
// Keys are the game's real hotkeys (src/input, src/config.ts UPGRADES and builder buttons).
const UNIT_COLS = ['trooper', 'raider', 'brute', 'sniper', 'howitzer'];
const UPG = { w: [3, 2, 2, 3, 1], a: [2, 2, 1, 1, 0], cost: { w: [150, 160, 200, 310, 220], a: [120, 160, 150, 190, 150] } };
function cards() {
  const army = [
    { key: 'RMB', g: 'move', label: 'Move' }, { key: 'A', g: 'attack', label: 'Attack', hot: true }, { key: 'S', g: 'stop', label: 'Stop' },
    { key: 'Spc', g: 'center', label: 'Center' }, null,
    null, null, null, null, null,
    null, null, null, null, null,
  ];
  const builder = [
    { key: 'B', g: 'bunker', label: 'Bunker', cost: 550 }, { key: 'V', g: 'depot', label: 'Depot', cost: 100 },
    { key: 'C', g: 'sensor', label: 'Sensor', cost: 150 }, { key: 'X', g: 'tower', label: 'Shield', cost: 150, poor: false },
    { key: 'Z', icon: 'howitzer', label: 'Howitzer', cost: 200 },
    { key: 'H', icon: 'builder', label: 'Builder', cost: 100 }, { key: 'N', g: 'nuke', label: 'Nuke', nuke: true }, null, null, null,
    null, null, null, null, null,
  ];
  const upgrades = [
    ...UNIT_COLS.map((u, i) => ({ key: 'QWERT'[i], icon: u, badge: 'sword', label: 'Weapons', lvl: UPG.w[i], cost: UPG.cost.w[i], focus: u === 'sniper' })),
    ...UNIT_COLS.map((u, i) => ({ key: 'ASDFG'[i], icon: u, badge: 'shield', label: 'Armor', lvl: UPG.a[i], cost: UPG.cost.a[i] })),
    { key: 'Z', g: 'plate', label: 'Plating', lvl: 2, cost: 300 }, { key: 'X', g: 'bolt', label: 'Stim', done: true },
    { key: 'C', g: 'cross', label: 'Shield', cost: 150 }, { key: 'V', g: 'boot', label: 'Nitro', cost: 150, poor: true },
    { key: 'B', g: 'snow', label: 'Concussive', cost: 200, poor: true },
  ];
  return { army, builder, upgrades };
}

export class Hud {
  constructor(root, world, opts = {}) {
    this.root = root;
    this.world = world;
    this.cfg = { group: 1, focus: 'howitzer', scoreboard: false, ...(opts.hud || {}) };
    this.t = 0;
    const tabs = [
      { n: 1, label: 'Army', icon: unitIcon('trooper', 22, TEAMS[0].top), id: 'cnt-army' },
      { n: 2, label: 'Bunkers', icon: glyph('bunker', 22, TEAMS[0].light), count: BUNKERS.filter((b) => b.team === 0).length },
      { n: 3, label: 'Builder', icon: unitIcon('builder', 22, TEAMS[0].top), count: 1 },
      { n: 4, label: 'Upgrades', icon: glyph('up', 22, TEAMS[0].light), count: '+3', note: true },
    ];
    root.innerHTML = `
      <div id="stage">
        <svg class="console-bg" width="${W0}" height="${H0}" viewBox="0 0 ${W0} ${H0}">
          <defs>
            <linearGradient id="cg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#18212c" stop-opacity="0.97"/>
              <stop offset="0.25" stop-color="#0e141c" stop-opacity="0.97"/>
              <stop offset="1" stop-color="#080b10" stop-opacity="0.98"/>
            </linearGradient>
          </defs>
          <path d="${consolePath()}" fill="url(#cg)" fill-rule="evenodd"/>
          <path d="${consolePath(true)}" fill="none" stroke="${ACCENT.holo}" stroke-opacity="0.55" stroke-width="1.5"/>
          <path d="M0 ${H0 - 1}H${W0}" stroke="#000" stroke-width="2"/>
          ${consoleDetails()}
        </svg>

        <div class="plate mm-frame"><canvas id="mini" width="432" height="432"></canvas></div>
        <div class="plate clock"><span id="clock">18:42</span></div>
        <div class="mm-buttons">
          <div class="rbtn" title="Ping">${glyph('ping', 18)}</div>
          <div class="rbtn on" title="Territory">${glyph('team', 18)}</div>
          <div class="rbtn" title="Terrain">${glyph('terrain', 18)}</div>
        </div>
        <div class="idle-btn plate">${glyph('idle', 16)}<span>Idle builder</span><b>0</b></div>

        <div class="tabs">
          ${tabs.map((t) => `
            <div class="tab ${t.n === this.cfg.group ? 'on' : ''}">
              <span class="tk">${t.n}</span>
              <span class="ti">${t.icon}</span>
              <span class="tl">${t.label}</span>
              <span class="tc ${t.note ? 'note' : ''}" ${t.id ? `id="${t.id}"` : ''}>${t.count ?? ''}</span>
            </div>`).join('')}
          <div class="tab empty"><span class="tk">5</span></div>
        </div>
        <div class="plate center" id="center"></div>
        <div class="plate preview"><div class="pv-hole" id="pv-hole"></div><div class="pv-label" id="pv-label"></div></div>

        <div class="small-row">
          <div class="sbtn">${glyph('help', 16)}</div>
          <div class="sbtn">${glyph('chat', 16)}</div>
          <div class="sbtn">${glyph('ping', 16)}</div>
          <div class="sbtn menu"><span>Menu</span></div>
        </div>
        <div class="grid" id="grid"></div>
        <div class="grid-tag" id="grid-tag"></div>

        <div class="plate res">
          <div class="stat">${mineralSvg}<span class="num gold" id="minerals">1,284</span><span class="inc" id="income">+42</span></div>
          <div class="stat">${supplySvg}<span class="num" id="supply">142</span><span class="cap">/ 200</span></div>
        </div>
        <div class="score-row">
          <div class="plate scorebtn ${this.cfg.scoreboard ? 'on' : ''}"><span>Scoreboard</span><span class="kb">F1</span></div>
          <div class="plate sq">${glyph('team', 16)}</div>
        </div>
        ${this.cfg.scoreboard ? scoreboard() : ''}

        <div class="alert" id="alert"></div>
        <div id="floaters"></div>
      </div>
    `;
    this.stage = root.querySelector('#stage');
    this.mini = root.querySelector('#mini').getContext('2d');
    this.floaters = root.querySelector('#floaters');
    this.center = root.querySelector('#center');
    this.alert = root.querySelector('#alert');
    this.hole = root.querySelector('#pv-hole');
    this.renderGrid();
    this.fit();
    window.addEventListener('resize', () => this.fit());
  }

  fit() {
    this.scale = window.innerWidth / W0;
    this.stage.style.transform = `scale(${this.scale})`;
  }

  renderGrid() {
    const c = cards();
    const kind = this.cfg.group === 4 ? 'upgrades' : this.cfg.group === 3 ? 'builder' : 'army';
    const list = c[kind];
    const grid = this.root.querySelector('#grid');
    grid.innerHTML = list.map((b) => {
      if (!b) return '<div class="cell empty"></div>';
      const icon = b.icon ? unitIcon(b.icon, b.badge ? 26 : 30, TEAMS[0].top) : glyph(b.g, 26, b.nuke ? ACCENT.danger : '#cfe7e4');
      const badge = b.badge ? `<span class="badge">${glyph(b.badge, 13, '#e8eef6', 2.2)}</span>` : '';
      let foot = '';
      if (b.lvl !== undefined) foot = `<span class="lv">L${b.lvl}</span>`;
      if (b.done) foot = '<span class="lv done">Done</span>';
      const cost = b.cost ? `<span class="cost">${b.cost}</span>` : '';
      const sweep = b.nuke ? '<span class="sweep" id="nukesweep"></span><span class="cd" id="nukecd">READY</span>' : '';
      return `<div class="cell ${b.hot ? 'hot' : ''} ${b.poor ? 'poor' : ''} ${b.focus ? 'focus' : ''} ${b.nuke ? 'nuke' : ''} ${b.done ? 'done' : ''}">
        <span class="hk">${b.key}</span>${icon}${badge}${foot}${cost}${sweep}<span class="cl">${b.label}</span></div>`;
    }).join('');
    const tag = { army: 'Army commands', builder: 'Builder: build and launch', upgrades: 'Upgrades: press a key to buy' }[kind];
    this.root.querySelector('#grid-tag').innerHTML = `${tag}${kind === 'upgrades' ? '<span class="pg">1/2</span>' : ''}`;
  }

  // Where the HUD wants the 3D unit preview drawn (in CSS pixels of the canvas).
  preview() {
    const r = this.hole.getBoundingClientRect();
    if (!r.width) return null;
    const type = this.cfg.group === 3 ? 'builder' : this.cfg.group === 4 ? 'sniper' : this.cfg.focus;
    return { rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }, type, team: 0, t: this.t };
  }

  update(sim, clockSeconds) {
    const w = this.world;
    this.t = sim.time;
    const m = Math.floor(clockSeconds / 60), s = Math.floor(clockSeconds % 60);
    this.root.querySelector('#clock').textContent = `${m}:${String(s).padStart(2, '0')}`;
    const blue = sim.units.filter((u) => u.alive && u.team === 0);
    const supply = blue.reduce((n, u) => n + (u.type === 'howitzer' ? 4 : u.type === 'builder' ? 0 : 1), 0) + 40;
    this.root.querySelector('#supply').textContent = Math.min(200, supply);
    this.root.querySelector('#minerals').textContent = (1284 + Math.floor(sim.time * 7)).toLocaleString('en-US');
    const army = blue.filter((u) => u.type !== 'builder');
    this.root.querySelector('#cnt-army').textContent = army.filter((u) => u.selected).length || army.length;

    const type = this.preview()?.type;
    this.root.querySelector('#pv-label').innerHTML = `<b>${UNIT_NAME[type] || ''}</b>`;
    if (this.cfg.group === 1) this.center.innerHTML = this.armyPanel(blue.filter((u) => u.selected));
    else if (this.cfg.group === 3) {
      const last = sim.nukes[sim.nukes.length - 1];
      const left = last ? Math.max(0, 90 - (sim.time - last.t0)) : 0;
      this.center.innerHTML = this.builderPanel(blue.find((u) => u.type === 'builder'), `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`);
    }
    else this.center.innerHTML = this.upgradePanel();

    // Nuke state for the builder card and the alert banner.
    const active = sim.nukes.find((n) => !n.impacted);
    const last = sim.nukes[sim.nukes.length - 1];
    const cdEl = this.root.querySelector('#nukecd');
    if (last && cdEl) {
      const left = Math.max(0, 90 - (sim.time - last.t0));
      cdEl.textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
      cdEl.classList.add('cool');
      this.root.querySelector('#nukesweep').style.background = `conic-gradient(rgba(4,6,10,0) ${(1 - left / 90) * 360}deg, rgba(4,6,10,0.7) 0)`;
    }
    if (active) {
      const left = Math.max(0, 3 - (sim.time - active.t0));
      this.alert.innerHTML = `${glyph('nuke', 22, ACCENT.danger, 2)}<div><div class="al-t">NUKE INCOMING</div><div class="al-s">Move units out of the red circle</div></div><b>${Math.ceil(left)}</b>`;
      this.alert.classList.add('on');
    } else this.alert.classList.remove('on');

    // Floating labels: "+N" minerals and the nuke countdown numeral (positions in design pixels).
    let html = '';
    for (const l of w.labels) {
      const p = w.project(l.x, l.y + l.t * 1.6, l.z);
      if (!p.visible) continue;
      const a = l.t < 0.15 ? l.t / 0.15 : 1 - Math.max(0, (l.t - 0.6) / 0.5);
      html += `<div class="plus" style="left:${p.x * W0}px;top:${p.y * (window.innerHeight / this.scale)}px;opacity:${a.toFixed(2)}">${l.text}</div>`;
    }
    for (const n of w.activeNukeLabels || []) {
      const p = w.project(n.x, 0, n.z);
      html += `<div class="nukenum" style="left:${p.x * W0}px;top:${p.y * (window.innerHeight / this.scale)}px">${n.text}</div>`;
    }
    this.floaters.innerHTML = html;
    this.drawMinimap(sim);
  }

  armyPanel(sel) {
    const byType = {};
    for (const u of sel) (byType[u.type] ||= []).push(u);
    const types = ORDER.filter((k) => byType[k]);
    const hp = sel.reduce((a, u) => a + Math.max(0, u.hp) / u.maxHp, 0) / Math.max(1, sel.length);
    const focus = this.cfg.focus;
    const sorted = ORDER.flatMap((k) => byType[k] || []);
    const CELLS = 30;
    const shown = sorted.slice(0, sorted.length > CELLS ? CELLS - 1 : CELLS);
    const cells = shown.map((u) => {
      const f = Math.max(0, u.hp) / u.maxHp;
      return `<div class="uc ${u.type === focus ? 'foc' : ''}">${unitIcon(u.type, 26, HEALTH(f))}</div>`;
    }).join('') + (sorted.length > shown.length ? `<div class="uc more">+${sorted.length - shown.length}</div>` : '');
    return `
      <div class="info">
        <div class="cap">Group 1 · Army</div>
        <div class="big">${sel.length}<span> units</span></div>
        <div class="kv"><span>Kills</span><b>214</b></div>
        <div class="kv"><span>Rank</span><b>Veteran</b></div>
        <div class="hbar"><i style="width:${(hp * 100).toFixed(0)}%;background:${HEALTH(hp)}"></i><span>Health ${(hp * 100).toFixed(0)}%</span></div>
      </div>
      <div class="cells-wrap">
        <div class="cells">${cells}</div>
        <div class="typerow">${types.map((k) => `<span class="tchip ${k === focus ? 'on' : ''}">${unitIcon(k, 16, TEAMS[0].top)}${UNIT_NAME[k]} <b>${byType[k].length}</b></span>`).join('')}<span class="hint"><span class="kb">Tab</span> next type</span></div>
      </div>`;
  }

  builderPanel(u, next) {
    const f = u ? Math.max(0, u.hp) / u.maxHp : 1;
    return `
      <div class="info">
        <div class="cap">Group 3 · Builder</div>
        <div class="big">Builder</div>
        <div class="kv"><span>Kills</span><b>0</b></div>
        <div class="kv"><span>Rank</span><b>Recruit</b></div>
        <div class="hbar"><i style="width:${(f * 100).toFixed(0)}%;background:${HEALTH(f)}"></i><span>Health ${Math.round(120 * f)} / 120</span></div>
      </div>
      <div class="explain">
        <div class="ex-t">${glyph('nuke', 18, ACCENT.danger, 2)} Nuke launched. Ready again in ${next}.</div>
        <div class="ex-r">Everyone sees the red circle for 3 seconds. It hits <b>every</b> unit inside, yours too, and only scratches bunkers.</div>
        <div class="ex-r dim">The builder builds bunkers, depots and towers, repairs, and launches nukes. Keep it safe: losing it pays the enemy 35.</div>
      </div>`;
  }

  upgradePanel() {
    const pips = (n) => `<span class="pips">${'<i></i>'.repeat(n)}${'<s></s>'.repeat(10 - n)}</span>`;
    return `
      <div class="info">
        <div class="cap">Group 4 · Upgrades</div>
        <div class="big">Sniper weapons</div>
        <div class="kv"><span>Level</span><b>3 → 4</b></div>
        <div class="kv"><span>Effect</span><b>+3 damage</b></div>
        <div class="kv"><span>Cost</span><b class="gold">${mineralSvg.replace(/20/g, '14')} 310</b></div>
        <div class="tipline">Applies to every Sniper at once, even ones already on the field.</div>
      </div>
      <div class="uptable">
        <div class="ut-h"><span></span>${UNIT_COLS.map((u) => `<span>${unitIcon(u, 18, TEAMS[0].top)}${UNIT_NAME[u]}</span>`).join('')}</div>
        <div class="ut-r"><span>${glyph('sword', 14, '#cfd6e4', 2.2)} Weapons</span>${UPG.w.map((n, i) => `<span class="${UNIT_COLS[i] === 'sniper' ? 'hl' : ''}">${pips(n)}</span>`).join('')}</div>
        <div class="ut-r"><span>${glyph('shield', 14, '#cfd6e4', 2.2)} Armor</span>${UPG.a.map((n) => `<span>${pips(n)}</span>`).join('')}</div>
        <div class="ut-n">Upgrades are permanent: bunkers can be destroyed, upgrades cannot.</div>
      </div>`;
  }

  drawMinimap(sim) {
    const g = this.mini;
    const S = 432, pad = 8, k = (S - 2 * pad) / 200;
    const X = (x) => pad + (x + HALF) * k, Z = (z) => pad + (z + HALF) * k;
    g.fillStyle = '#05070b';
    g.fillRect(0, 0, S, S);
    const lift = (hex, f) => {
      const n = parseInt(hex.slice(1), 16);
      const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.min(255, Math.round(v * f)));
      return `rgb(${c})`;
    };
    // Tiles, as on the board: one piece each, ring tones, the bays striped in the owner's color.
    for (let j = 0; j < TILES; j++) for (let i = 0; i < TILES; i++) {
      const x0 = X(-HALF + i * TILE) + 1.5, z0 = Z(-HALF + j * TILE) + 1.5, s = TILE * k - 3;
      if (isBay(i, j)) {
        g.fillStyle = '#0b0f15';
        g.fillRect(x0, z0, s, s);
        g.strokeStyle = TEAMS[bayOwner(i, j)].top;
        g.globalAlpha = 0.6;
        g.lineWidth = 2;
        g.strokeRect(x0 + 3, z0 + 3, s - 6, s - 6);
        g.globalAlpha = 1;
        continue;
      }
      const r = tileRing(i, j);
      g.fillStyle = lift(GROUND.ring[r], 1.55);
      g.fillRect(x0, z0, s, s);
    }
    // Ring borders.
    for (let r = 1; r <= 3; r++) {
      const h = HALF - r * TILE;
      g.strokeStyle = GROUND.ringLine[r];
      g.globalAlpha = 0.55;
      g.lineWidth = 1.5;
      g.strokeRect(X(-h), Z(-h), 2 * h * k, 2 * h * k);
    }
    g.globalAlpha = 1;
    for (const c of CRYSTALS) {
      g.fillStyle = CRYSTAL[c.k].color;
      g.fillRect(X(c.x) - 2, Z(c.z) - 2, 4, 4);
    }
    for (const u of sim.units) {
      if (!u.alive) continue;
      g.fillStyle = TEAMS[u.team].top;
      g.fillRect(X(u.x) - 1.5, Z(u.z) - 1.5, 3, 3);
    }
    for (const b of BUNKERS) {
      g.fillStyle = '#05070b';
      g.fillRect(X(b.x) - 7, Z(b.z) - 7, 14, 14);
      g.fillStyle = TEAMS[b.team].top;
      g.fillRect(X(b.x) - 5, Z(b.z) - 5, 10, 10);
    }
    g.fillStyle = TEAMS[WATCHTOWER.holder].light;
    g.beginPath(); g.arc(X(WATCHTOWER.x), Z(WATCHTOWER.z), 4, 0, Math.PI * 2); g.fill();
    for (const n of sim.nukes) {
      if (n.impacted) continue;
      g.strokeStyle = ACCENT.danger;
      g.lineWidth = 3;
      g.beginPath(); g.arc(X(n.x), Z(n.z), n.r * k, 0, Math.PI * 2); g.stroke();
      g.fillStyle = 'rgba(255,64,64,0.22)'; g.fill();
    }
    const fr = this.world.groundFrustum();
    if (fr.length === 4) {
      g.save(); g.beginPath(); g.rect(0, 0, S, S); g.clip();
      g.strokeStyle = 'rgba(255,255,255,0.9)';
      g.lineWidth = 2;
      g.beginPath(); fr.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)))); g.closePath(); g.stroke();
      g.restore();
    }
  }
}

// The console silhouette: tall under the minimap and the command grid, lower in the middle,
// with chamfered steps. `edge` returns only the top edge, for the teal accent line.
function consolePath(edge = false) {
  const pts = [
    [0, 624], [246, 624], [252, 630], [252, 712], [268, 728], [1150, 728], [1160, 718], [1300, 718],
    [1312, 706], [1312, 690], [1326, 676], [1600, 676],
  ];
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
  // A window cut into the console where the 3D unit preview is drawn.
  const hole = 'M1166 724 H1298 V860 H1166 Z';
  return edge ? d : `${d} L1600 900 L0 900 Z ${hole}`;
}

// Small machined details on the console: bevel highlights, grooves and vent slots.
function consoleDetails() {
  const vents = Array.from({ length: 6 }, (_, i) => `<rect x="${1180 + i * 9}" y="726" width="4" height="14" rx="1" fill="#05080c" opacity="0.9"/>`).join('');
  return `
    <path d="M2 628 H244" stroke="#ffffff" stroke-opacity="0.06"/>
    <path d="M1328 680 H1598" stroke="#ffffff" stroke-opacity="0.06"/>
    <path d="M278 896 H1150" stroke="${ACCENT.holo}" stroke-opacity="0.18"/>
    <rect x="12" y="632" width="36" height="3" fill="${ACCENT.holo}" opacity="0.7"/>
    <rect x="1340" y="684" width="36" height="3" fill="${ACCENT.holo}" opacity="0.7"/>
    ${vents}
  `;
}

function scoreboard() {
  const rows = [
    { t: 0, name: 'You', b: 6, army: 94, kills: 412, up: 21, score: 8240 },
    { t: 2, name: 'Pink', b: 6, army: 71, kills: 377, up: 19, score: 7915 },
    { t: 1, name: 'Orange', b: 6, army: 88, kills: 301, up: 15, score: 6480 },
    { t: 3, name: 'Yellow', b: 4, army: 37, kills: 166, up: 9, score: 3920 },
  ];
  return `
    <div class="plate scoreboard">
      <div class="sb-h"><span>Player</span><span>${glyph('bunker', 14, '#9fb1c3')}</span><span>Army</span><span>Kills</span><span>Upgr.</span><span>Score</span></div>
      ${rows.map((r) => `
        <div class="sb-r ${r.t === 0 ? 'you' : ''}">
          <span><i style="background:${TEAMS[r.t].top}"></i>${r.name}</span><span>${r.b}</span><span>${r.army}</span><span>${r.kills}</span><span>${r.up}</span><span>${r.score.toLocaleString('en-US')}</span>
        </div>`).join('')}
      <div class="sb-f">Destroy every enemy bunker to win.</div>
    </div>`;
}
