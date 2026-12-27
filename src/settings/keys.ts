import { STRUCT_STATS, ST, UPGRADES } from '../config';
import { icon } from '../ui/icons';
import { savedValue, saveValue } from './store';

/**
 * Every order and command a key can give, and which key gives it. The defaults are the original's. No DOM in here.
 *
 * An action works in one or more places: a view of the command card, or everywhere (`global`). Two actions may share a
 * key only if they never work in the same place, like Stop for soldiers and Load for bunkers, which are both S.
 */

export type Place = 'global' | 'army' | 'builder' | 'bunker' | 'depot' | 'building' | 'upgrades' | 'destroy';

export interface Action {
  id: string;
  label: string;
  /** The word on its button, for the picture of the keyboard. */
  short?: string;
  /** Heading on the Hotkeys page. Without one, the action is not listed there. */
  group?: string;
  key: string;
  in: Place[];
}

/** The groups the player makes: their key with Ctrl or Shift (`Input.group`). */
export const OWN_GROUPS = ['own1', 'own2', 'own3', 'own4', 'own5'] as const;
/** The places the player keeps for the camera, with Ctrl too (`Input.spot`). */
export const SPOTS = ['spot1', 'spot2', 'spot3', 'spot4'] as const;

const SEL = 'Select';
const OWN = 'Your own groups: Ctrl + key makes one, Shift + key adds to it';
const VIEW = 'Camera and screen';
const SPOT = 'Camera spots: Ctrl + key keeps the place you see, the key alone goes back there';
const ARMY = 'Soldiers';
const BUILD = 'Builder';
const BUNKER = 'Bunkers and supply caches';
const UP = 'Upgrades';

export const ACTIONS: Action[] = [
  { id: 'army', label: 'Whole army', short: 'Army', group: SEL, key: '1', in: ['global'] },
  { id: 'bunkers', label: 'All bunkers', short: 'Bunkers', group: SEL, key: '2', in: ['global'] },
  { id: 'builder', label: 'Builder', group: SEL, key: '3', in: ['global'] },
  { id: 'upgrades', label: 'Open upgrades', short: 'Upgrades', group: SEL, key: '4', in: ['global'] },
  { id: 'howitzers', label: 'Howitzers', group: SEL, key: '5', in: ['global'] },
  ...['First', 'Second', 'Third', 'Fourth', 'Fifth'].map((n, i): Action => ({ id: OWN_GROUPS[i], label: `${n} group`, short: 'Group', group: OWN, key: '67890'[i], in: ['global'] })),

  { id: 'move', label: 'Move', group: ARMY, key: 'M', in: ['army', 'builder'] },
  { id: 'attack', label: 'Attack', group: ARMY, key: 'A', in: ['army'] },
  { id: 'stop', label: 'Stop', group: ARMY, key: 'S', in: ['army', 'builder'] },
  { id: 'hold', label: 'Hold position', short: 'Hold', group: ARMY, key: 'H', in: ['army'] },
  { id: 'patrol', label: 'Patrol', group: ARMY, key: 'P', in: ['army'] },
  { id: 'stim', label: 'Surge', group: ARMY, key: 'Z', in: ['army'] },
  { id: 'deploy', label: 'Deploy or pack up Howitzer', short: 'Deploy', group: ARMY, key: 'D', in: ['army'] },

  ...STRUCT_STATS.map((s, i): Action => ({ id: `build${i}`, label: s.name, group: BUILD, key: s.hotkey, in: ['builder'] })),
  { id: 'repair', label: 'Repair', group: BUILD, key: 'R', in: ['builder'] },
  { id: 'nuke', label: 'Call a nuke', short: 'Nuke', group: BUILD, key: 'N', in: ['builder'] },
  { id: 'extraBuilder', label: 'Second Builder', short: '+1 Builder', group: BUILD, key: 'E', in: ['builder'] },

  { id: 'rally', label: 'Rally point', short: 'Rally', group: BUNKER, key: 'Y', in: ['bunker'] },
  { id: 'load', label: 'Load soldiers', short: 'Load', group: BUNKER, key: 'S', in: ['bunker'] },
  { id: 'unload', label: 'Unload everyone', short: 'Unload', group: BUNKER, key: 'D', in: ['bunker'] },
  { id: 'stimInside', label: 'Surge inside', short: 'Surge', group: BUNKER, key: 'T', in: ['bunker'] },
  { id: 'elite', label: 'Elite bunker', short: 'Elite', group: BUNKER, key: 'Z', in: ['bunker'] },
  { id: 'retire', label: 'Retire bunker', short: 'Retire', group: BUNKER, key: 'C', in: ['bunker'] },
  { id: 'reopen', label: 'Reopen bunker', short: 'Reopen', group: BUNKER, key: 'V', in: ['bunker'] },
  { id: 'expand', label: 'Expand supply cache', short: 'Expand', group: BUNKER, key: 'X', in: ['depot'] },
  { id: 'cancel', label: 'Cancel the work', short: 'Cancel', group: BUNKER, key: 'B', in: ['bunker', 'depot', 'building'] },
  { id: 'blowUp', label: 'Blow up building', short: 'Blow up', group: BUNKER, key: 'G', in: ['bunker', 'depot', 'building'] },
  { id: 'yes', label: 'Yes', key: 'Z', in: ['destroy'] },
  { id: 'no', label: 'No', key: 'B', in: ['destroy'] },

  ...UPGRADES.map((u): Action => ({ id: `up-${u.id}`, label: u.name, group: UP, key: u.key, in: ['upgrades'] })),
  { id: 'buyNuke', label: 'Buy a nuke', short: 'Buy nuke', group: UP, key: 'N', in: ['upgrades'] },
  { id: 'expert', label: 'Expert rules', short: 'Expert', group: UP, key: 'K', in: ['upgrades'] },

  { id: 'left', label: 'Camera left', short: '', group: VIEW, key: 'ArrowLeft', in: ['global'] },
  { id: 'right', label: 'Camera right', short: '', group: VIEW, key: 'ArrowRight', in: ['global'] },
  { id: 'up', label: 'Camera up', short: 'Camera', group: VIEW, key: 'ArrowUp', in: ['global'] },
  { id: 'down', label: 'Camera down', short: '', group: VIEW, key: 'ArrowDown', in: ['global'] },
  { id: 'zoomIn', label: 'Zoom in', group: VIEW, key: 'PageUp', in: ['global'] },
  { id: 'zoomOut', label: 'Zoom out', group: VIEW, key: 'PageDown', in: ['global'] },
  { id: 'center', label: 'Latest alert, or your selection', group: VIEW, key: ' ', in: ['global'] },
  { id: 'bases', label: 'Show your next bunker', short: 'Next bunker', group: VIEW, key: 'Backspace', in: ['global'] },
  { id: 'board', label: 'Scoreboard, or next unit type', short: 'Scores', group: VIEW, key: 'Tab', in: ['global'] },
  { id: 'mute', label: 'Mute sound', short: 'Sound', group: VIEW, key: 'U', in: ['global'] }, // M is Move, as in StarCraft II
  ...['First', 'Second', 'Third', 'Fourth'].map((n, i): Action => ({ id: SPOTS[i], label: `${n} spot`, short: i < 3 ? '' : 'Camera spots', group: SPOT, key: `F${5 + i}`, in: ['global'] })),
];

/**
 * StarCraft II's other set of keys, Grid: the key of an order is where its button is on the command card, from Q to T,
 * A to G and Z to B. Most of the original's own orders have it there anyway, so these are only the others.
 */
const GRID: Record<string, string> = {
  move: 'Q', stop: 'W', hold: 'E', patrol: 'R', attack: 'T', rally: 'Q', [`build${ST.GunSite}`]: 'D', extraBuilder: 'F', nuke: 'G',
};
export type KeySet = 'standard' | 'grid';

/** StarCraft II's key for the whole army, next to the original's. Works as long as no action is given that key. */
const SECOND: Record<string, string> = { F2: 'army' };

const byId = new Map(ACTIONS.map((a) => [a.id, a]));

/** Keys that always do the same thing, or that belong to the browser. */
const FIXED = /^(Escape|Enter|F1|F3|F11|F12|Shift|Control|Alt|AltGraph|Meta|OS|CapsLock|NumLock|ScrollLock|ContextMenu|Dead|Process|Unidentified|Fn|FnLock)$/;
/** One character, or a name such as ArrowLeft. */
const KEY_NAME = /^(.|[A-Za-z][A-Za-z\d]+)$/u;
export const canBind = (key: string): boolean => KEY_NAME.test(key) && !FIXED.test(key);

/**
 * The name of a pressed key. Letters are upper case. The digit row counts as digits on keyboards where digits need Shift
 * (French), and on keyboards without Latin letters (Russian, Greek, Hebrew) a key goes by its place on a US keyboard.
 * So it does while Chinese, Japanese or Korean is typed, when the browser only says `Process`.
 */
export function keyName(e: { key: string; code: string }): string {
  if (/^Digit\d$/.test(e.code)) return e.code[5];
  if (e.key === 'Process' && /^Key[A-Z]$/.test(e.code)) return e.code[3];
  if (e.key.length !== 1) return e.key;
  if (/^Key[A-Z]$/.test(e.code) && !/^[a-z]$/i.test(e.key) && e.key.charCodeAt(0) > 0x24f) return e.code[3];
  return e.key.toUpperCase();
}

const NAMES: Record<string, string> = { ' ': 'Space', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Delete: 'Del', Insert: 'Ins', PageUp: 'PgUp', PageDown: 'PgDn' };
/** What to print on the keycap. */
export const keyLabel = (key: string): string => NAMES[key] ?? key;
/** The key for signals to a partner. It cannot be changed, and Apple prints another name on it. */
export const ALT = /Mac/.test(globalThis.navigator?.platform ?? '') ? 'Option' : 'Alt';

const meet = (a: Action, b: Action): boolean =>
  a !== b && (a.in[0] === 'global' || b.in[0] === 'global' || a.in.some((p) => b.in.includes(p)));

/** Pairs of actions that one key press would trigger together. Must be empty. */
function clash(of: (a: Action) => string): [Action, Action] | null {
  for (const a of ACTIONS) for (const b of ACTIONS) if (of(a) === of(b) && meet(a, b)) return [a, b];
  return null;
}

/** Only the changed keys. */
let changed: Record<string, string> = {};
const current = (a: Action): string => changed[a.id] ?? a.key;

/** Takes changed keys back until no key does two things. The camera and the groups give way to an order. */
function settle(): void {
  for (let c = clash(current); c; c = clash(current)) {
    const mine = c.filter((a) => a.id in changed);
    delete changed[(mine.find((a) => a.in[0] === 'global') ?? mine[0]).id];
  }
}

function read(): void {
  const old = savedValue('hotkeys');
  if (!old || typeof old !== 'object') return;
  for (const [id, key] of Object.entries(old)) if (byId.has(id) && typeof key === 'string' && canBind(key)) changed[id] = key;
  settle(); // a newer version of the game may have given a default to a key the player had picked: the default wins
}
read();

const watchers = new Set<() => void>();
function commit(): void {
  for (const id of Object.keys(changed)) if (changed[id] === byId.get(id)!.key) delete changed[id];
  saveValue('hotkeys', Object.keys(changed).length ? changed : undefined);
  for (const f of watchers) f();
}

export function onKeysChange(f: () => void): () => void {
  watchers.add(f);
  return () => watchers.delete(f);
}

export function keyFor(id: string): string {
  const a = byId.get(id);
  return a ? current(a) : id;
}

/** The action a key gives in one place, or undefined. */
export function actionFor(place: Place, key: string): string | undefined {
  return ACTIONS.find((a) => a.in.includes(place) && current(a) === key)?.id ?? (place === 'global' ? SECOND[key] : undefined);
}

/** The current key of a command card button, from the original's key for it. */
export function cardKey(place: string, defaultKey: string): string {
  const a = ACTIONS.find((x) => x.key === defaultKey && x.in.includes(place as Place));
  return a ? current(a) : defaultKey;
}

/**
 * Gives an action a key. Whatever had that key gets the old one instead, and so on down the line, so that every action
 * always keeps a key of its own. Returns the other actions that moved.
 */
export function bind(id: string, key: string): Action[] {
  const first = byId.get(id);
  if (!first || !canBind(key) || current(first) === key) return [];
  const old = current(first);
  const next = new Map([[first, key]]);
  const queue = [first];
  for (let a = queue.pop(); a; a = queue.pop()) {
    const mine = next.get(a)!;
    for (const b of ACTIONS) {
      if (next.has(b) || current(b) !== mine || !meet(a, b)) continue;
      next.set(b, mine === key ? old : key);
      queue.push(b);
    }
  }
  for (const [a, k] of next) changed[a.id] = k;
  commit();
  return [...next.keys()].filter((a) => a !== first && a.group);
}

const ORDERS = ACTIONS.filter((a) => a.in[0] !== 'global');
const keyIn = (set: KeySet, a: Action): string => (set === 'grid' ? GRID[a.id] : undefined) ?? a.key;

/** Which set of keys the orders have, or null when the player changed some of them. */
export const keySet = (): KeySet | null =>
  (['standard', 'grid'] as const).find((set) => ORDERS.every((a) => current(a) === keyIn(set, a))) ?? null;

/** Gives every order its key of that set. The camera and the groups keep what the player gave them. */
export function useKeySet(set: KeySet): void {
  for (const a of ORDERS) changed[a.id] = keyIn(set, a);
  settle();
  commit();
}

export function resetKeys(): void {
  changed = {};
  commit();
}

/** Takes the changed keys of a saved copy (`settingsData().hotkeys`), unless the player changed some in this browser. */
export function fillKeys(keys: unknown): void {
  if (Object.keys(changed).length) return;
  saveValue('hotkeys', keys);
  read();
  commit();
}

/** The buttons of the mouse stand among the keys: the one to press is lit. */
export const MOUSE: Record<string, string> = {
  LMB: `<span role="img" aria-label="Left mouse button">${icon('leftClick')}</span>`,
  RMB: `<span role="img" aria-label="Right mouse button">${icon('rightClick')}</span>`,
};

export const kbd = (id: string): string => `<kbd data-does="${id}">${MOUSE[id] ?? keyLabel(keyFor(id))}</kbd>`;
/**
 * Puts keycaps into a text: `Press {army}`, `{army} {attack}` one after the other, `{Ctrl} + {own1}` with one that nobody can
 * change, or `{LMB} click` with the mouse. No line ends between the keys, or before the click, comma or colon after them.
 */
export const withKeys = (text: string): string =>
  text.replace(/(\{[\w-]+\}(?: \{[\w-]+\})*)( (?:right-)?click|[.,:;!?)])?/gi, (_m, keys: string, after = '') => {
    const drawn = keys.replace(/\{([\w-]+)\}/g, (_k, id: string) => kbd(id));
    return after || keys.includes(' ') ? `<span class="held">${drawn}${after}</span>` : drawn;
  });

/** Which button of the command card gives an order: the view it is in, and the original's key for it. */
export function buttonOf(id: string): { view: Place; key: string } | null {
  const a = byId.get(id);
  return a && a.in[0] !== 'global' ? { view: a.in[0], key: a.key } : null;
}

/** The build orders by building type, for texts. */
export const buildKey = (type: number): string => `build${type}`;

/** What the tutorial's `{1}`, `{A}` and so on stand for: each is the default key of the action it teaches. */
const LESSONS: Record<string, string> = {
  1: 'army', 2: 'bunkers', 3: 'builder', 4: 'upgrades', 5: 'howitzers', A: 'attack', Z: buildKey(ST.Bunker), W: 'up-weapons', N: 'nuke', Left: 'left', Right: 'right',
};
export const lessonAction = (token: string): string | undefined => LESSONS[token];
export const lessonKey = (token: string): string => (token === 'Alt' ? ALT : LESSONS[token] ? keyLabel(keyFor(LESSONS[token])) : token);
