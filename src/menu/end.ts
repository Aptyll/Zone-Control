import './end.css';
import { SIM_HZ, type Difficulty } from '../config';
import { onCollectionChange, playerFace } from '../collection';
import type { Game } from '../game';
import { number } from '../profile/text';
import { TEAM } from '../render/palette';
import { withKeys } from '../settings/keys';
import { screenShake } from '../settings/list';
import { matchLesson } from '../ui/coach';
import { escapeHtml, fmtTime } from '../ui/format';
import { LEVEL_TEXT, MODE_TEXT, play } from './home';
import { mountParts } from './pages';
import { version } from '../net/session';
import { icon } from '../ui/icons';
import { standings } from './standings';

const SECONDS = {
  /** How long the place where it was decided has the window for itself. */
  finale: 3.6,
  /** Clicks and keys that were meant for the fight must not end it. */
  deaf: 0.9,
  /** Nor may they press a button of the results in the moment they come up. */
  settle: 0.4,
  /** The numbers count up. */
  count: 0.8,
};
/** The camera goes there in about this many seconds, closer than a match starts, and further than this share of the window it jumps. */
const CAMERA = { glide: 0.3, near: 1.2, jump: 1.2 };

/** The players' pictures in the table, in CSS pixels. Lower windows show them smaller. */
const FACE = 32;

const HARDER: Partial<Record<Difficulty, Difficulty>> = { easy: 'normal', normal: 'hard' };

interface Fall {
  x: number;
  y: number;
  team: number;
}

/** What stands in the drawer. All texts are HTML. */
export interface EndCard {
  won: boolean;
  title: string;
  /** One sentence below it. */
  why: string;
  /** At the top right: what was played, and how long it took. */
  played: string;
  body: string;
  actions: string;
  /** Wires the buttons and fills the parts. Returns the function that cleans up. */
  mount(el: HTMLElement): () => void;
}

/** The big word across the window, and again above the results. */
const WORD = { won: 'VICTORY', lost: 'DEFEAT', out: 'YOU ARE OUT' };

/**
 * The end of a match. First the finale: the camera goes to the place where it was decided, with the result across the
 * window. Then the results, in a drawer beside that place. Also when the player's team is out while others still fight.
 */
export class EndScreen {
  private phase: 'off' | 'finale' | 'results' = 'off';
  /** Seconds in this phase. */
  private seconds = 0;
  /** The player already knows how it ended for them. */
  told = false;
  private winner = -1;
  private falls: Fall[] = [];
  private place: Fall | null = null;
  /** Until when clicks do nothing, in seconds. */
  private settled = 0;
  /** The numbers have arrived where they belong. */
  private counted = false;
  private card = (): EndCard => this.match();
  private stopCard = (): void => {};

  constructor(private readonly game: Game, private readonly el: HTMLElement) {
    el.addEventListener('pointerdown', () => this.skip());
    // caught on the way down, before any button hears it
    el.addEventListener('click', (e) => {
      if (this.phase === 'results' && this.seconds < this.settled) e.stopPropagation();
    }, true);
    window.addEventListener('keydown', (e) => {
      if (this.phase !== 'finale' || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      e.stopImmediatePropagation();
      if (!e.repeat) this.skip();
    }, true);
  }

  get isOpen(): boolean {
    return this.phase !== 'off';
  }

  /** How many pixels of the window the results cover, from the left. */
  covers(): number {
    return this.phase === 'results' ? this.el.firstElementChild!.getBoundingClientRect().right : 0;
  }

  /** A bunker was destroyed. It may have been the last one. */
  onFall(x: number, y: number, owner: number): void {
    this.falls.push({ x, y, team: this.game.world.players[owner].team });
  }

  /** A new match. */
  reset(): void {
    this.close();
    this.told = false;
    this.falls = [];
  }

  /** `winner` is -1 while the match goes on without the player. `asked`: they want to leave, whoever still fights for them. */
  show(winner: number, asked = false): void {
    if (this.told && winner < 0 && !asked) return;
    const { game } = this;
    const { world: w, human: me, teamOut } = game;
    const first = !this.told && !asked;
    const won = winner >= 0 && w.allied(winner, me);
    if (won) game.audio?.victory();
    else if (!this.told && (winner >= 0 || teamOut)) game.audio?.defeat();
    this.told ||= winner >= 0 || teamOut;
    this.winner = winner;
    this.card = () => this.match();
    if (this.phase === 'finale') return; // the match was decided meanwhile, the results will say so
    const team = w.players[me].team;
    this.place = (asked ? undefined : [...this.falls].reverse().find((f) => winner >= 0 || f.team === team)) ?? null;
    if (first && this.place) this.finale(won, this.why(won, false));
    else this.results(asked ? 0 : SECONDS.settle);
  }

  /** What is no match, but won like one, ends the same way with a card of its own: the tutorial. */
  showCard(card: EndCard): void {
    this.game.audio?.victory();
    this.told = true;
    this.card = () => card;
    this.place = this.falls.at(-1) ?? null;
    if (this.place) this.finale(true, card.why);
    else this.results(SECONDS.settle);
  }

  close(): void {
    if (!this.isOpen) return;
    this.stopCard();
    this.stopCard = () => {};
    this.phase = 'off';
    this.place = null;
    this.el.className = 'hidden';
    this.el.innerHTML = '';
  }

  /** Every frame. */
  update(dt: number): void {
    const { game } = this;
    if (game.replay) return;
    if (game.teamOut && !this.told) game.hud!.showEnd(game.world.winner);
    if (!this.isOpen) return;
    this.seconds += dt;
    this.look(dt);
    if (this.phase === 'finale' && this.seconds >= SECONDS.finale) this.results(SECONDS.settle);
    if (this.phase === 'results') this.count();
  }

  private skip(): void {
    if (this.phase === 'finale' && this.seconds >= SECONDS.deaf) this.results(SECONDS.settle);
  }

  private open(phase: 'finale' | 'results', html: string): void {
    this.phase = phase;
    this.seconds = 0;
    this.el.className = `screen end-${phase}`;
    this.el.innerHTML = html;
  }

  private finale(won: boolean, why: string): void {
    const { cam } = this.game;
    const { x, y } = this.place!;
    // far away it cuts there, like a film: a glide across the whole arena shows nothing
    if (!screenShake.value || Math.abs(cam.sx(x) - cam.w / 2) > CAMERA.jump * cam.w || Math.abs(cam.sy(y) - cam.h / 2) > CAMERA.jump * cam.h) cam.look(x, y);
    this.open('finale', `<div class="end-word"><h1>${won ? WORD.won : WORD.lost}</h1></div><p class="end-why">${why}</p>`);
    this.el.classList.toggle('lost', !won);
  }

  /** The place stays in the middle, a little closer than usual. */
  private look(dt: number): void {
    if (!this.place) return;
    const { cam } = this.game;
    const share = screenShake.value ? 1 - Math.exp(-dt / CAMERA.glide) : 1;
    const zoom = Math.max(cam.zoom, Math.min(cam.maxZoom, cam.startZoom * CAMERA.near));
    cam.zoom += (zoom - cam.zoom) * share;
    cam.approach(this.place.x, this.place.y, share);
  }

  /** One sentence under the result. */
  private why(won: boolean, early: boolean): string {
    const { world: w } = this.game;
    const teams = w.mode === 'teams';
    if (won) return 'Every enemy bunker is destroyed';
    if (this.winner >= 0) {
      const winners = w.players.filter((p) => w.allied(p.id, this.winner)).map((p) => escapeHtml(this.game.playerName(p.id)));
      return `${winners.join(' and ')} ${winners.length > 1 ? 'win' : 'wins'} the match`;
    }
    return early ? 'Your bunkers are gone, but your partner fights on' : teams ? 'Your team has no bunkers left' : 'Your last bunker is gone';
  }

  private results(settled: number): void {
    this.settled = settled;
    this.stopCard();
    const card = this.card();
    this.open('results', `
      <div class="end-card ${card.won ? 'won' : 'lost'}">
        <header><div><h1>${card.title}</h1><p>${card.why}</p></div><p>${card.played}</p></header>
        <div class="end-body">${card.body}</div>
        <div class="screen-actions">${card.actions}</div>
      </div>`);
    this.counted = false;
    this.stopCard = card.mount(this.el);
  }

  /** The results of a match. */
  private match(): EndCard {
    const { game, winner } = this;
    const { world: w, human: me, online } = game;
    const hud = game.hud!;
    const over = winner >= 0;
    const won = over && w.allied(winner, me);
    const early = !over && !game.teamOut; // the partner may still win this
    const { stats } = w.players[me];
    const level = game.options.difficulty;
    const harder = won && !online ? HARDER[level] : undefined;
    const lesson = matchLesson(w, me, won, !online && level === 'easy', (i) => escapeHtml(game.playerName(i)));
    const own: Array<[label: string, value: number]> = [
      ['Kills', stats.kills], ['Soldiers lost', stats.losses], ['Buildings destroyed', stats.structuresDestroyed], ['Minerals earned', stats.mineralsEarned],
    ];
    return {
      won,
      title: won ? WORD.won : early ? WORD.out : WORD.lost,
      why: this.why(won, early),
      played: `${MODE_TEXT[w.mode][0]}${online ? ' online' : `, ${LEVEL_TEXT[level][0]}`}<b>${fmtTime(w.time)}</b>`,
      body: `<div class="end-own">${own.map(([label, value]) => `<div><b data-to="${value}">0</b>${label}</div>`).join('')}</div>
        ${won ? '' : `<p class="lesson">${lesson.reason} <b>Next time:</b> ${withKeys(lesson.advice)}</p>`}
        <div class="end-parts"></div>
        ${this.table()}`,
      actions: online ? hud.lobby.endButtons(over) : `<button id="again-btn" class="big-btn">Play again</button>
        ${harder ? `<button id="harder-btn" class="ghost-btn" data-tip="${lesson.advice || LEVEL_TEXT[harder][1]}">Try ${LEVEL_TEXT[harder][0]}</button>` : ''}
        ${over && game.tape ? `<button id="replay-btn" class="ghost-btn" data-tip="See the whole match again, with everything the fog was hiding">${icon('play')}Watch the replay</button>` : ''}
        ${over ? '' : '<button id="watch-btn" class="ghost-btn">Keep watching</button>'}
        <button id="menu-btn" class="ghost-btn">Main menu</button>`,
      mount: (el) => {
        const faces = () => el.querySelectorAll<HTMLElement>('[data-face]').forEach((e) => e.replaceChildren(playerFace(game, Number(e.dataset.face), FACE)));
        faces();
        const stops = [mountParts('end', el.querySelector('.end-parts')!, { game, menu: hud.menu, over, won }), onCollectionChange(faces)];
        const stop = () => stops.forEach((f) => f());
        if (online) {
          hud.lobby.bindEnd();
          return stop;
        }
        const on = (id: string, act: () => void) => el.querySelector(`#${id}`)?.addEventListener('click', () => {
          game.audio?.click();
          act();
        });
        on('again-btn', () => game.restart({}));
        on('harder-btn', () => play(game, w.mode, harder!));
        on('watch-btn', () => hud.hideOverlay());
        on('replay-btn', () => {
          game.recorder?.update(); // so that leaving the replay leads to this match in the history
          game.startReplay(game.tape!.tape(game.recorder?.id ?? '', version, w.players.map(() => null)));
        });
        on('menu-btn', () => hud.showStart());
        return stop;
      },
    };
  }

  private table(): string {
    const { game } = this;
    const { world: w, human: me } = game;
    const rows = standings(w, me).map(({ place, players }) => `<tbody${players.includes(me) ? ' class="own"' : ''}>${players.map((i, k) => {
      const p = w.players[i];
      const s = p.stats;
      const fate = place === 1 ? 'Winner' : p.alive ? 'Still in' : `Out at ${fmtTime(p.eliminatedTick / SIM_HZ)}`;
      return `<tr>${k ? '' : `<td rowspan="${players.length}">${place ?? ''}</td>`}<td class="end-name" style="--team:${TEAM[i]}"><i data-face="${i}"></i>${escapeHtml(game.playerName(i))}</td><td>${fate}</td>
        ${[s.kills, s.losses, s.structuresDestroyed, s.score].map((n) => `<td>${number(n)}</td>`).join('')}</tr>`;
    }).join('')}</tbody>`).join('');
    return `<table class="end-teams"><thead><tr><th></th><th>Player</th><th></th><th>Kills</th><th>Losses</th><th>Destroyed</th><th>Score</th></tr></thead>${rows}</table>`;
  }

  /** The player's own numbers run up to where they belong. */
  private count(): void {
    if (this.counted) return;
    const t = Math.min(1, this.seconds / SECONDS.count);
    this.counted = t === 1;
    for (const e of this.el.querySelectorAll<HTMLElement>('[data-to]')) e.textContent = number(+e.dataset.to! * (1 - (1 - t) ** 3));
  }
}
