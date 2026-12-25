import '@fontsource/rajdhani/latin-500.css';
import '@fontsource/rajdhani/latin-600.css';
import '@fontsource/rajdhani/latin-700.css';
import '@fontsource/orbitron/latin-600.css';
import '@fontsource/orbitron/latin-800.css';
import './style.css';
import { Sfx } from './audio/sfx';
import { startCollection } from './collection';
import { Game } from './game';
import { showBench } from './perf/bench';
import { MatchRecorder } from './profile/recorder';
import { watchErrors } from './report';
import { startTutorial } from './tutorial';
import { deviceProblem, showDeviceNotes } from './ui/deviceNotes';
import { Hud } from './ui/hud';
import { LoadingScreen } from './ui/loading';
import { PerfPanel } from './ui/perfPanel';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const minimap = document.getElementById('minimap') as HTMLCanvasElement;
const params = new URLSearchParams(location.search);
const loading = new LoadingScreen();
let game: Game | null = null;
watchErrors(() => (game ? { renderer: game.view.name, mode: game.options.mode, playing: game.playing, matchSeconds: Math.round(game.world.time) } : { starting: true }));

game = new Game(canvas, minimap, {
  difficulty: 'normal',
  mode: params.get('mode') === 'ffa' ? 'ffa' : 'teams',
  fixedCorners: params.has('autostart') || params.has('bench'),
  seed: params.has('seed') ? Number(params.get('seed')) : undefined,
});
game.audio = new Sfx();
game.recorder = new MatchRecorder(game);
game.hud = new Hud(game, document.getElementById('hud')!);
new PerfPanel(game);
game.loading = loading;
startCollection();
game.start();
// The landing page's button for someone new goes straight into the tutorial. Reloading the page later opens the menu.
const straightIn = params.has('tutorial');
if (straightIn) {
  params.delete('tutorial');
  history.replaceState(null, '', location.pathname + (params.toString() && `?${params}`));
}
if (params.has('bench')) {
  showBench(game);
} else if (params.has('autostart')) {
  game.restart({ difficulty: (params.get('autostart') as 'easy' | 'normal' | 'hard') || 'normal' });
} else if (straightIn && !deviceProblem(game)) {
  startTutorial(game);
} else if (!game.hud.lobby.openInvite()) {
  game.hud.showStart();
  showDeviceNotes(game);
}
(window as unknown as { game: Game }).game = game;

// The start screen waits a moment for its fonts, so the title does not change shape in front of the player.
const FONT_WAIT_MS = 1500;
void Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, FONT_WAIT_MS))]).then(() => loading.booted());
