import { Sfx } from './audio/sfx';
import { Game } from './game';
import { Hud } from './ui/hud';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const minimap = document.getElementById('minimap') as HTMLCanvasElement;
const params = new URLSearchParams(location.search);
const game = new Game(canvas, minimap, {
  difficulty: 'normal',
  mode: params.get('mode') === 'ffa' ? 'ffa' : 'teams',
  seed: params.has('seed') ? Number(params.get('seed')) : undefined,
});
game.audio = new Sfx();
game.hud = new Hud(game, document.getElementById('hud')!);
game.start();
if (params.has('autostart')) {
  game.restart({ difficulty: (params.get('autostart') as 'easy' | 'normal' | 'hard') || 'normal' });
} else {
  game.hud.showStart();
}
(window as unknown as { game: Game }).game = game;
