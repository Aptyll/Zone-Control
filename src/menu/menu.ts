import './menu.css';
import { BRAND } from '../brand';
import type { Game } from '../game';
import { keyFor, keyLabel } from '../settings/keys';
import { soundOn } from '../settings/list';
import type { SettingsScreen } from '../settings/screen';
import { icon } from '../ui/icons';
import './list';
import { hasParts, mountParts, pageOf, tabs } from './pages';

const FIRST = 'home';

/**
 * The frame of the main menu: a top bar with a tab per page, and the page below it. Pages register themselves, see
 * pages.ts and docs/design/menus.md.
 */
export class Menu {
  private readonly el = document.createElement('div');
  private readonly nav: HTMLElement;
  private readonly player: HTMLButtonElement;
  /** The pages that led here. Back returns to the one before the last. */
  private trail: Array<{ id: string; arg: unknown }> = [];
  /** Opened over a match or its end screen. There are no tabs then, and going back closes the menu. */
  private over = false;
  /** The page that chose what is to be seen behind the menu, and what that is: a world, or an act of the studio. */
  private staged = '';
  private behind: unknown = null;
  private stopPage = (): void => {};
  private stopPlayer = (): void => {};

  constructor(private readonly game: Game, private readonly hud: HTMLElement, settings: SettingsScreen) {
    this.el.id = 'menu';
    this.el.classList.toggle('flat', game.view.name !== 'three');
    this.el.hidden = true;
    this.el.innerHTML = `
      <header>
        <button class="menu-logo" data-page="${FIRST}" aria-label="${BRAND.name}">${BRAND.title[0]}<span>${BRAND.title[1]}</span></button>
        <nav></nav>
        <button class="menu-player" data-page="profile"></button>
        <button id="menu-sound" class="icon-btn" aria-label="Sound"></button>
        <button id="menu-settings" class="icon-btn" aria-label="Settings" data-tip="Settings">${icon('settings')}</button>
      </header>
      <div class="menu-title"><button class="menu-back ghost-btn">${icon('back')} Back</button><h2></h2></div>
      <main></main>`;
    this.nav = this.el.querySelector('nav')!;
    this.player = this.el.querySelector('.menu-player')!;
    this.el.querySelector('.menu-back')!.addEventListener('click', () => this.back());
    this.el.querySelector('#menu-settings')!.addEventListener('click', () => (settings.isOpen ? settings.close() : settings.open()));
    const sound = this.el.querySelector<HTMLElement>('#menu-sound')!;
    sound.addEventListener('click', () => game.audio?.toggleMute());
    soundOn.watch((on) => {
      sound.innerHTML = icon(on ? 'sound' : 'muted');
      sound.setAttribute('aria-pressed', String(on));
      sound.dataset.tip = `${on ? 'Sound off' : 'Sound on'} (${keyLabel(keyFor('mute'))})`;
    });
    this.el.querySelector('header')!.addEventListener('click', (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('button[data-page]')?.dataset.page;
      if (!id) return;
      settings.close();
      this.go(id);
    });
    this.el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) game.audio?.click();
    });
    hud.append(this.el);
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  /** The main menu, on its first page. */
  home(): void {
    this.over = false;
    this.go(FIRST);
  }

  /** Opens a page on top of the current one, or of a match when the menu is closed. Back returns there. */
  open(id: string, arg?: unknown): void {
    if (!this.isOpen) {
      this.over = true;
      this.trail = [];
      this.behind = this.game.world; // seen all along
    }
    this.trail.push({ id, arg });
    this.show();
  }

  /** One page back. False when there is nowhere to go. */
  back(): boolean {
    if (!this.isOpen || (this.trail.length < 2 && !this.over)) return false;
    this.trail.pop();
    if (this.trail.length) this.show();
    else this.close();
    return true;
  }

  /** Every frame. */
  update(): void {
    if (this.isOpen) this.el.classList.toggle('bare', !this.over && !this.game.view.ready);
  }

  close(): void {
    if (!this.isOpen) return;
    this.stopPage();
    this.stopPlayer();
    this.stopPage = this.stopPlayer = () => {};
    this.staged = '';
    this.behind = null;
    this.el.hidden = true;
  }

  /** Leaves only the top bar, for the settings: they lie beside the scene behind the menu, so changes can be seen in it. */
  aside(on: boolean): void {
    this.el.classList.toggle('aside', on);
    for (const e of this.el.querySelectorAll<HTMLElement>(':scope > .menu-title, :scope > main')) e.inert = on;
    this.el.querySelector('#menu-settings')!.setAttribute('aria-pressed', String(on));
  }

  /** Draws the marks on the tabs and the player's corner again. */
  refresh(): void {
    if (!this.isOpen) return;
    const now = this.trail[this.trail.length - 1].id;
    // a page without a tab belongs to the tab it was opened from
    const tab = [...this.trail].reverse().find((t) => pageOf(t.id)?.tab !== undefined)?.id;
    this.nav.innerHTML = tabs().map((p) => `<button data-page="${p.id}"${p.id === tab ? ` class="on"${p.id === now ? ' aria-current="page"' : ''}` : ''}>${p.title}${p.news?.() ? '<i aria-label="New"></i>' : ''}</button>`).join('');
    this.stopPlayer();
    this.player.replaceChildren();
    this.player.hidden = !hasParts('player');
    this.stopPlayer = mountParts('player', this.player, { game: this.game, menu: this });
  }

  /** Builds the open page again, after something it shows has changed. */
  redraw(): void {
    if (!this.isOpen) return;
    const main = this.el.querySelector('main')!;
    const at = main.scrollTop;
    this.show(false);
    main.scrollTop = at;
  }

  /** Covers everything, the menu too, with something that draws itself. Returns the function that closes it; Esc does the same. */
  layer(mount: (host: HTMLElement, close: () => void) => void | (() => void)): () => void {
    const host = document.createElement('div');
    host.className = 'menu-layer';
    const behind = [...this.hud.children].filter((e) => e.id !== 'tooltip' && !(e as HTMLElement).inert) as HTMLElement[];
    let stop: void | (() => void);
    const onKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation(); // the game behind it gets no keys
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close();
    };
    const close = () => {
      if (!host.isConnected) return;
      stop?.();
      host.remove();
      window.removeEventListener('keydown', onKey, true);
      for (const e of behind) e.inert = false;
      this.refresh();
    };
    for (const e of behind) e.inert = true;
    window.addEventListener('keydown', onKey, true);
    this.hud.append(host);
    stop = mount(host, close);
    return close;
  }

  /** Switches to a tab. Back leads to the first page from there. */
  go(id: string): void {
    if (!pageOf(id)) return;
    this.trail = id === FIRST ? [{ id, arg: undefined }] : [{ id: FIRST, arg: undefined }, { id, arg: undefined }];
    this.show();
  }

  /** `fresh`: it was not there before, so it comes up softly. */
  private show(fresh = true): void {
    const { id, arg } = this.trail[this.trail.length - 1];
    const page = pageOf(id);
    if (!page) throw new Error(`no menu page called ${id}`);
    this.stopPage();
    this.el.hidden = false;
    this.el.dataset.page = id;
    this.el.classList.toggle('over', this.over);
    this.el.classList.toggle('titled', page.tab === undefined || this.over);
    this.el.querySelector('.menu-title h2')!.textContent = page.title;
    this.el.querySelector<HTMLElement>('#menu-settings')!.dataset.tip = this.over || this.trail.length > 1 ? 'Settings' : 'Settings (Esc)';
    this.refresh();
    if (!this.over && this.staged !== id) {
      this.staged = id;
      this.game.showStage(page.stage?.({ game: this.game, menu: this }));
    }
    const host = document.createElement('div');
    host.className = `menu-page page-${id}${fresh ? ' fresh' : ''}`;
    this.el.querySelector('main')!.replaceChildren(host);
    this.stopPage = page.mount(host, { game: this.game, menu: this, arg }) ?? (() => {});
    if (fresh && this.isBehind !== this.behind) this.cover();
    this.behind = this.isBehind;
  }

  private get isBehind(): unknown {
    return this.game.view.studio?.showing ?? this.game.world;
  }

  /** Something else is to be seen behind the menu from now on: it comes out of the dark. */
  cover(): void {
    this.behind = this.isBehind;
    this.el.animate([{ opacity: 1 }, {}], { duration: 500, easing: 'ease-out', pseudoElement: '::before' });
  }
}
