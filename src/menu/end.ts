import './end.css';
import { SIM_HZ, TILE, UT, type Difficulty, type UnitType } from '../config';
import { onCollectionChange, playerFace } from '../collection';
import { livingSoldier } from '../collection/look';
import type { Game } from '../game';
import { mainSoldier } from '../profile/stats';
import { TEAM, TEAM_INK } from '../render/palette';
import type { PlayerStats, Unit } from '../sim/entities';
import { withKeys } from '../settings/keys';
import { screenShake, tips } from '../settings/list';
import { matchLesson, nextThing } from '../ui/coach';
import { escapeHtml, fmtTime, number } from '../ui/format';
import { LEVEL_TEXT, MODE_TEXT, play } from './home';
import { mountParts } from './pages';
import { version } from '../net/session';
import { icon } from '../ui/icons';
import { Living } from '../ui/living';
import { drawFace } from '../ui/news';
import { preloadLarge } from '../ui/portraits';
import { Steel } from '../ui/steel';
import { standings } from './standings';
import { cutWord } from './cut';
import { WORD_HTML } from './word';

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
/**
 * The camera goes there in about this many seconds, closer than a match starts, and further than this share of the window it
 * jumps. It leaves the wreck in the middle for the soldiers around it, `crowd` tiles far, by half the way to them and at most
 * by these shares of the window: so those who did it are in the picture.
 */
const CAMERA = { glide: 0.3, near: 1.2, jump: 1.2, crowd: 1.1, aside: { x: 0.18, y: 0.08 } };

/** The players' pictures in the list, in HUD pixels. */
const FACE = 32;
/** How high the soldiers in the middle are: the player's in front, and the partner's behind. */
const HERO = [280, 236] as const;
/** Nobody comes out of a match without a scratch: those in the middle have at least this share of all marks. */
const SCRATCHED = 0.25;

const HARDER: Partial<Record<Difficulty, Difficulty>> = { easy: 'normal', normal: 'hard' };

interface Fall {
  x: number;
  y: number;
  team: number;
}

/** The buttons of the results: the large one in the middle, what leads away on its left, and what else there is to do on its right. */
export interface EndActions {
  main: string;
  left?: string;
  right?: string;
}

/** What the results say. All texts are HTML. */
export interface EndCard {
  won: boolean;
  title: string;
  /** One sentence below it. */
  why: string;
  /** Who stands in the middle, the player first: the kind of soldier, the share of their health that is left, and how worn they are (ui/wear.ts). */
  heroes: ReadonlyArray<readonly [player: number, type: UnitType, health: number, worn: number]>;
  /** Beside them. */
  left: string;
  right: string;
  /** What the match has earned, in a row of its own. */
  below: string;
  actions: EndActions;
  /** Wires the buttons and fills the parts. Returns the function that cleans up. */
  mount(el: HTMLElement): () => void;
}

/** A button of the results. */
export const endButton = (id: string, label: string, tip = ''): string => `<button id="${id}" class="slab words"${tip && ` data-tip="${tip}"`}>${label}</button>`;
/** The one that Enter presses. */
export const mainButton = (id: string, label: string): string => `<button id="${id}" class="slab words end-main">${label}</button>`;

/** The big word across the window. */
const WORD = { won: 'VICTORY', lost: 'DEFEAT', out: 'YOU ARE OUT' };

/**
 * The end of a match. First the finale: the camera goes to the place where it was decided, with the result across the
 * window. Then the results come up from below, in steel like the console of the match, while the word and that place stay
 * above them. Also when the player's team is out while others still fight.
 */
export class EndScreen {
  private phase: 'off' | 'finale' | 'results' = 'off';
  /** Seconds in this phase. */
  private seconds = 0;
  /** The player already knows how it ended for them. */
  told = false;
  private winner = -1;
  /** The clock and everybody's numbers when it was decided. The match goes on behind the finale, and so does what everybody earns. */
  private final = { time: 0, stats: [] as PlayerStats[] };
  private falls: Fall[] = [];
  /** What the camera looks at. */
  private place: { x: number; y: number } | null = null;
  /** Until when clicks do nothing, in seconds. */
  private settled = 0;
  /** The numbers have arrived where they belong. */
  private counted = false;
  private card = (): EndCard => this.match();
  private stopCard = (): void => {};
  private steel: Steel | null = null;
  private readonly living = new Living(() => this.game.view.name === 'three');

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

  /** How much more of the window is covered from below than from above, in pixels, so that the place stands in the middle of the rest. */
  covered(): number {
    if (this.phase !== 'results') return 0;
    const [why, card] = ['.word-why', '.end-heroes'].map((s) => this.el.querySelector(s)!.getBoundingClientRect());
    return Math.max(0, window.innerHeight - card.top - why.bottom);
  }

  /** The HUD has another size now. */
  resize(): void {
    this.steel?.reset();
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
    this.final = { time: w.time, stats: w.players.map((p) => ({ ...p.stats })) };
    this.card = () => this.match();
    if (this.phase === 'finale') return; // the match was decided meanwhile, the results will say so
    const team = w.players[me].team;
    this.place = this.scene(asked ? undefined : [...this.falls].reverse().find((f) => winner >= 0 || f.team === team));
    if (first && this.place) this.finale(won, this.why(won, false));
    else this.results(asked ? 0 : SECONDS.settle);
  }

  /** What is no match, but won like one, ends the same way with a card of its own: the tutorial. */
  showCard(card: EndCard): void {
    this.game.audio?.victory();
    this.told = true;
    this.card = () => card;
    this.place = this.scene(this.falls.at(-1));
    if (this.place) this.finale(true, card.why);
    else this.results(SECONDS.settle);
  }

  close(): void {
    if (!this.isOpen) return;
    this.stopCard();
    this.stopCard = () => {};
    this.phase = 'off';
    this.place = null;
    this.steel = null;
    this.living.clear();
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
    this.living.frame(dt);
    this.steel?.frame();
  }

  private skip(): void {
    if (this.phase === 'finale' && this.seconds >= SECONDS.deaf) this.results(SECONDS.settle);
  }

  /** The word stays where it is from the finale to the results, and only gets smaller. */
  private open(phase: 'finale' | 'results', won: boolean, title: string, why: string): void {
    if (this.phase === 'off') this.el.innerHTML = WORD_HTML;
    this.phase = phase;
    this.seconds = 0;
    this.el.className = `screen end-${phase}${won ? '' : ' lost'}`;
    const word = this.el.querySelector('h1')!;
    if (word.textContent !== title) cutWord(word, title, !won);
    this.el.querySelector('.word-why')!.innerHTML = why;
  }

  private finale(won: boolean, why: string): void {
    const { cam } = this.game;
    const { x, y } = this.place!;
    // far away it cuts there, like a film: a glide across the whole arena shows nothing
    if (!screenShake.value || Math.abs(cam.sx(x) - cam.w / 2) > CAMERA.jump * cam.w || Math.abs(cam.sy(y) - cam.h / 2) > CAMERA.jump * cam.h) cam.look(x, y);
    this.open('finale', won, won ? WORD.won : WORD.lost, why);
    this.heroes().forEach(([, type], i) => preloadLarge(type, HERO[i]));
  }

  /** The last bunker and those who destroyed it. */
  private scene(wreck: Fall | undefined): { x: number; y: number } | null {
    if (!wreck) return null;
    const { cam, world: w } = this.game;
    const { x, y, team } = wreck;
    const crowd = w.units.filter((u) => u.alive && u.type !== UT.Builder && w.players[u.owner].team !== team && Math.hypot(u.x - x, u.y - y) < CAMERA.crowd * TILE);
    const toward = (at: number, of: (u: Unit) => number, room: number) => {
      const way = crowd.reduce((sum, u) => sum + of(u) - at, 0) / Math.max(1, crowd.length) / 2;
      return at + Math.max(-room, Math.min(room, way));
    };
    return { x: toward(x, (u) => u.x, (CAMERA.aside.x * cam.w) / this.zoom), y: toward(y, (u) => u.y, (CAMERA.aside.y * cam.h) / this.zoom / cam.ky) };
  }

  /** A little closer than usual. */
  private get zoom(): number {
    const { cam } = this.game;
    return Math.max(cam.zoom, Math.min(cam.maxZoom, cam.startZoom * CAMERA.near));
  }

  /** The place stays in the middle. */
  private look(dt: number): void {
    if (!this.place) return;
    const { cam } = this.game;
    const share = screenShake.value ? 1 - Math.exp(-dt / CAMERA.glide) : 1;
    cam.zoom += (this.zoom - cam.zoom) * share;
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
    const { main, left = '', right = '' } = card.actions;
    this.open('results', card.won, card.title, card.why);
    this.el.querySelector('.end-card')?.remove();
    this.el.insertAdjacentHTML('beforeend', `
      <div class="end-card">
        <section class="end-left slab">${card.left}</section>
        <section class="end-middle slab"><div class="end-heroes within"></div></section>
        <section class="end-right slab">${card.right}</section>
        <section class="end-below slab">${card.below}</section>
        <div class="screen-actions"><div>${left}</div>${main}<div>${right}</div></div>
      </div>`);
    // the partner stands behind the player. At first both still look at what they have done
    const heroes = this.el.querySelector<HTMLElement>('.end-heroes')!;
    this.living.clear();
    card.heroes.forEach(([player, type, health, worn], i) => {
      const place = document.createElement('span');
      heroes.prepend(place);
      livingSoldier(this.game, this.living, i, type, player, HERO[i], place);
      this.living.hurt(i, health, worn);
      this.living.order(i, 0, -1);
    });
    heroes.dataset.count = String(card.heroes.length);
    this.counted = false;
    this.stopCard = card.mount(this.el);
    this.steel = new Steel(this.el.querySelector<HTMLElement>('.end-card')!, 'middle', '.slab', 90);
  }

  /**
   * The player and their partners, each as the kind of soldier that did the most for them. They look like those who are left, and
   * like what it took. Two of a kind are one picture twice, so the partner is then the kind that comes next, or stands there as
   * in the opening of the match.
   */
  private heroes(): EndCard['heroes'] {
    const { world: w, human: me, hud } = this.game;
    let taken: UnitType | null = null;
    return [w.players[me], ...w.partners(me)].slice(0, 2).map((p) => {
      const left = w.units.filter((u) => u.alive && u.owner === p.id && u.type !== UT.Builder).map((u) => u.hp / w.maxHp(u.owner, u.type, u.elite));
      const health = left.reduce((sum, h) => sum + h, 0) / Math.max(1, left.length);
      const type = mainSoldier(p.stats.made.map((n, kind) => (kind === taken ? 0 : n))) ?? (taken === UT.Trooper ? UT.Raider : UT.Trooper);
      taken = type;
      return [p.id, type, health, Math.max(SCRATCHED, hud!.wear.of(p.id, type))];
    });
  }

  /** The results of a match. */
  private match(): EndCard {
    const { game, winner } = this;
    const { world: w, human: me, online } = game;
    const hud = game.hud!;
    const over = winner >= 0;
    const won = over && w.allied(winner, me);
    const early = !over && !game.teamOut; // the partner may still win this
    const all = this.final.stats;
    const stats = all[me];
    const level = game.options.difficulty;
    const harder = won && !online ? HARDER[level] : undefined;
    const lesson = matchLesson(w, me, won, !online && level === 'easy', (i) => escapeHtml(game.playerName(i)));
    const next = tips.value ? nextThing(w, me, won) : null;
    const own: Array<[label: string, value: number, about: string]> = [
      ['kills', stats.kills, 'Enemy soldiers that you killed'], ['destroyed', stats.structuresDestroyed, 'Enemy buildings that you destroyed. Your soldiers have a stroke on their armor for each'],
      ['lost', stats.losses, 'Soldiers that you lost'], ['minerals', stats.mineralsEarned, 'Minerals that you earned'],
    ];
    const largest = Math.max(...own.map(([, value]) => value), ...all.map((s) => s.score)); // one kind of numbers on the whole page
    return {
      won,
      title: won ? WORD.won : early ? WORD.out : WORD.lost,
      why: this.why(won, early),
      heroes: this.heroes(),
      left: `<div class="end-own">${own.map(([label, value, about]) => `<div data-tip="${about}"><b data-to="${value}" data-largest="${largest}">0</b>${label}</div>`).join('')}</div>
        ${won ? '' : `<p class="lesson"><span>${lesson.reason}</span><b>Next time:</b> ${withKeys(lesson.advice)}</p>`}
        ${next ? `<div class="end-next"><p class="lesson"><b>Next time:</b> ${withKeys(next.text())}</p></div>` : ''}
        <div class="end-parts"></div>`,
      below: '<div class="end-honors"></div>',
      right: this.teams(`${MODE_TEXT[w.mode][0]}${online ? ' online' : `, ${LEVEL_TEXT[level][0]}`}`),
      actions: online ? hud.lobby.endButtons(over) : {
        main: mainButton('again-btn', 'Play again'),
        left: endButton('menu-btn', 'Main menu'),
        right: over
          ? (game.tape ? endButton('replay-btn', `${icon('play')}Watch the replay`, 'See the whole match again, with everything the fog was hiding') : '')
            + (harder ? endButton('harder-btn', `Play on ${LEVEL_TEXT[harder][0]}`, lesson.advice || LEVEL_TEXT[harder][1]) : '')
          : endButton('watch-btn', 'Keep watching'),
      },
      mount: (el) => {
        const faces = () => el.querySelectorAll<HTMLElement>('[data-face]').forEach((e) => e.replaceChildren(playerFace(game, Number(e.dataset.face), FACE)));
        faces();
        if (next) el.querySelector('.end-next')!.prepend(drawFace(hud.about(next.about), 'next'));
        const place = { game, menu: hud.menu, over, won };
        const stops = [mountParts('end', el.querySelector('.end-parts')!, place), mountParts('honors', el.querySelector('.end-honors')!, place), onCollectionChange(faces)];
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

  /** Everybody in the order they finished, with one score each, like the scores during the match. */
  private teams(played: string): string {
    const { game } = this;
    const { world: w, human: me } = game;
    const { time, stats } = this.final;
    const largest = Math.max(...stats.map((s) => s.score));
    const rows = standings(w, me).map(({ place, players }) => {
      const fates = players.map((i) => w.players[i]).map((p) => (place === 1 ? (players.length > 1 ? 'Winners' : 'Winner') : p.alive ? 'Still in' : `Out at ${fmtTime(p.eliminatedTick / SIM_HZ)}`));
      // what is the same for both of a team is said once, between them
      const both = (cls: string, text: string, k: number) => (k ? '' : `<td class="${cls}" rowspan="${players.length}">${text}</td>`);
      const same = fates.every((f) => f === fates[0]);
      return `<tbody${players.includes(me) ? ' class="own"' : ''}>${players.map((i, k) => `<tr${i === me ? ' class="me"' : ''}>${both('end-place', String(place ?? ''), k)}
        <td class="end-name" style="--team:${TEAM[i]}; --ink:${TEAM_INK[i]}"><i data-face="${i}"></i>${escapeHtml(game.playerName(i))}</td>
        ${same ? both(place === 1 ? 'end-fate won' : 'end-fate', fates[0], k) : `<td class="end-fate">${fates[k]}</td>`}<td>${number(stats[i].score, largest)}</td></tr>`).join('')}</tbody>`;
    }).join('');
    return `<table class="end-list end-teams${w.mode === 'teams' ? '' : ' single'}"><caption>${played}<b>${fmtTime(time)}</b><i data-tip="Minerals won from kills and crystals">Score</i></caption>${rows}</table>`;
  }

  /** The player's own numbers run up to where they belong. */
  private count(): void {
    if (this.counted) return;
    const t = Math.min(1, this.seconds / SECONDS.count);
    this.counted = t === 1;
    for (const e of this.el.querySelectorAll<HTMLElement>('[data-to]')) e.textContent = number(+e.dataset.to! * (1 - (1 - t) ** 3), +(e.dataset.largest ?? e.dataset.to!));
  }
}
