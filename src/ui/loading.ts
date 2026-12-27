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
 * The loading screen: the arena in the dark, with light that runs over its tiles from the rim to the center. Its markup and
 * style are in play.html, so it is on screen before any script has loaded. While a match waits for its models, a tile that is
 * lit stays lit, and the last ones are those in the center.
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
    const at = (tile: HTMLElement) => parseFloat(tile.style.animationDelay);
    this.tiles = [...this.el.querySelectorAll<HTMLElement>('#boot-board i')].sort((a, b) => at(a) - at(b)); // as the light reaches them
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
      this.el.classList.remove('asks');
    }
    if (!wait) return;
    const lit = Math.floor(game.view.progress * this.tiles.length);
    this.tiles.forEach((t, i) => t.classList.toggle('on', i < lit));
    const secs = (performance.now() - this.since) / 1000;
    this.line.textContent = TIPS[Math.floor(secs / TIP_SECONDS) % TIPS.length];
    if (secs > OFFER_SKIP_AFTER && this.button.hidden) {
      this.button.hidden = false;
      this.el.classList.add('asks');
      this.button.textContent = 'Play now with simple graphics';
      this.button.onclick = () => (game.skipWait = true);
    }
  }

  /** The game stopped working. Says so and offers a reload instead of leaving a frozen picture. */
  crash(): void {
    this.crashed = true;
    this.el.className = 'failed';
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
