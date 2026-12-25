import { BRAND } from '../brand';
import type { Difficulty, Mode } from '../config';
import type { Game } from '../game';
import { startTutorial, tutorialDone } from '../tutorial';
import { markChoice } from '../ui/choice';
import { boardPicture } from './board';
import { addPage, mountParts } from './pages';

export const MODE_TEXT: Record<Mode, [string, string]> = {
  teams: ['Teams', 'You and an AI partner against three pairs'],
  ffa: ['Free for all', 'You alone against three AIs'],
};
export const LEVEL_TEXT: Record<Difficulty, [string, string]> = {
  easy: ['Easy', 'Best for a first match'],
  normal: ['Normal', 'Fair fight, no cheats'],
  hard: ['Hard', 'Sharp and aggressive'],
};

/** What this player chose last time. Somebody who never played starts gently, in teams. */
function lastChoice(): { mode: Mode; difficulty: Difficulty; first: boolean } {
  let mode: string | null = null;
  let level: string | null = null;
  try {
    mode = localStorage.getItem('zc-mode');
    level = localStorage.getItem('zc-difficulty');
  } catch {
    /* storage blocked: start with the defaults */
  }
  return {
    mode: mode && mode in MODE_TEXT ? (mode as Mode) : 'teams',
    difficulty: level && level in LEVEL_TEXT ? (level as Difficulty) : 'easy',
    first: level === null,
  };
}

/** Starts a match against computers, and remembers the choice for the next time. */
export function play(game: Game, mode: Mode, difficulty: Difficulty): void {
  try {
    localStorage.setItem('zc-mode', mode);
    localStorage.setItem('zc-difficulty', difficulty);
  } catch {
    /* ignore */
  }
  game.restart({ mode, difficulty });
}

addPage({
  id: 'home',
  title: 'Play',
  tab: 10,
  mount(host, { game, menu, arg }) {
    const hud = game.hud!;
    const last = lastChoice();
    // `arg` skips the welcome. It can be the mode somebody already picked, on the landing page for example.
    hud.mode = typeof arg === 'string' && arg in MODE_TEXT ? (arg as Mode) : last.mode;
    hud.difficulty = last.difficulty;
    const title = `<h1>${BRAND.title[0]}<span>${BRAND.title[1]}</span></h1><p class="tag">${BRAND.tagline}</p>`;

    const welcome = () => {
      host.innerHTML = `<div class="home-main">${title}
        <button id="tut-btn" class="big-btn">Start tutorial</button>
        <p class="home-note"><b>New here?</b> Learn by playing a short guided match. It takes about 3 minutes.</p>
        <button id="skip-btn" class="ghost-btn">Skip it and choose a match</button></div>`;
      host.querySelector('#tut-btn')!.addEventListener('click', () => startTutorial(game));
      host.querySelector('#skip-btn')!.addEventListener('click', () => menu.open('home', 'choose'));
    };

    let stop = () => {};
    const choose = () => {
      host.innerHTML = `<div class="home-main">${title}
        <h3 id="mode-label">Mode</h3>
        <div class="picks modes" role="radiogroup" aria-labelledby="mode-label">${(Object.keys(MODE_TEXT) as Mode[]).map((m) =>
          `<button role="radio" data-m="${m}">${boardPicture(m)}<span><b>${MODE_TEXT[m][0]}</b>${MODE_TEXT[m][1]}</span></button>`).join('')}</div>
        <h3 id="level-label">Opponents</h3>
        <div class="picks levels" role="radiogroup" aria-labelledby="level-label">${(Object.keys(LEVEL_TEXT) as Difficulty[]).map((d) =>
          `<button role="radio" data-d="${d}"><span><b>${LEVEL_TEXT[d][0]}</b>${LEVEL_TEXT[d][1]}</span></button>`).join('')}</div>
        <div class="home-go"><button id="start-btn" class="big-btn">Play</button>${hud.lobby.entry()}</div>
        ${tutorialDone() ? '' : '<p class="home-note">Not sure how it works? <button id="tut-btn" class="link-btn">Play the 3 minute tutorial</button></p>'}</div>
        <div class="home-side"></div>`;
      const mark = () => host.querySelectorAll<HTMLElement>('.picks button').forEach((b) => markChoice(b, b.dataset.m === hud.mode || b.dataset.d === hud.difficulty));
      host.querySelectorAll<HTMLElement>('.picks button').forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.m) hud.mode = b.dataset.m as Mode;
        else hud.difficulty = b.dataset.d as Difficulty;
        mark();
      }));
      mark();
      host.querySelector('#start-btn')!.addEventListener('click', () => play(game, hud.mode, hud.difficulty));
      host.querySelector('#tut-btn')?.addEventListener('click', () => startTutorial(game));
      hud.lobby.bindEntry();
      if (!last.first || tutorialDone()) stop = mountParts('home', host.querySelector('.home-side')!, { game, menu });
    };

    if (last.first && !tutorialDone() && !arg) welcome();
    else choose();
    return () => stop();
  },
});
