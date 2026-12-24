/// <reference types="vite/client" />
import './tutorial.css';
import { lessonKey } from '../settings/keys';
import type { TutorialDirector } from './director';

const MOUSE_PATH = {
  left: 'M8 1.75A6.25 6.25 0 0 0 1.75 8V9.5H8Z',
  right: 'M8 1.75A6.25 6.25 0 0 1 14.25 8V9.5H8Z',
};

function mouseIcon(side: 'left' | 'right'): string {
  return `<span class="tut-mouse" title="${side === 'left' ? 'Left' : 'Right'} mouse button"><svg viewBox="0 0 16 22" aria-hidden="true">
    <path class="hot" d="${MOUSE_PATH[side]}"/>
    <rect x="1.75" y="1.75" width="12.5" height="18.5" rx="6.25"/><path d="M8 1.75V9.5M1.75 9.5H14.25"/></svg></span>`;
}

/** Turns step text tokens into keycaps and mouse pictures: {1} {A} {LMB} {RMB}. */
export function renderTokens(text: string): string {
  return text.replace(/\{([A-Z0-9]+)\}/g, (_m, k: string) => {
    if (k === 'LMB') return mouseIcon('left');
    if (k === 'RMB') return mouseIcon('right');
    return `<kbd class="tut-key">${lessonKey(k)}</kbd>`;
  });
}

export interface TutorialUiCallbacks {
  onSkip(): void;
  onExit(): void;
  onPlay(): void;
}

/** The step prompt at the top of the screen, HUD highlights, and the completion card. */
export class TutorialUi {
  private root: HTMLElement;
  private card: HTMLElement;
  private dots: HTMLElement;
  private count: HTMLElement;
  private text: HTMLElement;
  private tasks: HTMLElement;
  private nudge: HTMLElement;
  private lastKey = '';
  private glowing: Element[] = [];
  private completeShown = false;

  constructor(host: HTMLElement, private cb: TutorialUiCallbacks) {
    this.root = document.createElement('div');
    this.root.id = 'tut-root';
    this.root.innerHTML = `
      <div class="tut-card" role="status" aria-live="polite">
        <div class="tut-head">
          <span class="tut-badge">Training</span>
          <div class="tut-dots"></div>
          <span class="tut-count"></span>
          <span class="tut-spacer"></span>
          <button class="tut-link tut-skip" type="button">Skip step</button>
          <button class="tut-link tut-exit" type="button">Exit</button>
        </div>
        <div class="tut-text"></div>
        <div class="tut-tasks"></div>
        <div class="tut-nudge"></div>
      </div>`;
    host.appendChild(this.root);
    document.body.classList.add('tut-active');
    this.card = this.root.querySelector('.tut-card')!;
    this.dots = this.root.querySelector('.tut-dots')!;
    this.count = this.root.querySelector('.tut-count')!;
    this.text = this.root.querySelector('.tut-text')!;
    this.tasks = this.root.querySelector('.tut-tasks')!;
    this.nudge = this.root.querySelector('.tut-nudge')!;
    this.root.querySelector('.tut-skip')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.cb.onSkip();
    });
    this.root.querySelector('.tut-exit')!.addEventListener('click', () => this.cb.onExit());
  }

  render(d: TutorialDirector): void {
    if (d.phase === 'complete') {
      this.setGlow([]);
      if (!this.completeShown) this.showComplete(d);
      return;
    }
    const tasks = d.tasks();
    const nudge = d.nudge();
    const body = d.phase === 'success' ? d.successText : d.prompt();
    const key = `${d.index}|${d.phase}|${body}|${tasks.map((t) => +t.done).join('')}|${nudge ?? ''}`;
    if (key !== this.lastKey) {
      const newStep = !this.lastKey.startsWith(`${d.index}|`);
      this.lastKey = key;
      this.count.textContent = `${d.stepNumber} / ${d.steps.length}`;
      this.dots.innerHTML = d.steps.map((_s, i) =>
        `<i class="${i < d.index || (i === d.index && d.phase === 'success') ? 'done' : i === d.index ? 'now' : ''}"></i>`).join('');
      this.text.innerHTML = (d.phase === 'success' ? '<span class="tut-check">✓</span>' : '') + renderTokens(body);
      this.tasks.innerHTML = tasks.map((t) => `<span class="tut-task ${t.done ? 'done' : ''}"><i></i>${renderTokens(t.label)}</span>`).join('');
      this.tasks.classList.toggle('hidden', !tasks.length);
      this.nudge.innerHTML = nudge ? renderTokens(nudge) : '';
      this.nudge.classList.toggle('hidden', !nudge);
      this.card.classList.toggle('success', d.phase === 'success');
      if (newStep) {
        this.card.classList.remove('pop');
        void this.card.offsetWidth;
        this.card.classList.add('pop');
      }
    }
    const sel = d.phase === 'active' ? d.anchors().filter((a) => a.kind === 'hud').map((a) => (a as { selector: string }).selector) : [];
    this.setGlow(sel);
  }

  private setGlow(selectors: string[]): void {
    const els: Element[] = [];
    for (const s of selectors) document.querySelectorAll(s).forEach((e) => els.push(e));
    for (const e of this.glowing) if (!els.includes(e)) e.classList.remove('tut-glow');
    for (const e of els) e.classList.add('tut-glow');
    this.glowing = els;
  }

  private showComplete(d: TutorialDirector): void {
    this.completeShown = true;
    this.card.classList.add('hidden');
    const skipped = d.log.filter((l) => l.skipped).length;
    const wrap = document.createElement('div');
    wrap.className = 'tut-complete';
    wrap.innerHTML = `
      <div class="tut-complete-card">
        <div class="tut-badge">Training complete</div>
        <h2>You're ready, commander.</h2>
        <ul class="tut-recap">
          <li>${renderTokens('{1}')} army, ${renderTokens('{RMB}')} move, ${renderTokens('{A}')} + ${renderTokens('{LMB}')} attack-move</li>
          <li>${renderTokens('{2}')} bunkers and rally, ${renderTokens('{3}')} builder, ${renderTokens('{4}')} upgrades</li>
          <li>Camera: screen edges, arrow keys, or the minimap</li>
          <li>The floor symbol shows who a bunker makes. Closer to the center is stronger.</li>
          <li>Destroy every enemy bunker to win. A partner fights on your side.</li>
        </ul>
        ${skipped ? `<p class="tut-muted">You skipped ${skipped} step${skipped > 1 ? 's' : ''}. You can replay the tutorial from the start screen.</p>` : ''}
        <div class="tut-actions">
          <button class="tut-btn primary" type="button" data-act="play">Play a real match</button>
          <button class="tut-btn" type="button" data-act="menu">Main menu</button>
        </div>
        <p class="tut-muted">Your first match starts on Easy. Press <kbd class="tut-key">F1</kbd> in game to see every control.</p>
      </div>`;
    wrap.querySelector('[data-act="play"]')!.addEventListener('click', () => this.cb.onPlay());
    wrap.querySelector('[data-act="menu"]')!.addEventListener('click', () => this.cb.onExit());
    this.root.appendChild(wrap);
  }

  dispose(): void {
    this.setGlow([]);
    this.root.remove();
    document.body.classList.remove('tut-active');
  }
}
