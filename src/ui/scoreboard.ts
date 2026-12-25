import './scoreboard.css';
import { MODES, TRADE } from '../config';
import type { Game } from '../game';
import { TEAM } from '../render/palette';
import { keyFor, keyLabel } from '../settings/keys';
import { saveValue, savedValue } from '../settings/store';
import type { World } from '../sim/world';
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
  private open = savedValue('scoreboardOpen') !== false;
  private html = '';

  constructor(private g: Game, parent: HTMLElement, private name: (player: number) => string) {
    this.root = document.createElement('div');
    this.root.id = 'scoreboard';
    this.root.innerHTML = '<div class="sb-head"><span class="sb-title" data-tip="Minerals won from kills and crystals since the start. The income everyone gets does not count.">Score</span><button class="sb-toggle"></button></div><div class="sb-list"></div>';
    parent.append(this.root);
    this.list = this.root.querySelector('.sb-list')!;
    this.toggleBtn = this.root.querySelector('.sb-toggle')!;
    this.toggleBtn.addEventListener('click', () => this.toggle());
    // on press, not click: the list redraws often enough to swallow the release
    this.list.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('.sb-give');
      if (b) this.g.sendMinerals(Number(b.dataset.to));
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
    const tip = `${this.open ? 'Minimize' : 'Show the scores'} (${keyLabel(keyFor('board'))})`;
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
      return `<div class="${cls}" style="--c:${TEAM[i]}"><span>${this.name(i)}</span><b>${p.stats.score}</b></div>${this.partner(i)}`;
    };
    const html = standings(w).map((t) => {
      const head = pairs
        ? `<div class="sb-row sb-team${t.alive ? '' : ' out'}" style="--c:${TEAM[t.players[0]]}"><span>${CORNERS[w.corners.indexOf(t.team)]}</span><b>${t.score}</b></div>` : '';
      return `<div class="team${pairs ? ' pair' : ''}${t.team === w.players[me].team ? ' own' : ''}">${head}${t.players.map(row).join('')}</div>`;
    }).join('');
    if (this.html !== html) this.list.innerHTML = this.html = html;
    this.label();
  }

  /** What you can do for this partner, only while you can do it. */
  private partner(i: number): string {
    const { g } = this;
    const w = g.world;
    const [me, p] = [w.players[g.human], w.players[i]];
    if (i === g.human || !p.alive || !w.allied(i, g.human)) return '';
    if (g.mine(i)) return '<div class="sb-held">Left the match: yours to command</div>';
    if (!me.alive || w.time < TRADE.opensAt) return '';
    return `<button class="sb-give${me.minerals < TRADE.step ? ' off' : ''}" data-to="${i}" data-tip="Send ${TRADE.step} of your minerals to ${this.name(i)}"><i class="gem"></i>Send ${TRADE.step}</button>`;
  }
}
