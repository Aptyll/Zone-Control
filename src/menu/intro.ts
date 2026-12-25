import './intro.css';
import { MAP, UT } from '../config';
import { myPicture, pictureEl } from '../collection';
import type { Game } from '../game';
import { allMatches } from '../profile/matches';
import { playerName } from '../profile/profile';
import { TEAM } from '../render/palette';
import { screenShake } from '../settings/list';
import { uiScale } from '../settings/uiScale';
import { portrait } from '../ui/portraits';
import { LEVEL_TEXT, MODE_TEXT } from './home';

/**
 * How long the arena is shown, longer for somebody in their first matches, who has more to read, and how long the way
 * down takes. Clicks do not count for a moment at the start.
 */
const SECONDS = { show: 2, first: 4.5, down: 1.2, deaf: 0.4 };
/** Whoever has finished this many matches knows what to destroy. */
const FIRST_MATCHES = 3;
/** The rest of the arena is hidden again after this share of the way down, when it is out of the picture. */
const HIDE_AT = 0.7;
/** Offer to start without the models after this many seconds. Simple shapes turn into them later. */
const OFFER_SKIP_AFTER = 10;
/** Room for the edge of the arena, in world units, and for the names at its sides, in HUD pixels. */
const EDGE = 7;
const SIDE = 150;
const PICTURE = { own: 56, others: 44 };

interface Look { x: number; y: number; zoom: number }

const ease = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/**
 * The opening of a match: the whole arena from above with everybody's name in their corner, and then the way down to
 * the player's own bunker. It takes the place of a loading screen. Any key or click ends it. A match against the
 * computer waits for it, an online match does not.
 */
export class Intro {
  private readonly el = document.createElement('div');
  private phase: 'off' | 'show' | 'down' = 'off';
  private seconds = 0;
  private hold = 0;
  private skipped = false;
  private teams: Array<{ el: HTMLElement; x: number; y: number }> = [];
  private home: Look = { x: 0, y: 0, zoom: 1 };
  private last: Look = this.home;

  constructor(private readonly game: Game, private readonly hud: HTMLElement) {
    this.el.id = 'intro';
    this.el.hidden = true;
    hud.append(this.el);
    this.el.addEventListener('pointerdown', (e) => {
      // not the second half of a double click on "Play"
      if (this.seconds > SECONDS.deaf && !(e.target as HTMLElement).closest('button')) this.skipped = true;
    });
    window.addEventListener('keydown', (e) => this.onKey(e), true);
  }

  /** The arena is on screen and the match has not begun for the player. */
  get showing(): boolean {
    return this.phase === 'show';
  }

  get on(): boolean {
    return this.phase !== 'off';
  }

  /** Nothing is hidden from the player yet, because everybody's first bunker is known anyway. */
  get reveals(): boolean {
    return this.showing || (this.phase === 'down' && this.seconds < SECONDS.down * HIDE_AT);
  }

  start(): void {
    this.phase = 'show';
    this.seconds = 0;
    this.skipped = false;
    // online the match does not wait, so nobody loses more of it than the others
    this.hold = this.known || this.game.online ? SECONDS.show : SECONDS.first;
    this.build();
    this.el.hidden = false;
    this.el.classList.remove('leaving');
    this.hud.classList.remove('arriving');
    this.hud.classList.add('opening');
  }

  /** Straight to the match. Also when a full screen has to come up right now. */
  cut(): void {
    if (!this.on) return;
    this.game.resetCamera();
    this.stop();
  }

  stop(): void {
    this.phase = 'off';
    this.el.hidden = true;
    this.hud.classList.remove('opening', 'arriving');
  }

  private onKey(e: KeyboardEvent): void {
    const { hud } = this.game;
    // a key that is still held is the one that started the match
    if (!this.showing || e.repeat || hud?.match.isOpen || hud?.menu.isOpen || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    this.skipped = true;
    if (this.loading) return e.stopImmediatePropagation();
    this.leave();
    // a hotkey already counts; the keys that people press to get on with it do not
    if (['Escape', 'Enter', ' '].includes(e.key)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  private get known(): boolean {
    return allMatches().filter((m) => m.result !== 'left').length >= FIRST_MATCHES;
  }

  private get loading(): boolean {
    const { view, skipWait, online } = this.game;
    return (!view.ready && !skipWait) || online?.horizon === 0;
  }

  private build(): void {
    const { game } = this;
    const w = game.world;
    const known = this.known;
    const mode = MODE_TEXT[w.mode][0];
    const against = game.online ? 'Online match' : `${LEVEL_TEXT[game.options.difficulty][0]} opponents`;
    this.el.innerHTML = `<div class="intro-title"><p>${known ? against : `${mode}, ${against.toLowerCase()}`}</p><h2>${known ? mode : 'Destroy every enemy bunker'}</h2>
      <i></i><button class="ghost-btn" hidden>Play now with simple graphics</button></div>`;
    this.el.querySelector('button')!.addEventListener('click', () => {
      game.skipWait = true;
      this.skipped = true;
    });
    this.teams = [...new Set(w.players.map((p) => p.team))].map((team) => {
      // from top to bottom, like their bunkers
      const players = w.players.filter((p) => p.team === team).sort((a, b) => w.starts[a.id][1] - w.starts[b.id][1]);
      const el = document.createElement('div');
      const own = w.allied(players[0].id, game.human);
      el.className = `intro-team${own ? ' own' : ''}`;
      for (const p of players) el.append(this.card(p.id, own));
      this.el.append(el);
      const middle = (axis: 0 | 1) => players.reduce((sum, p) => sum + w.starts[p.id][axis], 0) / players.length;
      return { el, x: middle(0), y: middle(1) };
    });
  }

  private card(player: number, own: boolean): HTMLElement {
    const { game } = this;
    const me = player === game.human;
    const size = own ? PICTURE.own : PICTURE.others;
    const el = document.createElement('div');
    el.className = 'intro-player';
    el.style.setProperty('--team', TEAM[player]);
    el.innerHTML = '<div><b></b><small></small></div>';
    el.querySelector('b')!.textContent = me ? 'You' : game.hud!.playerName(player);
    el.querySelector('small')!.textContent = me ? playerName() : own ? 'Your partner' : game.online?.sim.isAI(player) ? 'AI' : '';
    let face = pictureEl(myPicture(), size);
    if (!me) {
      face = face.cloneNode() as HTMLElement;
      face.append(portrait(UT.Trooper, TEAM[player], size));
    }
    el.prepend(face);
    return el;
  }

  /** Every frame, after the input and before the picture is drawn. */
  update(dt: number): void {
    if (!this.on) return;
    if (!this.game.paused) this.seconds += dt;
    if (this.showing) {
      this.look(this.above());
      this.place();
      this.showProgress();
      if (!this.loading && (this.skipped || this.seconds >= this.hold)) this.leave();
    } else this.descend();
  }

  /** The camera over the middle of the arena, with all of it in view and room for the names beside it. */
  private above(): Look {
    const { cam } = this.game;
    const size = MAP.size + 2 * EDGE;
    return { x: MAP.size / 2, y: MAP.size / 2, zoom: Math.min(cam.h / (size * cam.ky), (cam.w - 2 * SIDE * uiScale()) / size) };
  }

  private place(): void {
    const { cam } = this.game;
    const ui = uiScale();
    for (const { el, x, y } of this.teams) {
      const left = x < MAP.size / 2;
      el.classList.toggle('left', left);
      const edge = left ? cam.sx(-EDGE) : cam.w - cam.sx(MAP.size + EDGE);
      el.style[left ? 'right' : 'left'] = `${(cam.w - edge) / ui}px`;
      el.style[left ? 'left' : 'right'] = '';
      el.style.top = `${cam.sy(y) / ui}px`;
    }
  }

  private showProgress(): void {
    const { view, skipWait } = this.game;
    const wait = !view.ready && !skipWait;
    this.el.classList.toggle('loading', wait);
    if (!wait) return;
    this.el.querySelector<HTMLElement>('.intro-title i')!.style.transform = `scaleX(${view.progress})`;
    this.el.querySelector('button')!.hidden = this.seconds < OFFER_SKIP_AFTER;
  }

  private leave(): void {
    // people who asked for less motion are there at once
    if (!screenShake.value) return this.cut();
    const { cam } = this.game;
    this.phase = 'down';
    this.seconds = 0;
    this.game.resetCamera();
    this.home = { x: cam.x, y: cam.y, zoom: cam.zoom };
    this.look(this.above());
    this.el.classList.add('leaving');
    this.hud.classList.replace('opening', 'arriving');
  }

  private descend(): void {
    const { cam } = this.game;
    const t = this.seconds / SECONDS.down;
    const moved = cam.x !== this.last.x || cam.y !== this.last.y;
    if (t >= 1 || moved) {
      // the player already looks somewhere else, so only the zoom goes on to where it was heading
      if (moved) cam.zoomSmoothly(this.home.zoom / cam.zoom, cam.w / 2, cam.h / 2);
      else this.look(this.home);
      return this.stop();
    }
    const from = this.above();
    const to = this.home;
    const zoom = from.zoom * (to.zoom / from.zoom) ** ease(t);
    // the same spot of the arena stays under the same spot of the window all the way, as when zooming with the wheel
    const left = (1 / zoom - 1 / to.zoom) / (1 / from.zoom - 1 / to.zoom);
    this.look({ x: to.x + (from.x - to.x) * left, y: to.y + (from.y - to.y) * left, zoom });
  }

  private look(l: Look): void {
    Object.assign(this.game.cam, l);
    this.last = l;
  }
}
