/// <reference types="vite/client" />
import './tutorial.css';
import { keyFor, lessonAction, lessonKey } from '../settings/keys';
import type { TutorialDirector } from './director';
import { RING_SPAWN, UT } from '../config';
import { endButton, mainButton, type EndCard } from '../menu/end';
import { medal } from '../profile/medals';
import { findMilestone } from '../profile/milestones';
import type { Subject } from '../ui/tips';
import { icon, UNIT_ICONS, type IconName } from '../ui/icons';

const MOUSE_PATH = {
  left: 'M8 1.75A6.25 6.25 0 0 0 1.75 8V9.5H8Z',
  right: 'M8 1.75A6.25 6.25 0 0 1 14.25 8V9.5H8Z',
};

function mouseIcon(side: 'left' | 'right'): string {
  return `<span class="tut-mouse" title="${side === 'left' ? 'Left' : 'Right'} mouse button"><svg viewBox="0 0 16 22" aria-hidden="true">
    <path class="hot" d="${MOUSE_PATH[side]}"/>
    <rect x="1.75" y="1.75" width="12.5" height="18.5" rx="6.25"/><path d="M8 1.75V9.5M1.75 9.5H14.25"/></svg></span>`;
}

/** Turns step text tokens into keycaps and mouse pictures: {1} {A} {Alt} {LMB} {RMB}. `lit`: to be pressed now. */
export function renderTokens(text: string, lit = false): string {
  return text.replace(/\{(\w+)\}/g, (_m, k: string) => {
    if (k === 'LMB') return mouseIcon('left');
    if (k === 'RMB') return mouseIcon('right');
    const action = lessonAction(k);
    return `<kbd class="tut-key${lit ? ' next' : ''}"${action ? ` data-action="${action}"` : ''}>${lessonKey(k)}</kbd>`;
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
  onExit(): void;
  /** The picture of what a lesson is about, this many HUD pixels high. */
  draw(about: Subject, size: number): Element;
}

/** What the last card leads to. */
export interface LastCardCallbacks {
  onExit(): void;
  onAgain(): void;
  onPlay(): void;
  /** Fills the spot that other modules can use. Returns the function that cleans it up. */
  mountParts(host: HTMLElement): () => void;
}

/** The tutorial ends like a match (menu/end.ts). This stands in the place of the results. */
export function lastCard(d: TutorialDirector, cb: LastCardCallbacks): EndCard {
  const skipped = d.log.filter((l) => l.skipped).length;
  const first = findMilestone('tutorial')!;
  return {
    won: true,
    title: d.log.at(-1)?.skipped ? 'READY' : 'VICTORY',
    why: skipped ? `You skipped ${skipped} step${skipped > 1 ? 's' : ''}` : 'Every enemy bunker is destroyed',
    heroes: [[0, UT.Trooper], [1, UT.Trooper]],
    left: `<table class="end-list tut-recap"><caption>What you know now</caption>${RECAP.map(([key, pic, label]) => `<tbody><tr><td>${icon(pic)}${label}</td><td>${renderTokens(key)}</td></tr></tbody>`).join('')}</table>`,
    below: `<div class="end-honors"><span class="end-honor" data-tip="${first.goal}">${medal(first, 52)}<b>${first.name}</b></span><div class="tut-parts"></div></div>`,
    right: `<p class="lesson"><b>In a real match</b> three pairs wait in the other corners, and their bunkers last much longer. Bring everyone, and hold ${renderTokens('{Alt}')} while you click to call your partner.</p>
      <p class="lesson">Your first one is on Easy, and short tips help you along. ${renderTokens('{Esc}')} shows every control.</p>`,
    actions: { main: mainButton('real-btn', 'Play a real match'), left: endButton('menu-btn', 'Main menu'), right: endButton('repeat-btn', 'Play the tutorial again') },
    mount: (el) => {
      el.querySelector('#real-btn')!.addEventListener('click', () => cb.onPlay());
      el.querySelector('#menu-btn')!.addEventListener('click', () => cb.onExit());
      el.querySelector('#repeat-btn')!.addEventListener('click', () => cb.onAgain());
      return cb.mountParts(el.querySelector('.tut-parts')!);
    },
  };
}

/** How large the picture on the card is, in HUD pixels: at least as high as the card. */
const FACE = 132;

/** The card of a lesson, which hangs from the upper edge of the screen, and what lights up on the console. */
export class TutorialUi {
  private root = document.createElement('div');
  private card: HTMLElement;
  private face: HTMLElement;
  private text: HTMLElement;
  private strip: HTMLElement;
  private tasks: HTMLElement;
  private ok: HTMLElement;
  private line: HTMLElement;
  private shown: Record<string, string> = {};
  private glowing: Element[] = [];

  constructor(host: HTMLElement, private cb: TutorialUiCallbacks) {
    this.root.id = 'tut-root';
    this.root.innerHTML = `
      <div class="tut-card slab" data-cut="br bl">
        <div class="tut-face"></div>
        <div class="tut-words">
          <p class="tut-text" role="status" aria-live="polite"></p>
          <div class="tut-strip">The closer to the center, the stronger your soldiers ${RING_SPAWN.map((u, i) => `<span class="ring-tile r${i}">${icon(UNIT_ICONS[u])}</span>`).join('')}</div>
          <div class="tut-row">
            <div class="tut-tasks"></div>
            <button class="slab words tut-ok" data-cut="tl br" type="button"></button>
            <button class="tut-link tut-skip" type="button">Skip step</button>
            <button class="tut-link tut-exit" type="button">Leave</button>
          </div>
          <div class="tut-line"></div>
        </div>
      </div>`;
    host.append(this.root);
    document.body.classList.add('tut-active');
    const find = (name: string) => this.root.querySelector<HTMLElement>(`.${name}`)!;
    [this.card, this.face, this.text, this.strip, this.tasks, this.ok, this.line] = ['tut-card', 'tut-face', 'tut-text', 'tut-strip', 'tut-tasks', 'tut-ok', 'tut-line'].map(find);
    this.ok.addEventListener('click', () => this.cb.onButton());
    find('tut-skip').addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.cb.onSkip();
    });
    find('tut-exit').addEventListener('click', () => this.cb.onExit());
    // people who play with the mouse press the picture of a key. Not on `click`: the text may change before the button is up
    this.card.addEventListener('pointerdown', (e) => {
      const { action } = (e.target as Element).closest<HTMLElement>('[data-action]')?.dataset ?? {};
      if (!action) return;
      for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: keyFor(action), cancelable: true }));
    });
  }

  render(d: TutorialDirector): void {
    this.card.classList.toggle('hidden', d.phase === 'complete');
    if (d.phase === 'complete') return this.light([]);
    const { step } = d;
    const active = d.phase === 'active';
    const nudge = d.nudge();
    // each part is only built anew when it says something else
    this.fill(this.face, JSON.stringify(d.about()), () => this.face.replaceChildren(this.cb.draw(d.about()!, FACE)));
    this.fill(this.text, `${d.index}|${active}|${nudge ?? (active ? d.prompt() : d.successText)}`, () => {
      this.text.innerHTML = renderTokens(nudge ?? (active ? d.prompt() : d.successText));
      this.text.classList.toggle('warn', !!nudge);
    });
    const tasks = d.tasks();
    const next = tasks.findIndex((t) => !t.done);
    const list = tasks.map((t, i) => `<span class="tut-task ${t.done ? 'done' : i === next ? 'next' : ''}">${renderTokens(t.label, i === next)}</span>`).join('<i>›</i>');
    const others = active ? (step?.orElse ?? []).map((t) => `<i>or</i><span class="tut-task">${renderTokens(t)}</span>`).join('') : '';
    this.fill(this.tasks, list + others, () => { this.tasks.innerHTML = list + others; });
    const button = (active && step?.button) || '';
    this.fill(this.ok, button, () => {
      this.ok.textContent = button;
      this.ok.classList.toggle('hidden', !button);
    });
    this.strip.classList.toggle('hidden', !step?.strip);
    const at = d.index + (active ? 0 : 1);
    this.fill(this.line, String(at), () => {
      this.line.innerHTML = d.steps.map((s, i) => `<i class="${i < at ? 'done' : i === at ? 'now' : ''} ${i && s.chapter !== d.steps[i - 1].chapter ? 'part' : ''}"></i>`).join('');
    });
    this.card.classList.toggle('on', !active);
    // the news stands below the card, however tall it is
    this.fill(document.body, `${this.card.offsetHeight}`, (tall) => document.body.style.setProperty('--tut-card', `${tall}px`));
    this.light(active ? d.anchors().flatMap((a) => (a.kind === 'hud' ? [...document.querySelectorAll(a.selector)] : [])) : []);
  }

  /** Does something to a part when what it shows has changed. */
  private fill(part: HTMLElement, says: string, draw: (says: string) => void): void {
    const name = part.className.split(' ')[0] || part.tagName;
    if (this.shown[name] === says) return;
    this.shown[name] = says;
    draw(says);
  }

  /** The keys and places on the console that a lesson is about light up. */
  private light(all: Element[]): void {
    const mark = (e: Element, on: boolean) => {
      e.classList.toggle('tut-glow', on);
      e.querySelector(':scope > kbd')?.classList.toggle('next', on);
    };
    for (const e of this.glowing) if (!all.includes(e)) mark(e, false);
    for (const e of all) mark(e, true);
    this.glowing = all;
  }

  dispose(): void {
    this.light([]);
    this.root.remove();
    document.body.classList.remove('tut-active');
    document.body.style.removeProperty('--tut-card');
  }
}
