import type { Game } from '../game';
import { lastReport } from '../report';

/** Seconds before a slow download may be skipped. The match then starts with simple shapes, which turn into the models later. */
const OFFER_SKIP_AFTER = 10;
const TIPS = [
  'Bunkers make soldiers for free, forever.',
  'The closer a bunker is to the center, the stronger its soldiers.',
  'Kills pay minerals. Spend them on bunkers and upgrades.',
  'Lose every bunker and you are out.',
];
const TIP_SECONDS = 4;

/**
 * The loading screen. Its markup and style are in play.html, so it is on screen before any script has loaded.
 * The board in it fills from the outer ring to the center as the unit models arrive.
 */
export class LoadingScreen {
  private el = document.getElementById('boot')!;
  private tiles: HTMLElement[];
  private line = document.getElementById('boot-line')!;
  private button = document.getElementById('boot-btn') as HTMLButtonElement;
  private since = 0;
  private booting = true;
  private crashed = false;

  constructor() {
    const ring = (i: number) => Math.min(i % 8, 7 - (i % 8), i >> 3, 7 - (i >> 3));
    this.tiles = [...this.el.querySelectorAll<HTMLElement>('#boot-board i')]
      .map((el, i) => ({ el, i }))
      .filter(({ el }) => !el.hidden)
      .sort((a, b) => ring(a.i) - ring(b.i) || a.i - b.i)
      .map(({ el }) => el);
  }

  /** The start screen is up: fade the first screen out. */
  booted(): void {
    this.booting = false;
    this.el.classList.add('gone');
  }

  /** Called every frame. Covers a match that starts without an opening (intro.ts) until the models it needs are here. */
  update(game: Game): void {
    if (this.booting || this.crashed) return;
    const wait = game.waiting && !game.intro?.on;
    if (wait === this.el.classList.contains('gone')) {
      this.el.classList.toggle('gone', !wait);
      this.el.classList.toggle('counting', wait);
      this.since = performance.now();
      this.button.hidden = true;
    }
    if (!wait) return;
    const lit = Math.floor(game.view.progress * this.tiles.length);
    this.tiles.forEach((t, i) => t.classList.toggle('on', i < lit));
    const secs = (performance.now() - this.since) / 1000;
    this.line.textContent = TIPS[Math.floor(secs / TIP_SECONDS) % TIPS.length];
    if (secs > OFFER_SKIP_AFTER && this.button.hidden) {
      this.button.hidden = false;
      this.button.textContent = 'Play now with simple graphics';
      this.button.onclick = () => (game.skipWait = true);
    }
  }

  /** The game stopped working. Says so and offers a reload instead of leaving a frozen picture. */
  crash(): void {
    this.crashed = true;
    this.el.classList.remove('gone', 'counting');
    this.line.textContent = 'Something broke and the match cannot go on. Sorry!';
    this.button.hidden = false;
    this.button.textContent = 'Reload the game';
    this.button.onclick = () => location.reload();
    const copy = this.button.cloneNode() as HTMLButtonElement;
    copy.id = 'boot-copy';
    copy.textContent = 'Copy the error to send us';
    copy.onclick = () =>
      void navigator.clipboard.writeText(lastReport()).then(
        () => (copy.textContent = 'Copied'),
        () => (copy.textContent = 'Could not copy'),
      );
    this.button.after(copy);
  }
}
