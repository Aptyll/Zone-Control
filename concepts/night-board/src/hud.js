// HUD mock in plain DOM, styled per art-direction.md section 10:
// calm dark flat panels, one system font, gold for minerals, red only for danger,
// unit icons are the pieces' own top silhouettes.

import { FOOTPRINT, polygonToSvgPath, regular } from './shapes.js';
import { TEAMS, GROUND, ACCENT, CRYSTAL } from './palette.js';
import { BUNKERS, CRYSTALS, RING_HALF } from './scenario.js';

const ICON_KEYS = ['trooper', 'striker', 'warden', 'marksman', 'howitzer'];
const NAMES = { trooper: 'Trooper', striker: 'Striker', warden: 'Warden', marksman: 'Marksman', howitzer: 'Howitzer' };

function icon(key, size = 30, fill = TEAMS[0].top) {
  const fp = FOOTPRINT[key];
  const ext = Math.max(...fp.map(([x, z]) => Math.max(Math.abs(x), Math.abs(z))));
  const sc = (size * 0.42) / ext;
  let extra = '';
  if (key === 'warden') extra = `<path d="${polygonToSvgPath(regular(4, 0.3, Math.PI / 4), sc, size / 2, size / 2)}" fill="#0b0e14"/>`;
  if (key === 'trooper') extra = `<rect x="${size / 2 - 1.5}" y="${size * 0.06}" width="3" height="${size * 0.22}" fill="#0b0e14"/>`;
  if (key === 'marksman') extra = `<rect x="${size / 2 - 1}" y="0" width="2" height="${size * 0.3}" fill="#0b0e14"/>`;
  if (key === 'howitzer') extra = `<rect x="${size / 2 - 2.5}" y="${size * 0.02}" width="5" height="${size * 0.4}" fill="#0b0e14"/><circle cx="${size / 2}" cy="${size / 2}" r="${size * 0.17}" fill="none" stroke="#0b0e14" stroke-width="2"/>`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><path d="${polygonToSvgPath(fp, sc, size / 2, size / 2)}" fill="${fill}"/>${extra}</svg>`;
}

function structIcon(kind, size = 30) {
  const c = size / 2;
  const oct = polygonToSvgPath(regular(8, 1, Math.PI / 8), size * 0.42, c, c);
  if (kind === 'bunker') return `<svg width="${size}" height="${size}"><path d="${oct}" fill="#4DB3FF"/><path d="${polygonToSvgPath(regular(8, 0.62, Math.PI / 8), size * 0.42, c, c)}" fill="#2b6a99"/><path d="${polygonToSvgPath(FOOTPRINT.striker, size * 0.28, c, c)}" fill="#fff"/></svg>`;
  if (kind === 'depot') return `<svg width="${size}" height="${size}"><rect x="${size * 0.14}" y="${size * 0.3}" width="${size * 0.72}" height="${size * 0.5}" rx="2" fill="#2b6a99"/><rect x="${size * 0.2}" y="${size * 0.18}" width="${size * 0.28}" height="${size * 0.28}" fill="#4DB3FF"/><rect x="${size * 0.52}" y="${size * 0.18}" width="${size * 0.28}" height="${size * 0.28}" fill="#4DB3FF"/><rect x="${size * 0.36}" y="${size * 0.46}" width="${size * 0.28}" height="${size * 0.28}" fill="#9DD4FF"/></svg>`;
  if (kind === 'sensor') return `<svg width="${size}" height="${size}"><circle cx="${c}" cy="${c}" r="${size * 0.4}" fill="none" stroke="#9DD4FF" stroke-width="1.5" stroke-dasharray="3 3"/><rect x="${c - 1.5}" y="${c - 2}" width="3" height="${size * 0.32}" fill="#4DB3FF"/><path d="M${c - 7} ${c - 3} Q${c} ${c - 13} ${c + 7} ${c - 3}" fill="#4DB3FF"/></svg>`;
  if (kind === 'shield') return `<svg width="${size}" height="${size}"><circle cx="${c}" cy="${c}" r="${size * 0.4}" fill="rgba(124,245,208,0.15)" stroke="${ACCENT.shield}" stroke-width="2"/><rect x="${c - 3}" y="${c - 3}" width="6" height="${size * 0.3}" fill="#4DB3FF"/></svg>`;
  if (kind === 'upgrade') return `<svg width="${size}" height="${size}"><path d="M${c} ${size * 0.14} L${size * 0.84} ${size * 0.52} H${size * 0.64} V${size * 0.86} H${size * 0.36} V${size * 0.52} H${size * 0.16}Z" fill="#9DD4FF"/></svg>`;
  if (kind === 'nuke') return `<svg width="${size}" height="${size}"><circle cx="${c}" cy="${c}" r="${size * 0.38}" fill="none" stroke="${ACCENT.danger}" stroke-width="2.5"/><circle cx="${c}" cy="${c}" r="${size * 0.18}" fill="none" stroke="${ACCENT.danger}" stroke-width="2"/><circle cx="${c}" cy="${c}" r="2.5" fill="${ACCENT.danger}"/><path d="M${c} 1 V${size * 0.22} M${c} ${size * 0.78} V${size - 1} M1 ${c} H${size * 0.22} M${size * 0.78} ${c} H${size - 1}" stroke="${ACCENT.danger}" stroke-width="2"/></svg>`;
  return '';
}

const mineralSvg = `<svg width="22" height="22" viewBox="0 0 22 22"><path d="M11 1 L18 8 L11 21 L4 8Z" fill="${ACCENT.mineral}"/><path d="M11 1 L18 8 L11 9Z" fill="#fff3b0"/><path d="M4 8 L11 9 L11 21Z" fill="#c9a12a"/></svg>`;
const supplySvg = `<svg width="22" height="22" viewBox="0 0 22 22"><path d="${polygonToSvgPath(FOOTPRINT.trooper, 18, 11, 11)}" fill="#cfd6e4"/></svg>`;

export class Hud {
  constructor(root, world, opts = {}) {
    this.root = root;
    this.world = world;
    this.opts = opts;
    root.innerHTML = `
      <div class="panel res">
        <div class="stat">${mineralSvg}<span class="num gold" id="minerals">1,284</span><span class="sub gold-dim" id="income">+42</span></div>
        <div class="stat">${supplySvg}<span class="num" id="supply">176</span><span class="sub">/ 200</span></div>
      </div>
      <div class="top-center">
        <div class="panel clock"><span id="clock">18:42</span></div>
        <div class="alert" id="alert"></div>
      </div>
      <div class="panel players">
        ${TEAMS.map((t, i) => `
          <div class="pl ${i === 0 ? 'you' : ''}">
            <span class="sw" style="background:${t.top}"></span>
            <span class="pn">${i === 0 ? 'You' : t.name}</span>
            <span class="pb">${structIcon('bunker', 14).replace(/#4DB3FF/g, t.top).replace(/#2b6a99/g, t.side)} ${BUNKERS.filter((b) => b.team === i).length}</span>
          </div>`).join('')}
      </div>
      <div class="panel minimap"><canvas id="mini" width="440" height="440"></canvas></div>
      <div class="panel selection" id="selection"></div>
      <div class="panel commands">
        ${[
          ['bunker', 'B', 450, 'Bunker'], ['depot', 'D', 100, 'Depot'], ['sensor', 'S', 125, 'Sensor'],
          ['shield', 'H', 150, 'Shield'], ['upgrade', 'U', null, 'Upgrades'], ['nuke', 'N', null, 'Nuke'],
        ].map(([k, key, cost, label]) => `
          <div class="btn ${k === 'nuke' ? 'nuke' : ''} ${k === 'shield' ? 'poor' : ''}" id="btn-${k}">
            <span class="kc">${key}</span>
            ${structIcon(k, 30)}
            <span class="bl">${label}</span>
            ${cost ? `<span class="cost">${cost}</span>` : k === 'nuke' ? '<span class="cost red" id="nukecd">READY</span>' : '<span class="cost dim">3 new</span>'}
            ${k === 'nuke' ? '<span class="sweep" id="nukesweep"></span>' : ''}
          </div>`).join('')}
      </div>
      <div id="floaters"></div>
    `;
    this.mini = root.querySelector('#mini').getContext('2d');
    this.floaters = root.querySelector('#floaters');
    this.sel = root.querySelector('#selection');
    this.alert = root.querySelector('#alert');
    if (opts.hidden) root.style.display = 'none';
  }

  update(sim, clockSeconds) {
    const w = this.world;
    const m = Math.floor(clockSeconds / 60), s = Math.floor(clockSeconds % 60);
    this.root.querySelector('#clock').textContent = `${m}:${String(s).padStart(2, '0')}`;
    const blue = sim.units.filter((u) => u.alive && u.team === 0);
    const supply = blue.reduce((n, u) => n + (u.type === 'howitzer' ? 4 : u.type === 'builder' ? 0 : 1), 0) + 48;
    this.root.querySelector('#supply').textContent = Math.min(200, supply);
    this.root.querySelector('#minerals').textContent = (1284 + Math.floor(sim.time * 7)).toLocaleString('en-US');

    // Selection card: counts by piece type.
    const selected = blue.filter((u) => u.selected);
    const counts = {};
    for (const u of selected) counts[u.type] = (counts[u.type] || 0) + 1;
    this.sel.style.display = selected.length ? '' : 'none';
    this.sel.innerHTML = `
      <div class="sel-h"><span class="num">${selected.length}</span> selected</div>
      <div class="sel-row">${ICON_KEYS.filter((k) => counts[k]).map((k) => `
        <div class="sel-i">${icon(k, 34)}<span class="c">${counts[k]}</span><span class="n">${NAMES[k]}</span></div>`).join('')}
      </div>`;

    // Nuke state for the button and the alert banner.
    const active = sim.nukes.find((n) => !n.impacted);
    const last = sim.nukes[sim.nukes.length - 1];
    const btn = this.root.querySelector('#btn-nuke');
    if (last) {
      const since = sim.time - last.t0;
      const cd = 90;
      const left = Math.max(0, cd - since);
      this.root.querySelector('#nukecd').textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
      this.root.querySelector('#nukecd').classList.remove('red');
      this.root.querySelector('#nukesweep').style.background = `conic-gradient(rgba(5,7,11,0.0) ${(1 - left / cd) * 360}deg, rgba(5,7,11,0.62) 0)`;
      btn.classList.add('cool');
    }
    if (active) {
      const left = Math.max(0, 3 - (sim.time - active.t0));
      this.alert.innerHTML = `<span class="dot"></span>Nuke launched <b>${Math.ceil(left)}</b>`;
      this.alert.classList.add('on');
    } else this.alert.classList.remove('on');

    // Floating labels: "+N" minerals and the nuke countdown numeral.
    const W = this.root.clientWidth, H = this.root.clientHeight;
    let html = '';
    for (const l of w.labels) {
      const p = w.project(l.x, l.y + l.t * 1.6, l.z);
      if (!p.visible) continue;
      const a = l.t < 0.15 ? l.t / 0.15 : 1 - Math.max(0, (l.t - 0.6) / 0.5);
      html += `<div class="plus" style="left:${p.x * W}px;top:${p.y * H}px;opacity:${a.toFixed(2)}">${l.text}</div>`;
    }
    for (const n of w.activeNukeLabels || []) {
      const p = w.project(n.x, 0, n.z);
      html += `<div class="nukenum" style="left:${p.x * W}px;top:${p.y * H}px">${n.text}</div>`;
    }
    this.floaters.innerHTML = html;
    this.drawMinimap(sim);
  }

  drawMinimap(sim) {
    const g = this.mini;
    const S = 440, k = S / 200;
    const X = (x) => (x + 100) * k, Z = (z) => (z + 100) * k;
    g.clearRect(0, 0, S, S);
    RING_HALF.forEach((h, i) => {
      g.fillStyle = GROUND.ring[i];
      g.fillRect(X(-h), Z(-h), 2 * h * k, 2 * h * k);
    });
    RING_HALF.forEach((h, i) => {
      g.strokeStyle = GROUND.ringLine[i];
      g.globalAlpha = 0.7;
      g.lineWidth = 2;
      g.strokeRect(X(-h) + 1, Z(-h) + 1, 2 * h * k - 2, 2 * h * k - 2);
    });
    g.globalAlpha = 1;
    // Territory.
    for (const b of BUNKERS) {
      const grd = g.createRadialGradient(X(b.x), Z(b.z), 0, X(b.x), Z(b.z), 17 * k);
      grd.addColorStop(0, TEAMS[b.team].top + '55');
      grd.addColorStop(1, TEAMS[b.team].top + '00');
      g.fillStyle = grd;
      g.fillRect(X(b.x) - 17 * k, Z(b.z) - 17 * k, 34 * k, 34 * k);
    }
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
    for (const n of sim.nukes) {
      if (n.impacted) continue;
      g.strokeStyle = ACCENT.danger;
      g.lineWidth = 3;
      g.beginPath(); g.arc(X(n.x), Z(n.z), n.r * k, 0, Math.PI * 2); g.stroke();
      g.fillStyle = 'rgba(255,59,59,0.25)'; g.fill();
    }
    const fr = this.world.groundFrustum();
    if (fr.length === 4) {
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2;
      g.beginPath();
      fr.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
      g.closePath();
      g.save(); g.beginPath(); g.rect(0, 0, S, S); g.clip();
      g.beginPath(); fr.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z)))); g.closePath(); g.stroke();
      g.restore();
    }
  }
}
