/// <reference types="vite/client" />
import './tutorial.css';
import { keyFor, lessonAction, lessonKey } from '../settings/keys';
import type { TutorialDirector } from './director';
import { CHAPTERS } from './steps';
import { RING_SPAWN, UNIT_STATS } from '../config';
import type { EndCard } from '../menu/end';
import { medal } from '../profile/medals';
import { findMilestone } from '../profile/milestones';
import { fmtTime } from '../ui/format';
import { icon, type IconName } from '../ui/icons';

const MOUSE_PATH = {
  left: 'M8 1.75A6.25 6.25 0 0 0 1.75 8V9.5H8Z',
  right: 'M8 1.75A6.25 6.25 0 0 1 14.25 8V9.5H8Z',
};

function mouseIcon(side: 'left' | 'right'): string {
  return `<span class="tut-mouse" title="${side === 'left' ? 'Left' : 'Right'} mouse button"><svg viewBox="0 0 16 22" aria-hidden="true">
    <path class="hot" d="${MOUSE_PATH[side]}"/>
    <rect x="1.75" y="1.75" width="12.5" height="18.5" rx="6.25"/><path d="M8 1.75V9.5M1.75 9.5H14.25"/></svg></span>`;
}

/** Turns step text tokens into keycaps and mouse pictures: {1} {A} {Alt} {LMB} {RMB}. */
export function renderTokens(text: string): string {
  return text.replace(/\{(\w+)\}/g, (_m, k: string) => {
    if (k === 'LMB') return mouseIcon('left');
    if (k === 'RMB') return mouseIcon('right');
    const action = lessonAction(k);
    return `<kbd class="tut-key"${action ? ` data-action="${action}"` : ''}>${lessonKey(k)}</kbd>`;
  });
}

/** What to remember, on the last card: key, picture, word. */
const RECAP: Array<[string, IconName, string]> = [
  ['{1}', 'move', 'Army'],
  ['{A} {LMB}', 'attack', 'Attack'],
  ['{2} {RMB}', 'rally', 'Meeting point'],
  ['{3} {Z}', 'bunker', 'New bunker'],
  ['{4} {W}', 'weapons', 'Upgrades'],
  ['{3} {N}', 'nuke', 'Nuke'],
];

export interface TutorialUiCallbacks {
  onSkip(): void;
  /** The step's own button, such as "Got it". */
  onButton(): void;
  fillIcons(el: HTMLElement): void;
  onExit(): void;
}

/** What the last card leads to. */
export interface LastCardCallbacks {
  onExit(): void;
  onPlay(): void;
  /** Fills the spot that other modules can use. Returns the function that cleans it up. */
  mountParts(host: HTMLElement): () => void;
}

/** The tutorial ends like a match (menu/end.ts). This stands in the place of the results. */
export function lastCard(d: TutorialDirector, seconds: number, cb: LastCardCallbacks): EndCard {
  const skipped = d.log.filter((l) => l.skipped).length;
  const first = findMilestone('tutorial')!;
  return {
    won: true,
    title: d.log.at(-1)?.skipped ? 'READY' : 'VICTORY',
    why: skipped ? `You skipped ${skipped} step${skipped > 1 ? 's' : ''}. You can play them again under How to play` : 'Every enemy bunker is destroyed',
    played: `Tutorial<b>${fmtTime(seconds)}</b>`,
    body: `
      <div class="tut-medal">${medal(first, 46)}<span><b>${first.name}</b><small>${first.goal}</small></span></div>
      <div class="tut-parts"></div>
      <div class="tut-recap">${RECAP.map(([key, pic, label]) => `<div><p>${renderTokens(key)}</p>${icon(pic)}${label}</div>`).join('')}</div>
      <p class="lesson"><b>In a real match</b> three pairs wait in the other corners, and their bunkers last much longer. Bring everyone, and hold ${renderTokens('{Alt}')} while you click to call your partner.</p>
      <p class="tut-muted">Your first real match is on Easy, and short tips help you along. <kbd class="tut-key">Esc</kbd> opens the menu, with every control.</p>`,
    actions: '<button id="real-btn" class="big-btn">Play a real match</button><button id="menu-btn" class="ghost-btn">Main menu</button>',
    mount: (el) => {
      el.querySelector('#real-btn')!.addEventListener('click', () => cb.onPlay());
      el.querySelector('#menu-btn')!.addEventListener('click', () => cb.onExit());
      return cb.mountParts(el.querySelector('.tut-parts')!);
    },
  };
}

/** The step prompt at the top of the screen and the HUD highlights. */
export class TutorialUi {
  private root: HTMLElement;
  private card: HTMLElement;
  private chapters: HTMLElement;
  private strip: HTMLElement;
  private ok: HTMLElement;
  private text: HTMLElement;
  private tasks: HTMLElement;
  private nudge: HTMLElement;
  private lastKey = '';
  private glowing: Element[] = [];

  constructor(host: HTMLElement, private cb: TutorialUiCallbacks) {
    this.root = document.createElement('div');
    this.root.id = 'tut-root';
    this.root.innerHTML = `
      <div class="tut-card slab" data-cut="tl tr br bl" role="status" aria-live="polite">
        <div class="tut-head">
          <div class="tut-chapters"></div>
          <span class="tut-spacer"></span>
          <button class="tut-link tut-skip" type="button">Skip step</button>
          <button class="tut-link tut-exit" type="button">Exit</button>
        </div>
        <div class="tut-text"></div>
        <div class="tut-strip">${RING_SPAWN.map((u) => `<span><i data-icon="u${u}"></i>${UNIT_STATS[u].plural}</span>`).join('<b>›</b>')}<em>closer to the center is stronger</em></div>
        <div class="tut-tasks"></div>
        <button class="big-btn tut-ok" type="button"></button>
        <div class="tut-nudge"></div>
      </div>`;
    host.appendChild(this.root);
    document.body.classList.add('tut-active');
    this.card = this.root.querySelector('.tut-card')!;
    this.chapters = this.root.querySelector('.tut-chapters')!;
    this.strip = this.root.querySelector('.tut-strip')!;
    this.ok = this.root.querySelector('.tut-ok')!;
    this.ok.addEventListener('click', () => this.cb.onButton());
    this.cb.fillIcons(this.strip);
    this.text = this.root.querySelector('.tut-text')!;
    this.tasks = this.root.querySelector('.tut-tasks')!;
    this.nudge = this.root.querySelector('.tut-nudge')!;
    this.root.querySelector('.tut-skip')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.cb.onSkip();
    });
    // people who play with the mouse press the picture of a key. Not on `click`: the text may change before the button is up
    this.card.addEventListener('pointerdown', (e) => {
      const { action } = (e.target as Element).closest<HTMLElement>('[data-action]')?.dataset ?? {};
      if (!action) return;
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: keyFor(action), cancelable: true }));
    });
    this.root.querySelector('.tut-exit')!.addEventListener('click', () => this.cb.onExit());
  }

  render(d: TutorialDirector): void {
    this.card.classList.toggle('hidden', d.phase === 'complete');
    if (d.phase === 'complete') return this.setGlow([]);
    const tasks = d.tasks();
    const nudge = d.nudge();
    const body = d.phase === 'success' ? d.successText : d.prompt();
    const key = `${d.index}|${d.phase}|${body}|${tasks.map((t) => +t.done).join('')}|${nudge ?? ''}`;
    if (key !== this.lastKey) {
      const newStep = !this.lastKey.startsWith(`${d.index}|`);
      this.lastKey = key;
      const mark = (i: number) => (i < d.index || (i === d.index && d.phase === 'success') ? 'done' : i === d.index ? 'now' : '');
      this.chapters.innerHTML = CHAPTERS.map((name) => {
        const own = d.steps.map((s, i) => (s.chapter === name ? i : -1)).filter((i) => i >= 0);
        const state = own.every((i) => mark(i) === 'done') ? 'done' : own.some((i) => i === d.index) ? 'now' : '';
        return `<div class="tut-chapter ${state}"><span>${name}</span><div class="tut-dots">${own.map((i) => `<i class="${mark(i)}"></i>`).join('')}</div></div>`;
      }).join('');
      const button = d.phase === 'active' ? d.step?.button : undefined;
      this.ok.textContent = button ?? '';
      this.ok.classList.toggle('hidden', !button);
      this.strip.classList.toggle('hidden', !(d.phase === 'active' && d.step?.strip));
      this.text.innerHTML = (d.phase === 'success' ? '<span class="tut-check">✓</span>' : '') + renderTokens(body);
      this.tasks.innerHTML = tasks.map((t) => `<span class="tut-task ${t.done ? 'done' : ''}"><i></i>${renderTokens(t.label)}</span>`).join('');
      this.tasks.classList.toggle('hidden', !tasks.length);
      this.nudge.innerHTML = nudge ? renderTokens(nudge) : '';
      this.nudge.classList.toggle('hidden', !nudge);
      this.card.classList.toggle('success', d.phase === 'success');
      // the news sits below the card, however tall it is
      document.body.style.setProperty('--tut-card', `${this.card.offsetHeight}px`);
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

  dispose(): void {
    this.setGlow([]);
    this.root.remove();
    document.body.classList.remove('tut-active');
    document.body.style.removeProperty('--tut-card');
  }
}
