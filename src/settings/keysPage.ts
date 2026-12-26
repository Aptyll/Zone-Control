import { ACTIONS, bind, canBind, keyFor, keyLabel, keyName, keySet, onKeysChange, useKeySet, type KeySet } from './keys';
import { KEY_SETS } from './pictures';
import { actionSign } from '../ui/icons';
import { steelSign } from '../ui/steelSigns';

/** How large the sign of an order is beside its name. */
const SIGN = 24;

/** The Hotkeys page: pick a set of keys, or click an action and press its new key. */
export class KeysPage {
  private waiting: string | null = null;
  private note = '';
  private stop: () => void;

  constructor(private host: HTMLElement) {
    this.stop = onKeysChange(() => this.draw());
    host.addEventListener('click', (e) => {
      const set = (e.target as HTMLElement).closest<HTMLElement>('[data-set]')?.dataset.set as KeySet | undefined;
      if (set) {
        this.waiting = null;
        this.note = '';
        return useKeySet(set); // which draws the page again
      }
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      this.waiting = b && b.dataset.action !== this.waiting ? b.dataset.action! : null;
      if (this.waiting) this.note = '';
      this.draw();
    });
    this.draw();
  }

  /** Takes the key press if an action is waiting for one. */
  onKey(e: KeyboardEvent): boolean {
    const id = this.waiting;
    if (!id) return false;
    e.preventDefault();
    if (e.key === 'Escape') this.waiting = null;
    else {
      const key = keyName(e);
      if (/^(Shift|Control|Alt|AltGraph|Meta)$/.test(key)) return true; // on its own, still waiting
      if (!canBind(key)) this.note = `${keyLabel(key)} cannot be changed. Pick another key.`;
      else {
        this.waiting = null;
        const label = (a: string) => ACTIONS.find((x) => x.id === a)!.label;
        const moved = bind(id, key);
        const shown = moved.slice(0, 2).map((a) => `${a.label} moved to ${keyLabel(keyFor(a.id))}`).join(', ');
        this.note = `${label(id)} is now ${keyLabel(key)}.${shown ? ` ${shown}${moved.length > 2 ? `, and ${moved.length - 2} more swapped too` : ''}.` : ''}`;
      }
    }
    this.draw();
    return true;
  }

  dispose(): void {
    this.stop();
  }

  private draw(): void {
    const groups = [...new Set(ACTIONS.map((a) => a.group).filter((g): g is string => !!g))];
    const { action, set } = (document.activeElement as HTMLElement | null)?.dataset ?? {};
    const focus = action ? `[data-action="${action}"]` : set ? `[data-set="${set}"]` : '';
    const now = keySet();
    const button = (a: (typeof ACTIONS)[number]) => {
      const key = keyFor(a.id);
      const wait = this.waiting === a.id;
      return `<button type="button" class="slab words key-row${wait ? ' waiting' : ''}${key !== a.key ? ' changed' : ''}" data-action="${a.id}">${actionSign(a) ? '<i></i>' : ''}<span>${a.label}</span>${wait ? '<em>Press a key</em>' : `<span><kbd>${keyLabel(key)}</kbd></span>`}</button>`;
    };
    const choice = (id: KeySet, label: string) =>
      `<button type="button" role="radio" class="slab words${now === id ? ' on' : ''}" data-set="${id}" aria-checked="${now === id}" tabindex="${(now ?? 'standard') === id ? 0 : -1}">${KEY_SETS[id]}${label}</button>`;
    this.host.innerHTML = `<p class="key-note" role="status">${this.note || 'Click a command, then press the key you want. <kbd>Esc</kbd> always cancels or opens the menu.'}</p>
      <div class="set-row pictured"><div class="set-label"><span>Keys for orders</span><small>With Grid, the key is where the button is.</small></div>
        <div class="set-choice" role="radiogroup" aria-label="Keys for orders">${choice('standard', 'Standard')}${choice('grid', 'Grid')}</div></div>
      ${groups.map((g) => `<h3>${g}</h3><div class="key-grid">${ACTIONS.filter((a) => a.group === g).map(button).join('')}</div>`).join('')}`;
    for (const a of ACTIONS) this.host.querySelector(`[data-action="${a.id}"] > i`)?.append(steelSign(actionSign(a)!, SIGN));
    if (focus) this.host.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }
}
