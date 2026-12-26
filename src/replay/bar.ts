import './replay.css';
import { SIM_HZ } from '../config';
import type { Game } from '../game';
import { underFire } from '../input/groups';
import { momentText } from '../profile/text';
import { keyFor, keyLabel } from '../settings/keys';
import type { World } from '../sim/world';
import { Follower } from '../team/watch';
import { escapeHtml, fmtTime } from '../ui/format';
import { icon, type IconName } from '../ui/icons';
import { text } from '../ui/parts';
import { REPLAY, type Replay } from './replay';
import { ReplayTable } from './table';
import type { Mark } from './tape';
import { Timeline } from './timeline';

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

/** What is on the screen while a replay runs: the controls at the bottom, with the match as a line, and a table of every player's upgrades. */
export class ReplayBar {
  private readonly bar = document.createElement('div');
  private readonly table: ReplayTable;
  private readonly timeline: Timeline;
  private readonly follower: Follower;
  private of: Replay | null = null;
  private fight: { x: number; y: number } | null = null;
  private look = 0;
  private stayed = 0;

  /** `explain` runs when a tooltip has something else to say. */
  constructor(private readonly g: Game, private readonly root: HTMLElement, private readonly name: (player: number) => string, explain: () => void) {
    this.follower = new Follower(g.cam);
    this.timeline = new Timeline((tick) => g.seekReplay(tick), explain);
    this.table = new ReplayTable(g, root, name);
    this.bar.id = 'replay-bar';
    this.bar.hidden = true;
    root.append(this.bar);
    this.bar.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-do]');
      if (!b) return;
      g.audio?.click();
      this.press(b.dataset.do!, b.dataset.value);
    });
  }

  /** Space, and the button. */
  toggle(): void {
    this.g.toggleReplay();
    this.update();
  }

  private press(what: string, value?: string): void {
    const r = this.of!;
    if (what === 'play') return this.toggle();
    if (what === 'slower' || what === 'faster') r.speed = REPLAY.speeds[REPLAY.speeds.indexOf(r.speed) + (what === 'faster' ? 1 : -1)] ?? r.speed;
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

  private watchFights(on: boolean): void {
    this.fight = null;
    this.look = 0;
    this.follower.set(on);
  }

  // ------------------------------------------------------------------ building it

  private open(r: Replay): void {
    const { end, marks } = r.tape;
    this.bar.innerHTML = `
      <button class="replay-play slab words" data-do="play"></button>
      ${marks.length ? `<button class="replay-next slab words" data-do="next" aria-label="Next big moment" data-tip="Next big moment: a nuke, or a bunker that falls">${icon('skip')}</button>` : ''}
      <button class="replay-pace slab words" data-do="slower" aria-label="Slower" data-tip="Slower">${icon('minimize')}</button><span class="replay-speed slab"></span><button class="replay-pace slab words" data-do="faster" aria-label="Faster" data-tip="Faster">${icon('faster')}</button>
      <button class="slab words" data-do="follow" data-tip="The camera goes where the fighting is, until you move it">${icon('follow')}<span>Follow the fights</span></button>
      <button class="slab words" data-do="leave">${icon('leave')}<span>Leave</span></button>`;
    this.bar.querySelector('.replay-pace')!.before(this.timeline.root);
    const names = r.world.players.map((p) => escapeHtml(this.name(p.id)));
    const moments = marks.map((m) => ({ ...m, at: m.tick / SIM_HZ }));
    this.timeline.open(r, (i) => momentText({ me: r.tape.me, moments }, moments[i], names));
    document.getElementById('clock')!.dataset.of = fmtTime(end / SIM_HZ);
    this.watchFights(true);
  }

  // ------------------------------------------------------------------ while it runs

  /** Ten times a second, and after every click. */
  update(): void {
    const r = this.g.replay;
    if (r !== this.of) {
      this.of = r;
      this.bar.hidden = !r;
      this.root.classList.toggle('replaying', !!r);
      this.table.open(r);
      if (r) this.open(r);
      else delete document.getElementById('clock')!.dataset.of;
    }
    if (!r) return;
    this.timeline.update();
    this.table.update();
    const face: IconName = r.playing ? 'pause' : r.atEnd ? 'again' : 'play';
    const play = this.bar.querySelector<HTMLElement>('.replay-play')!;
    if (play.dataset.face !== face) {
      play.dataset.face = face;
      play.innerHTML = icon(face);
      const word = { pause: 'Pause', again: 'Watch again', play: 'Play' }[face as 'pause' | 'again' | 'play'];
      play.setAttribute('aria-label', word);
      play.dataset.tip = `${word} (${keyLabel(keyFor('center'))})`;
    }
    text(this.bar.querySelector('.replay-speed'), `${r.speed === 0.5 ? '½' : r.speed}×`);
    const { speeds } = REPLAY;
    for (const [what, never] of [['slower', r.speed === speeds[0]], ['faster', r.speed === speeds.at(-1)], ['next', !r.coming]] as const) {
      const b = this.bar.querySelector<HTMLButtonElement>(`[data-do="${what}"]`);
      if (b) b.disabled = never;
    }
    this.light(this.bar.querySelector<HTMLElement>('[data-do="follow"]')!, this.follower.on);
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
