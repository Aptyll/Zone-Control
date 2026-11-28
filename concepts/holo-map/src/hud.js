// HTML HUD mock for the holo-map concept. Display only.
import { MAP, TEAMS, PALETTE, UNIT_PLURALS, UT } from './data.js';
import { SILHOUETTES } from './geom.js';

function silhouetteSvg(type, color) {
  const pts = SILHOUETTES[type].map(([x, y]) => {
    // rotate so the unit points up
    const rx = y, ry = -x;
    return `${(rx * 26 + 32).toFixed(1)},${(ry * 26 + 32).toFixed(1)}`;
  }).join(' ');
  return `<svg viewBox="0 0 64 64"><polygon points="${pts}" fill="${color}" stroke="#cfeaff" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
}

export class Hud {
  constructor(sc) {
    this.sc = sc;
    this.mm = document.getElementById('minimap').getContext('2d');
    this.pops = document.getElementById('pops');
    this.alert = document.getElementById('alert');
    this.alertCount = document.getElementById('alertCount');
    this.clock = document.getElementById('clock');
    this.minerals = document.getElementById('minerals');
    this.baseMinerals = 1284;
  }

  update(view, clockSeconds) {
    const sc = this.sc;
    // roster
    const army = [0, 0, 0, 0], bunk = [0, 0, 0, 0];
    for (const u of sc.units) if (u.alive) army[u.team]++;
    for (const b of sc.bunkers) bunk[b.team]++;
    const maxArmy = Math.max(...army, 1);
    document.getElementById('roster').innerHTML = TEAMS.map((t, i) => `
      <div class="row ${i === 0 ? 'you' : ''}">
        <span class="chip" style="background:${t.css}"></span>
        <span class="name">${i === 0 ? 'YOU' : t.name.toUpperCase()}</span>
        <span class="bar"><i style="width:${(army[i] / maxArmy) * 100}%;background:${t.css}"></i></span>
        <span class="bunk">${bunk[i]}&#9632;</span>
      </div>`).join('');

    // selection: the player's army by type
    const byType = [0, 0, 0, 0, 0];
    for (const u of sc.units) if (u.alive && u.team === 0 && u.type < 5) byType[u.type]++;
    const total = byType.reduce((a, b) => a + b, 0);
    document.getElementById('selection').innerHTML = `
      <div class="sel-title">ARMY SELECTED &nbsp;<b>${total}</b></div>
      <div class="sel-row">${byType.map((n, t) => `
        <div class="sel-card">${silhouetteSvg(t, TEAMS[0].css)}<span class="n">${n}</span><span class="l">${UNIT_PLURALS[t]}</span></div>`).join('')}
      </div>`;

    const m = Math.floor(clockSeconds / 60), s = Math.floor(clockSeconds % 60);
    this.clock.textContent = `${m}:${String(s).padStart(2, '0')}`;
    const mins = this.baseMinerals + sc.pops.length * 0 + (sc.mineralGain || 0);
    this.minerals.textContent = mins.toLocaleString('en-US');

    // nuke alert
    const n = sc.nuke;
    const nt = n ? sc.time - n.launch : -1;
    if (n && nt >= 0 && nt < 3) {
      this.alert.classList.add('on');
      this.alertCount.textContent = String(Math.ceil(3 - nt));
    } else this.alert.classList.remove('on');

    // floating "+N" rewards
    this.pops.innerHTML = sc.pops.map((p) => {
      const age = Math.max(0, p.age);
      const q = view.project(p.x, (p.big ? 4 : 1.4) + age * 2.2, p.z);
      if (!q.vis) return '';
      const a = Math.min(1, (1.2 - age) * 2);
      return `<div class="pop${p.big ? ' big' : ''}" style="left:${(q.x * 100).toFixed(2)}%;top:${(q.y * 100).toFixed(2)}%;opacity:${a.toFixed(2)}">+${p.value}</div>`;
    }).join('');

    this.drawMinimap(view);
  }

  drawMinimap(view) {
    const c = this.mm, W = 440, k = W / MAP.size;
    const P = (v) => (v + MAP.half) * k;
    c.fillStyle = '#05090e';
    c.fillRect(0, 0, W, W);
    const fills = ['#121a22', '#11212a', '#171c2e', '#221d31'];
    MAP.rings.forEach((h, i) => { c.fillStyle = fills[i]; c.fillRect(P(-h), P(-h), h * 2 * k, h * 2 * k); });
    MAP.rings.forEach((h, i) => {
      const col = '#' + PALETTE.ringLine[i].toString(16).padStart(6, '0');
      c.strokeStyle = col; c.globalAlpha = 0.8; c.lineWidth = 2;
      c.strokeRect(P(-h) + 1, P(-h) + 1, h * 2 * k - 2, h * 2 * k - 2);
    });
    c.globalAlpha = 1;
    // territory
    for (const b of this.sc.bunkers) {
      const g = c.createRadialGradient(P(b.x), P(b.z), 2, P(b.x), P(b.z), 15 * k);
      g.addColorStop(0, TEAMS[b.team].css + '55'); g.addColorStop(1, TEAMS[b.team].css + '00');
      c.fillStyle = g; c.beginPath(); c.arc(P(b.x), P(b.z), 15 * k, 0, 6.3); c.fill();
    }
    if (this.sc.fog) {
      const f = this.sc.fog;
      c.fillStyle = 'rgba(0,0,0,0.6)';
      c.fillRect(P(f.x0), P(f.z0), (f.x1 - f.x0) * k, (f.z1 - f.z0) * k);
    }
    for (const cr of this.sc.crystals) {
      c.fillStyle = '#' + PALETTE.crystal[cr.kind].toString(16).padStart(6, '0');
      c.fillRect(P(cr.x) - 2, P(cr.z) - 2, 4, 4);
    }
    for (const u of this.sc.units) {
      if (!u.alive) continue;
      c.fillStyle = TEAMS[u.team].css;
      const s = u.type === UT.Howitzer ? 5 : 3;
      c.fillRect(P(u.x) - s / 2, P(u.z) - s / 2, s, s);
    }
    for (const b of this.sc.bunkers) {
      c.fillStyle = TEAMS[b.team].css;
      c.strokeStyle = '#ffffff';
      c.lineWidth = 2;
      c.fillRect(P(b.x) - 7, P(b.z) - 7, 14, 14);
      c.strokeRect(P(b.x) - 7, P(b.z) - 7, 14, 14);
    }
    c.fillStyle = '#e8f4ff';
    c.beginPath(); c.arc(P(0), P(0), 5, 0, 6.3); c.fill();
    const n = this.sc.nuke;
    if (n) {
      const nt = this.sc.time - n.launch;
      if (nt >= 0 && nt < 3) {
        c.strokeStyle = '#ff3b3b'; c.lineWidth = 3;
        c.beginPath(); c.arc(P(n.x), P(n.z), n.r * k, 0, 6.3); c.stroke();
        c.fillStyle = 'rgba(255,59,59,0.25)'; c.fill();
      }
    }
    // camera frame
    const fp = view.footprint();
    c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 2;
    c.beginPath();
    fp.forEach(([x, z], i) => {
      const px = Math.max(0, Math.min(W, P(x))), pz = Math.max(0, Math.min(W, P(z)));
      if (i === 0) c.moveTo(px, pz); else c.lineTo(px, pz);
    });
    c.closePath(); c.stroke();
  }
}
