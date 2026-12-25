import { MODES, QUEUE } from '../config';
import type { Game } from '../game';
import { QueueClient, type QueueProblem, type Waiting } from '../match/client';
import { isListedName, randomName } from '../match/names';
import { playerLook } from '../render/palette';
import type { Hud } from './hud';

const PROBLEMS: Record<QueueProblem, { title: string; text: string }> = {
  full: { title: 'Very busy right now', text: 'More people are waiting than we can handle. Try again in a minute.' },
  taken: { title: 'Open in another tab', text: 'You are looking for a match in another tab, so this one has stopped.' },
  unreachable: { title: 'No connection', text: 'We cannot reach the match server. Check your internet and try again.' },
};

/** Quick match with strangers: the waiting screen, and what happens around it. Lobby shows the match itself. */
export class QuickPlay {
  readonly queue = new QueueClient();
  private name = '';
  private screen: HTMLElement | null = null;

  /** `join` enters the match that was found, `back` shows the start screen. */
  constructor(private readonly game: Game, private readonly hud: Hud, private readonly join: (code: string, token: string) => void, private readonly back: () => void) {
    this.queue.onWaiting = (w) => this.show(w);
    this.queue.onMatch = (code, token) => {
      if (!this.screen) return;
      this.screen = null;
      this.join(code, token);
    };
    this.queue.onProblem = (why) => {
      if (this.screen) this.problem(why);
    };
  }

  /** `left`: the code of a match this person just walked out of. */
  start(left?: string): void {
    this.name = this.keepName(stored());
    const { teamSize } = MODES[QUEUE.mode];
    const { colors } = playerLook(QUEUE.mode);
    const teams = Array.from({ length: colors.length / teamSize }, (_, t) =>
      `<div class="pair">${Array.from({ length: teamSize }, (_, k) => `<i style="--c:${colors[t * teamSize + k]}"></i>`).join('')}</div>`).join('');
    this.hud.tint(colors[0]);
    const o = this.screen = this.hud.screen(`
      <div class="screen-card online quick">
        <h2>Finding a match</h2>
        <div class="pairs-row" aria-hidden="true">${teams}</div>
        <p id="quick-count" class="tag" role="status">Connecting...</p>
        <div class="wait-bar"><span></span></div>
        <p id="quick-left">&nbsp;</p>
        <p class="play-as">You play as <b></b><button id="quick-name" class="link-btn">New name</button></p>
        <div class="screen-actions"><button id="quick-now" class="big-btn" disabled>Start now</button><button id="quick-cancel" class="ghost-btn">Cancel</button></div>
        <p class="small muted">Computers fill the empty seats until more people come.</p>
      </div>`);
    const name = o.querySelector('.play-as b')!;
    name.textContent = this.name;
    o.querySelector('#quick-name')!.addEventListener('click', () => {
      this.game.audio?.click();
      name.textContent = this.name = this.keepName(null);
      this.queue.find(this.name, left);
    });
    o.querySelector('#quick-now')!.addEventListener('click', () => {
      this.game.audio?.click();
      this.queue.startNow();
    });
    o.querySelector('#quick-cancel')!.addEventListener('click', () => this.cancel());
    this.queue.find(this.name, left);
  }

  private keepName(name: string | null): string {
    let next = name;
    while (next === null || next === this.name && name === null) next = randomName(Math.random);
    try {
      localStorage.setItem('zc-quick-name', next);
    } catch {
      /* a private window: a new name next time */
    }
    return next;
  }

  private show(w: Waiting): void {
    const o = this.screen;
    if (!o) return;
    const others = w.waiting - 1;
    const playing = w.playing ? `, ${w.playing} playing` : '';
    o.querySelector('#quick-count')!.textContent = others > 0 ? `${w.waiting} people waiting${playing}` : `You are the first one waiting${playing}`;
    const left = Math.ceil(w.left);
    o.querySelector('#quick-left')!.innerHTML = left > 0 ? `Starts in <b>${left}</b> second${left === 1 ? '' : 's'} at the latest` : 'Starting...';
    o.querySelector<HTMLElement>('.wait-bar span')!.style.width = `${100 * Math.min(1, 1 - (w.left - 1) / QUEUE.maxWait)}%`;
    o.querySelectorAll('.pair i').forEach((dot, i) => dot.classList.toggle('here', i < w.waiting));
    o.querySelector<HTMLButtonElement>('#quick-now')!.disabled = false;
  }

  private cancel(): void {
    this.game.audio?.click();
    this.screen = null;
    this.queue.cancel();
    this.back();
  }

  private problem(why: QueueProblem): void {
    const p = PROBLEMS[why];
    const o = this.screen = this.hud.screen(`
      <div class="screen-card online"><h2>${p.title}</h2><p class="tag">${p.text}</p>
        <div class="screen-actions"><button id="quick-again" class="big-btn">Try again</button><button id="quick-cancel" class="ghost-btn">Back to the start screen</button></div>
      </div>`);
    o.querySelector('#quick-again')!.addEventListener('click', () => {
      this.game.audio?.click();
      this.start();
    });
    o.querySelector('#quick-cancel')!.addEventListener('click', () => this.cancel());
  }
}

/** The name this browser rolled earlier. */
function stored(): string | null {
  try {
    const name = localStorage.getItem('zc-quick-name');
    return name && isListedName(name) ? name : null;
  } catch {
    return null;
  }
}
