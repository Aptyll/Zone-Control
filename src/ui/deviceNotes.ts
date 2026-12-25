import type { Game } from '../game';
import { webglIsSlowOrMissing } from '../render/view';

/** What this machine is missing, in words a player can act on, or null when all is well. */
export function deviceProblem(game: Game): string | null {
  if (matchMedia('(hover: none) and (pointer: coarse)').matches) {
    return '<b>Best on a computer.</b> This game needs a mouse and a keyboard, and does not work with touch yet.';
  }
  if (game.view.name === '2d' && !new URLSearchParams(location.search).has('renderer') && webglIsSlowOrMissing()) {
    return '<b>You are seeing the simple graphics.</b> Your browser is not using your graphics card. Turn on hardware or graphics acceleration in its settings, then restart it.';
  }
  return null;
}

/** A line above the start screen when the player's device will spoil the game. Goes away when closed or when a match starts. */
export function showDeviceNotes(game: Game): void {
  const text = deviceProblem(game);
  if (!text) return;
  const el = document.createElement('div');
  el.id = 'device-note';
  el.innerHTML = `<span>${text}</span><button aria-label="Close">✕</button>`;
  el.querySelector('button')!.addEventListener('click', () => el.remove());
  document.getElementById('overlay')!.append(el); // the overlay is emptied when a match starts
}
