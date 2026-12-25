import './replay.css';
import { SIM_HZ } from '../config';
import type { Game } from '../game';
import { underFire } from '../input/groups';
import { momentMark } from '../profile/graph';
import { TEAM_HUD as TEAM } from '../render/palette';
import { keyFor, keyLabel } from '../settings/keys';
import type { World } from '../sim/world';
import { Follower } from '../team/watch';
import { escapeHtml, fmtTime } from '../ui/format';
import { RESOURCE_ICONS, icon, type IconName } from '../ui/icons';
import { text } from '../ui/parts';
import { EVERYONE, REPLAY, type Replay } from './replay';
import type { Mark } from './tape';

/** Which fight the camera follows. Distances in world units, times in real seconds. */
const FIGHT = {
  /** Soldiers this close together are one fight. */
  reach: 22,
  /** Looks again this often. */
  every: 0.5,
  /** It stays with a fight for this long, and longer as long as no other one is this many times as big. */
  stay: 5,
  bigger: 1.8,
  /** Fewer soldiers than this are not worth a move. */
  least: 3,
  /** Further away than this share of the window it cuts there, like a film. */
  cut: 0.9,
};

type Row = World['players'][number];
/** The columns of the table, in the order of the original's team panel. */
const COLUMNS: Array<{ id: string; icon: string; tip: string; of: (p: Row, w: World) => number | string; gap?: boolean }> = [
  { id: 'armor', icon: icon('armor'), tip: 'Armor of the soldiers', of: (p) => p.level('armor') },
  { id: 'weapons', icon: icon('weapons'), tip: 'Weapons', of: (p) => p.level('weapons') },
  { id: 'range', icon: icon('range'), tip: 'Range', of: (p) => p.level('range') },
  { id: 'regen', icon: icon('regen'), tip: 'Healing', of: (p) => p.level('regen') },
  { id: 'speed', icon: icon('speed'), tip: 'Speed', of: (p) => p.level('speed') },
  { id: 'bunkers', icon: icon('bunker'), tip: 'Bunkers', of: (p) => p.bunkerCount, gap: true },
  { id: 'nukes', icon: icon('nuke'), tip: 'Nukes', of: (p) => p.nukes },
  { id: 'minerals', icon: RESOURCE_ICONS.minerals, tip: 'Minerals to spend', of: (p) => p.minerals, gap: true },
  { id: 'army', icon: RESOURCE_ICONS.soldiers, tip: 'Soldiers', of: (p) => p.supplyUsed },
];

/** What is on the screen while a replay runs: the controls below, and every player's upgrades side by side at the top left. */
export class ReplayBar {
  private readonly bar = document.createElement('div');
  private readonly table = document.createElement('div');
  private readonly follower: Follower;
  private of: Replay | null = null;
  private fight: { x: number; y: number } | null = null;
  private look = 0;
  private stayed = 0;
  private dragging = false;

  constructor(private readonly g: Game, private readonly root: HTMLElement, private readonly name: (player: number) => string) {
    this.follower = new Follower(g.cam);
    this.bar.id = 'replay-bar';
    this.bar.dataset.tips = '';
    this.table.id = 'replay-table';
    this.bar.hidden = this.table.hidden = true;
    root.append(this.bar, this.table);
    this.bar.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-do]');
      if (!b) return;
      g.audio?.click();
      this.press(b.dataset.do!, b.dataset.value);
    });
    this.table.addEventListener('pointerdown', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-eye]');
      if (!row) return;
      e.preventDefault();
      g.audio?.click();
      this.see(Number(row.dataset.eye));
    });
    const drag = (e: PointerEvent) => {
      const line = this.bar.querySelector('.replay-line')!.getBoundingClientRect();
      return Math.max(0, Math.min(1, (e.clientX - line.left) / line.width));
    };
    this.bar.addEventListener('pointerdown', (e) => {
      const at = e.target as HTMLElement;
      if (e.button !== 0 || !at.closest('.replay-line') || at.closest('[data-do]')) return;
      this.dragging = true;
      this.bar.setPointerCapture(e.pointerId);
      this.handle(drag(e));
    });
    this.bar.addEventListener('pointermove', (e) => this.dragging && this.handle(drag(e)));
    this.bar.addEventListener('pointerup', (e) => {
      if (!this.dragging) return;
      this.dragging = false;
      this.g.seekReplay(drag(e) * this.of!.tape.end); // only now, because going back costs a moment
    });
    this.bar.addEventListener('pointercancel', () => (this.dragging = false));
  }

  /** Space, and the button. */
  toggle(): void {
    this.g.toggleReplay();
    this.update();
  }

  private press(what: string, value?: string): void {
    const r = this.of!;
    if (what === 'play') return this.toggle();
    if (what === 'speed') r.speed = Number(value);
    if (what === 'follow') this.watchFights(!this.follower.on);
    if (what === 'mark') this.jump(r.tape.marks[Number(value)]);
    if (what === 'next' && r.coming) this.jump(r.coming);
    if (what === 'leave') return this.g.hud!.leaveReplay();
    this.update();
  }

  /** A little before a big moment, with the camera on the place. */
  private jump(m: Mark): void {
    this.g.seekReplay(m.tick - REPLAY.lead * SIM_HZ);
    this.of!.playing = true;
    if (m.x === undefined || m.y === undefined) return;
    this.g.cam.look(m.x, m.y);
    this.fight = { x: m.x, y: m.y };
    this.stayed = -REPLAY.lead; // until it has happened
    if (this.follower.on) this.follower.set(true); // that was us, not the player
  }

  private see(player: number): void {
    this.g.replayEye(this.of!.eye === player ? EVERYONE : player);
    this.update();
  }

  private watchFights(on: boolean): void {
    this.fight = null;
    this.look = 0;
    this.follower.set(on);
  }

  /** The handle follows the mouse, and the clock says where it would go. */
  private handle(share: number): void {
    this.bar.style.setProperty('--at', `${100 * share}%`);
    text(this.bar.querySelector('.replay-now'), fmtTime((share * this.of!.tape.end) / SIM_HZ));
  }

  // ------------------------------------------------------------------ building it

  private open(r: Replay): void {
    const { end, marks } = r.tape;
    const words = (m: Mark) => {
      const who = escapeHtml(this.name(m.player));
      const by = 'by' in m && m.by >= 0 ? ` by ${escapeHtml(this.name(m.by))}` : '';
      if (m.t === 'nuke') return `${who} used a nuke: ${m.kills} ${m.kills === 1 ? 'kill' : 'kills'}`;
      return m.t === 'out' ? `${who} knocked out${by}` : `${who}: bunker destroyed${by}`;
    };
    // whoever goes out loses the last bunker in the same moment, so one mark is enough
    const shown = marks.map((m, i) => ({ m, i })).filter(({ m }) => !(m.t === 'bunker' && marks.some((o) => o.t === 'out' && o.player === m.player && Math.abs(o.tick - m.tick) <= 2)));
    this.bar.innerHTML = `
      <div class="replay-top slab" data-cut="tl tr"><div class="replay-line"><i class="replay-done"></i>
        ${shown.map(({ m, i }) => `<button data-do="mark" data-value="${i}" style="left:${(100 * m.tick) / end}%" data-tip="<b>${fmtTime(m.tick / SIM_HZ)}</b> ${words(m)}">${momentMark(m.t, TEAM[m.player])}</button>`).join('')}
        <i class="replay-handle"></i></div></div>
      <div class="replay-do">
        <button data-do="play" class="replay-play slab words" data-cut="bl"></button>
        <span class="replay-clock slab"><b class="replay-now"></b> / ${fmtTime(end / SIM_HZ)}</span>
        ${marks.length ? `<button class="slab words" data-do="next" data-tip="Skip to the next nuke or fallen bunker">${icon('skip')}Next big moment</button>` : ''}
        <span class="replay-wait slab"><span>Going there</span></span>
        <span class="replay-speeds" role="group" aria-label="Speed">${REPLAY.speeds.map((s) => `<button class="slab words" data-do="speed" data-value="${s}">${s === 0.5 ? '½' : s}×</button>`).join('')}</span>
        <button class="slab words" data-do="follow" data-tip="The camera goes where the fighting is, until you move it">${icon('follow')}Follow the fights</button>
        <button class="slab words" data-do="leave" data-cut="br">${icon('leave')}Leave</button>
      </div>`;
    const { world: w } = r;
    const head = COLUMNS.map((c) => `<th class="${c.gap ? 'gap' : ''}" data-tip="${c.tip}">${c.icon}</th>`).join('');
    const teams = [...new Set(w.players.map((p) => p.team))];
    this.table.innerHTML = `<table><thead><tr data-eye="${EVERYONE}" data-tip="See the whole board"><td>${icon('eye')}<span>Everything</span></td>${head}</tr></thead>
      ${teams.map((t) => `<tbody>${w.players.filter((p) => p.team === t).map((p) => `<tr data-eye="${p.id}" style="--c:${TEAM[p.id]}" data-tip="See only what ${escapeHtml(this.name(p.id))} saw">
        <td>${icon('eye')}<span>${escapeHtml(this.name(p.id))}</span></td>${COLUMNS.map((c) => `<td data-col="${c.id}" class="${c.gap ? 'gap' : ''}"></td>`).join('')}</tr>`).join('')}</tbody>`).join('')}</table>`;
    this.watchFights(true);
  }

  // ------------------------------------------------------------------ while it runs

  /** Ten times a second, and after every click. */
  update(): void {
    const r = this.g.replay;
    if (r !== this.of) {
      this.of = r;
      this.dragging = false;
      this.bar.hidden = this.table.hidden = !r;
      this.root.classList.toggle('replaying', !!r);
      if (r) this.open(r);
    }
    if (!r) return;
    const w = r.world;
    const playing = r.playing && r.seeking === null;
    if (!this.dragging) this.handle(r.at / r.tape.end);
    this.bar.style.setProperty('--done', `${(100 * r.tick) / r.tape.end}%`);
    this.bar.classList.toggle('seeking', r.seeking !== null);
    const play = this.bar.querySelector<HTMLElement>('.replay-play')!;
    const face: IconName = playing || (r.playing && r.seeking !== null) ? 'pause' : r.atEnd ? 'reopen' : 'play';
    if (play.dataset.face !== face) {
      play.dataset.face = face;
      play.innerHTML = icon(face);
      const word = { pause: 'Pause', reopen: 'Watch again', play: 'Play' }[face as 'pause' | 'reopen' | 'play'];
      play.setAttribute('aria-label', word);
      play.dataset.tip = `${word} (${keyLabel(keyFor('center'))})`;
    }
    for (const b of this.bar.querySelectorAll<HTMLElement>('[data-do="speed"]')) this.light(b, Number(b.dataset.value) === r.speed);
    this.light(this.bar.querySelector<HTMLElement>('[data-do="follow"]')!, this.follower.on);
    const next = this.bar.querySelector<HTMLButtonElement>('[data-do="next"]');
    if (next) next.disabled = !r.coming;
    for (const row of this.table.querySelectorAll<HTMLElement>('[data-eye]')) {
      const id = Number(row.dataset.eye);
      row.classList.toggle('on', id === r.eye);
      if (id < 0) continue;
      const p = w.players[id];
      row.classList.toggle('out', !p.alive);
      for (const c of COLUMNS) text(row.querySelector(`[data-col="${c.id}"]`), p.alive ? String(c.of(p, w)) : '');
    }
  }

  private light(b: HTMLElement, on: boolean): void {
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }

  /** Every frame. */
  frame(dt: number): void {
    const r = this.of;
    if (!r || r !== this.g.replay) return;
    this.look -= dt;
    this.stayed += dt;
    if (this.follower.on && r.seeking === null && r.playing && this.look <= 0) {
      this.look = FIGHT.every;
      this.pick(r.world);
    }
    this.follower.update(dt, this.fight);
  }

  /** The biggest fight on the board, but the one on the screen first. */
  private pick(w: World): void {
    const { g } = this;
    const hit = w.units.filter((u) => u.alive && u.inside < 0 && underFire(u, w.tick) && g.unitVisible(u.id));
    const near = (x: number, y: number) => hit.filter((u) => (u.x - x) ** 2 + (u.y - y) ** 2 < FIGHT.reach ** 2);
    const cells = new Map<string, { x: number; y: number }>();
    for (const u of hit) {
      const key = `${Math.floor(u.x / FIGHT.reach)} ${Math.floor(u.y / FIGHT.reach)}`;
      if (!cells.has(key)) cells.set(key, u);
    }
    const middle = (units: typeof hit) => ({ x: units.reduce((s, u) => s + u.x, 0) / units.length, y: units.reduce((s, u) => s + u.y, 0) / units.length });
    const all = [...cells.values()].map((c) => near(c.x, c.y));
    const best = all.sort((a, b) => b.length - a.length)[0] ?? [];
    const here = this.fight ? near(this.fight.x, this.fight.y) : [];
    if (this.fight && this.stayed < FIGHT.stay) {
      if (here.length >= FIGHT.least && this.stayed > 0) this.fight = middle(here);
      return;
    }
    if (here.length >= FIGHT.least && best.length < FIGHT.bigger * here.length) {
      this.fight = middle(here);
      return;
    }
    if (best.length < FIGHT.least) return;
    this.fight = middle(best);
    this.stayed = 0;
    const { cam } = g;
    if (Math.abs(cam.sx(this.fight.x) - cam.w / 2) < FIGHT.cut * cam.w && Math.abs(cam.sy(this.fight.y) - cam.h / 2) < FIGHT.cut * cam.h) return;
    cam.look(this.fight.x, this.fight.y);
    this.follower.set(true);
  }
}
