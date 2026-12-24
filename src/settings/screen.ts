/// <reference types="vite/client" />
import './settings.css';
import { canFullscreen, isFullscreen, setFullscreen } from './fullscreen';
import { resetKeys } from './keys';
import { KeysPage } from './keysPage';
import './list';
import { icon } from '../ui/icons';
import { ALL, SECTIONS, type AnySetting, type Section, type Setting } from './store';

/** A row drawn by another module, for something that keeps its own value (volume, for example). */
export interface CustomRow {
  section: Section;
  label: string;
  hint?: string;
  /** Fills the right side of the row. May return a function that runs when the row goes away. */
  mount(host: HTMLElement): void | (() => void);
  /** For "Reset this page". */
  reset?(): void;
}

let nextId = 0;

function row(label: string, hint: string | undefined, control: HTMLElement): HTMLElement {
  const r = document.createElement('div');
  r.className = 'set-row';
  const id = `set-${nextId++}`;
  r.innerHTML = '<div class="set-label"><span></span></div>';
  const name = r.querySelector('span')!;
  name.id = id;
  name.textContent = label;
  if (hint) {
    const h = document.createElement('small');
    h.textContent = hint;
    r.firstElementChild!.append(h);
  }
  control.setAttribute('aria-labelledby', id);
  r.append(control);
  return r;
}

function switchButton(get: () => boolean, set: (on: boolean) => void): { el: HTMLElement; sync: () => void } {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'set-switch';
  b.setAttribute('role', 'switch');
  b.innerHTML = '<i></i><span></span>';
  const sync = () => {
    b.setAttribute('aria-checked', String(get()));
    b.lastElementChild!.textContent = get() ? 'On' : 'Off';
  };
  b.addEventListener('click', () => set(!get()));
  sync();
  return { el: b, sync };
}

function controlFor(s: AnySetting, stops: Array<() => void>): HTMLElement {
  const c = s.control;
  if (c.kind === 'toggle') {
    const t = s as Setting<boolean>;
    const { el, sync } = switchButton(() => t.value, (on) => t.set(on));
    stops.push(t.watch(sync));
    return el;
  }
  if (c.kind === 'slider') {
    const n = s as Setting<number>;
    const box = document.createElement('div');
    box.className = 'set-slider';
    box.setAttribute('role', 'group');
    box.innerHTML = `<input type="range" min="${c.min}" max="${c.max}" step="${c.step}"><output></output>`;
    const input = box.querySelector('input')!;
    input.setAttribute('aria-label', s.def.label);
    input.addEventListener('input', () => n.set(Number(input.value)));
    stops.push(n.watch((v) => {
      input.value = String(v);
      input.style.setProperty('--fill', `${(100 * (v - c.min)) / (c.max - c.min)}%`);
      box.querySelector('output')!.textContent = c.format(v);
    }));
    return box;
  }
  const t = s as Setting<string>;
  const box = document.createElement('div');
  box.className = 'set-choice';
  box.setAttribute('role', 'radiogroup');
  for (const o of c.options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.value = o.value;
    b.setAttribute('role', 'radio');
    b.textContent = o.label;
    if (o.colors) {
      const dots = document.createElement('i');
      dots.innerHTML = o.colors.map((x) => `<b style="background:${x}"></b>`).join('');
      b.append(dots);
    }
    b.addEventListener('click', () => t.set(o.value));
    box.append(b);
  }
  stops.push(t.watch((v) => {
    for (const b of box.children) b.setAttribute('aria-checked', String((b as HTMLElement).dataset.value === v));
  }));
  return box;
}

/** The settings screen: a layer over the start screen, the pause card or a match. Changes apply and save at once. */
export class SettingsScreen {
  private layer: HTMLElement | null = null;
  private stops: Array<() => void> = [];
  private section: Section = 'display';
  private keys: KeysPage | null = null;
  private back: HTMLElement | null = null;

  constructor(private hud: HTMLElement, private hooks: { onOpen(): void; onClose(): void }, private custom: CustomRow[] = []) {}

  get isOpen(): boolean {
    return !!this.layer;
  }

  open(section: Section = this.section): void {
    if (this.layer) return;
    this.section = section;
    this.hooks.onOpen();
    this.back = document.activeElement as HTMLElement | null;
    const l = (this.layer = document.createElement('div'));
    l.id = 'settings';
    l.innerHTML = `
      <div class="set-card" role="dialog" aria-modal="true" aria-label="Settings">
        <header><h2>Settings</h2><button type="button" class="icon-btn" aria-label="Close settings">${icon('no')}</button></header>
        <nav role="tablist"></nav>
        <div class="set-body" role="tabpanel"></div>
        <footer><button type="button" class="set-reset">Reset this page</button><button type="button" class="big-btn set-done">Done</button></footer>
      </div>`;
    l.querySelector('header button')!.addEventListener('click', () => this.close());
    l.querySelector('.set-done')!.addEventListener('click', () => this.close());
    l.querySelector('.set-reset')!.addEventListener('click', () => this.resetSection());
    l.addEventListener('pointerdown', (e) => {
      if (e.target === l) this.close();
    });
    // nothing behind the screen can be clicked or tabbed to
    for (const e of this.hud.children) if (e.id !== 'tooltip') (e as HTMLElement).inert = true;
    this.hud.append(l);
    window.addEventListener('keydown', this.onKey, true);
    this.render();
    l.querySelector<HTMLElement>('.set-done')!.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.layer) return;
    this.clear();
    this.layer.remove();
    this.layer = null;
    window.removeEventListener('keydown', this.onKey, true);
    for (const e of this.hud.children) (e as HTMLElement).inert = false;
    this.hooks.onClose();
    if (this.back?.isConnected) this.back.blur();
  }

  /** Keys belong to this screen while it is open, not to the game behind it. */
  private onKey = (e: KeyboardEvent): void => {
    e.stopImmediatePropagation();
    if (this.keys?.onKey(e)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.close();
    }
  };

  private shown(section: Section): AnySetting[] {
    return ALL.filter((s) => s.def.section === section && (s.def.available?.() ?? true));
  }

  private resetSection(): void {
    if (this.section === 'keys') resetKeys();
    for (const s of this.shown(this.section)) s.reset();
    for (const c of this.custom) if (c.section === this.section) c.reset?.();
  }

  private clear(): void {
    for (const f of this.stops) f();
    this.stops = [];
    this.keys?.dispose();
    this.keys = null;
  }

  private render(): void {
    const l = this.layer!;
    this.clear();
    l.querySelector('nav')!.replaceChildren(...SECTIONS.filter((s) => s.id === 'keys' || this.shown(s.id).length || this.custom.some((c) => c.section === s.id)).map((s) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.section = s.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(s.id === this.section));
      b.textContent = s.name;
      b.addEventListener('click', () => {
        this.section = s.id;
        this.render();
        l.querySelector<HTMLElement>('nav [aria-selected="true"]')?.focus();
      });
      return b;
    }));
    const body = l.querySelector('.set-body')!;
    body.replaceChildren();
    if (this.section === 'keys') {
      const page = document.createElement('div');
      body.append(page);
      this.keys = new KeysPage(page);
    }
    if (this.section === 'display' && canFullscreen()) {
      const { el, sync } = switchButton(isFullscreen, (on) => void setFullscreen(on));
      document.addEventListener('fullscreenchange', sync);
      this.stops.push(() => document.removeEventListener('fullscreenchange', sync));
      body.append(row('Fullscreen', 'The best way to play: no browser bars in the way.', el));
    }
    for (const s of this.shown(this.section)) body.append(row(s.def.label, s.def.hint, controlFor(s, this.stops)));
    for (const c of this.custom) {
      if (c.section !== this.section) continue;
      const host = document.createElement('div');
      host.className = 'set-custom';
      const stop = c.mount(host);
      if (stop) this.stops.push(stop);
      body.append(row(c.label, c.hint, host));
    }
    body.scrollTop = 0;
  }
}
