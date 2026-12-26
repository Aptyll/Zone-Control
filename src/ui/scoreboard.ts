import './scoreboard.css';
import { MODES } from '../config';
import type { Game } from '../game';
import { TEAM_INK } from '../render/palette';
import { keyFor, keyLabel } from '../settings/keys';
import { saveValue, savedValue } from '../settings/store';
import type { World } from '../sim/world';
import { lookAt, teamCard } from '../team/line';
import { number } from './format';
import { icon } from './icons';
import { cardHead, reorder, text } from './parts';
import { Ranking } from './ranking';

/** Same order as `bayRect`. */
const CORNERS = ['Bottom left', 'Top left', 'Top right', 'Bottom right'];

export interface Standing {
  team: number;
  /** Sum of the players still in the match, like the original. */
  score: number;
  alive: boolean;
  /** Player numbers, best first. */
  players: number[];
}

/** Every team and player, best score first and the ones who are out last. Fog hides nothing here, as in the original. */
export function standings(w: World): Standing[] {
  const best = (a: { alive: boolean; score: number }, b: { alive: boolean; score: number }) => Number(b.alive) - Number(a.alive) || b.score - a.score;
  return [...new Set(w.players.map((p) => p.team))].map((team) => {
    const own = w.players.filter((p) => p.team === team);
    const alive = own.filter((p) => p.alive);
    return {
      team,
      score: alive.reduce((sum, p) => sum + p.stats.score, 0),
      alive: alive.length > 0,
      players: own.map((p) => ({ id: p.id, alive: p.alive, score: p.stats.score })).sort(best).map((p) => p.id),
    };
  }).sort(best);
}

/** Names and one score at the top right, straight on the battlefield. A button or its key shrinks it to a small icon. */
export class Scoreboard {
  private root: HTMLElement;
  private list: HTMLElement;
  private toggleBtn: HTMLButtonElement;
  open = savedValue('scoreboardOpen') !== false;
  private world: World | null = null;
  private teams = new Map<number, { box: HTMLElement; head: HTMLElement | null; ranking: Ranking }>();
  /** One for each player, by number. */
  private rows: HTMLElement[] = [];
  private ranking = new Ranking();
  private order = '';

  constructor(private g: Game, parent: HTMLElement, private name: (player: number) => string) {
    this.root = document.createElement('div');
    this.root.id = 'scoreboard';
    this.root.innerHTML = '<button class="sb-toggle slab" data-cut="tl tr br bl"></button><div class="sb-list"></div>';
    parent.append(this.root);
    this.list = this.root.querySelector('.sb-list')!;
    this.toggleBtn = this.root.querySelector('.sb-toggle')!;
    this.toggleBtn.addEventListener('click', () => this.toggle());
    const mate = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>('.sb-mate');
    this.list.addEventListener('pointerover', (e) => {
      const m = mate(e);
      if (m) m.dataset.tip = teamCard(this.g, Number(m.dataset.mate), this.name(Number(m.dataset.mate)));
    });
    // on press, like everything on the match screen
    this.list.addEventListener('pointerdown', (e) => {
      const m = mate(e);
      if (m) lookAt(this.g, Number(m.dataset.mate));
    });
    this.show();
  }

  toggle(): void {
    this.open = !this.open;
    saveValue('scoreboardOpen', this.open ? undefined : false); // the next match opens the way the player left it
    this.show();
  }

  /** Shows a minimized board for as long as its key is held. */
  peek(on: boolean): void {
    this.root.classList.toggle('peek', on);
  }

  private show(): void {
    this.root.classList.toggle('min', !this.open);
    this.toggleBtn.innerHTML = icon(this.open ? 'minimize' : 'scores');
    this.toggleBtn.setAttribute('aria-expanded', String(this.open));
    this.toggleBtn.setAttribute('aria-label', 'Scoreboard');
    this.label();
  }

  /** The key can change in the settings at any time. */
  private label(): void {
    const tip = `${cardHead(`${this.open ? 'Minimize' : 'Show'} the scores`, keyLabel(keyFor('board')))}They count minerals won from kills and crystals.`;
    if (this.toggleBtn.dataset.tip !== tip) this.toggleBtn.dataset.tip = tip;
  }

  update(): void {
    const { g } = this;
    const w = g.world;
    if (w !== this.world) this.build(w);
    const table = standings(w);
    const largest = Math.max(...table.map((t) => t.score), ...w.players.map((p) => p.stats.score));
    for (const t of table) {
      const { box, head } = this.teams.get(t.team)!;
      box.classList.toggle('own', t.team === w.players[g.human].team);
      // the total counts only who is still there, so a team that is out has none
      if (head) this.fill(head, t.players[0], CORNERS[w.corners.indexOf(t.team)], t.alive ? number(t.score, largest) : '', t.alive);
      for (const i of t.players) this.fill(this.rows[i], i, this.name(i), number(w.players[i].stats.score, largest), w.players[i].alive);
    }
    this.rows.forEach((row, i) => {
      const mate = i !== g.human && w.players[i].alive && w.allied(i, g.human);
      row.classList.toggle('me', i === g.human);
      row.firstElementChild!.classList.toggle('sb-mate', mate);
    });
    this.sort(table, w);
    this.label();
  }

  /** One line for every team and player. They stay for the whole match, so that they can change places. */
  private build(w: World): void {
    const line = (cls: string, mate = -1) => {
      const e = document.createElement('div');
      e.className = `sb-row${cls}`;
      e.innerHTML = `<span data-mate="${mate}"></span><b></b>`;
      return e;
    };
    const pairs = MODES[w.mode].teamSize > 1;
    this.world = w;
    this.ranking = new Ranking();
    this.order = '';
    this.rows = w.players.map((p) => line('', p.id));
    this.teams = new Map([...new Set(w.players.map((p) => p.team))].map((team) => {
      const box = document.createElement('div');
      const head = pairs ? line(' sb-team') : null;
      box.className = `team${pairs ? ' pair' : ''}`;
      box.append(...(head ? [head] : []), ...w.players.filter((p) => p.team === team).map((p) => this.rows[p.id]));
      return [team, { box, head, ranking: new Ranking() }];
    }));
    this.list.replaceChildren(...[...this.teams.values()].map((t) => t.box));
  }

  private fill(e: HTMLElement, color: number, name: string, score: string, alive: boolean): void {
    if (e.style.getPropertyValue('--c') !== TEAM_INK[color]) e.style.setProperty('--c', TEAM_INK[color]);
    e.classList.toggle('out', !alive);
    text(e.firstElementChild, name);
    text(e.lastElementChild, score);
  }

  /** Best first. Who is ahead only counts once it lasts, or two that are level would never stand still. */
  private sort(table: Standing[], w: World): void {
    const teams = this.ranking.update(w.time, table.map((t) => ({ id: t.team, score: t.score, alive: t.alive }))).map((i) => this.teams.get(i)!);
    const players = new Map(table.map((t) => {
      const team = this.teams.get(t.team)!;
      return [team, team.ranking.update(w.time, t.players.map((id) => ({ id, score: w.players[id].stats.score, alive: w.players[id].alive })))];
    }));
    const order = teams.map((t) => players.get(t)).join(';');
    if (order === this.order) return;
    const first = !this.order;
    this.order = order;
    const put = (items: HTMLElement[], place: (e: HTMLElement) => void) => (first ? items.forEach(place) : reorder(items, () => items.forEach(place)));
    put(teams.map((t) => t.box), (e) => this.list.append(e));
    for (const t of teams) put(players.get(t)!.map((i) => this.rows[i]), (e) => t.box.append(e));
  }
}
