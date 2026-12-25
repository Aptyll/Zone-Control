import { uiScale } from '../settings/uiScale';
import type { SignalKind } from '../sim/entities';
import { SIGNAL_ICONS, SIGNAL_STYLE } from './draw';
import { SIGNAL_WORDS } from './signals';

/** Directions as in StarCraft II: up attacks, left defends, right is on the way, down pulls back. */
const WAYS: Array<[kind: SignalKind, dx: number, dy: number]> = [['attack', 0, -1], ['defend', -1, 0], ['going', 1, 0], ['retreat', 0, 1]];
/** Screen pixels from the first press, scaled with the HUD, before a direction counts. */
const DEAD = 22;
/** Milliseconds the button is held before the choices show. A quick click never sees them. */
const OPENS = 160;

export const signalIcon = (kind: SignalKind): string =>
  `<svg class="signal-icon${SIGNAL_ICONS[kind].solid ? ' solid' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${SIGNAL_ICONS[kind].d}"/></svg>`;

/** The pin that a signal is on the battlefield, for the buttons that put one there. Sizes are half widths of its roof. */
export function signalPin(kind: SignalKind): string {
  const { tip, tipSpread, edge } = SIGNAL_STYLE;
  const [x, y] = [Math.sin(tipSpread), Math.cos(tipSpread)].map((v) => v.toFixed(2));
  return `<svg class="signal-pin" viewBox="-1.25 -1.25 2.5 3.5" aria-hidden="true"><path stroke-width="${(2 * edge * 1.4).toFixed(2)}" d="M-.41 -1H.41L1 -.41V.41L.41 1H-.41L-1 .41V-.41zM${x} ${y}L0 ${tip}L-${x} ${y}z"/>
    <path transform="scale(.0625) translate(-12 -12)" d="${SIGNAL_ICONS[kind].d}"/></svg>`;
}

/**
 * Four choices around the mouse while Alt and the left button are held. Dragging picks one, and letting go gives it.
 * Without dragging, the signal fits what was clicked.
 */
export class SignalWheel {
  private readonly el = document.createElement('div');
  private at: { x: number; y: number } | null = null;
  private pick: SignalKind | null = null;
  private timer = 0;

  constructor(parent: HTMLElement) {
    this.el.id = 'signal-wheel';
    this.el.hidden = true;
    this.el.innerHTML = WAYS.map(([kind]) => `<div class="way ${kind}" data-kind="${kind}"><span class="signal-badge">${signalIcon(kind)}</span><b>${SIGNAL_WORDS[kind]}</b></div>`).join('');
    parent.append(this.el);
  }

  get held(): boolean {
    return this.at !== null;
  }

  press(x: number, y: number): void {
    this.at = { x, y };
    this.choose(null);
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.show(), OPENS);
  }

  move(x: number, y: number): void {
    if (!this.at) return;
    const [dx, dy] = [x - this.at.x, y - this.at.y];
    if (Math.hypot(dx, dy) < DEAD * uiScale()) return this.choose(null);
    this.show();
    this.choose(WAYS.reduce((a, b) => (dx * b[1] + dy * b[2] > dx * a[1] + dy * a[2] ? b : a))[0]);
  }

  /** The button was let go: what was picked, or null to go by the spot. */
  release(): SignalKind | null {
    const { pick } = this;
    this.cancel();
    return pick;
  }

  cancel(): void {
    if (!this.at) return;
    clearTimeout(this.timer);
    this.at = null;
    this.el.hidden = true;
  }

  private show(): void {
    if (!this.at || !this.el.hidden) return;
    const u = uiScale();
    this.el.style.left = `${this.at.x / u}px`;
    this.el.style.top = `${this.at.y / u}px`;
    this.el.hidden = false;
  }

  private choose(kind: SignalKind | null): void {
    this.pick = kind;
    for (const w of this.el.children) w.classList.toggle('on', (w as HTMLElement).dataset.kind === kind);
  }
}
