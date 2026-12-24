import type { Game } from '../game';
import type { CustomRow } from './screen';

/** Rows of the settings screen for things that keep their own value and draw their own control. */
export function customRows(_game: Game): CustomRow[] {
  return [];
}
