import { Sfx } from './audio/sfx';
import { Game } from './game';
import { showBench } from './perf/bench';
import { Hud } from './ui/hud';
import { PerfPanel } from './ui/perfPanel';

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
new PerfPanel(game);
game.start();
if (params.has('bench')) {
  showBench(game);
} else if (params.has('autostart')) {
  game.restart({ difficulty: (params.get('autostart') as 'easy' | 'normal' | 'hard') || 'normal' });
} else if (!game.hud.lobby.openInvite()) {
  game.hud.showStart();
}
(window as unknown as { game: Game }).game = game;
