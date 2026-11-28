import { Game } from './game';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const minimap = document.getElementById('minimap') as HTMLCanvasElement;
const game = new Game(canvas, minimap);
game.start();
(window as unknown as { game: Game }).game = game;
