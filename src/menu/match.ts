import './match.css';
import { TRADE } from '../config';
import type { Game } from '../game';
import { canFullscreen, isFullscreen, setFullscreen } from '../settings/fullscreen';
import { tips } from '../settings/list';
import { uiScale } from '../settings/uiScale';
import { startTutorial, tutorialRuns } from '../tutorial';
import { escapeHtml, fmtTime } from '../ui/format';
import type { SteelName } from '../ui/icons';
import { afterMoving, text } from '../ui/parts';
import { Steel } from '../ui/steel';
import { LEVEL_TEXT, MODE_TEXT } from './home';
import { mountControls, type Selected } from './controls';

type View = 'menu' | 'controls' | 'restart' | 'leave';

/**
 * The menu over a match. Esc opens it, so nothing has to sit on the screen for it. The match stands still behind it,
 * except online, where nobody can stop the clock for everyone else. The game opens and closes it: see Hud.onPause.
 */
export class MatchMenu {
  private readonly el = document.createElement('div');
  private view: View | null = null;
  /** The controls were opened straight from the match, so closing them leads back there. */
  private direct = false;
  /** Ends the picture of the controls. */
  private stop = () => {};
  /** Around the parts of what is open. */
  private steel: Steel | null = null;

  constructor(private readonly game: Game, hud: HTMLElement, private readonly showTipsAgain: () => void) {
    this.el.id = 'match-menu';
    this.el.hidden = this.el.inert = true;
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-do]');
      if (b?.getAttribute('aria-disabled') === 'true') return;
      if (b) this.press(b.dataset.do!);
      // a paused match goes on only when asked to: a click that brings the window back must not start it
      else if (e.target === this.el && this.game.online) this.leaveMenu();
    });
    this.el.addEventListener('keydown', (e) => this.step(e));
    document.addEventListener('fullscreenchange', () => this.isOpen && this.show(this.view!));
    window.addEventListener('resize', () => this.resize());
    hud.append(this.el);
  }

  get isOpen(): boolean {
    return this.view !== null;
  }

  open(): void {
    this.direct = false;
    this.el.classList.remove('keys');
    this.show('menu');
    this.game.hud?.hint('menu');
  }

  close(): void {
    this.view = null;
    this.steel = null;
    this.stop();
    // it can still be seen for a moment (match.css), but no click and no key reaches it any more
    this.el.hidden = this.el.inert = true;
    afterMoving(this.el, () => this.isOpen || this.el.replaceChildren());
    this.game.hud?.redraw();
  }

  /** The list of controls, from anywhere in a match. Closes it when it is open. */
  toggleControls(): void {
    if (this.view === 'controls') return this.goBack();
    const direct = !this.isOpen;
    if (direct) this.game.togglePause();
    this.direct = direct;
    this.show('controls');
  }

  /** One step back. False when the menu itself is all that is open, or nothing is. */
  back(): boolean {
    if (!this.isOpen || this.view === 'menu') return false;
    this.goBack();
    return true;
  }

  /** Something it shows was switched, here or somewhere else. */
  refresh(): void {
    if (this.view === 'menu') this.show('menu');
  }

  /** The size of the window changed. */
  resize(): void {
    this.place();
    this.steel?.reset();
  }

  /** The last thing in every frame. */
  frame(): void {
    this.steel?.frame();
  }

  /** What both partners have, for the row that sends minerals. Online that changes while the menu is open, so the row stays in its place. */
  update(): void {
    const send = this.el.querySelector<HTMLElement>('[data-do="send"]');
    if (!send) return;
    const { game } = this;
    const { players } = game.world;
    const [mine, to] = [players[game.human].minerals, game.tradePartner];
    send.setAttribute('aria-disabled', String(to < 0 || mine < TRADE.step));
    if (to >= 0) text(send.querySelector('small'), `You have ${mine}, your partner ${players[to].minerals}`);
  }

  private goBack(): void {
    if (this.view === 'controls' && this.direct) this.leaveMenu();
    else this.show('menu');
  }

  private leaveMenu(): void {
    this.game.togglePause();
  }

  private show(view: View): void {
    const { game } = this;
    const again = view === this.view;
    const at = again ? (document.activeElement as HTMLElement | null)?.dataset.do : undefined;
    this.view = view;
    this.stop();
    this.stop = () => {};
    this.el.classList.toggle('live', !!game.online);
    this.el.hidden = this.el.inert = false;
    // when only its words changed, the card stays, so nothing comes in again
    if (!again) this.el.innerHTML = `<div class="match-card ${view}" role="dialog" aria-modal="true" aria-label="Menu"></div>`;
    const card = this.el.firstElementChild as HTMLElement;
    card.innerHTML = this.body(view);
    game.hud!.fillIcons(card);
    this.update();
    if (view === 'controls') this.stop = mountControls(this.el.querySelector('.match-keys')!, this.selected(), () => this.steel?.look());
    this.place();
    this.steel = new Steel(card, 'middle', '.slab:not(.kb-cap)', 0);
    (this.el.querySelector<HTMLElement>(`[data-do="${at}"]`) ?? this.el.querySelector<HTMLElement>('[data-do="back"]'))?.focus({ preventScroll: true });
    game.hud!.redraw(); // the console comes back after the controls
  }

  /** In the middle of what the console leaves free, if there is room, and on whole pixels of the screen, or its lines are blurred. */
  private place(): void {
    const card = this.el.firstElementChild as HTMLElement | null;
    if (!card) return;
    card.style.translate = '';
    const { left, top, height } = card.getBoundingClientRect();
    const free = window.innerHeight - this.game.cam.covered - height;
    const y = this.view === 'controls' || free < 0 ? top : free / 2;
    const to = (from: number, v: number) => `${(Math.round(v * devicePixelRatio) / devicePixelRatio - from) / uiScale()}px`;
    card.style.translate = `${to(left, left)} ${to(top, y)}`;
  }

  /** What the player has selected, for the controls that go with it. */
  private selected(): Selected {
    const { game } = this;
    if (game.hud?.upgradesOpen) return 'upgrades';
    if (game.selStructs.size) return 'bunkers';
    return game.selection.size > 0 && game.selectedBuilders().length === game.selection.size ? 'builder' : 'army';
  }

  private body(view: View): string {
    const { game } = this;
    const { world, online } = game;
    if (view === 'controls') {
      return `<div class="match-keys"></div>
        <div class="match-ask"><button data-do="back" class="slab words main">${this.direct ? 'Back to the match' : 'Back'}</button>
        <button data-do="hotkeys" class="slab words">Change keys</button>
        <button data-do="tips" class="slab words">${tips.value ? 'Show all tips again' : 'Turn tips on'}</button></div>`;
    }
    const row = (id: string, sign: SteelName | 'minerals', label: string, extra = '') =>
      `<button data-do="${id}" class="slab words match-row">${sign === 'minerals' ? '<span class="gem"></span>' : `<span class="ico" data-icon="${sign}" data-steel="26"></span>`}<span>${label}</span>${extra}</button>`;
    const head = (title: string, words: string) => `<header class="slab flat"><h2>${title}</h2><p>${words}</p></header>`;
    const main = (label: string) => `<button data-do="back" class="slab words main">${label}</button>`;
    if (view === 'leave' || view === 'restart') {
      const [title, words, yes] = view === 'restart' ? ['Start over?', 'This match ends and a new one begins.', 'Start over']
        : ['Leave this match?', online ? game.hud!.lobby.leaveNote() : 'The match ends here, neither won nor lost.', 'Leave'];
      return `${head(title, words)}<div class="match-ask"><button data-do="${view}-now" class="slab words"><span class="ico" data-icon="${view === 'restart' ? 'again' : 'leave'}" data-steel="26" data-red></span>${yes}</button><button data-do="back" class="slab words"><kbd>Esc</kbd>Keep playing</button></div>`;
    }
    const time = `<span class="match-time">${fmtTime(world.time)}</span>`;
    const muted = !!game.audio?.muted;
    const state = (on: boolean) => `<i>${on ? 'On' : 'Off'}</i>`;
    const quick = `<div class="match-quick">${row('sound', muted ? 'muted' : 'sound', 'Sound', state(!muted))}${
      canFullscreen() ? row('fullscreen', 'fullscreen', 'Fullscreen', state(isFullscreen())) : ''}</div>`;
    // over a replay there is less to choose
    if (game.replay) {
      return `${head('Replay', MODE_TEXT[world.mode][0] + time)}${main('Keep watching')}
        <div class="match-rows">${row('settings', 'settings', 'Settings')}${row('leave', 'leave', 'Leave the replay')}</div>${quick}`;
    }
    const partner = (id: number) => escapeHtml(game.playerName(id));
    const lesson = tutorialRuns(game);
    const now = lesson ? 'Tutorial' : `${MODE_TEXT[world.mode][0]}${online ? '' : `, ${LEVEL_TEXT[game.options.difficulty][0]}`}`;
    return `${head(online ? 'Menu' : 'Paused', (online ? 'The match keeps running' : now) + time)}${main(online ? 'Back to the match' : 'Resume')}
      <div class="match-rows">
        ${row('settings', 'settings', 'Settings')}
        ${row('controls', 'keys', 'Controls', '<i><kbd>F1</kbd></i>')}
        ${game.tradePartner < 0 ? '' : row('send', 'minerals', `Send ${TRADE.step} minerals to ${partner(game.tradePartner)}<small></small>`)}
        ${game.sharePartner < 0 ? '' : row('share', 'capacity', `Share control with ${partner(game.sharePartner)}`, state(world.players[game.human].sharing))}
        ${online ? '' : row('restart', 'again', lesson ? 'Start the tutorial again' : 'Start over')}
        ${row('leave', 'leave', lesson ? 'Leave the tutorial' : 'Leave match')}
      </div>${quick}`;
  }

  private press(what: string): void {
    const { game } = this;
    const hud = game.hud!;
    game.audio?.click();
    const { atStake } = game;
    switch (what) {
      case 'back': return this.view === 'menu' ? this.leaveMenu() : this.goBack();
      case 'settings': return hud.settings.open();
      case 'hotkeys': return hud.settings.open('keys');
      case 'controls': return this.toggleControls();
      case 'send':
        game.sendMinerals();
        return this.update();
      case 'share': return game.toggleSharing();
      case 'sound': return hud.toggleMute();
      case 'fullscreen': return void setFullscreen(!isFullscreen());
      case 'tips':
        this.showTipsAgain();
        return this.leaveMenu();
      case 'restart': return atStake ? this.show('restart') : this.restart();
      case 'restart-now': return this.restart();
      case 'leave': return atStake || game.online ? this.show('leave') : this.leave();
      case 'leave-now': return this.leave();
    }
  }

  private restart(): void {
    if (tutorialRuns(this.game)) startTutorial(this.game);
    else this.game.restart({});
  }

  private leave(): void {
    if (this.game.replay) this.game.hud!.leaveReplay();
    else if (this.game.online) this.game.hud!.lobby.leave();
    else this.game.hud!.showStart();
  }

  /** Tab and the arrow keys walk through the buttons, and never on to the match behind them. */
  private step(e: KeyboardEvent): void {
    const by = e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey) ? 1 : e.key === 'ArrowUp' || e.key === 'Tab' ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    this.el.classList.add('keys'); // from here on it shows which button is next
    const all = [...this.el.querySelectorAll<HTMLElement>('button')];
    all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length]?.focus();
  }
}
