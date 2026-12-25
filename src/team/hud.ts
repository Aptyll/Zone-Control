import './team.css';
import type { Game } from '../game';
import type { SignalKind } from '../sim/entities';
import { SignalWheel, signalIcon } from './wheel';

const BUTTONS: Array<[kind: SignalKind, title: string, text: string]> = [
  ['attack', 'Attack here', 'Click this, then an enemy bunker, on the map or the minimap. Your partner attacks it too.'],
  ['defend', 'Defend here', 'Click this, then a bunker of your team. Your partner comes to protect it.'],
];

/** What the HUD shows about playing with a partner. Without one, nothing of it is there. */
export class TeamHud {
  private readonly signals = document.createElement('div');
  readonly wheel: SignalWheel;

  constructor(private g: Game, parent: HTMLElement) {
    this.signals.id = 'signals';
    this.signals.innerHTML = BUTTONS.map(([kind, title, text]) =>
      `<button class="signal-badge" data-signal="${kind}" aria-label="${title}" data-tip="<b>${title}</b><br>${text}<br><span class='muted'>Quicker: hold <kbd>Alt</kbd> and click the spot</span>">${signalIcon(kind)}</button>`).join('');
    parent.append(this.signals);
    this.wheel = new SignalWheel(parent);
    this.signals.addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-signal]');
      if (!b) return;
      e.preventDefault();
      const signal = b.dataset.signal as SignalKind;
      const { input } = this.g;
      const again = input.mode.kind === 'signal' && input.mode.signal === signal;
      input.setMode(again ? { kind: 'normal' } : { kind: 'signal', signal });
      this.g.audio?.click();
      this.update();
    });
  }

  update(): void {
    const { g } = this;
    const { mode } = g.input;
    this.signals.hidden = !g.canSignal;
    for (const b of this.signals.children) b.classList.toggle('on', mode.kind === 'signal' && mode.signal === (b as HTMLElement).dataset.signal);
  }
}
