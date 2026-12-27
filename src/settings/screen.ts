/// <reference types="vite/client" />
import './settings.css';
import { canFullscreen, isFullscreen, setFullscreen } from './fullscreen';
import { ACTIONS, keyFor, onKeysChange, resetKeys } from './keys';
import { KeysPage } from './keysPage';
import './list';
import { PICTURES } from './pictures';
import { NOW } from './rows';
import { ink } from '../render/palette';
import { arrowChoice, markChoice } from '../ui/choice';
import { icon } from '../ui/icons';
import { afterMoving } from '../ui/parts';
import { Steel } from '../ui/steel';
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

/** What the player reads for the value a setting comes with. */
function defaultText({ def, control }: AnySetting): string {
  if (control.kind === 'toggle') return def.default ? 'On' : 'Off';
  if (control.kind === 'slider') return control.format(def.default as number);
  return control.options.find((o) => o.value === def.default)!.label;
}

/** A row for one of the settings in list.ts. Once changed, it has a button that takes it back to how it came. */
function settingRow(s: AnySetting, stops: Array<() => void>): HTMLElement {
  const r = row(s.def.label, NOW[s.def.id]?.() ?? s.def.hint, controlFor(s, stops));
  r.classList.toggle('pictured', s.def.id in PICTURES);
  const undo = document.createElement('button');
  undo.type = 'button';
  undo.className = 'set-undo';
  undo.innerHTML = icon('again');
  undo.dataset.tip = `Back to ${defaultText(s)}`;
  undo.setAttribute('aria-label', `${s.def.label}: back to ${defaultText(s)}`);
  undo.addEventListener('click', () => s.reset());
  stops.push(s.watch(() => { undo.hidden = s.value === s.def.default; }));
  r.querySelector('.set-label span')!.after(undo);
  return r;
}

function switchButton(get: () => boolean, set: (on: boolean) => void): { el: HTMLElement; sync: () => void } {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'set-switch';
  b.setAttribute('role', 'switch');
  b.innerHTML = '<i class="flip"></i><span></span>';
  const sync = () => {
    b.setAttribute('aria-checked', String(get()));
    b.firstElementChild!.classList.toggle('on', get());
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
    b.className = 'slab words';
    b.dataset.value = o.value;
    b.setAttribute('role', 'radio');
    b.innerHTML = PICTURES[s.def.id]?.[o.value] ?? '';
    b.append(o.label);
    if (o.colors) {
      const dots = document.createElement('i');
      dots.innerHTML = o.colors.map((x) => `<b style="background:${ink(x)}"></b>`).join('');
      b.append(dots);
    }
    b.addEventListener('click', () => t.set(o.value));
    box.append(b);
  }
  stops.push(t.watch((v) => {
    for (const b of box.children as HTMLCollectionOf<HTMLElement>) {
      markChoice(b, b.dataset.value === v);
      b.classList.toggle('on', b.dataset.value === v);
    }
  }));
  return box;
}

/**
 * The settings: a drawer on the left, over the main menu or the menu of a match. It leaves the rest of the window free,
 * because changes apply at once and the player should see what they do. They are saved at once, too.
 */
export class SettingsScreen {
  private layer: HTMLElement | null = null;
  private stops: Array<() => void> = [];
  private section: Section = 'display';
  private keys: KeysPage | null = null;
  private back: HTMLElement | null = null;
  /** Around its parts, like around the console of a match. */
  private steel: Steel | null = null;

  constructor(private hud: HTMLElement, private hooks: { onOpen(): void; onClose(): void }, private custom: CustomRow[] = []) {
    window.addEventListener('resize', () => this.resize());
  }

  get isOpen(): boolean {
    return !!this.layer;
  }

  /** How many pixels of the window it covers, from the left. */
  covers(): number {
    return this.layer?.querySelector('.set-card')!.getBoundingClientRect().right ?? 0;
  }

  /** In every frame, also in the main menu. */
  frame(): void {
    this.steel?.frame();
  }

  /** The size of the window or of the HUD changed. */
  resize(): void {
    this.steel?.reset();
    this.showEnd();
  }

  open(section: Section = this.section): void {
    if (this.layer) return;
    this.section = section;
    this.hud.querySelector('#settings')?.remove(); // still on its way out
    this.hooks.onOpen();
    this.back = document.activeElement as HTMLElement | null;
    const l = (this.layer = document.createElement('div'));
    l.id = 'settings';
    l.innerHTML = `
      <div class="set-card" role="dialog" aria-label="Settings">
        <div class="set-top"><header class="slab flat"><h2>Settings</h2></header><nav role="tablist"></nav><button type="button" class="slab leaf set-close" aria-label="Close settings">${icon('no')}</button></div>
        <div class="slab flat set-page"><div class="set-body" role="tabpanel"></div><div class="set-more"></div></div>
        <footer><div class="slab flat"></div><button type="button" class="slab words set-reset">Reset this page</button><button type="button" class="slab words main set-done">Done</button></footer>
      </div>`;
    l.querySelector('.set-close')!.addEventListener('click', () => this.close());
    l.querySelector('.set-done')!.addEventListener('click', () => this.close());
    l.querySelector('.set-reset')!.addEventListener('click', () => this.resetSection());
    l.querySelector('.set-body')!.addEventListener('scroll', this.showEnd);
    l.addEventListener('pointerdown', (e) => {
      if (e.target === l) this.close();
    });
    // nothing behind it can be clicked or tabbed to, except for the top bar of the main menu (see Menu.aside)
    for (const e of this.hud.children) if (e.id !== 'tooltip' && e.id !== 'menu') (e as HTMLElement).inert = true;
    this.hud.append(l);
    this.steel = new Steel(l, 'left', '.set-top .slab, .set-page, footer .slab', 0);
    window.addEventListener('keydown', this.onKey, true);
    this.render();
    l.querySelector<HTMLElement>('.set-done')!.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.layer) return;
    this.clear();
    const { layer } = this;
    this.layer = null;
    this.steel = null;
    window.removeEventListener('keydown', this.onKey, true);
    for (const e of this.hud.children) (e as HTMLElement).inert = false;
    layer.inert = true; // and it slides out (settings.css)
    afterMoving(layer, () => layer.remove());
    this.hooks.onClose();
    if (this.back?.isConnected) this.back.blur();
  }

  /** Keys belong to this screen while it is open, not to the game behind it. */
  private onKey = (e: KeyboardEvent): void => {
    e.stopImmediatePropagation();
    if (this.keys?.onKey(e) || arrowChoice(e)) return;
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

  /** Offers "Reset this page" only while there is something to take back. */
  private refreshReset = (): void => {
    const changed = this.shown(this.section).some((s) => s.value !== s.def.default)
      || (this.section === 'keys' && ACTIONS.some((a) => keyFor(a.id) !== a.key))
      || this.custom.some((c) => c.section === this.section && c.reset);
    this.layer!.querySelector<HTMLElement>('.set-reset')!.hidden = !changed;
    this.steel?.look();
  };

  /** Whether there is more of the page below. */
  private showEnd = (): void => {
    const b = this.layer?.querySelector('.set-body');
    b?.parentElement!.classList.toggle('goes-on', b.scrollHeight - b.scrollTop - b.clientHeight > 8);
  };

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
      b.className = `slab leaf${s.id === this.section ? ' on' : ''}`;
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
    for (const s of this.shown(this.section)) {
      body.append(settingRow(s, this.stops));
      this.stops.push(s.watch(this.refreshReset));
    }
    for (const c of this.custom) {
      if (c.section !== this.section) continue;
      const host = document.createElement('div');
      host.className = 'set-custom';
      const stop = c.mount(host);
      if (stop) this.stops.push(stop);
      body.append(row(c.label, c.hint, host));
    }
    this.stops.push(onKeysChange(this.refreshReset));
    this.refreshReset();
    body.scrollTop = 0;
    this.showEnd();
  }
}
