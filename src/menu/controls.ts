import './controls.css';
import type { StructType } from '../config';
import { ACTIONS, ALT, SPOTS, actionFor, keyFor, keyLabel, onKeysChange, withKeys, type Action, type Place } from '../settings/keys';
import { keyAt, onLayoutChange } from '../settings/layout';
import { forgeUrl } from '../render/three/forge/url';
import { shortName } from '../ui/format';
import { actionSign, type SteelName } from '../ui/icons';
import { steelSign } from '../ui/steelSigns';

/** What is selected decides what most keys do, so the picture shows one of these at a time. */
export type Selected = 'army' | 'bunkers' | 'builder' | 'upgrades';

interface Layer {
  name: string;
  sign: SteelName;
  places: Place[];
  /** What the two buttons of the mouse do. */
  left: string;
  right: string;
  /** Its key twice. */
  twice: string;
}
const LAYERS: Record<Selected, Layer> = {
  army: {
    name: 'Army', sign: 'trooper', places: ['army'], left: 'Select. Hold it and draw a box for several',
    right: 'Go there. On an enemy: attack it. On your bunker: go inside and shoot from there', twice: 'Jump to your army. Again: the next place',
  },
  bunkers: { name: 'Bunkers', sign: 'bunker', places: ['bunker', 'depot', 'building'], left: 'Select', right: 'New soldiers go there', twice: 'Jump to a bunker. Again: the next one' },
  builder: { name: 'Builder', sign: 'builder', places: ['builder'], left: 'Put down the building you picked', right: 'Go there. On a building: repair it', twice: 'Jump to your Builder' },
  upgrades: { name: 'Upgrades', sign: 'upgrade', places: ['upgrades'], left: 'Buy it', right: 'Keep buying it, over and over', twice: '' },
};

/** Keys that always do the same thing and cannot be changed. */
const FIXED: Record<string, [name: string, does: string]> = {
  Escape: ['Esc', 'Menu'], CapsLock: ['', ''], ShiftLeft: ['Shift', 'Plan more steps'], ControlLeft: ['Ctrl', 'Make a group'], AltLeft: [ALT, 'Show partner'],
};

/** The keyboard from the left: the place of each key, and how wide it is where that is not 1. All rows are equally long. */
type Cap = [code: string, width?: number];
const letters = (s: string): Cap[] => [...s].map((c) => [`Key${c}`]);
const BLOCK: Cap[][] = [
  [['Escape'], ...[...'1234567890'].map((d): Cap => [`Digit${d}`]), ['Backspace', 1.5]],
  [['Tab', 1.5], ...letters('QWERTYUIOP'), ['BracketLeft']],
  [['CapsLock', 1.75], ...letters('ASDFGHJKL'), ['Enter', 1.75]],
  [['ShiftLeft', 2.25], ...letters('ZXCVBNM'), ['Comma'], ['Period'], ['ShiftRight', 1.25]],
  [['ControlLeft', 1.5], ['AltLeft', 1.5], ['Space', 6.5], ['AltRight', 1.5], ['ControlRight', 1.5]],
];
const SIDE = ['PageUp', 'PageDown', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'];

/** What needs a key and the mouse together, or a key twice. It has to be true whatever is selected. */
const MORE = (l: Layer): Array<[keys: string, does: string]> => {
  const id = l.twice ? Object.keys(LAYERS).find((k) => LAYERS[k as Selected] === l)! : 'army';
  return [
    [`{${id}} {${id}}`, l.twice || LAYERS.army.twice],
    ['<b>Double-click</b> a soldier', 'Everyone of that kind in view'],
    ['<kbd>Shift</kbd> and a box', 'Add to what is selected'],
    ['<b>Click</b> an enemy', 'See how strong it is'],
    ['<b>Window edge</b>, minimap', 'Move the camera'],
    [`<kbd>${ALT}</kbd> and a click`, 'Show your partner where'],
  ];
};

/** Lines from the words to the buttons and the wheel of the mouse, in pixels of its picture. */
const LINES = `<svg viewBox="-34 0 411 396" aria-hidden="true"><path d="M-34 95H38M285 95H377M-34 262H159V124"/><path class="end" d="M38 88l7 7-7 7-7-7zM285 88l7 7-7 7-7-7zM159 117l7 7-7 7-7-7z"/></svg>`;

/** How large the sign of an order is on its key. */
const SIGN = 28;
/** The word on the button of an order. */
const wordOf = ({ id, label, short }: Action): string => (/^build\d$/.test(id) ? shortName(+id[5] as StructType) : short ?? label);

const isSpot = (id: string): boolean => (SPOTS as readonly string[]).includes(id);

const escape = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/**
 * The controls as a picture of the player's own keyboard and mouse, with their own hotkeys. Pressing a key lights it up
 * in the picture, and the keys that select something show what the others do then. It calls `drawn` whenever it has drawn
 * itself anew. Returns a function that ends it. The picture stays where it is, because it may still be on its way out.
 */
export function mountControls(host: HTMLElement, first: Selected = 'army', drawn = () => {}): () => void {
  let layer = first;
  const el = document.createElement('div');
  el.className = 'kb';
  host.append(el);

  const cap = ([code, width = 1]: Cap): string => {
    const key = keyAt(code);
    const own = LAYERS[layer].places.map((p) => actionFor(p, key)).find((a) => a);
    const id = own ?? actionFor('global', key);
    const a = ACTIONS.find((x) => x.id === id);
    const [name, does] = FIXED[code] ?? [width < 1 || (!a && !/^(Key|Digit)/.test(code)) ? '' : keyLabel(key), a ? wordOf(a) : ''];
    const kind = own ? ' own raised' : a || does ? ' always raised' : '';
    return `<div class="slab kb-cap${kind}" data-code="${code}" style="--w:${width}"${a ? ` data-tip="${escape(a.label)}"` : ''}><b>${escape(name)}</b>${own ? `<i data-sign="${actionSign(a!)}"></i>` : ''}${does ? `<span>${escape(does)}</span>` : ''}</div>`;
  };

  const draw = () => {
    const l = LAYERS[layer];
    const caps = new Set([...BLOCK.flat().map(([code]) => code), ...SIDE].map(keyAt));
    const elsewhere = ACTIONS.filter((a) => (a.in[0] === 'global' || a.in.some((p) => l.places.includes(p))) && !caps.has(keyFor(a.id)));
    // the F keys, in the place where a keyboard has some of them. Whatever else is not on the picture stands in a line below it
    const views = elsewhere.filter((a) => isSpot(a.id));
    const others = elsewhere.filter((a) => !isSpot(a.id));
    el.innerHTML = `
      <div class="kb-head"><header class="slab flat"><h2>Controls</h2><p>What you select decides what the keys do</p></header><div class="kb-layers" role="tablist" aria-label="What is selected">${(Object.keys(LAYERS) as Selected[]).map((id) =>
        `<button role="tab" class="slab leaf${id === layer ? ' on' : ''}" data-layer="${id}" aria-selected="${id === layer}">${withKeys(`{${id}}`)}<i data-sign="${LAYERS[id].sign}"></i>${LAYERS[id].name}</button>`).join('')}</div></div>
      <div class="slab flat kb-board">
        <div class="kb-keys" role="img" aria-label="${escape(l.name)}: ${escape(ACTIONS.filter((a) => a.in.some((p) => l.places.includes(p))).map((a) => `${keyLabel(keyFor(a.id))} ${a.label}`).join(', '))}">
          <div class="kb-block">${BLOCK.map((r) => `<div class="kb-row">${r.map(cap).join('')}</div>`).join('')}</div>
          <div class="kb-side">${views.length ? `<p class="kb-views">${views.map((a) => `<b class="slab raised">${escape(keyLabel(keyFor(a.id)))}</b>`).join('')}<span>Camera spots</span></p>` : ''}${SIDE.map((code) => cap([code])).join('')}</div>
        </div>
        ${others.length ? `<p class="kb-else">${others.map((a) => `${withKeys(`{${a.id}}`)}<span>${escape(wordOf(a))}</span>`).join('')}</p>` : ''}
      </div>
      <div class="slab flat kb-more">
        <div class="kb-mouse"><p><b>Left button</b>${l.left}</p><div class="kb-draw"><img alt="" src="${forgeUrl('mouse.webp')}">${LINES}</div><p><b>Right button</b>${l.right}</p><p class="kb-roll"><b>Wheel</b>Zoom. Press it to drag the map</p></div>
        <div class="kb-combos">${MORE(l).map(([keys, does]) => `<p><span>${withKeys(keys)}</span>${does}</p>`).join('')}</div>
      </div>`;
    for (const e of el.querySelectorAll<HTMLElement>('[data-sign]')) e.append(steelSign(e.dataset.sign as SteelName, e.closest('.leaf') ? 24 : SIGN));
    drawn();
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
  };
}
