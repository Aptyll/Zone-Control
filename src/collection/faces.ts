import { UT } from '../config';
import type { Game } from '../game';
import { TEAM } from '../render/palette';
import { portrait } from '../ui/portraits';
import { pictureIn } from './catalog';
import { frameEl, pictureEl } from './pictures';
import { myPicture } from './store';

/** What a computer player has in place of a profile picture: a soldier in its color. */
export const computerFace = (color: string, px: number): HTMLElement => frameEl(px, portrait(UT.Trooper, color, px));

/** Who plays in this seat of the match on screen: the picture that a person chose, or the soldier of a computer player. */
export function playerFace(game: Game, player: number, px: number): HTMLElement {
  const { online } = game;
  if (player === game.human) return pictureEl(myPicture(), px);
  return online && online.sim.names[player] !== null ? pictureEl(pictureIn(online.looks[player]), px) : computerFace(TEAM[player], px);
}
