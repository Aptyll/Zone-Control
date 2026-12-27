import './intro.css';
import { MAP, UT, type UnitType } from '../config';
import { playerFace } from '../collection';
import { livingSoldier } from '../collection/look';
import type { Game } from '../game';
import { allMatches } from '../profile/matches';
import { playerName } from '../profile/profile';
import { TEAM, TEAM_INK } from '../render/palette';
import { screenShake } from '../settings/list';
import { uiScale } from '../settings/uiScale';
import { Living } from '../ui/living';
import { Steel } from '../ui/steel';
import { cutWord } from './cut';
import { LEVEL_TEXT, MODE_TEXT } from './home';
import { WORD_HTML } from './word';

/**
 * How long the arena is shown, longer for somebody in their first matches, who has more to read, and how long the way
 * down takes. Clicks do not count for a moment at the start.
 */
const SECONDS = { show: 2.4, first: 4.5, down: 1.2, deaf: 0.4 };
/** Whoever has finished this many matches knows what to destroy. */
const FIRST_MATCHES = 3;
/** The rest of the arena is hidden again after this share of the way down, when it is out of the picture. */
const HIDE_AT = 0.7;
/**
 * The match screen comes in from this share of the way down on, and is complete when the camera is there. Before that the whole
 * arena is still in the picture, and the console would lie on the corner that the player is looking for.
 */
const HUD_AT = 0.4;
/** Offer to start without the models after this many seconds. Simple shapes turn into them later. */
const OFFER_SKIP_AFTER = 10;
/** Room for the edge of the arena, in world units, and how wide what is seen of it is. */
const EDGE = 7;
const RIM = 3;
/** What stays free around it, in HUD pixels: for the word above it, below it, and for the players at its sides. */
const ROOM = { above: 150, below: 24, beside: 250 };
/**
 * The plate of a team, in HUD pixels: how high it is, and how wide with one player and with two. `apart`: how far from the
 * arena they are, and `edge`: at least how far from the edge of the window, with the steel around them. In a low window they
 * get smaller, until `between` is left from one team to the other.
 */
const PLATE = { high: 232, wide: [250, 372], apart: 24, edge: 20, between: 40 };
/**
 * How high the pictures on it are, of somebody alone, in front and behind. The picture of a soldier ends at the elbows, so in front
 * it is wider than the plate. Two of a kind would be one picture twice, so the partner is another kind.
 */
const SOLDIER = { alone: 236, front: 300, behind: 236 };
/** Somebody's own picture, in the upper corner beside their soldier. A name with more letters than this is smaller and may take two lines. */
const FACE = 32;
const LONG = 9;
/** The arena comes this much closer while it shows, most of it in about this many seconds. */
const NEARER = { by: 0.05, seconds: 1.4 };
/** The soldiers look to the middle of the arena from this second on. */
const LOOK_AT = 0.7;

interface Look { x: number; y: number; zoom: number }

const ease = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/**
 * The opening of a match: the whole arena from above with everybody beside their corner, and then the way down to the
 * player's own bunker. It takes the place of a loading screen, and it looks like the end of a match (end.ts), which it is
 * the other half of. Any key or click ends it. A match against the computer waits for it, an online match does not.
 */
export class Intro {
  private readonly el = document.createElement('div');
  private phase: 'off' | 'show' | 'down' = 'off';
  private seconds = 0;
  private hold = 0;
  private skipped = false;
  private teams: Array<{ el: HTMLElement; steel: Steel; wide: number; players: number[]; x: number; y: number }> = [];
  private readonly living = new Living(() => this.game.view.name === 'three');
  private from: Look = { x: 0, y: 0, zoom: 1 };
  private home: Look = this.from;
  private last: Look = this.from;
  /** How the window was when the plates were put beside the arena. */
  private placed = '';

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
    this.el.innerHTML = '';
    this.teams = [];
    this.living.clear();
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
    const against = game.online ? 'Online match' : `${LEVEL_TEXT[game.options.difficulty][0]} opponents`;
    this.el.innerHTML = `${WORD_HTML}<button class="slab words" hidden>Play now with simple graphics</button>`;
    const mode = MODE_TEXT[w.mode][0];
    // whoever is new reads what to do first, and then with whom
    this.el.classList.toggle('goal', !this.known);
    cutWord(this.el.querySelector('h1')!, (this.known ? mode : 'Destroy every enemy bunker').toUpperCase());
    this.el.querySelector('.word-why')!.textContent = this.known ? against : this.sides();
    this.el.querySelector('button')!.addEventListener('click', () => {
      game.skipWait = true;
      this.skipped = true;
    });
    this.placed = '';
    this.living.clear();
    this.teams = [...new Set(w.players.map((p) => p.team))].map((team) => {
      const players = w.players.filter((p) => p.team === team).map((p) => p.id);
      const middle = (axis: 0 | 1) => players.reduce((sum, p) => sum + w.starts[p][axis], 0) / players.length;
      const [x, y] = [middle(0), middle(1)];
      const own = w.allied(players[0], game.human);
      const el = document.createElement('div');
      el.className = `intro-team ${x < MAP.size / 2 ? 'left' : 'right'}${own ? ' own' : ''}`;
      el.innerHTML = '<div class="slab"><div class="stage within"></div></div>';
      el.style.setProperty('--team', TEAM[own ? game.human : players[0]]);
      el.dataset.count = String(players.length);
      this.el.append(el);
      // one stands in front, the player themselves in their own team, and the partner a step behind
      const order = [...players].sort((a, b) => Number(a === game.human) - Number(b === game.human) || b - a);
      for (const p of order) {
        const [type, size] = order.length === 1 ? [UT.Trooper, SOLDIER.alone] as const : p === order.at(-1) ? [UT.Trooper, SOLDIER.front] as const : [UT.Raider, SOLDIER.behind] as const;
        el.querySelector('.stage')!.append(this.player(p, type, size, x > MAP.size / 2));
      }
      return { el, steel: new Steel(el, 'left', '.slab', 0), wide: PLATE.wide[Math.min(players.length, 2) - 1], players, x, y };
    });
  }

  /** Who fights whom, in one sentence. */
  private sides(): string {
    const { game } = this;
    const { players } = game.world;
    const partners = players.filter((p) => p.id !== game.human && game.world.allied(p.id, game.human)).map((p) => game.hud!.playerName(p.id));
    const teams = new Set(players.map((p) => p.team)).size - 1;
    const many = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'][teams];
    return partners.length ? `You and ${partners.join(' and ')} against ${many} other team${teams === 1 ? '' : 's'}` : `You against ${many} other${teams === 1 ? '' : 's'}`;
  }

  /** Somebody who plays: a soldier of theirs, with the name below. */
  private player(player: number, type: UnitType, size: number, mirrored: boolean): HTMLElement {
    const { game } = this;
    const me = player === game.human;
    const person = me || (!!game.online && !game.online.sim.isAI(player));
    const el = document.createElement('div');
    el.className = `intro-player${me ? ' me' : ''}`;
    el.style.setProperty('--team', TEAM[player]);
    el.style.setProperty('--ink', TEAM_INK[player]);
    el.innerHTML = '<div></div><p><span><b></b><small></small></span></p>';
    livingSoldier(game, this.living, player, type, player, size, el.querySelector('div')!, mirrored);
    const name = el.querySelector('b')!;
    name.textContent = me ? 'You' : game.hud!.playerName(player);
    name.classList.toggle('long', name.textContent.length > LONG);
    el.querySelector('small')!.textContent = me ? playerName() : game.world.allied(player, game.human) ? 'Your partner' : person || !game.online ? '' : 'AI';
    // a person has chosen a picture. That of a computer player is the soldier, who is there already
    if (person) el.append(playerFace(game, player, FACE));
    return el;
  }

  /** Every frame, after the input and before the picture is drawn. */
  update(dt: number): void {
    if (!this.on) return;
    if (!this.game.paused) this.seconds += dt;
    if (this.showing) {
      const still = this.above();
      this.place(still);
      const far = screenShake.value ? NEARER.by * Math.exp(-this.seconds / NEARER.seconds) : 0;
      this.look({ ...still, y: MAP.size / 2 + (still.y - MAP.size / 2) / (1 - far), zoom: still.zoom * (1 - far) });
      this.showProgress();
      if (!this.loading && (this.skipped || this.seconds >= this.hold)) this.leave();
    } else this.descend();
    // those at the right are seen in a mirror (intro.css), so that all of them turn to the arena
    if (this.seconds > LOOK_AT) for (const { players, x, y } of this.teams) for (const p of players) this.living.order(p, Math.abs(MAP.size / 2 - x), MAP.size / 2 - y);
    this.living.frame(dt);
    for (const { steel } of this.teams) steel.frame();
  }

  /** The camera over the arena, with all of it in view and room for the word above it and for the players beside it. */
  private above(): Look {
    const { cam } = this.game;
    const ui = uiScale();
    const size = MAP.size + 2 * EDGE;
    const high = cam.h - (ROOM.above + ROOM.below) * ui;
    const zoom = Math.min(high / (size * cam.ky), (cam.w - 2 * ROOM.beside * ui) / size);
    return { x: MAP.size / 2, y: MAP.size / 2 - ((ROOM.above - ROOM.below) * ui) / 2 / (zoom * cam.ky), zoom };
  }

  /** Puts the plates beside the corners of the arena, where they are once the camera has come closer. */
  private place({ y: center, zoom }: Look): void {
    const { cam } = this.game;
    const ui = uiScale();
    const window = [cam.w, cam.h, ui].join();
    if (window === this.placed) return;
    this.placed = window;
    const beside = (cam.w / 2 - (MAP.size / 2 + EDGE) * zoom) / ui - PLATE.apart;
    const onScreen = (v: number) => ((v - center) * zoom * cam.ky + cam.h / 2) / ui;
    const [top, bottom] = [onScreen(-RIM), onScreen(MAP.size + RIM)];
    const big = Math.min(1, (bottom - top - PLATE.between) / 2 / PLATE.high);
    for (const { el, steel, wide, y } of this.teams) {
      const room = beside - PLATE.edge;
      el.style.setProperty('--big', big.toFixed(3));
      el.style.setProperty('--high', `${Math.round(big * PLATE.high)}px`);
      el.style.setProperty('--wide', `${Math.floor(Math.min(wide, room))}px`);
      el.style.setProperty('--beside', `${beside}px`);
      el.classList.toggle('cramped', room < wide);
      // beside its corner, level with the edge of the arena, so that all of them stand in one frame
      el.style.top = `${y < MAP.size / 2 ? top : bottom - el.offsetHeight}px`;
      steel.reset();
    }
  }

  private showProgress(): void {
    const { view, skipWait } = this.game;
    const wait = !view.ready && !skipWait;
    const share = String(wait ? view.progress : 1);
    if (share !== this.el.style.getPropertyValue('--share')) this.el.style.setProperty('--share', share);
    this.el.querySelector('button')!.hidden = !wait || this.seconds < OFFER_SKIP_AFTER;
  }

  private leave(): void {
    // people who asked for less motion are there at once
    if (!screenShake.value) return this.cut();
    const { cam } = this.game;
    this.phase = 'down';
    this.seconds = 0;
    this.from = { x: cam.x, y: cam.y, zoom: cam.zoom };
    this.game.resetCamera();
    this.home = { x: cam.x, y: cam.y, zoom: cam.zoom };
    this.look(this.from);
    this.el.classList.add('leaving');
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
    if (t >= HUD_AT) this.hud.classList.replace('opening', 'arriving');
    const { from, home: to } = this;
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
