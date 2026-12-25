import './controls.css';
import { ACTIONS, ALT, actionFor, keyFor, keyLabel, onKeysChange, withKeys, type Place } from '../settings/keys';
import { keyAt, onLayoutChange } from '../settings/layout';

/** What is selected decides what most keys do, so the picture shows one of these at a time. */
export type Selected = 'army' | 'bunkers' | 'builder' | 'upgrades';

const LAYERS: Record<Selected, { name: string; places: Place[]; left: string; right: string }> = {
  army: { name: 'Soldiers', places: ['army'], left: 'Select. Hold it and draw a box for several', right: 'Go there. On an enemy: attack it' },
  bunkers: { name: 'Bunkers', places: ['bunker', 'depot', 'building'], left: 'Select', right: 'New soldiers go there' },
  builder: { name: 'Builder', places: ['builder'], left: 'Put down the building you picked', right: 'Go there. On a building: repair it' },
  upgrades: { name: 'Upgrades', places: ['upgrades'], left: 'Buy it', right: 'Keep buying it, over and over' },
};

/** Keys that always do the same thing and cannot be changed. */
const FIXED: Record<string, [name: string, does: string]> = {
  Escape: ['Esc', 'Menu'], CapsLock: ['', ''], ShiftLeft: ['Shift', 'Plan more steps'], ControlLeft: ['Ctrl', 'Make a group'], AltLeft: [ALT, 'Show partner'],
};

/** The keyboard from the left: the place of each key, and how wide it is where that is not 1. The last ones only end the picture. */
type Cap = [code: string, width?: number];
const letters = (s: string): Cap[] => [...s].map((c) => [`Key${c}`]);
const BLOCK: Cap[][] = [
  [['Escape'], ...[...'1234567890'].map((d): Cap => [`Digit${d}`]), ['Backspace']],
  [['Tab', 1.5], ...letters('QWERTYUIOP'), ['BracketLeft', 0.5]],
  [['CapsLock', 1.75], ...letters('ASDFGHJKL'), ['Semicolon'], ['Quote', 0.25]],
  [['ShiftLeft', 2.25], ...letters('ZXCVBNM'), ['Comma'], ['Period'], ['Slash', 0.75]],
  [['ControlLeft', 1.5], ['AltLeft', 1.5], ['Space', 6]],
];
const SIDE = ['PageUp', 'PageDown', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'];

const MORE: Array<[keys: string, does: string]> = [
  ['<kbd>Shift</kbd> and a box', 'Add to what is selected'],
  ['{army} {army}', 'Jump there. Again: the next place'],
  ['<b>Double-click</b>', 'Everyone of that kind in view'],
  ['<b>Right-click</b> your bunker', 'Go inside and shoot from there'],
  ['<b>Window edge</b>, small map', 'Move the camera'],
  [`<kbd>${ALT}</kbd> and a click`, 'Show your partner where'],
];

const MOUSE = `<svg viewBox="0 0 76 112" aria-hidden="true"><path class="kb-left" d="M36 3H30Q4 3 4 34v14h32z"/><path class="kb-right" d="M40 3h6q26 0 26 31v14H40z"/>
  <path d="M4 52h68v20q0 37-34 37T4 72z"/><rect class="kb-wheel" x="31.5" y="13" width="13" height="25" rx="4"/></svg>`;

const escape = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/**
 * The controls as a picture of the player's own keyboard and mouse, with their own hotkeys. Pressing a key lights it up
 * in the picture, and the keys that select something show what the others do then. Returns a function that ends it.
 */
export function mountControls(host: HTMLElement, first: Selected = 'army'): () => void {
  let layer = first;
  const el = document.createElement('div');
  el.className = 'kb';
  host.append(el);

  const cap = ([code, width = 1]: Cap): string => {
    const key = keyAt(code);
    const own = LAYERS[layer].places.map((p) => actionFor(p, key)).find((a) => a);
    const id = own ?? actionFor('global', key);
    const a = ACTIONS.find((x) => x.id === id);
    const [name, does] = FIXED[code] ?? [width < 1 || (!a && !/^(Key|Digit)/.test(code)) ? '' : keyLabel(key), a ? (a.short ?? a.label) : ''];
    const kind = own ? ' own' : a || does ? ' on' : '';
    return `<div class="kb-cap${kind}" data-code="${code}" style="--w:${width}"${a ? ` data-tip="${escape(a.label)}"` : ''}><b>${escape(name)}</b>${does ? `<span>${escape(does)}</span>` : ''}</div>`;
  };

  const draw = () => {
    const l = LAYERS[layer];
    const drawn = new Set([...BLOCK.flat().map(([code]) => code), ...SIDE].map(keyAt));
    const elsewhere = ACTIONS.filter((a) => (a.in[0] === 'global' || a.in.some((p) => l.places.includes(p))) && !drawn.has(keyFor(a.id)));
    el.innerHTML = `
      <div class="kb-head"><h3>Controls</h3><p>What you select decides what the keys do</p><div class="kb-layers" role="tablist" aria-label="What is selected">${(Object.keys(LAYERS) as Selected[]).map((id) =>
        `<button role="tab" data-layer="${id}" aria-selected="${id === layer}">${withKeys(`{${id}}`)}${LAYERS[id].name}</button>`).join('')}</div></div>
      <div class="kb-keys" role="img" aria-label="${escape(l.name)}: ${escape(ACTIONS.filter((a) => a.in.some((p) => l.places.includes(p))).map((a) => `${keyLabel(keyFor(a.id))} ${a.label}`).join(', '))}">
        <div class="kb-block">${BLOCK.map((r) => `<div class="kb-row">${r.map(cap).join('')}</div>`).join('')}</div>
        <div class="kb-side">${SIDE.map((code) => cap([code])).join('')}</div>
      </div>
      ${elsewhere.length ? `<p class="kb-else">${elsewhere.map((a) => `${withKeys(`{${a.id}}`)}<span>${escape(a.short ?? a.label)}</span>`).join('')}</p>` : ''}
      <div class="kb-more">
        <div class="kb-mouse"><p><b>Left button</b>${l.left}</p>${MOUSE}<p><b>Right button</b>${l.right}</p><p class="kb-roll"><b>Wheel</b>Zoom. Press it to drag the map</p></div>
        <div class="kb-combos">${MORE.map(([keys, does]) => `<p><span>${withKeys(keys)}</span>${does}</p>`).join('')}</div>
      </div>`;
  };

  const show = (l: Selected) => {
    layer = l;
    draw();
  };
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-layer]');
    if (!b) return;
    show(b.dataset.layer as Selected);
    el.querySelector<HTMLElement>(`[data-layer="${layer}"]`)!.focus({ preventScroll: true });
  });

  const light = (e: KeyboardEvent, on: boolean) => el.querySelector(`[data-code="${CSS.escape(e.code)}"]`)?.classList.toggle('down', on);
  const down = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.('input, textarea')) return;
    if (el.closest('[inert]')) return; // behind the settings, where the player may be choosing a new key
    const id = actionFor('global', keyAt(e.code));
    if (id && id in LAYERS && !e.repeat) show(id as Selected);
    light(e, true);
    // here keys only show themselves: P must not close the menu of a match
    if (/^(Key|Digit)/.test(e.code) && id !== 'mute') e.stopImmediatePropagation();
  };
  const up = (e: KeyboardEvent) => light(e, false);
  window.addEventListener('keydown', down, true);
  window.addEventListener('keyup', up, true);
  const stops = [onKeysChange(draw), onLayoutChange(draw)];
  draw();
  return () => {
    window.removeEventListener('keydown', down, true);
    window.removeEventListener('keyup', up, true);
    for (const f of stops) f();
    el.remove();
  };
}
