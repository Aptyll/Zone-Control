import '@fontsource/rajdhani/latin-500.css';
import '@fontsource/rajdhani/latin-600.css';
import '@fontsource/rajdhani/latin-700.css';
import '@fontsource/orbitron/latin-600.css';
import '@fontsource/orbitron/latin-800.css';
import './style.css';
import { Sfx } from './audio/sfx';
import { onCollectionChange, startCollection } from './collection';
import { Game } from './game';
import { Intro } from './menu/intro';
import { showBench } from './perf/bench';
import { startMilestones } from './profile/reached';
import { MatchRecorder } from './profile/recorder';
import { watchErrors } from './report';
import { watchLayout } from './settings/layout';
import { startTutorial } from './tutorial';
import { deviceProblem, showDeviceNotes } from './ui/deviceNotes';
import { Hud } from './ui/hud';
import { LoadingScreen } from './ui/loading';
import { PerfPanel } from './ui/perfPanel';
import { startPointer } from './ui/pointer';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const minimap = document.getElementById('minimap') as HTMLCanvasElement;
const params = new URLSearchParams(location.search);
const loading = new LoadingScreen();
startPointer();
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
const hud = document.getElementById('hud')!;
game.hud = new Hud(game, hud);
game.intro = new Intro(game, hud);
new PerfPanel(game);
game.loading = loading;
startMilestones();
startCollection();
game.dress();
onCollectionChange(() => game!.dress());
game.start();
watchLayout();
// The landing page's buttons for someone new: straight into the tutorial, or on to choosing a match. Reloading later opens the menu.
const asked = ['tutorial', 'choose'].find((p) => params.has(p));
const wanted = params.get('choose') || 'choose';
if (asked) {
  params.delete(asked);
  history.replaceState(null, '', location.pathname + (params.toString() && `?${params}`));
}
if (params.has('bench')) {
  showBench(game);
} else if (params.has('autostart')) {
  game.restart({ difficulty: (params.get('autostart') as 'easy' | 'normal' | 'hard') || 'normal' });
} else if (asked === 'tutorial' && !deviceProblem(game)) {
  startTutorial(game);
} else if (!game.hud.lobby.openInvite()) {
  game.hud.showStart();
  if (asked === 'choose') game.hud.menu.open('home', wanted);
  showDeviceNotes(game);
}
(window as unknown as { game: Game }).game = game;

// The start screen waits a moment for its fonts, so the title does not change shape in front of the player.
const FONT_WAIT_MS = 1500;
void Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, FONT_WAIT_MS))]).then(() => loading.booted());
