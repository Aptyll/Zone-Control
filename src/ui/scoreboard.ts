import './scoreboard.css';
import { MODES } from '../config';
import type { Game } from '../game';
import { TEAM_HUD as TEAM } from '../render/palette';
import { keyFor, keyLabel } from '../settings/keys';
import { saveValue, savedValue } from '../settings/store';
import type { World } from '../sim/world';
import { lookAt, teamCard } from '../team/line';
import { icon } from './icons';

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
  private html = '';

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
    // on press, not click: the list redraws often enough to swallow the release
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
    const tip = `${this.open ? 'Minimize' : 'Show'} the scores (${keyLabel(keyFor('board'))}). They count minerals won from kills and crystals.`;
    if (this.toggleBtn.dataset.tip !== tip) this.toggleBtn.dataset.tip = tip;
  }

  update(): void {
    const { g } = this;
    const w = g.world;
    const me = g.human;
    const pairs = MODES[w.mode].teamSize > 1;
    const row = (i: number) => {
      const p = w.players[i];
      const cls = `sb-row${p.alive ? '' : ' out'}${i === me ? ' me' : ''}`;
      const mate = i !== me && p.alive && w.allied(i, me) ? ` class="sb-mate" data-mate="${i}"` : '';
      return `<div class="${cls}" style="--c:${TEAM[i]}"><span${mate}>${this.name(i)}</span><b>${p.stats.score}</b></div>`;
    };
    const html = standings(w).map((t) => {
      const head = pairs
        ? `<div class="sb-row sb-team${t.alive ? '' : ' out'}" style="--c:${TEAM[t.players[0]]}"><span>${CORNERS[w.corners.indexOf(t.team)]}</span><b>${t.score}</b></div>` : '';
      return `<div class="team${pairs ? ' pair' : ''}${t.team === w.players[me].team ? ' own' : ''}">${head}${t.players.map(row).join('')}</div>`;
    }).join('');
    if (this.html !== html) this.list.innerHTML = this.html = html;
    this.label();
  }
}
